import { describe, expect, test } from "bun:test";
import { createClient, resolveConfig } from "../extensions/confluence/client.ts";

describe("resolveConfig", () => {
  test("reads base, token and read-only from the environment", () => {
    const cfg = resolveConfig(
      { CONFLUENCE_URL: "https://x.test", CONFLUENCE_TOKEN: "tok", CONFLUENCE_READONLY: "1" },
      () => undefined,
    );
    expect(cfg).toEqual({ baseUrl: "https://x.test", token: "tok", readOnly: true });
  });

  test("falls back to a dotenv file when the environment is empty", () => {
    const cfg = resolveConfig({}, () => "CONFLUENCE_URL=https://from-file\nCONFLUENCE_TOKEN=tok2\n");
    expect(cfg.baseUrl).toBe("https://from-file");
    expect(cfg.token).toBe("tok2");
    expect(cfg.readOnly).toBe(false);
  });

  test("throws when the token is missing", () => {
    expect(() => resolveConfig({ CONFLUENCE_URL: "https://x.test" }, () => undefined)).toThrow(/token/i);
  });
});

describe("createClient", () => {
  const config = { baseUrl: "https://x.test", token: "tok", readOnly: false };

  test("sends auth and parses JSON", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const client = createClient(config, {
      fetch: async (url, init) => {
        calls.push({ url: String(url), init: init ?? {} });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    });
    const data = await client.json("GET", "/rest/api/user/current");
    expect(data).toEqual({ ok: true });
    expect(calls[0].url).toBe("https://x.test/rest/api/user/current");
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
  });

  test("maps 401 to a token hint", async () => {
    const client = createClient(config, { fetch: async () => new Response("nope", { status: 401 }) });
    await expect(client.json("GET", "/rest/api/user/current")).rejects.toThrow(/token/i);
  });

  test("write methods send the XSRF header", async () => {
    const calls: RequestInit[] = [];
    const client = createClient(config, {
      fetch: async (_url, init) => {
        calls.push(init ?? {});
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    });
    await client.json("POST", "/rest/api/content");
    expect((calls[0].headers as Record<string, string>)["X-Atlassian-Token"]).toBe("nocheck");
  });

  test("upload sends the nocheck header and multipart body", async () => {
    const calls: Array<{ init: RequestInit }> = [];
    const client = createClient(config, {
      fetch: async (_url, init) => {
        calls.push({ init: init ?? {} });
        return new Response(JSON.stringify({ id: "1" }), { status: 200 });
      },
    });
    await client.upload("/rest/api/content/1/child/attachment", [
      { filename: "a.txt", data: new Uint8Array([1, 2, 3]) },
    ]);
    expect((calls[0].init.headers as Record<string, string>)["X-Atlassian-Token"]).toBe("nocheck");
    expect(calls[0].init.body).toBeInstanceOf(FormData);
  });
});
