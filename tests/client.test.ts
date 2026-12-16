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
    expect((calls[0].init.headers as Record<string, string>).Accept).toBe("application/json");
    expect(calls[0].init.body).toBeInstanceOf(FormData);
  });

  test("returns undefined for an empty 204 body", async () => {
    const client = createClient(config, { fetch: async () => new Response(null, { status: 204 }) });
    await expect(client.json("DELETE", "/rest/api/content/1")).resolves.toBeUndefined();
  });

  test("rejects a body on GET/HEAD before fetch", async () => {
    let called = false;
    const client = createClient(config, {
      fetch: async () => {
        called = true;
        return new Response("{}");
      },
    });
    await expect(client.json("GET", "/rest/api/content", { body: {} })).rejects.toThrow(/body/i);
    await expect(client.json("HEAD", "/rest/api/content", { body: {} })).rejects.toThrow(/body/i);
    expect(called).toBe(false);
  });

  test("normalizes method and maps invalid JSON", async () => {
    const calls: RequestInit[] = [];
    const client = createClient(config, {
      fetch: async (_url, init) => {
        calls.push(init ?? {});
        return new Response("not-json", { status: 200 });
      },
    });
    await expect(client.json("post", "/rest/api/content")).rejects.toThrow(/invalid JSON/i);
    expect(calls[0].method).toBe("POST");
    expect((calls[0].headers as Record<string, string>)["X-Atlassian-Token"]).toBe("nocheck");
  });

  test("passes AbortSignal to fetch", async () => {
    const seen: Array<AbortSignal | undefined> = [];
    const client = createClient(config, {
      fetch: async (_url, init) => {
        seen.push(init?.signal ?? undefined);
        return new Response("{}");
      },
    });
    const controller = new AbortController();
    await client.json("GET", "/rest/api/content", { signal: controller.signal });
    expect(seen[0]).toBe(controller.signal);
  });

  test("download rejects cross-origin and out-of-base URLs without fetching", async () => {
    let called = false;
    const fetch = async () => {
      called = true;
      return new Response("x");
    };
    const client = createClient(config, { fetch });
    await expect(client.download("https://evil.test/x")).rejects.toThrow(/origin|base/i);
    const scoped = createClient({ ...config, baseUrl: "https://x.test/confluence" }, { fetch });
    await expect(scoped.download("https://x.test/other/x")).rejects.toThrow(/base/i);
    expect(called).toBe(false);
  });

  test("download sends auth and returns bytes for a safe link", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const client = createClient({ ...config, baseUrl: "https://x.test/confluence" }, {
      fetch: async (url, init) => {
        calls.push({ url: String(url), init: init ?? {} });
        return new Response(new Uint8Array([1, 2, 3]));
      },
    });
    const bytes = await client.download("/download/a.pdf");
    expect([...bytes]).toEqual([1, 2, 3]);
    expect(calls[0].url).toBe("https://x.test/confluence/download/a.pdf");
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
  });

  test("json rejects paths escaping the configured base path", async () => {
    let called = false;
    const client = createClient(
      { ...config, baseUrl: "https://x.test/confluence" },
      {
        fetch: async () => {
          called = true;
          return new Response("{}");
        },
      },
    );
    await expect(client.json("GET", "/rest/api/../../admin")).rejects.toThrow(/base|path/i);
    expect(called).toBe(false);
  });

  test("rejects unsupported config URLs passed directly to the client", async () => {
    const client = createClient({ ...config, baseUrl: "ftp://x.test" }, { fetch: async () => new Response("{}") });
    await expect(client.json("GET", "/rest/api/content")).rejects.toThrow(/http/i);
  });

  test("rejects malformed base URLs before fetching", async () => {
    let called = false;
    const client = createClient(
      { ...config, baseUrl: "not a url" },
      {
        fetch: async () => {
          called = true;
          return new Response("{}");
        },
      },
    );
    await expect(client.json("GET", "/rest/api/content")).rejects.toThrow(/valid http/i);
    expect(called).toBe(false);
  });

  test("maps 403 to an access hint", async () => {
    const client = createClient(config, { fetch: async () => new Response("denied", { status: 403 }) });
    await expect(client.json("GET", "/rest/api/content")).rejects.toThrow(/no access/i);
  });

  test("maps other HTTP errors without a hint", async () => {
    const client = createClient(config, { fetch: async () => new Response("boom", { status: 500 }) });
    await expect(client.json("GET", "/rest/api/content")).rejects.toThrow(/HTTP 500: boom/);
  });

  test("json rejects a path that escapes the base path after URL normalization", async () => {
    let called = false;
    const client = createClient(
      { ...config, baseUrl: "https://x.test/confluence" },
      {
        fetch: async () => {
          called = true;
          return new Response("{}");
        },
      },
    );
    await expect(client.json("GET", "/rest/api/../../../admin")).rejects.toThrow(/base path/i);
    expect(called).toBe(false);
  });

  test("upload returns undefined for an empty body", async () => {
    const client = createClient(config, { fetch: async () => new Response(null, { status: 200 }) });
    await expect(
      client.upload("/rest/api/content/1/child/attachment", [{ filename: "a.txt", data: new Uint8Array([1]) }]),
    ).resolves.toBeUndefined();
  });

  test("upload maps invalid JSON", async () => {
    const client = createClient(config, { fetch: async () => new Response("oops", { status: 200 }) });
    await expect(
      client.upload("/rest/api/content/1/child/attachment", [{ filename: "a.txt", data: new Uint8Array([1]) }]),
    ).rejects.toThrow(/invalid JSON/i);
  });
});
