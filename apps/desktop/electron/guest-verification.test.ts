import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { providerCatalog, SERVICE_PARTS, type GraphRequestInput, type RunRecord, type TenantRecord } from "@openadminos/agent-sdk";
import { createGraphAdapter } from "@openadminos/runtime";
import { createTestAppStateStore } from "../tests/app-state-store-fixture.js";
import { IntelligenceSqliteStore } from "./intune-chat/sqlite-store.js";
import { definitionForResource } from "./intune-chat/planner.js";
import { assertGuestConnection, initialGuestVerification, verifyGuestDisables } from "./guest-verification.js";
import type { RunGraphExecution, RunPersistedState, RunServiceHost } from "./runs.js";

const slug = "stale-guest-cleanup";
const tenant: TenantRecord = {
  id: "c172ec9d-a47c-466f-895b-7756f2eaa5e2", displayName: "Example", username: "admin@example.invalid",
  homeAccountId: "account", connectionId: "sign-in", addedAt: "2026-06-01T10:00:00.000Z", entraTier: "p1",
  grantedScopes: SERVICE_PARTS.flatMap(p => p.scopes.map(s => "graph:" + s.name)),
};
const id = "40ca3307-95b2-48f6-85be-73680ff31111";
const id2 = "40ca3307-95b2-48f6-85be-73680ff32222";
const user = { id, userType: "Guest", accountEnabled: false };
const action = (objectId: string) => ({
  kind: "graph-write", id: "action-" + objectId, label: "Disable guest", metadata: { userId: objectId },
  request: { method: "PATCH" as const, path: "/users/" + objectId, body: { accountEnabled: false } },
});
const run = {
  id: "example", agentSlug: slug, status: "completed", confirmedAt: tenant.addedAt, tenantId: tenant.id,
  briefSource: { mode: "write", connectionId: tenant.connectionId, homeAccountId: tenant.homeAccountId },
  plan: { actions: [action(id)], confirmationPhrase: "DISABLE 1 GUESTS", summary: "Disable one guest." },
  result: { mode: "real", retiredDeviceIds: ["/users/" + id], failed: [], successCount: 1, failureCount: 0, total: 1 },
  steps: [], logs: [], queuedAt: tenant.addedAt,
} satisfies RunRecord;

function fixture(payload: () => unknown) {
  const calls: GraphRequestInput[] = [];
  const selected: string[][] = [];
  const state: RunPersistedState = {
    activeProviderId: "ollama", activeTenantId: tenant.id, tenants: [structuredClone(tenant)], runs: [run],
    installedAgents: [{ slug, mode: "write", scopes: ["User.Read.All"] }] as RunPersistedState["installedAgents"],
  };
  const host = {
    read: async () => state,
    buildGraph: async (tenantId: string, scopes: string[], execution: RunGraphExecution) => {
      selected.push(scopes);
      assert.equal(tenantId, tenant.id);
      assert.equal(execution.allowInteractive, false);
      return {
        tenantId, tenantSession: { tenantId }, createGraph: () => ({
          request: async (input: GraphRequestInput) => { calls.push(input); return payload(); },
        }),
      };
    },
  } as unknown as RunServiceHost;
  return { calls, selected, state, host };
}

test("reports only a disabled guest at the reviewed ID as matched", async () => {
  for (const [result, status] of [
    [{ ...user, id: id.toUpperCase() }, "matched"],
    [{ ...user, accountEnabled: true }, "different"],
    [{ ...user, accountEnabled: null }, "unknown"],
    [{ ...user, userType: "Member" }, "unknown"],
    [{ ...user, id: id2 }, "unknown"],
    [{ ...user, accountEnabled: "false" }, "unknown"],
    [null, "unknown"],
    [new Error("Do not disclose this Graph response."), "unknown"],
  ] as const) {
    const h = fixture(() => { if (result instanceof Error) throw result; return result; });
    const check = await verifyGuestDisables(h.host, run, new AbortController().signal);
    assert.equal(check.status, status);
    assert.equal(check.checks[0]?.status, status);
    assert.doesNotMatch(JSON.stringify(check), /Do not disclose/);
    assert.deepEqual(h.selected, [["User.Read.All"]]);
    const read = { method: "GET", path: "/users/" + id, query: { $select: "id,userType,accountEnabled" } };
    assert.deepEqual(h.calls.map(({ method, path, query }) => ({ method, path, query })),
      status === "different" ? [read, read] : [read]);
  }
});

test("rechecks a stale enabled result once without repeating the disable or reading matched guests again", async () => {
  const rows = [{ ...user, accountEnabled: true }, { ...user, id: id2 }, user];
  const h = fixture(() => rows.shift());
  const check = await verifyGuestDisables(h.host, {
    ...run, plan: { ...run.plan, actions: [action(id), action(id2)] },
    result: { ...run.result, retiredDeviceIds: ["/users/" + id, "/users/" + id2], successCount: 2, total: 2 },
  }, new AbortController().signal);
  assert.equal(check.status, "matched");
  assert.deepEqual(h.calls.map(c => c.method + " " + c.path), [id, id2, id].map(i => "GET /users/" + i));
});

