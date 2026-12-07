import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import { writeFile } from "node:fs/promises";
import { release } from "node:os";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { createInterface as createPrompt } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { HelperRefusal, markdownReport, PROTOCOL_VERSION, runLiveCheck, within } from "./live-check-desktop-helper-steps.mjs";

const EVENT_METHOD = "notifications/oaos/event";
const privateMethod = (name) => `oaos/${name}`;
const notification = (name) => `notifications/${privateMethod(name)}`;

export function openHelper(binary, spawnHelper = spawn) {
  const child = spawnHelper(binary, [], {
    stdio: ["pipe", "pipe", "ignore"], windowsHide: true, env: { ...process.env, OAOS_LIVE_CHECK: "1" },
  });
  const lines = createInterface({ input: child.stdout });
  const events = new EventEmitter();
  const nonce = randomBytes(32).toString("base64url");
  let nextId = 0;
  let failure;
  let overlayLog = null;
  let pending;
  const exited = new Promise((done) => child.once("close", done));

  function fail() {
    failure = new Error("The helper disconnected or returned an invalid response.");
    pending?.reject(failure);
    events.emit("closed");
  }
  child.on("error", fail);
  child.on("close", fail);
  child.stdin.on("error", fail);
  child.stdout.on("error", fail);
  lines.on("line", (line) => {
    if (failure) return;
    if (line.length > 24 * 1024 * 1024) return fail();
    let message;
    try { message = JSON.parse(line); } catch { return fail(); }
    if (message?.jsonrpc !== "2.0") return fail();
    if (message.method === EVENT_METHOD) {
      const event = message.params;
      if (event?.type === "log" && overlayLog !== null) overlayLog.push(new HelperRefusal(event.code));
      events.emit("event", event);
      return;
    }
    if (message.id !== pending?.id || !pending) return fail();
    if (message.error) pending.reject(new HelperRefusal(message.error.data?.code));
    else pending.resolve(message.result);
  });

  function send(message) {
    if (failure) throw failure;
    child.stdin.write(JSON.stringify(message) + "\n");
  }
  const notify = (method, params) => send({ jsonrpc: "2.0", method, params });
  const meta = (_nonce = nonce) => ({ oaosNonce: _nonce });

  async function request(method, params, timeoutMs = 10_000) {
    const id = ++nextId;
    try {
      return await within(timeoutMs, () => new Promise((resolveReply, reject) => {
        pending = { id, resolve: resolveReply, reject };
        send({ jsonrpc: "2.0", id, method, params });
      }));
    } finally {
      pending = undefined;
    }
  }

  return {
    async initialize() {
      send({ oaos: "hello", nonce, blockedApps: [], parentPid: process.pid, liveCheck: true });
      const result = await request("initialize", {
        protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "live-check", version: "1" },
      });
      notify("notifications/initialized");
      return result;
    },
    async permissions() {
      return (await request(privateMethod("permissions"), { _meta: meta() }))?._meta?.oaosPermissions;
    },
    async tool(name, args = {}, { badNonce = false, expectedImage } = {}) {
      const result = await request("tools/call", {
        name, arguments: args, _meta: { ...meta(badNonce ? "bad-nonce" : nonce), expectedImage },
      }, name === "desktop_capture" ? 15_000 : 10_000);
      return result?.structuredContent;
    },
    async overlay(windowId) {
      overlayLog = [];
      try {
        notify(notification(windowId === undefined ? "overlay-clear" : "overlay"), { windowId });
        // The helper has no overlay acknowledgement. A later reply drains any refusal from the notification.
        await request("tools/list");
        if (overlayLog.length > 0) throw overlayLog[0];
      } finally {
        overlayLog = null;
      }
    },
    async reviewPending(pending) {
      const result = await request(privateMethod("review-pending"), { pending, _meta: meta() });
      if (result?.ok !== true) throw new Error("The helper did not set review mode.");
    },
    waitForEvent(type, windowId, signal) {
      if (failure) return Promise.reject(failure);
      signal.throwIfAborted();
      return new Promise((resolveEvent, reject) => {
        const receive = (event) => {
          if (event?.type !== type || (type === "target-closed" && event.windowId !== windowId) ||
              (type === "real-input" && event.device !== "mouse")) return;
          cleanup();
          resolveEvent();
        };
        const disconnected = () => {
          cleanup();
          reject(failure);
        };
        const abort = () => {
          cleanup();
          reject(signal.reason);
        };
        function cleanup() {
          events.off("event", receive);
          events.off("closed", disconnected);
          signal.removeEventListener("abort", abort);
        }
        signal.addEventListener("abort", abort, { once: true });
        events.on("event", receive);
        events.on("closed", disconnected);
      });
    },
    async close() {
      child.stdin.end();
      try {
        await within(2000, () => exited);
      } catch {
        child.kill("SIGKILL");
      }
      lines.close();
    },
  };
}

function osVersion(platform) {
  if (platform === "macos") {
    try {
      return execFileSync("/usr/bin/sw_vers", ["-productVersion"], {
        encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 2000,
      }).trim();
    } catch {
      return release();
    }
  }
  return release();
}

async function main() {
  const platform = { win32: "windows", darwin: "macos" }[process.platform];
  const [binary, ...extra] = process.argv.slice(2);
  if (!binary || extra.length) {
    console.error("Usage: node scripts/live-check-desktop-helper.mjs <path-to-helper>");
    return 2;
  }
  if (!platform || process.env.CI || !process.stdin.isTTY || !process.stdout.isTTY) {
    console.error("Run this by hand in a terminal on an unlocked Windows or macOS test machine.");
    return 2;
  }
  const terminal = createPrompt({ input: process.stdin, output: process.stdout });
  try {
    const report = await runLiveCheck({
      platform, osVersion: osVersion(platform), openHelper: () => openHelper(resolve(binary)),
      announce: (message) => console.log(message),
      ask: async (signal) => {
        const answer = await terminal.question("> ", { signal });
        return answer.trim().toLowerCase() === "s" ? "skip" : "ready";
      },
    });
    const base = `live-check-${platform}-${new Date().toISOString().replaceAll(":", "-")}`;
    await writeFile(base + ".json", JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
    await writeFile(base + ".md", markdownReport(report), { flag: "wx" });
    console.log(`Wrote ${base}.json and ${base}.md.`);
    return report.steps.every(({ status }) => status === "pass") ? 0 : 1;
  } finally {
    terminal.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await main();
  } catch {
    console.error("The live check could not finish. Close the test document by hand and discard the changes.");
    process.exitCode = 1;
  }
}
