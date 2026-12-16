/** Pure helpers for building Confluence REST requests. No I/O here. */

export type QueryValue = string | number | boolean | undefined;

/**
 * Join a base URL, a REST path, and a query object.
 *
 * Values are URL-encoded by `URLSearchParams`, so CQL and titles can be passed
 * as-is. `undefined` values are dropped, which lets callers forward optional
 * arguments without building the object conditionally.
 */
export function buildUrl(base: string, path: string, query?: Record<string, QueryValue>): string {
  const trimmedBase = base.replace(/\/+$/, "");
  const url = `${trimmedBase}${path.startsWith("/") ? path : `/${path}`}`;
  if (!query) return url;

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined) continue;
    params.append(key, String(value));
  }
  const queryString = params.toString();
  return queryString ? `${url}?${queryString}` : url;
}

/**
 * Whether an HTTP method changes state. Used to decide if a call needs the
 * write confirmation; `OPTIONS`/`HEAD` are treated as reads.
 */
export function isWriteMethod(method: string): boolean {
  return !["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase());
}

/**
 * The version number a Confluence update must send: the current number plus one.
 * Reusing the current number makes Confluence answer 409.
 */
export function nextVersion(current: number): number {
  return current + 1;
}

/** Turn a link from a response (`_links.webui`, `_links.download`) into a full URL. */
export function absoluteUrl(base: string, link: string): string {
  if (/^https?:\/\//i.test(link)) return link;
  const trimmedBase = base.replace(/\/+$/, "");
  return `${trimmedBase}${link.startsWith("/") ? link : `/${link}`}`;
}
