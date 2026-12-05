import type { DeviceControlClickConfirmation } from "@openadminos/agent-sdk";
import { randomUUID } from "node:crypto";
import type { AuditLogEventSeed } from "../audit-log.js";
import {
  discoverBrowser, openElectronBrowser, openPipeBrowser, profileKey, type CdpEvent, type CdpTransport,
} from "./cdp/transport.js";
import type { DeviceControlPlatform } from "./policy.js";
import { frameNavigationAllowed, isSignIn, navigationAllowed, PORTALS, secureUrl, type PortalId } from "./portals.js";
import { DeviceControlRefusal } from "./refusal.js";
import { captureScreenshot, pruneScreenshots } from "./screenshots.js";
import { accountDirectoryText, inspectPage, readSnapshot, safeText, type AxNode, type PortalElement, type PortalPage, type SnapshotState } from "./snapshot.js";
import { checkTenant, directoryTenantSignals, portalTenantSignals, tenantRefusal, type PortalOrganization } from "./tenant-check.js";
import { systemClock, WriteGate, type PortalRuns, type SessionClock } from "./write-gate.js";

export const SESSION_IDLE_MS = 10 * 60_000;
export const SESSION_ABSOLUTE_MS = 60 * 60_000;
export const ACTIONS_PER_SECOND = 2;
export const SESSION_ACTION_LIMIT = 300;
export const DESKTOP_SESSION_IDLE_MS = 5 * 60_000;
export const DESKTOP_SESSION_ABSOLUTE_MS = 30 * 60_000;
export const DESKTOP_ACTIONS_PER_SECOND = 1;
export const DESKTOP_SESSION_ACTION_LIMIT = 150;
export { HELD_WRITE_LIMIT } from "./write-gate.js";

export const SIGN_IN_MESSAGE = "Sign in yourself. AI control resumes after sign-in.";

