/** Shared schemas, annotations and path builders for Confluence tools. */

import { Type } from "typebox";
import { apiPath } from "../format.ts";
import type { ConfluenceTool } from "./types.ts";

/** Build `/rest/api/content/{id}` with an encoded id and optional encoded suffixes. */
export function contentPath(id: string, ...segments: string[]): string {
  return apiPath("content", id, ...segments);
}

/** Wrap a storage-format body the way Confluence expects it. */
export function storageBody(value: string) {
  return { storage: { value, representation: "storage" } };
}

export const readOnly: Pick<ConfluenceTool, "annotations">["annotations"] = { readOnlyHint: true };
export const destructive: Pick<ConfluenceTool, "annotations">["annotations"] = { destructiveHint: true };

/** Shared pagination fields for list tools. */
export const pagination = {
  limit: Type.Optional(Type.Integer({ minimum: 1 })),
  start: Type.Optional(Type.Integer({ minimum: 0 })),
};
