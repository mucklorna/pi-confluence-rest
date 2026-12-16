/** Attachment upload/download tools. */

import { Type } from "typebox";
import { absoluteUrl } from "../format.ts";
import type { ConfluenceTool, ToolDeps } from "./types.ts";
import { readOnly } from "./shared.ts";
import { assertWritable, confirmAction } from "./policy.ts";

/** Create the attachment tool definitions bound to the injected client and file helpers. */
export function createAttachmentTools(deps: ToolDeps): ConfluenceTool[] {
  const { client } = deps;

  return [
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
      run: async (args, call) => {
        const existing = await client.json<{ results: Array<{ id: string; title: string }> }>(
          "GET",
          `/rest/api/content/${args.pageId}/child/attachment`,
          { query: { limit: 200 }, signal: call.signal },
        );
        const byName = new Map(existing.results.map((a) => [a.title, a.id]));
        const uploaded: unknown[] = [];
        for (const filePath of args.filePaths as string[]) {
          const filename = filePath.split(/[\\/]/).pop() ?? filePath;
          const data = await deps.readFile(filePath);
          const fields: Record<string, string> = {
            comment: args.comment ?? "",
            minorEdit: String(args.minorEdit ?? true),
          };
          const attachmentId = byName.get(filename);
          const path = attachmentId
            ? `/rest/api/content/${args.pageId}/child/attachment/${attachmentId}/data`
            : `/rest/api/content/${args.pageId}/child/attachment`;
          const action = `upload ${filename}`;
          assertWritable(client, action);
          await confirmAction(call, action);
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
        pageId: Type.Optional(Type.String()),
        attachmentId: Type.Optional(Type.String()),
        filename: Type.Optional(Type.String()),
        outPath: Type.String(),
      }),
      annotations: readOnly,
      run: async (args, call) => {
        let download: string | undefined;
        if (args.attachmentId) {
          const attachment = await client.json<{ _links: { download: string } }>(
            "GET",
            `/rest/api/content/${args.attachmentId}`,
            { query: { expand: "container" }, signal: call.signal },
          );
          download = attachment._links?.download;
        } else if (args.pageId && args.filename) {
          const list = await client.json<{ results: Array<{ title: string; _links: { download: string } }> }>(
            "GET",
            `/rest/api/content/${args.pageId}/child/attachment`,
            { query: { filename: args.filename, expand: "container" }, signal: call.signal },
          );
          download = list.results.find((a) => a.title === args.filename)?._links?.download;
        }
        if (!download) throw new Error("Attachment not found.");
        const bytes = await client.download(absoluteUrl(client.config.baseUrl, download), { signal: call.signal });
        await deps.writeFile(args.outPath, bytes);
        return { outPath: args.outPath, bytes: bytes.length };
      },
    },
  ];
}
