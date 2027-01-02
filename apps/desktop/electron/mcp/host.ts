import { AsyncLocalStorage } from "node:async_hooks";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js";
import type { FetchLike } from "@modelcontextprotocol/sdk/shared/transport.js";

/**
 * MCP client for remote servers, in the main process. Chat reaches a
 * server only through this host: the renderer never opens a connection,
 * and the external MCP gateway never forwards to it.
 */
export interface McpEndpoint {
  /** Tenant whose session may be reused for this endpoint. */
  partition?: string;
  /** Acquire a fresh bearer credential for each same-origin request. */
  token?: () => Promise<string>;
  /** Verify the active account again immediately before dispatch. */
  assertActive?: () => void;
  /** Cancel requests when the organization switches or disconnects. */
  signal?: AbortSignal;
  id: string;
  name: string;
  url: string;
  /** The tool allowlist from the catalog. Other tools are never listed or called. */
  tools?: readonly string[];
  /**
   * A reference that OpenAdminOS runs itself on this device, calling a
   * public HTTP API at `url`'s host instead of an MCP server. It goes
   * through the same allowlist, authorization and output limits.
   */
  builtin?: BuiltinReference;
}

export interface BuiltinCallResult {
  text: string;
  structured?: unknown;
}

/** A public reference implemented in the app. Its calls use the host's capped, same-origin fetch. */
export interface BuiltinReference {
  serverName: string;
  serverVersion: string;
  tools: readonly McpToolInfo[];
  /** Throws `McpHostError` with a designed message; `sent` false when nothing left the device. */
  call(name: string, args: Record<string, unknown>, fetch: FetchLike, signal: AbortSignal): Promise<BuiltinCallResult>;
}

export interface McpToolInfo {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** Set when the tool cannot be offered to Chat; shown in the Marketplace. */
  unavailable?: string;
}

export const MCP_SCHEMA_UNAVAILABLE =
  "Not offered to Chat: its parameter schema is too large to pass to a model, even without descriptions.";

export interface McpConnectResult {
  serverName?: string;
  serverVersion?: string;
  tools: McpToolInfo[];
  /** Allowlisted tools the server did not list. */
  missingTools: string[];
}

export interface McpCallResult {
  /** The result text, capped at the output limit. */
  text: string;
  truncated: boolean;
  /**
   * The whole result as data: the server's structured content, or its
   * text parsed as JSON. Capped text can cut a JSON result in half, so
   * result items are read from here.
   */
  structured?: unknown;
}

export type McpHostErrorCode = "unreachable" | "timeout" | "server-error" | "tool-error" | "unknown-tool" | "tools-missing" | "redirect" | "revoked" | "not-allowed";

export class McpHostError extends Error {
  /**
   * @param sent Whether the call may have reached the server. False only
   * when the host refused it before dispatch.
   */
  constructor(readonly code: McpHostErrorCode, message: string, readonly sent = true) {
    super(message);
    this.name = "McpHostError";
  }
}

/** Why a server's calls are no longer authorized. */
export type McpRevocation = "disabled" | "uninstalled";

export interface McpHostOptions {
  clientVersion: string;
  connectTimeoutMs?: number;
  callTimeoutMs?: number;
  /** Characters of tool output passed on to Chat. */
  maxOutputChars?: number;
  /** Bytes read from any single HTTP response before it is cut off. */
  maxResponseBytes?: number;
  fetch?: FetchLike;
  /**
   * Reads the server's installed and enabled state, immediately before a
   * call is dispatched. A reason refuses the call and nothing is sent.
   */
  revocation?: (serverId: string) => McpRevocation | undefined | Promise<McpRevocation | undefined>;
  /**
   * Receives the tools a session opened for a call listed, so the stored
   * listing and the Marketplace follow a server that changed its tools
   * since it was installed or last checked.
   */
  listed?: (serverId: string, tools: McpToolInfo[]) => void | Promise<void>;
  /**
   * Whether the IT policy file allows the server. A server it does not
   * allow is never connected to or called.
   */
  allowed?: (serverId: string) => boolean;
}

interface Authorization {
  generation: number;
  /** Aborts calls of this generation still in flight when it is revoked. */
  controller: AbortController;
  /** Why the previous generation was revoked. */
  revoked?: McpRevocation;
}

export const MCP_MAX_TOOLS_PER_SERVER = 32;
const TOOL_NAME = /^[A-Za-z0-9_.-]{1,64}$/;
export const MCP_DESCRIPTION_LIMIT = 600;
export const MCP_SCHEMA_LIMIT = 1_500;

