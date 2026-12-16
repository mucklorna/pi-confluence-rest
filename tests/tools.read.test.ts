import { describe, expect, test } from "bun:test";
import { createTools } from "../extensions/confluence/tools/index.ts";
import { makeDeps, runTool } from "./helpers.ts";

describe("confluence_get_page", () => {
  test("encodes the id and passes expand and signal", async () => {
    const { deps, calls } = makeDeps({ json: () => ({ id: "1" }) });
    const signal = new AbortController().signal;
    await runTool(deps, "confluence_get_page", { id: "a/b?c", expand: "version" }, { signal });
    expect(calls[0].path).toBe("/rest/api/content/a%2Fb%3Fc");
    expect(calls[0].options.query).toEqual({ expand: "version" });
    expect(calls[0].options.signal).toBe(signal);
  });

  test("uses the default expand and trims the id", async () => {
    const { deps, calls } = makeDeps({ json: () => ({ id: "1" }) });
    await runTool(deps, "confluence_get_page", { id: " 1 " });
    expect(calls[0].path).toBe("/rest/api/content/1");
    expect(calls[0].options.query).toEqual({ expand: "body.storage,version,space" });
  });

  test("by spaceKey+title unwraps results[0] and throws when empty", async () => {
    const page = { id: "1", title: "T", version: { number: 2 } };
    const ok = makeDeps({ json: () => ({ results: [page] }) });
    await expect(
      runTool(ok.deps, "confluence_get_page", { spaceKey: "DOC", title: "T" }),
    ).resolves.toEqual(page);
    expect(ok.calls[0].options.query).toEqual({
      spaceKey: "DOC",
      title: "T",
      expand: "body.storage,version,space",
    });
    const empty = makeDeps({ json: () => ({ results: [] }) });
    await expect(
      runTool(empty.deps, "confluence_get_page", { spaceKey: "DOC", title: "T" }),
    ).rejects.toThrow(/not found/i);
  });

  test("requires id or both spaceKey and title", async () => {
    const { deps, calls } = makeDeps();
    await expect(runTool(deps, "confluence_get_page", { spaceKey: "DOC" })).rejects.toThrow(/Provide id/);
    await expect(runTool(deps, "confluence_get_page", {})).rejects.toThrow(/Provide id/);
    expect(calls).toHaveLength(0);
  });
});

describe("list tools", () => {
  test("search builds an explicit query and drops unknown fields", async () => {
    const { deps, calls } = makeDeps();
    const signal = new AbortController().signal;
    await runTool(
      deps,
      "confluence_search",
      { cql: "type=page", limit: 10, start: 2, expand: "version", extra: "ignored" },
      { signal },
    );
    expect(calls[0]).toMatchObject({
      method: "GET",
      path: "/rest/api/content/search",
      options: { query: { cql: "type=page", limit: 10, start: 2, expand: "version" }, signal },
    });
  });

  test("list_spaces builds an explicit query", async () => {
    const { deps, calls } = makeDeps();
    await runTool(deps, "confluence_list_spaces", { limit: 5, start: 1, type: "global", extra: "x" });
    expect(calls[0]).toMatchObject({
      method: "GET",
      path: "/rest/api/space",
      options: { query: { limit: 5, start: 1, type: "global" } },
    });
  });

  test("child endpoints encode content ids and pass pagination", async () => {
    const { deps, calls } = makeDeps();
    const signal = new AbortController().signal;
    await runTool(deps, "confluence_list_children", { id: "a/b", limit: 10, start: 0 }, { signal });
    await runTool(deps, "confluence_list_comments", { id: "1/2", limit: 5 });
    await runTool(deps, "confluence_list_attachments", { id: "3 4", start: 7 });
    expect(calls[0]).toMatchObject({
      method: "GET",
      path: "/rest/api/content/a%2Fb/child/page",
      options: { query: { limit: 10, start: 0 }, signal },
    });
    expect(calls[1]).toMatchObject({
      method: "GET",
      path: "/rest/api/content/1%2F2/child/comment",
      options: { query: { limit: 5 } },
    });
    expect(calls[2]).toMatchObject({
      method: "GET",
      path: "/rest/api/content/3%204/child/attachment",
      options: { query: { expand: "version", start: 7 } },
    });
  });

  test("labels and versions use encoded paths", async () => {
    const { deps, calls } = makeDeps();
    await runTool(deps, "confluence_list_labels", { id: "1/2" });
    await runTool(deps, "confluence_list_versions", { id: "a?b", limit: 5, start: 0 });
    expect(calls[0]).toMatchObject({ method: "GET", path: "/rest/api/content/1%2F2/label" });
    expect(calls[1]).toMatchObject({
      method: "GET",
      path: "/rest/experimental/content/a%3Fb/version",
      options: { query: { limit: 5, start: 0 } },
    });
  });

  test("all read tools are marked readOnly", () => {
    const { deps } = makeDeps();
    const readNames = [
      "confluence_search",
      "confluence_get_page",
      "confluence_list_spaces",
      "confluence_list_children",
      "confluence_list_comments",
      "confluence_list_attachments",
      "confluence_list_labels",
      "confluence_list_versions",
    ];
    const tools = createTools(deps);
    for (const name of readNames) {
      expect(tools.find((t) => t.name === name)?.annotations.readOnlyHint).toBe(true);
    }
  });
});
