/**
 * Tool definitions for the Confluence extension.
 *
 * Each tool is a plain object with a TypeBox parameter schema and a `run` that
 * only touches the injected client and file helpers. `index.ts` adapts them to
 * `pi.registerTool`; tests call `run` directly with fakes.
 *
 * Every state-changing tool goes through `write()`, which enforces
 * `CONFLUENCE_READONLY` and the user's confirmation in one place.
 */

import { Type, type TSchema } from "typebox";
import type { ConfluenceClient } from "./client.ts";
import { absoluteUrl, isWriteMethod, nextVersion } from "./format.ts";

export interface ToolDeps {
  client: ConfluenceClient;
  /** Ask the user before a state-changing call. */
  confirm: (action: string) => Promise<boolean>;
  readFile: (path: string) => Uint8Array;
  writeFile: (path: string, data: Uint8Array) => void;
}

export interface ConfluenceTool {
  name: string;
  label: string;
  description: string;
  parameters: TSchema;
  annotations: { readOnlyHint?: boolean; destructiveHint?: boolean };
  run: (args: any) => Promise<unknown>;
}

const STORAGE = "storage";
const readOnly = { readOnlyHint: true } as const;
const destructive = { destructiveHint: true } as const;

/** Wrap a storage-format body the way Confluence expects it. */
const storageBody = (value: string) => ({ storage: { value, representation: STORAGE } });

