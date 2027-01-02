import { describe, expect, it } from "vitest";
import type { RunRecord, TenantRecord } from "@openadminos/agent-sdk";
import { createMockAgent, createMockAppState, mockTenant } from "../test/test-utils";
import { briefTenantRun, dailyBrief, dailyBriefText } from "./daily-brief";

const now = Date.parse("2026-12-26T14:00:00Z");
const at = (hours: number) => new Date(now + hours * 3_600_000).toISOString();
const tenant: TenantRecord = {
  ...mockTenant, connectionId: "connection", appRegistration: { kind: "custom", clientId: "app" },
};
const binding = { homeAccountId: tenant.homeAccountId, connectionId: "connection", clientId: "app", mode: "read" as const };
function run(id: string, hour: number, patch: Partial<RunRecord> = {}): RunRecord {
  return {
    id, tenantId: tenant.id, agentSlug: "compliance-overview", assessmentKey: "settings-a",
    queuedAt: at(hour - 0.1), finishedAt: at(hour), status: "completed", briefSource: binding,
    logs: [], steps: [], summary: "Private model prose", result: { counts: { noncompliant: 2 } }, ...patch,
  };
}
const state = (runs: RunRecord[]) => createMockAppState({
  tenants: [tenant], runs, activeOrganizationId: "org-tenant-1",
  organizations: [{ id: "org-tenant-1", name: "Contoso", createdAt: at(-500), connections: { microsoft365: { tenantId: tenant.id } } }],
});

