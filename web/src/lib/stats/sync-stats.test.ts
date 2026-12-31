import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";

const files = [
  ["stats/agents.json", "public/stats/agents.json"],
  ["agents/index.json", "src/generated/registry-index.json"],
] as const;

function checkout(t: TestContext, local = false) {
  const root = mkdtempSync(join(tmpdir(), "web-sync-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const web = join(root, "web");
  mkdirSync(join(web, "scripts"), { recursive: true });
  copyFileSync(new URL("../../../scripts/sync-stats.mjs", import.meta.url), join(web, "scripts/sync-stats.mjs"));
  if (local) {
    for (const [source] of files) {
      mkdirSync(dirname(join(root, source)), { recursive: true });
      writeFileSync(join(root, source), source);
    }
  }
  writeFileSync(join(web, "fetch.mjs"), `
    globalThis.fetch = async (input, init) => {
      const url = new URL(input);
      if (url.origin !== "https://api.github.com") throw new Error("Unexpected origin");
      if (init.headers.authorization !== "Bearer fixture") throw new Error("Wrong configuration");
      return new Response(url.pathname + "@" + url.searchParams.get("ref"));
    };
  `);
  return (env: Record<string, string>, expected?: string) => {
    const child = spawnSync(process.execPath, ["--import", "./fetch.mjs", "./scripts/sync-stats.mjs"], {
      cwd: web, encoding: "utf8", env: { NODE_ENV: "test", ...env },
    });
    if (!local && !expected) {
      assert.equal(child.status, 1);
      assert.match(child.stderr, /OPENADMINOS_GITHUB_TOKEN/);
      return;
    }
    assert.equal(child.status, 0, child.stderr);
    for (const [source, dest] of files) {
      const [repo, ref] = (expected ?? "").split("@");
      assert.equal(readFileSync(join(web, dest), "utf8"), local ? source : `/repos/${repo}/contents/${source}@${ref}`);
    }
  };
}

test("prebuild copies both local files without GitHub configuration", t => checkout(t, true)({}));
test("isolated prebuild explains how to supply missing repository data", t => checkout(t)({}));
test("isolated prebuild uses canonical defaults and ignores obsolete deployment overrides", t => {
  checkout(t)({ OPENADMINOS_GITHUB_TOKEN: "fixture", OPENAGENTS_GITHUB_TOKEN: "old", OPENAGENTS_GITHUB_OWNER: "old" },
    "OpenAdminOS/OpenAdminOS@main");
});
test("isolated prebuild honors a fork and fetches the deployed SHA before its branch", t => {
  checkout(t)({
    OPENADMINOS_GITHUB_TOKEN: "fixture", OPENADMINOS_GITHUB_OWNER: "owner", OPENADMINOS_GITHUB_REPO: "fork",
    OPENADMINOS_GITHUB_BRANCH: "branch", VERCEL_GIT_COMMIT_SHA: "abc123",
  }, "owner/fork@abc123");
});
test("isolated prebuild preserves legacy configuration and branch names", t => {
  checkout(t)({
    OPENAGENTS_GITHUB_TOKEN: "fixture", OPENAGENTS_GITHUB_OWNER: "old", OPENAGENTS_GITHUB_REPO: "fork",
    OPENAGENTS_GITHUB_BRANCH: "release/one&two",
  }, "old/fork@release/one&two");
});