/**
 * Tool descriptions come from the server and are untrusted: control
 * characters are removed, whitespace collapsed and the text capped.
 */
export function cleanMcpDescription(text: unknown): string {
  const flat = String(text ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim();
  return flat.length <= MCP_DESCRIPTION_LIMIT ? flat : `${flat.slice(0, MCP_DESCRIPTION_LIMIT - 3)}...`;
}

/**
 * A schema within the limit is kept. An oversized one keeps its property
 * names, types and required list without descriptions. If that is still
 * too large, the result is undefined and the tool is not offered to Chat.
 */
export function cleanMcpSchema(schema: unknown): Record<string, unknown> | undefined {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) return { type: "object" };
  const record = schema as Record<string, unknown>;
  if (JSON.stringify(record).length <= MCP_SCHEMA_LIMIT) return record;
  const properties = record.properties && typeof record.properties === "object" && !Array.isArray(record.properties)
    ? record.properties as Record<string, unknown>
    : {};
  const typeOf = (value: unknown) => {
    const type = value && typeof value === "object" ? (value as { type?: unknown }).type : undefined;
    return typeof type === "string" || Array.isArray(type) ? { type } : {};
  };
  const reduced: Record<string, unknown> = {
    type: "object",
    properties: Object.fromEntries(Object.entries(properties).map(([name, value]) => {
      const items = value && typeof value === "object" ? (value as { items?: unknown }).items : undefined;
      return [name, { ...typeOf(value), ...(items ? { items: typeOf(items) } : {}) }];
    })),
    ...(Array.isArray(record.required) ? { required: record.required.filter((key) => typeof key === "string") } : {}),
  };
  return JSON.stringify(reduced).length <= MCP_SCHEMA_LIMIT ? reduced : undefined;
}

interface Session {
  /** Absent for a built-in reference. */
  client?: Client;
  builtin?: BuiltinReference;
  tools: McpToolInfo[];
  missingTools: string[];
}

/** Whether the catalog lets OpenAdminOS use this tool of the server. */
export function isAllowedTool(endpoint: Pick<McpEndpoint, "tools">, name: string): boolean {
  return !endpoint.tools || endpoint.tools.includes(name);
}

// A transport serves concurrent calls. Report only the call whose POST actually leaves.
const dispatch = new AsyncLocalStorage<() => void>();

function sessionKey(endpoint: McpEndpoint): string {
  return endpoint.partition ? endpoint.id + "\0" + endpoint.partition : endpoint.id;
}

export class McpHost {
  private readonly sessions = new Map<string, Promise<Session>>();
  /**
   * Sessions opened for a call whose listing has not gone to `listed` yet.
   * The report runs in the call, never inside the session promise, so
   * closing a session never waits on the store that receives it.
   */
  private readonly unreported = new WeakSet<Session>();
  private readonly authorizations = new Map<string, Authorization>();
  private readonly connectTimeoutMs: number;
  private readonly callTimeoutMs: number;
  private readonly maxOutputChars: number;
  private readonly fetch: FetchLike;
  private readonly capped: FetchLike;

  constructor(private readonly options: McpHostOptions) {
    this.connectTimeoutMs = options.connectTimeoutMs ?? 15_000;
    this.callTimeoutMs = options.callTimeoutMs ?? 30_000;
    this.maxOutputChars = options.maxOutputChars ?? 12_000;
    this.capped = cappedFetch(options.fetch ?? fetch, options.maxResponseBytes ?? 2 * 1024 * 1024);
    this.fetch = sameOriginFetch(this.capped);
  }

  /** Open a fresh session and list the server's tools. */
  async connect(endpoint: McpEndpoint): Promise<McpConnectResult> {
    this.requireAllowed(endpoint);
    await this.closeSession(sessionKey(endpoint));
    const session = this.open(endpoint);
    this.sessions.set(sessionKey(endpoint), session);
    try {
      const { client, builtin, tools, missingTools } = await session;
      const info = builtin ? { name: builtin.serverName, version: builtin.serverVersion } : client?.getServerVersion();
      return {
        ...(info?.name ? { serverName: info.name } : {}),
        ...(info?.version ? { serverVersion: info.version } : {}),
        tools,
        missingTools,
      };
    } catch (error) {
      if (this.sessions.get(sessionKey(endpoint)) === session) this.sessions.delete(sessionKey(endpoint));
      throw error;
    }
  }

