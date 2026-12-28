import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";

import { SERVICE_PARTS, providerCatalog, type GraphRequestInput, type RunGraphApi } from "@openadminos/agent-sdk";
import { createTestAppStateStore } from "../../tests/app-state-store-fixture.js";
import { ChatStepRecorder } from "./chat-steps.js";
import { investigateDevice, planDeviceInvestigation } from "./device-investigation.js";
import { IntelligenceSqliteStore } from "./sqlite-store.js";
import type { IntuneChatToolContext } from "./tools.js";

const now = new Date("2026-12-19T13:15:00Z");
const guid = (n: number) => "bb33a530-50cd-4811-bd2e-" + String(n).padStart(12, "0");
const tenant = guid(1);
const managed = guid(2);
const directory = guid(3);
const root = "/deviceManagement/managedDevices";
const question = 'Why is device "FIN-05" noncompliant?';
const item = { id: managed, deviceName: "fin-05", azureADDeviceId: directory.toUpperCase(),
  complianceState: "noncompliant", lastSyncDateTime: "2026-12-19T12:30:00Z", partnerReportedThreatState: "secured" };
const scopes = ["DeviceManagementManagedDevices.Read.All", "DeviceManagementConfiguration.Read.All", "Device.Read.All", "SecurityAlert.Read.All"];
const policy = { id: guid(4), displayName: "Windows", state: "nonCompliant" };
const evidence = { "@odata.type": "#microsoft.graph.security.deviceEvidence", azureAdDeviceId: directory };
const alert = { id: "alert-1", severity: "high", status: "new", createdDateTime: now.toISOString(), tenantId: tenant,
  evidence: [evidence], description: "Never reproduce this alert body" };

function fixture(overrides: Record<string, unknown> = {}) {
  const requests: GraphRequestInput[] = [];
  const authorities: string[][] = [];
  const graph: RunGraphApi = {
    listManagedDevices: async () => assert.fail("Unexpected inventory refresh"),
    retireManagedDevice: async () => assert.fail("Unexpected write"),
    request: async input => {
      requests.push(input);
      const key = input.path.split("/").at(-1)!;
      if (key in overrides) {
        if (overrides[key] instanceof Error) throw overrides[key];
        return overrides[key];
      }
      switch (key) {
        case "managedDevices": return { value: [item] };
        case managed: return item;
        case "deviceCompliancePolicyStates": return { value: [policy] };
        case "settingStates": return { value: [
          { settingName: "Secure boot", state: "nonCompliant", userName: "Never reproduce this identity" },
          { settingName: "Unrelated compliant setting", state: "compliant" },
        ] };
        case "deviceConfigurationStates": return { value: [{ id: guid(5), displayName: "Baseline", state: "conflict" }] };
        case "autopilotEvents": return { value: [
          { deviceId: directory, deploymentState: "failure", eventDateTime: now.toISOString() },
          { deviceId: guid(9), managedDeviceName: item.deviceName, deploymentState: "unrelated" },
        ] };
        case "devices": return { value: [{ id: guid(6), deviceId: directory, accountEnabled: true, isManaged: true, isCompliant: false }] };
        case "alerts_v2": return { value: [alert, { ...alert, id: "wrong-tenant", tenantId: guid(8) },
          { ...alert, id: "wrong-id", evidence: [{ ...evidence, azureAdDeviceId: managed, deviceDnsName: item.deviceName }] },
          { ...alert, id: "wrong-type", evidence: [{ ...evidence, "@odata.type": "#microsoft.graph.security.userEvidence" }] },
        ] };
        default: throw Error("Unexpected path");
      }
    },
  };
  const ctx = { tenantId: tenant, grantedScopes: new Set(scopes), graphForScopes: async (rights: string[]) => {
    authorities.push(rights);
    return graph;
  } } as unknown as IntuneChatToolContext;
  const steps = new ChatStepRecorder();
  const ask = (q = question, check = async () => {}) => investigateDevice(planDeviceInvestigation(q)!, ctx, steps, now, check);
  return { ctx, ask, graph, requests, steps, authorities };
}

