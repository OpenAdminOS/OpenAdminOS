import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
import type { ActiveDeviceControlSession } from "@openadminos/agent-sdk";
import { DeviceControlConfirmationWindow, type ConfirmationAudit } from "./confirmation-window.js";
import { DEVICE_CONTROL_DECISION_MS, DeviceControlInteraction } from "./interaction.js";
import type { ConfirmationState } from "../../src/shared/device-control-confirmation.js";

const url = "file:///app/device-control-confirmation.html";

class FakeConfirmationWindow extends EventEmitter {
  focused = false;
  destroyed = false;
  readonly sent: ConfirmationState[] = [];
  readonly webContents = Object.assign(new EventEmitter(), {
    mainFrame: { url },
    send: (_channel: string, value: ConfirmationState) => this.sent.push(value),
    setWindowOpenHandler() {},
  });

  async loadURL() {}
  show() { this.focus(); }
  focus() { this.focused = true; this.emit("focus"); }
  blur() { this.focused = false; this.emit("blur"); }
  isFocused() { return this.focused; }
  destroy() { this.destroyed = true; this.emit("closed"); }
  sender(frame = this.webContents.mainFrame): IpcMainInvokeEvent {
    return { sender: this.webContents, senderFrame: frame } as unknown as IpcMainInvokeEvent;
  }
}

function fixture() {
  let now = 0;
  let window: FakeConfirmationWindow;
  let controller: DeviceControlConfirmationWindow;
  const audit: ConfirmationAudit[] = [];
  const scheduled = new Map<() => void, number>();
  const interaction = new DeviceControlInteraction(() => controller.sync(), {
    now: () => now,
    schedule: (callback, ms) => {
      scheduled.set(callback, now + ms);
      return () => { scheduled.delete(callback); };
    },
  });
  controller = new DeviceControlConfirmationWindow(
    interaction,
    url,
    () => {
      window = new FakeConfirmationWindow();
      return window as unknown as BrowserWindow;
    },
    entry => audit.push(entry),
    () => now,
  );
  const origin = { kind: "chat", conversationId: "chat-fixture" } as const;
  const session: Extract<ActiveDeviceControlSession, { surface: "portal" }> = {
    surface: "portal", id: "session-fixture", mode: "write", startedAt: "",
    origin, conversationId: origin.conversationId,
    target: { kind: "portal", id: "fixture", name: "Sample portal" },
    portal: { id: "fixture", name: "Sample portal" },
    mcp: { id: "windows", name: "Windows MCP" },
    organization: { id: "org-fixture", name: "Sample organization" },
  };
  return {
    interaction, audit, controller,
    get window() { return window; },
    state: () => controller.showNext(window.sender(), []),
    advance(ms: number) {
      now += ms;
      for (const [callback, due] of scheduled) if (now >= due) callback();
    },
    requestApproval: () => interaction.approvals.request({
      ...session, sessionId: session.id, provider: { kind: "local", name: "Local model" },
    }, session.id),
    requestClick: () => interaction.clicks.request({
      origin, conversationId: origin.conversationId, session, portal: session.portal, url: "https://example.test/page?private=1",
      verb: "portal_click", role: "button", name: "<button>" + "x".repeat(300),
    }, session.id),
    requestAction: () => interaction.actions.request({
      origin, conversationId: origin.conversationId, sessionId: session.id, surface: "desktop",
      target: { kind: "app", name: "Sample Notes", image: "sample.exe" }, requiresTypedPhrase: true,
      typedPhrase: "OPEN SETUP.MSI", name: "setup.msi", verb: "desktop_launch",
    }, session.id),
  };
}

