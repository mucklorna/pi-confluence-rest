/** State-changing Confluence tools (pages, comments, labels, watch). */

import { Type } from "typebox";
import { nextVersion } from "../format.ts";
import type { ConfluenceClient } from "../client.ts";
import type { ConfluenceTool, ToolCall, ToolDeps } from "./types.ts";
import { destructive, storageBody } from "./shared.ts";
import { guardedWrite } from "./policy.ts";

function currentPage(client: ConfluenceClient, call: ToolCall, id: string) {
  return client.json<{ title: string; version: { number: number } }>("GET", `/rest/api/content/${id}`, {
    query: { expand: "version" },
    signal: call.signal,
  });
}

/** Create the state-changing tool definitions bound to the injected client. */
export function createWriteTools(deps: ToolDeps): ConfluenceTool[] {
  const { client } = deps;

  return [
    {
      name: "confluence_create_page",
      label: "Confluence create page",
      description: "Create a page. Body is Confluence storage format (XHTML).",
      parameters: Type.Object({
        spaceKey: Type.String(),
        title: Type.String(),
        body: Type.String({ description: "Storage-format XHTML" }),
        parentId: Type.Optional(Type.String()),
      }),
      annotations: {},
      run: (args, call) =>
        guardedWrite(client, call, "create page", "POST", "/rest/api/content", {
          body: {
            type: "page",
            title: args.title,
            space: { key: args.spaceKey },
            body: storageBody(args.body),
            ...(args.parentId ? { ancestors: [{ id: args.parentId }] } : {}),
          },
        }),
    },
    {
      name: "confluence_update_page",
      label: "Confluence update page",
      description: "Replace a page's body. The version number is incremented automatically.",
      parameters: Type.Object({ id: Type.String(), title: Type.Optional(Type.String()), body: Type.String() }),
      annotations: {},
      run: async (args, call) => {
        const current = await currentPage(client, call, args.id);
        return guardedWrite(client, call, "update page", "PUT", `/rest/api/content/${args.id}`, {
          body: {
            id: args.id,
            type: "page",
            title: args.title ?? current.title,
            version: { number: nextVersion(current.version.number) },
            body: storageBody(args.body),
          },
        });
      },
    },
    {
      name: "confluence_revert_page",
      label: "Confluence revert page",
      description: "Restore an older version's body as a new version (Confluence has no revert endpoint).",
      parameters: Type.Object({ id: Type.String(), version: Type.Number() }),
      annotations: destructive,
      run: async (args, call) => {
        const [current, old] = await Promise.all([
          currentPage(client, call, args.id),
          client.json<{ body: { storage: { value: string } } }>("GET", `/rest/api/content/${args.id}`, {
            query: { version: args.version, expand: "body.storage" },
            signal: call.signal,
          }),
        ]);
        return guardedWrite(client, call, "revert page", "PUT", `/rest/api/content/${args.id}`, {
          body: {
            id: args.id,
            type: "page",
            title: current.title,
            version: { number: nextVersion(current.version.number) },
            body: storageBody(old.body.storage.value),
          },
        });
      },
    },
    {
      name: "confluence_delete_page",
      label: "Confluence delete page",
      description: "Move a page to the trash.",
      parameters: Type.Object({ id: Type.String() }),
      annotations: destructive,
      run: (args, call) => guardedWrite(client, call, "delete page", "DELETE", `/rest/api/content/${args.id}`),
    },
    {
      name: "confluence_add_comment",
      label: "Confluence add comment",
      description: "Add a comment to a page. Body is storage-format XHTML.",
      parameters: Type.Object({ pageId: Type.String(), body: Type.String() }),
      annotations: {},
      run: (args, call) =>
        guardedWrite(client, call, "add comment", "POST", "/rest/api/content", {
          body: { type: "comment", container: { id: args.pageId, type: "page" }, body: storageBody(args.body) },
        }),
    },
    {
      name: "confluence_update_comment",
      label: "Confluence update comment",
      description: "Replace a comment's body (version incremented automatically).",
      parameters: Type.Object({ id: Type.String(), body: Type.String() }),
      annotations: {},
      run: async (args, call) => {
        const current = await client.json<{ version: { number: number }; container: { id: string } }>(
          "GET",
          `/rest/api/content/${args.id}`,
          { query: { expand: "version,container" }, signal: call.signal },
        );
        return guardedWrite(client, call, "update comment", "PUT", `/rest/api/content/${args.id}`, {
          body: {
            id: args.id,
            type: "comment",
            container: current.container,
            version: { number: nextVersion(current.version.number) },
            body: storageBody(args.body),
          },
        });
      },
    },
    {
      name: "confluence_delete_comment",
      label: "Confluence delete comment",
      description: "Delete a comment.",
      parameters: Type.Object({ id: Type.String() }),
      annotations: destructive,
      run: (args, call) => guardedWrite(client, call, "delete comment", "DELETE", `/rest/api/content/${args.id}`),
    },
    {
      name: "confluence_add_label",
      label: "Confluence add labels",
      description: "Add one or more labels to a page.",
      parameters: Type.Object({ id: Type.String(), labels: Type.Array(Type.String()) }),
      annotations: {},
      run: (args, call) =>
        guardedWrite(client, call, "add labels", "POST", `/rest/api/content/${args.id}/label`, {
          body: args.labels.map((name: string) => ({ prefix: "global", name })),
        }),
    },
    {
      name: "confluence_remove_label",
      label: "Confluence remove label",
      description: "Remove a label from a page.",
      parameters: Type.Object({ id: Type.String(), label: Type.String() }),
      annotations: {},
      run: (args, call) =>
        guardedWrite(
          client,
          call,
          "remove label",
          "DELETE",
          `/rest/api/content/${args.id}/label/${encodeURIComponent(args.label)}`,
        ),
    },
    {
      name: "confluence_watch",
      label: "Confluence watch",
      description: "Read or change whether the token's user watches a page (no watch argument = status).",
      parameters: Type.Object({ id: Type.String(), watch: Type.Optional(Type.Boolean()) }),
      annotations: {},
      run: (args, call) => {
        const path = `/rest/api/user/watch/content/${args.id}`;
        if (args.watch === undefined) return client.json("GET", path, { signal: call.signal });
        return guardedWrite(client, call, args.watch ? "watch page" : "unwatch page", args.watch ? "POST" : "DELETE", path);
      },
    },
  ];
}
