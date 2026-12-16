import { describe, expect, test } from "bun:test";
import { createClient } from "../extensions/confluence/client.ts";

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
