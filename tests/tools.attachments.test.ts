import { describe, expect, test } from "bun:test";
import { createTools } from "../extensions/confluence/tools/index.ts";
import { makeDeps, runTool } from "./helpers.ts";

describe("confluence_upload_attachment", () => {
  test("confirms before reading each file, in order, once per file", async () => {
    const { deps, confirmed, calls, reads, order } = makeDeps({
      json: () => ({ results: [] }),
      files: { "/tmp/a.txt": new Uint8Array([1]), "/tmp/b.txt": new Uint8Array([2]) },
    });
    await runTool(deps, "confluence_upload_attachment", { pageId: "1", filePaths: ["/tmp/a.txt", "/tmp/b.txt"] });
    expect(confirmed).toEqual([
      "Upload /tmp/a.txt as a.txt to page 1",
      "Upload /tmp/b.txt as b.txt to page 1",
    ]);
    expect(order).toEqual([
      "confirm:Upload /tmp/a.txt as a.txt to page 1",
      "read:/tmp/a.txt",
      "confirm:Upload /tmp/b.txt as b.txt to page 1",
      "read:/tmp/b.txt",
    ]);
    expect(reads).toEqual(["/tmp/a.txt", "/tmp/b.txt"]);
    expect(calls.filter((c) => c.upload)).toHaveLength(2);
  });

  test("read-only mode performs no requests, confirms and reads", async () => {
    const { deps, calls, confirmed, reads } = makeDeps({ readOnly: true });
    await expect(
      runTool(deps, "confluence_upload_attachment", { pageId: "1", filePaths: ["/tmp/a.txt"] }),
    ).rejects.toThrow(/read-only/i);
    expect(calls).toHaveLength(0);
    expect(confirmed).toHaveLength(0);
    expect(reads).toHaveLength(0);
  });

  test("finds an existing attachment by filename and updates its data endpoint", async () => {
    const { deps, calls } = makeDeps({ json: () => ({ results: [{ id: "att9", title: "a.txt" }] }) });
    await runTool(deps, "confluence_upload_attachment", {
      pageId: "1",
      filePaths: ["/tmp/a.txt"],
      comment: "new version",
      minorEdit: false,
    });
    expect(calls[0]).toMatchObject({
      method: "GET",
      path: "/rest/api/content/1/child/attachment",
      options: { query: { filename: "a.txt", expand: "version" } },
    });
    const upload = calls.find((c) => c.upload);
    expect(upload.upload).toBe("/rest/api/content/1/child/attachment/att9/data");
    expect(upload.fields).toEqual({ minorEdit: "false", comment: "new version" });
  });

  test("uploads a new attachment without a comment field when none is given", async () => {
    const { deps, calls } = makeDeps({ json: () => ({ results: [] }) });
    await runTool(deps, "confluence_upload_attachment", { pageId: "1", filePaths: ["/tmp/a.txt"] });
    const upload = calls.find((c) => c.upload);
    expect(upload.upload).toBe("/rest/api/content/1/child/attachment");
    expect(upload.fields).toEqual({ minorEdit: "true" });
  });

  test("rejects a directory-like path before confirming or reading", async () => {
    const { deps, reads, confirmed, calls } = makeDeps();
    await expect(
      runTool(deps, "confluence_upload_attachment", { pageId: "1", filePaths: ["/tmp/"] }),
    ).rejects.toThrow(/file/i);
    expect(reads).toHaveLength(0);
    expect(confirmed).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });
});

