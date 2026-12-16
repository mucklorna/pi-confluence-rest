import { describe, expect, test } from "bun:test";
import { createTools } from "../extensions/confluence/tools/index.ts";
import { makeDeps, runTool } from "./helpers.ts";

describe("write policy", () => {
  test("read-only blocks update_page before any request", async () => {
    const { deps, calls } = makeDeps({ readOnly: true });
    await expect(runTool(deps, "confluence_update_page", { id: "5", body: "<p>x</p>" })).rejects.toThrow(/read-only/i);
    expect(calls).toHaveLength(0);
  });

  test("read-only blocks revert_page and update_comment before any request", async () => {
    const { deps, calls } = makeDeps({ readOnly: true });
    await expect(runTool(deps, "confluence_revert_page", { id: "5", version: 1 })).rejects.toThrow(/read-only/i);
    await expect(runTool(deps, "confluence_update_comment", { id: "7", body: "<p>x</p>" })).rejects.toThrow(/read-only/i);
    expect(calls).toHaveLength(0);
  });

  test("declined confirmation aborts update_page after reading but before PUT", async () => {
    const { deps, calls, confirmed } = makeDeps({
      confirm: () => false,
      json: () => ({ title: "T", version: { number: 3 } }),
    });
    await expect(runTool(deps, "confluence_update_page", { id: "5", body: "<p>x</p>" })).rejects.toThrow(/cancel/i);
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(0);
    expect(confirmed[0]).toMatch(/Update page 5/);
  });
});

describe("pages", () => {
  test("update_page confirms with title and sends next version", async () => {
    const { deps, calls, confirmed } = makeDeps({ json: () => ({ title: "T", version: { number: 3 } }) });
    await runTool(deps, "confluence_update_page", { id: "5", body: "<p>new</p>" });
    expect(confirmed[0]).toMatch(/page 5/i);
    expect(confirmed[0]).toContain("T");
    expect(confirmed[0]).toContain("version 4");
    const put = calls.find((c) => c.method === "PUT");
    expect(put.path).toBe("/rest/api/content/5");
    expect(put.options.body.title).toBe("T");
    expect(put.options.body.version.number).toBe(4);
    expect(put.options.body.body.storage.value).toBe("<p>new</p>");
  });

  test("update_page encodes the id in reads and writes", async () => {
    const { deps, calls } = makeDeps({ json: () => ({ title: "T", version: { number: 1 } }) });
    await runTool(deps, "confluence_update_page", { id: "a/b", title: "New", body: "<p>x</p>" });
    expect(calls[0].path).toBe("/rest/api/content/a%2Fb");
    expect(calls[1].path).toBe("/rest/api/content/a%2Fb");
    expect(calls[1].options.body.title).toBe("New");
  });

  test("revert_page restores old storage as the next version", async () => {
    const { deps, calls, confirmed } = makeDeps({
      json: (_m, _p, options) =>
        options?.query?.version ? { body: { storage: { value: "<p>old</p>" } } } : { title: "T", version: { number: 3 } },
    });
    await runTool(deps, "confluence_revert_page", { id: "5", version: 1 });
    expect(confirmed[0]).toContain("version 1");
    expect(confirmed[0]).toContain("version 4");
    const put = calls.find((c) => c.method === "PUT");
    expect(put.path).toBe("/rest/api/content/5");
    expect(put.options.body.body.storage.value).toBe("<p>old</p>");
    expect(put.options.body.version.number).toBe(4);
  });

  test("revert_page fails when the old version has no storage body", async () => {
    const { deps, calls } = makeDeps({
      json: (_m, _p, options) =>
        options?.query?.version ? {} : { title: "T", version: { number: 3 } },
    });
    await expect(runTool(deps, "confluence_revert_page", { id: "5", version: 1 })).rejects.toThrow(/storage/i);
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(0);
  });

  test("create_page supports parentId and delete_page moves to trash", async () => {
    const { deps, calls, confirmed } = makeDeps();
    await runTool(deps, "confluence_create_page", {
      spaceKey: "DOC",
      title: "T",
      body: "<p>x</p>",
      parentId: "9",
    });
    expect(calls[0].path).toBe("/rest/api/content");
    expect(calls[0].options.body.ancestors).toEqual([{ id: "9" }]);
    expect(confirmed[0]).toMatch(/Create page "T" in space DOC/);
    await runTool(deps, "confluence_delete_page", { id: "5" });
    expect(calls[1]).toMatchObject({ method: "DELETE", path: "/rest/api/content/5" });
    expect(confirmed[1]).toMatch(/Delete page 5/);
  });
});

