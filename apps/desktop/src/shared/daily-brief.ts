import {
  isPortableSkill,
  scheduleRunsInActiveOrganization,
  type AppState,
  type RunRecord,
  type TenantRecord,
} from "@openadminos/agent-sdk";
import { chatRunStatus, runNeedsDecision } from "./chat-runs.js";

export const dailyBriefPrompt = "What changed since yesterday?";
export const investigateNowPrompt = "What happened since yesterday? Investigate anything unusual, prepare the fixes, and let me know what needs my approval.";

export function morningIntent(question: string): "local" | "investigate" | undefined {
  const request = question.trim().toLowerCase().replace(/\s+/g, " ");
  // Additional filters, time ranges, or requested actions must never be dropped.
  if (/^(?:what (?:happened|changed) (?:since yesterday|in the (?:last|past) 24 hours)|(?:give me (?:my |a )?)?morning brief(?:ing)?)[?.!]?$/.test(request)) return "local";
  if (/^(?:what (?:happened|changed) since yesterday[?.] )?investigate anything unusual(?:, prepare (?:the )?fixes,? and let me know what needs my approval)?[?.!]?$/.test(request)) return "investigate";
}

const day = 86_400_000;
// The desktop checks due schedules once a minute. Don't flag the normal wait for that tick.
const schedulerTick = 60_000;
type BriefState = Pick<AppState, "activeTenantId" | "tenants" | "activeOrganizationId" |
  "organizations" | "installedAgents" | "localScheduleIds" | "runs" | "tenantCleanups">;

export interface DailyBriefItem {
  id: string;
  alert: boolean;
  title: string;
  detail: string;
  href: string;
  at?: number;
  runId?: string;
  previous?: { runId: string; at: number };
}

interface Brief {
  active: boolean;
  headline: string;
  coverage: string;
  items: DailyBriefItem[];
  alerts: DailyBriefItem[];
  decisions: number;
  nextUpdate: number;
  setup?: { href: string; label: string };
}

/** A tenant ID alone cannot distinguish the admin, client, or a reconnect.
 * Earlier reports without the host's admission record remain in Runs. */
export function briefTenantRun(run: RunRecord, tenant: TenantRecord): boolean {
  const binding = run.briefSource;
  const matches = (source: NonNullable<RunRecord["rbacConnection"]>) =>
    source.homeAccountId === tenant.homeAccountId && source.connectionId === tenant.connectionId &&
    source.clientId === tenant.appRegistration?.clientId;
  return !!tenant.id && !!tenant.homeAccountId && run.tenantId === tenant.id &&
    !run.attestedBy && (run.executedOn === undefined || run.executedOn?.kind === "desktop") &&
    !!binding && matches(binding) && (binding.mode === "read" || binding.mode === "write") &&
    (!run.rbacConnection || matches(run.rbacConnection)) &&
    (!run.chatSource || (run.chatSource.accountId === tenant.homeAccountId &&
      run.chatSource.connectionId === tenant.connectionId));
}

const schedulePath = (slug: string) => `/agents/${encodeURIComponent(slug)}?action=schedule`;
const displaySlug = (slug: string) => slug.replaceAll("-", " ").replace(/^./, c => c.toUpperCase())
  .replace(/\b(mfa|rbac|os)\b/gi, part => part.toUpperCase());
const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
function count(value: unknown): number | undefined {
  // Template substitutions can be numeric strings. Empty and missing fields aren't zero.
  const n = typeof value === "string" && /^(0|[1-9]\d*)$/.test(value) ? Number(value) : value;
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : undefined;
}

/** Only documented, adverse counts can drive a trend. Never interpret model
 * prose, timestamps, arbitrary JSON, or a larger total inventory as danger. */
function observation(run: RunRecord) {
  const data = record(run.result);
  const measure = (label: string, value: unknown, total?: unknown) => {
    const n = count(value);
    const limit = total === undefined ? Number.MAX_SAFE_INTEGER : count(total);
    return { label, n: n !== undefined && limit !== undefined && n <= limit ? n : undefined };
  };
  switch (run.agentSlug) {
    case "compliance-overview":
    case "tenant-health-report":
      return measure("Noncompliant devices", record(data?.counts)?.noncompliant, data?.totalDevices);
    case "intune-device-posture-auditor":
      return measure("Noncompliant devices", record(data?.compliance)?.noncompliant, data?.totalDevices);
    case "os-update-posture":
      return measure("Stale inventory records", data?.staleInventoryCount, data?.totalDevices);
    case "find-inactive-devices": {
      const bands = record(data?.inactiveCounts);
      const [warn, stale, retire] = [bands?.warn, bands?.stale, bands?.retire].map(count);
      return measure("Inactive devices", warn !== undefined && stale !== undefined && retire !== undefined
        ? warn + stale + retire : undefined, data?.totalDevices);
    }
    case "mfa-gap-audit": {
      const overview = Array.isArray(data?.overview) ? record(data.overview[0]) : undefined;
      return measure("Users without usable MFA", overview?.notCapable, overview?.reported);
    }
    case "risky-sign-in-triage": return measure("Risky users in the report", data?.total);
    case "sign-in-failure-explainer": return measure("Sign-in failures in the sample", data?.total);
  }
}