it("resolves one exact Intune name or ID, leaving fleet and general guidance to existing routes", () => {
  for (const q of [question, "Why is FIN-05 marked as non-compliant?", "Diagnose compliance for device FIN-05",
    'Investigate why device "FIN-05" is not compliant']) assert.deepEqual(planDeviceInvestigation(q), { name: "FIN-05" }, q);
  assert.deepEqual(planDeviceInvestigation('Why is device "Finance room" noncompliant?'), { name: "Finance room" });
  assert.deepEqual(planDeviceInvestigation('Investigate compliance for "Windows 11 devices"'), { name: "Windows 11 devices" });
  assert.deepEqual(planDeviceInvestigation("Investigate compliance for FIN-devices"), { name: "FIN-devices" });
  assert.deepEqual(planDeviceInvestigation('Investigate compliance for device "groups"'), { name: "groups" });
  assert.deepEqual(planDeviceInvestigation("Investigate compliance for device named groups"), { name: "groups" });
  assert.deepEqual(planDeviceInvestigation("Investigate compliance for Intune device ID " + managed.toUpperCase()), { id: managed });
  for (const q of ["Why are these devices noncompliant?", "List noncompliant devices", "How do I investigate compliance for FIN-05?",
    "Investigate compliance issues for Windows 11 devices", "Investigate compliance for co-managed devices",
    "Investigate compliance for Windows 11 PCs", "Diagnose compliance on Windows 10 laptops",
    "Investigate compliance for co-managed endpoints",
    "Investigate compliance for Windows 11 devices in Finance", 'Investigate compliance for Windows 11 devices in "Finance"',
    "Investigate compliance for Windows 11 desktops", "Investigate compliance for device groups",
    "Investigate compliance for device group Finance", "Investigate compliance for Windows 11 workstations with errors",
    "Investigate compliance for tablets in Building 7",
    "Why did sign-ins fail for device FIN-05?", "Retire noncompliant devices"]) assert.equal(planDeviceInvestigation(q), undefined, q);
});

it("refuses ambiguous targets and restrictions before any call", async () => {
  const f = fixture();
  for (const q of ["Why is my device noncompliant?", "Why is this device noncompliant?",
    "Investigate compliance for device A and B", 'Why is device "A" or "B" noncompliant?',
    "Investigate compliance for device FIN-05 and other devices", 'Investigate compliance for "FIN-05" and other devices',
    "Investigate compliance for FIN-05 and other devices",
    "Why is FIN-05 noncompliant since Monday?", "Why is device FIN-05 noncompliant for Alex?",
    "Investigate compliance for Intune device ID ../users", 'Why is device "foo?skip=1" noncompliant?',
    "Why is device FIN-05 noncompliant, and how did the rollout go?"]) {
    assert.deepEqual(planDeviceInvestigation(q), {}, q);
    assert.match((await f.ask(q)).content, /Which device/);
  }
  f.ctx.grantedScopes = new Set(scopes.slice(1));
  assert.match((await f.ask()).content, /DeviceManagementManagedDevices.Read.All.*Intune devices and configuration/i);
  assert.equal(f.requests.length, 0);
});

