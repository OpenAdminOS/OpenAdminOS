import { stripVTControlCharacters } from "node:util";

import { CliProviderError, type CliFailure } from "./cli-provider.js";

type CodexFailureKind = CliFailure | "unsupported-model" | "usage-limit" | "timeout" | "network";
type CodexExitCode = number | null | "spawn-error";

const TAIL_LIMIT = 8192;

const OMITTED_LINE = "[Codex output line omitted]\u0000";

/** Keep whole diagnostic lines so truncation cannot expose the suffix of a secret. */
export function appendCodexOutputTail(tail: string, chunk: string): string {
  if (tail.endsWith(OMITTED_LINE)) {
    const boundary = chunk.indexOf("\n");
    if (boundary < 0) return tail;
    tail = tail.slice(0, -1) + "\n";
    chunk = chunk.slice(boundary + 1);
  }
  const output = tail + chunk;
  if (output.length <= TAIL_LIMIT) return output;
  const boundary = output.indexOf("\n", output.length - TAIL_LIMIT + 32);
  return boundary < 0
    ? OMITTED_LINE
    : "[Earlier Codex output omitted]\n" + output.slice(boundary + 1);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" ? value as Record<string, unknown> : undefined;
}

function readReason(value: unknown, depth = 0): string | undefined {
  if (depth >= 6) return undefined;
  if (typeof value !== "string") {
    const record = asRecord(value);
    return readReason(record?.detail, depth + 1) ?? readReason(record?.message, depth + 1) ??
      readReason(record?.error, depth + 1) ?? readReason(record?.code, depth + 1);
  }
  const trimmed = value.trim();
  // Some CLI errors prefix the response body with an HTTP status or retry context.
  const body = trimmed.indexOf("{");
  if (body >= 0 && trimmed.endsWith("}")) {
    try {
      const reason = readReason(JSON.parse(trimmed.slice(body)), depth + 1);
      if (reason) return [trimmed.slice(0, body).trim(), reason].filter(Boolean).join(" ");
    } catch {
      // The message can contain braces without containing a JSON response.
    }
  }
  return trimmed || undefined;
}

export function codexEventReason(value: unknown): string | undefined {
  const event = asRecord(value);
  if (event?.type !== "error" && event?.type !== "turn.failed") return undefined;
  return readReason(event) ?? `Codex reported ${event.type} without a message.`;
}

