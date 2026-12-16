import { describe, expect, test } from "bun:test";
import { createTools } from "../extensions/confluence/tools/index.ts";
import { makeDeps, runTool } from "./helpers.ts";

describe("write gate", () => {
  test("a declined confirmation aborts the write", async () => {
    const { deps, calls } = makeDeps({ confirm: () => false });
    await expect(
      runTool(deps, "confluence_create_page", { spaceKey: "DOC", title: "T", body: "<p>x</p>" }),
    ).rejects.toThrow(/cancel/i);
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
  });

  test("read-only mode blocks a write, even via confluence_api", async () => {
    const { deps, calls } = makeDeps({ readOnly: true });
    await expect(runTool(deps, "confluence_api", { method: "POST", path: "/content" })).rejects.toThrow(/read-only/i);
    expect(calls).toHaveLength(0);
  });

  test("confluence_api refuses an absolute URL", async () => {
    const { deps } = makeDeps();
    await expect(
      runTool(deps, "confluence_api", { method: "GET", path: "https://evil.test/x" }),
    ).rejects.toThrow(/relative/i);
  });
});

describe("versions", () => {
  test("update_page sends current version plus one", async () => {
    const { deps, calls } = makeDeps({
      json: (_method, path) =>
        path.endsWith("/content/5") ? { title: "T", version: { number: 3 } } : { ok: true },
    });
    await runTool(deps, "confluence_update_page", { id: "5", body: "<p>new</p>" });
    const put = calls.find((c) => c.method === "PUT");
    expect(put.options.body.version.number).toBe(4);
  });
});

describe("attachments", () => {
  test("bulk upload confirms once per file", async () => {
    const { deps, confirmed, calls } = makeDeps({
      json: () => ({ results: [] }),
      files: { "/tmp/a.txt": new Uint8Array([1]), "/tmp/b.txt": new Uint8Array([2]) },
    });
    await runTool(deps, "confluence_upload_attachment", { pageId: "1", filePaths: ["/tmp/a.txt", "/tmp/b.txt"] });
    expect(confirmed).toEqual([
      "Upload /tmp/a.txt as a.txt to page 1",
      "Upload /tmp/b.txt as b.txt to page 1",
    ]);
    expect(calls.filter((c) => c.upload)).toHaveLength(2);
  });

  test("download writes the bytes to disk", async () => {
    const { deps, calls } = makeDeps({
      json: () => ({ results: [{ title: "f.pdf", _links: { download: "/download/f.pdf" } }] }),
    });
    await runTool(deps, "confluence_download_attachment", { pageId: "1", filename: "f.pdf", outPath: "/tmp/f.pdf" });
    expect(calls.find((c) => c.writeFile)?.bytes).toBe(3);
  });
});

describe("tool registry", () => {
  test("exposes all 21 unique tool names", () => {
    const { deps } = makeDeps();
    const names = createTools(deps).map((t) => t.name);
    expect(names).toHaveLength(21);
    expect(new Set(names).size).toBe(21);
  });
});
