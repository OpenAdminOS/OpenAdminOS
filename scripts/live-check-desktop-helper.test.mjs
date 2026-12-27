import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { test } from "node:test";
import { HelperRefusal, markdownReport, MARKER, PROTOCOL_VERSION, runLiveCheck } from "./live-check-desktop-helper-steps.mjs";

import { openHelper } from "./live-check-desktop-helper.mjs";

const privateText = "Private window text for Sample User";

function fakeCheck(overrides = {}) {
  const platform = overrides.platform ?? "windows";
  const image = platform === "macos" ? "com.apple.TextEdit" : "notepad.exe";
  const blocked = overrides.blockedImage ?? (platform === "macos" ? "com.apple.Terminal" : "cmd.exe");
  const discardLabel = overrides.discardLabel ?? (platform === "macos" ? "Delete" : "Don't save");
  const calls = [];
  const prompts = [];
  const lifecycle = [];
  let helperCount = 0;
  const closedHelpers = new Set();
  let time = 0;
  let document;
  let confirmingDiscard = false;
  let pollsBeforeClose;
  let launchingSession;
  let elementId = 0;
  const png = Buffer.alloc(60);
  png.set([137, 80, 78, 71, 13, 10, 26, 10]);
  png.writeUInt32BE(13, 8);
  png.write("IHDR", 12);
  png.writeUInt32BE(120, 16);
  png.writeUInt32BE(80, 20);
  png.write("IEND", png.length - 8);
  const pngText = png.toString("base64");

  const settings = {
    platform,
    osVersion: "11.22.33",
    now: () => time++,
    announce: (message) => prompts.push(message),
    ask: async () => "ready",
    manualTimeoutMs: 50,
    openHelper() {
      const session = ++helperCount;
      lifecycle.push(["open", session]);
      const windowId = `target-${session}`;
      const blockedId = `blocked-${session}`;
      return {
        async initialize() {
          return {
            protocolVersion: PROTOCOL_VERSION,
            _meta: { oaosLiveCheck: true },
            serverInfo: { name: `oaos-${platform}-mcp`, version: overrides.helperVersion ?? "1.2.3" },
          };
        },
        async permissions() { return { accessibility: "granted", screenRecording: "granted", ...overrides.permissions }; },
        async close() {
          assert.ok(!closedHelpers.has(session));
          closedHelpers.add(session);
          lifecycle.push(["close", session]);
        },
        async reviewPending(pending) { calls.push(["review", pending]); },
        async overlay(id) { calls.push(["overlay", id]); },
        async waitForEvent(event, id) {
          calls.push(["event", event]);
          assert.equal(id, windowId);
          if (event === "target-closed") document = undefined;
        },
        async tool(name, args, options) {
          calls.push([name, args]);
          assert.ok(!closedHelpers.has(session));
          if (options?.badNonce) throw new HelperRefusal(overrides.badNonceCode ?? "bad-nonce");
          switch (name) {
            case "desktop_list_apps":
              return { apps: [{ image, appId: image, name: privateText }] };
            case "desktop_list_windows": {
              if (pollsBeforeClose !== undefined && pollsBeforeClose-- === 0) {
                document = undefined;
              }
              const windows = [{ id: blockedId, processImage: blocked, available: false, elevated: false, title: privateText }];
              if (document !== undefined) {
                const available = !overrides.coldStart || session === launchingSession || closedHelpers.has(launchingSession);
                windows.push({ id: windowId, processImage: image, available, elevated: false, title: privateText });
              }
              return { windows };
            }
            case "desktop_launch":
              assert.equal(options.expectedImage, image);
              launchingSession = session;
              document = "";
              break;
            case "desktop_snapshot": {
              if (args.windowId === blockedId) throw new HelperRefusal("blocked-app");
              assert.equal(args.windowId, windowId);
              if (confirmingDiscard) {
                return { windowId, truncated: false, elements: [{ id: ++elementId, role: "button", name: discardLabel,
                  states: { enabled: true }, secure: false }] };
              }
              const elements = [];
              if (overrides.notepadTitleBarFocused) {
                for (const role of ["button", "pane", "pane"]) {
                  elements.push({ id: ++elementId, role, states: { focused: true, enabled: true }, secure: false });
                }
              }
              elements.push({ id: ++elementId, role: overrides.notepadTitleBarFocused ? "document" : "edit",
                name: privateText, value: document,
                states: { focused: !overrides.notepadTitleBarFocused, enabled: true }, secure: false });
              return { windowId, truncated: false, elements };
            }
            case "desktop_type":
              assert.equal(args.windowId, windowId);
              assert.equal(args.elementId, elementId);
              if (args.text === "") {
                if (overrides.failClear) throw new HelperRefusal("input-failed");
              } else {
                assert.equal(args.text, MARKER);
              }
              document = args.text;
              break;
            case "desktop_key":
              if (args.key === "Enter") {
                document = overrides.notepadCaretAtStart ? "\r" + document : document + "\r\n";
              }
              else if (overrides.acceptClose) {
                assert.equal(session, launchingSession);
                assert.equal(args.key, platform === "macos" ? "Command+W" : "Alt+F4");
                if (overrides.closeAfterPolls === undefined) confirmingDiscard = true;
                else pollsBeforeClose = overrides.closeAfterPolls;
              }
              else throw new HelperRefusal("invalid-arguments");
              break;
            case "desktop_invoke":
              assert.equal(confirmingDiscard, true);
              assert.deepEqual(args, { windowId, elementId });
              pollsBeforeClose = 1;
              break;
            case "desktop_capture":
              return { mimeType: "image/png", width: 120, height: 80, png: pngText };
          }
          return { ok: true };
        },
      };
    },
  };
  return {
    run: () => runLiveCheck({ ...settings, ...overrides }), calls, prompts, pngText, lifecycle,
    helpers: () => [helperCount, closedHelpers.size],
  };
}

