import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import registerConfluenceExtensionDefault, { registerConfluenceExtension } from "../extensions/confluence/index.ts";
import type { ConfluenceClient, UploadFile } from "../extensions/confluence/client.ts";

function fakePi() {
  const tools = new Map<string, any>();
  let sessionStart: (() => void) | undefined;
  const pi = {
    registerTool: (tool: any) => tools.set(tool.name, tool),
    on: (event: string, handler: any) => {
      if (event === "session_start") sessionStart = handler;
      return () => {};
    },
  };
  return { pi, tools, fireSessionStart: () => sessionStart?.() };
}

function fakeClient(json: (method: string, path: string, options?: any) => unknown = () => ({ ok: true })) {
  const calls: any[] = [];
  const client = {
    config: { baseUrl: "https://x.test", token: "t", readOnly: false },
    json: async (method: string, path: string, options?: any) => {
      calls.push({ method, path, options });
      return json(method, path, options);
    },
    upload: async () => ({ id: "a1" }),
    download: async () => new Uint8Array([1]),
  } as unknown as ConfluenceClient;
  return { client, calls };
}

const ctx = (hasUI = true, confirm = async () => true) =>
  ({ hasUI, ui: { confirm } }) as any;

describe("extension adapter", () => {
  test("registers all tools and formats JSON results", async () => {
    const { pi, tools } = fakePi();
    const { client } = fakeClient();
    registerConfluenceExtension(pi as any, {
      resolveClient: () => client,
      readFile: async () => new Uint8Array(),
      writeFile: async () => {},
    });
    expect(tools.size).toBe(21);
    const result = await tools.get("confluence_search")!.execute("call-1", { cql: "type=page" }, undefined, undefined, ctx());
    expect(result.isError).toBeUndefined();
    expect(JSON.parse(result.content[0].text)).toEqual({ ok: true });
    expect(result.details).toEqual({ result: { ok: true } });
  });

  test("renders undefined results as empty text", async () => {
    const { pi, tools } = fakePi();
    const { client } = fakeClient(() => undefined);
    registerConfluenceExtension(pi as any, { resolveClient: () => client });
    const result = await tools
      .get("confluence_delete_page")!
      .execute("call-1", { id: "1" }, undefined, undefined, ctx(true, async () => true));
    expect(result.content[0].text).toBe("");
    expect(result.isError).toBeUndefined();
  });

  test("returns a structured error result when a tool throws", async () => {
    const { pi, tools } = fakePi();
    const { client } = fakeClient(() => {
      throw new Error("boom");
    });
    registerConfluenceExtension(pi as any, { resolveClient: () => client });
    const result = await tools.get("confluence_search")!.execute("call-1", { cql: "x" }, undefined, undefined, ctx());
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe("boom");
    expect(result.details).toEqual({ error: "boom" });
  });

  test("refuses writes without a UI and confirms with a question mark otherwise", async () => {
    const { pi, tools } = fakePi();
    const { client, calls } = fakeClient();
    registerConfluenceExtension(pi as any, { resolveClient: () => client });
    const noUi = await tools
      .get("confluence_create_page")!
      .execute("call-1", { spaceKey: "DOC", title: "T", body: "<p>x</p>" }, undefined, undefined, ctx(false));
    expect(noUi.isError).toBe(true);
    expect(calls).toHaveLength(0);

    const seen: Array<[string, string]> = [];
    const ok = await tools
      .get("confluence_create_page")!
      .execute("call-2", { spaceKey: "DOC", title: "T", body: "<p>x</p>" }, undefined, undefined, ctx(true, async (title, message) => {
        seen.push([title, message]);
        return true;
      }));
    expect(ok.isError).toBeUndefined();
    expect(seen[0]?.[0]).toBe("Confluence");
    expect(seen[0]?.[1]).toBe('Create page "T" in space DOC?');
  });

  test("default export registers all tools", () => {
    const { pi, tools } = fakePi();
    registerConfluenceExtensionDefault(pi as any);
    expect(tools.size).toBe(21);
  });

  test("default export resolves config and uses global fetch on first call", async () => {
    const { pi, tools } = fakePi();
    const prev = {
      url: process.env.CONFLUENCE_URL,
      token: process.env.CONFLUENCE_TOKEN,
      readOnly: process.env.CONFLUENCE_READONLY,
      fetch: globalThis.fetch,
    };
    process.env.CONFLUENCE_URL = "https://x.test";
    process.env.CONFLUENCE_TOKEN = "tok";
    process.env.CONFLUENCE_READONLY = "0";
    globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true }), { status: 200 })) as typeof fetch;
    try {
      registerConfluenceExtensionDefault(pi as any);
      const result = await tools
        .get("confluence_search")!
        .execute("call-1", { cql: "x" }, undefined, undefined, ctx());
      expect(result.isError).toBeUndefined();
      expect(JSON.parse(result.content[0].text)).toEqual({ ok: true });
    } finally {
      globalThis.fetch = prev.fetch;
      if (prev.url === undefined) delete process.env.CONFLUENCE_URL;
      else process.env.CONFLUENCE_URL = prev.url;
      if (prev.token === undefined) delete process.env.CONFLUENCE_TOKEN;
      else process.env.CONFLUENCE_TOKEN = prev.token;
      if (prev.readOnly === undefined) delete process.env.CONFLUENCE_READONLY;
      else process.env.CONFLUENCE_READONLY = prev.readOnly;
    }
  });

  test("returns text for a non-Error throw", async () => {
    const { pi, tools } = fakePi();
    const { client } = fakeClient(() => {
      throw "plain failure";
    });
    registerConfluenceExtension(pi as any, { resolveClient: () => client });
    const result = await tools.get("confluence_search")!.execute("call-1", { cql: "x" }, undefined, undefined, ctx());
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe("plain failure");
  });

  test("default file adapters read uploads and write downloads", async () => {
    const dir = await mkdtemp(join(tmpdir(), "pi-confluence-index-"));
    try {
      const input = join(dir, "a.txt");
      const output = join(dir, "out.bin");
      await writeFile(input, "hello");
      let uploaded: UploadFile | undefined;
      const client = {
        config: { baseUrl: "https://x.test", token: "t", readOnly: false },
        json: async (method: string, path: string) => {
          if (method === "GET" && path.endsWith("/child/attachment")) return { results: [] };
          if (method === "GET" && path.endsWith("/content/9")) return { title: "a.txt", _links: { download: "/download/a.txt" } };
          return { ok: true };
        },
        upload: async (_path: string, files: UploadFile[]) => {
          uploaded = files[0];
          return { ok: true };
        },
        download: async () => new Uint8Array([7, 8]),
      } as unknown as ConfluenceClient;
      const { pi, tools } = fakePi();
      registerConfluenceExtension(pi as any, { resolveClient: () => client });

      const up = await tools
        .get("confluence_upload_attachment")!
        .execute("call-1", { pageId: "1", filePaths: [input] }, undefined, undefined, ctx());
      expect(up.isError).toBeUndefined();
      expect(uploaded?.filename).toBe("a.txt");
      expect(new TextDecoder().decode(uploaded?.data)).toBe("hello");

      const down = await tools
        .get("confluence_download_attachment")!
        .execute("call-2", { attachmentId: "9", outPath: output }, undefined, undefined, ctx());
      expect(down.isError).toBeUndefined();
      expect([...(await readFile(output))]).toEqual([7, 8]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("re-resolves the client after session_start", async () => {
    const { pi, tools, fireSessionStart } = fakePi();
    let created = 0;
    registerConfluenceExtension(pi as any, {
      resolveClient: () => {
        created++;
        return fakeClient().client;
      },
    });
    const search = tools.get("confluence_search")!;
    await search.execute("call-1", { cql: "x" }, undefined, undefined, ctx());
    await search.execute("call-2", { cql: "x" }, undefined, undefined, ctx());
    expect(created).toBe(1);
    fireSessionStart();
    await search.execute("call-3", { cql: "x" }, undefined, undefined, ctx());
    expect(created).toBe(2);
  });
});
