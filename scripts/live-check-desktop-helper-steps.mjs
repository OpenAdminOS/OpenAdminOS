import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";

export const MARKER = "OAOS LIVE CHECK";
export const PROTOCOL_VERSION = "2025-06-18";

const TARGETS = {
  windows: { image: "notepad.exe", blocked: ["cmd.exe", "conhost.exe", "windowsterminal.exe", "openconsole.exe"], closeKey: "Alt+F4", discard: ["Don't save"] },
  macos: { image: "com.apple.textedit", blocked: ["com.apple.terminal"], closeKey: "Command+W", discard: ["Don't Save", "Delete"] },
};
const MANUAL = [
  ["real-input", "Move the mouse now"],
  ["overlay-stop", "Click Stop on the overlay pill"],
  ["session-locked", "Lock the screen, then unlock it"],
  ["target-closed", "Close the target window"],
];
const REFUSALS = new Set([
  "accessibility-denied", "app-changed", "archive-limit", "archive-read", "bad-nonce", "blocked-app",
  "capture-failed", "capture-truncated", "confirmation-required", "elevated-window", "file-type-blocked",
  "focus-failed", "hello-required", "input-failed", "invalid-arguments", "invalid-json", "invalid-request",
  "launch-failed", "macos-too-old", "not-allowed", "not-found", "not-initialized", "overlay-unavailable",
  "screen-recording-denied", "script-blocked", "secure-capture", "secure-field", "shortcut-arguments",
  "shortcut-blocked", "stale-element", "unknown-method", "unknown-tool",
]);
const safeVersion = (value) => typeof value === "string" && /^\d{1,10}(?:\.\d{1,10}){0,3}$/.test(value) ? value : "unknown";
const isTarget = (window, target) => window.processImage?.toLowerCase() === target.image;
const isEnabledEditor = (element) => (element.role === "edit" || element.role === "document") && element.states?.enabled;
const documentValue = (element) => typeof element.value === "string" ? element.value.replace(/^[\r\n]+|[\r\n]+$/g, "") : undefined;

function selectEditor(elements, preferredId) {
  const editors = elements.filter(isEnabledEditor);
  if (editors.length === 1) return editors[0];
  if (preferredId !== undefined) {
    const previous = editors.find((element) => element.id === preferredId);
    if (previous) return previous;
  }
  const focused = editors.filter((element) => element.states.focused);
  return focused.length === 1 ? focused[0] : undefined;
}

export class HelperRefusal extends Error {
  constructor(code) {
    super("The helper refused the request.");
    this.code = REFUSALS.has(code) ? code : "unrecognized-code";
  }
}

class StepTimeout extends Error {}

export async function within(ms, task) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new StepTimeout()), ms);
  try {
    return await Promise.race([
      new Promise((_, reject) => controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true })),
      Promise.resolve().then(() => task(controller.signal)),
    ]);
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }
}

function requireCheck(ok) {
  if (!ok) throw new Error("The helper response did not meet the check.");
}

async function action(helper, name, args, options) {
  requireCheck((await helper.tool(name, args, options))?.ok === true);
}

function snapshot(helper, windowId) {
  return helper.tool("desktop_snapshot", { windowId }).then((result) => {
    requireCheck(result?.windowId === windowId && result.truncated === false && Array.isArray(result.elements) &&
      result.elements.length > 0 && result.elements.every((element) => element.secure === false));
    return result.elements;
  });
}

async function list(helper, kind) {
  const result = await helper.tool(`desktop_list_${kind}`);
  requireCheck(Array.isArray(result?.[kind]));
  return result[kind];
}

async function findTarget(helper, target, opening = false) {
  const candidates = (await list(helper, "windows")).filter((window) => isTarget(window, target));
  if (opening && candidates.length > 1) return undefined;
  requireCheck(candidates.length <= 1);
  const window = candidates[0];
  return window?.available === true && window.elevated === false && typeof window.id === "string" ? window.id : undefined;
}

async function waitForTarget(helper, target) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const windowId = await findTarget(helper, target, true);
    if (windowId) return windowId;
    await delay(250);
  }
  throw new Error("The new test window was not found.");
}

async function waitForTargetClose(helper, target, timeoutMs = 2000) {
  const deadline = performance.now() + timeoutMs;
  while (true) {
    const remaining = (await list(helper, "windows")).filter((window) => isTarget(window, target));
    const timeLeft = deadline - performance.now();
    if (remaining.length === 0 || timeLeft <= 0) return remaining;
    await delay(Math.min(250, timeLeft));
  }
}

async function checkRefusal(task, expected, record) {
  try {
    await task();
  } catch (error) {
    if (!(error instanceof HelperRefusal)) throw error;
    record(error.code);
    requireCheck(error.code === expected);
    return;
  }
  requireCheck(false);
}