test("refuses ambiguous, mismatched and unbound guest receipts without discovery or reads", async () => {
  for (const props of [
    { dryRun: true }, { status: "cancelled" as const }, { confirmedAt: undefined }, { origin: "external-proposal" as const },
    { result: { ...run.result, mode: "simulated" } }, { agentSlug: "other" },
    { executedOn: { kind: "sandbox" } as RunRecord["executedOn"] },
  ]) assert.equal(initialGuestVerification({ ...run, ...props }), undefined);
  const h = fixture(() => user);
  for (const other of [
    { ...run, briefSource: undefined },
    { ...run, result: { ...run.result, retiredDeviceIds: ["/users/" + id2] } },
    { ...run, plan: { ...run.plan, actions: [action("../groups")] } },
    { ...run, plan: { ...run.plan, actions: [{ ...action(id), metadata: { userId: id2 } }] } },
    { ...run, plan: { ...run.plan, actions: [{ ...action(id), request: { ...action(id).request, body: { accountEnabled: true } } }] } },
    { ...run, plan: { ...run.plan, actions: Array(51).fill(action(id)) } },
  ]) assert.equal((await verifyGuestDisables(h.host, other, new AbortController().signal)).status, "unknown");
  for (const other of [
    { ...tenant, homeAccountId: "other" }, { ...tenant, connectionId: "new" }, { ...tenant, grantedScopes: [] },
    { ...tenant, appRegistration: { clientId: "other" } as TenantRecord["appRegistration"] },
  ]) {
    h.state.tenants[0] = other;
    assert.throws(() => assertGuestConnection(h.state, run), /review a new guest cleanup plan/);
    assert.equal((await verifyGuestDisables(h.host, run, new AbortController().signal)).status, "unknown");
  }
  assert.deepEqual(h.selected, []);
  assert.deepEqual(h.calls, []);
});

test("never asks for undeclared access or opens a consent prompt for a verification read", async () => {
  const h = fixture(() => user);
  h.state.installedAgents[0]!.scopes = ["User.ReadWrite.All"];
  assert.equal((await verifyGuestDisables(h.host, run, new AbortController().signal)).status, "unknown");
  h.state.installedAgents[0]!.scopes = ["User.Read.All"];
  h.state.tenants[0]!.grantedScopes = tenant.grantedScopes!.filter(scope => !/User\.Read\.All$/.test(scope));
  assert.equal((await verifyGuestDisables(h.host, run, new AbortController().signal)).status, "unknown");
  assert.deepEqual(h.selected, []);
  assert.deepEqual(h.calls, []);
});

test("stops and discards an in-flight response on switching organization or cancelling", async () => {
  for (const cancel of [true, false]) {
    const controller = new AbortController();
    const h = fixture(() => {
      if (cancel) controller.abort();
      else h.state.activeTenantId = "other";
      return user;
    });
    const check = await verifyGuestDisables(h.host, {
      ...run, plan: { ...run.plan, actions: [action(id), action(id2)] },
      result: { ...run.result, retiredDeviceIds: ["/users/" + id, "/users/" + id2], successCount: 2, total: 2 },
    }, controller.signal);
    assert.equal(check.status, "unknown");
    assert.deepEqual(check.checks.map(item => item.status), ["unknown", "unknown"]);
    assert.equal(h.calls.length, 1);
  }
});

