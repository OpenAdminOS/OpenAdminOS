import { createHash } from "node:crypto";
import { isDeviceCheck, isPortableSkill, runInitiator, type AgentSummary, type DeviceCheck, type IntuneChatMessage, type RunRecord, type TenantRecord } from "@openadminos/agent-sdk";
import { briefTenantRun } from "../../src/shared/daily-brief.js";
import type { ComputedResult } from "./structured-question.js";

export const DEVICE_CHECK_SCOPE = "DeviceManagementManagedDevices.Read.All";
export const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const deviceCheckBinding = (tenant: TenantRecord) =>
  digest([tenant.id, tenant.homeAccountId, tenant.connectionId, tenant.appRegistration?.clientId]);

/** Use only the host's structured query. No prose, tool output, row identifiers
 * or values outside the closed vocabulary become part of a reusable check. */
export function reusableCheck(result: ComputedResult | undefined, tenant: TenantRecord, now: string): Pick<IntuneChatMessage, "deviceCheck" | "deviceCheckUnsupported"> {
  const shape = result?.context.shape;
  if (!result || !tenant.homeAccountId || result.kind !== "count" || result.resource !== "managedDevices" ||
      !shape || result.followUp || result.notInData?.length || !result.snapshot || result.snapshot.partial || result.snapshot.lastError) return {};
  const unsupported = { deviceCheckUnsupported: true } as const;
  if (shape.focus || shape.windowQuestion || shape.subsetReplacesSet || shape.breakdownOnSubset || result.focus) return unsupported;
  const filters = shape.filters;
  if (new Set(filters.map(f => f.field)).size !== filters.length) return unsupported;
  const check: Record<string, unknown> = { breakdown: shape.breakdown, list: shape.list, excludeKioskCategory: false };
  for (const { field, op, value } of filters) {
    if (field === "operatingSystem" && (
      (op === "eq" && (value === "Windows" || value === "macOS" || value === "Linux")) ||
      (op === "startsWith" && value === "Android"))) check.platform = value;
    else if (field === "operatingSystem" && op === "in" && JSON.stringify(value) === '["iOS","iPadOS"]') check.platform = "iOS/iPadOS";
    else if (field === "complianceState" && op === "eq" && typeof value === "string") check.compliance = value;
    else if (field === "lastSyncDateTime" && (op === "lt" || op === "gte") && typeof value === "string")
      check.sync = { operator: op, days: (Date.parse(now) - Date.parse(value)) / 86_400_000 };
    else return unsupported;
  }
  if (!isDeviceCheck(check)) return unsupported;
  return { deviceCheck: { binding: deviceCheckBinding(tenant), check } };
}

