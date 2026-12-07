import { randomUUID } from "node:crypto";
import { win32 } from "node:path";
import type { DeviceControlActionConfirmation, DeviceControlApp, DeviceControlApproval, LlmImage } from "@openadminos/agent-sdk";
import type { AuditLogEventSeed } from "../../audit-log.js";
import { DESKTOP_OPEN_EXTENSIONS } from "../desktop-policy.js";
import type { DeviceControlInteraction } from "../interaction.js";
import { DeviceControlRefusal } from "../refusal.js";
import {
  DESKTOP_ACTIONS_PER_SECOND, DESKTOP_SESSION_ABSOLUTE_MS, DESKTOP_SESSION_ACTION_LIMIT, DESKTOP_SESSION_IDLE_MS,
  destructiveControlName,
} from "../session.js";
import { pruneScreenshots, saveDeviceControlPng } from "../screenshots.js";
import { systemClock, type SessionClock } from "../write-gate.js";
import type { WindowsMcpHelperClient } from "./helper-client.js";
import type { DesktopElement, DesktopEvent, DesktopSnapshot, DesktopToolArgs, DesktopWindow } from "./protocol.js";
import { DESKTOP_READ_TOOLS, DESKTOP_WAITING, desktopTools, type DesktopTool } from "./tools.js";

type DesktopHelper = Pick<WindowsMcpHelperClient, "call" | "on" | "overlay" | "clearOverlay" | "reviewPending" | "stop">;
type Action = Omit<DeviceControlActionConfirmation, "id" | "expiresAt">;
interface SessionOptions {
  interaction: DeviceControlInteraction;
  appDataDir: string;
  conversationId: string;
  mode: "read" | "write";
  provider: DeviceControlApproval["provider"];
  captureAllowed?: boolean;
  startHelper(): Promise<DesktopHelper>;
  eligible(): boolean;
  verifyPolicy?(): Promise<boolean>;
  isAppFocused(): boolean;
  audit(event: AuditLogEventSeed): void | Promise<void>;
  onStopped(): void;
  clock?: SessionClock;
}

const mcp = { id: "windows", name: "Windows MCP" } as const;
const changed = () => new DeviceControlRefusal("window-changed", "The window changed after you confirmed. Ask Chat to try again.");
const stale = () => new DeviceControlRefusal("stale-snapshot", "The desktop selection is no longer available. Take a new snapshot and try again.");
const ended = () => new DeviceControlRefusal("session-ended", "The desktop control session has ended. Ask Chat to start a new session.");

function requireElement(element: DesktopElement | undefined): DesktopElement {
  if (!element || !element.states.enabled) throw stale();
  if (element.secure) throw new DeviceControlRefusal("secure-field", "Windows MCP cannot use secure fields. Enter the value yourself.");
  return element;
}

function unique<T>(items: T[]): T | undefined {
  return items.length === 1 ? items[0] : undefined;
}

export function desktopActionPhrase(target: DeviceControlApp, element: DesktopElement, key?: string): string | undefined {
  if (target.image.toLowerCase() === "explorer.exe" &&
      (key !== undefined || element.role === "list-item" || element.role === "data-item")) {
    if (!element.fileName || !["list-item", "data-item"].includes(element.role)) {
      throw new DeviceControlRefusal("not-allowed", "Windows could not identify this Explorer item. Open it yourself or take a new snapshot.");
    }
    const extensions = element.fileKind === "folder" ? [] : [element.extension, win32.extname(element.fileName)].map(extension => extension?.toLowerCase());
    const rules = DESKTOP_OPEN_EXTENSIONS.windows;
    if (element.fileKind === "shortcut" || rules.shortcuts.some(extension => extensions.includes(extension))) {
      throw new DeviceControlRefusal("shortcut-blocked", "Shortcuts cannot be opened by Windows MCP. Open it yourself if you trust it.");
    }
    if (rules.scripts.some(extension => extensions.includes(extension))) {
      throw new DeviceControlRefusal("script-blocked", "Script files cannot be opened by Windows MCP. Open it yourself if you trust it.");
    }
    if (rules.executables.some(extension => extensions.includes(extension))) return `OPEN ${element.fileName.toUpperCase()}`;
  }
  const destructive = destructiveControlName(element.name);
  return destructive?.name.replace(/\s+/gu, " ").toUpperCase();
}

