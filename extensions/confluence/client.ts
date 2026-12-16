/**
 * Config resolution and a thin Confluence REST client.
 *
 * The client is the only place that talks HTTP. It is created with an injected
 * `fetch`, so tests exercise headers, bodies, and error mapping without a
 * network. Files for upload are read by the tools and passed in as bytes.
 */

import { buildUrl, isWriteMethod, type QueryValue } from "./format.ts";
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

export interface FetchLike {
  (url: string, init?: RequestInit): Promise<Response>;
}

export interface UploadFile {
  filename: string;
  data: Uint8Array;
  contentType?: string;
}

export interface ConfluenceClient {
  config: ConfluenceConfig;
  json<T = unknown>(
    method: string,
    path: string,
    options?: { query?: Record<string, QueryValue>; body?: unknown },
  ): Promise<T>;
  upload<T = unknown>(
    path: string,
    files: UploadFile[],
    fields?: Record<string, string>,
  ): Promise<T>;
  download(url: string): Promise<Uint8Array>;
}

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

    async json<T = unknown>(
      method: string,
      path: string,
      options: { query?: Record<string, QueryValue>; body?: unknown } = {},
    ) {
      const url = buildUrl(config.baseUrl, path, options.query);
      const hasBody = options.body !== undefined;
      const response = await send(
        url,
        {
          method,
          headers: {
            ...authHeaders,
            Accept: "application/json",
            // Confluence answers some writes (for example watch) with 403
            // "XSRF check failed" unless this header is present; harmless for the rest.
            ...(isWriteMethod(method) ? { "X-Atlassian-Token": "nocheck" } : {}),
            ...(hasBody ? { "Content-Type": "application/json" } : {}),
          },
          body: hasBody ? JSON.stringify(options.body) : undefined,
        },
        method,
        path,
      );
      const text = await response.text();
      return (text ? JSON.parse(text) : undefined) as T;
    },

    async upload<T = unknown>(path: string, files: UploadFile[], fields: Record<string, string> = {}) {
      const form = new FormData();
      for (const [key, value] of Object.entries(fields)) form.append(key, value);
      for (const file of files) {
        form.append(
          "file",
          new Blob([file.data as BlobPart], file.contentType ? { type: file.contentType } : undefined),
          file.filename,
        );
      }
      const response = await send(
        buildUrl(config.baseUrl, path),
        {
          method: "POST",
          // Confluence rejects multipart writes without this CSRF header.
          headers: { ...authHeaders, "X-Atlassian-Token": "nocheck" },
          body: form,
        },
        "POST",
        path,
      );
      const text = await response.text();
      return (text ? JSON.parse(text) : undefined) as T;
    },

    async download(url) {
      const absolute = /^https?:\/\//i.test(url) ? url : buildUrl(config.baseUrl, url);
      const response = await send(absolute, { method: "GET", headers: authHeaders }, "GET", url);
      return new Uint8Array(await response.arrayBuffer());
    },
  };
}
