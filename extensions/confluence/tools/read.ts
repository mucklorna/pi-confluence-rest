/** Read-only Confluence tools. */

import { Type } from "typebox";
import type { ConfluenceTool, ToolDeps } from "./types.ts";
import { pagination, readOnly } from "./shared.ts";

/** Create the read-only tool definitions bound to the injected client. */
export function createReadTools(deps: ToolDeps): ConfluenceTool[] {
  const { client } = deps;

  return [
    {
      name: "confluence_search",
      label: "Confluence search",
      description: "Search Confluence with CQL, e.g. 'space = \"DOC\" AND type = page AND text ~ \"deploy\"'.",
      parameters: Type.Object({
        cql: Type.String({ description: "CQL query" }),
        limit: pagination.limit,
        start: pagination.start,
        expand: Type.Optional(Type.String()),
      }),
      annotations: readOnly,
      run: (args, call) => client.json("GET", "/rest/api/content/search", { query: args, signal: call.signal }),
    },
    {
      name: "confluence_get_page",
      label: "Confluence get page",
      description: "Read a page by id, or by spaceKey and title, including its storage body and version.",
      parameters: Type.Object({
        id: Type.Optional(Type.String()),
        spaceKey: Type.Optional(Type.String()),
        title: Type.Optional(Type.String()),
        expand: Type.Optional(Type.String()),
      }),
      annotations: readOnly,
      run: async (args, call) => {
        const expand = args.expand ?? "body.storage,version,space";
        if (args.id) return client.json("GET", `/rest/api/content/${args.id}`, { query: { expand }, signal: call.signal });
        if (!args.spaceKey || !args.title) throw new Error("Provide id, or both spaceKey and title.");
        return client.json("GET", "/rest/api/content", {
          query: { spaceKey: args.spaceKey, title: args.title, expand },
          signal: call.signal,
        });
      },
    },
    {
      name: "confluence_list_spaces",
      label: "Confluence list spaces",
      description: "List spaces.",
      parameters: Type.Object({
        limit: pagination.limit,
        start: pagination.start,
        type: Type.Optional(Type.String()),
      }),
      annotations: readOnly,
      run: (args, call) => client.json("GET", "/rest/api/space", { query: args, signal: call.signal }),
    },
    {
      name: "confluence_list_children",
      label: "Confluence list child pages",
      description: "List the direct child pages of a page.",
      parameters: Type.Object({ id: Type.String(), ...pagination }),
      annotations: readOnly,
      run: (args, call) =>
        client.json("GET", `/rest/api/content/${args.id}/child/page`, {
          query: { limit: args.limit, start: args.start },
          signal: call.signal,
        }),
    },
    {
      name: "confluence_list_comments",
      label: "Confluence list comments",
      description: "List comments on a page.",
      parameters: Type.Object({ id: Type.String(), ...pagination }),
      annotations: readOnly,
      run: (args, call) =>
        client.json("GET", `/rest/api/content/${args.id}/child/comment`, {
          query: { limit: args.limit, start: args.start },
          signal: call.signal,
        }),
    },
    {
      name: "confluence_list_attachments",
      label: "Confluence list attachments",
      description: "List attachments on a page, with names, sizes, and download links.",
      parameters: Type.Object({ id: Type.String(), ...pagination }),
      annotations: readOnly,
      run: (args, call) =>
        client.json("GET", `/rest/api/content/${args.id}/child/attachment`, {
          query: { limit: args.limit, start: args.start, expand: "version" },
          signal: call.signal,
        }),
    },
    {
      name: "confluence_list_labels",
      label: "Confluence list labels",
      description: "List labels on a page.",
      parameters: Type.Object({ id: Type.String() }),
      annotations: readOnly,
      run: (args, call) =>
        client.json("GET", `/rest/api/content/${args.id}/label`, { signal: call.signal }),
    },
    {
      name: "confluence_list_versions",
      label: "Confluence version history",
      description: "List a page's version history (uses the experimental REST API).",
      parameters: Type.Object({ id: Type.String(), ...pagination }),
      annotations: readOnly,
      run: (args, call) =>
        client.json("GET", `/rest/experimental/content/${args.id}/version`, {
          query: { limit: args.limit, start: args.start },
          signal: call.signal,
        }),
    },
  ];
}
