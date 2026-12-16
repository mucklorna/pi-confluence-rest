/** Compose all Confluence tool definitions in stable registration order. */

import type { ConfluenceTool, ToolDeps } from "./types.ts";
import { createReadTools } from "./read.ts";
import { createWriteTools } from "./write.ts";
import { createAttachmentTools } from "./attachments.ts";
import { createRawTools } from "./raw.ts";

/** Build all tools for the given dependencies. */
export function createTools(deps: ToolDeps): ConfluenceTool[] {
  return [
    ...createReadTools(deps),
    ...createWriteTools(deps),
    ...createAttachmentTools(deps),
    ...createRawTools(deps),
  ];
}

export type { ConfluenceTool, ToolCall, ToolDeps } from "./types.ts";
