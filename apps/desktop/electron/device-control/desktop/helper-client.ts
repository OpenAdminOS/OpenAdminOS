import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import { join } from "node:path";
import { DeviceControlRefusal } from "../refusal.js";
import {
  DESKTOP_EVENT_METHOD, DESKTOP_PROTOCOL_VERSION, DESKTOP_TOOLS,
  type DesktopEvent, type DesktopHello, type DesktopToolArgs, type DesktopToolDefinition, type DesktopToolResults,
} from "./protocol.js";

const EXE = "oaos-windows-mcp.exe";
const STOP_TIMEOUT = 2000;
const RESPONSE_CHAR_LIMIT = 24 * 1024 * 1024;
const REQUEST_BYTE_LIMIT = 64 * 1024;

export interface HelperOptions {
  isPackaged: boolean;
  appPath: string;
  blockedApps: readonly string[];
}

interface HelperEnvironment {
  platform?: NodeJS.Platform;
  resourcesPath?: string;
  spawn?: (file: string) => ChildProcessWithoutNullStreams;
  timeoutMs?: number;
  captureTimeoutMs?: number;
}

const missing = () => new DeviceControlRefusal(
  "helper-missing", "The Windows MCP desktop helper is missing from this install. Reinstall OpenAdminOS.",
);
const crashed = () => new DeviceControlRefusal(
  "helper-crashed", "The Windows MCP desktop helper stopped unexpectedly. Start a new desktop control session.",
);
const stopped = () => new DeviceControlRefusal(
  "helper-stopped", "The desktop control session has ended. Start a new session to use Windows MCP.",
);
const badProtocol = () => new DeviceControlRefusal(
  "helper-protocol", "The Windows MCP desktop helper returned an incompatible response. Reinstall OpenAdminOS.",
);

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

function readEvent(value: unknown): DesktopEvent | undefined {
  const event = record(value);
  switch (event?.type) {
    case "real-input":
      if (event.device === "keyboard" || event.device === "mouse") return { type: event.type, device: event.device };
      break;
    case "session-locked":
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

export function desktopHelperPath(options: Pick<HelperOptions, "isPackaged" | "appPath">, resourcesPath = process.resourcesPath): string {
  return options.isPackaged
    ? join(resourcesPath, "native", "windows-mcp", EXE)
    : join(options.appPath, "electron", "native", "windows-mcp", EXE);
}

export class WindowsMcpHelperClient extends EventEmitter<{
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
  #tools: readonly DesktopToolDefinition[] = [];

  private constructor(
    private readonly child: ChildProcessWithoutNullStreams,
    private readonly environment: HelperEnvironment,
  ) {
    super();
    this.#exit = new Promise((resolve) => child.once("close", () => {
      this.#fail(crashed());
      resolve();
    }));
    child.on("error", (error: NodeJS.ErrnoException) => {
      this.#fail(error.code === "ENOENT" ? missing() : crashed());
    });
    child.stdin.on("error", () => this.#fail(crashed()));
    child.stdout.on("error", () => this.#fail(crashed()));
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => this.#accept(chunk));
    // Keep diagnostics off stdout and out of Chat. Drain to avoid stalling the child.
    child.stderr.resume();
  }

  get tools(): readonly DesktopToolDefinition[] { return this.#tools; }

  static async start(options: HelperOptions, environment: HelperEnvironment = {}): Promise<WindowsMcpHelperClient> {
    if ((environment.platform ?? process.platform) !== "win32") {
      throw new DeviceControlRefusal("unsupported-platform", "Windows MCP desktop control requires Windows.");
    }

    const file = desktopHelperPath(options, environment.resourcesPath);
    const start = environment.spawn ?? ((path: string) => spawn(path, [], {
      stdio: ["pipe", "pipe", "pipe"], windowsHide: true,
    }));
    let child: ChildProcessWithoutNullStreams;
    try {
      child = start(file);
    } catch (error) {
      throw (error as NodeJS.ErrnoException).code === "ENOENT" ? missing() : crashed();
    }
    const helper = new WindowsMcpHelperClient(child, environment);

    try {
      const hello: DesktopHello = {
        oaos: "hello", nonce: helper.#nonce, blockedApps: [...options.blockedApps], parentPid: process.pid,
      };
      helper.#write(hello);
      const initialized = record(await helper.#request("initialize", {
        protocolVersion: DESKTOP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: "OpenAdminOS", version: "1" },
      }));
      if (initialized?.protocolVersion !== DESKTOP_PROTOCOL_VERSION || !record(initialized.capabilities)) throw badProtocol();
      helper.#notify("notifications/initialized");
      const list = record(await helper.#request("tools/list"));
      if (!Array.isArray(list?.tools) || list.tools.length !== DESKTOP_TOOLS.length) throw badProtocol();
      const names = new Set(list.tools.map((value: unknown) => {
        const tool = record(value);
        if (!tool || typeof tool.name !== "string" || typeof tool.description !== "string" || !record(tool.inputSchema)) {
          throw badProtocol();
        }
        return tool.name;
      }));
      if (!DESKTOP_TOOLS.every((name) => names.has(name))) throw badProtocol();
      helper.#tools = list.tools as DesktopToolDefinition[];
      return helper;
    } catch (error) {
      await helper.stop();
      throw error;
    }
  }

  async call<K extends keyof DesktopToolArgs>(tool: K, args: DesktopToolArgs[K], expectedImage?: string): Promise<DesktopToolResults[K]> {
    const timeout = tool === "desktop_capture" ? this.environment.captureTimeoutMs ?? 15_000 : this.environment.timeoutMs ?? 10_000;
    const result = record(await this.#request("tools/call", {
      name: tool, arguments: args, _meta: { oaosNonce: this.#nonce, expectedImage },
    }, timeout));
    const data = record(result?.structuredContent);
    if (!data) throw badProtocol();
    if (tool === "desktop_list_windows" || tool === "desktop_list_apps") {
      const items = data[tool === "desktop_list_windows" ? "windows" : "apps"];
      if (!Array.isArray(items)) throw badProtocol();
      return items as DesktopToolResults[K];
    }
    return data as unknown as DesktopToolResults[K];
  }

  async reviewPending(pending: boolean): Promise<void> {
    const result = record(await this.#request("oaos/review-pending", { pending, _meta: { oaosNonce: this.#nonce } }));
    if (result?.ok !== true) throw badProtocol();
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
    this.#fail(stopped());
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
          "helper-timeout", "The Windows MCP desktop helper did not respond in time. Check the target window and start a new session.",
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
        pending.reject(typeof code === "string" && typeof description === "string" ? new DeviceControlRefusal(code, description) : badProtocol());
      } else {
        pending.resolve(message.result);
      }
    }
    if (this.#partial.length > RESPONSE_CHAR_LIMIT) this.#protocolFailed();
  }

  #protocolFailed(): void {
    this.#fail(badProtocol());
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
