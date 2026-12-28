import type { RunRecord } from "./openAdminOS.js";
import { chatRunStatus } from "./chat-runs.js";

export interface RunReportContext {
  agentName?: string;
  tenantName?: string;
}

// A guest's display name also appears in step labels and log messages. Keep
// their text literal even if it includes a link, a heading or a closing fence.
function singleLine(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, " ");
}

function fenceFor(text: string): string {
  let length = 3;
  for (const ticks of text.matchAll(/`+/g)) length = Math.max(length, ticks[0].length + 1);
  return "`".repeat(length);
}

function guestReport(run: RunRecord) {
  const check = run.guestVerification;
  if (!check || run.agentSlug !== "stale-guest-cleanup" || run.executedOn?.kind === "sandbox" ||
      run.status !== "completed" || run.dryRun) return;
  const labels = new Map(run.plan?.actions.map(action => [action.id, action.label]));
  const lines = [
    `Read-back: ${check.status} · ${singleLine(check.checkedAt)}`,
    singleLine(check.detail),
    ...check.checks.map(row => {
      const label = labels.get(row.actionId);
      return `- [${row.status}] ${singleLine(row.detail)} · ${singleLine(row.actionId)}${label ? " · " + singleLine(label) : ""}`;
    }),
    "This checks the account setting only. Existing sessions may remain active.",
  ];
  return lines;
}

function reportStatus(run: RunRecord, guest: string[] | undefined) {
  if (run.status === "planned") return "Dry run: not applied";
  return guest ? `${run.status} · ${chatRunStatus(run)}` : run.status;
}

function reportLogs(run: RunRecord, guest: string[] | undefined) {
  return run.logs.map(log => {
    const entry = `${log.timestamp} ${log.level.toUpperCase()} ${log.message}`;
    return guest ? singleLine(entry) : entry;
  });
}

export function runReportPlaintext(
  run: RunRecord,
  ctx: RunReportContext = {},
): string {
  const title = ctx.agentName ?? run.agentSlug;
  const tenant = ctx.tenantName ?? run.tenantId ?? "Not available";
  const guest = guestReport(run);

  const lines: string[] = [
    `${guest ? singleLine(title) : title}: ${reportStatus(run, guest)}`,
    `Started: ${run.queuedAt}`,
    `Duration: ${formatDuration(run)}`,
    `Provider: ${runProviderLabel(run)}`,
    // A run with no organization says so, as delivered reports do.
    run.tenantId ? `Tenant: ${guest ? singleLine(tenant) : tenant}` : "Organization: none",
  ];

  if (run.summary) {
    lines.push("", guest ? "Apply result:" : "Summary:", guest ? singleLine(run.summary) : run.summary);
  }

  if (guest) lines.push("", "Guest account verification", ...guest);

  if (run.rbacVerification) {
    const check = run.rbacVerification;
    lines.push("", "Role verification", check.checkedAt, check.closedAt ? "Closed as unverified" : check.status,
      check.detail, check.access?.detail ?? "Server wipe access remains unassessed.");
  }

  if (run.steps.length > 0) {
    lines.push("", "Steps:");
    for (const step of run.steps) {
      const entry = `  - [${step.status}] ${step.label}${step.detail ? `: ${step.detail}` : ""}`;
      lines.push(guest ? singleLine(entry) : entry);
    }
  }

  if (run.logs.length > 0) {
    lines.push("", "Logs:");
    for (const log of reportLogs(run, guest)) lines.push("  " + log);
  }

  const note = aiGeneratedNote(run);
  if (note) {
    lines.push("", note);
  }

  return lines.join("\n");
}

export function runReportMarkdown(
  run: RunRecord,
  ctx: RunReportContext = {},
): string {
  const title = ctx.agentName ?? run.agentSlug;
  const tenant = ctx.tenantName ?? run.tenantId ?? "Not available";
  const guest = guestReport(run);
  const literal = (text: string) => {
    if (!guest || /^[\p{L}\p{N} ()·.-]+$/u.test(text)) return text;
    const fence = fenceFor(text);
    return `${fence} ${singleLine(text)} ${fence}`;
  };

  const parts: string[] = [
    `# ${literal(title)}`,
    "",
    `**Status:** ${reportStatus(run, guest)}`,
    `**Started:** ${run.queuedAt}`,
    `**Duration:** ${formatDuration(run)}`,
    `**Provider:** ${run.providerId ?? "Not available"}${run.model ? ` (\`${run.model}\`)` : ""}`,
    run.tenantId ? `**Tenant:** ${literal(tenant)}` : "**Organization:** none",
  ];

  if (run.summary) {
    parts.push("", guest ? "## Apply result" : "## Summary", "", literal(run.summary));
  }

  if (guest) {
    const text = guest.join("\n");
    const fence = fenceFor(text);
    parts.push("", "## Guest account verification", "", fence, text, fence);
  }

  if (run.steps.length > 0) {
    parts.push("", "## Steps", "");
    for (const step of run.steps) {
      parts.push(`- **[${step.status}]** ${literal(step.label + (step.detail ? ": " + step.detail : ""))}`);
    }
  }

  if (run.logs.length > 0) {
    const logs = reportLogs(run, guest).join("\n");
    const fence = fenceFor(logs);
    parts.push("", "## Logs", "", fence, logs, fence);
  }

  if (run.result !== undefined) {
    parts.push("", "## Result", "", "```json", JSON.stringify(run.result, null, 2), "```");
  }
  if (run.rbacVerification) {
    parts.push("", "## Role verification", "", "Confirmed " + run.confirmedAt, run.rbacVerification.detail,
      run.rbacVerification.access?.detail ?? "Server wipe access remains unassessed.",
      "", "```json", JSON.stringify(run.rbacVerification, null, 2), "```");
  }

  const note = aiGeneratedNote(run);
  if (note) {
    parts.push("", "---", "", `_${note}_`);
  }

  return parts.join("\n");
}

/**
 * Disclosure line for reports that contain model output (EU AI Act
 * Article 50(2)). Runs without a provider, such as deterministic baseline
 * rollbacks, carry no model text and get no note.
 */
export function aiGeneratedNote(run: RunRecord): string | undefined {
  if (!run.providerId) return undefined;
  const source = run.model ? `${run.providerId} (${run.model})` : run.providerId;
  return `This report includes AI-generated text, produced in OpenAdminOS with ${source}.`;
}

export function runReportJson(
  run: RunRecord,
  _ctx: RunReportContext = {},
): string {
  return JSON.stringify(run, null, 2);
}

function runProviderLabel(run: RunRecord): string {
  return `${run.providerId ?? "Not available"}${run.model ? ` (${run.model})` : ""}`;
}

function formatDuration(run: RunRecord): string {
  if (!run.startedAt) return "Not available";
  const end = run.finishedAt
    ? new Date(run.finishedAt).getTime()
    : Date.now();
  const start = new Date(run.startedAt).getTime();
  const ms = end - start;
  if (Number.isNaN(ms) || ms < 0) return "Not available";
  return `${(ms / 1000).toFixed(1)}s`;
}
