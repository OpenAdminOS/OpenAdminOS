import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { registerProviderFixtureDirectory } from "../../../tests/provider-test-guard.mjs";
import { beforeQuit } from "./before-quit.js";
import { CallCapture } from "./nova-call-capture/capture.js";
import { NovaCallSession } from "./nova-call-capture/session.js";

function deferred() {
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  return { pending, finish };
}

test("quit keeps the forced termination timer alive until a stalled helper closes", { timeout: 10_000 }, async t => {
  // Only a ready frame. Simulate a blocked control queue that ignores EOF.
  const dir = await mkdtemp(join(tmpdir(), "nova-quit-"));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  registerProviderFixtureDirectory(dir);
  const script = join(dir, "stalled-helper.cjs");
  await writeFile(script, `
    process.stdin.resume();
    process.stdout.write(Buffer.from([1, 0, 0]));
    setTimeout(() => {}, 8000);
  `);
  const helper = spawn(process.execPath, [script]);
  const ready = deferred();
  const resumed = deferred();
  const call = new NovaCallSession({
    context: async () => ({ key: "local", model: async () => assert.fail() }),
    capture: (onState, onPcm) => new CallCapture({ executable: "unused", launch: () => helper, onState, onPcm }),
    vad: () => assert.fail(),
    transcriber: async () => ({ transcribe: async () => assert.fail(), stop() {} }),
    retrieve: async () => assert.fail(),
    changed: view => { if (view.state === "waiting-audio") ready.finish(); },
  });
  t.after(() => { call.stop(); helper.kill("SIGKILL"); });
  await call.start(true);
  await ready.pending;
  const handle = beforeQuit({
    stopNovaCall: () => call.stopForQuit(),
    stopDeviceControl: () => undefined,
    quit: resumed.finish,
  });
  const event = new Event("before-quit", { cancelable: true });
  handle(event);
  assert.equal(event.defaultPrevented, true);
  assert.equal(call.view().state, "stopping");
  await resumed.pending;
  assert.equal(helper.killed, true);
  assert.equal(call.view().state, "stopped");
});

for (const first of ["capture", "device control"]) {
  test(`repeated quits wait for both stops when ${first} finishes first`, async t => {
    const capture = deferred();
    const control = deferred();
    const stopNovaCall = t.mock.fn(() => capture.pending);
    const stopDeviceControl = t.mock.fn(() => control.pending);
    const quit = t.mock.fn(() => assert.equal(requestQuit(), false));
    const handle = beforeQuit({ stopNovaCall, stopDeviceControl, quit });
    function requestQuit() {
      const event = new Event("before-quit", { cancelable: true });
      handle(event);
      return event.defaultPrevented;
    }

    assert.equal(requestQuit(), true);
    assert.equal(requestQuit(), true);
    const [early, late] = first === "capture" ? [capture, control] : [control, capture];
    early.finish();
    await setImmediate();
    assert.equal(requestQuit(), true);
    assert.equal(quit.mock.callCount(), 0);
    late.finish();
    await setImmediate();
    assert.equal(quit.mock.callCount(), 1);
    assert.equal(stopNovaCall.mock.callCount(), 1);
    assert.equal(stopDeviceControl.mock.callCount(), 1);
  });
}

test("idle quit proceeds synchronously without a second quit request", () => {
  const handle = beforeQuit({
    stopNovaCall: () => undefined,
    stopDeviceControl: () => undefined,
    quit: () => assert.fail("unexpected quit retry"),
  });
  handle({ preventDefault: () => assert.fail("unexpected delay") });
});