export function createTools(deps: ToolDeps): ConfluenceTool[] {
  const { client } = deps;

  /**
   * Refuse a state-changing action in read-only mode, then ask the user.
   * Single place for the policy, so every write path behaves the same.
   */
  async function guard(action: string): Promise<void> {
    if (client.config.readOnly) {
      throw new Error(`Read-only mode (CONFLUENCE_READONLY=1): refused "${action}".`);
    }
    if (!(await deps.confirm(action))) throw new Error(`Cancelled: "${action}".`);
  }

  /** A state-changing call: guard, then send. */
  async function write<T>(
    action: string,
    method: string,
    path: string,
    options?: { query?: Record<string, string | number | undefined>; body?: unknown },
  ): Promise<T> {
    await guard(action);
    return client.json<T>(method, path, options);
  }

  const currentPage = (id: string) =>
    client.json<{ title: string; version: { number: number } }>("GET", `/rest/api/content/${id}`, {
      query: { expand: "version" },
    });

  return [
    // ---- Read -------------------------------------------------------------
    {
      name: "confluence_search",
      label: "Confluence search",
      description: "Search Confluence with CQL, e.g. 'space = \"DOC\" AND type = page AND text ~ \"deploy\"'.",
      parameters: Type.Object({
        cql: Type.String({ description: "CQL query" }),
        limit: Type.Optional(Type.Number()),
        start: Type.Optional(Type.Number()),
        expand: Type.Optional(Type.String()),
      }),
      annotations: readOnly,
      run: (args) => client.json("GET", "/rest/api/content/search", { query: args }),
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
      run: async (args) => {
        const expand = args.expand ?? "body.storage,version,space";
        if (args.id) return client.json("GET", `/rest/api/content/${args.id}`, { query: { expand } });
        if (!args.spaceKey || !args.title) throw new Error("Provide id, or both spaceKey and title.");
        return client.json("GET", "/rest/api/content", {
          query: { spaceKey: args.spaceKey, title: args.title, expand },
        });
      },
    },
    {
      name: "confluence_list_spaces",
      label: "Confluence list spaces",
      description: "List spaces.",
      parameters: Type.Object({
        limit: Type.Optional(Type.Number()),
        start: Type.Optional(Type.Number()),
        type: Type.Optional(Type.String()),
      }),
      annotations: readOnly,
      run: (args) => client.json("GET", "/rest/api/space", { query: args }),
    },
    {
      name: "confluence_list_children",
      label: "Confluence list child pages",
      description: "List the direct child pages of a page.",
      parameters: Type.Object({ id: Type.String(), limit: Type.Optional(Type.Number()), start: Type.Optional(Type.Number()) }),
      annotations: readOnly,
      run: (args) => client.json("GET", `/rest/api/content/${args.id}/child/page`, { query: { limit: args.limit, start: args.start } }),
    },
    {
      name: "confluence_list_comments",
      label: "Confluence list comments",
      description: "List comments on a page.",
      parameters: Type.Object({ id: Type.String(), limit: Type.Optional(Type.Number()), start: Type.Optional(Type.Number()) }),
      annotations: readOnly,
      run: (args) => client.json("GET", `/rest/api/content/${args.id}/child/comment`, { query: { limit: args.limit, start: args.start } }),
    },
    {
      name: "confluence_list_attachments",
      label: "Confluence list attachments",
      description: "List attachments on a page, with names, sizes, and download links.",
      parameters: Type.Object({ id: Type.String(), limit: Type.Optional(Type.Number()), start: Type.Optional(Type.Number()) }),
      annotations: readOnly,
      run: (args) => client.json("GET", `/rest/api/content/${args.id}/child/attachment`, { query: { limit: args.limit, start: args.start, expand: "version" } }),
    },
    {
      name: "confluence_list_labels",
      label: "Confluence list labels",
      description: "List labels on a page.",
      parameters: Type.Object({ id: Type.String() }),
      annotations: readOnly,
      run: (args) => client.json("GET", `/rest/api/content/${args.id}/label`),
    },
    {
      name: "confluence_list_versions",
      label: "Confluence version history",
      description: "List a page's version history (uses the experimental REST API).",
      parameters: Type.Object({ id: Type.String(), limit: Type.Optional(Type.Number()), start: Type.Optional(Type.Number()) }),
      annotations: readOnly,
      run: (args) => client.json("GET", `/rest/experimental/content/${args.id}/version`, { query: { limit: args.limit, start: args.start } }),
    },

    // ---- Write ------------------------------------------------------------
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
      run: (args) =>
        write("create page", "POST", "/rest/api/content", {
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
      run: async (args) => {
        const current = await currentPage(args.id);
        return write("update page", "PUT", `/rest/api/content/${args.id}`, {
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
      run: async (args) => {
        const [current, old] = await Promise.all([
          currentPage(args.id),
          client.json<{ body: { storage: { value: string } } }>("GET", `/rest/api/content/${args.id}`, {
            query: { version: args.version, expand: "body.storage" },
          }),
        ]);
        return write("revert page", "PUT", `/rest/api/content/${args.id}`, {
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
      run: (args) => write("delete page", "DELETE", `/rest/api/content/${args.id}`),
    },
    {
      name: "confluence_add_comment",
      label: "Confluence add comment",
      description: "Add a comment to a page. Body is storage-format XHTML.",
      parameters: Type.Object({ pageId: Type.String(), body: Type.String() }),
      annotations: {},
      run: (args) =>
        write("add comment", "POST", "/rest/api/content", {
          body: { type: "comment", container: { id: args.pageId, type: "page" }, body: storageBody(args.body) },
        }),
    },
    {
      name: "confluence_update_comment",
      label: "Confluence update comment",
      description: "Replace a comment's body (version incremented automatically).",
      parameters: Type.Object({ id: Type.String(), body: Type.String() }),
      annotations: {},
      run: async (args) => {
        const current = await client.json<{ version: { number: number }; container: { id: string } }>(
          "GET",
          `/rest/api/content/${args.id}`,
          { query: { expand: "version,container" } },
        );
        return write("update comment", "PUT", `/rest/api/content/${args.id}`, {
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
      run: (args) => write("delete comment", "DELETE", `/rest/api/content/${args.id}`),
    },
    {
      name: "confluence_add_label",
      label: "Confluence add labels",
      description: "Add one or more labels to a page.",
      parameters: Type.Object({ id: Type.String(), labels: Type.Array(Type.String()) }),
      annotations: {},
      run: (args) =>
        write("add labels", "POST", `/rest/api/content/${args.id}/label`, {
          body: args.labels.map((name: string) => ({ prefix: "global", name })),
        }),
    },
    {
      name: "confluence_remove_label",
      label: "Confluence remove label",
      description: "Remove a label from a page.",
      parameters: Type.Object({ id: Type.String(), label: Type.String() }),
      annotations: {},
      run: (args) => write("remove label", "DELETE", `/rest/api/content/${args.id}/label/${encodeURIComponent(args.label)}`),
    },
    {
      name: "confluence_watch",
      label: "Confluence watch",
      description: "Read or change whether the token's user watches a page (no watch argument = status).",
      parameters: Type.Object({ id: Type.String(), watch: Type.Optional(Type.Boolean()) }),
      annotations: {},
      run: (args) => {
        const path = `/rest/api/user/watch/content/${args.id}`;
        if (args.watch === undefined) return client.json("GET", path);
        return write(args.watch ? "watch page" : "unwatch page", args.watch ? "POST" : "DELETE", path);
      },
    },

    // ---- Attachments ------------------------------------------------------
    {
      name: "confluence_upload_attachment",
      label: "Confluence upload attachment",
      description: "Upload one or more local files to a page; a file with an existing name becomes a new version.",
      parameters: Type.Object({
        pageId: Type.String(),
        filePaths: Type.Array(Type.String()),
        comment: Type.Optional(Type.String()),
        minorEdit: Type.Optional(Type.Boolean()),
      }),
      annotations: {},
      run: async (args) => {
        const existing = await client.json<{ results: Array<{ id: string; title: string }> }>(
          "GET",
          `/rest/api/content/${args.pageId}/child/attachment`,
          { query: { limit: 200 } },
        );
        const byName = new Map(existing.results.map((a) => [a.title, a.id]));
        const uploaded: unknown[] = [];
        for (const filePath of args.filePaths as string[]) {
          const filename = filePath.split(/[\\/]/).pop() ?? filePath;
          const data = deps.readFile(filePath);
          const fields: Record<string, string> = {
            comment: args.comment ?? "",
            minorEdit: String(args.minorEdit ?? true),
          };
          const attachmentId = byName.get(filename);
          const path = attachmentId
            ? `/rest/api/content/${args.pageId}/child/attachment/${attachmentId}/data`
            : `/rest/api/content/${args.pageId}/child/attachment`;
          await guard(`upload ${filename}`);
          uploaded.push(await client.upload(path, [{ filename, data }], fields));
        }
        return uploaded;
      },
    },
    {
      name: "confluence_download_attachment",
      label: "Confluence download attachment",
      description: "Download an attachment to a local file. Identify it by attachmentId, or by pageId and filename.",
      parameters: Type.Object({
        pageId: Type.Optional(Type.String()),
        attachmentId: Type.Optional(Type.String()),
        filename: Type.Optional(Type.String()),
        outPath: Type.String(),
      }),
      annotations: readOnly,
      run: async (args) => {
        let download: string | undefined;
        if (args.attachmentId) {
          const attachment = await client.json<{ _links: { download: string } }>(
            "GET",
            `/rest/api/content/${args.attachmentId}`,
            { query: { expand: "container" } },
          );
          download = attachment._links?.download;
        } else if (args.pageId && args.filename) {
          const list = await client.json<{ results: Array<{ title: string; _links: { download: string } }> }>(
            "GET",
            `/rest/api/content/${args.pageId}/child/attachment`,
            { query: { filename: args.filename, expand: "container" } },
          );
          download = list.results.find((a) => a.title === args.filename)?._links?.download;
        }
        if (!download) throw new Error("Attachment not found.");
        const bytes = await client.download(absoluteUrl(client.config.baseUrl, download));
        deps.writeFile(args.outPath, bytes);
        return { outPath: args.outPath, bytes: bytes.length };
      },
    },

    // ---- Full coverage ----------------------------------------------------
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
      run: async (args) => {
        if (/^https?:\/\//i.test(args.path)) throw new Error("path must be relative to /rest/api, not an absolute URL.");
        const path = args.path.startsWith("/rest/") ? args.path : `/rest/api${args.path.startsWith("/") ? "" : "/"}${args.path}`;
        if (isWriteMethod(args.method)) {
          return write(`api ${args.method} ${path}`, args.method, path, { query: args.query, body: args.body });
        }
        return client.json(args.method, path, { query: args.query, body: args.body });
      },
    },
  ];
}
