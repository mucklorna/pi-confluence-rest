> **Исторический план реализации v0.1.** Актуальная архитектура — `docs/design.md`; дизайн и план глубокого рефакторинга — `docs/superpowers/specs/2026-12-16-deep-refactoring-design.md` и `docs/superpowers/plans/2026-12-16-deep-refactoring.md`.

# pi-confluence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (no subagent tool in this harness). Steps use `- [ ]`.

**Goal:** A pi extension exposing self-hosted Confluence Data Center: typed tools for the common operations plus `confluence_api` for full REST coverage.

**Architecture:** `format.ts` (pure helpers) → `client.ts` (config + HTTP: JSON, multipart, binary) → `tools.ts` (tool definitions) → `index.ts` (factory + write-confirmation wiring). Tests inject `fetch`.

**Tech Stack:** TypeScript, `bun test`, `tsc` via `tests/typecheck.mjs`.

**Spec:** `docs/design.md`

## Global Constraints

- Credentials from `CONFLUENCE_URL`/`CONFLUENCE_TOKEN` (env), fallback to `~/.pi/agent/.env`.
- `CONFLUENCE_READONLY=1` disables writes.
- Writes require `ctx.ui.confirm`; without UI they are refused.
- Never log the token; error messages carry no values.
- Version history uses `/rest/experimental/content/{id}/version`.
- No git commits until the package is complete (single repo).

## Review Focus

1. A write call without a UI must be refused, not silently executed.
2. `CONFLUENCE_READONLY=1` must block `confluence_api` writes too.
3. `update_page`/`revert_page` must send `version.number = current + 1`.
4. Config must fall back to `~/.pi/agent/.env` when the env vars are absent.
5. Multipart upload must send `X-Atlassian-Token: nocheck`.
6. `confluence_api` must reject paths escaping `/rest/api` (no absolute URLs).

---

### Task 1: Pure helpers (`format.ts`)

**Files:** Create `extensions/confluence/format.ts`, `tests/format.test.ts`.

**Produces:** `buildUrl(base, path, query)`, `isWriteMethod(method)`, `nextVersion(current)`, `pageLink(base, page)`.

- [ ] Step 1: failing tests (URL+query encoding, write-method classification, version increment, safe path join).
- [ ] Step 2: run → FAIL.
- [ ] Step 3: implement.
- [ ] Step 4: run → PASS.

### Task 2: Config + client (`client.ts`)

**Files:** Create `extensions/confluence/client.ts`, `tests/client.test.ts`.

**Produces:** `resolveConfig(env, readEnvFile)`, `createClient(config, { fetch })` with `json(method, path, { query, body })`, `upload(path, files)`, `download(url)`.

- [ ] Step 1: failing tests (config from env; fallback to `.env`; auth header; `nocheck` header on upload; error mapping 401/403).
- [ ] Step 2: run → FAIL.
- [ ] Step 3: implement.
- [ ] Step 4: run → PASS.

### Task 3: Read tools (`tools.ts`)

**Files:** Create `extensions/confluence/tools.ts`, `tests/tools.test.ts`.

**Produces:** `registerReadTools(pi, client)` — search, get_page, list_spaces, list_children, list_comments, list_attachments, list_labels, list_versions.

- [ ] Step 1: failing tests for `confluence_search` and `confluence_get_page` handlers (mocked client).
- [ ] Step 2: run → FAIL.
- [ ] Step 3: implement.
- [ ] Step 4: run → PASS.

### Task 4: Write tools + confirmation (`tools.ts`, `index.ts`)

**Files:** Modify `tools.ts`, create `index.ts`, extend `tests/tools.test.ts`.

**Produces:** `registerWriteTools(pi, client, confirm)`; `createConfluenceExtension(pi)` default export.

- [ ] Step 1: failing tests: write refused without confirm; `update_page` sends `version+1`.
- [ ] Step 2: run → FAIL.
- [ ] Step 3: implement.
- [ ] Step 4: run → PASS.

### Task 5: Attachments + generic API

**Files:** Modify `tools.ts`, extend `tests/tools.test.ts`.

**Produces:** `confluence_upload_attachment`, `confluence_download_attachment`, `confluence_api` (path validated against `/rest/api`).

- [ ] Step 1: failing tests (bulk upload loops; `confluence_api` rejects absolute URL; read-only blocks write).
- [ ] Step 2: run → FAIL.
- [ ] Step 3: implement.
- [ ] Step 4: run → PASS.

### Task 6: Package + docs + push

**Files:** Create `package.json`, `README.md`, `LICENSE`, `.gitignore`, `.gitattributes`, `tests/typecheck.mjs`.

- [ ] Step 1: write the files; README documents the tool set and the known limitations from `docs/design.md`.
- [ ] Step 2: `bun test` and `node tests/typecheck.mjs` → green.
- [ ] Step 3: commit, push, set description + `internal`, install, remove any local copy.
- [ ] Step 4: end-to-end read checks on `https://confluence.example.com`.
