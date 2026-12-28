import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { providerCatalog, type AgentSchedule, type AgentScheduleInput } from "@openadminos/agent-sdk";
import { createTestAppStateStore } from "../tests/app-state-store-fixture.js";
import { nextCalendarRun } from "../src/shared/calendar.js";
import { scheduleDueAtMs, validateAgentSchedule } from "../src/shared/agent-schedule.js";
import { companionUpcomingSchedules, runDueCompanionSchedules } from "./companion-schedules.js";
import { ONE_TIME_SCHEDULE_CONSUMED } from "./scheduler-registration.js";

const weekly = { timeZone: "Europe/Berlin", time: "02:30", weekdays: [0] };
const once = { timeZone: "Europe/Berlin", time: "02:30", date: "2026-10-25" };
const slug = "team-script-draft";
const before = Date.parse("2026-10-24T11:00:00Z");
const first = "2026-10-25T00:30:00.000Z";

test("rejects ambiguous timing, invalid wall clocks, calendar days, zones and weekdays", () => {
  for (const calendar of [
    null, {}, { ...weekly, timeZone: "+01:00" }, { ...weekly, timeZone: "No/Such" },
    { ...weekly, time: "24:00" }, { ...weekly, time: "12:02:45" }, { ...weekly, time: ["08:00"] },
    { ...weekly, weekdays: [] }, { ...weekly, weekdays: [0, 0] }, { ...weekly, weekdays: [7] },
    { ...weekly, weekdays: [1.1] }, { ...weekly, date: once.date }, { ...once, date: "2026-02-29" },
    { ...once, date: "2026-2-2" }, { ...once, nextRunAt: first },
  ]) assert.throws(() => validateAgentSchedule({ enabled: true, calendar }));
  assert.throws(() => validateAgentSchedule({ enabled: true, intervalSeconds: 60, calendar: weekly }));
  for (const intervalSeconds of [0, 59, Infinity, 3600.5, 31_536_001])
    assert.throws(() => validateAgentSchedule({ enabled: true, intervalSeconds }));
  assert.throws(() => nextCalendarRun({ ...once, date: "2026-03-29" }, 0), /does not exist/);
  assert.throws(() => nextCalendarRun(once, Date.parse(first)), /future/);
  assert.equal(nextCalendarRun(once, before), first);
  assert.equal(nextCalendarRun({ ...once, timeZone: "Asia/Kathmandu", date: "2028-02-29" }, before), "2028-02-28T20:45:00.000Z");
  assert.equal(nextCalendarRun(weekly, Date.parse("2026-03-22T01:30Z")), "2026-04-05T00:30:00.000Z");
  const damaged = { enabled: true, calendar: weekly, nextRunAt: "2026-10-25T01:30:00.000Z" };
  assert.equal(scheduleDueAtMs({ schedule: damaged, installedAt: first }), Infinity);
});

async function fixture(t: TestContext, mode = "read", schedule?: AgentSchedule) {
  t.mock.timers.enable({ apis: ["Date"], now: before });
  const dir = await mkdtemp(join(tmpdir(), "e2e-agent-calendar-"));
  const filePath = join(dir, "state.json");
  const tenant = { id: "c172ec9d-a47c-466f-895b-7756f2eaa5e2", displayName: "Contoso",
    username: "admin@contoso.example", homeAccountId: "contoso-account", addedAt: "2026-06-01T10:00:00Z" };
  const agent = { id: slug, slug, name: "Team PowerShell draft", mode, description: "Test", category: "devices",
    tier: "agent", requiresEntraTier: "free", version: "1.0.1", services: [], scopes: [],
    author: { name: "OpenAdminOS" }, installedAt: new Date().toISOString(), schedule };
  const other = { ...tenant, id: "second", homeAccountId: "other-account" };
  await writeFile(filePath, JSON.stringify({
    activeTenantId: tenant.id, tenants: [tenant, other], activeProviderId: "lm-studio", installedAgents: [agent], runs: [],
    providerChosenByUser: true, automaticNetworkRequestsEnabled: false,
  }));
  let calls = 0;
  const consumed: Array<string | undefined> = [];
  let model = "fixture";
  const open = () => createTestAppStateStore({
    filePath, userDataPath: dir, statsApiUrl: "", appVersion: "0.8.1",
    onStateChanged({ reason, runId }) {
      if (reason === ONE_TIME_SCHEDULE_CONSUMED) consumed.push(runId);
    },
    tokenStore: { read: async () => "", write: async () => {} },
    providerListFactory: () => providerCatalog.filter(p => p.id === "lm-studio")
      .map(p => ({ ...p, status: "connected" as const, models: [model], defaultModel: model })),
    graphFactory: () => ({
      async listManagedDevices() { assert.fail("Unexpected read"); },
      async request() { assert.fail("Unexpected request"); },
      async retireManagedDevice() { assert.fail("Unexpected write"); },
    }),
    llmFactory: () => ({
      available: true, defaultModel: model,
      async complete() { calls++; return { text: "Scheduled report.", model }; },
      async *stream() { calls++; yield { delta: "Scheduled report.", accumulated: "Scheduled report.", done: true, model }; },
    }),
  });
  let store = open();
  t.after(async () => { store.close(); await rm(dir, { recursive: true, force: true }); });
  return {
    get store() { return store; },
    tenant, other, consumed,
    changeModel() { model = "new-model"; },
    reopen() { store.close(); store = open(); },
    async checkOneRun() {
      for (let i = 0; i < 100; i++) {
        const { runs } = await store.getAppState();
        assert.equal(runs.length, 1);
        assert.equal(runs[0].tenantId, tenant.id);
        assert.equal(runs[0].initiator, "schedule");
        if (runs[0].status === "failed") assert.fail(runs[0].error);
        if (runs[0].status === "completed") {
          assert.equal(calls, 1);
          return;
        }
        await delay(20);
      }
      assert.fail("Scheduled agent did not finish.");
    },
  };
}

