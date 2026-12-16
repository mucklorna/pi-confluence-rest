import { describe, expect, test } from "bun:test";
import { createTools, type ToolDeps } from "../extensions/confluence/tools.ts";

type JsonFn = (method: string, path: string, options?: any) => unknown;

function makeDeps(opts: {
  readOnly?: boolean;
  confirm?: (action: string) => boolean;
  json?: JsonFn;
  files?: Record<string, Uint8Array>;
} = {}) {
  const calls: any[] = [];
  const confirmed: string[] = [];
  const client = {
    config: { baseUrl: "https://x.test", token: "t", readOnly: opts.readOnly ?? false },
    json: async (method: string, path: string, options?: any) => {
      calls.push({ method, path, options });
      return opts.json ? opts.json(method, path, options) : { ok: true };
    },
    upload: async (path: string, files: any[], fields?: any) => {
      calls.push({ upload: path, files, fields });
      return { id: "a1" };
    },
    download: async (url: string) => {
      calls.push({ download: url });
      return new Uint8Array([1, 2, 3]);
    },
  } as unknown as ToolDeps["client"];
  const deps: ToolDeps = {
    client,
    confirm: async (action) => {
      confirmed.push(action);
      return opts.confirm ? opts.confirm(action) : true;
    },
    readFile: (path) => opts.files?.[path] ?? new Uint8Array([9]),
    writeFile: (path, data) => calls.push({ writeFile: path, bytes: data.length }),
  };
  return { deps, calls, confirmed };
}

const tool = (deps: ToolDeps, name: string) => {
  const found = createTools(deps).find((t) => t.name === name);
  if (!found) throw new Error(`no tool ${name}`);
  return found;
};

describe("write gate", () => {
  test("a declined confirmation aborts the write", async () => {
    const { deps, calls } = makeDeps({ confirm: () => false });
    await expect(
      tool(deps, "confluence_create_page").run({ spaceKey: "DOC", title: "T", body: "<p>x</p>" }),
    ).rejects.toThrow(/cancel/i);
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
  });

  test("read-only mode blocks a write, even via confluence_api", async () => {
    const { deps } = makeDeps({ readOnly: true });
    await expect(tool(deps, "confluence_api").run({ method: "POST", path: "/content" })).rejects.toThrow(/read-only/i);
  });

  test("confluence_api refuses an absolute URL", async () => {
    const { deps } = makeDeps();
    await expect(tool(deps, "confluence_api").run({ method: "GET", path: "https://evil.test/x" })).rejects.toThrow(
      /relative/i,
    );
  });
});

describe("versions", () => {
  test("update_page sends current version plus one", async () => {
    const { deps, calls } = makeDeps({
      json: (method, path) =>
        path.endsWith("/content/5") ? { title: "T", version: { number: 3 } } : { ok: true },
    });
    await tool(deps, "confluence_update_page").run({ id: "5", body: "<p>new</p>" });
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
    await tool(deps, "confluence_upload_attachment").run({ pageId: "1", filePaths: ["/tmp/a.txt", "/tmp/b.txt"] });
    expect(confirmed).toEqual(["upload a.txt", "upload b.txt"]);
    expect(calls.filter((c) => c.upload)).toHaveLength(2);
  });

  test("download writes the bytes to disk", async () => {
    const { deps, calls } = makeDeps({
      json: () => ({ results: [{ title: "f.pdf", _links: { download: "/download/f.pdf" } }] }),
    });
    await tool(deps, "confluence_download_attachment").run({ pageId: "1", filename: "f.pdf", outPath: "/tmp/f.pdf" });
    expect(calls.find((c) => c.writeFile)?.bytes).toBe(3);
  });
});
