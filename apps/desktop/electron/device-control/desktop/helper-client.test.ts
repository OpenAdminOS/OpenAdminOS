import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { DesktopMcpHelperClient } from "./helper-client.js";
import { DESKTOP_TOOLS } from "./protocol.js";
import { fakeDesktopOptions as options, startFakeDesktopHelper as start } from "./helper.fixture.js";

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

test("sends the browser inspection flag only for an opted-in picker", async () => {
  for (const browserPicks of [
    { picker: true }, { picker: true, value: false }, { picker: true, value: true }, { picker: false, value: true },
  ]) {
    const { helper } = await start("picker", false, "darwin", browserPicks);
    try {
      assert.equal(helper.tools.some(tool => tool.name === "oaos/pick"), false);
    } finally { await helper.stop(); }
  }
});

test("strips the live-check environment and omits the hello flag", async (t) => {
  const variables = process.platform === "win32" ? ["OAOS_LIVE_CHECK"] : ["OAOS_LIVE_CHECK", "oaos_live_check"];
  for (const key of variables) {
    const previous = process.env[key];
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
    process.env[key] = "1";
  }
  const { helper } = await start("normal");
  await helper.stop();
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
  await assert.rejects(DesktopMcpHelperClient.start(options, { platform: "linux" }), { code: "unsupported-platform" });
  const missing = {
    code: "helper-missing",
    message: "The Windows MCP desktop helper is missing from this install. Reinstall OpenAdminOS.",
  };
  await assert.rejects(start("missing"), missing);
  await assert.rejects(DesktopMcpHelperClient.start(options, {
    platform: "win32", spawn: () => { throw Object.assign(new Error("Missing helper"), { code: "ENOENT" }); },
  }), missing);
});

test("cancels a private pick without stopping the helper and decodes the next pick", async () => {
  const { helper, child } = await start("picker", false, "darwin");
  try {
    assert.ok(!helper.tools.some(tool => tool.name.startsWith("oaos/pick")));
    const abort = new AbortController();
    const picked = helper.pickElement(1000, abort.signal);
    abort.abort();
    assert.equal(await picked, undefined);
    assert.equal(child.exitCode, null);
    const next = await helper.pickElement(1000);
    assert.equal(next?.appName, "Sample Notes");
    assert.deepEqual(next?.clickPoint, { x: -0.5, y: 12.5 });
    assert.deepEqual(next?.parents, [{ role: "AXWindow", name: "Notes" }]);
  } finally { await helper.stop(); }
});
