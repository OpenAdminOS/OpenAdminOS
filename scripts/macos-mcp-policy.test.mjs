import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const policy = readFileSync(new URL("../apps/desktop/electron/device-control/desktop-policy.ts", import.meta.url), "utf8");
const helper = readFileSync(new URL("../apps/desktop/native/macos-mcp/Sources/OaosMacosMcp/Policy.swift", import.meta.url), "utf8");

test("macOS MCP helper extensions match the desktop policy", () => {
  const macos = policy.match(/\bmacos:\s*\{([^}]+)\}/)?.[1];
  assert.ok(macos, "Missing macOS desktop policy");

  for (const [policyName, helperName] of [
    ["scripts", "scriptExtensions"],
    ["executables", "executableExtensions"],
  ]) {
    const expected = macos.match(new RegExp(`\\b${policyName}:\\s*(\\[[^\\]]+\\])`))?.[1];
    const actual = helper.match(new RegExp(`\\b${helperName}:\\s*Set<String>\\s*=\\s*(\\[[^\\]]+\\])`))?.[1];
    assert.ok(expected, `Missing ${policyName} in the desktop policy`);
    assert.ok(actual, `Missing ${helperName} in the native helper`);
    assert.deepEqual(JSON.parse(actual).sort(), JSON.parse(expected).sort());
  }
});
