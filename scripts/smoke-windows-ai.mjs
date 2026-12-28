// Isolated Windows CI runner. Exercises the same lookup, installation and
// GetReadyState path as the desktop. Never request a model download.
import assert from "node:assert/strict";
import { basename, dirname, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { providerCatalog } from "@openadminos/agent-sdk";
import { createWindowsAiLlm } from "@openadminos/runtime";
import { checkWindowsAi, requireWindowsAiHelper, setupWindowsAi } from "../apps/desktop/electron/windows-ai.ts";

assert.equal(process.platform, "win32");
process.resourcesPath = resolve("apps/desktop/electron");
const windows = providerCatalog.find(p => p.id === "windows-ai");
const before = await checkWindowsAi(windows);
assert.equal(before.windowsAiSetup, "install", before.detail);
const cancelled = await setupWindowsAi(windows, async () => false);
assert.equal(cancelled.windowsAiSetup, "install");
const checked = await setupWindowsAi(windows, async action => {
  assert.equal(action, "install");
  return true;
});
assert.ok(!checked.checkFailed && checked.windowsAiSetup !== "install", checked.detail);
const helper = await requireWindowsAiHelper();
const run = input => JSON.parse(execFileSync(helper, [], { input, encoding: "utf8", timeout: 15_000 }));
assert.equal(run("bad input").state, "InvalidRequest");
assert.equal(run('{"command":"unknown"}').state, "InvalidRequest");
const probe = run('{"command":"probe"}');
assert.equal(probe.packageFullName, basename(dirname(helper)), "The model probe must run with the installed package identity");
console.log("Windows AI packaged probe", process.arch, probe.state, probe.activated ? "activated" : "direct", probe.access);
assert.match(probe.packageFullName, new RegExp(`_${process.arch}__`, "i"));
if (probe.state === "CapabilityMissing") {
  // Windows Server 2025 reports this from GetReadyState even with a declared
  // capability. Require a server SKU and independently verify the installed
  // manifest in the PowerShell harness. A client PC must still fail here.
  assert.equal(process.env.OAOS_CI_WINDOWS_PRODUCT_TYPE, "3", "Missing Windows AI capability on a client");
  assert.equal(checked.status, "error");
  assert.deepEqual(checked.models, []);
  assert.equal(checked.windowsAiSetup, undefined);
  assert.match(checked.detail, /system AI models/);
} else {
  assert.ok(["Ready", "NotReady", "NotSupportedOnCurrentSystem", "NotCompatibleWithSystemHardware",
    "OSUpdateNeeded", "DisabledByUser", "BlockedByPolicy"].includes(probe.state), probe.state);
}
assert.equal(checked.status === "connected", probe.state === "Ready");
assert.equal(checked.windowsAiSetup === "prepare", probe.state === "NotReady");
if (checked.windowsAiSetup === "prepare") {
  const declined = await setupWindowsAi(windows, async action => {
    assert.equal(action, "prepare");
    return false;
  });
  assert.equal(declined.windowsAiSetup, "prepare");
}
// A regular hosted runner has no NPU. Generation must report the OS state
// without downloading anything. A ready machine can also exercise inference.
if (probe.state === "Ready") {
  const answer = await createWindowsAiLlm(requireWindowsAiHelper).complete({
    system: "Answer in English.", prompt: "What is two plus two?",
  });
  assert.ok(answer.text.trim());
} else {
  const rejected = run('{"command":"complete","prompt":"What is two plus two?"}');
  assert.equal(rejected.state, probe.state);
  assert.equal(rejected.text, null);
}
