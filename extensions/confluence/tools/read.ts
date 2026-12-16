/** Read-only Confluence tools. */

import { Type } from "typebox";
import { apiPath, restPath } from "../format.ts";
import type { ConfluenceTool, ToolDeps } from "./types.ts";
import { contentPath, pagination, readOnly } from "./shared.ts";

const idSchema = Type.String({ minLength: 1 });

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
      run: (args, call) =>
        client.json("GET", apiPath("content", "search"), {
          query: {
            cql: args.cql,
            limit: args.limit,
            start: args.start,
            expand: args.expand,
          },
          signal: call.signal,
        }),
    },
    {
      name: "confluence_get_page",
      label: "Confluence get page",
      description: "Read a page by id, or by spaceKey and title, including its storage body and version.",
      parameters: Type.Object({
        id: Type.Optional(idSchema),
        spaceKey: Type.Optional(idSchema),
        title: Type.Optional(idSchema),
        expand: Type.Optional(Type.String()),
      }),
      annotations: readOnly,
      run: async (args, call) => {
        const expand = args.expand ?? "body.storage,version,space";
        const id = typeof args.id === "string" ? args.id.trim() : "";
        if (id) {
          return client.json("GET", contentPath(id), { query: { expand }, signal: call.signal });
        }
        const spaceKey = typeof args.spaceKey === "string" ? args.spaceKey.trim() : "";
        const title = typeof args.title === "string" ? args.title.trim() : "";
        if (!spaceKey || !title) throw new Error("Provide id, or both spaceKey and title.");
        const response = await client.json<{ results?: unknown[] }>("GET", apiPath("content"), {
          query: { spaceKey, title, expand },
          signal: call.signal,
        });
        const page = response?.results?.[0];
        if (!page) throw new Error(`Page not found: ${spaceKey}/${title}.`);
        return page;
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
      run: (args, call) =>
        client.json("GET", apiPath("space"), {
          query: { limit: args.limit, start: args.start, type: args.type },
          signal: call.signal,
        }),
    },
    {
      name: "confluence_list_children",
      label: "Confluence list child pages",
      description: "List the direct child pages of a page.",
      parameters: Type.Object({ id: idSchema, ...pagination }),
      annotations: readOnly,
      run: (args, call) =>
        client.json("GET", contentPath(args.id, "child", "page"), {
          query: { limit: args.limit, start: args.start },
          signal: call.signal,
        }),
    },
    {
      name: "confluence_list_comments",
      label: "Confluence list comments",
      description: "List comments on a page.",
      parameters: Type.Object({ id: idSchema, ...pagination }),
      annotations: readOnly,
      run: (args, call) =>
        client.json("GET", contentPath(args.id, "child", "comment"), {
          query: { limit: args.limit, start: args.start },
          signal: call.signal,
        }),
    },
    {
      name: "confluence_list_attachments",
      label: "Confluence list attachments",
      description: "List attachments on a page, with names, sizes, and download links.",
      parameters: Type.Object({ id: idSchema, ...pagination }),
      annotations: readOnly,
      run: (args, call) =>
        client.json("GET", contentPath(args.id, "child", "attachment"), {
          query: { limit: args.limit, start: args.start, expand: "version" },
          signal: call.signal,
        }),
    },
    {
      name: "confluence_list_labels",
      label: "Confluence list labels",
      description: "List labels on a page.",
      parameters: Type.Object({ id: idSchema }),
      annotations: readOnly,
      run: (args, call) => client.json("GET", contentPath(args.id, "label"), { signal: call.signal }),
    },
    {
      name: "confluence_list_versions",
      label: "Confluence version history",
      description: "List a page's version history (uses the experimental REST API).",
      parameters: Type.Object({ id: idSchema, ...pagination }),
      annotations: readOnly,
      run: (args, call) =>
        client.json("GET", restPath("/rest/experimental", "content", args.id, "version"), {
          query: { limit: args.limit, start: args.start },
          signal: call.signal,
        }),
    },
  ];
}
