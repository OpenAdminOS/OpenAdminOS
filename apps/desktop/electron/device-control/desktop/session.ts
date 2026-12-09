import type { DeviceControlOrigin } from "@openadminos/agent-sdk";
import { originFields } from "../origin.js";
import { randomUUID } from "node:crypto";
import { posix, win32 } from "node:path";
import type { DeviceControlActionConfirmation, DeviceControlApp, DeviceControlApproval, DeviceControlPermission, DeviceControlPermissions, LlmImage } from "@openadminos/agent-sdk";
import type { AuditLogEventSeed } from "../../audit-log.js";
import { DESKTOP_OPEN_EXTENSIONS } from "../desktop-policy.js";
import type { DeviceControlInteraction } from "../interaction.js";
import { desktopMcpName, type DeviceControlPlatform } from "../policy.js";
import { DeviceControlRefusal } from "../refusal.js";
import {
  DESKTOP_ACTIONS_PER_SECOND, DESKTOP_SESSION_ABSOLUTE_MS, DESKTOP_SESSION_ACTION_LIMIT, DESKTOP_SESSION_IDLE_MS,
} from "../session.js";
import { pruneScreenshots, saveDeviceControlPng } from "../screenshots.js";
import { systemClock, type SessionClock } from "../write-gate.js";
import type { DesktopMcpHelperClient } from "./helper-client.js";
import type { DesktopElement, DesktopEvent, DesktopSnapshot, DesktopToolArgs, DesktopToolResults, DesktopWindow } from "./protocol.js";
import { DESKTOP_READ_TOOLS, DESKTOP_WAITING, desktopTools, type DesktopTool } from "./tools.js";

type DesktopHelper = Pick<DesktopMcpHelperClient, "call" | "on" | "overlay" | "clearOverlay" | "reviewPending" | "stop">;
type PermissionHelper = Partial<Pick<DesktopMcpHelperClient, "initialPermissions" | "recheckPermissions">>;
type PendingAction<T = DeviceControlActionConfirmation> = T extends DeviceControlActionConfirmation ? Omit<T, "id" | "expiresAt"> : never;
type Action = PendingAction;
interface SessionOptions {
  interaction: DeviceControlInteraction;
  appDataDir: string;
  origin: DeviceControlOrigin;
  mode: "read" | "write";
  provider: DeviceControlApproval["provider"];
  captureAllowed?: boolean;
  platform?: DeviceControlPlatform;
  startHelper(): Promise<DesktopHelper & PermissionHelper>;
  eligible(): boolean;
  verifyPolicy?(): Promise<boolean>;
  isAppFocused(): boolean;
  audit(event: AuditLogEventSeed): void | Promise<void>;
  onStopped(): void;
  clock?: SessionClock;
}

function fileManager(platform: DeviceControlPlatform): string {
  return platform === "macos" ? "Finder" : "File Explorer";
}

function isFileManager(target: DeviceControlApp, platform: DeviceControlPlatform): boolean {
  return target.image.toLowerCase() === (platform === "macos" ? "com.apple.finder" : "explorer.exe");
}
const changed = () => new DeviceControlRefusal("window-changed", "The window changed after you confirmed. Ask Chat to try again.");
const stale = () => new DeviceControlRefusal("stale-snapshot", "The desktop selection is no longer available. Take a new snapshot and try again.");
const ended = () => new DeviceControlRefusal("session-ended", "The desktop control session has ended. Ask Chat to start a new session.");

function requireElement(element: DesktopElement | undefined, mcpName: string): DesktopElement {
  if (!element || !element.states.enabled) throw stale();
  if (element.secure) throw new DeviceControlRefusal("secure-field", `${mcpName} cannot use secure fields. Enter the value yourself.`);
  return element;
}

function unique<T>(items: T[]): T | undefined {
  return items.length === 1 ? items[0] : undefined;
}

const destructiveVerb = /\b(?:permanently delete|move to trash|move to recycle bin|empty recycle bin|empty trash|delete|remove|uninstall|retire|wipe|reset|erase|format|disable|revoke|block|discard|overwrite|replace|sign out)\b/i;
const genericConfirm = /^(?:yes|ok|confirm|continue|apply|allow)$/i;
const navigationKeys = new Set(["Left", "Right", "Up", "Down", "Home", "End", "PageUp", "PageDown"]);
const statefulRoles = new Set(["radio-button", "slider", "combobox", "spinner", "spin-button", "tab", "tab-item"]);

function normalizeLabel(label: string): string {
  return label.normalize("NFKC").replace(/\p{Cf}/gu, "").trim().replace(/\s+/gu, " ");
}

