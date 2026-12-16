import { describe, expect, test } from "bun:test";
import { absoluteUrl, buildUrl, isWriteMethod, nextVersion } from "../extensions/confluence/format.ts";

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

describe("absoluteUrl", () => {
  test("prefixes relative links, keeps absolute ones", () => {
    expect(absoluteUrl("https://x.test", "/download/attachments/1/f.pdf")).toBe(
      "https://x.test/download/attachments/1/f.pdf",
    );
    expect(absoluteUrl("https://x.test", "https://other/z")).toBe("https://other/z");
  });
});
