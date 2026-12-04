import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { test } from "node:test";
import { WindowsMcpHelperClient } from "./helper-client.js";
import { DESKTOP_TOOLS } from "./protocol.js";

const fakeHelper = String.raw`
import assert from "node:assert/strict";
import { createInterface } from "node:readline";
const tools = JSON.parse(process.argv[1]);
const mode = process.argv[2];
let phase = 0;
let nonce;
const lines = createInterface({ input: process.stdin });
const send = (value) => console.log(JSON.stringify({ jsonrpc: "2.0", ...value }));
lines.on("line", (line) => {
  const request = JSON.parse(line);
  if (phase++ === 0) {
    assert.equal(request.oaos, "hello");
    assert.deepEqual(request.blockedApps, ["sample.exe"]);
    assert.equal(request.parentPid, process.ppid);
    nonce = request.nonce;
    assert.equal(Buffer.from(nonce, "base64url").length, 32);
    return;
  }
  switch (request.method) {
    case "initialize":
      assert.equal(phase, 2);
      assert.equal(request.params.protocolVersion, "2025-06-18");
      send({ id: request.id, result: { protocolVersion: "2025-06-18", capabilities: { tools: {} } } });
      break;
    case "notifications/initialized":
      assert.equal(phase, 3);
      break;
    case "tools/list":
      assert.equal(phase, 4);
      send({ id: request.id, result: { tools: tools.map((name) => ({ name, description: "Fixture", inputSchema: {} })) } });
      break;
    case "tools/call":
      assert.equal(request.params._meta.oaosNonce, nonce);
      if (mode === "crash") process.exit(23);
      if (mode === "timeout") return;
      if (request.params.name === "desktop_snapshot") {
        assert.deepEqual(request.params.arguments, { windowId: "window" });
        send({ id: request.id, error: {
          code: -32000, message: "Choose an available app from the window list.",
          data: { code: "blocked-app" },
        } });
      } else {
        send({ method: "notifications/oaos/event", params: { type: "real-input", device: "keyboard", keyCode: 42 } });
        send({ id: request.id, result: { structuredContent: { windows: [] } } });
      }
      break;
    default: assert.fail(request.method);
  }
});
lines.on("close", () => process.exit(phase >= 4 ? 0 : 2));
`;

const options = { isPackaged: false, appPath: "/sample/app", blockedApps: ["sample.exe"] };

async function start(mode: string, packaged = false) {
  let child!: ChildProcessWithoutNullStreams;
  const helper = await WindowsMcpHelperClient.start({ ...options, isPackaged: packaged }, {
    platform: "win32", resourcesPath: "/sample/resources", captureTimeoutMs: 40,
    spawn: (path) => {
      assert.equal(path, packaged
        ? join("/sample/resources", "native/windows-mcp/oaos-windows-mcp.exe")
        : join(options.appPath, "electron/native/windows-mcp/oaos-windows-mcp.exe"));
      child = spawn(process.execPath, ["--input-type=module", "-e", fakeHelper, JSON.stringify(DESKTOP_TOOLS), mode]);
      return child;
    },
  });
  return { helper, child };
}

test("sends hello and nonce, initializes, maps tool errors and reports events without key data", async () => {
  const { helper } = await start("normal", true);
  try {
    assert.deepEqual(helper.tools.map((tool) => tool.name), DESKTOP_TOOLS);
    const input = once(helper, "event");
    assert.deepEqual(await helper.call("desktop_list_windows", {}), []);
    assert.deepEqual(await input, [{ type: "real-input", device: "keyboard" }]);
    await assert.rejects(helper.call("desktop_snapshot", { windowId: "window" }), {
      name: "DeviceControlRefusal", code: "blocked-app", message: "Choose an available app from the window list.",
    });
  } finally { await helper.stop(); }
});

test("closes stdin and lets the helper exit normally", async () => {
  const { helper, child } = await start("normal");
  const exit = once(child, "close");
  assert.equal(helper.stop(), helper.stop());
  await helper.stop();
  assert.deepEqual(await exit, [0, null]);
});

test("kills the helper on a capture timeout", async () => {
  const { helper, child } = await start("timeout");
  const exit = once(child, "close");
  await assert.rejects(helper.call("desktop_capture", { windowId: "window" }), { code: "helper-timeout" });
  assert.equal((await exit)[1], "SIGKILL");
  await helper.stop();
});

test("rejects a pending call when the helper crashes", async () => {
  const { helper, child } = await start("crash");
  const exit = once(child, "close");
  await assert.rejects(helper.call("desktop_list_windows", {}), { code: "helper-crashed" });
  assert.equal((await exit)[0], 23);
  await helper.stop();
});

test("reports unsupported platforms and a missing helper", async () => {
  await assert.rejects(WindowsMcpHelperClient.start(options, { platform: "linux" }), { code: "unsupported-platform" });
  await assert.rejects(WindowsMcpHelperClient.start(options, {
    platform: "win32", spawn: () => spawn(join(options.appPath, "absent.exe")),
  }), {
    code: "helper-missing",
    message: "The Windows MCP desktop helper is missing from this install. Reinstall OpenAdminOS.",
  });
});
