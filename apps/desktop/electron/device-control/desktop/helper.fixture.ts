import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerProviderFixtureDirectory } from "../../../../../tests/provider-test-guard.mjs";
import { DesktopMcpHelperClient } from "./helper-client.js";
import { DESKTOP_TOOLS, MACOS_INSPECTION_TOOLS } from "./protocol.js";

const fakeHelper = String.raw`
import assert from "node:assert/strict";
import { createInterface } from "node:readline";
const tools = JSON.parse(process.argv[2]);
const mode = process.argv[3];
const macos = process.argv[4] === "darwin";
const permissions = () => ({ oaosPermissions: scenario.permissions ?? { accessibility: "granted", screenRecording: "granted" } });
let phase = 0;
let nonce;
let reviewed = false;
let snapshotCount = 0;
let pickCount = 0;
let pendingPick;
let scenario = {};
const lines = createInterface({ input: process.stdin });
const send = (value) => console.log(JSON.stringify({ jsonrpc: "2.0", ...value }));
process.on("message", (message) => {
  if (message.event) send({ method: "notifications/oaos/event", params: message.event });
  if (message.scenario) scenario = message.scenario;
  process.send({ ack: true });
});
lines.on("line", (line) => {
  const request = JSON.parse(line);
  if (phase++ === 0) {
    assert.equal(request.oaos, "hello");
    assert.equal(Object.hasOwn(request, "liveCheck"), false);
    assert.deepEqual(request.allowBrowserPicks, process.argv[5] === "allow-browser-picks" ? true : undefined);
    assert.equal(Object.keys(process.env).some((key) => key.toUpperCase() === "OAOS_LIVE_CHECK"), false);
    assert.deepEqual(request.blockedApps, [macos ? "com.example.Blocked" : "sample.exe"]);
    assert.equal(request.parentPid, process.ppid);
    nonce = request.nonce;
    assert.equal(Buffer.from(nonce, "base64url").length, 32);
    return;
  }
  switch (request.method) {
    case "initialize":
      assert.equal(phase, 2);
      assert.equal(request.params.protocolVersion, "2025-06-18");
      send({ id: request.id, result: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, ...(macos ? { _meta: permissions() } : {}) } });
      break;
    case "notifications/initialized":
      assert.equal(phase, 3);
      break;
    case "tools/list":
      assert.equal(phase, 4);
      send({ id: request.id, result: { tools: tools.map((name) => ({ name, description: "Fixture", inputSchema: {} })) } });
      break;
    case "notifications/oaos/overlay":
    case "notifications/oaos/overlay-clear":
      if (mode === "session") process.send({ method: request.method, args: request.params });
      break;
    case "oaos/pick":
      assert.equal(mode, "picker");
      assert.equal(request.params._meta.oaosNonce, nonce);
      if (++pickCount === 1) {
        pendingPick = request.id;
        break;
      }
      send({ id: request.id, result: { element: {
        windowId: "5", role: "AXButton", appName: "Sample Notes", secure: false,
        bounds: { left: -20, right: 20, top: 0, bottom: 40 },
        windowBounds: { left: -220, right: 220, top: -50, bottom: 100 },
        clickPoint: { x: -0.5, y: 12.5 }, parents: [{ role: "AXWindow", name: "Notes" }],
      } } });
      break;
    case "notifications/oaos/pick-cancel":
      assert.equal(request.params._meta.oaosNonce, nonce);
      assert.ok(pendingPick);
      send({ id: pendingPick, result: { cancelled: true } });
      pendingPick = undefined;
      break;
    case "oaos/permissions":
      assert.equal(macos, true);
      assert.equal(request.params._meta.oaosNonce, nonce);
      process.send({ method: request.method });
      send({ id: request.id, result: { _meta: permissions() } });
      break;
    case "oaos/review-pending":
      assert.equal(request.params._meta.oaosNonce, nonce);
      reviewed = request.params.pending;
      send({ id: request.id, result: { ok: true } });
      break;
    case "tools/call":
      assert.equal(request.params._meta.oaosNonce, nonce);
      if (mode === "session") {
        const { name, arguments: args, _meta } = request.params;
        const bounds = { left: 10, top: 10, right: 100, bottom: 60 };
        const first = { id: "company", title: scenario.title ?? "Synthetic window title", appName: macos ? "Sample Notes" : "Company Portal", processImage: macos ? "com.example.SampleNotes" : "CompanyPortal.exe", available: true, elevated: false, bounds };
        const second = { id: "explorer", title: "Files", appName: macos ? "Finder" : "File Explorer", processImage: macos ? "com.apple.finder" : "explorer.exe", available: true, elevated: false, bounds };
        process.send({ name, args, expectedImage: _meta.expectedImage });
        let result;
        switch (name) {
          case "desktop_list_windows": {
            const target = scenario.restorable ? { ...first, title: "Not available", available: false, restorable: true } : first;
            result = { windows: [target, second, { ...first, id: "company-2" }] };
            break;
          }
          case "desktop_list_displays": result = { coordinateSpace: macos ? "points" : "pixels", displays: [] }; break;
          case "desktop_list_apps": result = { apps: [{ appId: "company-app", name: first.appName, image: first.processImage, shortcutArguments: scenario.shortcutArguments }] }; break;
          case "desktop_list_processes":
            result = { processes: [{ pid: 123, image: first.processImage, windowCount: 2 }] }; break;
          case "desktop_clipboard":
            assert.equal(reviewed, false);
            result = args.action === "read" ? { text: "Fixture clipboard text", truncated: false } : { ok: true };
            break;
          case "desktop_file_dialog":
            result = { windowId: args.windowId, dialog: { present: false, truncated: false } };
            break;
          case "desktop_batch":
          case "desktop_find":
          case "desktop_wait":
          case "desktop_snapshot": {
            snapshotCount++;
            const moved = snapshotCount >= (scenario.moveAfter ?? Infinity);
            const element = {
              id: snapshotCount, role: scenario.role ?? (args.windowId === "explorer" ? "list-item" : "button"), name: scenario.name ?? "Sync",
              secure: scenario.secure ?? false, states: { enabled: true, focused: true },
              bounds: moved ? { ...bounds, left: bounds.left + 5 } : bounds,
              ...scenario.file,
              ...(snapshotCount >= (scenario.renameAfter ?? Infinity) ? { fileName: "Different.pkg" } : {}),
              ...(snapshotCount >= (scenario.pathChangesAfter ?? Infinity) ? { itemPath: "other/Setup.pdf" } : {}),
            };
            const elements = [element, ...(scenario.extra ?? []).map((extra, i) => ({
              id: 100 + i, role: "text", name: "", secure: false, bounds,
              states: { enabled: true, focused: false }, ...extra,
            }))];
            result = { windowId: args.windowId, elements, truncated: scenario.truncated ?? false };
            if (name === "desktop_batch") {
              const snapshot = result;
              result = { windowId: args.windowId };
              if (args.reads.includes("snapshot")) result.snapshot = snapshot;
              if (args.reads.includes("text")) result.text = { source: "accessibility", text: "Sample text", truncated: false };
              if (args.reads.includes("dialog")) result.dialog = { present: false, truncated: false };
            }
            if (args.mode === "auto" || args.mode === "diff") {
              result.snapshotId = "snapshot-" + snapshotCount;
              if (args.baseSnapshotId) result.diff = {
                baseSnapshotId: args.baseSnapshotId, idOffset: 1, elementCount: elements.length,
                patches: [{ index: 0, element: { ...element, itemPath: "fixture-private-path", explorerNavigation: true } }],
              };
              if (scenario.diffWithoutElements) delete result.elements;
            }
            break;
          }
          case "desktop_capture":
            result = { mimeType: "image/png", width: 1, height: 1, outline: { left: 0, top: 0, right: 1, bottom: 1 }, png: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aKTUAAAAASUVORK5CYII=" };
            break;
          case "desktop_read":
            result = { source: args.source ?? "accessibility", text: "Sample text", truncated: false, png: "fixture-private-pixels" };
            break;
          case "desktop_read_table":
            result = { rows: [["First", null]], truncated: false, path: "fixture-private-path" };
            break;
          case "desktop_focus":
            if (scenario.focusFails) {
              send({ id: request.id, error: { code: -32000, message: "Focus failed.", data: { code: "focus-failed" } } });
              return;
            }
            result = { ok: true };
            break;
          default:
            assert.equal(reviewed, false);
            result = name === "desktop_type" && args.clearFirst && !scenario.replacementUnverified
              ? { ok: true, replaced: true } : { ok: true };
        }
        send({ id: request.id, result: { structuredContent: result } });
        break;
      }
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

export const fakeDesktopOptions = { isPackaged: false, appPath: "/sample/app", blockedApps: ["sample.exe"] };

export async function startFakeDesktopHelper(
  mode: string, packaged = false, platform: "win32" | "darwin" = "win32",
  browserPicks?: { picker: boolean; value?: boolean },
) {
  const directory = await mkdtemp(join(tmpdir(), "oaos-desktop-helper-"));
  const entry = join(directory, "helper.mjs");
  let child!: ChildProcessWithoutNullStreams;
  const macos = platform === "darwin";
  const binary = macos ? "macos-mcp/oaos-macos-mcp" : "windows-mcp/oaos-windows-mcp.exe";
  const options = { ...fakeDesktopOptions, isPackaged: packaged,
    blockedApps: macos ? ["com.example.Blocked"] : fakeDesktopOptions.blockedApps };
  const environment = {
    platform, resourcesPath: "/sample/resources", captureTimeoutMs: mode === "timeout" ? 40 : undefined,
    spawn: (path: string, env: NodeJS.ProcessEnv, helperArgs: string[]) => {
      assert.deepEqual(helperArgs, ["--host"]);
      assert.equal(path, packaged
        ? join("/sample/resources", "native", binary)
        : join(fakeDesktopOptions.appPath, "electron", "native", binary));
      const args = [entry, JSON.stringify(mode === "picker" ? [...DESKTOP_TOOLS, ...MACOS_INSPECTION_TOOLS] : DESKTOP_TOOLS), mode, platform];
      if (browserPicks?.picker && browserPicks.value === true) args.push("allow-browser-picks");
      // A nonexistent working directory produces Node's asynchronous ENOENT
      // without trying to launch a real helper from the installation.
      if (mode === "missing") return spawn(process.execPath, args, { env, cwd: join(directory, "missing") });
      child = mode === "session"
        ? spawn(process.execPath, args, { env, stdio: ["pipe", "pipe", "pipe", "ipc"] }) as ChildProcessWithoutNullStreams
        : spawn(process.execPath, args, { env });
      return child;
    },
  };
  const policy = { blockedApps: options.blockedApps, browserElementPicks: browserPicks?.value };
  try {
    registerProviderFixtureDirectory(directory);
    await writeFile(entry, fakeHelper);
    const helper = await (browserPicks?.picker
      ? DesktopMcpHelperClient.startPicker(options, policy, environment)
      : DesktopMcpHelperClient.start({ ...options, ...policy }, environment));
    return { helper, child };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
