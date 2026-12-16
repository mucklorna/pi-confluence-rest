# Architecture

`pi-confluence-rest` is a Pi extension for a self-hosted Confluence Data Center
instance. It exposes 21 tools: typed wrappers for common operations plus
`confluence_api` for any REST endpoint under `/rest/api`.

## Layout

```text
extensions/confluence/
  index.ts          # Pi factory: lazy client, per-call context, result/error adapter
  config.ts         # env + ~/.pi/agent/.env resolution and base-URL validation
  client.ts         # REST client: JSON, multipart upload, binary download
  format.ts         # pure helpers: URLs, paths, methods, versions, result formatting
  tools/
    types.ts        # ToolDeps, ToolCall, ConfluenceTool
    shared.ts       # shared schemas, contentPath, storageBody, annotations
    policy.ts       # assertWritable, confirmAction, guardedWrite
    read.ts         # search, pages, spaces, comments, attachments, labels, versions
    write.ts        # pages, comments, labels, watch
    attachments.ts  # upload/download
    raw.ts          # confluence_api
    index.ts        # createTools composition
tests/
  *.test.ts         # unit tests for config, format, client, tools and adapter
  helpers.ts        # fake client/deps for tool tests
  typecheck.mjs     # strict tsc against local or installed Pi types
```

Dependencies flow one way:

```text
index.ts -> tools/* -> client.ts/config.ts -> format.ts
```

`format.ts` has no network or filesystem I/O. `config.ts` has no HTTP.
`client.ts` knows nothing about tools or Pi UI. Tools receive dependencies and a
per-call `ToolCall`; they never import `ExtensionAPI` or `ctx`.

## Tool execution

- `createTools(deps)` builds the 21 tool definitions in stable order.
- `index.ts` registers each tool with `pi.registerTool`.
- Every `execute` creates a fresh `ToolCall`:
  - `confirm(action)` is bound to that call's `ExtensionContext` and returns
    `false` when `ctx.hasUI` is false;
  - `signal` is the tool call's `AbortSignal`.
- A tool returns either a value rendered by `formatResult` or throws. The adapter
  returns `{ content, details: { result } }` on success and
  `{ content, details: { error }, isError: true }` on failure.
- The lazy client is resolved on first use and reset on `session_start`.

## Configuration

`resolveConfig(env, readDotenv)` resolves:

| Variable | Purpose |
|---|---|
| `CONFLUENCE_URL` | `http(s)` base URL; trailing slashes removed; context path allowed; no query/hash/credentials |
| `CONFLUENCE_TOKEN` | Personal Access Token |
| `CONFLUENCE_READONLY` | `1` blocks Confluence mutations |

Process environment values take precedence over `~/.pi/agent/.env`; empty values
fall back to the file (including `CONFLUENCE_READONLY`). Errors name the missing
or invalid key, never the token value.

## Security model

- The bearer token is sent only to the origin and base path derived from
  `CONFLUENCE_URL`.
- Download links from `_links.download` pass `resolveDownloadUrl`: only `http(s)`
  on the configured origin and under the configured base path; protocol-relative
  URLs, userinfo and traversal outside the base path are rejected before `fetch`.
- Typed tools build paths with `apiPath`/`restPath`/`contentPath`, encoding every
  segment and rejecting `.`/`..`.
- `confluence_api` normalizes paths through `normalizeApiPath`: only `/rest/api`,
  no absolute/protocol-relative URLs, query/hash, backslashes or literal/encoded
  traversal. Methods are normalized; GET/HEAD bodies are rejected.
- `policy.ts` centralizes write rules:
  - `assertWritable` checks `CONFLUENCE_READONLY` before requests or file reads;
  - `confirmAction` requires the user prompt and throws on cancel;
  - `guardedWrite` combines both and sends with the call signal.
- `CONFLUENCE_READONLY=1` blocks Confluence mutations (including raw API) but not
  local downloads, which still require confirmation.
- `confluence_download_attachment` is destructive (writes a local path), not
  read-only; `confluence_upload_attachment` confirms each file before reading it
  and looks existing attachments up by `filename`.
- Confirmation prompts include the target (page id/title/version, label or file
  path). Without a UI, writes and downloads are refused.

## Behaviour notes

- `confluence_get_page` returns one page for both lookup modes; `spaceKey + title`
  unwraps `results[0]` and throws `Page not found` when empty.
- `confluence_list_versions` uses `/rest/experimental/content/{id}/version`; raw
  API stays under `/rest/api`.
- Empty HTTP bodies return `undefined` and render as `""`; invalid JSON is mapped
  to an error naming the method and path.
- File I/O is asynchronous; `AbortSignal` reaches `fetch` for JSON, multipart and
  binary requests.
- Attachments are still read fully into memory (no chunked upload).

## Testing

```bash
bun install
bun run check      # bun test + node tests/typecheck.mjs
bun run coverage   # bun test --coverage
```

Tests inject `fetch`, fake clients/deps and a fake Pi API; no network is used.
Current suite: 95 tests, 100% line coverage of extension sources. CI runs the
same commands with Bun 1.4.5 (pinned in `.bun-version`) in
`.github/workflows/ci.yml`; pushing a `v*` tag runs
`.github/workflows/release.yml` to verify the tag and create GitHub Release
notes.

Runtime dependencies: none beyond the Pi host-provided `typebox` and `@earendil-works/pi-coding-agent` peers.
`@earendil-works/pi-coding-agent` is marked `optional` in `peerDependenciesMeta` so
Bun does not pull the whole Pi tree into `bun.lock`; `typecheck.mjs` resolves Pi
types from the installed Pi release instead, and CI installs Pi 1.10.0 into the
standard release layout before `bun run check`.
Development dependencies pin TypeBox 1.3.27, TypeScript 5.9.3 and Node types for
reproducible typechecks.
