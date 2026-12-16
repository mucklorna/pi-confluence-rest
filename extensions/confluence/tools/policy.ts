/** Single place for write policy: read-only check, confirmation and request. */

import type { ConfluenceClient, RequestOptions } from "../client.ts";
import type { ToolCall } from "./types.ts";

/** Refuse a Confluence mutation in read-only mode before any request is made. */
export function assertWritable(client: ConfluenceClient, action: string): void {
  if (client.config.readOnly) {
    throw new Error(`Read-only mode (CONFLUENCE_READONLY=1): refused "${action}".`);
  }
}

/** Ask the user to confirm an action; a declined prompt throws Cancelled. */
export async function confirmAction(call: ToolCall, action: string): Promise<void> {
  if (!(await call.confirm(action))) throw new Error(`Cancelled: "${action}".`);
}

/** State-changing request: assert read-only, confirm, then send with the call signal. */
export async function guardedWrite<T>(
  client: ConfluenceClient,
  call: ToolCall,
  action: string,
  method: string,
  path: string,
  options: Omit<RequestOptions, "signal"> = {},
): Promise<T> {
  assertWritable(client, action);
  await confirmAction(call, action);
  return client.json<T>(method, path, { ...options, signal: call.signal });
}