test("saving the original calendar repairs a stale UTC slot without running early", async t => {
  const f = await fixture(t, "read", {
    enabled: true, calendar: once, nextRunAt: "2026-10-24T10:30:00.000Z", notifyOnFailure: false,
  });
  assert.equal((await f.store.getSchedulerStatus()).nextDueAt, undefined);
  await f.store.fireDueSchedules();
  assert.equal((await f.store.getAppState()).runs.length, 0);
  await f.store.updateAgentSchedule(slug, { enabled: true, calendar: once });
  f.reopen();
  const repaired = await f.store.getAgentSchedule(slug);
  assert.equal(repaired?.nextRunAt, first);
  assert.equal(repaired?.notifyOnFailure, false);
  assert.equal((await f.store.getSchedulerStatus()).nextDueAt, first);
  await f.store.fireDueSchedules();
  assert.equal((await f.store.getAppState()).runs.length, 0);
  t.mock.timers.setTime(Date.parse(first));
  await f.store.fireDueSchedules();
  await f.checkOneRun();
});

test("a one-time slot survives restart, waits for its organization and runs exactly once across competing ticks", async t => {
  const f = await fixture(t);
  await f.store.updateAgentSchedule(slug, { enabled: true, calendar: once,
    nextRunAt: "2001-01-01", organizationId: "forged", lastScheduledRunAt: "2001-01-01", notifyOnSuccess: false });
  const schedule = await f.store.getAgentSchedule(slug);
  assert.equal(schedule?.nextRunAt, first);
  assert.equal(schedule?.lastScheduledRunAt, undefined);
  assert.equal(schedule?.organizationId, "org-" + f.tenant.id);
  assert.equal((await f.store.getSchedulerStatus()).nextDueAt, first);
  await assert.rejects(f.store.startRun(slug, { trigger: "schedule" }), /not due/);
  await f.store.setActiveTenant(f.other.id);
  t.mock.timers.setTime(Date.parse(first) + 60_000);
  await f.store.fireDueSchedules();
  assert.equal((await f.store.getAppState()).runs.length, 0);
  await f.store.setActiveTenant(f.tenant.id);
  await f.store.updateAgentSchedule(slug, { enabled: true, calendar: once, notifyOnFailure: false });
  f.reopen();
  const state = await f.store.getAppState();
  assert.equal(companionUpcomingSchedules(state)[0]?.nextRunAt, first);
  assert.deepEqual(companionUpcomingSchedules(state)[0]?.calendar, once);
  await Promise.all([
    f.store.fireDueSchedules(), f.store.fireDueSchedules(),
    runDueCompanionSchedules(state, Date.now(), {
      startScheduledRun: async agent => { await f.store.startRun(slug, { trigger: "schedule" }, { dueSchedule: agent.schedule }); },
    }),
  ]);
  await f.checkOneRun();
  const after = await f.store.getAgentSchedule(slug);
  assert.equal(after?.enabled, false);
  assert.equal(after?.nextRunAt, undefined);
  assert.equal(after?.lastMissedRunAt, first);
  assert.equal(after?.notifyOnSuccess, false);
  assert.equal(after?.notifyOnFailure, false);
  assert.equal((await f.store.getSchedulerStatus()).nextDueAt, undefined);
  f.reopen();
  await f.store.fireDueSchedules();
  await f.checkOneRun();
  assert.deepEqual(f.consumed, [(await f.store.getAppState()).runs[0].id]);
  assert.equal(await f.store.hasEnabledBackgroundWork(), false);
  await assert.rejects(f.store.updateAgentSchedule(slug, { enabled: true, calendar: once }), /future/);
});

