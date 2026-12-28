import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

import { GraphAccessDeniedError, type GraphRequestInput, type RunRecord, type TenantRecord } from "@openadminos/agent-sdk";
import { findRegistryAgentById, GRAPH_CLI_CLIENT_ID, toInstalledAgent } from "@openadminos/runtime";
import { createTestAppStateStore } from "../tests/app-state-store-fixture.js";
import { runReportJson, runReportMarkdown, runReportPlaintext } from "../src/shared/runReport.js";
import { formatPlainDeliveryMessage, formatTeamsDeliveryMessage } from "./run-delivery-format.js";

const path = "/reports/authenticationMethods/userRegistrationDetails";
const query = { $select: "id,userDisplayName,userPrincipalName", $filter: "isMfaCapable eq false", $top: "999" };
const time = "2026-12-01T10:00:00Z";
const tenant: TenantRecord = {
  id: "org", username: "admin@example.org", displayName: "Example", addedAt: time,
  homeAccountId: "admin", connectionId: "original",
  grantedScopes: ["graph:AuditLog.Read.All", "graph:IdentityRiskyUser.Read.All", "graph:Policy.Read.All"],
};
const run: RunRecord = {
  id: "audit", agentSlug: "mfa-gap-audit", tenantId: tenant.id, status: "completed", queuedAt: time, finishedAt: time,
  briefSource: { mode: "read", homeAccountId: tenant.homeAccountId, connectionId: tenant.connectionId, clientId: GRAPH_CLI_CLIENT_ID },
  logs: [], steps: [], result: {
    usersWithoutUsableMfa: [
      { id: "member", isMfaCapable: false }, { id: "guest", isMfaCapable: false },
      { id: "resolved", isMfaCapable: false }, { id: "capable", isMfaCapable: true },
    ],
    mfaGrantPolicies: [{ id: "policy" }],
  },
};

async function fixture(t: TestContext, response: (request: GraphRequestInput) => Promise<unknown>) {
  const dir = await mkdtemp(join(tmpdir(), "oa-mfa-names-"));
  const filePath = join(dir, "state.json");
  const save = (audit = run, account = tenant) => writeFile(filePath, JSON.stringify({
    activeProviderId: "ollama", installedAgents: [], activeTenantId: tenant.id, runs: [audit],
    tenants: [account, { ...tenant, id: "elsewhere" }],
  }));
  await save();
  const calls: GraphRequestInput[] = [];
  const store = createTestAppStateStore({
    filePath, userDataPath: dir, statsApiUrl: "",
    tokenStore: { read: async () => "", write: async () => {} },
    graphFactory: ({ tenantId, scopes }) => {
      assert.equal(tenantId, tenant.id);
      assert.deepEqual(scopes, ["AuditLog.Read.All"]);
      return {
        listManagedDevices: async () => assert.fail(),
        retireManagedDevice: async () => assert.fail(),
        request: async input => { calls.push(input); return response(input); },
      };
    },
  });
  t.after(async () => { store.close(); await rm(dir, { recursive: true, force: true }); });
  return { store, calls, save, persisted: () => readFile(filePath, "utf8") };
}

test("MFA names use only the filtered report, join by affected ID across pages and never enrich saved or delivered data", async t => {
  const { store, calls, persisted } = await fixture(t, async request => request.query?.$skiptoken ? {
    value: [{ id: "member", userDisplayName: " Local Name ", userPrincipalName: "private@example.org" }],
  } : {
    value: [
      { id: "guest", userDisplayName: " ", userPrincipalName: "guest@example.org" },
      ...["new", "capable", "policy"].map(id => ({ id, userDisplayName: "Outside the audit" })),
    ],
    "@odata.nextLink": "https://graph.microsoft.com/beta" + path + "?$skiptoken=another%2Bpage",
  });
  const before = await persisted();
  const original = await store.getRun(run.id);
  assert.equal(calls.length, 0);
  assert.deepEqual(await store.resolveMfaAccountNames(run.id), {
    status: "ok", accounts: [{ id: "guest", name: "guest@example.org" }, { id: "member", name: "Local Name" }],
  });
  assert.deepEqual(calls.map(({ method, path, query }) => ({ method, path, query })), [
    { method: "GET", path, query },
    { method: "GET", path, query: { ...query, $skiptoken: "another+page" } },
  ]);
  assert.equal(await persisted(), before);
  const saved = await store.getRun(run.id);
  assert.ok(saved);
  assert.deepEqual(saved, original);
  const agent = toInstalledAgent(findRegistryAgentById(run.agentSlug)!, new Date());
  for (const output of [runReportJson(saved), runReportMarkdown(saved), runReportPlaintext(saved),
    formatPlainDeliveryMessage(saved, agent, tenant), formatTeamsDeliveryMessage(saved, agent, tenant),
    JSON.stringify(await store.getAppState()), (await store.exportAuditLog({ format: "json" })).content]) {
    assert.doesNotMatch(output, /Local Name|guest@example.org|private@example.org|Outside the audit/);
  }
});

