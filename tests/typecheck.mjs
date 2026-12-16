#!/usr/bin/env node
// Type-check the extension against an installed pi release. Resolution order:
//   1. a local devDependency: node_modules/@earendil-works/pi-coding-agent
//   2. the pi agent dir: PI_CODING_AGENT_DIR or ~/.pi/agent (install/releases/<current>)
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const slash = (p) => p.replaceAll("\\", "/");
const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));

function resolvePi() {
  const localRoot = join(repoRoot, "node_modules");
  const local = join(localRoot, "@earendil-works", "pi-coding-agent");
  if (existsSync(join(local, "dist", "index.d.ts"))) {
    return { version: "local devDependency", piDir: local, nodeModulesRoot: localRoot };
  }

  const agentDir = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
  const releases = join(agentDir, "install", "releases");
  const marker = join(agentDir, "install", "current-version");
  const versions = existsSync(releases)
    ? readdirSync(releases).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    : [];
  const version = existsSync(marker) ? readFileSync(marker, "utf8").trim() : versions.at(-1);
  if (!version) {
    throw new Error(
      "pi is not installed. Run pi once, or add @earendil-works/pi-coding-agent as a devDependency.",
    );
  }

  const releaseDir = join(releases, version);
  const piDir = join(releaseDir, "node_modules", "@earendil-works", "pi-coding-agent");
  if (!existsSync(join(piDir, "dist", "index.d.ts"))) {
    throw new Error(`pi type declarations not found for ${version}: ${piDir}`);
  }
  return { version, piDir, nodeModulesRoot: join(releaseDir, "node_modules") };
}

const { version, piDir, nodeModulesRoot } = resolvePi();
const typebox = join(nodeModulesRoot, "typebox", "build", "index.d.mts");
const configDir = mkdtempSync(join(tmpdir(), "pi-typecheck-"));
const configPath = join(configDir, "tsconfig.json");
writeFileSync(
  configPath,
  JSON.stringify(
    {
      compilerOptions: {
        strict: true,
        noEmit: true,
        target: "ES2022",
        module: "ESNext",
        moduleResolution: "Bundler",
        allowImportingTsExtensions: true,
        skipLibCheck: true,
        types: ["node"],
        typeRoots: [slash(join(nodeModulesRoot, "@types"))],
        paths: {
          "@earendil-works/pi-coding-agent": [slash(join(piDir, "dist", "index.d.ts"))],
          ...(existsSync(typebox) ? { typebox: [slash(typebox)] } : {}),
        },
      },
      include: [slash(join(repoRoot, "extensions", "confluence", "**", "*.ts"))],
    },
    null,
    2,
  ),
);

console.log(`Type-checking against pi ${version}`);
const localTsc = join(repoRoot, "node_modules", "typescript", "bin", "tsc");
const hasLocalTsc = existsSync(localTsc);
const result = hasLocalTsc
  ? spawnSync(process.execPath, [localTsc, "-p", configPath], { stdio: "inherit" })
  : spawnSync("tsc", ["-p", configPath], { stdio: "inherit", shell: true });
rmSync(configDir, { recursive: true, force: true });
process.exit(result.status ?? 1);