export function desktopActionPhrase(
  target: DeviceControlApp, element: DesktopElement, key?: string, platform: DeviceControlPlatform = "windows",
  snapshot?: DesktopSnapshot, windowTitle = "",
): string | undefined {
  const defaultButton = key === "Enter" && snapshot?.elements.find(candidate => candidate.states.default && candidate.states.enabled);
  const staticText = snapshot?.elements.filter(candidate => candidate.role === "text" && !candidate.secure)
    .flatMap(candidate => [candidate.name, candidate.value ?? ""]).filter(text => text.trim()) ?? [];
  // TODO(ugur): non-English destructive detection
  const nonEnglishPhrase = staticText.length && !staticText.some(text => /[a-z]/i.test(text))
    ? `CONFIRM ${normalizeLabel((defaultButton || element).name).toUpperCase() || "ELEMENT"}` : undefined;

  const opening = key === undefined || key === "Enter" || key === "Space";
  if (isFileManager(target, platform) && opening) {
    if (platform === "windows" && key === undefined && element.explorerNavigation && !element.fileName) return nonEnglishPhrase;
    if (!element.fileName || !["list-item", "data-item"].includes(element.role)) {
      if (platform === "windows" && key === undefined) {
        throw new DeviceControlRefusal("not-allowed", "Open files in File Explorer yourself, or ask Chat to select a single file.");
      }
      throw new DeviceControlRefusal("not-allowed", `${desktopMcpName(platform)} could not identify this ${fileManager(platform)} item. Open it yourself or take a new snapshot.`);
    }
    const rules = DESKTOP_OPEN_EXTENSIONS[platform];
    const suffix = (platform === "macos" ? posix : win32).extname(element.fileName).toLowerCase();
    const extensions = [element.extension?.toLowerCase(), suffix];
    if (["shortcut", "alias", "symlink"].some(kind => kind === element.fileKind || kind === element.itemType?.toLowerCase()) ||
        (platform === "windows" && element.fileKind !== "folder" &&
          DESKTOP_OPEN_EXTENSIONS.windows.shortcuts.some(ext => extensions.includes(ext)))) {
      throw new DeviceControlRefusal("shortcut-blocked", `Shortcuts cannot be opened by ${desktopMcpName(platform)}. Open it yourself if you trust it.`);
    }
    if (element.fileKind === "folder") return nonEnglishPhrase;
    if (rules.scripts.some(ext => extensions.includes(ext))) {
      throw new DeviceControlRefusal("script-blocked", `Script files cannot be opened by ${desktopMcpName(platform)}. Open it yourself if you trust it.`);
    }
    if (rules.executables.some(ext => extensions.includes(ext))) return `OPEN ${element.fileName.toUpperCase()}`;
    if (extensions.every(ext => !ext || rules.documents.some(document => document === ext)) && extensions.some(Boolean)) return nonEnglishPhrase;
    throw new DeviceControlRefusal("file-type-blocked", "OpenAdminOS does not open this file type. Open it yourself if you trust it.");
  }

  if (nonEnglishPhrase) return nonEnglishPhrase;
  const buttons = defaultButton ? [defaultButton, element] : [element];
  const contextVerb = [windowTitle, ...staticText].map(text => destructiveVerb.exec(normalizeLabel(text))?.[0]).find(Boolean);
  for (const button of buttons) {
    const name = normalizeLabel(button.name);
    if (destructiveVerb.test(name)) return name.toUpperCase();
    if (genericConfirm.test(name) && contextVerb) return `${contextVerb} ${name}`.toUpperCase();
  }
}

function publicDesktopElement({ itemPath, explorerNavigation, ...element }: DesktopElement): DesktopElement {
  return element;
}

function requireCaptureSafe(snapshot: DesktopSnapshot): void {
  if (snapshot.elements.some(element => element.secure)) {
    throw new DeviceControlRefusal("secure-capture", "The window contains a secure field. Close it before asking Chat for a capture.");
  }
  if (snapshot.truncated) {
    throw new DeviceControlRefusal("capture-truncated", "The window snapshot is incomplete. Close extra panels or choose a smaller window, then try again.");
  }
}

function requireLaunchable(app: { shortcutArguments?: boolean } | undefined): void {
  if (app?.shortcutArguments) throw new DeviceControlRefusal("shortcut-arguments", "This Start entry passes extra options. Start it yourself.");
}

function sameElement(before: DesktopElement, after: DesktopElement): boolean {
  return before.role === after.role && before.name === after.name && before.fileName === after.fileName &&
    before.itemPath === after.itemPath && before.explorerNavigation === after.explorerNavigation &&
    before.extension === after.extension && before.itemType === after.itemType && before.fileKind === after.fileKind &&
    (["left", "top", "right", "bottom"] as const).every(edge => Math.abs(before.bounds[edge] - after.bounds[edge]) <= 4);
}