// The audit report samples recent events without a date filter. Bound each
// event to the window independently of when the report finished.
function auditDetail(run: RunRecord, now: number, watch: (at: number) => void): string {
  const sample = record(run.result)?.recentSample;
  if (!Array.isArray(sample)) return "No dated audit sample. Check the report for coverage.";
  let recent = 0;
  let undated = 0;
  for (const event of sample.slice(0, 20)) {
    const date = record(event)?.activityDateTime;
    const at = typeof date === "string" ? Date.parse(date) : NaN;
    if (!Number.isFinite(at) || at > Date.parse(run.finishedAt!)) undated++;
    else if (at > now - day) {
      recent++;
      watch(at + day);
    }
  }
  return `${recent} of ${Math.min(sample.length, 20)} sampled events in the last 24 hours.` +
    (undated ? ` ${undated} with unavailable dates.` : "");
}

function readItem(run: RunRecord, prior: RunRecord | undefined, now: number, watch: (at: number) => void): DailyBriefItem {
  const metric = observation(run);
  const before = prior && observation(prior)?.n;
  const delta = metric?.n !== undefined && before !== undefined ? metric.n - before : undefined;
  const title = metric?.n === undefined
    ? displaySlug(run.agentSlug)
    : `${metric.label} · ${metric.n}${delta === undefined ? "" : ` (${delta > 0 ? "+" : ""}${delta})`}`;
  const detail = run.agentSlug === "tenant-change-audit" ? auditDetail(run, now, watch)
    : !metric ? "Check complete. Open the report to review its findings."
    : metric.n === undefined ? "Count unavailable. Check the report for coverage."
    : delta === undefined ? `${displaySlug(run.agentSlug)} · No comparable earlier count.`
    : `${displaySlug(run.agentSlug)} · Baseline count ${before} with the same settings.`;
  return {
    id: `read:${run.id}`, title, detail, alert: delta !== undefined && delta > 0,
    href: `/runs/${encodeURIComponent(run.id)}`, at: Date.parse(run.finishedAt!), runId: run.id,
    ...(prior && delta !== undefined ? { previous: { runId: prior.id, at: Date.parse(prior.finishedAt!) } } : {}),
  };
}