it("uses the service scopes and stable IDs, discarding unlinked alerts, deployments and personal fields", async () => {
  const f = fixture();
  const a = await f.ask();
  assert.equal(f.requests.length, 7);
  assert.ok(f.requests.every(r => r.method === "GET"));
  assert.deepEqual(f.authorities, [0, 1, 1, 1, 0, 2, 3].map(i => [scopes[i]]));
  assert.equal(f.requests[0]?.query?.$filter, "deviceName eq 'FIN-05'");
  assert.equal(f.requests[2]?.path, root + "/" + managed + "/deviceCompliancePolicyStates/" + policy.id + "/settingStates");
  assert.equal(f.requests[5]?.query?.$filter, "deviceId eq '" + directory + "'");
  assert.equal(a.sources?.length, 7);
  assert.match(a.content, /Intune reported 1 failed compliance setting\./);
  assert.match(a.content, /enabled yes .* compliant no/);
  assert.match(a.content, /1 matching Defender/);
  assert.match(a.content, /do not prove a cause/);
  assert.equal(a.dataTables?.length, 4);
  for (const text of ["Secure boot", "Baseline", "failure", "alert-1"]) assert.ok(JSON.stringify(a.dataTables).includes(text));
  assert.doesNotMatch(JSON.stringify(a), /Never reproduce|Unrelated|wrong-id|wrong-tenant|wrong-type|unrelated/);
  assert.equal(f.steps.steps.filter(step => step.status === "active").length, 0);
  const byId = fixture();
  await byId.ask("Investigate compliance for Intune device ID " + managed);
  assert.equal(byId.requests[0]?.path, root + "/" + managed);
  const apostrophe = fixture();
  await apostrophe.ask(`Why is device "O'Brien" noncompliant?`);
  assert.equal(apostrophe.requests[0]?.query?.$filter, "deviceName eq 'O''Brien'");
});

it("keeps compliance errors, conflicts and failures distinct from noncompliance in both policy and setting evidence", async () => {
  const states = ["nonCompliant", "Error", "conflict", "failed"];
  const f = fixture({
    deviceCompliancePolicyStates: { value: states.map((state, index) => ({ id: guid(20 + index), displayName: "Policy " + index, state })) },
    settingStates: { value: [
      ...states.map((state, index) => ({ settingName: "Setting " + index, state })),
      { settingName: "Unrelated compliant setting", state: "compliant" },
    ] },
  });
  const answer = await f.ask();
  assert.equal(f.requests.filter(r => r.path.endsWith("/settingStates")).length, 4);
  assert.match(answer.content, /Compliance settings · 4 noncompliant · 4 errors · 4 conflicts · 4 failed/);
  assert.match(answer.content, /Intune compliance policies · 4 checked · 1 noncompliant · 1 error · 1 conflict · 1 failed/);
  assert.doesNotMatch(answer.content, /16 failed compliance settings|No failed compliance setting/);
  const table = answer.dataTables?.find(t => t.resource === "deviceCompliancePolicies");
  assert.deepEqual(table?.columns, ["Policy", "Policy ID", "Policy state", "Setting", "Setting state"]);
  assert.deepEqual(table?.rows, states.flatMap((policyState, i) => states.map((settingState, j) =>
    ["Policy " + i, guid(20 + i), policyState, "Setting " + j, settingState])));
});

it("keeps the affected policy visible when its setting details are missing, unavailable or outside the limit", async () => {
  for (const settingStates of [new Error("Sensitive details"), { value: [] }, { value: [{ state: "compliant" }] }]) {
    const f = fixture({
      deviceCompliancePolicyStates: { value: Array.from({ length: 5 }, (_, i) => ({ ...policy, id: guid(i + 10), state: "error" })) },
      settingStates,
    });
    const a = await f.ask();
    assert.equal(f.requests.length, 10);
    assert.match(a.content, /5 checked · 5 errors/);
    assert.match(a.content, /No failed compliance setting was confirmed/);
    assert.match(a.content, /Coverage gaps/);
    assert.doesNotMatch(JSON.stringify(a), /Sensitive details|5 noncompliant/);
    const table = a.dataTables?.find(t => t.resource === "deviceCompliancePolicies");
    assert.equal(table?.partial, true);
    assert.equal(table?.rows.length, 5);
    assert.deepEqual(table?.rows[0], ["Windows", guid(10), "error", settingStates instanceof Error ? "Unavailable" : "No affected setting returned", "unknown"]);
    assert.deepEqual(table?.rows[4], ["Windows", guid(14), "error", "Not checked", "unknown"]);
  }
});

