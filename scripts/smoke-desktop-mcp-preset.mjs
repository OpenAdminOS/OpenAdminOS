import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { desktopMcpInstallUrl } from "../apps/desktop/electron/device-control/desktop/client-setup.ts";
import { initialize, withHelper } from "./desktop-helper-smoke.mjs";

const binary = process.argv[2];
if (!binary) throw new Error("Pass the path to the published desktop MCP helper.");
const directory = await mkdtemp(join(tmpdir(), "oaos-mcp-install-"));
const allowed = ["desktop_find", "desktop_list_windows", "desktop_snapshot"];
try {
  for (const client of ["vscode", "cursor"]) {
    // Use the unmodified command and arguments carried by the installation link.
    const url = new URL(desktopMcpInstallUrl(client, resolve(binary), directory));
    const config = client === "vscode"
      ? JSON.parse(decodeURIComponent(url.search.slice(1)))
      : JSON.parse(Buffer.from(url.searchParams.get("config"), "base64").toString("utf8"));
    assert.equal(config.command, resolve(binary));
    const audit = join(directory, "logs", `desktop-mcp-${client}.jsonl`);
    assert.deepEqual(config.args, [
      "--tools", "desktop_list_windows,desktop_snapshot,desktop_find", "--audit-log", audit,
    ]);
    const hello = { oaos: "hello", nonce: "A".repeat(43), blockedApps: [], parentPid: process.pid };
    await withHelper(config.command, config.args, async ({ send, reply }) => {
      send(hello);
      await reply(null, "not-initialized");
    });
    await withHelper(config.command, config.args, async ({ send, reply }) => {
      send(initialize);
      assert.doesNotMatch((await reply(1)).instructions, /desktop_focus/);
      send({ jsonrpc: "2.0", method: "notifications/initialized" });
      send(hello);
      await reply(null, "invalid-request");
      send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
      const { tools } = await reply(2);
      assert.deepEqual(tools.map(tool => tool.name).sort(), allowed);
      assert.ok(tools.every(tool => tool.annotations.readOnlyHint === true));
      let id = 2;
      for (const name of ["desktop_invoke", "desktop_capture", "desktop_batch", "desktop_clipboard"]) {
        send({ jsonrpc: "2.0", id: ++id, method: "tools/call",
          params: { name, arguments: {}, _meta: { oaosNonce: hello.nonce } } });
        await reply(id, "unknown-tool");
      }
      // Exercise authorized dispatch without reading a window on the machine running this test.
      for (const name of ["desktop_snapshot", "desktop_find"]) {
        send({ jsonrpc: "2.0", id: ++id, method: "tools/call",
          params: { name, arguments: { windowId: "unlisted-test-window" } } });
        assert.equal((await reply(id)).isError, true);
      }
    }, {
      // The client may inherit other helper settings. Explicit preset flags must
      // still control both the grant and the destination of every audit row.
      OAOS_MCP_TOOLS: "desktop_invoke,desktop_capture,desktop_batch,desktop_clipboard",
      OAOS_MCP_AUDIT_LOG: directory,
    });
    const log = await readFile(audit, "utf8");
    const calls = log.trim().split("\n").map(line => JSON.parse(line));
    assert.deepEqual(calls.map(call => call.tool), [
      "desktop_invoke", "desktop_capture", "desktop_batch", "desktop_clipboard", "desktop_snapshot", "desktop_find",
    ]);
    assert.ok(calls.every(call => call.mode === "standalone" && call.ok === false));
    assert.ok(calls.slice(0, 4).every(call => call.code === "unknown-tool"));
    assert.ok(calls.slice(4).every(call => call.code && call.code !== "unknown-tool"));
    assert.ok(!log.includes("unlisted-test-window") && !log.includes(hello.nonce));
  }
  console.log("Both desktop MCP install presets enforced the read-only tool list and audited calls.");
} finally {
  await rm(directory, { recursive: true, force: true });
}
