import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseDotenv, readEnvFile, resolveConfig } from "../extensions/confluence/config.ts";

describe("parseDotenv", () => {
  test("parses export, quotes and BOM", () => {
    const content = '\uFEFFexport CONFLUENCE_URL="https://x.test"\nTOKEN=\'abc\'\n# comment\nBAD LINE\n';
    expect(parseDotenv(content)).toEqual({ CONFLUENCE_URL: "https://x.test", TOKEN: "abc" });
  });
});

describe("readEnvFile", () => {
  test("reads a file and returns undefined when it is missing", () => {
    const dir = mkdtempSync(join(tmpdir(), "pi-confluence-config-"));
    try {
      const file = join(dir, ".env");
      writeFileSync(file, "CONFLUENCE_URL=https://x.test\n", "utf8");
      expect(readEnvFile(file)).toBe("CONFLUENCE_URL=https://x.test\n");
      expect(readEnvFile(join(dir, "missing.env"))).toBeUndefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("resolveConfig", () => {
  test("reads base, token and read-only from the environment", () => {
    const cfg = resolveConfig(
      { CONFLUENCE_URL: "https://x.test///", CONFLUENCE_TOKEN: "tok", CONFLUENCE_READONLY: "1" },
      () => undefined,
    );
    expect(cfg).toEqual({ baseUrl: "https://x.test", token: "tok", readOnly: true });
  });

  test("falls back to dotenv for url, token and readOnly", () => {
    const cfg = resolveConfig(
      {},
      () => "CONFLUENCE_URL=https://from-file\nCONFLUENCE_TOKEN=tok2\nCONFLUENCE_READONLY=1\n",
    );
    expect(cfg).toEqual({ baseUrl: "https://from-file", token: "tok2", readOnly: true });
  });

  test("env overrides dotenv, empty env values fall back", () => {
    const cfg = resolveConfig(
      { CONFLUENCE_URL: "", CONFLUENCE_TOKEN: "env-tok", CONFLUENCE_READONLY: "0" },
      () => "CONFLUENCE_URL=https://file.test\nCONFLUENCE_TOKEN=file-tok\nCONFLUENCE_READONLY=1\n",
    );
    expect(cfg).toEqual({ baseUrl: "https://file.test", token: "env-tok", readOnly: false });
  });

  test("normalizes a base URL that includes a context path", () => {
    const cfg = resolveConfig(
      { CONFLUENCE_URL: "https://x.test/confluence/", CONFLUENCE_TOKEN: "tok" },
      () => undefined,
    );
    expect(cfg.baseUrl).toBe("https://x.test/confluence");
  });

  test("throws for missing keys without leaking values", () => {
    expect(() => resolveConfig({ CONFLUENCE_URL: "https://x.test" }, () => undefined)).toThrow(/CONFLUENCE_TOKEN/);
    expect(() => resolveConfig({ CONFLUENCE_TOKEN: "tok" }, () => undefined)).toThrow(/CONFLUENCE_URL/);
  });

  test("rejects invalid base URLs and never prints the token", () => {
    const urls = [
      "not a url",
      "ftp://x.test",
      "https://x.test/?a=1",
      "https://x.test/#h",
      "https://u:p@x.test",
    ];
    for (const url of urls) {
      let message = "";
      try {
        resolveConfig({ CONFLUENCE_URL: url, CONFLUENCE_TOKEN: "secret" }, () => undefined);
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message).toMatch(/CONFLUENCE_URL/);
      expect(message).not.toContain("secret");
    }
  });
});