function sameElement(before: DesktopElement, after: DesktopElement): boolean {
  return before.role === after.role && before.name === after.name && before.fileName === after.fileName &&
    before.extension === after.extension && before.itemType === after.itemType && before.fileKind === after.fileKind &&
    (["left", "top", "right", "bottom"] as const).every(edge => Math.abs(before.bounds[edge] - after.bounds[edge]) <= 4);
}

export class DesktopControlSession {
  readonly id = randomUUID();
  private readonly clock: SessionClock;
  private readonly started: number;
  private lastAction: number;
  private count = 0;
  private captureCount = 0;
  private lastCapture?: number;
  private busy = false;
  private stopped = false;
  private stopping?: Promise<void>;
  private helper?: Promise<DesktopHelper>;
  private cancelDeadline?: () => void;
  private cancelPolicyCheck?: () => void;
  private target: DeviceControlApp | null = null;
  private windowId?: string;
  private snapshot?: DesktopSnapshot;
  private reviewing = false;

  constructor(private readonly options: SessionOptions) {
    this.clock = options.clock ?? systemClock;
    this.started = this.lastAction = this.clock.now();
  }

  private publish(): void {
    this.options.interaction.setSession({
      id: this.id, surface: "desktop", target: this.target, organization: null, mcp, mode: this.options.mode,
      startedAt: new Date(this.started).toISOString(), conversationId: this.options.conversationId,
    }, reason => this.stop(reason ?? "stopped-by-admin"));
  }

  stop(reason: string): Promise<void> {
    if (this.stopping) return this.stopping;
    this.stopped = true;
    this.cancelDeadline?.();
    this.cancelPolicyCheck?.();
    this.stopping = Promise.resolve().then(async () => {
      try {
        const helper = await this.helper?.catch(() => undefined);
        await helper?.stop();
      } finally {
        try {
          await this.audit("session-stop", reason);
        } finally {
          this.options.onStopped();
        }
      }
    });
    this.options.interaction.clearSession(this.id);
    return this.stopping;
  }

  private stopFromEvent(reason: string): void {
    void this.stop(reason).catch(error => console.error("[device-control] Desktop stop audit failed", error));
  }

  private handleEvent(event: DesktopEvent): void {
    if (event.type === "real-input") {
      if (!this.options.isAppFocused() && !this.reviewing) this.stopFromEvent("user-input");
    } else if (event.type === "overlay-stop" || event.type === "session-locked" ||
        (event.type === "target-closed" && event.windowId === this.windowId)) {
      this.stopFromEvent(event.type);
    } else if (event.type === "log") {
      this.stopFromEvent(event.code);
    }
  }

  private ensureActive(): void {
    if (this.stopped) throw ended();
    if (!this.options.eligible()) {
      this.stopFromEvent("policy-changed");
      throw new DeviceControlRefusal("policy-changed", "Desktop control access changed. Check the Marketplace install and IT policy before trying again.");
    }
    const now = this.clock.now();
    const reason = now - this.started >= DESKTOP_SESSION_ABSOLUTE_MS ? "absolute" :
      now - this.lastAction >= DESKTOP_SESSION_IDLE_MS ? "idle" : undefined;
    if (reason) {
      this.stopFromEvent(reason);
      throw new DeviceControlRefusal(reason, "The desktop control session expired. Ask Chat to start a new session.");
    }
  }

  private scheduleDeadline(): void {
    this.cancelDeadline?.();
    const deadline = Math.min(this.started + DESKTOP_SESSION_ABSOLUTE_MS, this.lastAction + DESKTOP_SESSION_IDLE_MS);
    this.cancelDeadline = this.clock.schedule(() => {
      try { this.ensureActive(); } catch { /* The stop path records the expired limit. */ }
    }, Math.max(0, deadline - this.clock.now()));
  }

  private async verifyPolicy(): Promise<void> {
    this.ensureActive();
    const allowed = await this.options.verifyPolicy?.().catch(() => false);
    if (allowed === false) {
      this.stopFromEvent("policy-changed");
      throw new DeviceControlRefusal("policy-changed", "Desktop control access changed. Check IT policy and start a new session.");
    }
    this.ensureActive();
  }

  private schedulePolicyCheck(): void {
    if (!this.options.verifyPolicy || this.stopped) return;
    this.cancelPolicyCheck = this.clock.schedule(() => {
      void this.verifyPolicy().then(() => this.schedulePolicyCheck(), () => undefined);
    }, 1000);
  }