export function sanitizeCodexDiagnostic(raw: string, prompt?: string): string {
  let text = stripVTControlCharacters(raw).replace(/\r\n?/g, "\n");
  if (prompt) {
    // Drop verbatim input echoes, including JSON-escaped input and its individual lines.
    const normalized = stripVTControlCharacters(prompt).replace(/\r\n?/g, "\n");
    for (const part of new Set([normalized, ...normalized.split("\n")])) {
      const line = part.trim();
      if (!line) continue;
      const escaped = JSON.stringify(line).slice(1, -1);
      for (const variant of new Set([line, escaped])) {
        if (variant.length >= 8) text = text.replaceAll(variant, "[prompt redacted]");
        else {
          const literal = variant.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          text = text.replace(new RegExp(`(?<!\\w)${literal}(?!\\w)`, "g"), "[prompt redacted]");
        }
      }
    }
  }
  return text
    .replace(/\b(?:set-cookie|cookies?)\\?["']?\s*[:=][^\n]*/gi, "[cookie redacted]")
    .replace(/\b(access[-_ ]?token|refresh[-_ ]?token|id[-_ ]?token|api[-_ ]?key|authorization)["']?\s*[:=]\s*(?:"(?:[^"\\]|\\.)*"|'[^']*'|(?:(?:bearer|basic)\s+)?[^\s,;}\]]+)/gi, "$1 [redacted]")
    .replace(/\b(?:access[-_ ]?token|refresh[-_ ]?token|id[-_ ]?token|api[-_ ]?key|authorization)\\["']\s*[:=][^\n]*/gi, "[credential redacted]")
    .replace(/\bbearer\s+[^\s"',;<>]+/gi, "Bearer [redacted]")
    .replace(/\b(?:sk-|sess-)[\w-]+|\beyJ[\w-]+(?:\.[\w-]+){0,2}/g, "[credential redacted]")
    .replace(/\b([a-z][a-z\d+.-]*:\/\/)[^\s/"'<>@]+@/gi, "$1[redacted]@")
    .replace(/\b([a-z][a-z\d+.-]*:\/\/[^\s"'<>?#]+)[?#][^\s"'<>]*/gi, "$1?[redacted]")
    .replace(/[\w.!#$%&'*+/=?^\x60{|}~-]+@[\w.-]+\.[a-z]{2,}/gi, "[email redacted]")
    .replace(/\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/gi, "[id redacted]")
    .replace(/([/\\]+(?:home|users|documents and settings)[/\\]+)[^/\\\n"'<>]+/gi, "$1[user redacted]")
    .replace(/\b(?:USER|DEVICE_SERIAL|DEVICE|GROUP|APP|POLICY|SCRIPT|REMEDIATION|CERT|ORG|DOMAIN|SITE|IP|MAC|IMEI|ID)_\d+\b/gi, "[identifier redacted]")
    .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, "")
    .trim();
}

function shorten(value: string, limit: number): string {
  return value.length > limit ? value.slice(0, limit - 3) + "..." : value;
}

export function describeCodexFailure(input: {
  exitCode: CodexExitCode;
  events?: readonly string[];
  stderr?: string;
  stdout?: string;
  model?: string;
  prompt?: string;
}): { kind: CodexFailureKind; message: string; detail: string } {
  const messages = [...new Set([...(input.events ?? [])].reverse()
    .concat(input.stderr ?? "", input.stdout ?? "")
    .map(value => sanitizeCodexDiagnostic(value, input.prompt))
    .filter(Boolean))];
  const detail = messages.join("\n");
  const report = (kind: CodexFailureKind, message: string, reason?: string) => ({
    kind,
    message: reason ? `${message} ${shorten(reason.replace(/\s+/g, " "), 300)}` : message,
    detail,
  });
  const lines = messages.flatMap(message => message.split("\n").map(line => line.trim())).filter(Boolean);
  const match = (pattern: RegExp) => lines.find(line => pattern.test(line));

  if (input.exitCode === "spawn-error" || match(/\bENOENT\b|codex: (?:command )?not found/i)) {
    return report("not-installed", "Codex CLI could not start. Install Codex CLI or set the path to its executable with OPENADMINOS_CODEX_BINARY, then test the provider again in Settings.");
  }
  const version = match(/unexpected argument.*--ignore-(?:user-config|rules)|unknown feature/i);
  if (version) return report("unsupported-version", "Update Codex CLI to a version that supports isolated app completions, then test the provider again in Settings.", version);

  const model = match(/\bmodel\b.*(?:not supported|unsupported|not found|does not exist|not available|do not have access)|\b(?:unsupported|unknown) model\b|model_not_found/i);
  if (model) {
    const name = sanitizeCodexDiagnostic(input.model ?? "", input.prompt);
    const selection = name ? `The selected model (${shorten(name.replace(/\s+/g, " "), 80)})` : "The selected model";
    return report("unsupported-model", `${selection} is unavailable to this Codex account. Pick another model in Settings or use the Codex default.`, model);
  }
  const limit = match(/\b429\b|usage.limit|rate.limit|quota|too many requests/i);
  if (limit) {
    const reset = detail.match(/(?:try again|resets?|retry)\s+(?:in|at|after|on)\s+(?:[^.\n]|\.(?=\d)){1,100}/i)?.[0];
    const reason = reset && !limit.includes(reset) ? `${reset}. ${limit}` : limit;
    return report("usage-limit", "Codex reached a rate or usage limit. Wait for the limit to reset, then retry.", reason);
  }
  const auth = match(/\b401\b|unauthenticated|unauthorized|not (?:logged|signed) in|signed out|login required|authentication required|token[_ ]expired|token_refresh_\w+|(?:could not|failed to|unable to) refresh|refresh[-_ ]?token.{0,30}(?:already used|reused|failed|missing)|(?:expired|revoked|invalid).{0,30}(?:login|token|credentials)|(?:login|token|credentials).{0,30}(?:expired|revoked|invalid)/i);
  if (auth) return report("signed-out", "Codex CLI is signed out or its login is no longer valid. Run `codex login` in a terminal, then test the provider again in Settings.", auth);

  const access = match(/\b403\b|forbidden|(?:permission|policy).denied|workspace.{0,80}(?:disabled|not enabled|policy|mismatch|does not allow|restricted|requires|not authorized|access denied)|(?:admin|administrator).{0,60}(?:policy|enabled|disabled)|codex.{0,60}(?:disabled|not (?:been )?enabled).{0,60}workspace/i);
  if (access) return report("access-denied", "This ChatGPT workspace denied Codex access. Ask your workspace admin to allow Codex, or run `codex login` with an account that has access. Then test the provider again in Settings.", access);

  const timeout = match(/timed?\s*out|time.limit|ETIMEDOUT|deadline exceeded/i);
  if (timeout) return report("timeout", "The Codex CLI request timed out. Check your connection, then test the provider again in Settings.", timeout);

  const network = match(/network|connection (?:refused|reset|closed|lost|failed)|stream disconnected|failed to (?:connect|send request)|error sending request|dns|ENOTFOUND|EAI_AGAIN|ECONN\w+|socket hang up|certificate verify/i);
  if (network) return report("network", "Codex CLI lost or could not establish its connection. Check your network and proxy settings, then test the provider again in Settings.", network);

  const exit = input.exitCode === null ? "Codex CLI stopped before returning an exit code" : `Codex CLI exited with code ${input.exitCode}`;
  if (lines.length > 0) return report("request-failed", `${exit}: ${shorten(lines.slice(0, 2).join(" "), 300)}`);
  return report("request-failed", `${exit} with no error output. Run \`codex login status\` in a terminal, then test the provider again in Settings.`);
}

export class CodexCliError extends CliProviderError {
  readonly detail: string;

  constructor({ kind, message, detail }: ReturnType<typeof describeCodexFailure>) {
    const failure = kind === "unsupported-model" || kind === "usage-limit" || kind === "timeout" || kind === "network"
      ? "request-failed"
      : kind;
    super(failure, message);
    this.detail = detail;
  }
}
