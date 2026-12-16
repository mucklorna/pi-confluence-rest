# pi-confluence-rest

[![CI](https://github.com/mucklorna/pi-confluence-rest/actions/workflows/ci.yml/badge.svg)](https://github.com/mucklorna/pi-confluence-rest/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/mucklorna/pi-confluence-rest?label=release)](https://github.com/mucklorna/pi-confluence-rest/releases)
[![npm](https://img.shields.io/npm/v/pi-confluence-rest?logo=npm)](https://www.npmjs.com/package/pi-confluence-rest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Tests](https://img.shields.io/badge/tests-95%20passing-brightgreen)](https://github.com/mucklorna/pi-confluence-rest/actions/workflows/ci.yml)
[![Coverage](https://img.shields.io/badge/coverage-100%25%20lines-brightgreen)](https://github.com/mucklorna/pi-confluence-rest/actions/workflows/ci.yml)
[![Tools](https://img.shields.io/badge/tools-21-blue)](#tools)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Confluence Data Center](https://img.shields.io/badge/Confluence-Data%20Center-0052CC?logo=confluence&logoColor=white)](https://www.atlassian.com/software/confluence/download)
[![Bun](https://img.shields.io/badge/bun-1.4.5-black?logo=bun&logoColor=white)](https://bun.sh)
[![Pi](https://img.shields.io/badge/pi-1.10.0-blue)](https://pi.dev)
[![Security Policy](https://img.shields.io/badge/security-policy-blue)](SECURITY.md)

A pi extension for a self-hosted **Confluence Data Center** instance: 21 typed
tools for search, pages, comments, labels, versions, watchers and attachments,
plus `confluence_api` for every endpoint under `/rest/api`.

- **Safe by default** — confirmation prompts for writes and downloads,
  `CONFLUENCE_READONLY=1`, and the token is sent only to your instance origin.
- **Complete** — typed tools for common operations, raw API passthrough for the rest.
- **Tested** — 95 tests with 100% line coverage of extension sources.

## Quick start

1. Set `CONFLUENCE_URL` and `CONFLUENCE_TOKEN` (and optionally
   `CONFLUENCE_READONLY=1`). The recommended way to load them per session from
   `~/.pi/agent/.env` is [`pi-env-loader`](https://github.com/mucklorna/pi-env-loader)
   ([npm](https://www.npmjs.com/package/pi-env-loader)):

   ```bash
   pi install npm:pi-env-loader
   ```

2. Install the extension from npm:

   ```bash
   pi install npm:pi-confluence-rest
   ```

   Pin a version with `pi install npm:pi-confluence-rest@<version>` (latest: `0.2.4`), or install
   directly from git with `pi install git:github.com/mucklorna/pi-confluence-rest`.
   Try it without installing:

   ```bash
   pi -e npm:pi-confluence-rest
   ```

3. Verify access with `confluence_api`:

   ```json
   { "method": "GET", "path": "/user/current" }
   ```

## Requirements

- Pi with extension support (tested with Pi 1.10.0)
- Self-hosted Confluence Data Center with REST API access and a Personal Access Token

## Configuration

Set these in the environment (see the quick start for `pi-env-loader`).
The extension also falls back to reading `~/.pi/agent/.env` itself for all three
variables, including the read-only flag:

| Variable | Meaning |
|---|---|
| `CONFLUENCE_URL` | instance base, no trailing slash (e.g. `https://confluence.example.com`; a context path such as `/confluence` is supported) |
| `CONFLUENCE_TOKEN` | a Personal Access Token |
| `CONFLUENCE_READONLY` | `1` disables every Confluence write |

Process environment values take precedence over `~/.pi/agent/.env`; empty
values fall back to the file. Verify with `confluence_api` on
`/rest/api/user/current`.

## Tools

**Read**

| Tool | Purpose |
|---|---|
| `confluence_search` | CQL search |
| `confluence_get_page` | page by id, or spaceKey + title (returns one page with body + version; throws if not found) |
| `confluence_list_spaces` | list spaces |
| `confluence_list_children` | child pages |
| `confluence_list_comments` | comments on a page |
| `confluence_list_attachments` | attachments on a page |
| `confluence_list_labels` | labels on a page |
| `confluence_list_versions` | page version history (experimental REST API) |

**Write**

| Tool | Purpose |
|---|---|
| `confluence_create_page` | create a page (storage-format body) |
| `confluence_update_page` | replace a page's body (version incremented) |
| `confluence_revert_page` | restore an older version as a new version |
| `confluence_delete_page` | move a page to the trash |
| `confluence_add_comment` / `confluence_update_comment` / `confluence_delete_comment` | comments |
| `confluence_add_label` / `confluence_remove_label` | labels |
| `confluence_watch` | read or change whether you watch a page |

**Attachments**

| Tool | Purpose |
|---|---|
| `confluence_upload_attachment` | upload one or more local files; a name clash becomes a new version |
| `confluence_download_attachment` | download an attachment to a local file |

**Full coverage**

| Tool | Purpose |
|---|---|
| `confluence_api` | call any `/rest/api` endpoint: `{ method, path, query?, body? }` |

Page bodies use Confluence **storage format** (XHTML), not Markdown.

## Safety

- Every Confluence write goes through a confirmation prompt naming the target.
  Without a UI (print mode), writes are refused.
- Downloads write to a local path, so they also require confirmation (even in
  read-only mode); without a UI they are refused.
- `CONFLUENCE_READONLY=1` blocks Confluence writes, including `confluence_api`,
  but does not block local downloads.
- The token is sent only to the origin and base path from `CONFLUENCE_URL`.
  Download links from Confluence are validated against the same origin and base
  path before `fetch`.
- `confluence_api` rejects absolute/protocol-relative URLs, query/hash in paths,
  trailing traversal and paths outside `/rest/api`; it also rejects bodies on
  GET/HEAD and invalid methods.
- Content ids and labels are URL-encoded in typed tool paths.
- Uploads and updates check read-only mode before reading files or making
  requests; upload confirmation happens before reading each file.
- The token is never logged; error messages carry no environment values.

## Known limitations

No REST support on the target platform, so these are out of scope:

- **Real-time** — presence, websockets, notifications.
- **Templates** — `/rest/api/template` returns 404 on the target instance.
- **Moving pages** — no move endpoint (`/move` and `/experimental/.../move` return 404).
- **Who watches a page** — only whether *you* watch it.
- **Attachments** upload fully into memory; no chunked/resumable upload.
- **Confluence Cloud** is not supported (different API and auth).
- **Auth** is a static PAT; no OAuth or refresh. A bad or expired token can read
  as **anonymous** on endpoints that allow anonymous access — `/user/current`
  answers HTTP 200 with `type: anonymous` — so check that field when a read
  looks wrong.
- **Authoring**: the model writes storage format itself; complex macros may not render.

## Develop

```bash
bun install --frozen-lockfile
bun run check      # bun test + node tests/typecheck.mjs
bun run coverage   # bun test --coverage
```

CI runs the same checks on GitHub Actions with Bun `1.4.5` (`.bun-version`).
`typecheck.mjs` takes Pi types from the Pi release installed locally
(`~/.pi/agent`); CI installs Pi `1.10.0` into that layout before `bun run check`.
Pushing a `v*` tag runs the release workflow, publishes the npm package with
provenance via Trusted Publishing and creates a GitHub Release. See
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the module map and security model.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for the Gitflow workflow, checks and
commit conventions. By participating you agree to the
[Code of Conduct](CODE_OF_CONDUCT.md). Report vulnerabilities privately per
[SECURITY.md](SECURITY.md).

## License

MIT — see [LICENSE](LICENSE).