  async call(
    tool: string, input: unknown, waiting?: (message: string) => void, attach?: (image: LlmImage) => void,
  ): Promise<unknown> {
    this.ensureActive();
    if (!Object.hasOwn(desktopTools, tool)) {
      throw new DeviceControlRefusal("unknown-tool", "Choose a desktop tool listed in Chat.");
    }
    const name = tool as DesktopTool;
    if (name === "desktop_capture" && (!this.options.captureAllowed || !attach)) {
      throw new DeviceControlRefusal("capture-unavailable", "Window capture is unavailable. Check the model and IT policy, or take an accessibility snapshot.");
    }
    if (this.options.mode === "read" && !DESKTOP_READ_TOOLS.has(name)) {
      throw new DeviceControlRefusal("read-only", "IT policy allows desktop reads only. Make this change yourself if permitted.");
    }
    const parsed = desktopTools[name].safeParse(input === undefined ? {} : input);
    if (!parsed.success) throw new DeviceControlRefusal("invalid-arguments", "Check the desktop tool parameters and try again.");
    if (this.busy) throw new DeviceControlRefusal("busy", "A desktop tool is in progress. Wait for it to finish.");
    if (this.count >= DESKTOP_SESSION_ACTION_LIMIT) {
      await this.stop("action-limit");
      throw new DeviceControlRefusal("action-limit", "This session reached 150 desktop tool calls. Ask Chat to start a new session.");
    }
    const now = this.clock.now();
    if (this.count && now - this.lastAction < 1000 / DESKTOP_ACTIONS_PER_SECOND) {
      throw new DeviceControlRefusal("rate-limit", "Desktop control allows one tool call per second. Wait a second and try again.");
    }
    this.lastAction = now;
    this.count++;
    this.busy = true;
    this.scheduleDeadline();
    try {
      if (!this.helper) {
        this.publish();
        this.helper = this.startHelper();
        this.schedulePolicyCheck();
      }
      const helper = await this.helper;
      this.ensureActive();
      await this.audit("tool", "requested", { tool: name });
      await this.verifyPolicy();
      let image: LlmImage | undefined;
      const result = await this.dispatch(helper, name, parsed.data, waiting, value => { image = value; });
      this.ensureActive();
      await this.audit("tool", "completed", { tool: name });
      if (image) {
        await this.verifyPolicy();
        attach?.(image);
      }
      return result;
    } catch (error) {
      const outcome = error instanceof DeviceControlRefusal ? error.code : "failed";
      await this.audit("tool", outcome, { tool: name });
      if (!(error instanceof DeviceControlRefusal)) {
        throw new DeviceControlRefusal("desktop-failed", "The desktop tool could not finish. Check the target app before trying again.");
      }
      throw error;
    } finally {
      this.busy = false;
      if (!this.stopped) {
        this.lastAction = this.clock.now();
        this.scheduleDeadline();
      }
    }
  }

  private async startHelper(): Promise<DesktopHelper> {
    try {
      await pruneScreenshots(this.options.appDataDir, this.clock.now());
      this.ensureActive();
      await this.audit("session-start", "started");
      this.ensureActive();
      const helper = await this.options.startHelper();
      helper.on("event", event => this.handleEvent(event));
      helper.on("closed", () => this.stopFromEvent("helper-closed"));
      return helper;
    } catch (error) {
      this.stopFromEvent("start-failed");
      throw error;
    }
  }

  private async review<T>(helper: DesktopHelper, decide: () => Promise<T>): Promise<T> {
    this.ensureActive();
    this.reviewing = true;
    try {
      await helper.reviewPending(true);
      this.ensureActive();
      return await decide();
    } finally {
      try {
        if (!this.stopped) await helper.reviewPending(false);
      } finally {
        this.reviewing = false;
      }
    }
  }

