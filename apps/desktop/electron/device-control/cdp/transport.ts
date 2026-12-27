import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";
import { isSignIn, secureUrl } from "../portals.js";
import { DeviceControlRefusal } from "../refusal.js";

export interface CdpEvent {
  method: string;
  params: Record<string, unknown>;
  sessionId?: string;
}

export interface CdpTransport {
  windowBounds?(): Electron.Rectangle;
  onWindowBoundsChanged?(listener: () => void): () => void;
  send<T = unknown>(method: string, params?: Record<string, unknown>, sessionId?: string): Promise<T>;
  onEvent(listener: (event: CdpEvent) => void): () => void;
  close(): Promise<void>;
}

const METHODS = new Set([
  "Page.enable", "Page.getFrameTree", "Page.navigate", "Page.captureScreenshot",
  "Page.setInterceptFileChooserDialog", "Page.handleJavaScriptDialog",
  "DOM.getNodeForLocation",
  "DOM.describeNode", "DOM.getBoxModel", "DOM.scrollIntoViewIfNeeded", "DOM.focus",
  "Overlay.enable", "Overlay.highlightNode", "Overlay.hideHighlight", "DOM.enable",
  "Accessibility.getFullAXTree", "Input.dispatchMouseEvent", "Input.dispatchKeyEvent", "Input.insertText",
  "Fetch.enable", "Fetch.continueRequest", "Fetch.failRequest",
  "Target.getTargets", "Target.setAutoAttach", "Target.attachToTarget", "Target.closeTarget",
  "Runtime.runIfWaitingForDebugger",
]);

export function assertAllowedMethod(method: string, params: Record<string, unknown> = {}): void {
  // Browser-domain exceptions can only tighten browser permissions.
  const denyDownloads = method === "Browser.setDownloadBehavior" && params.behavior === "deny";
  const denyPermission = method === "Browser.setPermission" && params.setting === "denied";
  // Request continuation must preserve all original request fields.
  const unchangedRequest = method !== "Fetch.continueRequest" || Object.keys(params).every((key) => key === "requestId");
  // Network is enabled only to observe WebSocket creation.
  const subscribeNetwork = method === "Network.enable" && Object.keys(params).length === 0;
  // DOM mutation is limited to cancelling file input. It cannot provide a local file.
  const cancelFiles = method === "DOM.setFileInputFiles" && Array.isArray(params.files) && params.files.length === 0;
  if ((!METHODS.has(method) || !unchangedRequest) && !denyDownloads && !denyPermission && !cancelFiles && !subscribeNetwork) {
    throw new DeviceControlRefusal("cdp-method", "This browser command is unavailable. Use a portal tool instead.");
  }
}

function browserClosed() {
  return new DeviceControlRefusal("browser-closed", "The managed browser disconnected. Re-open the portal.");
}

function browserCommandFailed() {
  return new DeviceControlRefusal("browser-command", "The managed browser could not complete the command. Refresh the portal snapshot or re-open the portal.");
}

const MAX_FRAME_BYTES = 32 * 1024 * 1024;
const COMMAND_TIMEOUT_MS = 15_000;

export class NulFrames {
  private parts: Buffer[] = [];
  private size = 0;

  push(chunk: Buffer, frame: (text: string) => void): void {
    let start = 0;
    while (start < chunk.length) {
      const end = chunk.indexOf(0, start);
      const part = chunk.subarray(start, end === -1 ? chunk.length : end);
      this.size += part.length;
      if (this.size > MAX_FRAME_BYTES) throw browserCommandFailed();
      if (part.length) this.parts.push(part);
      if (end === -1) return;
      const message = Buffer.concat(this.parts, this.size).toString("utf8");
      this.parts = [];
      this.size = 0;
      if (message) frame(message);
      start = end + 1;
    }
  }
}