test("only completed local read audits bound to the active account and connection can resolve names", async t => {
  const { store, calls, save } = await fixture(t, async () => ({ value: [] }));
  const denied = { status: "unavailable" };
  assert.deepEqual(await store.resolveMfaAccountNames("missing"), denied);
  for (const override of [
    { agentSlug: "other" }, { tenantId: "elsewhere" }, { status: "failed" }, { dryRun: true },
    { briefSource: undefined }, { briefSource: { ...run.briefSource!, mode: "write" } },
    { briefSource: { ...run.briefSource!, clientId: "another-app" } },
    { executedOn: { kind: "sandbox" } }, { result: { usersWithoutUsableMfa: [{ id: "member" }] } },
  ] as Partial<RunRecord>[]) {
    await save({ ...run, ...override });
    assert.deepEqual(await store.resolveMfaAccountNames(run.id), denied);
  }
  for (const override of [{ homeAccountId: "another-admin" }, { connectionId: "new" }]) {
    await save(run, { ...tenant, ...override });
    assert.deepEqual(await store.resolveMfaAccountNames(run.id), denied);
  }
  for (const grantedScopes of [[], ["graph:AuditLog.Read.All"], ["graph:User.Read.All", "graph:Policy.Read.All"]]) {
    await save(run, { ...tenant, grantedScopes });
    assert.deepEqual(await store.resolveMfaAccountNames(run.id), { status: "permission" });
  }
  assert.equal(calls.length, 0);
});

test("MFA names discard partial results and never expose Graph, authentication or paging errors", async t => {
  const failure = new Error("private@example.org");
  const responses = [
    new GraphAccessDeniedError({ graphMessage: failure.message }), new Error("HTTP 401 private@example.org"),
    failure, { value: null },
    { value: [{ id: "guest", userDisplayName: "Private" }], "@odata.nextLink": "https://graph.microsoft.com/beta/users?$skiptoken=x" },
    { value: [], "@odata.nextLink": "https://example.org/beta" + path + "?$skiptoken=x" },
  ];
  const { store, calls } = await fixture(t, async () => {
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return next;
  });
  for (const status of ["permission", "sign-in", "error", "error", "error", "error"]) {
    assert.deepEqual(await store.resolveMfaAccountNames(run.id), { status });
  }
  assert.equal(calls.length, 6);
});

for (const action of ["cancel", "switch", "reconnect"] as const) {
  test("MFA names drop a late reply after " + action, async t => {
    let start!: () => void;
    let reply!: (page: unknown) => void;
    const started = new Promise<void>(resolve => { start = resolve; });
    const pending = new Promise<unknown>(resolve => { reply = resolve; });
    const { store, calls, save } = await fixture(t, async () => { start(); return pending; });
    const result = store.resolveMfaAccountNames(run.id);
    await started;
    if (action === "switch") {
      await store.setActiveTenant("elsewhere");
      await store.setActiveTenant(tenant.id);
    } else if (action === "reconnect") {
      await save(run, { ...tenant, connectionId: "replacement" });
    } else store.cancelMfaAccountNames();
    reply({ value: [{ id: "member", userDisplayName: "Private" }] });
    assert.deepEqual(await result, { status: "unavailable" });
    assert.ok(calls[0]?.signal?.aborted);
  });
}