  /**
   * The server's current authorization generation. A Chat answer records
   * it when its tools are listed; a call from an older generation is
   * refused.
   */
  generation(id: string): number {
    return this.authorization(id).generation;
  }

  /**
   * Turning a server off or uninstalling it revokes the calls of every
   * answer already running: the generation moves on, calls in flight are
   * aborted and the session is closed.
   */
  async revoke(id: string, reason: McpRevocation): Promise<void> {
    const current = this.authorization(id);
    this.authorizations.set(id, { generation: current.generation + 1, controller: new AbortController(), revoked: reason });
    current.controller.abort();
    await this.disconnect(id);
  }

  /**
   * Calls a tool. With `generation`, the call is refused before anything
   * is sent when the server was turned off or uninstalled since then, and
   * the installed and enabled state is read again right before dispatch,
   * also before a closed session is reopened.
   */
  async callTool(
    endpoint: McpEndpoint,
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
    generation?: number,
    onSend?: () => void,
  ): Promise<McpCallResult> {
    if (!isAllowedTool(endpoint, name)) {
      throw new McpHostError("unknown-tool", `OpenAdminOS does not offer ${name} from ${endpoint.name}. Nothing was sent.`, false);
    }
    this.requireAllowed(endpoint);
    await this.authorize(endpoint, generation);
    const session = await this.session(endpoint);
    let unsaved = false;
    if (this.unreported.delete(session)) {
      try {
        await this.options.listed?.(endpoint.id, session.tools);
      } catch (error) {
        // The next call on this session tries again; the call itself is decided by the session below.
        this.unreported.add(session);
        unsaved = true;
        // The detail stays in the local log: this message reaches the model, and a file error can name local paths.
        console.warn(`OpenAdminOS could not store the tool list of ${endpoint.name}:`, error);
      }
    }
    // A server missing any offered tool is skipped whole, also when a session opened for a call finds this.
    if (session.missingTools.length > 0) {
      const missing = session.missingTools.join(", ");
      const them = session.missingTools.length === 1 ? "it" : "them";
      const notSaved = unsaved
        ? "The Marketplace could not record this and still shows the old tool list. "
        : "";
      throw new McpHostError(
        "tools-missing",
        `${endpoint.name} no longer lists ${missing}, which OpenAdminOS offers from it, so Chat skips it. Nothing was sent. ${notSaved}Check its connection in the Marketplace once the server lists ${them} again.`,
        false,
      );
    }
    if (!session.tools.some((tool) => tool.name === name && !tool.unavailable)) {
      throw new McpHostError("unknown-tool", `${endpoint.name} does not list a tool named ${name}.`);
    }
    await this.authorize(endpoint, generation);
    // Nothing awaits between this check and the dispatch below.
    const authorization = this.checkGeneration(endpoint, generation);
    const signals = [authorization.controller.signal, ...(signal ? [signal] : [])];
    if (session.builtin) return this.callBuiltin(endpoint, session.builtin, name, args, signals, authorization, signal);
    let result: Awaited<ReturnType<Client["callTool"]>>;
    try {
      const call = () => session.client!.callTool({ name, arguments: args }, undefined, {
        timeout: this.callTimeoutMs,
        signal: signals.length === 1 ? signals[0]! : AbortSignal.any(signals),
      });
      result = await (onSend ? dispatch.run(onSend, call) : call());
    } catch (error) {
      signal?.throwIfAborted();
      if (authorization.controller.signal.aborted) {
        throw new McpHostError("revoked", `${endpoint.name} was ${this.authorization(endpoint.id).revoked === "uninstalled" ? "uninstalled" : "turned off"} while it answered. Its answer was not used.`);
      }
      // A broken session must not stick: the next call opens a new one.
      if (!isTimeout(error)) await this.closeSession(sessionKey(endpoint));
      throw describeError(error, endpoint, this.callTimeoutMs);
    }
    // Microsoft appends diagnostics outside the Graph JSON, even on a scalar count.
    const raw = resultText(result);
    const text = endpoint.token
      ? raw.replace(/\r?\nrequest-id: [\da-f-]+\r?\nclient-request-id: [\da-f-]+$/i, "").trimEnd()
      : raw;
    if (result.isError === true) {
      const detail = toolErrorDetail(result.structuredContent ?? parseJson(text));
      throw new McpHostError("tool-error", `${endpoint.name} returned an error: ${clip(detail || text || "no detail", 300)}`);
    }
    const graphRead = endpoint.token && name === "microsoft_graph_get";
    const structured = graphRead ? parseJson(text) : result.structuredContent ?? parseJson(text);
    if (graphRead && structured === undefined) {
      throw new McpHostError("tool-error", `${endpoint.name} returned an error: The Graph response was not valid JSON. Retry with a narrower query.`);
    }
    const data = structured !== null && typeof structured === "object" ? { structured } : {};
    if (text.length <= this.maxOutputChars) return { text, truncated: false, ...data };
    return { text: text.slice(0, this.maxOutputChars), truncated: true, ...data };
  }

