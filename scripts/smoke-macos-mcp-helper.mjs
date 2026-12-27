import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { desktopTools, initialize, smokeStandalone, withHelper } from "./desktop-helper-smoke.mjs";

const [binary, ...args] = process.argv.slice(2);
if (!binary) throw new Error("Pass the path to the published macOS MCP helper.");

const macTools = [...desktopTools, "desktop_element_at_point", "desktop_get_selection"].sort();
let permissions;
await withHelper(binary, ["--host", ...args], async ({ send, reply }) => {
  const nonce = randomBytes(32).toString("base64url");
  send({ oaos: "hello", nonce, blockedApps: ["com.apple.preview"], parentPid: process.pid });
  send(initialize);
  const initialized = await reply(1);
  assert.equal(initialized.protocolVersion, "2025-06-18");
  assert.equal(initialized.serverInfo.name, "oaos-macos-mcp");
  permissions = initialized._meta?.oaosPermissions;
  assert.ok(["granted", "denied"].includes(permissions?.accessibility));
  assert.ok(["granted", "denied", "unknown"].includes(permissions?.screenRecording));
  send({ jsonrpc: "2.0", method: "notifications/initialized" });
  send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  const result = await reply(2);
  const toolNames = result.tools.map(({ name }) => name).sort();
  assert.ok(!toolNames.some(name => name.startsWith("oaos/pick")), "The host-only picker must stay out of tools/list.");
  assert.deepEqual(toolNames, macTools);
  async function tool(id, name, args, suppliedNonce, refusal) {
    send({ jsonrpc: "2.0", id, method: "tools/call", params: {
      name, arguments: args, _meta: { oaosNonce: suppliedNonce },
    } });
    return reply(id, refusal);
  }

  await tool(3, "desktop_list_apps", {}, "bad-nonce", "bad-nonce");
  const { structuredContent } = await tool(4, "desktop_list_apps", {}, nonce);
  assert.ok(Array.isArray(structuredContent.apps) && structuredContent.apps.length > 0);
  for (const app of structuredContent.apps) {
    assert.equal(app.appId, app.image);
    assert.ok(app.name);
    assert.equal(["com.apple.preview", "com.apple.terminal"].includes(app.appId.toLowerCase()), false);
  }

  if (process.env.OPENADMINOS_EXPECT_MACOS_TCC_DENIED === "1") {
    assert.equal(permissions.accessibility, "denied");
    assert.equal(permissions.screenRecording, "denied");
  }
  if (permissions.accessibility === "denied") {
    await tool(5, "desktop_snapshot", { windowId: "1" }, nonce, "accessibility-denied");
  }
  if (permissions.screenRecording === "denied") {
    await tool(6, "desktop_capture", { windowId: "1" }, nonce, "screen-recording-denied");
  }

  send({ jsonrpc: "2.0", id: 7, method: "oaos/pick", params: { _meta: { oaosNonce: "bad-nonce" } } });
  await reply(7, "bad-nonce");
  send({ jsonrpc: "2.0", id: 8, method: "oaos/pick", params: { timeoutMs: 0, _meta: { oaosNonce: nonce } } });
  await reply(8, "invalid-arguments");
});
console.log(`macOS MCP helper initialized, announced ${macTools.length} tools, enforced the nonce, listed apps and exited on stdin close. Permissions ${JSON.stringify(permissions)}.`);
await smokeStandalone(binary, "oaos-macos-mcp", macTools);
