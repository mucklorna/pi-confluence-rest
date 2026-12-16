/**
 * Confluence extension entry point.
 *
 * The client is created lazily so the extension loads even when Confluence is
 * not configured; the error surfaces only when a tool is called. Confirmation
 * is bound to each invocation's ExtensionContext, so parallel calls cannot
 * share mutable context, and a missing UI means "refuse", keeping writes safe
 * in non-interactive modes.
 */

import { readFile, writeFile } from "node:fs/promises";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createClient, type ConfluenceClient } from "./client.ts";
import { resolveConfig } from "./config.ts";
import { formatResult } from "./format.ts";
import { createTools, type ToolCall } from "./tools/index.ts";

/** Optional dependency overrides used by tests to avoid process env, fs and network. */
export interface ConfluenceExtensionOverrides {
  resolveClient?: () => ConfluenceClient;
  readFile?: (path: string) => Promise<Uint8Array>;
  writeFile?: (path: string, data: Uint8Array) => Promise<void>;
}

/**
 * Register all Confluence tools on a Pi ExtensionAPI. The default export calls
 * this with no overrides; tests inject a fake client and file helpers.
 */
export function registerConfluenceExtension(
  pi: ExtensionAPI,
  overrides: ConfluenceExtensionOverrides = {},
): void {
  let cached: ConfluenceClient | undefined;
  const getClient = () =>
    (cached ??= (overrides.resolveClient ?? (() => createClient(resolveConfig())))());

  const client: ConfluenceClient = {
    get config() {
      return getClient().config;
    },
    json: (...args) => getClient().json(...args),
    upload: (...args) => getClient().upload(...args),
    download: (...args) => getClient().download(...args),
  };

  pi.on("session_start", () => {
    cached = undefined;
  });

  const tools = createTools({
    client,
    readFile: overrides.readFile ?? (async (path) => new Uint8Array(await readFile(path))),
    writeFile:
      overrides.writeFile ??
      (async (path, data) => {
        await writeFile(path, data);
      }),
  });

  for (const tool of tools) {
    pi.registerTool({
      name: tool.name,
      label: tool.label,
      description: tool.description,
      parameters: tool.parameters,
      annotations: tool.annotations,
      execute: async (_toolCallId, params, signal, _onUpdate, ctx) => {
        const call: ToolCall = {
          signal,
          confirm: async (action) => (ctx.hasUI ? ctx.ui.confirm("Confluence", `${action}?`) : false),
        };
        try {
          const result = await tool.run(params, call);
          return {
            content: [{ type: "text", text: formatResult(result) }],
            details: { result },
          };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return {
            content: [{ type: "text", text: message }],
            details: { error: message },
            isError: true,
          };
        }
      },
    });
  }
}

export default function (pi: ExtensionAPI): void {
  registerConfluenceExtension(pi);
}
