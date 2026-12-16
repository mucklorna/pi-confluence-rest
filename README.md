# pi-confluence

A pi extension for a self-hosted **Confluence Data Center** instance. It exposes
typed tools for the common operations and one raw passthrough
(`confluence_api`) that reaches every REST endpoint.

## Install

```bash
pi install git:github.com/mucklorna/pi-confluence-rest
```

Or load once, without installing:

```bash
pi -e ./extensions/confluence/index.ts
```

## Configuration

Set these in the environment (the `env-loader` extension does this per session
from `~/.pi/agent/.env`); the extension falls back to reading that file itself:

| Variable | Meaning |
|---|---|
| `CONFLUENCE_URL` | instance base, no trailing slash (e.g. `https://confluence.example.com`) |
| `CONFLUENCE_TOKEN` | a Personal Access Token |
| `CONFLUENCE_READONLY` | `1` disables every write |

Verify with `confluence_api` on `/rest/api/user/current`.

## Tools

**Read**

| Tool | Purpose |
|---|---|
| `confluence_search` | CQL search |
| `confluence_get_page` | page by id, or spaceKey + title (body + version) |
| `confluence_list_spaces` | list spaces |
| `confluence_list_children` | child pages |
| `confluence_list_comments` | comments on a page |
| `confluence_list_attachments` | attachments on a page |
| `confluence_list_labels` | labels on a page |
| `confluence_list_versions` | page version history |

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

- Every write goes through a confirmation prompt. Without a UI (print mode),
  writes are refused.
- `CONFLUENCE_READONLY=1` blocks all writes, including `confluence_api`.
- `confluence_api` rejects absolute URLs; paths stay under `/rest/api`.
- The token is never logged; error messages carry no values.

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
bun install
bun test
node tests/typecheck.mjs
```

## License

MIT