function eventParams(method: string, params: Record<string, unknown>): Record<string, unknown> | undefined {
  if (method.startsWith("Network.")) {
    if (method !== "Network.webSocketCreated" || typeof params.url !== "string") return;
    try { return { url: new URL(params.url).origin }; }
    catch { return; }
  }
  if (method !== "Fetch.requestPaused") return params;
  const request = params.request as Record<string, unknown>;
  const url = typeof request.url === "string" ? secureUrl(request.url) : undefined;
  const needsBody = url && !isSignIn(url) && request.method !== "GET" && request.method !== "HEAD" && request.method !== "OPTIONS";
  return {
    requestId: params.requestId, frameId: params.frameId, resourceType: params.resourceType,
    request: {
      url: request.url, method: request.method,
      ...(needsBody ? {
        hasPostData: request.hasPostData, postData: request.postData,
        postDataEntries: Array.isArray(request.postDataEntries)
          ? request.postDataEntries.map((entry) => ({ bytes: entry.bytes }))
          : undefined,
      } : {}),
    },
  };
}

export class PipeCdpTransport implements CdpTransport {
  private listeners = new Set<(event: CdpEvent) => void>();
  private pending = new Map<number, (error?: Error, value?: unknown) => void>();
  private sequence = 0;
  private closed = false;

  constructor(private input: Writable, output: Readable, private terminate: () => void) {
    const frames = new NulFrames();
    output.on("data", (chunk: Buffer) => {
      try {
        frames.push(chunk, (frame) => this.receive(frame));
      } catch {
        void this.close();
      }
    });
    output.on("error", () => void this.close());
    output.on("end", () => void this.close());
    input.on("error", () => void this.close());
  }

  private receive(raw: string): void {
    const message = JSON.parse(raw);
    if (typeof message.id === "number") {
      this.pending.get(message.id)?.(message.error ? browserCommandFailed() : undefined, message.result);
    } else if (typeof message.method === "string") {
      const params = eventParams(message.method, message.params ?? {});
      if (params) {
        for (const listener of this.listeners) listener({ method: message.method, params, sessionId: message.sessionId });
      }
    }
  }

