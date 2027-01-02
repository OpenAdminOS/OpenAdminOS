import type { MicrosoftAdminTool } from "@openadminos/agent-sdk";
import { MICROSOFT_ADMIN_TOOLS } from "./catalog.js";
import type { McpCallResult } from "./host.js";

export interface MicrosoftAdminContext {
  tools: string[];
  call(name: MicrosoftAdminTool, args: Record<string, unknown>, signal?: AbortSignal, onSend?: () => void): Promise<McpCallResult>;
}

export function isMicrosoftAdminTool(name: string): name is MicrosoftAdminTool {
  return MICROSOFT_ADMIN_TOOLS.some(tool => tool === name);
}

export const ADMIN_PARAMETERS: Record<MicrosoftAdminTool, string> = {
  microsoft_graph_suggest_queries: "intentDescription (string)",
  microsoft_graph_list_properties: "entityName (string)",
  microsoft_graph_get: "relativeUrl (Graph path starting with /), optional headers {ConsistencyLevel: eventual}",
};

function safePath(path: string): boolean {
  if (!path.startsWith("/")) return false;
  // Split once. Decoding a question mark in a path must never shorten the checked path.
  const separator = path.indexOf("?");
  let query = separator < 0 ? "" : path.slice(separator);
  path = separator < 0 ? path : path.slice(0, separator);
  for (let depth = 0; depth < 6; depth++) {
    if (/[\\\x00-\x1f\x7f-\x9f]/.test(path + query) || /^\/\/|\.\.|:\/\/|[/?=&][a-z][a-z\d+.-]*:/i.test(path)) return false;
    if (!/%[\da-f]{2}/i.test(path + query)) return true;
    try {
      path = decodeURIComponent(path);
      query = decodeURIComponent(query.replace(/%(?![\da-f]{2})/gi, "%25"));
    } catch {
      return false;
    }
  }
  return false;
}

export function adminParams(tool: MicrosoftAdminTool, params: unknown): Record<string, unknown> {
  const invalid = new Error(`Use only ${ADMIN_PARAMETERS[tool]} for ${tool}. Nothing was sent.`);
  if (!params || typeof params !== "object" || Array.isArray(params)) throw invalid;
  const args = params as Record<string, unknown>;
  const get = tool === "microsoft_graph_get";
  const key = get ? "relativeUrl" : tool === "microsoft_graph_list_properties" ? "entityName" : "intentDescription";
  const value = args[key];
  if (typeof value !== "string" || !value.trim() || value.length > (get ? 4096 : 1000) ||
      Object.keys(args).some(k => k !== key && !(get && k === "headers"))) throw invalid;
  if (get && !safePath(value)) throw invalid;
  const headers = args.headers;
  if (headers == null) return args;
  if (typeof headers !== "object" || Array.isArray(headers)) throw invalid;
  const keys = Object.keys(headers);
  if (!keys.length) return { relativeUrl: value };
  if (keys.length !== 1 || keys[0]?.toLowerCase() !== "consistencylevel" ||
      (headers as Record<string, unknown>)[keys[0]] !== "eventual") throw invalid;
  return { relativeUrl: value, headers: { ConsistencyLevel: "eventual" } };
}
