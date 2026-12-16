/**
 * Confluence extension entry point.
 *
 * The client is created lazily so the extension loads even when Confluence is
 * not configured; the error surfaces only when a tool is called. `confirm` is
 * resolved per call from the tool context, and a missing UI means "refuse",
 * which keeps writes safe in non-interactive modes.
 */

import { readFileSync, writeFileSync } from "node:fs";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { createClient, type ConfluenceClient } from "./client.ts";
import { resolveConfig } from "./config.ts";
import { createTools } from "./tools.ts";

/** A client whose config is resolved on first use, not at extension load. */
function lazyClient(resolve: () => ConfluenceClient): ConfluenceClient {
  let client: ConfluenceClient | undefined;
  const get = () => (client ??= resolve());
  return {
    get config() {
      return get().config;
    },
    json: (...args) => get().json(...args),
    upload: (...args) => get().upload(...args),
    download: (...args) => get().download(...args),
  };
}

export default function (pi: ExtensionAPI): void {
  let activeContext: ExtensionContext | undefined;
  const client = lazyClient(() => createClient(resolveConfig()));

  const tools = createTools({
    client,
    confirm: async (action) => {
      if (!activeContext?.hasUI) return false; // no UI → refuse writes
      return activeContext.ui.confirm("Confluence", `${action}?`);
    },
    readFile: (path) => readFileSync(path),
    writeFile: (path, data) => writeFileSync(path, data),
  });

  for (const tool of tools) {
    pi.registerTool({
      name: tool.name,
      label: tool.label,
      description: tool.description,
      parameters: tool.parameters,
      annotations: tool.annotations,
      execute: async (_toolCallId, params, _signal, _onUpdate, ctx) => {
        activeContext = ctx;
        try {
          const result = await tool.run(params);
          return {
            content: [{ type: "text", text: typeof result === "string" ? result : JSON.stringify(result, null, 2) }],
            details: { result },
          };
        } catch (error) {
          return {
            content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }],
            details: {},
            isError: true,
          };
        }
      },
    });
  }
}