it("never guesses a device, requests a continuation, or follows an untrusted ID", async () => {
  for (const lookup of [{ value: [] }, { value: [item, item] }, { value: [item], "@odata.nextLink": "attacker" },
    { value: [{ ...item, id: "../users" }] }, { value: [{ ...item, deviceName: "unrelated" }] }]) {
    const f = fixture({ managedDevices: lookup });
    assert.match((await f.ask()).content, /one exact Intune device/);
    assert.equal(f.requests.length, 1);
  }
  const bad = fixture({ [managed]: { ...item, id: guid(75) } });
  assert.match((await bad.ask("Investigate compliance for Intune device ID " + managed)).content, /one exact Intune device/);
  assert.equal(bad.requests.length, 1);
  const f = fixture({ managedDevices: { value: [{ ...item, azureADDeviceId: "00000000-0000-0000-0000-000000000000" }] },
    deviceCompliancePolicyStates: { value: [{ ...policy, id: "../users" }] } });
  const a = await f.ask();
  assert.match(a.content, /no usable Entra/);
  assert.match(a.content, /No failed compliance setting was confirmed/);
  assert.ok(!f.requests.some(r => /users|settingStates|security|^\/devices/.test(r.path)));
});

it("bounds work on incomplete and failed sources and does not infer a cause", async () => {
  const f = fixture({ deviceCompliancePolicyStates: { value: Array.from({ length: 10 }, (_, i) => ({ ...policy, id: guid(i + 10) })) },
    settingStates: new Error("Untrusted error body"), deviceConfigurationStates: { value: [], "@odata.nextLink": "bad-link" },
    devices: { value: [{ id: guid(6), deviceId: managed, accountEnabled: true }] } });
  const a = await f.ask();
  assert.equal(f.requests.length, 10);
  assert.match(a.content, /Only the first four/);
  assert.match(a.content, /No failed compliance setting/);
  assert.match(a.content, /Coverage gaps/);
  assert.match(a.content, /No unique Entra registration/);
  assert.doesNotMatch(JSON.stringify(a), /Untrusted|bad-link|enabled yes/);
  const partial = fixture();
  partial.ctx.grantedScopes = new Set([scopes[0]!]);
  const b = await partial.ask();
  assert.equal(partial.requests.length, 2);
  assert.match(b.content, /SecurityAlert.Read.All/);
  assert.match(b.content, /Device.Read.All/);
  assert.match(b.content, /DeviceManagementConfiguration.Read.All/);
});

it("stops when the account changes during token lookup or the user cancels", async () => {
  const f = fixture();
  let active = true;
  f.ctx.graphForScopes = async () => { active = false; return f.graph; };
  await assert.rejects(f.ask(question, async () => { if (!active) throw Error("Connection changed"); }), /Connection changed/);
  f.ctx.signal = AbortSignal.abort();
  await assert.rejects(f.ask(), /abort/i);
  assert.equal(f.requests.length, 0);
  const transient = fixture();
  let stopped = false;
  await assert.rejects(transient.ask(question, async () => {
    if (!stopped && transient.requests.length === 2) {
      stopped = true;
      throw Error("Connection changed");
    }
  }), /Connection changed/);
  assert.equal(transient.requests.length, 2);
});

