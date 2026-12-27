import type { DeviceControlPermissions, ManagedDeviceControlPolicy } from "@openadminos/agent-sdk";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import { join } from "node:path";
import { desktopMcpName, desktopPlatform, type DeviceControlPlatform } from "../policy.js";
import { DeviceControlRefusal } from "../refusal.js";
import {
  DESKTOP_EVENT_METHOD, DESKTOP_PROTOCOL_VERSION, DESKTOP_TOOLS, MACOS_INSPECTION_TOOLS,
  type DesktopBounds, type DesktopEvent, type DesktopHello, type DesktopPickedElement, type DesktopToolArgs, type DesktopToolDefinition, type DesktopToolResults,
} from "./protocol.js";

const STOP_TIMEOUT = 2000;
const RESPONSE_CHAR_LIMIT = 24 * 1024 * 1024;
const REQUEST_BYTE_LIMIT = 64 * 1024;

export interface HelperOptions {
  isPackaged: boolean;
  appPath: string;
  blockedApps: readonly string[];
  platform?: NodeJS.Platform;
}

interface HelperEnvironment {
  platform?: NodeJS.Platform;
  resourcesPath?: string;
  spawn?: (file: string, env: NodeJS.ProcessEnv, args: string[]) => ChildProcessWithoutNullStreams;
  timeoutMs?: number;
  captureTimeoutMs?: number;
}

const missing = (name: string) => new DeviceControlRefusal(
  "helper-missing", `The ${name} desktop helper is missing from this install. Reinstall OpenAdminOS.`,
);
const crashed = (name: string) => new DeviceControlRefusal(
  "helper-crashed", `The ${name} desktop helper stopped unexpectedly. Start a new desktop control session.`,
);
const stopped = (name: string) => new DeviceControlRefusal(
  "helper-stopped", `The desktop control session has ended. Start a new session to use ${name}.`,
);
const badProtocol = (name: string) => new DeviceControlRefusal(
  "helper-protocol", `The ${name} desktop helper returned an incompatible response. Reinstall OpenAdminOS.`,
);

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

function pickBounds(value: unknown): DesktopBounds | undefined {
  const bounds = record(value);
  if (!bounds || ![bounds.left, bounds.top, bounds.right, bounds.bottom].every(Number.isSafeInteger)) return;
  const rect = bounds as unknown as DesktopBounds;
  if (rect.right > rect.left && rect.bottom > rect.top) return rect;
}

function readEvent(value: unknown): DesktopEvent | undefined {
  const event = record(value);
  switch (event?.type) {
    case "real-input":
      if (event.device === "keyboard" || event.device === "mouse") return { type: event.type, device: event.device };
      break;
    case "session-locked":
    case "session-disconnected":
    case "overlay-stop":
      return { type: event.type };
    case "log":
      if (event.level === "error" && typeof event.code === "string" && typeof event.message === "string") {
        return { type: event.type, level: event.level, code: event.code, message: event.message };
      }
      break;
    case "target-closed":
      if (typeof event.windowId === "string" && event.windowId.length <= 80) {
        return { type: event.type, windowId: event.windowId };
      }
      break;
  }
}

function decodePermissions(value: unknown, name: string): DeviceControlPermissions {
  const permissions = record(record(record(value)?._meta)?.oaosPermissions);
  const accessibility = permissions?.accessibility;
  const screenRecording = permissions?.screenRecording;
  if ((accessibility !== "granted" && accessibility !== "denied") ||
      (screenRecording !== "granted" && screenRecording !== "denied" && screenRecording !== "unknown")) {
    throw badProtocol(name);
  }
  return { accessibility, screenRecording };
}

export function desktopHelperPath(options: Pick<HelperOptions, "isPackaged" | "appPath" | "platform">, resourcesPath = process.resourcesPath): string {
  const platform = (options.platform ?? process.platform) === "darwin" ? "macos" : "windows";
  const base = options.isPackaged ? resourcesPath : join(options.appPath, "electron");
  return join(base, "native", `${platform}-mcp`, platform === "macos" ? "oaos-macos-mcp" : "oaos-windows-mcp.exe");
}

