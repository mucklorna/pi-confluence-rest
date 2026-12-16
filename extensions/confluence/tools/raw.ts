/** Raw REST escape hatch for endpoints without a dedicated tool. */

import { Type } from "typebox";
import { isWriteMethod, normalizeApiPath, normalizeMethod } from "../format.ts";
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
        method: Type.String({ minLength: 1, description: "GET, POST, PUT, DELETE, ..." }),
        path: Type.String({ minLength: 1, description: "Path under /rest/api, e.g. /content/123" }),
        query: Type.Optional(Type.Record(Type.String(), Type.String())),
        body: Type.Optional(Type.Unknown()),
      }),
      annotations: {},
      run: async (args, call) => {
        const method = normalizeMethod(args.method);
        const path = normalizeApiPath(args.path);
        if (args.body !== undefined && (method === "GET" || method === "HEAD")) {
          throw new Error(`${method} requests cannot have a body.`);
        }
        if (isWriteMethod(method)) {
          return guardedWrite(client, call, `API ${method} ${path}`, method, path, {
            query: args.query,
            body: args.body,
          });
        }
        return client.json(method, path, { query: args.query, body: args.body, signal: call.signal });
      },
    },
  ];
}
