/** Attachment upload/download tools. */

import { Type } from "typebox";
import { fileNameFromPath, resolveDownloadUrl } from "../format.ts";
import type { ConfluenceTool, ToolDeps } from "./types.ts";
import { contentPath, destructive } from "./shared.ts";
import { assertWritable, confirmAction } from "./policy.ts";

const idSchema = Type.String({ minLength: 1 });

/** Create the attachment tool definitions bound to the injected client and file helpers. */
export function createAttachmentTools(deps: ToolDeps): ConfluenceTool[] {
  const { client } = deps;

  return [
    {
      name: "confluence_upload_attachment",
      label: "Confluence upload attachment",
      description: "Upload one or more local files to a page; a file with an existing name becomes a new version.",
      parameters: Type.Object({
        pageId: idSchema,
        filePaths: Type.Array(Type.String({ minLength: 1 }), { minItems: 1 }),
        comment: Type.Optional(Type.String()),
        minorEdit: Type.Optional(Type.Boolean()),
      }),
      annotations: destructive,
      run: async (args, call) => {
        assertWritable(client, "upload attachment");
        const uploaded: unknown[] = [];
        for (const filePath of args.filePaths as string[]) {
          const filename = fileNameFromPath(filePath);
          await confirmAction(call, `Upload ${filePath} as ${filename} to page ${args.pageId}`);
          const data = await deps.readFile(filePath);
          const existing = await client.json<{ results: Array<{ id: string; title: string }> }>(
            "GET",
            contentPath(args.pageId, "child", "attachment"),
            { query: { filename, expand: "version" }, signal: call.signal },
          );
          const attachmentId = existing.results.find((a) => a.title === filename)?.id;
          const path = attachmentId
            ? contentPath(args.pageId, "child", "attachment", attachmentId, "data")
            : contentPath(args.pageId, "child", "attachment");
          const fields: Record<string, string> = {
            minorEdit: String(args.minorEdit ?? true),
            ...(args.comment !== undefined ? { comment: args.comment } : {}),
          };
          uploaded.push(await client.upload(path, [{ filename, data }], fields, { signal: call.signal }));
        }
        return uploaded;
      },
    },
    {
      name: "confluence_download_attachment",
      label: "Confluence download attachment",
      description: "Download an attachment to a local file. Identify it by attachmentId, or by pageId and filename.",
      parameters: Type.Object({
        pageId: Type.Optional(idSchema),
        attachmentId: Type.Optional(idSchema),
        filename: Type.Optional(idSchema),
        outPath: idSchema,
      }),
      annotations: destructive,
      run: async (args, call) => {
        let download: string | undefined;
        let name = args.filename ?? args.attachmentId ?? "attachment";

        if (args.attachmentId) {
          const attachment = await client.json<{ title?: string; _links?: { download?: string } }>(
            "GET",
            contentPath(args.attachmentId),
            { query: { expand: "container" }, signal: call.signal },
          );
          download = attachment._links?.download;
          name = attachment.title ?? name;
        } else if (args.pageId && args.filename) {
          const list = await client.json<{
            results: Array<{ title: string; _links?: { download?: string } }>;
          }>("GET", contentPath(args.pageId, "child", "attachment"), {
            query: { filename: args.filename, expand: "container" },
            signal: call.signal,
          });
          download = list.results.find((a) => a.title === args.filename)?._links?.download;
        } else {
          throw new Error("Provide attachmentId, or pageId and filename.");
        }

        if (!download) throw new Error("Attachment not found.");
        const safe = resolveDownloadUrl(client.config.baseUrl, download);
        await confirmAction(call, `Download ${name} to ${args.outPath}`);
        const bytes = await client.download(safe, { signal: call.signal });
        await deps.writeFile(args.outPath, bytes);
        return { outPath: args.outPath, bytes: bytes.length };
      },
    },
  ];
}
