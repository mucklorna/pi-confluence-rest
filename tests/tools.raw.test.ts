import { describe, expect, test } from "bun:test";
import { makeDeps, runTool } from "./helpers.ts";

describe("confluence_api", () => {
  test("normalizes relative path and method and forwards query and signal", async () => {
    const { deps, calls } = makeDeps({ json: () => ({ ok: true }) });
    const signal = new AbortController().signal;
    await runTool(
      deps,
      "confluence_api",
      { method: " get ", path: "content/1", query: { expand: "version" } },
      { signal },
    );
    expect(calls[0]).toMatchObject({
      method: "GET",
      path: "/rest/api/content/1",
      options: { query: { expand: "version" }, signal },
    });
    expect(calls[0].options.body).toBeUndefined();
  });

  test("accepts an already prefixed /rest/api path", async () => {
    const { deps, calls } = makeDeps();
    await runTool(deps, "confluence_api", { method: "GET", path: "/rest/api/content/1" });
    expect(calls[0].path).toBe("/rest/api/content/1");
  });

  test("rejects absolute, traversal and out-of-api paths", async () => {
    const { deps, calls } = makeDeps();
    const bad = [
      "",
      "https://evil.test/x",
      "//evil.test/x",
      "/content/../admin",
      "/rest/api/%2e%2e/admin",
      "/content/%2e%2e/admin",
      "/rest/experimental/content/1",
      "/content?x=1",
      "/content#x",
      "/content\\..",
    ];
    for (const path of bad) {
      await expect(runTool(deps, "confluence_api", { method: "GET", path })).rejects.toThrow();
    }
    expect(calls).toHaveLength(0);
  });

  test("rejects body on GET/HEAD and invalid methods before fetch", async () => {
    const { deps, calls } = makeDeps();
    await expect(
      runTool(deps, "confluence_api", { method: "GET", path: "/content", body: {} }),
    ).rejects.toThrow(/body/i);
    await expect(
      runTool(deps, "confluence_api", { method: "HEAD", path: "/content", body: {} }),
    ).rejects.toThrow(/body/i);
    await expect(
      runTool(deps, "confluence_api", { method: "BAD METHOD", path: "/content" }),
    ).rejects.toThrow(/method/i);
    expect(calls).toHaveLength(0);
  });

  test("write API passes the write gate with method and path in confirmation", async () => {
    const { deps, calls, confirmed } = makeDeps({ confirm: () => false });
    await expect(
      runTool(deps, "confluence_api", { method: "post", path: "/content", body: { title: "T" } }),
    ).rejects.toThrow(/cancel/i);
    expect(calls).toHaveLength(0);
    expect(confirmed[0]).toMatch(/API POST \/rest\/api\/content/);

    const ro = makeDeps({ readOnly: true });
    await expect(
      runTool(ro.deps, "confluence_api", { method: "POST", path: "/content" }),
    ).rejects.toThrow(/read-only/i);
    expect(ro.calls).toHaveLength(0);
  });

  test("successful write sends normalized method, body and signal", async () => {
    const { deps, calls } = makeDeps();
    const signal = new AbortController().signal;
    await runTool(
      deps,
      "confluence_api",
      { method: "put", path: "/content/5", query: { status: "current" }, body: { title: "T" } },
      { signal },
    );
    expect(calls[0]).toMatchObject({
      method: "PUT",
      path: "/rest/api/content/5",
      options: { query: { status: "current" }, body: { title: "T" }, signal },
    });
  });
});
