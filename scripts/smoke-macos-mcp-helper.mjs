import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createInterface } from "node:readline";
import { resolve } from "node:path";

const [binary, ...args] = process.argv.slice(2);
if (!binary) throw new Error("Pass the path to the published macOS MCP helper.");
const tools = [
  "desktop_capture", "desktop_element_at_point", "desktop_find", "desktop_focus", "desktop_get_selection", "desktop_invoke", "desktop_key",
  "desktop_launch", "desktop_list_apps", "desktop_list_windows", "desktop_scroll", "desktop_snapshot", "desktop_type",
];

const child = spawn(resolve(binary), args, { stdio: ["pipe", "pipe", "inherit"] });
const exited = new Promise((resolveExit, reject) => {
  child.once("error", reject);
  child.once("close", (code) => resolveExit(code));
});
void exited.catch(() => {});
const output = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
child.stdin.on("error", () => {});
function send(value) {
  child.stdin.write(JSON.stringify(value) + "\n");
}

async function reply(id, refusal) {
  for (;;) {
    const { value, done } = await output.next();
    assert.equal(done, false, "The helper exited before its response.");
    const message = JSON.parse(value);
    if (message.method === "notifications/oaos/event") continue;
    assert.equal(message.jsonrpc, "2.0");
    assert.equal(message.id, id);
    if (refusal) {
      assert.equal(message.error?.data?.code, refusal, JSON.stringify(message.error));
      assert.equal(typeof message.error?.message, "string");
    } else {
      assert.equal(message.error, undefined, JSON.stringify(message.error));
    }
    return message.result;
  }
}

function within(promise, milliseconds, message) {
  let timer;
  const deadline = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), milliseconds); });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

try {
  const nonce = randomBytes(32).toString("base64url");
  send({ oaos: "hello", nonce, blockedApps: ["com.apple.preview"], parentPid: process.pid });
  send({ jsonrpc: "2.0", id: 1, method: "initialize", params: {
    protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "protocol-smoke", version: "1" },
  } });
  const initialized = await within(reply(1), 3000, "The helper did not initialize within 3 seconds.");
  assert.equal(initialized.protocolVersion, "2025-06-18");
  assert.equal(initialized.serverInfo.name, "oaos-macos-mcp");
  const permissions = initialized._meta?.oaosPermissions;
  assert.ok(["granted", "denied"].includes(permissions?.accessibility));
  assert.ok(["granted", "denied", "unknown"].includes(permissions?.screenRecording));
  send({ jsonrpc: "2.0", method: "notifications/initialized" });
  send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  const result = await within(reply(2), 3000, "The helper did not list its tools within 3 seconds.");
  const toolNames = result.tools.map(({ name }) => name).sort();
  assert.ok(!toolNames.some(name => name.startsWith("oaos/pick")), "The host-only picker must stay out of tools/list.");
  assert.deepEqual(toolNames, tools);
  async function tool(id, name, args, suppliedNonce, refusal) {
    send({ jsonrpc: "2.0", id, method: "tools/call", params: {
      name, arguments: args, _meta: { oaosNonce: suppliedNonce },
    } });
    return within(reply(id, refusal), 5000, `The helper did not respond to ${name} within 5 seconds.`);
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
  await within(reply(7, "bad-nonce"), 3000, "The helper did not refuse an unauthenticated pick.");
  send({ jsonrpc: "2.0", id: 8, method: "oaos/pick", params: { timeoutMs: 0, _meta: { oaosNonce: nonce } } });
  await within(reply(8, "invalid-arguments"), 3000, "The helper did not refuse an invalid timeout.");

  child.stdin.end();
  assert.equal(await within(exited, 3000, "The helper did not exit within 3 seconds of stdin closing."), 0);
  console.log(`macOS MCP helper initialized, announced ${tools.length} tools, enforced the nonce, listed apps and exited on stdin close. Permissions ${JSON.stringify(permissions)}.`);
} finally {
  if (child.exitCode === null) child.kill();
}
