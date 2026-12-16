# Security Policy

## Reporting a vulnerability

Please do not open a public issue for security problems. Use GitHub's private
vulnerability reporting (Security → Advisories → Report a vulnerability) in
`mucklorna/pi-confluence-rest`.

Never include Confluence tokens, private instance URLs or page content in a
public issue. If you must share logs, redact `CONFLUENCE_TOKEN` and any cookies
or authorization headers first.

## Scope

The extension handles a Confluence Personal Access Token (`CONFLUENCE_TOKEN`).
Relevant security properties:

- the token is sent only to the origin and base path derived from `CONFLUENCE_URL`;
- download links are validated to stay on the same origin and base path;
- `confluence_api` paths stay under `/rest/api`;
- every Confluence write and every local file write requires user confirmation;
- `CONFLUENCE_READONLY=1` blocks Confluence mutations, including `confluence_api`;
- the token is never logged and error messages do not include environment values.

Out of scope: vulnerabilities in Pi itself, Confluence Data Center, or a
compromised `CONFLUENCE_URL` / `CONFLUENCE_TOKEN` configuration.
