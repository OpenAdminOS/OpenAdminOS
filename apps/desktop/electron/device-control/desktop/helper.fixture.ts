import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { join } from "node:path";
import { WindowsMcpHelperClient } from "./helper-client.js";
import { DESKTOP_TOOLS } from "./protocol.js";

const fakeHelper = String.raw`
import assert from "node:assert/strict";
import { createInterface } from "node:readline";
const tools = JSON.parse(process.argv[1]);
const mode = process.argv[2];
let phase = 0;
let nonce;
let reviewed = false;
let snapshotCount = 0;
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
    case "notifications/oaos/overlay":
    case "notifications/oaos/overlay-clear":
      if (mode === "session") process.send({ method: request.method, args: request.params });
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
        const first = { id: "company", title: "Synthetic window title", appName: "Company Portal", processImage: "CompanyPortal.exe", available: true, elevated: false, bounds };
        const second = { id: "explorer", title: "Files", appName: "File Explorer", processImage: "explorer.exe", available: true, elevated: false, bounds };
        process.send({ name, args, expectedImage: _meta.expectedImage });
        let result;
        switch (name) {
          case "desktop_list_windows": result = { windows: [first, second, { ...first, id: "company-2" }] }; break;
          case "desktop_list_apps": result = { apps: [{ appId: "company-app", name: first.appName, image: first.processImage }] }; break;
          case "desktop_find":
          case "desktop_snapshot": {
            snapshotCount++;
            const moved = snapshotCount >= (scenario.moveAfter ?? Infinity);
            const element = {
              id: snapshotCount, role: args.windowId === "explorer" ? "list-item" : "button", name: scenario.name ?? "Sync",
              secure: scenario.secure ?? false, states: { enabled: true, focused: true },
              bounds: moved ? { ...bounds, left: bounds.left + 5 } : bounds,
              ...scenario.file,
            };
            result = { windowId: args.windowId, elements: [element], truncated: false };
            break;
          }
          case "desktop_capture":
            result = { mimeType: "image/png", width: 1, height: 1, outline: { left: 0, top: 0, right: 1, bottom: 1 }, png: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aKTUAAAAASUVORK5CYII=" };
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
            result = { ok: true };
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

export async function startFakeDesktopHelper(mode: string, packaged = false) {
  let child!: ChildProcessWithoutNullStreams;
  const helper = await WindowsMcpHelperClient.start({ ...fakeDesktopOptions, isPackaged: packaged }, {
    platform: "win32", resourcesPath: "/sample/resources", captureTimeoutMs: mode === "timeout" ? 40 : undefined,
    spawn: (path) => {
      assert.equal(path, packaged
        ? join("/sample/resources", "native/windows-mcp/oaos-windows-mcp.exe")
        : join(fakeDesktopOptions.appPath, "electron/native/windows-mcp/oaos-windows-mcp.exe"));
      const args = ["--input-type=module", "-e", fakeHelper, JSON.stringify(DESKTOP_TOOLS), mode];
      child = mode === "session"
        ? spawn(process.execPath, args, { stdio: ["pipe", "pipe", "pipe", "ipc"] }) as ChildProcessWithoutNullStreams
        : spawn(process.execPath, args);
      return child;
    },
  });
  return { helper, child };
}