/** A projection of the current desktop snapshot. No provider, network or scheduler access. */
export function dailyBrief(state: BriefState, now: number): Brief {
  const tenants = state.tenants.filter(t => t.id === state.activeTenantId);
  const tenant = tenants.length === 1 ? tenants[0] : undefined;
  const orgs = state.organizations?.filter(o => o.connections.microsoft365?.tenantId === tenant?.id);
  if (!tenant?.homeAccountId || !tenant.id || !Number.isFinite(now) ||
      state.tenantCleanups?.some(t => t.tenantId === tenant.id) ||
      (orgs && (orgs.length !== 1 || orgs[0]?.id !== state.activeOrganizationId))) {
    return { active: false, headline: "Open a connected organization for its morning brief.",
      coverage: "", alerts: [], items: [], decisions: 0, nextUpdate: Infinity };
  }
  const items: DailyBriefItem[] = [];
  let nextUpdate = Infinity;
  const watch = (at: number) => { if (at > now) nextUpdate = Math.min(nextUpdate, at); };
  let decisions = 0;
  let completed = 0;
  const inFlight = new Set<string>();
  const reports = new Map<string, RunRecord[]>();
  const lastResult = new Map<string, RunRecord>();
  // Team findings own their review, snooze and recurrence rules in Needs you.
  for (const run of state.runs) {
    if (!briefTenantRun(run, tenant)) continue;
    if (run.status === "running" || run.status === "queued" || run.status === "awaiting-confirmation") inFlight.add(run.agentSlug);
    if (runNeedsDecision(run)) { decisions++; continue; }
    if (run.office || run.officeContext || run.origin || run.dryRun) continue;
    const at = Date.parse(run.finishedAt ?? "");
    if (!Number.isFinite(at) || !(Date.parse(run.queuedAt) <= at)) continue;
    if (at > now) { watch(at); continue; }
    watch(at + day);
    if (run.briefSource?.mode === "write") {
      if (at > now - day && run.confirmedAt) items.push({
        id: `write:${run.id}`, title: `${displaySlug(run.agentSlug)} · ${chatRunStatus(run)}`,
        detail: "Reviewed write. Check its recorded outcome in Runs.", alert: false, at, runId: run.id,
        href: `/runs/${encodeURIComponent(run.id)}`,
      });
      continue;
    }
    if (run.status !== "completed" && run.status !== "failed") continue;
    // A replacement check can resolve a failure even after a settings or
    // version change. Only compare counts within an assessment below.
    const last = lastResult.get(run.agentSlug);
    if (!last || at > Date.parse(last.finishedAt!)) lastResult.set(run.agentSlug, run);
    if (at > now - day && run.status === "completed") completed++;
    const key = JSON.stringify([run.agentSlug, run.assessmentKey || null, run.assessmentKey ? null : run.id]);
    const batch = reports.get(key) ?? [];
    batch.push(run);
    reports.set(key, batch);
  }

  for (const batch of reports.values()) {
    batch.sort((a, b) => Date.parse(b.finishedAt!) - Date.parse(a.finishedAt!));
    const latest = batch[0]!;
    if (Date.parse(latest.finishedAt!) <= now - day) continue;
    if (latest.status === "failed" && lastResult.get(latest.agentSlug) === latest) items.push({
      id: `failed:${latest.id}`, title: `${displaySlug(latest.agentSlug)} failed`,
      detail: "Check the error and access requirements in Runs.", alert: true, at: Date.parse(latest.finishedAt!),
      href: `/runs/${encodeURIComponent(latest.id)}`, runId: latest.id,
    });
    const check = batch.find(r => r.status === "completed");
    if (!check || Date.parse(check.finishedAt!) <= now - day) continue;
    // Anchor the comparison at the start of the window so a sustained
    // overnight increase survives subsequent identical checks. If there is
    // no earlier history, use the earliest non-overlapping check in the day.
    const earlier = check.assessmentKey ? batch.filter(r => r.status === "completed" &&
      r.id !== check.id && Date.parse(r.finishedAt!) < Date.parse(check.queuedAt)) : [];
    const previous = earlier.find(r => Date.parse(r.finishedAt!) <= now - day) ?? earlier.at(-1);
    items.push(readItem(check, previous, now, watch));
  }

  const readers = state.installedAgents.filter(a => a.mode === "read" && !isPortableSkill(a.slug));
  const schedules = readers.filter(a => a.schedule?.enabled &&
    scheduleRunsInActiveOrganization(a.schedule, state.activeOrganizationId));
  // Enabled schedules can be delegated, moving or on hold. Only the host's
  // positive local placement can establish an expected desktop run.
  const localIds = new Set(state.localScheduleIds);
  const local = schedules.filter(agent => localIds.has(agent.id));
  for (const agent of local) {
    const schedule = agent.schedule!;
    const anchor = Date.parse(schedule.lastScheduledRunAt ?? agent.installedAt);
    const due = anchor + schedule.intervalSeconds * 1000;
    const issue = agent.manifestError ? "Agent unavailable" : schedule.lastSkipReason ? "Schedule paused"
      : !Number.isFinite(new Date(due).getTime()) || !(schedule.intervalSeconds > 0) ? "Schedule needs review"
      : due + schedulerTick <= now && !inFlight.has(agent.slug) ? "Local check overdue" : undefined;
    if (!issue) { watch(due + schedulerTick); continue; }
    items.push({
      id: JSON.stringify(["schedule", schedule.organizationId, agent.slug, issue, due]),
      title: `${displaySlug(agent.slug)} · ${issue}`, href: schedulePath(agent.slug), alert: true,
      detail: "Review the interval, destination and where this check runs.",
      ...(issue === "Local check overdue" ? { at: due } : {}),
    });
  }

  items.sort((a, b) => Number(b.alert) - Number(a.alert) || (b.at ?? Infinity) - (a.at ?? Infinity));
  const alerts = items.filter(item => item.alert);
  const candidate = readers.find(a => !a.manifestError && !a.schedule?.enabled);
  const setup = schedules.length ? { href: "/agents?filter=scheduled", label: "Manage schedules" }
    : candidate ? { href: schedulePath(candidate.slug), label: `Schedule ${candidate.name}` }
    : { href: "/agents", label: "Browse agents" };
  const headline = `${completed} completed check${completed === 1 ? "" : "s"} · ${alerts.length} alert${alerts.length === 1 ? "" : "s"}`;
  const coverage = (schedules.length ? `${schedules.length} read schedule${schedules.length === 1 ? "" : "s"} configured.` : "No read schedules configured here.") +
    (local.length < schedules.length ? ` Local timing unavailable for ${schedules.length - local.length}.` : "") +
    (completed ? " Latest local reports only. Counts reflect each report’s scope." : " No recent local checks for this connection.");
  return { active: true, items, alerts, decisions, nextUpdate, setup, headline, coverage };
}

function timestamp(at: number) {
  return `${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/** Keep the Chat transcript bounded and include durable references to both measurements. */
export function dailyBriefText(state: BriefState, now: number): string {
  const brief = dailyBrief(state, now);
  if (!brief.active) return brief.headline;
  const rows = brief.items.slice(0, 10).map(item =>
    `- ${item.title}. ${item.detail}` +
    (item.at !== undefined ? ` ${timestamp(item.at)}.` : "") +
    (item.runId ? ` Run ${item.runId}.` : "") +
    (item.previous ? ` Compared with run ${item.previous.runId} from ${timestamp(item.previous.at)}.` : ""));
  return [
    `Morning brief · last 24 hours · ${brief.headline}`, brief.coverage,
    ...(brief.decisions ? [`${brief.decisions} run${brief.decisions === 1 ? " needs" : "s need"} attention in Runs.`] : []),
    ...rows,
    ...(brief.items.length > rows.length ? ["Open the morning brief in a new chat for the remaining items."] : []),
  ].join("\n\n");
}