test("live check records helper results and a manual skip", async () => {
  let promptCount = 0;
  const fake = fakeCheck({ ask: async () => ++promptCount === 1 ? "skip" : "ready" });
  const report = await fake.run();
  const byId = Object.fromEntries(report.steps.map((step) => [step.id, step]));
  assert.deepEqual(report.refusalCodes, ["blocked-app", "bad-nonce"]);
  assert.equal(report.helperVersion, "1.2.3");
  assert.equal(report.osVersion, "11.22.33");
  assert.deepEqual(byId["real-input"], { id: "real-input", status: "skipped", reason: "operator", durationMs: 1 });
  assert.deepEqual(report.steps.filter(({ status }) => status !== "pass").map(({ id }) => id), ["real-input"]);
  assert.deepEqual(fake.helpers(), [4, 4]);
  assert.ok(fake.calls.some(([name, args]) => name === "desktop_key" && args.key === "Enter"));
  assert.ok(fake.calls.some(([name]) => name === "desktop_scroll"));
  for (const output of [JSON.stringify(report), markdownReport(report)]) {
    assert.ok(!output.includes(privateText));
    assert.ok(!output.includes(fake.pngText));
    assert.ok(!output.includes(MARKER));
  }
});

for (const blockedImage of ["cmd.exe", "conhost.exe", "WindowsTerminal.exe", "OpenConsole.exe"]) {
  test(`Windows live check confirms that ${blockedImage} is blocked`, async () => {
    const report = await fakeCheck({ blockedImage }).run();
    assert.equal(report.steps.find(({ id }) => id === "blocked-app")?.status, "pass");
    assert.ok(report.refusalCodes.includes("blocked-app"));
  });
}

test("fresh manual helpers can see cold-started Notepad after the launching helper closes", async () => {
  const fake = fakeCheck({ coldStart: true });
  const report = await fake.run();
  const manualSteps = ["real-input", "overlay-stop", "session-locked", "target-closed"];
  assert.deepEqual(report.steps.filter(({ id }) => manualSteps.includes(id)).map(({ id, status }) => [id, status]),
    manualSteps.map((id) => [id, "pass"]));
  assert.deepEqual(fake.helpers(), [5, 5]);
  assert.deepEqual(fake.lifecycle.slice(0, 3), [["open", 1], ["close", 1], ["open", 2]]);
  const before = fake.prompts.indexOf("Next check (target-closed): Close the target window. Press Enter in this window to arm it, or type s and press Enter to skip.");
  const armed = fake.prompts.indexOf("Armed (target-closed): Close the target window. Discard any changes when prompted.");
  assert.ok(before >= 0 && armed > before);
});