export class DesktopControlSession {
  readonly id = randomUUID();
  private readonly mcp;
  private permissions?: DeviceControlPermissions;
  private readonly clock: SessionClock;
  private readonly started: number;
  private lastAction: number;
  private count = 0;
  private captureCount = 0;
  private discoveryAllowed = false;
  private lastCapture?: number;
  private busy = false;
  private stopped = false;
  private stopping?: Promise<void>;
  private helper?: Promise<DesktopHelper & PermissionHelper>;
  private cancelDeadline?: () => void;
  private cancelPolicyCheck?: () => void;
  private target: DeviceControlApp | null = null;
  private windowId?: string;
  private snapshot?: DesktopSnapshot;
  private reviewing = false;

  constructor(private readonly options: SessionOptions) {
    const platform = options.platform ?? "windows";
    this.mcp = { id: platform, name: desktopMcpName(platform) };
    this.clock = options.clock ?? systemClock;
    this.started = this.lastAction = this.clock.now();
  }

  private publish(): void {
    this.options.interaction.setSession({
      id: this.id, surface: "desktop", target: this.target, organization: null, mcp: this.mcp, mode: this.options.mode,
      startedAt: new Date(this.started).toISOString(), ...originFields(this.options.origin),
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
    } else if (event.type === "overlay-stop" || event.type === "session-locked" || event.type === "session-disconnected" ||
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
    if (name === "desktop_clipboard" && (parsed.data as DesktopToolArgs["desktop_clipboard"]).action === "read" &&
        (this.options.provider.kind !== "local" || this.options.origin.kind !== "chat")) {
      throw new DeviceControlRefusal("clipboard-local-only", "Read the clipboard in Chat with a local model.");
    }
    const source = name === "desktop_read" ? (parsed.data as DesktopToolArgs["desktop_read"]).source : undefined;
    if (source === "ocr" && (this.options.provider.kind !== "local" || this.options.origin.kind !== "chat")) {
      throw new DeviceControlRefusal("ocr-local-only", "Use OCR in Chat with a local model, or read the accessibility text.");
    }
    if (source === "ocr" && !this.options.captureAllowed) {
      throw new DeviceControlRefusal("capture-unavailable", "Window capture is unavailable. Check IT policy or read the accessibility text.");
    }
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
      await this.audit("tool", "requested", { tool: name, ...(source && { source }) });
      await this.verifyPolicy();
      let image: LlmImage | undefined;
      const result = await this.dispatch(helper, name, parsed.data, waiting, value => { image = value; });
      this.ensureActive();
      await this.audit("tool", "completed", { tool: name, ...(source && { source }) });
      if (image) {
        await this.verifyPolicy();
        attach?.(image);
      }
      return result;
    } catch (error) {
      const outcome = error instanceof DeviceControlRefusal ? error.code : "failed";
      await this.audit("tool", outcome, { tool: name, ...(source && { source }) });
      if (this.options.origin.kind === "gateway" && !this.target && !this.discoveryAllowed) {
        await this.stop("request-refused");
      }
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

  private async startHelper(): Promise<DesktopHelper & PermissionHelper> {
    try {
      await pruneScreenshots(this.options.appDataDir, this.clock.now());
      this.ensureActive();
      await this.audit("session-start", "started");
      this.ensureActive();
      const helper = await this.options.startHelper();
      this.permissions = helper.initialPermissions;
      helper.on("event", event => this.handleEvent(event));
      helper.on("closed", () => this.stopFromEvent("helper-closed"));
      return helper;
    } catch (error) {
      this.stopFromEvent("start-failed");
      throw error;
    }
  }

  private async readPermissions(helper: PermissionHelper): Promise<DeviceControlPermissions | undefined> {
    if (this.mcp.id !== "macos") return;
    if (!helper.recheckPermissions) {
      throw new DeviceControlRefusal("helper-protocol", "The macOS MCP desktop helper cannot check permissions. Reinstall OpenAdminOS.");
    }
    this.permissions = await helper.recheckPermissions();
    this.ensureActive();
    return this.permissions;
  }

  private async denyPermission(permission: DeviceControlPermission, notice: boolean): Promise<never> {
    const code = `${permission}-denied`;
    const name = permission === "accessibility" ? "Accessibility" : "Screen Recording";
    if (notice && this.permissions) {
      await this.audit("permission-notice", "denied", { permission, permissions: this.permissions });
      this.ensureActive();
      this.options.interaction.noticePermissions(this.options.origin, this.permissions, permission);
    }
    throw new DeviceControlRefusal(code, `macOS MCP needs the ${name} permission. The admin can turn it on from the notice in Chat. Ask the admin before trying again.`);
  }

  private async callHelper<K extends keyof DesktopToolArgs>(
    helper: DesktopHelper & PermissionHelper, tool: K, args: DesktopToolArgs[K], expectedImage?: string, confirmationCapture = false,
  ): Promise<DesktopToolResults[K]> {
    if (this.mcp.id !== "macos" || tool === "desktop_list_displays") return helper.call(tool, args, expectedImage);
    const permissions = await this.readPermissions(helper);
    if (permissions?.accessibility === "denied") return this.denyPermission("accessibility", true);
    const usesCapture = tool === "desktop_capture" || (tool === "desktop_read" && "source" in args && args.source === "ocr");
    if (usesCapture && permissions?.screenRecording !== "granted") {
      return this.denyPermission("screen-recording", !confirmationCapture);
    }
    try {
      return await helper.call(tool, args, expectedImage);
    } catch (error) {
      if (error instanceof DeviceControlRefusal) {
        if (error.code === "accessibility-denied" && this.permissions) {
          this.permissions = { ...this.permissions, accessibility: "denied" };
          return this.denyPermission("accessibility", true);
        }
        if (error.code === "screen-recording-denied" && this.permissions) {
          this.permissions = { ...this.permissions, screenRecording: "denied" };
          return this.denyPermission("screen-recording", !confirmationCapture);
        }
      }
      throw error;
    }
  }

  private async review<T>(helper: DesktopHelper & PermissionHelper, decide: () => Promise<T>): Promise<T> {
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

  private async allow(helper: DesktopHelper & PermissionHelper, target: DeviceControlApp, window?: DesktopWindow): Promise<void> {
    const sameApp = this.mcp.id === "macos"
      ? target.image === this.target?.image
      : target.image.toLowerCase() === this.target?.image.toLowerCase();
    if (!sameApp) {
      await this.audit("session-approval", "requested", { app: target });
      const outcome = await this.review(helper, async () => {
        const decision = await this.options.interaction.approvals.request({
          sessionId: this.id, surface: "desktop", mcp: this.mcp, target, organization: null, mode: this.options.mode,
          ...originFields(this.options.origin), provider: this.options.provider,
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

  private async confirm(
    helper: DesktopHelper & PermissionHelper, action: Action, snapshot?: DesktopSnapshot, element?: DesktopElement,
    waiting?: (message: string) => void, windowOperation?: DesktopToolArgs["desktop_window"],
    reviewedAction?: { tool: "desktop_select" | "desktop_shortcut" | "desktop_clipboard"; action?: string },
  ): Promise<void> {
    // Batch form confirmation will need a separate review flow.
    let screenshotSha256: string | undefined;
    if (snapshot && element) {
      this.ensureActive();
      const permissions = this.mcp.id === "macos" ? await this.readPermissions(helper) : undefined;
      if (permissions?.accessibility === "denied") await this.denyPermission("accessibility", true);
      if (permissions && permissions.screenRecording !== "granted") {
        action.noCaptureReason = "screen-recording-denied";
      } else {
        requireCaptureSafe(snapshot);
        let capture;
        try {
          capture = await this.callHelper(helper, "desktop_capture", { windowId: snapshot.windowId, outline: element.id }, undefined, true);
        } catch (error) {
          if (this.mcp.id !== "macos" || !(error instanceof DeviceControlRefusal) || error.code !== "screen-recording-denied") throw error;
          action.noCaptureReason = "screen-recording-denied";
        }
        this.ensureActive();
        if (capture) {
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
      }
    }
    action.mcp = this.mcp;
    this.ensureActive();
    const details = {
      tool: windowOperation ? "desktop_window" : reviewedAction?.tool ?? action.verb,
      ...(reviewedAction?.action && { action: reviewedAction.action }),
      elementRole: element?.role, elementName: element?.secure ? "Secure field" : element?.name,
      app: action.target, screenshotSha256, windowOperation,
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

  private async prepareCapture(helper: DesktopHelper & PermissionHelper, windowId: string, useExistingSnapshot = false): Promise<void> {
    if (this.captureCount >= 20) {
      throw new DeviceControlRefusal("capture-limit", "This session reached 20 window captures. Ask Chat to start a new session.");
    }
    if (this.lastCapture !== undefined && this.clock.now() - this.lastCapture < 10_000) {
      throw new DeviceControlRefusal("capture-rate", `${this.mcp.name} can capture one window every 10 seconds. Wait before trying again.`);
    }
    const snapshot = useExistingSnapshot ? this.snapshot! : await this.callHelper(helper, "desktop_snapshot", { windowId });
    requireCaptureSafe(snapshot);
    await this.verifyPolicy();
    this.lastCapture = this.clock.now();
    this.captureCount++;
    this.snapshot = undefined;
  }

  private async capture(
    helper: DesktopHelper & PermissionHelper, request: DesktopToolArgs["desktop_capture"], target: DeviceControlApp,
    waiting: ((message: string) => void) | undefined, attach: (image: LlmImage) => void,
  ): Promise<{ content: string }> {
    const { windowId, outline } = request;
    if (outline !== undefined && (this.snapshot?.windowId !== windowId ||
        !this.snapshot.elements.some(element => element.id === outline))) throw stale();
    await this.prepareCapture(helper, windowId, outline !== undefined);
    const capture = await this.callHelper(helper, "desktop_capture", request);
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
        throw new DeviceControlRefusal("capture-destination", `${this.mcp.name} could not identify the capture destination. Check the selected provider in Settings and try again.`);
      }
      const destination = provider.destination;
      await this.audit("capture-consent", "requested", details);
      const outcome = await this.review(helper, async () => {
        const pending = this.options.interaction.captures.request({
          sessionId: this.id, ...originFields(this.options.origin), surface: "desktop", mcp: this.mcp, target,
          screenshot: `data:image/png;base64,${capture.png}`,
          provider: { name: provider.name, kind: "hosted", destination },
        }, this.id);
        waiting?.("Waiting for the admin to review this window capture in OpenAdminOS.");
        const decision = await pending;
        await this.audit("capture-consent", decision === "accept" ? "send" : decision === "reject" ? "skip" : decision, details);
        return decision;
      });
      if (outcome === "reject" && this.options.origin.kind === "gateway") throw new DeviceControlRefusal("capture-skipped", "The admin did not share this capture. Continue without it.");
      if (outcome === "timeout" && this.options.origin.kind === "gateway") throw new DeviceControlRefusal("capture-timeout", "The capture request expired. Ask the admin before trying again.");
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
    helper: DesktopHelper & PermissionHelper, tool: DesktopTool, args: DesktopToolArgs[DesktopTool],
    waiting: ((message: string) => void) | undefined, attach: (image: LlmImage) => void,
  ): Promise<unknown> {
    if (tool === "desktop_capture" && this.mcp.id === "macos") {
      const permissions = await this.readPermissions(helper);
      if (permissions?.accessibility === "denied") return this.denyPermission("accessibility", true);
      if (permissions?.screenRecording !== "granted") return this.denyPermission("screen-recording", true);
    }
    if (this.options.origin.kind === "gateway" && !this.target && !this.discoveryAllowed &&
        (tool === "desktop_list_windows" || tool === "desktop_list_apps" || tool === "desktop_list_displays" || tool === "desktop_list_processes")) {
      const target = { kind: "app", name: "This device", image: "" } as const;
      await this.allow(helper, target);
      this.discoveryAllowed = true;
      this.target = null;
      this.publish();
    }
    if (tool === "desktop_list_windows") return { windows: await this.callHelper(helper, tool, {}) };
    if (tool === "desktop_list_displays") return this.callHelper(helper, tool, {});
    if (tool === "desktop_list_processes") return this.callHelper(helper, tool, {});
    if (tool === "desktop_list_apps") return { apps: await this.callHelper(helper, tool, {}) };
    if (tool === "desktop_launch" && "appId" in args) {
      const entry = async () => (await this.callHelper(helper, "desktop_list_apps", {})).find(app => app.appId === args.appId);
      const app = await entry();
      requireLaunchable(app);
      const apps = this.mcp.id === "macos" ? "installed apps" : "Start-menu apps";
      if (!app?.image || !app.name) throw new DeviceControlRefusal("not-found", `List ${apps} and choose an available app by its returned ID.`);
      const target = { kind: "app", name: app.name, image: app.image } as const;
      await this.allow(helper, target);
      await this.confirm(helper, {
        sessionId: this.id, ...originFields(this.options.origin), surface: "desktop", target,
        verb: tool, requiresTypedPhrase: false,
      }, undefined, undefined, waiting);
      const current = await entry();
      requireLaunchable(current);
      if (app.name !== current?.name || app.image !== current?.image) {
        throw new DeviceControlRefusal("app-changed", `The app changed after you confirmed. List ${apps} and ask Chat to try again.`);
      }
      await this.verifyPolicy();
      return this.callHelper(helper, tool, { appId: app.appId }, app.image);
    }
    if (!("windowId" in args) || typeof args.windowId !== "string") throw stale();
    const { windowId } = args;
    const window = (await this.callHelper(helper, "desktop_list_windows", {})).find(window => window.id === windowId);
    this.ensureActive();
    const restoring = tool === "desktop_window" && "action" in args && args.action === "restore";
    if (!window || !(window.available || (restoring && window.restorable)) || window.elevated || !window.processImage) {
      throw new DeviceControlRefusal("window-unavailable", "This window is unavailable for desktop control. List windows and choose an available target.");
    }
    const target = {
      kind: "app", image: window.processImage,
      name: window.appName || (this.mcp.id === "macos" ? window.processImage : win32.parse(window.processImage).name),
    } as const;
    const key = "key" in args ? args.key : undefined;
    const editingKey = key === "Delete" || key === "Backspace";
    if (editingKey && isFileManager(target, this.mcp.id)) {
      throw new DeviceControlRefusal("not-allowed", `Use Delete and Backspace yourself in ${fileManager(this.mcp.id)}.`);
    }
    await this.allow(helper, target, window);
    this.ensureActive();
    if (tool === "desktop_window" && "action" in args) {
      const { action, x, y, width, height } = args as DesktopToolArgs["desktop_window"];
      const operation = { windowId, action, x, y, width, height };
      const subject = window.available && window.title ? window.title : target.name;
      const name = action === "set-bounds"
        ? `Move or resize ${subject} to (${x}, ${y}), ${width} × ${height}`
        : `${action[0]!.toUpperCase()}${action.slice(1)} ${subject}`;
      await this.confirm(helper, {
        sessionId: this.id, ...originFields(this.options.origin), surface: "desktop", target,
        verb: "desktop_invoke", name, requiresTypedPhrase: action === "close",
        ...(action === "close" && { typedPhrase: "CLOSE WINDOW" }),
      }, undefined, undefined, waiting, operation);
      const current = (await this.callHelper(helper, "desktop_list_windows", {})).find(window => window.id === windowId);
      if (!current || !(current.available || (restoring && current.restorable)) || current.elevated ||
          current.processImage !== window.processImage || current.title !== window.title) throw changed();
      await this.verifyPolicy();
      this.snapshot = undefined;
      return this.callHelper(helper, tool, operation, target.image);
    }
    if (tool === "desktop_capture") return this.capture(helper, args as DesktopToolArgs["desktop_capture"], target, waiting, attach);
    if (tool === "desktop_batch" || tool === "desktop_file_dialog") {
      this.snapshot = undefined;
      if (tool === "desktop_file_dialog") return this.callHelper(helper, tool, { windowId });
      const result = await this.callHelper(helper, tool, args as DesktopToolArgs["desktop_batch"]);
      if (!result.snapshot) return result;
      this.snapshot = result.snapshot;
      const { elements, ...snapshot } = result.snapshot;
      return { ...result, snapshot: { ...snapshot, elements: elements.map(publicDesktopElement) } };
    }
    if (tool === "desktop_shortcut" || tool === "desktop_clipboard") {
      const request = args as DesktopToolArgs["desktop_shortcut" | "desktop_clipboard"];
      const replacement = tool === "desktop_clipboard" && request.action === "write";
      const names = { find: "Find", "select-all": "Select all", read: "Read clipboard text", write: "Replace clipboard text" };
      await this.confirm(helper, {
        sessionId: this.id, ...originFields(this.options.origin), surface: "desktop", target,
        verb: "desktop_invoke", name: names[request.action], requiresTypedPhrase: replacement,
        ...(replacement && { typedPhrase: "REPLACE CLIPBOARD", text: "text" in request ? request.text : undefined }),
      }, undefined, undefined, waiting, undefined, { tool, action: request.action });
      const current = (await this.callHelper(helper, "desktop_list_windows", {})).find(window => window.id === windowId);
      if (!current?.available || current.elevated || current.processImage !== window.processImage || current.title !== window.title) throw changed();
      await this.verifyPolicy();
      this.snapshot = undefined;
      await this.callHelper(helper, "desktop_snapshot", { windowId });
      return tool === "desktop_shortcut"
        ? this.callHelper(helper, tool, request as DesktopToolArgs["desktop_shortcut"], target.image)
        : this.callHelper(helper, tool, request as DesktopToolArgs["desktop_clipboard"], target.image);
    }
    if (tool === "desktop_read") {
      const { source, parentElementId } = args as DesktopToolArgs["desktop_read"];
      if (parentElementId !== undefined) this.requireReadElement(windowId, parentElementId);
      if (source === "ocr") await this.prepareCapture(helper, windowId);
      else this.snapshot = undefined;
      const result = await this.callHelper(helper, tool, { windowId, source, parentElementId });
      return { source: result.source, text: result.text, truncated: result.truncated };
    }
    if (tool === "desktop_read_table" && "elementId" in args && typeof args.elementId === "number") {
      this.requireReadElement(windowId, args.elementId);
      this.snapshot = undefined;
      const { rows, truncated } = await this.callHelper(helper, tool, { windowId, elementId: args.elementId });
      return { rows, truncated };
    }
    if (tool === "desktop_snapshot" || tool === "desktop_find" || tool === "desktop_wait") {
      this.snapshot = undefined;
      // The public tool schema has already checked the arguments for this branch.
      const query = args as DesktopToolArgs["desktop_snapshot" | "desktop_find" | "desktop_wait"];
      const snapshot = this.snapshot = await this.callHelper(helper, tool, query);
      const { elements, diff, ...metadata } = snapshot;
      if (diff) return {
        ...metadata,
        diff: { ...diff, patches: diff.patches.map(({ index, element }) => ({ index, element: publicDesktopElement(element) })) },
      };
      return { ...metadata, elements: elements.map(publicDesktopElement) };
    }
    const navigationKey = key !== undefined && navigationKeys.has(key);
    const keySnapshot = navigationKey || key === "Enter" || key === "Space" || editingKey
      ? await this.callHelper(helper, "desktop_snapshot", { windowId }) : undefined;
    const focused = keySnapshot && unique(keySnapshot.elements.filter(candidate => candidate.states.focused));
    if (navigationKey) requireElement(focused, this.mcp.name);
    const confirmsKey = key === "Enter" || key === "Space" || editingKey ||
      (navigationKey && !!focused && statefulRoles.has(focused.role));
    const scrollElementId = tool === "desktop_scroll" && "elementId" in args ? args.elementId : undefined;
    let scrollElement: DesktopElement | undefined;
    if (tool === "desktop_scroll" && "direction" in args) {
      if (!this.snapshot || this.snapshot.windowId !== windowId) throw stale();
      scrollElement = scrollElementId === undefined ? undefined
        : requireElement(this.snapshot.elements.find(node => node.id === scrollElementId), this.mcp.name);
      const root = this.snapshot.elements.find(node => node.role === "window" && node.parentId === undefined);
      const scrollTarget = scrollElement ?? root;
      const horizontal = args.direction === "left" || args.direction === "right";
      const usesScrollPattern = this.mcp.id === "windows" &&
        (horizontal ? scrollTarget?.states.scrollHorizontal : scrollTarget?.states.scrollVertical);
      const bounds = scrollElement?.bounds ?? window.bounds;
      const x = (bounds.left + bounds.right) / 2;
      const y = (bounds.top + bounds.bottom) / 2;
      if (!usesScrollPattern && this.snapshot.elements.some(node => {
        if (!statefulRoles.has(node.role)) return false;
        const { left, top, right, bottom } = node.bounds;
        return node.id === scrollElementId || (left <= x && x < right && top <= y && y < bottom);
      })) {
        throw new DeviceControlRefusal("not-allowed", "Scroll this control yourself, or choose a scrollable container.");
      }
    }
    if (this.options.origin.kind === "gateway" &&
        (tool === "desktop_focus" || tool === "desktop_scroll" || (tool === "desktop_key" && !confirmsKey))) {
      await this.confirm(helper, {
        sessionId: this.id, ...originFields(this.options.origin), surface: "desktop", target, verb: tool,
        key, role: scrollElement?.role, name: "direction" in args ? `Scroll ${args.direction}` : scrollElement?.name,
        requiresTypedPhrase: false,
      }, undefined, undefined, waiting);
    }
    if (tool === "desktop_focus") return this.callHelper(helper, tool, { windowId });

    const snapshot = keySnapshot ?? this.snapshot;
    if (!snapshot || snapshot.windowId !== windowId) throw stale();
    if (tool === "desktop_invoke" || tool === "desktop_select" || tool === "desktop_type" || (tool === "desktop_key" && confirmsKey)) {
      const element = requireElement("elementId" in args
        ? snapshot.elements.find(candidate => candidate.id === args.elementId)
        : unique(snapshot.elements.filter(candidate => candidate.states.focused)), this.mcp.name);
      const text = "text" in args ? args.text : undefined;
      const clearFirst = tool === "desktop_type" && "clearFirst" in args ? args.clearFirst : undefined;
      if (tool === "desktop_select" && isFileManager(target, this.mcp.id)) {
        throw new DeviceControlRefusal("selection-unsupported", "Select file manager items yourself.");
      }
      if (tool === "desktop_type" && (isFileManager(target, this.mcp.id) || /\p{Cc}/u.test(text ?? ""))) {
        throw new DeviceControlRefusal("not-allowed", `Enter this text yourself. ${this.mcp.name} accepts plain text in supported app fields.`);
      }
      const full = confirmsKey ? snapshot : await this.callHelper(helper, "desktop_snapshot", { windowId });
      const outlined = requireElement(unique(full.elements.filter(candidate => sameElement(element, candidate))), this.mcp.name);
      const phraseFor = (candidate: DesktopElement, state: DesktopSnapshot) =>
        desktopActionPhrase(target, candidate, key, this.mcp.id, state,
          state.elements.find(node => node.role === "window" && node.parentId === undefined)?.name ?? window.title);
      const phrase = phraseFor(outlined, full);
      const defaults = (state: DesktopSnapshot) => state.elements.filter(node => node.states.default && node.states.enabled);
      const defaultButtons = key === "Enter" ? defaults(full) : [];
      await this.confirm(helper, {
        sessionId: this.id, ...originFields(this.options.origin), surface: "desktop", target,
        verb: tool === "desktop_select" ? "desktop_invoke" : tool, role: element.role,
        name: tool === "desktop_select" ? `Select ${element.name || element.role}` :
          clearFirst ? `${element.name || element.role} (replace existing text)` : element.name,
        fileName: element.fileName, fileType: element.itemType,
        text, key, requiresTypedPhrase: phrase !== undefined, typedPhrase: phrase,
      }, full, outlined, waiting, undefined, tool === "desktop_select" ? { tool } : undefined);
      const fresh = await this.refreshConfirmedTarget(helper, windowId);
      const match = unique(fresh.elements.filter(candidate => sameElement(element, candidate)));
      if (!match || match.secure || !match.states.enabled ||
          (confirmsKey && unique(fresh.elements.filter(candidate => candidate.states.focused))?.id !== match.id)) throw changed();
      const freshDefaults = key === "Enter" ? defaults(fresh) : [];
      if (freshDefaults.length !== defaultButtons.length ||
          defaultButtons.some((button, index) => !sameElement(button, freshDefaults[index]!))) throw changed();
      try {
        if (phraseFor(match, fresh) !== phrase) throw changed();
      } catch {
        throw changed();
      }
      await this.verifyPolicy();
      this.snapshot = undefined;
      try {
        if (tool === "desktop_key" && key) return await this.callHelper(helper, tool, {
          windowId, key, ...(navigationKey ? { confirmedElementId: match.id } : {}),
        });
        if (tool === "desktop_type" && text !== undefined) {
          return await this.callHelper(helper, tool, { windowId, elementId: match.id, text, clearFirst });
        }
        if (tool === "desktop_select") return await this.callHelper(helper, tool, { windowId, elementId: match.id });
        return await this.callHelper(helper, "desktop_invoke", { windowId, elementId: match.id });
      } catch (error) {
        if (error instanceof DeviceControlRefusal && ["stale-element", "not-found", "secure-field"].includes(error.code)) throw changed();
        throw error;
      }
    }
    this.snapshot = undefined;
    if (tool === "desktop_scroll" && "direction" in args) {
      return this.callHelper(helper, tool, { windowId, direction: args.direction, elementId: scrollElementId });
    }
    if (tool === "desktop_key" && key) return this.callHelper(helper, tool, { windowId, key });
    throw stale();
  }

  private requireReadElement(windowId: string, elementId: number): void {
    const element = this.snapshot?.windowId === windowId
      && this.snapshot.elements.find(candidate => candidate.id === elementId);
    if (!element || element.secure) throw stale();
  }

  private async refreshConfirmedTarget(helper: DesktopHelper & PermissionHelper, windowId: string): Promise<DesktopSnapshot> {
    this.snapshot = undefined;
    try {
      await this.callHelper(helper, "desktop_focus", { windowId });
      this.ensureActive();
      const fresh = await this.callHelper(helper, "desktop_snapshot", { windowId });
      if (fresh.windowId !== windowId) throw changed();
      return fresh;
    } catch (error) {
      this.ensureActive();
      if (error instanceof DeviceControlRefusal && error.code === "accessibility-denied") throw error;
      if (error instanceof DeviceControlRefusal && error.code === "focus-failed") {
        throw new DeviceControlRefusal("focus-failed", this.mcp.id === "macos"
          ? "macOS MCP could not bring the window forward. Bring the target forward yourself, then ask Chat to try again."
          : "Windows kept another window in front. Bring the target forward yourself, then ask Chat to try again.");
      }
      throw changed();
    }
  }

  private async audit(event: string, outcome: string, details: Record<string, unknown> = {}): Promise<void> {
    try {
      await this.options.audit({
        id: randomUUID(), timestamp: new Date(this.clock.now()).toISOString(), source: "device-control",
        type: `device-control.${event}`,
        details: { sessionId: this.id, mcpId: this.mcp.id, scope: "This device", surface: "desktop", outcome, ...details },
      });
    } catch {
      throw new DeviceControlRefusal("audit", "Desktop activity could not be saved to the audit log. Check app data folder permissions and free space, then try again.");
    }
  }
}
