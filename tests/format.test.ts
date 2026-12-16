import { describe, expect, test } from "bun:test";
import {
  apiPath,
  buildUrl,
  fileNameFromPath,
  formatResult,
  isWriteMethod,
  nextVersion,
  normalizeApiPath,
  normalizeMethod,
  resolveDownloadUrl,
  restPath,
} from "../extensions/confluence/format.ts";

describe("buildUrl", () => {
  test("joins base and path, no query", () => {
    expect(buildUrl("https://x.test", "/rest/api/content/1")).toBe("https://x.test/rest/api/content/1");
  });
  test("appends encoded query, skipping undefined", () => {
    expect(buildUrl("https://x.test", "/rest/api/content/search", { cql: 'type=page', limit: 10, expand: undefined })).toBe(
      "https://x.test/rest/api/content/search?cql=type%3Dpage&limit=10",
    );
  });
});

describe("isWriteMethod", () => {
  test("classifies read vs write, case-insensitively", () => {
    expect(isWriteMethod("GET")).toBe(false);
    expect(isWriteMethod("head")).toBe(false);
    expect(isWriteMethod("POST")).toBe(true);
    expect(isWriteMethod("put")).toBe(true);
    expect(isWriteMethod("DELETE")).toBe(true);
    expect(isWriteMethod("PATCH")).toBe(true);
  });
});

describe("nextVersion", () => {
  test("increments", () => {
    expect(nextVersion(3)).toBe(4);
  });
});

describe("restPath", () => {
  test("encodes each segment and rejects dot or empty segments", () => {
    expect(restPath("/rest/api", "content", "a/b?c")).toBe("/rest/api/content/a%2Fb%3Fc");
    expect(apiPath("content", "1")).toBe("/rest/api/content/1");
    expect(restPath("/rest/experimental", "content", "1", "version")).toBe("/rest/experimental/content/1/version");
    for (const bad of ["", ".", ".."]) {
      expect(() => restPath("/rest/api", "content", bad)).toThrow();
    }
  });
});

describe("normalizeApiPath", () => {
  test("prefixes paths under /rest/api", () => {
    expect(normalizeApiPath("/content/123")).toBe("/rest/api/content/123");
    expect(normalizeApiPath("content/123")).toBe("/rest/api/content/123");
    expect(normalizeApiPath("/rest/api/content/123")).toBe("/rest/api/content/123");
    expect(normalizeApiPath(" /rest/api ")).toBe("/rest/api");
  });

  test("rejects absolute, traversal, experimental and malformed paths", () => {
    const bad = [
      "",
      "https://evil.test/x",
      "//evil.test/x",
      "/rest/api/../admin",
      "/rest/api/%2e%2e/admin",
      "/content/%2e%2e/admin",
      "/rest/api/%2f..",
      "/rest/experimental/content/1",
      "/rest/other/x",
      "/content?x=1",
      "/content#x",
      "/content\\..",
      "/content/%ZZ",
    ];
    for (const path of bad) expect(() => normalizeApiPath(path)).toThrow();
  });
});

describe("resolveDownloadUrl", () => {
  const base = "https://x.test/confluence";

  test("keeps relative links under the configured base path and origin", () => {
    expect(resolveDownloadUrl(base, "/download/a.pdf")).toBe("https://x.test/confluence/download/a.pdf");
    expect(resolveDownloadUrl(base, "download/a.pdf")).toBe("https://x.test/confluence/download/a.pdf");
    expect(resolveDownloadUrl(base, "https://x.test/confluence/download/a.pdf")).toBe(
      "https://x.test/confluence/download/a.pdf",
    );
    expect(resolveDownloadUrl("https://x.test", "/download/a.pdf")).toBe("https://x.test/download/a.pdf");
  });

  test("rejects other origins, other base paths, protocol-relative and credential URLs", () => {
    const bad = [
      "",
      "https://evil.test/a",
      "//evil.test/a",
      "https://x.test/other-app/a",
      "https://x.test/confluence2/a",
      "https://u:p@x.test/confluence/a",
      "file:///tmp/a",
      "https://x.test/confluence/../admin",
    ];
    for (const link of bad) expect(() => resolveDownloadUrl(base, link)).toThrow();
  });

  test("rejects malformed bases and malformed absolute links", () => {
    expect(() => resolveDownloadUrl("not a url", "/x")).toThrow(/base URL/i);
    expect(() => resolveDownloadUrl("ftp://x.test", "/x")).toThrow(/http/i);
    expect(() => resolveDownloadUrl(base, "http://[invalid")).toThrow(/valid URL/i);
    expect(() => resolveDownloadUrl(base, "/download\\a")).toThrow(/backslash/i);
  });
});

describe("normalizeMethod", () => {
  test("trims, uppercases and validates tokens", () => {
    expect(normalizeMethod(" get ")).toBe("GET");
    expect(normalizeMethod("post")).toBe("POST");
    expect(normalizeMethod("M-SEARCH")).toBe("M-SEARCH");
    for (const bad of ["", "BAD METHOD", "G3T?"]) expect(() => normalizeMethod(bad)).toThrow();
  });
});

describe("fileNameFromPath", () => {
  test("extracts a filename and rejects directories/empty paths", () => {
    expect(fileNameFromPath("/tmp/a.txt")).toBe("a.txt");
    expect(fileNameFromPath("C:\\tmp\\a.txt")).toBe("a.txt");
    expect(fileNameFromPath("a.txt")).toBe("a.txt");
    for (const bad of ["", "/tmp/", "/"]) expect(() => fileNameFromPath(bad)).toThrow();
  });
});

describe("formatResult", () => {
  test("renders undefined, strings and JSON values", () => {
    expect(formatResult(undefined)).toBe("");
    expect(formatResult("text")).toBe("text");
    expect(formatResult({ ok: true })).toBe(JSON.stringify({ ok: true }, null, 2));
    expect(formatResult(42)).toBe("42");
    expect(formatResult(() => {})).toContain("=>");
  });
});