  private async allow(helper: DesktopHelper, target: DeviceControlApp, window?: DesktopWindow): Promise<void> {
    if (target.image.toLowerCase() !== this.target?.image.toLowerCase()) {
      await this.audit("session-approval", "requested", { app: target });
      const outcome = await this.review(helper, async () => {
        const decision = await this.options.interaction.approvals.request({
          sessionId: this.id, surface: "desktop", mcp, target, organization: null, mode: this.options.mode,
          conversationId: this.options.conversationId, provider: this.options.provider,
        }, this.id);
        await this.audit("session-approval", decision === "accept" ? "allowed" : decision === "reject" ? "denied" : decision, { app: target });
        return decision;
      });
      if (outcome === "timeout") throw new DeviceControlRefusal("allow-timeout", "The Allow request expired after two minutes. Ask Chat to open the app again.");
      if (outcome === "session-ended") throw ended();
      if (outcome !== "accept") throw new DeviceControlRefusal("allow-denied", "The admin did not allow control of this app.");
      await this.verifyPolicy();
      this.target = target;
      if (!window) {
        helper.clearOverlay();
        this.windowId = undefined;
      }
      this.publish();
    }
    if (window && this.windowId !== window.id) {
      this.windowId = window.id;
      helper.overlay(window.id);
    }
  }

  private async confirm(helper: DesktopHelper, action: Action, snapshot?: DesktopSnapshot, element?: DesktopElement, waiting?: (message: string) => void): Promise<void> {
    // Batch form confirmation will need a separate review flow.
    let screenshotSha256: string | undefined;
    if (snapshot && element) {
      this.ensureActive();
      if (snapshot.elements.some(candidate => candidate.secure)) {
        throw new DeviceControlRefusal("secure-capture", "The window contains a secure field. Close it before asking Chat to prepare this action.");
      }
      const capture = await helper.call("desktop_capture", { windowId: snapshot.windowId, outline: element.id });
      this.ensureActive();
      try {
        if (capture.mimeType !== "image/png" || typeof capture.png !== "string") throw new Error("Invalid capture");
        screenshotSha256 = await saveDeviceControlPng(capture.png, this.options.appDataDir, this.clock.now(), 1600);
        action.screenshot = `data:image/png;base64,${capture.png}`;
        if (capture.outline && capture.width > 0 && capture.height > 0) {
          const { left, top, right, bottom } = capture.outline;
          action.screenshotFocus = {
            x: (left + right) / (2 * capture.width),
            y: (top + bottom) / (2 * capture.height),
          };
        }
      } catch {
        throw new DeviceControlRefusal("screenshot", "The desktop screenshot could not be saved. Check free disk space and app data folder permissions, then try again.");
      }
    }
    this.ensureActive();
    const details = {
      tool: action.verb, elementRole: element?.role, elementName: element?.secure ? "Secure field" : element?.name,
      app: action.target, screenshotSha256,
    };
    await this.audit("action-confirmation", "requested", details);
    const outcome = await this.review(helper, async () => {
      const pending = this.options.interaction.actions.request(action, this.id);
      waiting?.(DESKTOP_WAITING);
      const decision = await pending;
      await this.audit("action-confirmation", decision === "accept" ? "confirmed" : decision === "reject" ? "cancelled" : decision, details);
      return decision;
    });
    if (outcome === "timeout") throw new DeviceControlRefusal("confirmation-expired", "The confirmation expired. Ask the admin before trying again.");
    if (outcome === "session-ended") throw ended();
    if (outcome !== "accept") throw new DeviceControlRefusal("confirmation-cancelled", "The admin cancelled this action.");
    await this.verifyPolicy();
  }