export function assertPortalPath(path: string | undefined): void {
  if (path !== undefined && (!/^\/(?!\/)[^\\?#\s]*$/.test(path) || /%(?:2f|5c|3a)/i.test(path))) {
    throw new DeviceControlRefusal("navigation", "Use a portal-relative path beginning with one slash, without a query or fragment.");
  }
}

export interface SessionApproval {
  sessionId: string;
  organization: PortalOrganization;
  platform: DeviceControlPlatform;
  portals: readonly PortalId[];
  portal: PortalId;
  mode: "read" | "write";
}

export interface ClickPreview {
  sessionId: string;
  portal: PortalId;
  verb: DeviceControlClickConfirmation["verb"];
  role: string;
  name: string;
  url: string;
}

export type SessionStopReason =
  | "idle" | "absolute" | "action-limit" | "tenant-unconfirmed" | "organization-changed"
  | "app-quit" | "browser-closed" | "browser-boundary" | "write-gate" | "start-failed" | "user-input" | "requested" | "stopped-by-admin";

export interface SessionOptions {
  platform: DeviceControlPlatform;
  appDataDir: string;
  organization: PortalOrganization;
  organizationIsActive?: (organization: PortalOrganization) => boolean;
  portals: readonly PortalId[];
  firstPortal: PortalId;
  mode: "read" | "write";
  approveSession?: (request: SessionApproval) => boolean | Promise<boolean>;
  confirmAllInput?: boolean;
  confirmClick?: (preview: ClickPreview) => boolean | Promise<boolean>;
  audit: (event: AuditLogEventSeed) => void | Promise<void>;
  runs?: PortalRuns;
  onSessionChanged?: (session: DeviceControlSession) => void;
  dryRun?: boolean;
  clock?: SessionClock;
  openBrowser?: (organization: PortalOrganization) => Promise<CdpTransport>;
}

const ATTACH_POLICY = {
  autoAttach: true, waitForDebuggerOnStart: true, flatten: true,
  filter: [{ type: "browser", exclude: true }, { type: "tab", exclude: true }, {}],
};
const GATED_CHILD_TYPES = new Set(["iframe", "worker", "shared_worker", "service_worker"]);
const DENIED_PERMISSIONS = [
  "geolocation", "notifications", "camera", "microphone", "midi", "persistent-storage",
  "clipboard-read", "clipboard-write", "background-sync", "payment-handler", "idle-detection",
  "window-management", "local-fonts", "speaker-selection",
];
export function destructiveControlName(value: string) {
  const name = value.normalize("NFKC").replace(/\p{Cf}/gu, "").trim();
  const verb = /^(?:delete|remove|wipe|retire|reset|disable|revoke|sign\s+out|uninstall)\b/i.exec(name)?.[0];
  return verb ? { verb, name } : undefined;
}

function sessionEnded(): DeviceControlRefusal {
  return new DeviceControlRefusal("session-ended", "The portal session ended. Re-open the portal to start another session.");
}

export class DeviceControlSession {
  readonly id = randomUUID();
  readonly clock: SessionClock;
  readonly organization: PortalOrganization;
  readonly portals: readonly PortalId[];
  readonly mode: "read" | "write";
  private currentPortal: PortalId;
  private activePage?: PortalPage;
  private gate?: WriteGate;
  private startAt = 0;
  private idleAt = 0;
  private recent: number[] = [];
  private count = 0;
  private cancelTimer?: () => void;
  private unsubscribe?: () => void;
  private unsubscribeBounds?: () => void;
  private stopping?: Promise<void>;
  private stopped = false;
  private busy = false;
  private targetId?: string;
  private topFrameId?: string;
  private currentUrl = "about:blank";
  private seededUrl?: string;
  private lastSnapshot?: SnapshotState;
  private epoch = 0;
  private backendSignals = new Set<string>();
  private tenantVerified = false;
  private navigationPending = false;
  private auditChain: Promise<void> = Promise.resolve();
  private toolElement?: PortalElement;
  private lastScreenshot?: string;
  private openingPortal = false;
  private childSessions = new Set<string>();
  private stopError?: DeviceControlRefusal;

  private constructor(private options: SessionOptions) {
    this.clock = options.clock ?? systemClock;
    this.organization = structuredClone(options.organization);
    this.portals = [...options.portals];
    this.mode = options.mode;
    this.currentPortal = options.firstPortal;
  }

  get page(): PortalPage {
    if (!this.activePage) throw sessionEnded();
    return this.activePage;
  }

  get hasStopped(): boolean { return this.stopped; }
  get platform(): DeviceControlPlatform { return this.options.platform; }
  get portal(): PortalId { return this.currentPortal; }
  get failure(): DeviceControlRefusal | undefined { return this.stopError; }
  get url(): string { return this.currentUrl; }
  get element(): PortalElement | undefined { return this.toolElement; }
  get screenshotSha256(): string | undefined { return this.lastScreenshot; }

  static async start(options: SessionOptions): Promise<DeviceControlSession> {
    const session = new DeviceControlSession(options);
    profileKey(session.organization.id);
    await session.allowPortal(options.firstPortal);
    session.startAt = session.idleAt = session.clock.now();
    session.scheduleDeadline();
    try {
      session.ensureActive();
      await pruneScreenshots(options.appDataDir, session.clock.now());
      await session.open();
      await session.audit("session-start", "started");
      session.ensureActive();
      options.onSessionChanged?.(session);
      session.unsubscribeBounds = session.page.transport.onWindowBoundsChanged?.(() => {
        if (!session.hasStopped) options.onSessionChanged?.(session);
      });
      return session;
    } catch (error) {
      await session.stop("start-failed");
      if (error instanceof DeviceControlRefusal) throw error;
      throw new DeviceControlRefusal("session-start", "The managed portal session could not start. Check the browser installation and app data folder, then re-open the portal.");
    }
  }

  get startedAt(): string { return new Date(this.startAt).toISOString(); }
  get windowBounds(): Electron.Rectangle | undefined { return this.activePage?.transport.windowBounds?.(); }

  private async allowPortal(portal: PortalId): Promise<void> {
    await this.audit("session-approval", "requested", { portal });
    if (!this.options.approveSession) {
      await this.audit("session-approval", "unavailable", { portal });
      throw new DeviceControlRefusal("allow-unavailable", "Allow card not available. Re-open the portal when session approval is available.");
    }
    const approved = await Promise.resolve().then(() => this.options.approveSession!({
      sessionId: this.id, platform: this.platform, organization: structuredClone(this.organization),
      portals: [...this.portals], portal, mode: this.mode,
    })).catch(async (error: unknown) => {
      await this.audit("session-approval", error instanceof DeviceControlRefusal ? error.code : "failed", { portal });
      throw error;
    });
    await this.audit("session-approval", approved ? "allowed" : "denied", { portal });
    if (!approved) {
      throw new DeviceControlRefusal("allow-denied", "The admin did not allow control of this portal.");
    }
  }

  private send<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    return this.page.transport.send<T>(method, params, this.page.sessionId);
  }

  private async open(): Promise<void> {
    const executable = this.options.openBrowser ? undefined : await discoverBrowser();
    const transport = this.options.openBrowser
      ? await this.options.openBrowser(structuredClone(this.organization))
      : executable
        ? await openPipeBrowser(executable, this.options.appDataDir, this.organization.id)
        : await openElectronBrowser(
          this.organization.id,
          (url, isMainFrame) => isMainFrame
            ? navigationAllowed(url, [this.currentPortal])
            : frameNavigationAllowed(url, [this.currentPortal]),
        );
    if (this.stopped) {
      await transport.close();
      throw sessionEnded();
    }
    this.activePage = { transport };
    this.unsubscribe = transport.onEvent((event) => {
      void this.handleEvent(event).catch(() => this.stop("browser-boundary")).catch(() => undefined);
    });

    if (executable) {
      await transport.send("Browser.setDownloadBehavior", { behavior: "deny" });
      for (const name of DENIED_PERMISSIONS) {
        await transport.send("Browser.setPermission", { permission: { name }, setting: "denied" });
      }
      const { targetInfos } = await transport.send<{ targetInfos: { type: string; url: string; targetId: string }[] }>("Target.getTargets");
      const pages = targetInfos.filter((target) => target.type === "page");
      const target = pages[0];
      if (!target || pages.length !== 1 || target.url !== "about:blank") {
        throw new DeviceControlRefusal("browser-target", "The managed browser opened an unexpected page. Close other managed browser windows and re-open the portal.");
      }
      this.targetId = target.targetId;
      this.activePage.sessionId = (await transport.send<{ sessionId: string }>(
        "Target.attachToTarget", { targetId: this.targetId, flatten: true },
      )).sessionId;
      await transport.send("Target.setAutoAttach", ATTACH_POLICY);
    }

    await this.send("Target.setAutoAttach", ATTACH_POLICY);
    await this.send("Page.enable");
    await this.send("Page.setInterceptFileChooserDialog", { enabled: true, cancel: true });
    const tree = await this.send<{ frameTree: { frame: { id: string } } }>("Page.getFrameTree");
    this.topFrameId = tree.frameTree.frame.id;
    this.gate = new WriteGate({
      page: this.page, clock: this.clock, runs: this.options.runs, tenantId: this.organization.tenantId,
      deviceSessionId: this.id, mcpId: this.platform, dryRun: this.options.dryRun, mode: this.mode, portal: () => this.currentPortal,
      topFrameId: () => this.topFrameId,
      signInActive: () => !this.stopped && isSignIn(secureUrl(this.currentUrl)),
      observeTenant: (signals) => {
        if (this.stopped) return false;
        if (checkTenant(this.organization, signals) === "mismatch") {
          void this.stop("tenant-unconfirmed").catch(() => undefined);
          return false;
        }
        for (const signal of signals) this.backendSignals.add(signal);
        return true;
      },
      canWrite: () => this.canWrite(),
      stillMayWrite: async (portal) => {
        if (this.currentPortal !== portal || !this.canWrite()) return false;
        // A held request may itself be blocking document navigation. Use
        // the last verified page only while it is still the current frame.
        const url = await inspectPage(this.page);
        if (this.currentUrl !== url || this.currentPortal !== portal || !this.canWrite()) return false;
        const { nodes } = await this.send<{ nodes: AxNode[] }>("Accessibility.getFullAXTree");
        const current = secureUrl(url);
        return !!current && this.verifyTenant(current, accountDirectoryText(nodes)) && this.canWrite();
      },
      audit: (outcome, url, portal) => this.audit("write-request", outcome, { rawUrl: url?.href, portal }),
      gateFailed: (error) => {
        this.stopError ??= error;
        void this.stop("write-gate").catch(() => undefined);
      },
    });
    await this.gate.enable();
    this.ensureActive();
  }

  private async attachChildTarget(childSessionId: string | undefined): Promise<void> {
    if (!childSessionId || !this.gate || this.stopped) {
      this.stopError ??= new DeviceControlRefusal(
        "write-gate",
        "The write gate could not attach to a portal frame or worker, so the session stopped. Re-open the portal and try again.",
      );
      await this.stop("write-gate");
      return;
    }
    if (this.childSessions.has(childSessionId)) return;
    this.childSessions.add(childSessionId);
    try {
      await this.gate.enableChild(childSessionId);
      await this.page.transport.send("Target.setAutoAttach", ATTACH_POLICY, childSessionId);
      if (this.stopped) return;
      await this.page.transport.send("Runtime.runIfWaitingForDebugger", {}, childSessionId);
    } catch {
      this.childSessions.delete(childSessionId);
      this.gate.detachChild(childSessionId);
      this.stopError ??= new DeviceControlRefusal(
        "write-gate",
        "The write gate could not attach to a portal frame or worker, so the session stopped. Re-open the portal and try again.",
      );
      await this.stop("write-gate");
    }
  }

  private async handleEvent(event: CdpEvent): Promise<void> {
    if (event.method === "transport.closed") {
      if (!this.stopped) await this.stop("browser-closed");
      return;
    }
    if (event.method === "Target.detachedFromTarget") {
      const detachedSessionId = typeof event.params.sessionId === "string" ? event.params.sessionId : undefined;
      if (detachedSessionId === this.page.sessionId) {
        if (!this.stopped) await this.stop("browser-closed");
      } else if (detachedSessionId && this.childSessions.delete(detachedSessionId)) {
        this.gate?.detachChild(detachedSessionId);
      }
      return;
    }
    if (event.method === "Target.attachedToTarget") {
      const target = event.params.targetInfo as { targetId: string; type: string };
      if (target.targetId === this.targetId) return;
      const childSessionId = typeof event.params.sessionId === "string" ? event.params.sessionId : undefined;
      const fromManagedSession =
        event.sessionId === this.page.sessionId ||
        (event.sessionId !== undefined && this.childSessions.has(event.sessionId)) ||
        (this.targetId !== undefined && event.sessionId === undefined);
      if (GATED_CHILD_TYPES.has(target.type) && fromManagedSession) {
        await this.attachChildTarget(childSessionId);
        return;
      }
      await this.page.transport.send("Target.closeTarget", { targetId: target.targetId });
      return;
    }
    if (event.method === "Fetch.requestPaused" || event.method === "Network.webSocketCreated") {
      if (event.sessionId !== this.page.sessionId && (event.sessionId === undefined || !this.childSessions.has(event.sessionId))) {
        return;
      }
      if (!this.gate) throw sessionEnded();
      await this.gate.handle(event);
      return;
    }
    if (event.sessionId !== this.page.sessionId) return;
    if (event.method === "Page.javascriptDialogOpening") {
      await this.send("Page.handleJavaScriptDialog", { accept: false });
    }
    if (event.method === "Page.frameStartedNavigating" && event.params.frameId === this.topFrameId) {
      this.navigationPending = true;
      this.epoch++;
      this.lastSnapshot = undefined;
      this.backendSignals.clear();
      if (!navigationAllowed(String(event.params.url), [this.currentPortal])) {
        await this.stop("browser-boundary");
      }
    }
    if (event.method === "Page.frameNavigated") {
      const frame = event.params.frame as { id: string; parentId?: string; url: string; urlFragment?: string };
      if (!frame.parentId) {
        this.topFrameId = frame.id;
        this.commitUrl(frame.url + (frame.urlFragment ?? ""));
      }
    }
    if (event.method === "Page.navigatedWithinDocument" && event.params.frameId === this.topFrameId) {
      this.commitUrl(String(event.params.url));
    }
  }

  private invalidatePage(): void {
    this.epoch++;
    this.lastSnapshot = undefined;
    this.tenantVerified = false;
    this.backendSignals.clear();
  }

  private commitUrl(url: string): void {
    const wasPending = this.navigationPending;
    this.navigationPending = false;
    this.openingPortal = false;
    if (url !== this.currentUrl || wasPending) {
      this.currentUrl = url;
      if (!wasPending) this.invalidatePage();
      else this.tenantVerified = false;
    }
    if (!navigationAllowed(url, [this.currentPortal])) {
      void this.stop("browser-boundary").catch(() => undefined);
    }
  }

  private canWrite(): boolean {
    return !this.stopped && this.tenantVerified && !this.openingPortal && !isSignIn(secureUrl(this.currentUrl)) &&
      this.clock.now() < Math.min(this.idleAt + SESSION_IDLE_MS, this.startAt + SESSION_ABSOLUTE_MS) &&
      (this.options.organizationIsActive?.(this.organization) ?? true);
  }

  private ensureActive(): void {
    const now = this.clock.now();
    if (!this.stopped) {
      if (now >= this.startAt + SESSION_ABSOLUTE_MS) void this.stop("absolute").catch(() => undefined);
      else if (now >= this.idleAt + SESSION_IDLE_MS) void this.stop("idle").catch(() => undefined);
      else if (this.options.organizationIsActive?.(this.organization) === false) {
        void this.stop("organization-changed").catch(() => undefined);
      }
    }
    if (this.stopped) throw this.stopError ?? sessionEnded();
  }

  private scheduleDeadline(): void {
    this.cancelTimer?.();
    const deadline = Math.min(this.startAt + SESSION_ABSOLUTE_MS, this.idleAt + SESSION_IDLE_MS);
    this.cancelTimer = this.clock.schedule(() => {
      try { this.ensureActive(); } catch { /* The stop path records the expired limit. */ }
    }, Math.max(0, deadline - this.clock.now()));
  }

  async runAction<T>(work: () => Promise<T>): Promise<T> {
    this.ensureActive();
    if (this.busy) throw new DeviceControlRefusal("busy", "A portal tool call is in progress. Wait for it to finish.");
    if (this.count >= SESSION_ACTION_LIMIT) {
      await this.stop("action-limit");
      throw new DeviceControlRefusal("action-limit", "This session reached 300 tool calls. Re-open the portal for a new session.");
    }
    const now = this.clock.now();
    this.recent = this.recent.filter((at) => now - at < 1000);
    if (this.recent.length >= ACTIONS_PER_SECOND) {
      throw new DeviceControlRefusal("rate-limit", "Portal control allows two tool calls per second. Wait a second and try again.");
    }
    this.recent.push(now);
    this.count++;
    this.idleAt = now;
    this.scheduleDeadline();
    this.busy = true;
    this.toolElement = undefined;
    this.lastScreenshot = undefined;
    try {
      const result = await work();
      if (this.stopError) throw this.stopError;
      return result;
    } catch (error) {
      throw this.stopError ?? error;
    } finally {
      this.busy = false;
    }
  }

  async liveUrl(): Promise<URL | undefined> {
    this.ensureActive();
    const url = await inspectPage(this.page);
    this.ensureActive();
    if (!navigationAllowed(url, [this.currentPortal]) && !(this.openingPortal && url === this.currentUrl)) {
      await this.stop("browser-boundary");
      throw new DeviceControlRefusal("navigation", "Navigation was outside the approved portal. Re-open an approved portal.");
    }
    // A canceled navigation may have left the committed document in place.
    if (!this.navigationPending || url !== this.currentUrl) this.commitUrl(url);
    return secureUrl(url);
  }

  async openPortal(portal: PortalId, path?: string): Promise<void> {
    const current = await this.liveUrl();
    if (isSignIn(current)) throw new DeviceControlRefusal("sign-in", SIGN_IN_MESSAGE);
    if (!this.portals.includes(portal)) {
      throw new DeviceControlRefusal("portal-policy", "This portal is outside the approved session. Re-open a portal allowed by policy.");
    }
    const url = PORTALS[portal].startUrl(this.organization.tenantId);
    assertPortalPath(path);
    if (path !== undefined) url.pathname = path;
    if (this.options.confirmAllInput) {
      // The first portal already has Allow. Show the requested destination before sending navigation.
      await this.confirmInput({ verb: "portal_open", url: url.hostname + safeText(url.pathname, 500), role: "page", name: url.hostname });
      await this.requireNotSigningIn();
    }
    if (portal !== this.currentPortal) {
      await this.allowPortal(portal);
      await this.requireNotSigningIn();
      // Retire old requests and review state when moving to a different portal.
      this.openingPortal = true;
      this.invalidatePage();
      await this.gate?.cancelHeldRequests();
      this.ensureActive();
    }
    this.currentPortal = portal;
    this.options.onSessionChanged?.(this);
    this.seededUrl = url.href;
    this.invalidatePage();
    this.navigationPending = true;
    this.openingPortal = true;
    const result = await this.send<{ errorText?: string; isDownload?: boolean }>("Page.navigate", { url: url.href });
    if (result.errorText || result.isDownload) {
      this.navigationPending = false;
      this.openingPortal = false;
      throw new DeviceControlRefusal("navigation", "The portal page could not open. Check the connection and re-open the portal.");
    }
  }

  private verifyTenant(url: URL, accountText: readonly string[]): boolean {
    const urlSignals = portalTenantSignals(url);
    const independent = [...this.backendSignals, ...directoryTenantSignals(accountText)];
    const signals = url.href === this.seededUrl ? independent : [...urlSignals, ...independent];
    return checkTenant(this.organization, urlSignals) !== "mismatch" && checkTenant(this.organization, signals) === "match";
  }

  async snapshot(): Promise<SnapshotState> {
    const url = await this.liveUrl();
    const epoch = this.epoch;
    const raw = url?.href ?? "about:blank";
    if (!url || this.navigationPending) {
      throw new DeviceControlRefusal("page-loading", "The portal is still opening. Wait for it to load, then take a snapshot.");
    }
    const state = await readSnapshot(this.page, raw, isSignIn(url));
    await this.liveUrl();
    if (epoch !== this.epoch || this.navigationPending) {
      throw new DeviceControlRefusal("page-changed", "The portal changed while reading it. Take a new snapshot.");
    }
    if (!isSignIn(url)) {
      if (!this.verifyTenant(url, state.accountText)) {
        await this.stop("tenant-unconfirmed");
        throw tenantRefusal();
      }
      this.tenantVerified = true;
    }
    this.lastSnapshot = state;
    return state;
  }

  async requireNotSigningIn(): Promise<void> {
    if (isSignIn(await this.liveUrl())) throw new DeviceControlRefusal("sign-in", SIGN_IN_MESSAGE);
  }

  async requirePortalPage(): Promise<void> {
    await this.requireNotSigningIn();
    if (!this.tenantVerified || this.navigationPending) await this.snapshot();
  }

  selectedSnapshot(): SnapshotState | undefined {
    return this.lastSnapshot;
  }

  setToolElement(element: PortalElement): void {
    this.toolElement = element;
  }

  async validateInput(expected: SnapshotState): Promise<void> {
    if (isSignIn(await this.liveUrl())) throw new DeviceControlRefusal("sign-in", SIGN_IN_MESSAGE);
    if (this.lastSnapshot !== expected || !this.tenantVerified || this.navigationPending) {
      throw new DeviceControlRefusal("page-changed", "The portal changed. Take a new snapshot before using this element.");
    }
  }

  async confirmDestructive(element: PortalElement, snapshot: SnapshotState, node: AxNode, verb: ClickPreview["verb"]): Promise<void> {
    if (!this.options.confirmAllInput && !destructiveControlName(String(node.name?.value ?? ""))) return;
    await this.confirmElementInput(verb, snapshot, element);
  }

  async confirmGatewayInput(verb: ClickPreview["verb"], snapshot: SnapshotState | undefined, element?: PortalElement, name?: string): Promise<void> {
    if (!this.options.confirmAllInput) return;
    await this.confirmElementInput(verb, snapshot ?? await this.snapshot(), element, name);
  }

  private async confirmElementInput(verb: ClickPreview["verb"], snapshot: SnapshotState, element?: PortalElement, name?: string): Promise<void> {
    const url = secureUrl(snapshot.page.url);
    await this.confirmInput({
      verb, url: url ? url.hostname + safeText(url.pathname, 500) : "",
      role: element?.role ?? "page", name: name ?? element?.name ?? "Portal page",
    }, element);
    await this.validateInput(snapshot);
  }

  private async confirmInput(preview: Omit<ClickPreview, "sessionId" | "portal">, element?: PortalElement): Promise<void> {
    const details = { element, tool: preview.verb };
    await this.audit("click-confirmation", "requested", details);
    const approved = await Promise.resolve().then(() => this.options.confirmClick?.({
      ...preview, sessionId: this.id, portal: this.currentPortal,
    })).catch(async (error: unknown) => {
      await this.audit("click-confirmation", error instanceof DeviceControlRefusal ? error.code : "failed", details);
      throw error;
    });
    await this.audit("click-confirmation", approved ? "confirmed" : "cancelled", details);
    if (approved !== true) {
      throw new DeviceControlRefusal("click-confirmation", "This action needs a click confirmation. Review and approve it in OpenAdminOS before trying again.");
    }
  }

  async screenshot(phase: "before" | "after", snapshot: SnapshotState): Promise<void> {
    const url = await this.liveUrl();
    if (!url || isSignIn(url) || this.navigationPending) return;
    // Check the current tree again before recording the after image.
    const current = phase === "before" ? snapshot : await readSnapshot(this.page, url.href);
    if (!current.screenshotSafe || current.url !== (await this.liveUrl())?.href) return;
    const sha256 = await captureScreenshot(this.page, this.options.appDataDir, this.clock.now());
    this.lastScreenshot = sha256;
    await this.audit("screenshot", phase, { screenshotSha256: sha256, element: this.toolElement, rawUrl: url.href });
  }

  async audit(
    event: string, outcome: string,
    details: { rawUrl?: string; portal?: PortalId; tool?: string; element?: PortalElement; screenshotSha256?: string } = {},
  ): Promise<void> {
    const url = secureUrl(details.rawUrl ?? this.currentUrl);
    const write = this.auditChain.then(() => this.options.audit({
      id: randomUUID(), timestamp: new Date(this.clock.now()).toISOString(), type: `device-control.${event}`,
      source: "device-control", tenantId: this.organization.tenantId,
      details: {
        sessionId: this.id, mcpId: this.options.platform, surface: "portal", portal: details.portal ?? this.currentPortal,
        host: url?.hostname, path: safeText(url?.pathname, 500) || undefined, outcome,
        tool: details.tool, elementRole: details.element?.role,
        elementName: details.element?.secure ? "Secure field" : details.element?.name,
        screenshotSha256: details.screenshotSha256,
      },
    }));
    this.auditChain = write.catch(() => undefined);
    try {
      await write;
    } catch {
      throw new DeviceControlRefusal("audit", "Portal activity could not be saved to the audit log. Check app data folder permissions and free space, then re-open the portal.");
    }
  }

  /** Hook for the future native user-input observer. */
  onRealUserInput(): Promise<void> {
    return this.stop("user-input");
  }

  async stop(reason: SessionStopReason = "requested"): Promise<void> {
    if (this.stopping) return this.stopping;
    this.stopped = true;
    this.cancelTimer?.();
    this.options.onSessionChanged?.(this);
    this.stopping = (async () => {
      try {
        await this.gate?.stop();
      } finally {
        this.unsubscribe?.();
        this.unsubscribeBounds?.();
        try { await this.activePage?.transport.close(); }
        finally { await this.audit("session-stop", reason); }
      }
    })();
    return this.stopping;
  }
}