test("calendar edits recompute the slot, coalesce missed weeks and switch back to intervals", async t => {
  const f = await fixture(t);
  await f.store.updateAgentSchedule(slug, { enabled: true, intervalSeconds: 90 });
  await f.store.updateAgentSchedule(slug, { enabled: true, calendar: { ...weekly, time: "09:00" } });
  assert.equal((await f.store.getAgentSchedule(slug))?.nextRunAt, "2026-10-25T08:00:00.000Z");
  await f.store.updateAgentSchedule(slug, { enabled: true, calendar: weekly });
  assert.equal(await f.store.agentScheduleInterval(slug), "calendar");
  await assert.rejects(f.store.setAgentScheduleEnabled(slug, false), /this computer/);
  t.mock.timers.setTime(Date.parse("2026-11-18T00:00Z"));
  f.store.beginScheduleMove(slug);
  await f.store.fireDueSchedules();
  f.store.endScheduleMove(slug);
  f.store.setScheduleRunsElsewhere(() => ({ label: "Sandbox", reason: "runs", targetId: "box", organizationId: "test" }));
  await f.store.fireDueSchedules();
  assert.equal((await f.store.getAppState()).runs.length, 0);
  await assert.rejects(f.store.startRun(slug, { trigger: "schedule" }), /runs elsewhere/);
  await assert.rejects(f.store.updateAgentSchedule(slug, { enabled: true, calendar: once }), /Bring the schedule back/);
  f.store.setScheduleRunsElsewhere(undefined);
  await Promise.all([f.store.fireDueSchedules(), f.store.fireDueSchedules()]);
  await f.checkOneRun();
  assert.deepEqual(f.consumed, []);
  const next = await f.store.getAgentSchedule(slug);
  assert.equal(next?.nextRunAt, "2026-11-22T01:30:00.000Z");
  assert.equal(next?.lastMissedRunAt, first);
  await f.store.updateAgentSchedule(slug, { enabled: true, intervalSeconds: 120 });
  assert.equal((await f.store.getSchedulerStatus()).nextDueAt, "2026-11-18T00:02:00.000Z");
  assert.equal((await f.store.getAgentSchedule(slug))?.calendar, undefined);
});

test("a failed start consumes one attempt, including on simultaneous wakes", async t => {
  const { store, consumed } = await fixture(t);
  await store.updateAgentSchedule(slug, { enabled: true, calendar: once });
  t.mock.timers.setTime(Date.parse(first));
  t.mock.method(store, "startRun", async () => { throw new Error("Provider offline."); });
  t.mock.method(console, "error", () => {});
  await Promise.all([store.fireDueSchedules(), store.fireDueSchedules()]);
  await store.fireDueSchedules();
  const { runs } = await store.getAppState();
  assert.equal(runs.length, 1);
  assert.equal(runs[0].status, "failed");
  assert.deepEqual(consumed, [runs[0].id]);
  assert.equal(await store.hasEnabledBackgroundWork(), false);
  assert.equal((await store.getAgentSchedule(slug))?.enabled, false);
});

test("destination review pauses the slot and prevents a duplicated fall-back hour", async t => {
  const f = await fixture(t);
  await f.store.updateAgentSchedule(slug, { enabled: true, calendar: weekly });
  f.changeModel();
  t.mock.timers.setTime(Date.parse(first) + 30_000);
  await f.store.fireDueSchedules();
  await f.store.fireDueSchedules();
  assert.equal((await f.store.getAppState()).runs.length, 1);
  assert.match((await f.store.getAgentSchedule(slug))?.lastSkipReason ?? "", /destination changed/);
  await f.store.updateAgentSchedule(slug, { enabled: true, calendar: weekly, reviewModelDestination: true });
  assert.equal((await f.store.getAgentSchedule(slug))?.nextRunAt, "2026-11-01T01:30:00.000Z");
});

test("calendar timing cannot relax write confirmation or be combined with an interval", async t => {
  const { store } = await fixture(t, "write");
  await assert.rejects(store.updateAgentSchedule(slug, { enabled: true, calendar: weekly }), /read-only/);
  await assert.rejects(store.updateAgentSchedule(slug, { enabled: true, calendar: weekly, intervalSeconds: 60 } as unknown as AgentScheduleInput), /either/);
  assert.equal(await store.getAgentSchedule(slug), undefined);
});