  private async capture(
    helper: DesktopHelper, windowId: string, target: DeviceControlApp,
    waiting: ((message: string) => void) | undefined, attach: (image: LlmImage) => void,
  ): Promise<{ content: string }> {
    if (this.captureCount >= 20) {
      throw new DeviceControlRefusal("capture-limit", "This session reached 20 window captures. Ask Chat to start a new session.");
    }
    if (this.lastCapture !== undefined && this.clock.now() - this.lastCapture < 10_000) {
      throw new DeviceControlRefusal("capture-rate", "Windows MCP can capture one window every 10 seconds. Wait before trying again.");
    }
    const snapshot = await helper.call("desktop_snapshot", { windowId });
    if (snapshot.elements.some(element => element.secure)) {
      throw new DeviceControlRefusal("secure-capture", "The window contains a secure field. Close it before asking Chat for a capture.");
    }
    await this.verifyPolicy();
    this.lastCapture = this.clock.now();
    this.captureCount++;
    this.snapshot = undefined;
    const capture = await helper.call("desktop_capture", { windowId });
    this.ensureActive();
    let screenshotSha256: string;
    try {
      if (capture.mimeType !== "image/png" || typeof capture.png !== "string") throw new Error("Invalid capture");
      screenshotSha256 = await saveDeviceControlPng(capture.png, this.options.appDataDir, this.clock.now(), 1600);
    } catch {
      throw new DeviceControlRefusal("screenshot", "The desktop screenshot could not be saved. Check free disk space and app data folder permissions, then try again.");
    }
    const { provider } = this.options;
    const details = { app: target, screenshotSha256, provider: provider.name, destination: provider.destination };
    if (provider.kind === "hosted") {
      if (!provider.destination) {
        throw new DeviceControlRefusal("capture-destination", "Windows MCP could not identify the capture destination. Check the selected provider in Settings and try again.");
      }
      const destination = provider.destination;
      await this.audit("capture-consent", "requested", details);
      const outcome = await this.review(helper, async () => {
        const pending = this.options.interaction.captures.request({
          sessionId: this.id, conversationId: this.options.conversationId, surface: "desktop", target,
          screenshot: `data:image/png;base64,${capture.png}`,
          provider: { name: provider.name, kind: "hosted", destination },
        }, this.id);
        waiting?.("Waiting for the admin to review this window capture in OpenAdminOS.");
        const decision = await pending;
        await this.audit("capture-consent", decision === "accept" ? "send" : decision === "reject" ? "skip" : decision, details);
        return decision;
      });
      if (outcome === "reject") return { content: "The admin did not share this capture. Continue without it or ask the admin." };
      if (outcome === "timeout") return { content: "The capture request expired. Ask the admin before trying again." };
      if (outcome === "session-ended") throw ended();
    } else {
      await this.audit("capture", "attached", details);
    }
    attach({ mimeType: capture.mimeType, base64: capture.png });
    return { content: `Capture of ${target.name} attached.` };
  }

