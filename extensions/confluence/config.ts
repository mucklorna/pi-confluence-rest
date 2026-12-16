/**
 * Confluence connection configuration.
 *
 * Reads the process environment first and falls back to `~/.pi/agent/.env`
 * (where pi-env-loader keeps session values), so the extension also works when
 * pi-env-loader is not installed. Errors name the missing key, never its value.
 */

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Resolved connection settings for one Confluence Data Center instance. */
export interface ConfluenceConfig {
  /** Instance base URL without a trailing slash and without query/hash. */
  baseUrl: string;
  /** Personal Access Token. */
  token: string;
  /** When true, every Confluence write is refused before any request is made. */
  readOnly: boolean;
}

/** Environment map used for config resolution (usually `process.env`). */
export type Env = Record<string, string | undefined>;

/** Where pi-env-loader keeps the values; used only when the process env lacks them. */
const DEFAULT_ENV_FILE = join(homedir(), ".pi", "agent", ".env");

/** Read a dotenv file; return undefined when it cannot be read. */
export function readEnvFile(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

/** Minimal dotenv reader: `KEY=VALUE`, optional `export`, optional quotes. */
export function parseDotenv(content: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const line of content.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[match[1]] = value;
  }
  return values;
}

function normalizeBaseUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("CONFLUENCE_URL must be a valid http(s) URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("CONFLUENCE_URL must use http or https.");
  }
  if (url.username || url.password) {
    throw new Error("CONFLUENCE_URL must not contain credentials.");
  }
  if (url.search || url.hash) {
    throw new Error("CONFLUENCE_URL must not contain query or hash.");
  }
  return raw.replace(/\/+$/, "");
}

/**
 * Resolve the instance URL, token and read-only flag, preferring the process
 * environment and falling back to `~/.pi/agent/.env`. Empty env values fall
 * back to the file. Throws a message naming the missing key, never its value.
 */
export function resolveConfig(
  env: Env = process.env,
  readDotenv: (path: string) => string | undefined = readEnvFile,
): ConfluenceConfig {
  let baseUrl = env.CONFLUENCE_URL?.trim() ?? "";
  let token = env.CONFLUENCE_TOKEN?.trim() ?? "";
  let readOnlyRaw = env.CONFLUENCE_READONLY?.trim() ?? "";

  if (!baseUrl || !token || !readOnlyRaw) {
    const content = readDotenv(DEFAULT_ENV_FILE);
    if (content) {
      const parsed = parseDotenv(content);
      baseUrl = baseUrl || parsed.CONFLUENCE_URL?.trim() || "";
      token = token || parsed.CONFLUENCE_TOKEN?.trim() || "";
      readOnlyRaw = readOnlyRaw || parsed.CONFLUENCE_READONLY?.trim() || "";
    }
  }

  if (!baseUrl) throw new Error("CONFLUENCE_URL is not set (env or ~/.pi/agent/.env)");
  if (!token) throw new Error("CONFLUENCE_TOKEN is not set (env or ~/.pi/agent/.env)");
  return {
    baseUrl: normalizeBaseUrl(baseUrl),
    token,
    readOnly: readOnlyRaw === "1",
  };
}
