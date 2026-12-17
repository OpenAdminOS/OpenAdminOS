import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { agentTemplateToRegistrySummary, parseAgentTemplate } from "./agent-template.js";
import { effectiveAgentManifestIssue, getAgentUpdatesDir, loadAgentModule, setAgentUpdatesDir } from "./index.js";

for (const { slug, useBundle, mode } of [
  { slug: "intune-rbac-auditor", useBundle: true, mode: "read" },
  { slug: "intune-rbac-hardener", useBundle: true, mode: "write" },
  { slug: "find-inactive-devices", useBundle: false, mode: "read" },
]) {
  test(`${slug} loads its ${useBundle ? "bundled" : "downloaded"} manifest after install`, async () => {
    const bundledDir = new URL(`../../../agents/${slug}/`, import.meta.url);
    const source = readFileSync(new URL("manifest.yaml", bundledDir), "utf8");
    const manifest = parseAgentTemplate(source);
    const overrideName = "Downloaded agent name";
    const overrideSource = source.replace(/^  name: .*$/m, `  name: ${overrideName}`);
    assert.equal(parseAgentTemplate(overrideSource).descriptor.name, overrideName);

    const previousUpdatesDir = getAgentUpdatesDir();
    const updatesDir = mkdtempSync(join(tmpdir(), "openadminos-agent-updates-"));
    try {
      mkdirSync(join(updatesDir, slug));
      writeFileSync(join(updatesDir, slug, "manifest.yaml"), overrideSource);
      setAgentUpdatesDir(updatesDir);

      const agent = { ...agentTemplateToRegistrySummary(manifest), registryPath: `agents/${slug}` };
      const module = await loadAgentModule(agent);
      assert.equal(module.name, useBundle ? manifest.descriptor.name : overrideName);
      assert.equal(module.mode, mode);
      if (useBundle) assert.ok(existsSync(new URL("agent.mjs", bundledDir)));

      writeFileSync(join(updatesDir, slug, "manifest.yaml"), "descriptor: []");
      await assert.rejects(loadAgentModule(agent), /descriptor/);
      assert.equal(effectiveAgentManifestIssue(agent)?.source, "update");
    } finally {
      setAgentUpdatesDir(previousUpdatesDir);
      rmSync(updatesDir, { recursive: true, force: true });
    }
  });
}