export function compileDeviceCheck(input: DeviceCheck) {
  if (!isDeviceCheck(input)) throw new Error("This check uses an unsupported filter. Ask a new device inventory question.");
  // Equivalent questions may name filters in a different order.
  const check = {
    platform: input.platform, compliance: input.compliance,
    sync: input.sync && { operator: input.sync.operator, days: input.sync.days },
    list: input.list, excludeKioskCategory: input.excludeKioskCategory, breakdown: input.breakdown,
  };
  const slug = "device-check-" + digest(check).slice(0, 16);
  const scope = DEVICE_CHECK_SCOPE;
  const filters = [
    check.platform, check.compliance === "inGracePeriod" ? "in grace period" : check.compliance,
    check.sync && `${check.sync.operator === "lt" ? "last sync older than" : "synced within"} ${check.sync.days} ${check.sync.days === 1 ? "day" : "days"}`,
    check.excludeKioskCategory && "excluding the Kiosk category",
  ].filter(Boolean).join(", ");
  const grouping = check.breakdown.map(field => field === "operatingSystem" ? "operating system" : "compliance state").join(" and ");
  const name = `${check.list ? "List" : "Count"} devices${grouping ? " by " + grouping : ""}${filters ? " · " + filters : ""}`;
  const steps = [
    "Read managed devices from Intune.",
    filters ? `Filter by ${filters}.${check.sync ? " Devices without a sync time are omitted." : ""}` : "Include all managed devices.",
    `Count matches${grouping ? " and group by " + grouping : ""}.${check.list ? " Include matching devices in the report." : ""}`,
    "Summarize counts with the selected model.",
  ];
  const countId = (field: DeviceCheck["breakdown"][number]) =>
    field === "operatingSystem" ? "by_platform" : "by_compliance";
  const breakdowns = Object.fromEntries(check.breakdown.map(field => [field, `{{ ${countId(field)}.output }}`]));
  const select = check.list
    ? ["deviceName", "operatingSystem", "complianceState", "lastSyncDateTime"]
    : [...new Set(["operatingSystem", ...check.breakdown, ...(check.compliance ? ["complianceState"] : []),
        ...(check.sync ? ["lastSyncDateTime"] : [])])];
  if (check.excludeKioskCategory) select.push("deviceCategoryDisplayName");
  const source = JSON.stringify({
    descriptor: {
      id: slug, name, description: steps.join(" "), version: "1.0.0", minAppVersion: "0.8.1",
      author: { name: "Local admin", handle: "local", verified: false },
      category: "devices", requiresEntraTier: "free", services: ["intune"], mode: "read",
    },
    skills: [
      { id: "inventory", format: "graph", label: steps[0], settings: {
        method: "GET", path: "/deviceManagement/managedDevices",
        select, scopes: [scope],
      } },
      { id: "matches", format: "transform", label: steps[1], settings: { kind: "filter-device-inventory", source: "{{ inventory.output }}", check } },
      ...check.breakdown.map(field => ({ id: countId(field), format: "transform", label: "Count by " + field,
        settings: { kind: "count-by-field", field, source: "{{ matches.output }}", missingBucket: "unknown" } })),
      { id: "summary", format: "llm", label: steps[3], settings: {
        system: "Summarize only the supplied counts. Do not infer causes or propose changes.",
        prompt: [name, "Matching devices {{ matches.output | size }}", ...Object.entries(breakdowns).map(([field, value]) => field + " " + value)].join("\n"),
        temperature: 0.1, maxTokens: 300,
      } },
    ],
    definition: { settings: [], triggers: [{ id: "manual", kind: "manual" }], result: {
      summary: "{{ summary.output.text }}", data: { count: "{{ matches.output | size }}", ...breakdowns, ...(check.list ? { devices: "{{ matches.output }}" } : {}) },
    } },
  }, null, 2);
  return { slug, name, steps, scope, source };
}

export function repeatedChecks(
  runs: RunRecord[], installed: AgentSummary[], tenant: TenantRecord, currentKey: (agent: AgentSummary) => string,
) {
  const keys = new Map(installed.filter(a => a.mode === "read" && !isPortableSkill(a.slug) && !a.schedule?.enabled && !a.manifestError).map(a => [a.slug, currentKey(a)]));
  const account = deviceCheckBinding(tenant);
  const groups = new Map<string, { runId: string; at: string; repeated: boolean }>();
  for (const run of runs) {
    if (run.status !== "completed" || run.dryRun || run.trigger === "schedule" || runInitiator(run) !== "person" ||
        run.origin || run.briefSource?.mode !== "read" || !run.assessmentKey || keys.get(run.agentSlug) !== run.assessmentKey ||
        !briefTenantRun(run, tenant)) continue;
    const key = digest([account, run.assessmentKey]);
    const prior = groups.get(key);
    const at = run.finishedAt ?? run.startedAt ?? run.queuedAt;
    if (!prior || at > prior.at) groups.set(key, { runId: run.id, at, repeated: !!prior });
    else if (prior.runId !== run.id) prior.repeated = true;
  }
  return [...groups].filter(([, value]) => value.repeated).map(([key, { runId }]) => ({ key, runId }));
}
