/**
 * Thin Confluence REST client.
 *
 * The client is the only place that talks HTTP. It is created with an injected
 * `fetch`, so tests exercise headers, bodies, and error mapping without a
 * network. Files for upload are read by the tools and passed in as bytes.
 */

import { buildUrl, isWriteMethod, normalizeMethod, resolveDownloadUrl, type QueryValue } from "./format.ts";
import type { ConfluenceConfig } from "./config.ts";

export type { ConfluenceConfig } from "./config.ts";

/** Error carrying the HTTP status and a short, value-free description. */
export class ConfluenceError extends Error {
  constructor(
    readonly status: number,
    method: string,
    path: string,
    detail: string,
  ) {
    const hint =
      status === 401
        ? " (check CONFLUENCE_TOKEN)"
        : status === 403
          ? " (no access for this token's user)"
          : "";
    const body = detail ? `: ${detail.slice(0, 300)}` : "";
    super(`Confluence ${method} ${path} → HTTP ${status}${hint}${body}`);
    this.name = "ConfluenceError";
  }
}

/** Injectable fetch implementation used by the client and tests. */
export interface FetchLike {
  (url: string, init?: RequestInit): Promise<Response>;
}

/** One local file to send as multipart form data. */
export interface UploadFile {
  filename: string;
  data: Uint8Array;
  contentType?: string;
}

/** Options accepted by every JSON REST request. */
export interface RequestOptions {
  query?: Record<string, QueryValue>;
  body?: unknown;
  signal?: AbortSignal;
}

/** Typed surface over Confluence REST shared by tools. */
export interface ConfluenceClient {
  config: ConfluenceConfig;
  json<T = unknown>(method: string, path: string, options?: RequestOptions): Promise<T>;
  upload<T = unknown>(
    path: string,
    files: UploadFile[],
    fields?: Record<string, string>,
    options?: { signal?: AbortSignal },
  ): Promise<T>;
  download(url: string, options?: { signal?: AbortSignal }): Promise<Uint8Array>;
}

function assertWithinBase(base: string, target: string, requireRest = false): void {
  let baseUrl: URL;
  try {
    baseUrl = new URL(base);
  } catch {
    throw new Error("CONFLUENCE_URL must be a valid http(s) URL.");
  }
  if (baseUrl.protocol !== "http:" && baseUrl.protocol !== "https:") {
    throw new Error("CONFLUENCE_URL must use http or https.");
  }
  let targetUrl: URL;
  try {
    targetUrl = new URL(target);
  } catch {
    throw new Error("Request URL is invalid.");
  }
  if (targetUrl.origin !== baseUrl.origin) {
    throw new Error("Request URL must stay on the Confluence origin.");
  }
  const basePath = baseUrl.pathname.replace(/\/+$/, "");
  if (basePath && basePath !== "/" && !(targetUrl.pathname === basePath || targetUrl.pathname.startsWith(`${basePath}/`))) {
    throw new Error("Request URL must stay under the Confluence base path.");
  }
  if (requireRest) {
    const restPrefix = `${basePath}/rest/`.replace(/^\/+/, "/");
    if (!(targetUrl.pathname.startsWith(restPrefix) || targetUrl.pathname === `${basePath}/rest`.replace(/^\/+/, "/"))) {
      throw new Error("Request URL must stay under the Confluence base path and REST API.");
    }
  }
}

function parseJson<T>(text: string, method: string, path: string): T {
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Confluence ${method} ${path} returned invalid JSON.`);
  }
}

/**
 * Create a client bound to one resolved configuration.
 * `deps.fetch` is injectable so tests never hit the network.
 */
export function createClient(
  config: ConfluenceConfig,
  deps: { fetch?: FetchLike } = {},
): ConfluenceClient {
  const fetchImpl = deps.fetch ?? fetch;
  const authHeaders = { Authorization: `Bearer ${config.token}` };

  async function send(url: string, init: RequestInit, method: string, path: string): Promise<Response> {
    const response = await fetchImpl(url, init);
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new ConfluenceError(response.status, method, path, detail);
    }
    return response;
  }

  return {
    config,

    async json<T = unknown>(method: string, path: string, options: RequestOptions = {}) {
      const normalizedMethod = normalizeMethod(method);
      if (options.body !== undefined && (normalizedMethod === "GET" || normalizedMethod === "HEAD")) {
        throw new Error(`${normalizedMethod} requests cannot have a body.`);
      }
      const url = buildUrl(config.baseUrl, path, options.query);
      assertWithinBase(config.baseUrl, url, true);
      const hasBody = options.body !== undefined;
      const response = await send(
        url,
        {
          method: normalizedMethod,
          headers: {
            ...authHeaders,
            Accept: "application/json",
            // Confluence answers some writes (for example watch) with 403
            // "XSRF check failed" unless this header is present; harmless for the rest.
            ...(isWriteMethod(normalizedMethod) ? { "X-Atlassian-Token": "nocheck" } : {}),
            ...(hasBody ? { "Content-Type": "application/json" } : {}),
          },
          body: hasBody ? JSON.stringify(options.body) : undefined,
          signal: options.signal,
        },
        normalizedMethod,
        path,
      );
      return parseJson<T>(await response.text(), normalizedMethod, path);
    },

    async upload<T = unknown>(
      path: string,
      files: UploadFile[],
      fields: Record<string, string> = {},
      options: { signal?: AbortSignal } = {},
    ) {
      const form = new FormData();
      for (const [key, value] of Object.entries(fields)) form.append(key, value);
      for (const file of files) {
        form.append(
          "file",
          new Blob([file.data as BlobPart], file.contentType ? { type: file.contentType } : undefined),
          file.filename,
        );
      }
      const url = buildUrl(config.baseUrl, path);
      assertWithinBase(config.baseUrl, url, true);
      const response = await send(
        url,
        {
          method: "POST",
          // Confluence rejects multipart writes without this CSRF header.
          headers: { ...authHeaders, Accept: "application/json", "X-Atlassian-Token": "nocheck" },
          body: form,
          signal: options.signal,
        },
        "POST",
        path,
      );
      return parseJson<T>(await response.text(), "POST", path);
    },

    async download(url, options = {}) {
      const safe = resolveDownloadUrl(config.baseUrl, url);
      assertWithinBase(config.baseUrl, safe);
      const response = await send(safe, { method: "GET", headers: authHeaders, signal: options.signal }, "GET", url);
      return new Uint8Array(await response.arrayBuffer());
    },
  };
}