  private async dispatch(
    helper: DesktopHelper, tool: DesktopTool, args: DesktopToolArgs[DesktopTool],
    waiting: ((message: string) => void) | undefined, attach: (image: LlmImage) => void,
  ): Promise<unknown> {
    if (tool === "desktop_list_windows") return { windows: await helper.call(tool, {}) };
    if (tool === "desktop_list_apps") return { apps: await helper.call(tool, {}) };
    if (tool === "desktop_launch" && "appId" in args) {
      const entry = async () => (await helper.call("desktop_list_apps", {})).find(app => app.appId === args.appId);
      const app = await entry();
      if (!app?.image || !app.name) throw new DeviceControlRefusal("not-found", "List Start-menu apps and choose an available app by its returned ID.");
      const target = { kind: "app", name: app.name, image: app.image } as const;
      await this.allow(helper, target);
      await this.confirm(helper, {
        sessionId: this.id, conversationId: this.options.conversationId, surface: "desktop", target,
        verb: tool, requiresTypedPhrase: false,
      }, undefined, undefined, waiting);
      const current = await entry();
      if (app.name !== current?.name || app.image !== current?.image) {
        throw new DeviceControlRefusal("app-changed", "The app changed after you confirmed. List Start-menu apps and ask Chat to try again.");
      }
      await this.verifyPolicy();
      return helper.call(tool, { appId: app.appId }, app.image);
    }
    if (!("windowId" in args) || typeof args.windowId !== "string") throw stale();
    const { windowId } = args;
    const window = (await helper.call("desktop_list_windows", {})).find(window => window.id === windowId);
    this.ensureActive();
    if (!window?.available || window.elevated || !window.processImage) {
      throw new DeviceControlRefusal("window-unavailable", "This window is unavailable for desktop control. List windows and choose an available target.");
    }
    const target = {
      kind: "app", image: window.processImage,
      name: window.appName || (window.processImage.toLowerCase() === "explorer.exe" ? "File Explorer" : win32.parse(window.processImage).name),
    } as const;
    const key = "key" in args ? args.key : undefined;
    const editingKey = key === "Delete" || key === "Backspace";
    if (editingKey && target.image.toLowerCase() === "explorer.exe") {
      throw new DeviceControlRefusal("not-allowed", "Use Delete and Backspace yourself in File Explorer.");
    }
    await this.allow(helper, target, window);
    this.ensureActive();
    if (tool === "desktop_capture") return this.capture(helper, windowId, target, waiting, attach);
    if (tool === "desktop_snapshot" || tool === "desktop_find") {
      this.snapshot = undefined;
      const query = tool === "desktop_find" ? {
        windowId, text: "text" in args ? args.text : undefined, role: "role" in args ? args.role : undefined,
      } : { windowId };
      return this.snapshot = await helper.call(tool, query);
    }
    if (tool === "desktop_focus") return helper.call(tool, { windowId });

    const confirmsKey = key === "Enter" || key === "Space" || editingKey;
    const snapshot = confirmsKey ? await helper.call("desktop_snapshot", { windowId }) : this.snapshot;
    if (!snapshot || snapshot.windowId !== windowId) throw stale();
    if (tool === "desktop_invoke" || tool === "desktop_type" || (tool === "desktop_key" && confirmsKey)) {
      const element = requireElement("elementId" in args
        ? snapshot.elements.find(candidate => candidate.id === args.elementId)
        : unique(snapshot.elements.filter(candidate => candidate.states.focused)));
      const text = "text" in args ? args.text : undefined;
      if (tool === "desktop_type" && (target.image.toLowerCase() === "explorer.exe" || /\p{Cc}/u.test(text ?? ""))) {
        throw new DeviceControlRefusal("not-allowed", "Enter this text yourself. Windows MCP accepts plain text in supported app fields.");
      }
      const phrase = desktopActionPhrase(target, element, key);
      const full = confirmsKey ? snapshot : await helper.call("desktop_snapshot", { windowId });
      const outlined = requireElement(unique(full.elements.filter(candidate => sameElement(element, candidate))));
      await this.confirm(helper, {
        sessionId: this.id, conversationId: this.options.conversationId, surface: "desktop", target,
        verb: tool, role: element.role, name: element.name, fileName: element.fileName, fileType: element.itemType,
        text, key, requiresTypedPhrase: phrase !== undefined, typedPhrase: phrase,
      }, full, outlined, waiting);
      const fresh = await this.refreshConfirmedTarget(helper, windowId);
      const match = unique(fresh.elements.filter(candidate => sameElement(element, candidate)));
      if (!match || match.secure || !match.states.enabled ||
          (confirmsKey && unique(fresh.elements.filter(candidate => candidate.states.focused))?.id !== match.id)) throw changed();
      await this.verifyPolicy();
      this.snapshot = undefined;
      try {
        if (tool === "desktop_key" && key) return await helper.call(tool, { windowId, key });
        if (tool === "desktop_type" && text !== undefined) return await helper.call(tool, { windowId, elementId: match.id, text });
        return await helper.call("desktop_invoke", { windowId, elementId: match.id });
      } catch (error) {
        if (error instanceof DeviceControlRefusal && ["stale-element", "not-found", "secure-field"].includes(error.code)) throw changed();
        throw error;
      }
    }
    this.snapshot = undefined;
    if (tool === "desktop_scroll" && "direction" in args) {
      return helper.call(tool, { windowId, direction: args.direction, elementId: "elementId" in args ? args.elementId : undefined });
    }
    if (tool === "desktop_key" && key) return helper.call(tool, { windowId, key });
    throw stale();
  }

  private async refreshConfirmedTarget(helper: DesktopHelper, windowId: string): Promise<DesktopSnapshot> {
    this.snapshot = undefined;
    try {
      await helper.call("desktop_focus", { windowId });
      this.ensureActive();
      const fresh = await helper.call("desktop_snapshot", { windowId });
      if (fresh.windowId !== windowId) throw changed();
      return fresh;
    } catch (error) {
      this.ensureActive();
      if (error instanceof DeviceControlRefusal && error.code === "focus-failed") {
        throw new DeviceControlRefusal("focus-failed", "Windows kept another window in front. Bring the target forward yourself, then ask Chat to try again.");
      }
      throw changed();
    }
  }

  private async audit(event: string, outcome: string, details: Record<string, unknown> = {}): Promise<void> {
    try {
      await this.options.audit({
        id: randomUUID(), timestamp: new Date(this.clock.now()).toISOString(), source: "device-control",
        type: `device-control.${event}`,
        details: { sessionId: this.id, mcpId: "windows", scope: "This device", surface: "desktop", outcome, ...details },
      });
    } catch {
      throw new DeviceControlRefusal("audit", "Desktop activity could not be saved to the audit log. Check app data folder permissions and free space, then try again.");
    }
  }
}