  private requireAllowed(endpoint: McpEndpoint): void {
    if (this.options.allowed && !this.options.allowed(endpoint.id)) {
      throw new McpHostError("not-allowed", `Your IT department does not allow ${endpoint.name} on this device. Nothing was sent.`, false);
    }
  }

  /** A built-in reference call, with the same deadline, revocation and output cap as a server call. */
  private async callBuiltin(
    endpoint: McpEndpoint,
    builtin: BuiltinReference,
    name: string,
    args: Record<string, unknown>,
    signals: AbortSignal[],
    authorization: Authorization,
    signal: AbortSignal | undefined,
  ): Promise<McpCallResult> {
    const deadline = new AbortController();
    let timedOut = false;
    // A referenced timer cleared in finally: the deadline holds on every Node version.
    const timer = setTimeout(() => {
      timedOut = true;
      deadline.abort();
    }, this.callTimeoutMs);
    let result: BuiltinCallResult;
    try {
      const stop = AbortSignal.any([...signals, deadline.signal]);
      // The call ends at the deadline or a revocation even if a request ignores the signal.
      result = await new Promise<BuiltinCallResult>((resolve, reject) => {
        const abort = () => reject(stop.reason ?? new Error("aborted"));
        if (stop.aborted) return abort();
        stop.addEventListener("abort", abort, { once: true });
        builtin.call(name, args, this.fetch, stop).then(resolve, reject).finally(() => stop.removeEventListener("abort", abort));
      });
    } catch (error) {
      signal?.throwIfAborted();
      if (authorization.controller.signal.aborted) {
        throw new McpHostError("revoked", `${endpoint.name} was ${this.authorization(endpoint.id).revoked === "uninstalled" ? "uninstalled" : "turned off"} while it answered. Its answer was not used.`);
      }
      if (timedOut) {
        const seconds = Math.max(1, Math.round(this.callTimeoutMs / 1000));
        throw new McpHostError("timeout", `${endpoint.name} did not answer within ${seconds} second${seconds === 1 ? "" : "s"}. Retry, or ask a narrower question.`);
      }
      if (error instanceof McpHostError) throw error;
      throw new McpHostError("unreachable", `${endpoint.name} could not be reached at ${new URL(endpoint.url).hostname}. Check the network connection, then retry.`);
    } finally {
      clearTimeout(timer);
    }
    const text = result.text.trim();
    const data = result.structured !== null && typeof result.structured === "object" ? { structured: result.structured } : {};
    if (text.length <= this.maxOutputChars) return { text, truncated: false, ...data };
    return { text: text.slice(0, this.maxOutputChars), truncated: true, ...data };
  }

  private authorization(id: string): Authorization {
    let authorization = this.authorizations.get(id);
    if (!authorization) this.authorizations.set(id, (authorization = { generation: 0, controller: new AbortController() }));
    return authorization;
  }

  private revokedError(endpoint: McpEndpoint, reason: McpRevocation | undefined): McpHostError {
    const what = reason === "uninstalled" ? "uninstalled" : "turned off";
    return new McpHostError("revoked", `${endpoint.name} was ${what} during this answer. Nothing was sent.`, false);
  }

  private checkGeneration(endpoint: McpEndpoint, generation: number | undefined): Authorization {
    const authorization = this.authorization(endpoint.id);
    if (generation !== undefined && authorization.generation !== generation) throw this.revokedError(endpoint, authorization.revoked);
    return authorization;
  }

  private async authorize(endpoint: McpEndpoint, generation: number | undefined): Promise<void> {
    this.checkGeneration(endpoint, generation);
    const reason = await this.options.revocation?.(endpoint.id);
    if (reason) throw this.revokedError(endpoint, reason);
    this.checkGeneration(endpoint, generation);
  }

