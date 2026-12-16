import { describe, expect, test } from "bun:test";
import { registerConfluenceExtension } from "../extensions/confluence/index.ts";
import type { ConfluenceClient } from "../extensions/confluence/client.ts";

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
