/** State-changing Confluence tools (pages, comments, labels, watch). */

import { Type } from "typebox";
import { apiPath, nextVersion } from "../format.ts";
import type { ConfluenceClient } from "../client.ts";
import type { ConfluenceTool, ToolCall, ToolDeps } from "./types.ts";
import { contentPath, destructive, storageBody } from "./shared.ts";
import { assertWritable, confirmAction, guardedWrite } from "./policy.ts";

const idSchema = Type.String({ minLength: 1 });

function currentPage(client: ConfluenceClient, call: ToolCall, id: string) {
  return client.json<{ title: string; version: { number: number } }>("GET", contentPath(id), {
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
        spaceKey: idSchema,
        title: idSchema,
        body: Type.String({ description: "Storage-format XHTML" }),
        parentId: Type.Optional(idSchema),
      }),
      annotations: {},
      run: (args, call) =>
        guardedWrite(client, call, `Create page "${args.title}" in space ${args.spaceKey}`, "POST", apiPath("content"), {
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
      parameters: Type.Object({
        id: idSchema,
        title: Type.Optional(idSchema),
        body: Type.String(),
      }),
      annotations: destructive,
      run: async (args, call) => {
        assertWritable(client, `update page ${args.id}`);
        const current = await currentPage(client, call, args.id);
        const version = nextVersion(current.version.number);
        await confirmAction(call, `Update page ${args.id} ("${current.title}") to version ${version}`);
        return client.json("PUT", contentPath(args.id), {
          body: {
            id: args.id,
            type: "page",
            title: args.title ?? current.title,
            version: { number: version },
            body: storageBody(args.body),
          },
          signal: call.signal,
        });
      },
    },
    {
      name: "confluence_revert_page",
      label: "Confluence revert page",
      description: "Restore an older version's body as a new version (Confluence has no revert endpoint).",
      parameters: Type.Object({ id: idSchema, version: Type.Integer({ minimum: 1 }) }),
      annotations: destructive,
      run: async (args, call) => {
        assertWritable(client, `revert page ${args.id}`);
        const [current, old] = await Promise.all([
          currentPage(client, call, args.id),
          client.json<{ body?: { storage?: { value?: string } } }>("GET", contentPath(args.id), {
            query: { version: args.version, expand: "body.storage" },
            signal: call.signal,
          }),
        ]);
        const value = old.body?.storage?.value;
        if (typeof value !== "string") {
          throw new Error(`Version ${args.version} of page ${args.id} has no storage body.`);
        }
        const version = nextVersion(current.version.number);
        await confirmAction(call, `Revert page ${args.id} to version ${args.version} as version ${version}`);
        return client.json("PUT", contentPath(args.id), {
          body: {
            id: args.id,
            type: "page",
            title: current.title,
            version: { number: version },
            body: storageBody(value),
          },
          signal: call.signal,
        });
      },
    },
    {
      name: "confluence_delete_page",
      label: "Confluence delete page",
      description: "Move a page to the trash.",
      parameters: Type.Object({ id: idSchema }),
      annotations: destructive,
      run: (args, call) =>
        guardedWrite(client, call, `Delete page ${args.id} (move to trash)`, "DELETE", contentPath(args.id)),
    },
    {
      name: "confluence_add_comment",
      label: "Confluence add comment",
      description: "Add a comment to a page. Body is storage-format XHTML.",
      parameters: Type.Object({ pageId: idSchema, body: Type.String() }),
      annotations: {},
      run: (args, call) =>
        guardedWrite(client, call, `Add comment to page ${args.pageId}`, "POST", apiPath("content"), {
          body: { type: "comment", container: { id: args.pageId, type: "page" }, body: storageBody(args.body) },
        }),
    },
    {
      name: "confluence_update_comment",
      label: "Confluence update comment",
      description: "Replace a comment's body (version incremented automatically).",
      parameters: Type.Object({ id: idSchema, body: Type.String() }),
      annotations: destructive,
      run: async (args, call) => {
        assertWritable(client, `update comment ${args.id}`);
        const current = await client.json<{ version: { number: number }; container: { id: string } }>(
          "GET",
          contentPath(args.id),
          { query: { expand: "version,container" }, signal: call.signal },
        );
        const version = nextVersion(current.version.number);
        await confirmAction(call, `Update comment ${args.id} to version ${version}`);
        return client.json("PUT", contentPath(args.id), {
          body: {
            id: args.id,
            type: "comment",
            container: current.container,
            version: { number: version },
            body: storageBody(args.body),
          },
          signal: call.signal,
        });
      },
    },
    {
      name: "confluence_delete_comment",
      label: "Confluence delete comment",
      description: "Delete a comment.",
      parameters: Type.Object({ id: idSchema }),
      annotations: destructive,
      run: (args, call) =>
        guardedWrite(client, call, `Delete comment ${args.id}`, "DELETE", contentPath(args.id)),
    },
    {
      name: "confluence_add_label",
      label: "Confluence add labels",
      description: "Add one or more labels to a page.",
      parameters: Type.Object({
        id: idSchema,
        labels: Type.Array(Type.String({ minLength: 1 }), { minItems: 1 }),
      }),
      annotations: {},
      run: (args, call) => {
        if (!Array.isArray(args.labels) || args.labels.length === 0) {
          throw new Error("Provide at least one label.");
        }
        return guardedWrite(
          client,
          call,
          `Add labels [${args.labels.join(", ")}] to page ${args.id}`,
          "POST",
          contentPath(args.id, "label"),
          { body: args.labels.map((name: string) => ({ prefix: "global", name })) },
        );
      },
    },
    {
      name: "confluence_remove_label",
      label: "Confluence remove label",
      description: "Remove a label from a page.",
      parameters: Type.Object({ id: idSchema, label: idSchema }),
      annotations: destructive,
      run: (args, call) =>
        guardedWrite(
          client,
          call,
          `Remove label "${args.label}" from page ${args.id}`,
          "DELETE",
          contentPath(args.id, "label", args.label),
        ),
    },
    {
      name: "confluence_watch",
      label: "Confluence watch",
      description: "Read or change whether the token's user watches a page (no watch argument = status).",
      parameters: Type.Object({ id: idSchema, watch: Type.Optional(Type.Boolean()) }),
      annotations: {},
      run: (args, call) => {
        const path = apiPath("user", "watch", "content", args.id);
        if (args.watch === undefined) return client.json("GET", path, { signal: call.signal });
        return guardedWrite(
          client,
          call,
          args.watch ? `Watch page ${args.id}` : `Unwatch page ${args.id}`,
          args.watch ? "POST" : "DELETE",
          path,
        );
      },
    },
  ];
}