describe("Daily brief", () => {
  it("only compares the same configuration, locally, in this connection, in completion order", () => {
    const current = run("latest", -1, { result: { counts: { noncompliant: "12" } } });
    const data = state([
      run("prior", -30), current, run("older", -31), run("other-settings", -28, { assessmentKey: "b" }),
      run("overlap", -1.05), run("dry", -0.5, { dryRun: true }),
      run("office", -0.3, { office: { personaId: "persona", missionId: "m", step: 0 } }),
      run("bad-time", -0.2, { finishedAt: "missing" }), run("future", 1),
    ]);
    const result = dailyBrief(data, now);
    expect(result.alerts).toMatchObject([{
      id: "read:latest", title: "Noncompliant devices · 12 (+10)", href: "/runs/latest",
      previous: { runId: "prior", at: Date.parse(at(-30)) },
    }]);
    expect(result.headline).toBe("2 completed checks · 1 alert");
    const text = dailyBriefText(data, now);
    expect(text).toContain(result.alerts[0].title);
    expect(text).toContain("run prior");
    expect(text).not.toContain("Private model prose");
    expect(dailyBrief(state([current]), now + 23 * 3_600_000).items).toEqual([]);
  });

  it("keeps a sustained overnight increase visible across repeat reads until its baseline rolls forward", () => {
    const higher = { result: { counts: { noncompliant: 9 } } };
    const data = state([run("start", -24), run("increase", -8, higher), run("repeat", -1, higher)]);
    const result = dailyBrief(data, now);
    expect(result.alerts).toMatchObject([{ title: "Noncompliant devices · 9 (+7)", previous: { runId: "start" } }]);
    expect(result.nextUpdate).toEqual(Date.parse(at(16)));
    expect(dailyBrief(data, result.nextUpdate).alerts).toEqual([]);
    expect(dailyBrief(state([run("start", -12), ...data.runs.slice(1)]), now).alerts)
      .toMatchObject([{ title: "Noncompliant devices · 9 (+7)", previous: { runId: "start" } }]);
  });

  it("rejects foreign, contradictory, unbound and sandbox sources even as a baseline", () => {
    const invalid = [
      { tenantId: "tenant-2" }, { briefSource: undefined },
      { briefSource: { ...binding, homeAccountId: "other" } },
      { briefSource: { ...binding, connectionId: "replaced" } },
      { briefSource: { ...binding, clientId: "other" } },
      { rbacConnection: { ...binding, connectionId: "replaced" } },
      { attestedBy: { sandboxId: "s", pairingKeyFingerprint: "fixture", checkpointSeq: 1, verifiedAt: at(-3) } },
      { chatSource: { conversationId: "c", requestId: "r", accountId: "other", connectionId: "connection", fingerprint: "hash" } },
      { executedOn: { kind: "sandbox" as const, model: "fixture", sandboxId: "s", organizationId: "org-tenant-1", name: "Lab" } },
    ].map((patch, i) => run("hidden-" + i, -3, patch));
    for (const candidate of invalid) expect(briefTenantRun(candidate, tenant)).toBe(false);
    const data = state([...invalid, run("only", -2)]);
    expect(dailyBrief(data, now).items).toMatchObject([{ detail: expect.stringContaining("No comparable earlier count.") }]);
    expect(dailyBriefText(data, now)).not.toContain("hidden");
    for (const patch of [
      { activeTenantId: undefined }, { activeOrganizationId: "other" },
      { tenants: [tenant, { ...tenant, homeAccountId: "other" }] },
      { organizations: [...data.organizations!, { ...data.organizations![0], id: "another-org" }] },
      { tenantCleanups: [{ tenantId: tenant.id, displayName: "Contoso", removedAt: at(-1) }] },
    ]) expect(dailyBrief({ ...data, ...patch }, now).active).toBe(false);
  });

  it("does not infer trends from other settings or failed, partial or malformed evidence", () => {
    for (const counts of [{}, { noncompliant: null }, { noncompliant: " " }, { noncompliant: -2 }, { noncompliant: 1.5 }, { noncompliant: 21 }]) {
      const result = dailyBrief(state([
        run("before", -28), run("current", -1, { result: { counts, totalDevices: 20 } }),
      ]), now);
      expect(result.alerts).toEqual([]);
      expect(result.items[0].detail).toContain("Count unavailable");
    }
    const result = dailyBrief(state([
      run("before", -28, { assessmentKey: "old" }),
      run("current", -1, { result: { counts: { noncompliant: 14 } }, changeState: "changed" }),
    ]), now);
    expect(result.alerts).toEqual([]);
    expect(result.items[0].previous).toBeUndefined();
  });

  it("counts mutually exclusive inactivity bands and scopes audit timestamps independently of report age", () => {
    const result = dailyBrief(state([
      run("audit", -1, { agentSlug: "tenant-change-audit", result: { recentSample: [
        { activityDateTime: at(-3) }, { activityDateTime: at(-26) }, { activityDateTime: at(1) }, {},
      ] } }),
      run("device", -2, { agentSlug: "find-inactive-devices", result: { inactiveCounts: { warn: 3, stale: 5, retire: 0 } } }),
    ]), now);
    expect(result.items[0].detail).toContain("1 of 4 sampled events");
    expect(result.items[0].detail).toContain("2 with unavailable dates");
    expect(result.items[1].title).toBe("Inactive devices · 8");
  });

  it("surfaces the latest failure once, clears it on a successful replacement and separates decisions", () => {
    const failed = run("fail", -2, { status: "failed" });
    const review = run("plan", -4, { briefSource: { ...binding, mode: "write" }, status: "awaiting-confirmation" });
    const data = state([failed, run("older", -3, { status: "failed" }), review]);
    expect(dailyBrief(data, now).items).toMatchObject([{ id: "failed:fail", alert: true }]);
    expect(dailyBriefText(data, now)).toContain("1 run needs attention in Runs");
    const after = dailyBrief(state([...data.runs, run("success", -1)]), now);
    expect(after.alerts).toEqual([]);
    expect(after.items).toMatchObject([{ id: "read:success" }]);
    const replacement = run("replacement", -1, { assessmentKey: "new-version" });
    expect(dailyBrief(state([replacement, failed]), now).alerts).toEqual([]);
    expect(dailyBrief(state([failed, { ...replacement, dryRun: true }]), now).alerts).toMatchObject([{ id: "failed:fail" }]);
    expect(dailyBrief(state([failed, { ...replacement, agentSlug: "other" }]), now).alerts).toMatchObject([{ id: "failed:fail" }]);
    expect(dailyBrief(state([failed, { ...replacement, status: "failed" }]), now).alerts).toMatchObject([{ id: "failed:replacement" }]);
  });

  it("limits schedule alerts to this organization's due or blocked reads, excludes work in progress", () => {
    const schedule = { enabled: true, organizationId: "org-tenant-1", lastScheduledRunAt: at(-2), intervalSeconds: 3600 };
    const installedAgents = [
      createMockAgent({ mode: "read", slug: "first", schedule }),
      createMockAgent({ mode: "read", slug: "paused", schedule: { ...schedule, lastSkipReason: "private details" } }),
      createMockAgent({ mode: "read", slug: "other", schedule: { ...schedule, organizationId: "org-other" } }),
      createMockAgent({ mode: "read", slug: "new", installedAt: at(-0.2), schedule: { ...schedule, lastScheduledRunAt: undefined } }),
      createMockAgent({ mode: "read", slug: "busy", schedule }),
      createMockAgent({ mode: "read", slug: "remote", schedule }),
      createMockAgent({ mode: "read", slug: "held", schedule: { ...schedule, lastSkipReason: "held remotely" } }),
      createMockAgent({ mode: "write", slug: "writes", schedule }),
    ].map(a => ({ ...a, id: a.slug }));
    const data = { ...state([run("running", -0.1, { status: "running", agentSlug: "busy" })]), installedAgents,
      localScheduleIds: ["first", "paused", "other", "new", "busy", "writes"] };
    const result = dailyBrief(data, now);
    expect(result.alerts.map(item => item.href).sort()).toEqual(["/agents/first?action=schedule", "/agents/paused?action=schedule"]);
    expect(result.nextUpdate).toEqual(Date.parse(at(0.8)) + 60_000);
    expect(dailyBriefText(data, now)).not.toContain("private details");
    expect(result.coverage).toContain("Local timing unavailable for 2.");
    expect(dailyBrief({ ...data, localScheduleIds: undefined }, now).alerts).toEqual([]);
    expect(dailyBrief({ ...data, localScheduleIds: [] }, now).alerts).toEqual([]);
    expect(dailyBrief(data, Date.parse(at(1))).alerts.length).toEqual(3);
  });
});

it("uses the saved calendar time for overdue checks even without an interval anchor", () => {
  const schedule = { enabled: true, organizationId: "org-tenant-1", nextRunAt: at(1),
    calendar: { time: "15:00", date: "2026-12-26", timeZone: "UTC" } };
  const data = { ...state([]), installedAgents: [createMockAgent({ mode: "read", id: "local", schedule })], localScheduleIds: ["local"] };
  expect(dailyBrief(data, now).nextUpdate).toBe(Date.parse(at(1)) + 60_000);
  expect(dailyBrief(data, Date.parse(at(2))).alerts[0]?.title).toContain("Local check overdue");
});