export class DesktopMcpHelperClient extends EventEmitter<{
  event: [DesktopEvent];
  closed: [DeviceControlRefusal];
}> {
  readonly #nonce = randomBytes(32).toString("base64url");
  readonly #pending = new Map<number, {
    resolve: (value: unknown) => void;
    reject: (error: DeviceControlRefusal) => void;
    timer: NodeJS.Timeout;
  }>();
  readonly #exit: Promise<void>;
  #nextId = 0;
  #partial = "";
  #failure?: DeviceControlRefusal;
  #stopPromise?: Promise<void>;
  #permissions?: DeviceControlPermissions;
  #tools: readonly DesktopToolDefinition[] = [];

  private constructor(
    private readonly child: ChildProcessWithoutNullStreams,
    private readonly environment: HelperEnvironment,
    private readonly platform: DeviceControlPlatform,
  ) {
    super();
    this.#exit = new Promise((resolve) => child.once("close", () => {
      this.#fail(crashed(this.name));
      resolve();
    }));
    child.on("error", (error: NodeJS.ErrnoException) => {
      this.#fail(error.code === "ENOENT" ? missing(this.name) : crashed(this.name));
    });
    child.stdin.on("error", () => this.#fail(crashed(this.name)));
    child.stdout.on("error", () => this.#fail(crashed(this.name)));
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => this.#accept(chunk));
    // Keep diagnostics off stdout and out of Chat. Drain to avoid stalling the child.
    child.stderr.resume();
  }

  private get name(): string { return desktopMcpName(this.platform); }

  get initialPermissions(): DeviceControlPermissions | undefined { return this.#permissions; }

  get tools(): readonly DesktopToolDefinition[] { return this.#tools; }

  static start(options: HelperOptions, environment: HelperEnvironment = {}): Promise<DesktopMcpHelperClient> {
    return this.#start(options, environment, false);
  }

  static startPicker(
    options: Omit<HelperOptions, "blockedApps" | "platform">,
    policy: ManagedDeviceControlPolicy | undefined,
    environment: HelperEnvironment = {},
  ): Promise<DesktopMcpHelperClient> {
    return this.#start(
      { ...options, platform: "darwin", blockedApps: policy?.blockedApps ?? [] },
      environment,
      policy?.browserElementPicks === true,
    );
  }

  static async #start(options: HelperOptions, environment: HelperEnvironment, allowBrowserPicks: boolean): Promise<DesktopMcpHelperClient> {
    const os = environment.platform ?? options.platform ?? process.platform;
    const platform = desktopPlatform(os);
    if (!platform) {
      throw new DeviceControlRefusal("unsupported-platform", "Desktop control requires Windows or macOS. Use a supported device.");
    }

    const name = desktopMcpName(platform);
    const file = desktopHelperPath({ ...options, platform: os }, environment.resourcesPath);
    const env = { ...process.env };
    for (const key of Object.keys(env)) {
      if (key.toUpperCase() === "OAOS_LIVE_CHECK") delete env[key];
    }
    const start = environment.spawn ?? ((path: string, childEnv: NodeJS.ProcessEnv, args: string[]) => spawn(path, args, {
      stdio: ["pipe", "pipe", "pipe"], windowsHide: true, env: childEnv,
    }));
    let child: ChildProcessWithoutNullStreams;
    try {
      child = start(file, env, ["--host"]);
    } catch (error) {
      throw (error as NodeJS.ErrnoException).code === "ENOENT" ? missing(name) : crashed(name);
    }
    const helper = new DesktopMcpHelperClient(child, environment, platform);

    try {
      const hello: DesktopHello = {
        oaos: "hello", nonce: helper.#nonce, blockedApps: [...options.blockedApps], parentPid: process.pid,
        ...(platform === "macos" && allowBrowserPicks ? { allowBrowserPicks: true } : {}),
      };
      helper.#write(hello);
      const initialized = record(await helper.#request("initialize", {
        protocolVersion: DESKTOP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: "OpenAdminOS", version: "1" },
      }));
      if (initialized?.protocolVersion !== DESKTOP_PROTOCOL_VERSION || !record(initialized.capabilities)) throw badProtocol(name);
      if (platform === "macos") helper.#permissions = decodePermissions(initialized, name);
      helper.#notify("notifications/initialized");
      const list = record(await helper.#request("tools/list"));
      if (!Array.isArray(list?.tools)) throw badProtocol(name);
      const allowed = new Set<string>(platform === "macos" ? [...DESKTOP_TOOLS, ...MACOS_INSPECTION_TOOLS] : DESKTOP_TOOLS);
      const names = new Set(list.tools.map((value: unknown) => {
        const tool = record(value);
        if (!tool || typeof tool.name !== "string" || typeof tool.description !== "string" || !record(tool.inputSchema)) {
          throw badProtocol(name);
        }
        if (!allowed.has(tool.name)) throw badProtocol(name);
        return tool.name;
      }));
      if (names.size !== list.tools.length || !DESKTOP_TOOLS.every((name) => names.has(name))) throw badProtocol(name);
      helper.#tools = list.tools as DesktopToolDefinition[];
      return helper;
    } catch (error) {
      await helper.stop();
      throw error;
    }
  }

  async recheckPermissions(): Promise<DeviceControlPermissions> {
    if (this.platform !== "macos") throw new DeviceControlRefusal("unsupported-platform", "Check these permissions on a Mac.");
    const result = await this.#request("oaos/permissions", { _meta: { oaosNonce: this.#nonce } });
    return decodePermissions(result, this.name);
  }

  async call<K extends keyof DesktopToolArgs>(tool: K, args: DesktopToolArgs[K], expectedImage?: string): Promise<DesktopToolResults[K]> {
    const usesCapture = tool === "desktop_capture" || (tool === "desktop_read" && "source" in args && args.source === "ocr");
    const timeout = usesCapture ? this.environment.captureTimeoutMs ?? 15_000 : this.environment.timeoutMs ?? 10_000;
    const result = record(await this.#request("tools/call", {
      name: tool, arguments: args, _meta: { oaosNonce: this.#nonce, expectedImage },
    }, timeout));
    const data = record(result?.structuredContent);
    if (!data) throw badProtocol(this.name);
    if (tool === "desktop_read") {
      const expected = "source" in args ? args.source ?? "accessibility" : "accessibility";
      if (data.source !== expected || typeof data.text !== "string" || data.text.length > 6_000 ||
          typeof data.truncated !== "boolean") throw badProtocol(this.name);
    }
    if (tool === "desktop_read_table") {
      if (typeof data.truncated !== "boolean" || !Array.isArray(data.rows) || data.rows.length > 12 ||
          data.rows.some(row => !Array.isArray(row) || row.length > 8 ||
            row.some(cell => cell !== null && (typeof cell !== "string" || cell.length > 120)))) throw badProtocol(this.name);
    }
    if ((tool === "desktop_snapshot" || tool === "desktop_find" || tool === "desktop_wait") && !Array.isArray(data.elements)) {
      throw badProtocol(this.name);
    }
    if (tool === "desktop_list_processes") {
      if (!Array.isArray(data.processes) || data.processes.length > 128) throw badProtocol(this.name);
      const processes = data.processes.map(value => {
        const process = record(value);
        if (!process) throw badProtocol(this.name);
        const { pid, image, windowCount } = process;
        if (typeof pid !== "number" || !Number.isSafeInteger(pid) || pid <= 0 ||
            typeof windowCount !== "number" || !Number.isSafeInteger(windowCount) || windowCount < 1 || windowCount > 128 ||
            typeof image !== "string" || image.length === 0 || image.length > 256 || /[\\/]/u.test(image)) {
          throw badProtocol(this.name);
        }
        return { pid, image, windowCount };
      });
      return { processes } as DesktopToolResults[K];
    }
    if (tool === "desktop_shortcut") {
      if (data.ok !== true) throw badProtocol(this.name);
      return { ok: true } as DesktopToolResults[K];
    }
    if (tool === "desktop_batch" || tool === "desktop_file_dialog") {
      const readArgs = args as DesktopToolArgs["desktop_batch" | "desktop_file_dialog"];
      if (data.windowId !== readArgs.windowId) throw badProtocol(this.name);
      const views = "reads" in readArgs ? readArgs.reads : ["dialog"];
      if (views.includes("snapshot")) {
        const snapshot = record(data.snapshot);
        if (snapshot?.windowId !== readArgs.windowId || !Array.isArray(snapshot.elements) ||
            typeof snapshot.truncated !== "boolean") throw badProtocol(this.name);
      }
      if (views.includes("text")) {
        const text = record(data.text);
        if (text?.source !== "accessibility" || typeof text.text !== "string" ||
            text.text.length > 6_000 || typeof text.truncated !== "boolean") throw badProtocol(this.name);
      }
      if (views.includes("dialog")) {
        const dialog = record(data.dialog);
        if (typeof dialog?.present !== "boolean" || typeof dialog.truncated !== "boolean") throw badProtocol(this.name);
      }
      return Object.fromEntries([["windowId", data.windowId], ...views.map(view => [view, data[view]])]) as DesktopToolResults[K];
    }
    if (tool === "desktop_clipboard") {
      if ((args as DesktopToolArgs["desktop_clipboard"]).action === "read") {
        const { text, truncated } = data;
        if (typeof text !== "string" || text.length > 2_000 || typeof truncated !== "boolean") throw badProtocol(this.name);
        return { text, truncated } as DesktopToolResults[K];
      }
      if (data.ok !== true) throw badProtocol(this.name);
      return { ok: true } as DesktopToolResults[K];
    }
    if (tool === "desktop_type" && "clearFirst" in args && args.clearFirst === true && data.replaced !== true) {
      throw new DeviceControlRefusal("replacement-unverified", "The helper did not confirm the replacement text. Check the field before trying again.");
    }
    if (tool === "desktop_list_windows" || tool === "desktop_list_apps") {
      const items = data[tool === "desktop_list_windows" ? "windows" : "apps"];
      if (!Array.isArray(items)) throw badProtocol(this.name);
      return items as DesktopToolResults[K];
    }
    return data as unknown as DesktopToolResults[K];
  }

  async pickElement(timeoutMs = 20_000, signal?: AbortSignal): Promise<DesktopPickedElement | undefined> {
    this.#requireInspector();
    if (signal?.aborted) return;
    const meta = { _meta: { oaosNonce: this.#nonce } };
    const cancel = () => {
      try {
        if (!this.#failure) this.#notify("notifications/oaos/pick-cancel", meta);
      } catch {
        // The helper may have closed before the cancellation was delivered.
      }
    };
    signal?.addEventListener("abort", cancel, { once: true });
    try {
      const result = record(await this.#request("oaos/pick", { timeoutMs, ...meta }, timeoutMs + 4_000));
      if (result?.cancelled === true || signal?.aborted) return;
      const element = record(result?.element);
      const bounds = pickBounds(element?.bounds);
      const windowBounds = pickBounds(element?.windowBounds);
      const point = record(element?.clickPoint);
      const parents = Array.isArray(element?.parents) ? element.parents.map(record) : undefined;
      if (!element || typeof element.windowId !== "string" || typeof element.role !== "string" || typeof element.appName !== "string" ||
          typeof point?.x !== "number" || typeof point.y !== "number" || !Number.isFinite(point.x) || !Number.isFinite(point.y) ||
          !bounds || !windowBounds || !parents || parents.length > 3 ||
          !parents.every(parent => typeof parent?.role === "string" && typeof parent.name === "string")) {
        this.#protocolFailed();
        throw badProtocol(this.name);
      }
      const optionalText = (key: string) => typeof element[key] === "string" ? element[key] as string : undefined;
      const icon = optionalText("appIconPng");
      return {
        windowId: element.windowId, role: element.role, secure: element.secure === true,
        bounds, windowBounds, clickPoint: { x: point.x, y: point.y },
        appName: element.appName, appIconPng: icon && icon.length <= 16_384 && /^[A-Za-z0-9+/]+={0,2}$/.test(icon) ? icon : undefined,
        parents: parents as DesktopPickedElement["parents"],
        name: optionalText("name"), title: optionalText("title"), value: optionalText("value"),
      };
    } finally {
      signal?.removeEventListener("abort", cancel);
    }
  }

  async selectedText(windowId: string): Promise<string | undefined> {
    this.#requireInspector();
    const result = record(await this.#request("tools/call", {
      name: "desktop_get_selection", arguments: { windowId }, _meta: { oaosNonce: this.#nonce },
    }));
    const data = record(result?.structuredContent);
    if (!data || (data.text !== undefined && typeof data.text !== "string")) {
      this.#protocolFailed();
      throw badProtocol(this.name);
    }
    return data.text;
  }

  #requireInspector(): void {
    if (this.platform !== "macos" || !MACOS_INSPECTION_TOOLS.every(name => this.#tools.some(tool => tool.name === name))) {
      throw new DeviceControlRefusal("picker-unavailable", "Build the macOS desktop helper with element picker support, then restart OpenAdminOS.");
    }
  }

  async reviewPending(pending: boolean): Promise<void> {
    const result = record(await this.#request("oaos/review-pending", { pending, _meta: { oaosNonce: this.#nonce } }));
    if (result?.ok !== true) throw badProtocol(this.name);
  }

  overlay(windowId: string): void { this.#notify("notifications/oaos/overlay", { windowId }); }
  clearOverlay(): void { this.#notify("notifications/oaos/overlay-clear"); }

  stop(): Promise<void> {
    if (this.#stopPromise) return this.#stopPromise;
    this.#stopPromise = new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.child.kill("SIGKILL");
        resolve();
      }, STOP_TIMEOUT);
      void this.#exit.then(() => {
        clearTimeout(timer);
        resolve();
      });
    });
    this.#fail(stopped(this.name));
    this.child.stdin.end();
    return this.#stopPromise;
  }

  #notify(method: string, params?: object): void {
    this.#write({ jsonrpc: "2.0", method, params });
  }

  #request(method: string, params?: object, timeout = this.environment.timeoutMs ?? 10_000): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const id = ++this.#nextId;
      const timer = setTimeout(() => {
        const error = new DeviceControlRefusal(
          "helper-timeout", `The ${this.name} desktop helper did not respond in time. Check the target window and start a new session.`,
        );
        this.#fail(error);
        this.child.kill("SIGKILL");
      }, timeout);
      this.#pending.set(id, { resolve, reject, timer });
      try {
        this.#write({ jsonrpc: "2.0", id, method, params });
      } catch (error) {
        clearTimeout(timer);
        this.#pending.delete(id);
        reject(error);
      }
    });
  }

  #write(value: object): void {
    if (this.#failure) throw this.#failure;
    const line = JSON.stringify(value);
    if (Buffer.byteLength(line) > REQUEST_BYTE_LIMIT) {
      throw new DeviceControlRefusal("invalid-arguments", "The desktop helper request is too large. Send less text and try again.");
    }
    this.child.stdin.write(line + "\n");
  }

  #accept(chunk: string): void {
    if (this.#failure) return;
    this.#partial += chunk;
    let newline: number;
    while ((newline = this.#partial.indexOf("\n")) !== -1) {
      if (newline > RESPONSE_CHAR_LIMIT) return this.#protocolFailed();
      const line = this.#partial.slice(0, newline);
      this.#partial = this.#partial.slice(newline + 1);
      let value: unknown;
      try { value = JSON.parse(line); } catch { return this.#protocolFailed(); }
      const message = record(value);
      if (message?.jsonrpc !== "2.0") return this.#protocolFailed();
      if (message.method === DESKTOP_EVENT_METHOD) {
        const event = readEvent(message.params);
        if (event) this.emit("event", event);
        continue;
      }
      if (message.id === null) return this.#protocolFailed();
      const pending = typeof message.id === "number" ? this.#pending.get(message.id) : undefined;
      if (!pending) continue;
      this.#pending.delete(message.id as number);
      clearTimeout(pending.timer);
      const error = record(message.error);
      if (error) {
        const code = record(error.data)?.code;
        const description = error.message;
        pending.reject(typeof code === "string" && typeof description === "string" ? new DeviceControlRefusal(code, description) : badProtocol(this.name));
      } else {
        pending.resolve(message.result);
      }
    }
    if (this.#partial.length > RESPONSE_CHAR_LIMIT) this.#protocolFailed();
  }

  #protocolFailed(): void {
    this.#fail(badProtocol(this.name));
    this.child.kill("SIGKILL");
  }

  #fail(error: DeviceControlRefusal): void {
    if (this.#failure) return;
    this.#failure = error;
    for (const { reject, timer } of this.#pending.values()) {
      clearTimeout(timer);
      reject(error);
    }
    this.#pending.clear();
    this.emit("closed", error);
  }
}
