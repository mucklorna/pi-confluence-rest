# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- Shrank `bun.lock` from 122 to 4 packages: `@earendil-works/pi-coding-agent` is
  now an optional peer instead of a pinned devDependency, so Bun no longer pulls
  the whole Pi tree (AWS SDK, Anthropic SDK and friends) into the lockfile.
  Type checks resolve Pi types from the installed Pi release; CI and the release
  workflow install Pi 1.10.0 into `~/.pi/agent/install/releases` before
  `bun run check`.

## [0.2.4] - 2026-12-16

### Changed

- Republished the README with the corrected npm pin example and current latest
  version so the npm package and pi.dev catalog page stay in sync.

## [0.2.3] - 2026-12-16

### Added

- GitHub Actions release workflow publishes `pi-confluence-rest` to npm via
  OIDC Trusted Publishing with provenance and skips already published versions.

### Changed

- Documented one-time `npm trust github` setup and automated npm release flow.

## [0.2.2] - 2026-12-16

### Changed

- Renamed the npm package to `pi-confluence-rest` (the `pi-confluence` name on
  npm belongs to another project) and documented `pi install npm:pi-confluence-rest`.

## [0.2.1] - 2026-12-16

### Fixed

- CI and Release workflows now use `actions/checkout@v7`, which supports
  GitHub repositories using the SHA-256 object format.

## [0.2.0] - 2026-12-16

### Security

- Download links from Confluence (`_links.download`) are resolved only on the
  configured origin and under the configured base path; the bearer token is never
  sent to external URLs.
- `confluence_api` now accepts only paths under `/rest/api` and rejects absolute
  URLs, protocol-relative URLs, query/hash in paths and literal or encoded
  traversal segments.
- `CONFLUENCE_READONLY=1` is now honored when it comes from `~/.pi/agent/.env`
  instead of only the process environment.
- `confluence_download_attachment` requires confirmation before downloading and
  writing local files, and is annotated as destructive instead of read-only.
- Content ids and labels are URL-encoded when building REST paths.
- Uploads and updates check read-only mode before any request or local file read,
  and upload confirmation happens before reading the file.

### Changed

- `confluence_get_page` with `spaceKey` + `title` returns the single page object
  instead of the raw search collection; an empty result throws `Page not found`.
- Confirmation prompts include the affected page id/title/version, label or file
  path.
- Tools are split into `config`, `format`, `client` and `tools/{read,write,attachments,raw}`
  modules with a per-call `ToolCall` context and no shared mutable UI context.
- File I/O is asynchronous, `AbortSignal` is forwarded to `fetch`, and empty
  responses render as empty text instead of `undefined`.
- `confluence_upload_attachment` looks existing attachments up by `filename`
  instead of the first 200 entries, and omits an empty comment field.
- Parameter schemas enforce integer pagination and non-empty ids/labels.
- `typebox` is declared as a host-provided peer dependency and local dev
  dependencies are aligned with Pi 1.10.0.

### Fixed

- `confluence_api` validates/normalizes HTTP methods and rejects bodies on GET/HEAD.
- Invalid JSON responses produce a method/path error instead of a raw `SyntaxError`.
- `confluence_download_attachment` reports missing lookup arguments explicitly.
- Extension adapter returns consistent `details` (`{ result }` / `{ error }`) and
  re-resolves configuration on `session_start`.

### Packaging

- Repository, author and install links point to `mucklorna/pi-confluence-rest`.
- Added `bun run check`, `bun run coverage`, GitHub Actions CI and `SECURITY.md`.
- Added Gitflow guidance, issue/PR templates, CODEOWNERS, Dependabot, a release
  workflow on `v*` tags, `.editorconfig` and `.bun-version`.
- Documented [`pi-env-loader`](https://github.com/mucklorna/pi-env-loader)
  ([npm](https://www.npmjs.com/package/pi-env-loader)) as the recommended way to
  load session environment variables.
- README now has CI/release/license/tests/coverage/tools/TypeScript/Confluence/
  Bun/Pi/security badges, a quick-start flow and a short feature summary.
- Package keywords aligned with GitHub repository topics for discoverability.
- Test suite grew from 18 to 95 tests with 100% line coverage on extension sources.

## [0.1.0] - 2026-12-08

- Initial pi extension for self-hosted Confluence Data Center with typed tools and
  `confluence_api`.