test("Windows skips cleanup with a reason when the launching helper has closed", async () => {
  let promptCount = 0;
  const fake = fakeCheck({ acceptClose: true, ask: async () => ++promptCount === 1 ? "ready" : "skip" });
  const report = await fake.run();
  assert.equal(report.steps.find(({ id }) => id === "real-input")?.status, "pass");
  assert.equal(report.steps.find(({ id }) => id === "target-closed")?.reason, "operator");
  assert.deepEqual(report.steps.at(-1), { id: "cleanup", status: "skipped", durationMs: 1, reason: "launching-helper-closed" });
  assert.ok(!fake.calls.some(([name, args]) => name === "desktop_key" && args.key === "Alt+F4"));
  assert.match(fake.prompts.at(-1), /Close the test document by hand/);
  assert.deepEqual(fake.helpers(), [2, 2]);
});

test("macOS keeps the launching helper open during manual checks and uses it for cleanup", async () => {
  let promptCount = 0;
  const fake = fakeCheck({
    platform: "macos", acceptClose: true, closeAfterPolls: 0,
    ask: async () => ++promptCount === 1 ? "ready" : "skip",
  });
  const report = await fake.run();
  assert.equal(report.steps.find(({ id }) => id === "real-input")?.status, "pass");
  assert.equal(report.steps.find(({ id }) => id === "target-closed")?.reason, "operator");
  assert.equal(report.steps.at(-1)?.status, "pass");
  assert.ok(fake.calls.some(([name, args]) => name === "desktop_key" && args.key === "Command+W"));
  assert.deepEqual(fake.lifecycle, [["open", 1], ["open", 2], ["close", 2], ["close", 1]]);
});

test("live check types, reads back and cleans up when Notepad focuses its title bar", async () => {
  const fake = fakeCheck({ notepadTitleBarFocused: true, acceptClose: true, ask: async () => "skip" });
  const report = await fake.run();
  const byId = Object.fromEntries(report.steps.map((step) => [step.id, step]));
  for (const id of ["type-marker", "read-marker", "enter", "scroll", "cleanup"]) {
    assert.equal(byId[id].status, "pass", id);
  }
});

test("live check cleans up when Enter inserts a carriage return before the Notepad marker", async () => {
  const fake = fakeCheck({ notepadCaretAtStart: true, acceptClose: true, ask: async () => "skip" });
  const report = await fake.run();
  assert.equal(report.steps.find(({ id }) => id === "enter")?.status, "pass");
  assert.equal(report.steps.find(({ id }) => id === "cleanup")?.status, "pass");
});

test("operator skips all manual steps and the close-key refusal asks for manual cleanup", async () => {
  const fake = fakeCheck({ ask: async () => "skip" });
  const report = await fake.run();
  assert.equal(report.steps.filter(({ status, reason }) => status === "skipped" && reason === "operator").length, 4);
  assert.deepEqual(report.steps.at(-1), {
    id: "cleanup", status: "fail", durationMs: 1, reason: "invalid-arguments",
  });
  assert.ok(fake.calls.some(([name, args]) => name === "desktop_key" && args.key === "Alt+F4"));
  assert.match(fake.prompts.at(-1), /by hand/);
});

test("cleanup clears the editor, takes a fresh snapshot and waits for a later poll", async () => {
  const fake = fakeCheck({ acceptClose: true, closeAfterPolls: 2, ask: async () => "skip" });
  const report = await fake.run();
  assert.equal(report.steps.at(-1)?.status, "pass");
  const clear = fake.calls.findIndex(([name, args]) => name === "desktop_type" && args.text === "");
  const close = fake.calls.findIndex(([name, args]) => name === "desktop_key" && args.key === "Alt+F4");
  assert.ok(clear >= 0 && close > clear);
  assert.deepEqual(fake.calls.slice(clear + 1, close), [["desktop_snapshot", { windowId: "target-1" }]]);
  assert.deepEqual(fake.calls.slice(close + 1).map(([name]) => name), Array(3).fill("desktop_list_windows"));
});