for (const providerId of ["openai", "ollama"] as const) {
it(`checks an exact device without model setup, consent or later prompt reuse on ${providerId}`, async () => {
  const dir = await mkdtemp(join(tmpdir(), "oa-device-"));
  const filePath = join(dir, "state.json");
  const overrides: Record<string, unknown> = {};
  const f = fixture(overrides);
  const grants = SERVICE_PARTS.filter(part => ["intune.devices", "defender.incidents"].includes(part.id))
    .flatMap(part => part.scopes.map(s => "graph:" + s.name));
  await writeFile(filePath, JSON.stringify({
    activeProviderId: providerId, activeModelByProviderId: providerId === "openai" ? { openai: "fixture" } : {},
    providerChosenByUser: true, installedAgents: [], runs: [], retrievalAutoInstall: false, automaticNetworkRequestsEnabled: false,
    tenants: [{ id: tenant, displayName: "Lab", username: "test@example.invalid", homeAccountId: "home", connectionId: "connection",
      grantedScopes: grants, addedAt: now.toISOString() }], activeTenantId: tenant,
  }));
  const store = createTestAppStateStore({
    filePath, userDataPath: dir, statsApiUrl: "", tokenStore: { read: async () => "", write: async () => undefined },
    providerListFactory: () => providerCatalog.map(p => p.id === "openai"
      ? { ...p, status: "connected", models: ["fixture"], defaultModel: "fixture" }
      : { ...p, status: "not-installed", models: [] }),
    graphFactory: () => f.graph,
    llmFactory: () => assert.fail("No model needed for a fixed device investigation."),
  });
  try {
    assert.equal((await store.getAppState()).activeProviderId, providerId);
    const ask = (id: string, content: string) => store.startWindowChat(1, id, { content }, () => {}, () => {});
    for (const content of [question, "Investigate compliance for Intune device ID " + managed]) {
      assert.deepEqual(await store.previewIntuneChatSend({ content }), { reachesModel: false });
    }
    if (providerId === "openai") {
      for (const content of ["Investigate compliance issues for Windows 11 devices", "How do I investigate compliance for FIN-05?",
        "Investigate compliance for Windows 11 devices in Finance", "Investigate compliance for device groups"]) {
        assert.deepEqual(await store.previewIntuneChatSend({ content }), { reachesModel: true });
        await assert.rejects(ask("other", content), /Hosted provider confirmation is required/);
      }
    } else {
      const ambiguous = await ask("ambiguous", "Why is device FIN-05 noncompliant for Alex?");
      assert.match(ambiguous.assistantMessage.content, /Which device/);
    }
    assert.equal(f.requests.length, 0);
    const result = await ask("check", question);
    assert.equal(result.assistantMessage.status, "completed");
    assert.equal(f.requests.length, 7);
    const saved = (await store.getIntuneChatMessages(result.conversation.id)).at(-1)!;
    assert.equal(saved.content, result.assistantMessage.content);
    assert.match(saved.content, /1 failed compliance setting/);
    assert.match(JSON.stringify(saved.dataTables), /Secure boot/);
    assert.equal(saved.sources?.length, 7);
    assert.ok(saved.providerId == null && saved.model == null);
    const db = new IntelligenceSqliteStore(join(dir, "openadminos.db"));
    try {
      assert.equal(db.listMessages(result.conversation.id).length, 2);
      assert.deepEqual(db.listMessages(result.conversation.id, true), []);
      if (providerId === "openai") {
        await store.startWindowChat(1, "remembered", { content: question, hostedProviderConsent: {
          tenantId: tenant, providerId, acknowledgedAt: new Date().toISOString(), remember: true,
        } }, () => {}, () => {});
        assert.deepEqual(db.listHostedProviderConsentAuditEvents(), []);
      }
    } finally { db.close(); }
    overrides.deviceCompliancePolicyStates = { value: [{ ...policy, state: "conflict" }] };
    overrides.settingStates = { value: [{ settingName: "Password", state: "error" }] };
    const conflict = await ask("conflict", question);
    const stored = (await store.getIntuneChatMessages(conflict.conversation.id)).at(-1)!;
    assert.match(stored.content, /Compliance settings · 1 error/);
    assert.match(stored.content, /1 checked · 1 conflict/);
    assert.doesNotMatch(stored.content, /1 noncompliant|No failed compliance setting/);
    assert.deepEqual(stored.dataTables?.[0]?.rows, [["Windows", policy.id, "conflict", "Password", "error"]]);
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
}
