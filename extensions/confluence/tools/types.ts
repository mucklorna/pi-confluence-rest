/** Shared tool contracts between domain modules and the Pi adapter. */

import type { TSchema } from "typebox";
import type { ConfluenceClient } from "../client.ts";

/** Injected dependencies used by every tool definition. */
export interface ToolDeps {
  client: ConfluenceClient;
  readFile: (path: string) => Promise<Uint8Array>;
  writeFile: (path: string, data: Uint8Array) => Promise<void>;
}

/** Per-invocation context: confirmation bound to the call's Pi context and its signal. */
export interface ToolCall {
  confirm: (action: string) => Promise<boolean>;
  signal?: AbortSignal;
}

/** Tool definition independent of the Pi Extension API for direct unit tests. */
export interface ConfluenceTool {
  name: string;
  label: string;
  description: string;
  parameters: TSchema;
  annotations: { readOnlyHint?: boolean; destructiveHint?: boolean };
  run: (args: any, call: ToolCall) => Promise<unknown>;
}
