import type { AgentSchedule, RunRecord } from "@openadminos/agent-sdk";
import { confirmedWriteIssue } from "../src/shared/chat-runs.js";

/** Route unresolved actions to the failure preference, retaining the actual
 * outcome in the report. Independent read-back checks can still be in flight. */
export function runReportOutcome(run: RunRecord) {
  const issue = confirmedWriteIssue(run);
  if (issue) return { label: issue, failure: true };
  switch (run.status) {
    case "planned": return { label: "Dry run: not applied", failure: false };
    case "completed": return { label: "Completed", failure: false };
    case "cancelled": return { label: "Cancelled", failure: true };
    case "rejected": return { label: "Rejected", failure: true };
    default: return { label: "Failed", failure: true };
  }
}

export function shouldNotifyScheduledRun(run: RunRecord, schedule?: Partial<AgentSchedule>): boolean {
  if (runReportOutcome(run).failure) return schedule?.notifyOnFailure !== false;
  return schedule?.notifyOnSuccess !== false && !(schedule?.notifyOnChangeOnly && run.changeState === "unchanged");
}

export function runNotificationTitle(run: RunRecord): string {
  const { label } = runReportOutcome(run);
  if (run.status === "planned") return label;
  const prefix = run.trigger === "schedule" ? "Scheduled agent run" : "Agent run";
  return `${prefix} ${label.toLowerCase()}`;
}

export function notificationBodyForRun(run: RunRecord): string {
  const { failure, label } = runReportOutcome(run);
  const finding = { new: "new finding", changed: "findings changed", unchanged: "no change" };
  const statusSuffix = run.status === "planned" ? label
    : !failure && run.changeState ? finding[run.changeState] : label.toLowerCase();
  const raw = run.error ?? run.summary ?? "";
  const cleaned = raw
    .replace(/[`*_#>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const excerpt =
    cleaned.length > 120 ? `${cleaned.slice(0, 117).trim()}...` : cleaned;
  return excerpt ? `${run.agentSlug} · ${statusSuffix} · ${excerpt}` : `${run.agentSlug} · ${statusSuffix}`;
}