describe("comments, labels and watch", () => {
  test("add_comment and delete_comment call the right endpoints", async () => {
    const { deps, calls, confirmed } = makeDeps();
    await runTool(deps, "confluence_add_comment", { pageId: "1", body: "<p>c</p>" });
    await runTool(deps, "confluence_delete_comment", { id: "7" });
    expect(calls[0]).toMatchObject({
      method: "POST",
      path: "/rest/api/content",
      options: { body: { type: "comment", container: { id: "1", type: "page" } } },
    });
    expect(calls[1]).toMatchObject({ method: "DELETE", path: "/rest/api/content/7" });
    expect(confirmed[0]).toMatch(/Add comment to page 1/);
    expect(confirmed[1]).toMatch(/Delete comment 7/);
  });

  test("update_comment sends container and next version after confirmation", async () => {
    const { deps, calls, confirmed } = makeDeps({
      json: () => ({ version: { number: 2 }, container: { id: "1", type: "page" } }),
    });
    await runTool(deps, "confluence_update_comment", { id: "7", body: "<p>new</p>" });
    expect(confirmed[0]).toMatch(/Update comment 7/);
    const put = calls.find((c) => c.method === "PUT");
    expect(put.path).toBe("/rest/api/content/7");
    expect(put.options.body.container).toEqual({ id: "1", type: "page" });
    expect(put.options.body.version.number).toBe(3);
  });

  test("add_label rejects an empty list and remove_label encodes the label", async () => {
    const { deps, calls, confirmed } = makeDeps();
    await expect(runTool(deps, "confluence_add_label", { id: "1", labels: [] })).rejects.toThrow(/label/i);
    expect(calls).toHaveLength(0);
    await runTool(deps, "confluence_add_label", { id: "1", labels: ["a", "b"] });
    expect(calls[0]).toMatchObject({
      method: "POST",
      path: "/rest/api/content/1/label",
      options: { body: [{ prefix: "global", name: "a" }, { prefix: "global", name: "b" }] },
    });
    await runTool(deps, "confluence_remove_label", { id: "1/2", label: "a b" });
    expect(calls[1].path).toBe("/rest/api/content/1%2F2/label/a%20b");
    expect(confirmed[1]).toMatch(/Remove label "a b" from page 1\/2/);
  });

  test("watch reads status without confirmation and writes only when asked", async () => {
    const { deps, calls, confirmed } = makeDeps();
    const signal = new AbortController().signal;
    await runTool(deps, "confluence_watch", { id: "7" }, { signal });
    expect(calls[0]).toMatchObject({
      method: "GET",
      path: "/rest/api/user/watch/content/7",
      options: { signal },
    });
    expect(confirmed).toHaveLength(0);
    await runTool(deps, "confluence_watch", { id: "7", watch: true });
    await runTool(deps, "confluence_watch", { id: "7", watch: false });
    expect(calls[1]).toMatchObject({ method: "POST", path: "/rest/api/user/watch/content/7" });
    expect(calls[2]).toMatchObject({ method: "DELETE", path: "/rest/api/user/watch/content/7" });
    expect(confirmed).toEqual(["Watch page 7", "Unwatch page 7"]);
  });
});

describe("write annotations", () => {
  test("destructive annotations cover overwriting and deleting tools", () => {
    const bad = [
      "confluence_update_page",
      "confluence_revert_page",
      "confluence_delete_page",
      "confluence_update_comment",
      "confluence_delete_comment",
      "confluence_remove_label",
    ];
    const tools = createTools(makeDeps().deps);
    for (const name of bad) {
      expect(tools.find((t) => t.name === name)?.annotations.destructiveHint).toBe(true);
    }
  });
});
