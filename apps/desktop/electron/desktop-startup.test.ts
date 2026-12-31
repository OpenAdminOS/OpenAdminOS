import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import type { OpenAdminOSApi } from "@openadminos/agent-sdk";
import { desktopStartup, mainWindowLauncher, startupFailureMessage, waitForMainFrame } from "./desktop-startup.js";

function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((success, failure) => { resolve = success; reject = failure; });
  return { promise, resolve, reject };
}

test("startup recovery identifies the local file without copying exception text", () => {
  const invalid = startupFailureMessage("state.json", new SyntaxError("invalid tenant@example.org"));
  const database = startupFailureMessage("openadminos.db", new Error("failed on tenant@example.org"));
  assert.match(invalid, /state\.json.*invalid JSON/);
  assert.match(database, /openadminos\.db/);
  for (const message of [invalid, database]) {
    assert.doesNotMatch(message, /tenant@example/);
    assert.match(message, /read and write access/);
    assert.match(message, /backup/);
  }
  assert.match(startupFailureMessage("state.json", { code: "ENOSPC" }), /not enough disk space to save state\.json/);
  assert.match(startupFailureMessage("openadminos.db", { code: "ERR_SQLITE_ERROR", errcode: 13 }), /not enough disk space to save openadminos\.db/);
});

test("a failed scheduler wake never opens a window and only shows recovery if a visible launch joined", async () => {
  for (const joined of [false, true]) {
    const startup = deferred();
    const notices: boolean[] = [];
    const ready = desktopStartup(startup.promise, false, (_, interactive) => notices.push(interactive));
    const wake = ready(true);
    const second = ready(!joined);
    startup.reject(new Error("state unavailable"));
    assert.deepEqual(await Promise.all([wake, second]), [false, false]);
    assert.deepEqual(notices, [joined]);
  }
});

function windowFixture() {
  const events: string[] = [];
  const bounds = deferred();
  const load = deferred();
  const window = {
    minimized: false,
    isDestroyed: () => false,
    isMinimized: () => window.minimized,
    restore: () => { events.push("restore"); window.minimized = false; },
    show: () => { events.push("show"); },
    focus: () => { events.push("focus"); },
  };
  let current: typeof window | null = null;
  const launch = mainWindowLauncher({
    current: () => current,
    loading: () => load.promise,
    create: async (route, waitForLoad) => {
      events.push("read bounds");
      await bounds.promise;
      current = window;
      events.push(`create ${route ?? "/"}`);
      if (waitForLoad) await load.promise;
      return window;
    },
    navigate: route => events.push(`navigate ${route}`),
  });
  return { launch, events, bounds, load, window };
}

test("two interactive launches wait for a delayed startup and share one window", async () => {
  for (const background of [false, true]) {
    const { launch, events, bounds, load } = windowFixture();
    const ipc = deferred();
    const initializing = ipc.promise.then(async () => {
      events.push("ipc ready");
      if (!background) await launch(undefined, "startup");
    });
    const ready = desktopStartup(initializing, !background, () => assert.fail());
    const requests = [1, 2].map(async () => { if (await ready(false)) await launch(); });
    await Promise.resolve();
    assert.deepEqual(events, []);
    ipc.resolve();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(events, ["ipc ready", "read bounds"]);
    bounds.resolve();
    load.resolve();
    await Promise.all(requests);
    assert.deepEqual(events, ["ipc ready", "read bounds", "create /", "show", "focus", "show", "focus"]);
  }
});

test("notifications open a missing window at the run and restore a minimized window for a later click", async () => {
  const { launch, events, bounds, load, window } = windowFixture();
  bounds.resolve();
  load.resolve();
  await launch("/runs/first");
  window.minimized = true;
  await launch("/runs/second");
  assert.deepEqual(events, [
    "read bounds", "create /runs/first", "show", "focus",
    "restore", "show", "focus", "navigate /runs/second",
  ]);
});

test("a click during startup waits for the existing renderer and lets the run page handle a removed record", async () => {
  const { launch, events, bounds, load } = windowFixture();
  const first = launch(undefined, "startup");
  const click = launch("/runs/removed");
  bounds.resolve();
  await first;
  assert.deepEqual(events, ["read bounds", "create /"]);
  load.resolve();
  await click;
  assert.deepEqual(events, ["read bounds", "create /", "show", "focus", "navigate /runs/removed"]);
});

test("clicks during reload wait for the replacement document and release listeners even when it fails", async () => {
  let loading = false;
  const contents = Object.assign(new EventEmitter(), { isLoadingMainFrame: () => loading });
  assert.equal(waitForMainFrame(contents), undefined);
  loading = true;
  const reloading = waitForMainFrame(contents);
  assert.ok(reloading);
  contents.emit("did-finish-load");
  contents.emit("did-stop-loading");
  await reloading;
  assert.deepEqual(contents.eventNames(), []);
  for (const event of ["did-stop-loading", "destroyed", "render-process-gone"]) {
    const pending = waitForMainFrame(contents);
    assert.ok(pending);
    contents.emit(event);
    await assert.rejects(pending, /could not load/);
    assert.deepEqual(contents.eventNames(), []);
  }
});

test("the preload retains a destination delivered before React subscribes and consumes it once", () => {
  const ipcRenderer = new EventEmitter();
  let api!: OpenAdminOSApi;
  const contextBridge = { exposeInMainWorld: (_name: string, value: OpenAdminOSApi) => { api = value; } };
  const source = readFileSync(new URL("./preload.cts", import.meta.url), "utf8");
  runInNewContext(stripTypeScriptTypes(source), {
    require: () => ({ contextBridge, ipcRenderer }), navigator: { userAgent: "linux" }, process: { argv: [] },
  });
  const routes: string[] = [];
  ipcRenderer.emit("openadminos:navigate", {}, "/runs/first");
  const unsubscribe = api.onNavigate(route => routes.push(route));
  unsubscribe();
  api.onNavigate(route => routes.push(route));
  ipcRenderer.emit("openadminos:navigate", {}, "/runs/second");
  assert.deepEqual(routes, ["/runs/first", "/runs/second"]);
});
