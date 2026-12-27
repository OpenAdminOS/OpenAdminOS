import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { desktopTools, initialize, smokeStandalone, withHelper } from "./desktop-helper-smoke.mjs";

const [binary, ...args] = process.argv.slice(2);
if (!binary) throw new Error("Pass the path to the published Windows MCP helper.");

await withHelper(binary, ["--host", ...args], async ({ send, reply }) => {
  send({ oaos: "hello", nonce: randomBytes(32).toString("base64url"), blockedApps: [], parentPid: process.pid });
  send(initialize);
  assert.equal((await reply(1)).protocolVersion, "2025-06-18");
  send({ jsonrpc: "2.0", method: "notifications/initialized" });
  send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  const result = await reply(2);
  assert.deepEqual(result.tools.map(({ name }) => name).sort(), desktopTools);
});
console.log(`Windows MCP helper initialized, announced ${desktopTools.length} tools and exited on stdin close.`);
await smokeStandalone(binary, "oaos-windows-mcp");
