import type { RunRecord } from "./openAdminOS.js";

export interface RunReportContext {
  agentName?: string;
  tenantName?: string;
}

export function runReportPlaintext(
  run: RunRecord,
  ctx: RunReportContext = {},
): string {
  const title = ctx.agentName ?? run.agentSlug;
  const tenant = ctx.tenantName ?? run.tenantId ?? "Not available";

  const lines: string[] = [
    `${title}: ${run.status === "planned" ? "Dry run: not applied" : run.status}`,
    `Started: ${run.queuedAt}`,
    `Duration: ${formatDuration(run)}`,
    `Provider: ${runProviderLabel(run)}`,
    // A run with no organization says so, as delivered reports do.
    run.tenantId ? `Tenant: ${tenant}` : "Organization: none",
  ];

  if (run.summary) {
    lines.push("", "Summary:", run.summary);
  }

  if (run.rbacVerification) {
    const check = run.rbacVerification;
    lines.push("", "Role verification", check.checkedAt, check.closedAt ? "Closed as unverified" : check.status,
      check.detail, check.access?.detail ?? "Server wipe access remains unassessed.");
  }

  if (run.steps.length > 0) {
    lines.push("", "Steps:");
    for (const step of run.steps) {
      lines.push(`  - [${step.status}] ${step.label}${step.detail ? `: ${step.detail}` : ""}`);
    }
  }

  if (run.logs.length > 0) {
    lines.push("", "Logs:");
    for (const log of run.logs) {
      lines.push(`  ${log.timestamp} ${log.level.toUpperCase()} ${log.message}`);
    }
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

  const parts: string[] = [
    `# ${title}`,
    "",
    `**Status:** ${run.status === "planned" ? "Dry run: not applied" : run.status}`,
    `**Started:** ${run.queuedAt}`,
    `**Duration:** ${formatDuration(run)}`,
    `**Provider:** ${run.providerId ?? "Not available"}${run.model ? ` (\`${run.model}\`)` : ""}`,
    run.tenantId ? `**Tenant:** ${tenant}` : "**Organization:** none",
  ];

  if (run.summary) {
    parts.push("", "## Summary", "", run.summary);
  }

  if (run.steps.length > 0) {
    parts.push("", "## Steps", "");
    for (const step of run.steps) {
      parts.push(`- **[${step.status}]** ${step.label}${step.detail ? `: ${step.detail}` : ""}`);
    }
  }

  if (run.logs.length > 0) {
    parts.push("", "## Logs", "", "```");
    for (const log of run.logs) {
      parts.push(`${log.timestamp} ${log.level.toUpperCase()} ${log.message}`);
    }
    parts.push("```");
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
