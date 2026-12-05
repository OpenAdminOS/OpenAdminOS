import { createHash } from "node:crypto";

import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { REDACTION_CATEGORIES, type RedactionCategories, type RedactionSettings } from "@openadminos/agent-sdk";
import {
  collectRedactionValues, hasRedactionToken, HostedRedactionSession, stripTenantDataFences,
  type RedactionEntry, type RedactionValue,
} from "@openadminos/runtime";

import { redactSupportSecrets } from "../support-issue-format.js";

export const GATEWAY_REDACTION_RESIDUE =
  "OpenAdminOS stopped this result: a value from an enabled redaction category was still in the text after replacement. Nothing from this result was sent to the client. Ask the client to narrow the request or review the category in Settings > Privacy > Redaction.";
export const GATEWAY_UNKNOWN_PSEUDONYM =
  "This name came from an earlier gateway session. Ask the client to read it again.";

export interface GatewayRedactionContext {
  settings: RedactionSettings;
  values(): readonly RedactionValue[];
  load(): RedactionEntry[];
  save(entries: RedactionEntry[]): void;
}

const disabled = Object.fromEntries(REDACTION_CATEGORIES.map(category => [category, false])) as RedactionCategories;
const allCategories = Object.fromEntries(REDACTION_CATEGORIES.map(category => [category, true])) as RedactionCategories;

function createSession(clientId: string, context: GatewayRedactionContext, options: {
  outbound?: boolean;
  onReplacements?: (count: number) => void;
  values?: () => readonly RedactionValue[];
  save?: (entries: RedactionEntry[]) => void;
} = {}) {
  // TODO(ugur): confirm pseudonyms are scoped per paired client
  const hash = createHash("sha256").update(clientId).digest();
  return new HostedRedactionSession({
    tokenNamespace: hash.readBigUInt64BE().toString().padStart(20, "0"),
    categories: options.outbound ? (context.settings.enabled ? context.settings.categories : disabled) : allCategories,
    redactSecrets: text => redactSupportSecrets(text, false),
    load: context.load,
    values: options.values,
    save: options.save,
    onReplacements: options.onReplacements,
  });
}

/** Restore only client-issued names. In particular, keep Graph path and filter escaping. */
export function restoreGatewayArguments(
  clientId: string, context: GatewayRedactionContext, tool: string, input: Record<string, unknown>,
): Record<string, unknown> | undefined {
  const serialized = JSON.stringify(input);
  if (!hasRedactionToken(serialized)) return input;
  const session = createSession(clientId, context);
  const restored = JSON.parse(session.restore(serialized)) as Record<string, unknown>;
  const graphArgument = (key: "path" | "$filter", value: string): string => {
    const wrapped = JSON.stringify({ tool: "graph_get", [key]: value });
    return (JSON.parse(session.restore(wrapped)) as Record<string, string>)[key]!;
  };
  if (tool === "graph_get") {
    if (typeof input.path === "string") restored.path = graphArgument("path", input.path);
    const query = input.query as Record<string, unknown> | undefined;
    if (typeof query?.$filter === "string" && restored.query && typeof restored.query === "object") {
      (restored.query as Record<string, unknown>).$filter = graphArgument("$filter", query.$filter);
    }
  }
  if (tool === "propose_write_plan" && Array.isArray(input.actions) && Array.isArray(restored.actions)) {
    for (const [index, action] of input.actions.entries()) {
      if (typeof action?.path === "string") restored.actions[index].path = graphArgument("path", action.path);
    }
  }
  return hasRedactionToken(JSON.stringify(restored)) ? undefined : restored;
}

function sourceFor(tool: string, input: Record<string, unknown>): string {
  if (tool === "graph_get" && typeof input.path === "string") return input.path;
  if ((tool === "query_cache" || tool === "query_drift") && typeof input.resource === "string") return input.resource;
  return "";
}

function desktopLabels(text: string, values: RedactionValue[]): void {
  let payload: { windows?: Array<{ title?: string }>; apps?: Array<{ name?: string }> } | null;
  try {
    payload = JSON.parse(stripTenantDataFences(text));
  } catch {
    return;
  }
  for (const window of Array.isArray(payload?.windows) ? payload.windows : []) {
    collectRedactionValues({ applicationName: window?.title }, "applications", value => values.push(value));
  }
  for (const app of Array.isArray(payload?.apps) ? payload.apps : []) {
    collectRedactionValues({ applicationName: app?.name }, "applications", value => values.push(value));
  }
}

/** Redact every text representation before returning any part of the tool result. */
export function redactGatewayResult(
  clientId: string, context: GatewayRedactionContext, tool: string, input: Record<string, unknown>,
  result: CallToolResult, onReplacements: (count: number) => void,
): CallToolResult {
  const values = [...context.values()];
  if (tool === "desktop_list_windows" || tool === "desktop_list_apps") {
    for (const item of result.content) if (item.type === "text") desktopLabels(item.text, values);
  }
  let entries: RedactionEntry[] | undefined;
  const session = createSession(clientId, context, {
    outbound: true, onReplacements, values: () => values, save: updated => { entries = updated; },
  });
  const source = sourceFor(tool, input);
  const redact = (prompt: string) => session.prepare({ prompt }, source).prompt;
  const content = result.content.map(item => item.type === "text" ? { ...item, text: redact(item.text) } : item);
  const structuredContent = result.structuredContent
    ? JSON.parse(redact(JSON.stringify(result.structuredContent))) as Record<string, unknown>
    : undefined;
  if (entries) context.save(entries);
  return { ...result, content, ...(structuredContent ? { structuredContent } : {}) };
}