test("cleanup still closes the window when clearing the editor fails", async () => {
  const fake = fakeCheck({ acceptClose: true, closeAfterPolls: 0, failClear: true, ask: async () => "skip" });
  const report = await fake.run();
  assert.equal(report.steps.at(-1)?.status, "pass");
  const clear = fake.calls.findIndex(([name, args]) => name === "desktop_type" && args.text === "");
  const close = fake.calls.findIndex(([name, args]) => name === "desktop_key" && args.key === "Alt+F4");
  assert.ok(clear >= 0 && close > clear);
});

for (const [platform, key, discardLabel] of [
  ["windows", "Alt+F4", "Don't save"],
  ["macos", "Command+W", "Don't Save"],
  ["macos", "Command+W", "Don’t Save"],
  ["macos", "Command+W", "Delete"],
]) {
  test(`cleanup uses the launching helper and invokes "${discardLabel}" from a fresh ${platform} snapshot`, async () => {
    const fake = fakeCheck({ platform, discardLabel, acceptClose: true, ask: async () => "skip" });
    const report = await fake.run();
    assert.equal(report.steps.at(-1)?.status, "pass");
    const close = fake.calls.findIndex(([name, args]) => name === "desktop_key" && args.key === key);
    const freshSnapshot = fake.calls.findIndex(([name], index) => index > close && name === "desktop_snapshot");
    const discard = fake.calls.findIndex(([name], index) => index > freshSnapshot && name === "desktop_invoke");
    assert.ok(close >= 0 && freshSnapshot > close && discard > freshSnapshot);
    assert.deepEqual(fake.calls.slice(discard + 1).map(([name]) => name), Array(2).fill("desktop_list_windows"));
    assert.deepEqual(fake.helpers(), [1, 1]);
  });
}

test("starts the script helper with both live-check opt-ins", async () => {
  const script = `
    import assert from "node:assert/strict";
    import { createInterface } from "node:readline";
    assert.equal(process.env.OAOS_LIVE_CHECK, "1");
    assert.deepEqual(process.argv.slice(1), ["--host"]);
    const lines = createInterface({ input: process.stdin });
    let hello;
    lines.on("line", (line) => {
      const request = JSON.parse(line);
      if (!hello) {
        assert.equal(request.oaos, "hello");
        assert.equal(request.liveCheck, true);
        hello = request;
      } else if (request.method === "initialize") {
        console.log(JSON.stringify({ jsonrpc: "2.0", id: request.id, result: { _meta: { oaosLiveCheck: true } } }));
      }
    });
  `;
  const helper = openHelper(process.execPath, (binary, args, options) =>
    spawn(binary, ["--input-type=module", "-e", script, "--", ...args], options));
  try {
    assert.equal((await helper.initialize())._meta.oaosLiveCheck, true);
  } finally {
    await helper.close();
  }
});

test("refuses to write when macOS permissions are missing", async () => {
  const fake = fakeCheck({ platform: "macos", permissions: { screenRecording: "denied" }, ask: async () => "skip" });
  const report = await fake.run();
  assert.equal(report.steps.find(({ id }) => id === "permissions")?.reason, "screen-recording-denied");
  assert.equal(fake.calls.some(([name]) => name === "desktop_launch"), false);
});

test("excludes unrecognized versions and free-form refusal codes from reports", async () => {
  const invalidVersion = await fakeCheck({ helperVersion: privateText, osVersion: privateText }).run();
  assert.equal(invalidVersion.helperVersion, "unknown");
  assert.equal(invalidVersion.osVersion, "unknown");

  const fake = fakeCheck({ badNonceCode: privateText, ask: async () => "skip" });
  const report = await fake.run();
  assert.equal(report.steps.find(({ id }) => id === "bad-nonce")?.status, "fail");
  assert.ok(report.refusalCodes.includes("unrecognized-code"));
  assert.ok(!JSON.stringify(report).includes(privateText));
  assert.ok(!markdownReport(report).includes(privateText));
});