test("a typed approval sends each PATCH once, invalidates the cache before read-back and preserves partial results", async () => {
  const dir = await mkdtemp(join(tmpdir(), "openadminos-guest-verification-"));
  const filePath = join(dir, "state.json");
  const registry = fileURLToPath(new URL("../../../agents/", import.meta.url));
  const index = JSON.parse(await readFile(join(registry, "index.json"), "utf8"));
  const agent = index.agents.find((row: { slug: string }) => row.slug === slug);
  await writeFile(filePath, JSON.stringify({
    activeTenantId: tenant.id, tenants: [tenant], runs: [],
    installedAgents: [{ ...agent, registryId: slug, registryPath: join(registry, slug), installedAt: tenant.addedAt }],
    activeProviderId: "ollama", activeModelByProviderId: { ollama: "fixture" }, providerChosenByUser: true,
    retrievalAutoInstall: false, automaticNetworkRequestsEnabled: false,
  }));
  const requests: string[] = [];
  const throttled = "40ca3307-95b2-48f6-85be-73680ff33333";
  const cache = new IntelligenceSqliteStore(join(dir, "openadminos.db"));
  const refreshedAt = new Date().toISOString();
  cache.replaceGraphResources({ tenantId: tenant.id, resource: "users", label: "Users", scopeSet: ["User.Read.All"],
    rows: [{ ...user, accountEnabled: true }], refreshedAt });
  const lastRefresh = () => cache.getGraphCacheStatus(tenant.id, [definitionForResource("users")])[0]?.refreshedAt;
  let atReadBack: string | undefined;
  const open = () => createTestAppStateStore({
    filePath, userDataPath: dir, statsApiUrl: "", appVersion: "0.8.1",
    tokenStore: { read: async () => "", write: async () => {} },
    providerListFactory: () => providerCatalog.filter(p => p.id === "ollama")
      .map(p => ({ ...p, status: "connected" as const, models: ["fixture"], defaultModel: "fixture" })),
    llmFactory: () => ({
      available: true, defaultModel: "fixture",
      async complete() { return { text: "Review this guest.", model: "fixture" }; },
      async *stream() { yield { delta: "Review.", accumulated: "Review.", done: true, model: "fixture" }; },
    }),
    graphFactory: ({ writeAudit, scopes, signal }) => createGraphAdapter({
      writeAudit, signal, tokenProvider: async () => "fixture",
      fetchImpl: async (url, init) => {
        const { pathname, searchParams } = new URL(String(url));
        const path = pathname.replace(/^\/(v1\.0|beta)/, "");
        const method = init?.method ?? "GET";
        requests.push(method + " " + path);
        if (path === "/users" && method === "GET") return Response.json({
          value: [id, id2, throttled].map((guestId, i) => ({
            id: guestId, userType: "Guest", displayName: "Test " + i, userPrincipalName: "guest" + i + "@example.invalid",
            accountEnabled: true, externalUserState: "Accepted", signInActivity: { lastSignInDateTime: "2020-01-0" + (i + 1) + "T00:00:00Z" },
          })),
        });
        if (method === "PATCH") {
          assert.deepEqual(JSON.parse(String(init?.body)), { accountEnabled: false });
          if (path === "/users/" + throttled) return new Response("Throttled", { status: 429, headers: { "Retry-After": "0" } });
          return path === "/users/" + id ? new Response(null, { status: 204 }) : Response.json({ error: { code: "Denied" } }, { status: 403 });
        }
        atReadBack = lastRefresh();
        assert.equal(path, "/users/" + id);
        assert.equal(searchParams.get("$select"), "id,userType,accountEnabled");
        assert.deepEqual(scopes, ["User.Read.All"]);
        return Response.json(user);
      },
    }),
  });
  const expected = ["GET /users", "GET /users", "PATCH /users/" + id, "PATCH /users/" + id2,
    "PATCH /users/" + throttled, "GET /users/" + id];
  let store = open();
  try {
    const boundary = { activeOrganizationOnly: true };
    const queued = await store.startRun(slug, { tenantId: tenant.id }, boundary);
    const until = async (condition: (current: RunRecord) => boolean) => {
      for (let i = 0; i < 300; i++) {
        const current = await store.getRun(queued.id);
        if (current && condition(current)) return current;
        if (current?.status === "failed") assert.fail(current.error ?? current.summary);
        await delay(50);
      }
      assert.fail("Guest run did not reach expected state.");
    };
    const pending = await until(current => current.status === "awaiting-confirmation");
    assert.equal(pending.plan?.confirmationPhrase, "DISABLE 3 GUESTS");
    await assert.rejects(store.confirmRun(queued.id, "DISABLE 1 GUESTS", boundary), /does not match/);
    assert.deepEqual(requests, ["GET /users"]);
    assert.equal(lastRefresh(), refreshedAt);
    await store.confirmRun(queued.id, "DISABLE 3 GUESTS", boundary);
    const done = await until(current => !!current.guestVerification?.checks.length);
    assert.equal(done.status, "completed");
    assert.equal(done.guestVerification?.status, "unknown");
    assert.deepEqual(done.guestVerification?.checks.map(c => c.status), ["matched", "unknown", "unknown"]);
    assert.match(done.guestVerification?.detail ?? "", /1 of 3.*2 changes unconfirmed/);
    assert.match(done.guestVerification?.checks[1]?.detail ?? "", /not confirmed/);
    assert.deepEqual(requests, expected);
    assert.equal(atReadBack, "1970-01-01T00:00:00.000Z");
    store.close();
    store = open();
    assert.deepEqual((await store.getRun(queued.id))?.guestVerification, done.guestVerification);
    await assert.rejects(store.confirmRun(queued.id, "DISABLE 3 GUESTS", boundary), /not awaiting confirmation/);
    assert.deepEqual(requests, expected);
  } finally {
    store.close();
    cache.close();
    await rm(dir, { recursive: true, force: true });
  }
});