test("decisions require the confirmation main frame, the queue head, and the focus and item delay", async () => {
  const f = fixture();
  const click = f.requestClick();
  const approval = f.requestApproval();
  const action = f.requestAction();
  await Promise.resolve();
  const start = f.state();
  assert.equal(start.count, 3);
  assert.equal(start.item?.kind, "click");
  assert.ok(start.item.fields.name.startsWith("<button>"));
  assert.equal(start.item.fields.name.length, 256);
  assert.equal(start.item.fields.url, "example.test/page");
  assert.equal(Object.hasOwn(start.item.fields, "conversationId"), false);

  const id = start.item.fields.id;
  const args = [id, start.gate, "confirm", undefined];
  const mainRenderer = new FakeConfirmationWindow();
  assert.throws(() => f.controller.decide(mainRenderer.sender(), args), /Only the confirmation window/);
  assert.throws(() => f.controller.decide(f.window.sender({ url }), args), /Only the confirmation window/);
  assert.throws(() => f.controller.showNext(mainRenderer.sender(), []), /Open the confirmation window/);
  f.advance(599);
  assert.throws(() => f.controller.decide(f.window.sender(), args), /Wait for/);
  f.advance(1);
  assert.throws(() => f.controller.decide(f.window.sender(), [f.interaction.approvals.list()[0].id, start.gate, "allow", undefined]), /no longer first/);
  f.controller.decide(f.window.sender(), args);
  assert.equal(await click, "accept");
  assert.deepEqual(f.audit.map(entry => entry.outcome), ["refused", "refused", "accepted"]);
  assert.deepEqual(f.audit[2], {
    outcome: "accepted", decisionSource: "confirmation-window", requestId: id, kind: "click",
    origin: { kind: "chat", conversationId: "chat-fixture" },
  });
  assert.equal(f.window.sent.at(-1)?.item?.kind, "approval");

  const second = f.state();
  const secondId = second.item!.fields.id;
  assert.equal(second.count, 2);
  assert.throws(() => f.controller.decide(f.window.sender(), [secondId, second.gate, "allow", undefined]), /Wait for/);
  f.advance(600);
  f.window.blur();
  f.window.focus();
  const refocused = f.state();
  assert.throws(() => f.controller.decide(f.window.sender(), [secondId, refocused.gate, "allow", undefined]), /Wait for/);
  f.advance(600);
  assert.throws(() => f.controller.decide(f.window.sender(), [secondId, second.gate, "allow", undefined]), /Wait for/);
  f.controller.decide(f.window.sender(), [secondId, refocused.gate, "deny", undefined]);
  assert.equal(await approval, "reject");
  const third = f.state();
  assert.equal(third.item?.kind, "action");
  const thirdId = third.item.fields.id;
  f.advance(600);
  assert.throws(() => f.controller.decide(f.window.sender(), [thirdId, third.gate, "confirm", "WRONG"]), /Type the confirmation phrase/);
  f.controller.decide(f.window.sender(), [thirdId, third.gate, "confirm", "OPEN SETUP.MSI"]);
  assert.equal(await action, "accept");
  assert.equal(f.window.destroyed, true);
  assert.equal(f.controller.captureWindow, undefined);
});

test("closing leaves requests pending, reopening resets the delay, and expiry closes the window", async () => {
  const f = fixture();
  const pending = f.requestApproval();
  await Promise.resolve();
  const first = f.window;
  const state = f.state();
  first.destroy();
  assert.equal(f.interaction.pendingDecisionCount, 1);
  assert.equal(f.audit.length, 0);
  await f.controller.show();
  assert.notEqual(f.window, first);
  assert.equal(f.state().item?.fields.id, state.item?.fields.id);
  assert.notEqual(f.state().gate, state.gate);
  f.advance(DEVICE_CONTROL_DECISION_MS);
  assert.equal(await pending, "timeout");
  assert.equal(f.window.destroyed, true);
  assert.equal(f.interaction.pendingDecisionCount, 0);
});

test("the main preload exposes reopen plus reads, and no device-control decision methods", () => {
  const source = readFileSync(new URL("../preload.cts", import.meta.url), "utf8");
  assert.match(source, /showDeviceControlConfirmation:/);
  assert.doesNotMatch(source, /decideDeviceControl|openadminos:confirmation-decide|openadminos:decide-device-control/);
});
