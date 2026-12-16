/** Raw REST escape hatch for endpoints without a dedicated tool. */

import { Type } from "typebox";
import { isWriteMethod } from "../format.ts";
import type { ConfluenceTool, ToolDeps } from "./types.ts";
import { guardedWrite } from "./policy.ts";

/** Create the raw `confluence_api` tool definition. */
export function createRawTools(deps: ToolDeps): ConfluenceTool[] {
  const { client } = deps;

  return [
    {
      name: "confluence_api",
      label: "Confluence raw API",
      description: "Call any Confluence REST endpoint under /rest/api. Escape hatch for everything without a dedicated tool.",
      parameters: Type.Object({
        method: Type.String({ description: "GET, POST, PUT, DELETE, ..." }),
        path: Type.String({ description: "Path under /rest/api, e.g. /content/123" }),
        query: Type.Optional(Type.Record(Type.String(), Type.String())),
        body: Type.Optional(Type.Unknown()),
      }),
      annotations: {},
      run: async (args, call) => {
        if (/^https?:\/\//i.test(args.path)) throw new Error("path must be relative to /rest/api, not an absolute URL.");
        const path = args.path.startsWith("/rest/") ? args.path : `/rest/api${args.path.startsWith("/") ? "" : "/"}${args.path}`;
        if (isWriteMethod(args.method)) {
          return guardedWrite(client, call, `api ${args.method} ${path}`, args.method, path, {
            query: args.query,
            body: args.body,
          });
        }
        return client.json(args.method, path, { query: args.query, body: args.body, signal: call.signal });
      },
    },
  ];
}