describe("confluence_download_attachment", () => {
  test("requires confirmation before downloading and writing; cancel writes nothing", async () => {
    const { deps, calls, writes } = makeDeps({
      confirm: () => false,
      json: () => ({ results: [{ title: "f.pdf", _links: { download: "/download/f.pdf" } }] }),
    });
    await expect(
      runTool(deps, "confluence_download_attachment", { pageId: "1", filename: "f.pdf", outPath: "/tmp/f.pdf" }),
    ).rejects.toThrow(/cancel/i);
    expect(calls.filter((c) => c.download)).toHaveLength(0);
    expect(writes).toHaveLength(0);
  });

  test("confirms and downloads by pageId and filename", async () => {
    const { deps, calls, confirmed, writes } = makeDeps({
      json: () => ({ results: [{ title: "f.pdf", _links: { download: "/download/f.pdf" } }] }),
    });
    await expect(
      runTool(deps, "confluence_download_attachment", { pageId: "1/2", filename: "f.pdf", outPath: "/tmp/f.pdf" }),
    ).resolves.toEqual({ outPath: "/tmp/f.pdf", bytes: 3 });
    expect(confirmed).toEqual(["Download f.pdf to /tmp/f.pdf"]);
    expect(calls[0].path).toBe("/rest/api/content/1%2F2/child/attachment");
    expect(calls[0].options.query).toEqual({ filename: "f.pdf", expand: "container" });
    expect(calls.find((c) => c.download).download).toBe("https://x.test/download/f.pdf");
    expect(writes).toEqual([{ path: "/tmp/f.pdf", bytes: 3 }]);
  });

  test("downloads by attachmentId and uses the attachment title in confirmation", async () => {
    const { deps, calls, confirmed } = makeDeps({
      json: () => ({ title: "f.pdf", _links: { download: "/download/f.pdf" } }),
    });
    await runTool(deps, "confluence_download_attachment", { attachmentId: "9", outPath: "/tmp/f.pdf" });
    expect(calls[0]).toMatchObject({
      method: "GET",
      path: "/rest/api/content/9",
      options: { query: { expand: "container" } },
    });
    expect(confirmed).toEqual(["Download f.pdf to /tmp/f.pdf"]);
    expect(calls.find((c) => c.download)).toBeTruthy();
  });

  test("is allowed in read-only mode but still requires confirmation", async () => {
    const { deps, confirmed, writes } = makeDeps({
      readOnly: true,
      json: () => ({ results: [{ title: "f.pdf", _links: { download: "/download/f.pdf" } }] }),
    });
    await expect(
      runTool(deps, "confluence_download_attachment", { pageId: "1", filename: "f.pdf", outPath: "/tmp/f.pdf" }),
    ).resolves.toEqual({ outPath: "/tmp/f.pdf", bytes: 3 });
    expect(confirmed).toHaveLength(1);
    expect(writes).toHaveLength(1);
  });

  test("rejects an external download link before downloading or writing", async () => {
    const { deps, calls, writes } = makeDeps({
      json: () => ({ results: [{ title: "f.pdf", _links: { download: "https://evil.test/f.pdf" } }] }),
    });
    await expect(
      runTool(deps, "confluence_download_attachment", { pageId: "1", filename: "f.pdf", outPath: "/tmp/f.pdf" }),
    ).rejects.toThrow(/origin|base/i);
    expect(calls.filter((c) => c.download)).toHaveLength(0);
    expect(writes).toHaveLength(0);
  });

  test("reports missing lookup arguments and missing attachments", async () => {
    const empty = makeDeps();
    await expect(
      runTool(empty.deps, "confluence_download_attachment", { outPath: "/tmp/f.pdf" }),
    ).rejects.toThrow(/Provide attachmentId/);
    const missing = makeDeps({ json: () => ({ results: [] }) });
    await expect(
      runTool(missing.deps, "confluence_download_attachment", {
        pageId: "1",
        filename: "none.txt",
        outPath: "/tmp/f.pdf",
      }),
    ).rejects.toThrow(/not found/i);
    expect(empty.calls).toHaveLength(0);
  });

  test("annotation is destructive, not readOnly", () => {
    const tool = createTools(makeDeps().deps).find((t) => t.name === "confluence_download_attachment");
    expect(tool?.annotations.readOnlyHint).toBeUndefined();
    expect(tool?.annotations.destructiveHint).toBe(true);
  });
});