  async disconnect(id: string): Promise<void> {
    await Promise.all([...this.sessions.keys()].filter(key => key === id || key.startsWith(id + "\0")).map(key => this.closeSession(key)));
  }

  private async closeSession(id: string): Promise<void> {
    const session = this.sessions.get(id);
    if (!session) return;
    this.sessions.delete(id);
    await session.then((open) => open.client?.close(), () => undefined).catch(() => undefined);
  }

  async closeAll(): Promise<void> {
    await Promise.all([...this.sessions.keys()].map((id) => this.closeSession(id)));
  }

  private session(endpoint: McpEndpoint): Promise<Session> {
    const existing = this.sessions.get(sessionKey(endpoint));
    if (existing) return existing;
    const session = this.open(endpoint).then((opened) => {
      this.unreported.add(opened);
      return opened;
    });
    this.sessions.set(sessionKey(endpoint), session);
    session.catch(() => {
      if (this.sessions.get(sessionKey(endpoint)) === session) this.sessions.delete(sessionKey(endpoint));
    });
    return session;
  }

  private async open(endpoint: McpEndpoint): Promise<Session> {
    if (endpoint.builtin) {
      const tools = endpoint.builtin.tools
        .filter((tool) => isAllowedTool(endpoint, tool.name))
        .map((tool) => sanitizeTool(tool))
        .filter((tool): tool is McpToolInfo => tool !== undefined);
      const missingTools = (endpoint.tools ?? []).filter((name) => !tools.some((tool) => tool.name === name));
      return { builtin: endpoint.builtin, tools, missingTools };
    }
    const client = new Client({ name: "OpenAdminOS", version: this.options.clientVersion });
    const transport = new StreamableHTTPClientTransport(new URL(endpoint.url), {
      fetch: endpoint.token ? sameOriginFetch(this.capped, endpoint, this.authorization(endpoint.id).controller.signal) : this.fetch,
      reconnectionOptions: {
        maxRetries: 0,
        initialReconnectionDelay: 1_000,
        maxReconnectionDelay: 1_000,
        reconnectionDelayGrowFactor: 1,
      },
    });
    try {
      await client.connect(transport, { timeout: this.connectTimeoutMs });
      if (!client.getServerCapabilities()?.tools) {
        throw new McpHostError("server-error", `${endpoint.name} connected but offers no tools. Nothing was installed.`);
      }
      const tools: McpToolInfo[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < 4 && tools.length < MCP_MAX_TOOLS_PER_SERVER; page += 1) {
        const listed = await client.listTools(cursor ? { cursor } : undefined, { timeout: this.connectTimeoutMs });
        for (const tool of listed.tools) {
          // Tools outside the allowlist are never kept, so they never reach the Marketplace, Chat or a call.
          if (!isAllowedTool(endpoint, tool.name)) continue;
          const info = sanitizeTool(tool);
          if (info && tools.length < MCP_MAX_TOOLS_PER_SERVER) tools.push(info);
        }
        cursor = listed.nextCursor;
        if (!cursor) break;
      }
      const missingTools = (endpoint.tools ?? []).filter((name) => !tools.some((tool) => tool.name === name));
      // With an allowlist, missing tools are a designed Marketplace state, so the listing is still recorded.
      if (tools.length === 0 && !endpoint.tools) {
        throw new McpHostError("server-error", `${endpoint.name} connected but listed no usable tools.`);
      }
      return { client, tools, missingTools };
    } catch (error) {
      await client.close().catch(() => undefined);
      throw describeError(error, endpoint, this.connectTimeoutMs);
    }
  }
}

function sanitizeTool(tool: { name: string; description?: string; inputSchema: unknown }): McpToolInfo | undefined {
  if (!TOOL_NAME.test(tool.name)) return undefined;
  const inputSchema = cleanMcpSchema(tool.inputSchema);
  return {
    name: tool.name,
    description: cleanMcpDescription(tool.description),
    inputSchema: inputSchema ?? { type: "object" },
    ...(inputSchema ? {} : { unavailable: MCP_SCHEMA_UNAVAILABLE }),
  };
}

