import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createInterface } from "node:readline";
import { resolve } from "node:path";

const [binary, ...args] = process.argv.slice(2);
if (!binary) throw new Error("Pass the path to the published Windows MCP helper.");
const tools = [
  "desktop_capture", "desktop_find", "desktop_focus", "desktop_invoke", "desktop_key",
  "desktop_launch", "desktop_list_apps", "desktop_list_windows", "desktop_scroll", "desktop_snapshot", "desktop_type",
];

const child = spawn(resolve(binary), args, { stdio: ["pipe", "pipe", "inherit"], windowsHide: true });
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

async function reply(id) {
  for (;;) {
    const { value, done } = await output.next();
    assert.equal(done, false, "The helper exited before its response.");
    const message = JSON.parse(value);
    if (message.method === "notifications/oaos/event") continue;
    assert.equal(message.jsonrpc, "2.0");
    assert.equal(message.id, id);
    assert.equal(message.error, undefined, JSON.stringify(message.error));
    return message.result;
  }
}

function within(promise, milliseconds, message) {
  let timer;
  const deadline = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), milliseconds); });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

try {
  send({ oaos: "hello", nonce: randomBytes(32).toString("base64url"), blockedApps: [], parentPid: process.pid });
  send({ jsonrpc: "2.0", id: 1, method: "initialize", params: {
    protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "protocol-smoke", version: "1" },
  } });
  assert.equal((await within(reply(1), 3000, "The helper did not initialize within 3 seconds.")).protocolVersion, "2025-06-18");
  send({ jsonrpc: "2.0", method: "notifications/initialized" });
  send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  const result = await within(reply(2), 3000, "The helper did not list its tools within 3 seconds.");
  assert.deepEqual(result.tools.map(({ name }) => name).sort(), tools);
  child.stdin.end();
  assert.equal(await within(exited, 3000, "The helper did not exit within 3 seconds of stdin closing."), 0);
  console.log(`Windows MCP helper initialized, announced ${tools.length} tools and exited on stdin close.`);
} finally {
  if (child.exitCode === null) child.kill();
}
