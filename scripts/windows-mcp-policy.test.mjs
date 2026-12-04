import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const policy = readFileSync(new URL("../apps/desktop/electron/device-control/desktop-policy.ts", import.meta.url), "utf8");
const helper = readFileSync(new URL("../apps/desktop/native/windows-mcp/src/ExplorerView.cs", import.meta.url), "utf8");

test("Windows MCP helper extensions match the desktop policy", () => {
  const windows = policy.match(/\bwindows:\s*\{([^}]+)\}/)?.[1];
  assert.ok(windows, "Missing Windows desktop policy");

  for (const [policyName, helperName] of [
    ["scripts", "ScriptExtensions"],
    ["executables", "ExecutableExtensions"],
  ]) {
    const expected = windows.match(new RegExp(`\\b${policyName}:\\s*(\\[[^\\]]+\\])`))?.[1];
    const actual = helper.match(new RegExp(`\\b${helperName}\\s*=\\s*new\\([^)]*\\)\\s*\\{([^}]+)\\}`))?.[1];
    assert.ok(expected, `Missing ${policyName} in the desktop policy`);
    assert.ok(actual, `Missing ${helperName} in the native helper`);
    const nativeExtensions = actual.trim().replace(/,\s*$/, "");
    assert.deepEqual(JSON.parse(`[${nativeExtensions}]`).sort(), JSON.parse(expected).sort());
  }
});