function resultText(result: Awaited<ReturnType<Client["callTool"]>>): string {
  const parts: string[] = [];
  const content = Array.isArray(result.content) ? result.content : [];
  for (const item of content as Array<Record<string, unknown>>) {
    if (item.type === "text" && typeof item.text === "string") parts.push(item.text);
    else if (item.type === "resource" && item.resource && typeof (item.resource as { text?: unknown }).text === "string") {
      parts.push((item.resource as { text: string }).text);
    } else if (typeof item.type === "string") parts.push(`[${item.type} content omitted]`);
  }
  if (parts.length === 0 && result.structuredContent !== undefined) parts.push(JSON.stringify(result.structuredContent));
  return parts.join("\n\n").trim();
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** An MCP tool can give a specific structured error alongside generic text. */
function toolErrorDetail(value: unknown): string | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { detail, message, error } = value as { detail?: unknown; message?: unknown; error?: unknown };
  const nested = error && typeof error === "object" ? error as { detail?: unknown; message?: unknown } : undefined;
  return [detail, nested?.detail, nested?.message, message, error]
    .find((entry): entry is string => typeof entry === "string" && Boolean(entry.trim()))?.trim();
}

function isTimeout(error: unknown): boolean {
  return error instanceof McpError && error.code === ErrorCode.RequestTimeout;
}

function describeError(error: unknown, endpoint: McpEndpoint, timeoutMs: number): McpHostError {
  endpoint.assertActive?.();
  if (error instanceof McpHostError) return error;
  const host = new URL(endpoint.url).hostname;
  if (isTimeout(error)) {
    const seconds = Math.max(1, Math.round(timeoutMs / 1000));
    return new McpHostError("timeout", `${endpoint.name} did not answer within ${seconds} second${seconds === 1 ? "" : "s"}. Retry, or ask a narrower question.`);
  }
  const status = (error as { code?: unknown })?.code;
  if (typeof status === "number" && status >= 400 && status < 600) {
    return new McpHostError("server-error", `${endpoint.name} at ${host} answered HTTP ${status}. Retry later.`);
  }
  if (error instanceof McpError) {
    return new McpHostError("server-error", `${endpoint.name} returned a protocol error: ${clip(error.message, 300)}`);
  }
  return new McpHostError("unreachable", `${endpoint.name} could not be reached at ${host}. Check the network connection, then retry.`);
}

function clip(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit)}...`;
}

/**
 * Follows a redirect only within the server's own origin. A redirect to
 * another host would resend the tool params there, so it is refused and
 * never requested.
 */
function sameOriginFetch(base: FetchLike, endpoint?: McpEndpoint, revoked?: AbortSignal): FetchLike {
  return async (url, init) => {
    let target = new URL(url);
    for (let hop = 0; hop <= 3; hop += 1) {
      if (endpoint?.token) {
        if (target.origin !== new URL(endpoint.url).origin) throw new McpHostError("redirect", "Microsoft sign-in cannot be sent to another host.", false);
        const headers = new Headers(init?.headers);
        headers.set("Authorization", "Bearer " + await endpoint.token());
        const signal = AbortSignal.any([init?.signal, endpoint.signal, revoked].filter((s): s is AbortSignal => Boolean(s)));
        signal.throwIfAborted();
        endpoint.assertActive?.();
        if (init?.method === "POST") dispatch.getStore()?.();
        init = { ...init, headers, signal };
      }
      const response = await base(target, { ...init, redirect: "manual" });
      if (endpoint?.token && [401, 403].includes(response.status)) {
        await response.body?.cancel().catch(() => undefined);
        throw new McpHostError("server-error", `Microsoft refused access (HTTP ${response.status}). Verify admin consent for MCP.Server.Access and the required Graph permissions, then use Marketplace > Check connection.`);
      }
      const location = response.headers.get("location");
      if (![301, 302, 303, 307, 308].includes(response.status) || !location) return response;
      await response.body?.cancel().catch(() => undefined);
      const next = new URL(location, target);
      if (next.origin !== target.origin) {
        throw new McpHostError("redirect", `${target.hostname} redirected to ${next.hostname}. OpenAdminOS does not follow redirects to another host, so nothing was sent there.`);
      }
      target = next;
    }
    throw new McpHostError("redirect", `${target.hostname} redirected too many times. Nothing more was sent.`);
  };
}

/** Stops reading any single response after `maxBytes`. */
function cappedFetch(base: FetchLike, maxBytes: number): FetchLike {
  return async (url, init) => {
    const response = await base(url, init);
    if (!response.body || [101, 204, 205, 304].includes(response.status)) return response;
    let size = 0;
    const limited = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size += chunk.byteLength;
        if (size > maxBytes) controller.error(new Error("MCP response exceeded the size limit."));
        else controller.enqueue(chunk);
      },
    }));
    return new Response(limited, { status: response.status, statusText: response.statusText, headers: response.headers });
  };
}
