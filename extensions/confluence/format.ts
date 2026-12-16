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

function encodePathSegment(segment: string): string {
  if (segment === "" || segment === "." || segment === "..") {
    throw new Error(`Invalid path segment: ${JSON.stringify(segment)}`);
  }
  return encodeURIComponent(segment);
}

/**
 * Build a REST path from a fixed prefix and encoded segments. Use this for
 * every typed tool so ids, labels and filenames cannot alter the endpoint.
 */
export function restPath(prefix: "/rest/api" | "/rest/experimental", ...segments: string[]): string {
  if (segments.length === 0) return prefix;
  return `${prefix}/${segments.map(encodePathSegment).join("/")}`;
}

/** Build a path under `/rest/api` with every segment URL-encoded. */
export function apiPath(...segments: string[]): string {
  return restPath("/rest/api", ...segments);
}

/**
 * Normalize a caller-supplied raw API path and keep it strictly under
 * `/rest/api`. Rejects absolute/protocol-relative URLs, query/hash, backslashes,
 * control characters and literal or percent-encoded traversal segments.
 */
export function normalizeApiPath(input: string): string {
  const raw = input.trim();
  if (!raw) throw new Error("path is empty.");
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith("//")) {
    throw new Error("path must be relative to /rest/api, not an absolute URL.");
  }
  if (raw.includes("\\") || raw.includes("?") || raw.includes("#") || /[\u0000-\u001f\u007f]/.test(raw)) {
    throw new Error("path must not contain query, hash, backslash or control characters.");
  }

  const withSlash = raw.startsWith("/") ? raw : `/${raw}`;
  let candidate: string;
  if (withSlash === "/rest/api" || withSlash.startsWith("/rest/api/")) {
    candidate = withSlash;
  } else if (withSlash.startsWith("/rest/")) {
    throw new Error("path must be under /rest/api.");
  } else {
    candidate = `/rest/api${withSlash}`;
  }

  for (const rawSegment of candidate.split("/").slice(1)) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(rawSegment);
    } catch {
      throw new Error("path has invalid percent-encoding.");
    }
    if (
      decoded === "." ||
      decoded === ".." ||
      decoded.includes("/") ||
      decoded.includes("\\") ||
      /[\u0000-\u001f\u007f]/.test(decoded)
    ) {
      throw new Error("path must not contain traversal or encoded separators.");
    }
  }

  const placeholder = "https://confluence.invalid";
  let url: URL;
  try {
    url = new URL(candidate, placeholder);
  } catch {
    throw new Error("path is not a valid URL path.");
  }
  if (url.origin !== placeholder) {
    throw new Error("path must be relative to /rest/api, not an absolute URL.");
  }
  if (!(url.pathname === "/rest/api" || url.pathname.startsWith("/rest/api/"))) {
    throw new Error("path must stay under /rest/api.");
  }

  return url.pathname;
}

/** Normalize an HTTP method to uppercase and reject non-token characters. */
export function normalizeMethod(method: string): string {
  const normalized = method.trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9-]*$/.test(normalized)) {
    throw new Error(`Invalid HTTP method: ${JSON.stringify(method)}`);
  }
  return normalized;
}

function assertUnderBase(target: URL, base: URL): void {
  if (target.origin !== base.origin) {
    throw new Error("Download URL must stay on the Confluence origin.");
  }
  const basePath = base.pathname.replace(/\/+$/, "");
  if (basePath && basePath !== "/" && !(target.pathname === basePath || target.pathname.startsWith(`${basePath}/`))) {
    throw new Error("Download URL must stay under the Confluence base path.");
  }
}

/**
 * Resolve a link from a Confluence response into a safe download URL. Only
 * http(s) URLs on the configured origin and under the configured base path
 * are allowed, so the bearer token can never be sent to another host.
 */
export function resolveDownloadUrl(base: string, link: string): string {
  const raw = link.trim();
  if (!raw) throw new Error("Download link is empty.");
  if (raw.startsWith("//")) throw new Error("Download link must not be protocol-relative.");
  if (raw.includes("\\")) throw new Error("Download link must not contain a backslash.");

  let baseUrl: URL;
  try {
    baseUrl = new URL(base);
  } catch {
    throw new Error("Confluence base URL is not a valid URL.");
  }
  if (baseUrl.protocol !== "http:" && baseUrl.protocol !== "https:") {
    throw new Error("Confluence base URL must use http or https.");
  }

  let target: URL;
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
    try {
      target = new URL(raw);
    } catch {
      throw new Error("Download link is not a valid URL.");
    }
    if (target.protocol !== "http:" && target.protocol !== "https:") {
      throw new Error("Download link must use http or https.");
    }
    if (target.username || target.password) {
      throw new Error("Download link must not contain credentials.");
    }
  } else {
    try {
      target = new URL(buildUrl(base, raw));
    } catch {
      throw new Error("Download link is not a valid URL.");
    }
  }

  assertUnderBase(target, baseUrl);
  return target.toString();
}

/** Extract the filename from a local path; reject directories and empty paths. */
export function fileNameFromPath(filePath: string): string {
  if (!filePath || /[\\/]$/.test(filePath)) {
    throw new Error("File path must point to a file, not a directory.");
  }
  const name = filePath.split(/[\\/]/).pop() ?? "";
  if (!name) throw new Error("File path has no filename.");
  return name;
}

/** Render a tool result for the model: undefined becomes empty text, never "undefined". */
export function formatResult(value: unknown): string {
  if (value === undefined) return "";
  if (typeof value === "string") return value;
  const json = JSON.stringify(value, null, 2);
  return json ?? String(value);
}