function checkPng(capture) {
  const { mimeType, png, width, height } = capture ?? {};
  requireCheck(mimeType === "image/png" && typeof png === "string" && png.length <= 16 * 1024 * 1024);
  const bytes = Buffer.from(png, "base64");
  requireCheck(bytes.length >= 45 &&
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
    bytes.readUInt32BE(8) === 13 && bytes.toString("ascii", 12, 16) === "IHDR" &&
    Number.isInteger(width) && width >= 32 && width <= 1600 &&
    Number.isInteger(height) && height >= 32 && height <= 1600 &&
    bytes.readUInt32BE(16) === width && bytes.readUInt32BE(20) === height &&
    bytes.toString("ascii", bytes.length - 8, bytes.length - 4) === "IEND");
}

export async function runLiveCheck({
  platform, osVersion, openHelper, ask, announce = () => {}, manualTimeoutMs = 120_000, now = () => performance.now(),
}) {
  const target = TARGETS[platform];
  requireCheck(target);
  const report = { platform, osVersion: safeVersion(osVersion), helperVersion: "unknown", steps: [], refusalCodes: [] };
  const record = (code) => {
    if (!report.refusalCodes.includes(code)) report.refusalCodes.push(code);
  };
  const passed = (id) => report.steps.some((step) => step.id === id && step.status === "pass");
  const skip = Symbol("skip");
  async function step(id, task, skipReason = "operator") {
    const start = now();
    let status = "skipped";
    let reason = "prerequisite";
    if (task) {
      try {
        const result = await task();
        status = result === skip ? "skipped" : "pass";
        reason = result === skip ? skipReason : undefined;
      } catch (error) {
        status = "fail";
        reason = error instanceof StepTimeout ? "timeout" : "check-failed";
        if (error instanceof HelperRefusal) {
          record(error.code);
          reason = error.code;
        }
      }
    }
    const result = { id, status, durationMs: Math.max(0, Math.round(now() - start)), ...(reason && { reason }) };
    report.steps.push(result);
    announce([id, status, reason].filter(Boolean).join(" "));
  }

  let helper;
  let apps;
  let windows;
  let windowId;
  let editorId;
  let launched = false;
  let blankConfirmed = false;
  let elements;
  try {
    await step("initialize", async () => {
      helper = openHelper();
      const initialized = await helper.initialize();
      requireCheck(initialized?.protocolVersion === PROTOCOL_VERSION && initialized._meta?.oaosLiveCheck === true &&
        initialized.serverInfo?.name === `oaos-${platform}-mcp`);
      report.helperVersion = safeVersion(initialized.serverInfo.version);
      requireCheck(report.helperVersion !== "unknown");
    });
    const connected = passed("initialize");
    if (platform === "macos") {
      await step("permissions", connected && (async () => {
        const { accessibility, screenRecording } = await helper.permissions() ?? {};
        if (accessibility === "denied") throw new HelperRefusal("accessibility-denied");
        if (screenRecording === "denied") throw new HelperRefusal("screen-recording-denied");
        requireCheck(accessibility === "granted" && screenRecording === "granted");
      }));
    }
    await step("list-apps", connected && (async () => {
      apps = await list(helper, "apps");
      requireCheck(apps.length > 0);
    }));
    await step("list-windows", connected && (async () => { windows = await list(helper, "windows"); }));
    await step("launch", passed("list-apps") && passed("list-windows") &&
      (platform === "windows" || passed("permissions")) && (async () => {
      requireCheck(!windows.some((window) => isTarget(window, target)));
      const app = apps.find((entry) => entry.image?.toLowerCase() === target.image && !entry.shortcutArguments);
      requireCheck(typeof app?.appId === "string");
      launched = true;
      await action(helper, "desktop_launch", { appId: app.appId }, { expectedImage: app.image });
      windowId = await waitForTarget(helper, target);
    }));
    await step("focus-and-snapshot", passed("launch") && (async () => {
      await action(helper, "desktop_focus", { windowId });
      elements = await snapshot(helper, windowId);
      if (platform === "macos" && !elements.some((element) => isEnabledEditor(element) && element.states.focused)) {
        const newDocument = elements.filter((element) => element.role === "button" &&
          element.states?.enabled && element.name === "New Document");
        if (newDocument.length === 1) {
          await action(helper, "desktop_invoke", { windowId, elementId: newDocument[0].id });
          await delay(250);
          windowId = await waitForTarget(helper, target);
          await action(helper, "desktop_focus", { windowId });
          elements = await snapshot(helper, windowId);
        }
      }
    }));
    await step("type-marker", passed("focus-and-snapshot") && (async () => {
      const editor = selectEditor(elements.filter((element) => element.value === ""));
      requireCheck(editor);
      editorId = editor.id;
      blankConfirmed = true;
      await action(helper, "desktop_type", { windowId, elementId: editorId, text: MARKER });
    }));
    await step("read-marker", passed("type-marker") && (async () => {
      for (let attempt = 0; attempt < 5; attempt++) {
        const editor = selectEditor(await snapshot(helper, windowId), editorId);
        if (editor && documentValue(editor) === MARKER) return;
        await delay(100);
      }
      requireCheck(false);
    }));
    await step("enter", passed("read-marker") && (async () => {
      await action(helper, "desktop_key", { windowId, key: "Enter" });
    }));
    await step("scroll", passed("enter") && (async () => {
      await snapshot(helper, windowId);
      await action(helper, "desktop_scroll", { windowId, direction: "down" });
    }));
    await step("capture", passed("focus-and-snapshot") && (async () => {
      checkPng(await helper.tool("desktop_capture", { windowId }));
    }));
    await step("overlay-on", passed("focus-and-snapshot") && (() => helper.overlay(windowId)));
    await step("overlay-off", passed("focus-and-snapshot") && (() => helper.overlay()));
    await step("blocked-app", passed("list-windows") && (async () => {
      const blocked = windows.find((window) => target.blocked.includes(window.processImage?.toLowerCase()) &&
        window.available === false && window.elevated === false);
      requireCheck(blocked && typeof blocked.id === "string");
      await checkRefusal(() => helper.tool("desktop_snapshot", { windowId: blocked.id }), "blocked-app", record);
    }));
    await step("bad-nonce", connected && (() => checkRefusal(
      () => helper.tool("desktop_list_apps", {}, { badNonce: true }), "bad-nonce", record,
    )));

    for (const [event, prompt] of MANUAL) {
      await step(event, blankConfirmed && (async () => {
        announce(`Next check (${event}): ${prompt}. Press Enter in this window to arm it, or type s and press Enter to skip.`);
        if (await within(manualTimeoutMs, (signal) => ask(signal)) === "skip") return skip;
        // A live launcher on Windows can make its target a blocked descendant in a fresh session.
        if (platform === "windows" && helper) {
          await helper.close();
          helper = undefined;
        }
        const session = openHelper();
        try {
          await session.initialize();
          const id = await findTarget(session, target);
          requireCheck(id);
          // Keep the overlay armed during the intentional click, lock or close.
          // The mouse check measures ordinary input with review mode off.
          await session.reviewPending(true);
          await session.overlay(id);
          if (event === "real-input") await session.reviewPending(false);
          await within(manualTimeoutMs, (signal) => {
            const result = session.waitForEvent(event, id, signal);
            announce(`Armed (${event}): ${prompt}.${event === "target-closed" ? " Discard any changes when prompted." : ""}`);
            return result;
          });
        } finally {
          await session.close();
        }
      }));
    }

    // Only the launching helper can send the close key.
    await step("cleanup", blankConfirmed && (async () => {
      if (passed("target-closed")) return;
      if (!helper) return skip;
      const id = await findTarget(helper, target);
      requireCheck(id === windowId);
      await action(helper, "desktop_focus", { windowId: id });
      const editor = selectEditor(await snapshot(helper, id), editorId);
      requireCheck(editor && ["", MARKER].includes(documentValue(editor)));
      try {
        await action(helper, "desktop_type", { windowId: id, elementId: editor.id, text: "" });
      } catch {
        // Still attempt to close the test window if clearing the editor fails.
      }
      await snapshot(helper, id);
      await action(helper, "desktop_key", { windowId: id, key: target.closeKey });
      const remaining = await waitForTargetClose(helper, target);
      if (remaining.length === 0) return;
      requireCheck(remaining.length === 1 && remaining[0].id === id && remaining[0].available && !remaining[0].elevated);
      const discard = (await snapshot(helper, id)).filter((element) => element.role === "button" &&
        element.states?.enabled && target.discard.includes(element.name.replaceAll("’", "'")));
      requireCheck(discard.length === 1);
      await action(helper, "desktop_invoke", { windowId: id, elementId: discard[0].id });
      requireCheck((await waitForTargetClose(helper, target)).length === 0);
    }), "launching-helper-closed");
  } finally {
    await helper?.close();
  }
  if (launched && !passed("cleanup")) announce("Close the test document by hand. Discard the marker and keep any pre-existing work.");
  return report;
}

export function markdownReport(report) {
  return [
    `# Desktop helper live check (${report.platform})`,
    "",
    `Helper ${report.helperVersion}. OS ${report.osVersion}.`,
    "",
    "| Step | Result | Time (ms) | Reason |",
    "| --- | --- | ---: | --- |",
    ...report.steps.map(({ id, status, durationMs, reason }) => `| ${id} | ${status} | ${durationMs} | ${reason ?? ""} |`),
    "",
    `Refusal codes observed: ${report.refusalCodes.join(", ") || "none"}.`,
    "",
  ].join("\n");
}