  async send<T>(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<T> {
    assertAllowedMethod(method, params);
    if (this.closed) throw browserClosed();
    const id = ++this.sequence;
    return new Promise<T>((resolve, reject) => {
      const finish = (error?: Error, value?: unknown) => {
        if (!this.pending.delete(id)) return;
        clearTimeout(timeout);
        if (error) reject(error);
        else resolve(value as T);
      };
      const timeout = setTimeout(() => finish(browserCommandFailed()), COMMAND_TIMEOUT_MS);
      timeout.unref();
      this.pending.set(id, finish);
      this.input.write(`${JSON.stringify({ id, method, params, sessionId })}\0`, (error) => {
        if (error) finish(browserClosed());
      });
    });
  }

  onEvent(listener: (event: CdpEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    for (const finish of this.pending.values()) finish(browserClosed());
    this.terminate();
    for (const listener of this.listeners) listener({ method: "transport.closed", params: {} });
    this.listeners.clear();
  }
}

function browserCandidates(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): string[] {
  switch (platform) {
    case "win32": {
      const roots = [env.PROGRAMFILES, env["PROGRAMFILES(X86)"], env.LOCALAPPDATA].filter((root): root is string => !!root);
      return ["Microsoft/Edge/Application/msedge.exe", "Google/Chrome/Application/chrome.exe"]
        .flatMap((suffix) => roots.map((root) => join(root, suffix)));
    }
    case "darwin":
      return ["Microsoft Edge", "Google Chrome"].flatMap((name) =>
        ["/Applications", join(env.HOME ?? "/Applications", "Applications")]
          .map((root) => join(root, `${name}.app`, "Contents", "MacOS", name)));
    default:
      return ["microsoft-edge", "microsoft-edge-stable", "google-chrome", "google-chrome-stable"]
        .flatMap((name) => ["/usr/bin", "/usr/local/bin", "/opt/google/chrome"].map((root) => join(root, name)));
  }
}

export async function discoverBrowser(platform = process.platform, env = process.env): Promise<string | undefined> {
  for (const candidate of browserCandidates(platform, env)) {
    if (await access(candidate, constants.X_OK).then(() => true, () => false)) return candidate;
  }
}

export function profileKey(id: string): string {
  if (!/^[a-z0-9][a-z0-9_-]{0,127}$/i.test(id)) {
    throw new DeviceControlRefusal("profile", "The active organization has an invalid profile identifier. Reconnect it and re-open the portal.");
  }
  return id;
}

export async function openPipeBrowser(executable: string | undefined, appDataDir: string, organizationId: string): Promise<PipeCdpTransport> {
  if (!executable) {
    throw new DeviceControlRefusal("no-browser", "No supported browser was found. Install Microsoft Edge or Google Chrome, or use the built-in browser.");
  }
  const profile = join(appDataDir, "device-control", "profiles", profileKey(organizationId));
  await mkdir(profile, { recursive: true, mode: 0o700 });
  const child = spawn(executable, [
    "--remote-debugging-pipe", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check",
    "--disable-extensions", "--disable-sync", "--disable-background-networking", "--app=about:blank",
  ], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  const transport = new PipeCdpTransport(child.stdio[3] as Writable, child.stdio[4] as Readable, () => {
    child.stdio[3]?.destroy();
    child.stdio[4]?.destroy();
    child.kill();
  });
  child.on("error", () => void transport.close());
  child.on("exit", () => void transport.close());
  return transport;
}

export async function openElectronBrowser(organizationId: string, mayNavigate: (url: string, isMainFrame: boolean) => boolean): Promise<CdpTransport> {
  const { BrowserWindow } = await import("electron");
  const window = new BrowserWindow({
    title: "[AI control] Managed portal",
    webPreferences: {
      partition: `persist:device-control-${profileKey(organizationId)}`, sandbox: true,
      nodeIntegration: false, contextIsolation: true, webSecurity: true, devTools: false,
    },
  });
  const contents = window.webContents;
  const debug = contents.debugger;
  const listeners = new Set<(event: CdpEvent) => void>();
  const closed = () => {
    for (const listener of listeners) listener({ method: "transport.closed", params: {} });
    listeners.clear();
  };
  window.on("page-title-updated", (event, title) => {
    event.preventDefault();
    window.setTitle(`[AI control] ${title}`);
  });
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-frame-navigate", (event) => {
    if (!mayNavigate(event.url, event.isMainFrame)) event.preventDefault();
  });
  contents.on("will-redirect", (event) => {
    if (!mayNavigate(event.url, event.isMainFrame)) event.preventDefault();
  });
  contents.session.setPermissionRequestHandler((_contents, _permission, respond) => respond(false));
  contents.session.setPermissionCheckHandler(() => false);
  contents.session.setDevicePermissionHandler(() => false);
  const partition = contents.session;
  const denyDownload = (event: Electron.Event) => event.preventDefault();
  partition.on("will-download", denyDownload);
  contents.once("destroyed", () => {
    partition.removeListener("will-download", denyDownload);
    closed();
  });
  debug.on("detach", closed);
  debug.on("message", (_event, method, params, sessionId) => {
    const event = eventParams(method, params);
    if (event) {
      for (const listener of listeners) listener({ method, params: event, sessionId });
    }
  });
  try {
    // A fresh BrowserWindow needs a committed local document before Page
    // commands can reach its renderer. The write gate is enabled before
    // this blank page can navigate to a portal.
    await contents.loadURL("about:blank");
    debug.attach("1.3");
  } catch {
    window.destroy();
    throw browserCommandFailed();
  }
  return {
    windowBounds: () => window.getBounds(),
    onWindowBoundsChanged(listener) {
      window.on("move", listener);
      window.on("resize", listener);
      return () => {
        window.removeListener("move", listener);
        window.removeListener("resize", listener);
      };
    },
    async send<T>(method: string, params?: Record<string, unknown>, sessionId?: string): Promise<T> {
      assertAllowedMethod(method, params);
      if (!debug.isAttached()) throw browserClosed();
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          debug.sendCommand(method, params, sessionId) as Promise<T>,
          new Promise<never>((_resolve, reject) => {
            timeout = setTimeout(() => reject(browserCommandFailed()), COMMAND_TIMEOUT_MS);
            timeout.unref();
          }),
        ]);
      } catch {
        throw browserCommandFailed();
      } finally {
        clearTimeout(timeout);
      }
    },
    onEvent(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async close() {
      if (!window.isDestroyed()) window.destroy();
    },
  };
}
