import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { providerCatalog, SERVICE_PARTS, type RunRecord } from "@openadminos/agent-sdk";
import { createGraphAdapter, GRAPH_CLI_CLIENT_ID } from "@openadminos/runtime";
import { withIsolatedRbacBlueprint } from "../../../scripts/rbac-lab-fixture.mjs";
import { compareServerAccess, freshServerAccess, withRoleReceipt } from "./rbac-verification.js";
import type { RunServiceHost } from "./runs.js";
import type { AppStateStore } from "./state.js";
import { createTestAppStateStore } from "../tests/app-state-store-fixture.js";

const tenant = {
  id: "c172ec9d-a47c-466f-895b-7756f2eaa5e2", displayName: "Contoso",
  username: "admin@contoso.example", homeAccountId: "account", addedAt: "2026-06-01T10:00:00.000Z",
  grantedScopes: SERVICE_PARTS.flatMap(p => p.scopes.map(s => "graph:" + s.name)),
};
const slug = "intune-rbac-hardener";
const boundary = { activeOrganizationOnly: true };
const rolePath = "/beta/deviceManagement/roleDefinitions";

async function until(store: AppStateStore, id: string, match: (run: RunRecord) => boolean) {
  for (let i = 0; i < 300; i++) {
    const run = await store.getRun(id);
    if (run && match(run)) return run;
    if (run?.status === "failed") assert.fail(run.error ?? run.summary);
    await delay(50);
  }
  assert.fail("Run did not reach expected state: " + JSON.stringify(await store.getRun(id)));
}

test("MXC hardener plans, reviews and verifies one unassigned role against isolated Graph", {
  skip: process.env.OPENADMINOS_EXPERIMENTAL_MXC !== "1" && "Requires an MXC-enabled host",
}, async () => withIsolatedRbacBlueprint(async ({ roleName, installedAgents }) => {
  const dir = await mkdtemp(join(tmpdir(), "openadminos-rbac-host-"));
  const filePath = join(dir, "state.json");
  const calls: string[] = [];
  const tokenScopes: string[][] = [];
  let releaseConsent: ((token: string) => void) | undefined;
  const readOnlyTenant = { ...tenant, grantedScopes: tenant.grantedScopes.filter(scope => !/write|privilegedoperations/i.test(scope)) };
  const createdId = "decafbad-1234-4a56-b789-abcdef123456";
  const existing = { id: "opaque-A", isBuiltIn: false, displayName: "Unrelated existing role" };
  let role: Record<string, unknown> | undefined;
  let assigned = false;
  await writeFile(filePath, JSON.stringify({
    activeTenantId: tenant.id, tenants: [readOnlyTenant], installedAgents, runs: [],
    activeProviderId: "ollama", providerChosenByUser: true, automaticNetworkRequestsEnabled: false,
  }));
  const open = () => createTestAppStateStore({
    filePath, userDataPath: dir, statsApiUrl: "", appVersion: "0.8.2", sandboxedCodeDefault: true,
    tokenStore: { read: async () => "", write: async () => {} },
    providerListFactory: () => providerCatalog.filter(p => p.id === "ollama")
      .map(p => ({ ...p, status: "connected" as const, models: ["fixture"], defaultModel: "fixture" })),
    llmFactory: () => ({
      available: true, defaultModel: "fixture",
      async complete() { return { text: "Review the unassigned role.", model: "fixture" }; },
      async *stream() { yield { delta: "Review.", accumulated: "Review.", done: true, model: "fixture" }; },
    }),
    graphFactory: ({ writeAudit, scopes, signal }) => createGraphAdapter({
      writeAudit, signal, maxRetries: 0,
      tokenProvider: async () => {
        tokenScopes.push(scopes);
        if (!releaseConsent && scopes.includes("DeviceManagementRBAC.ReadWrite.All")) {
          return new Promise<string>(resolve => { releaseConsent = resolve; });
        }
        return "fixture";
      },
      fetchImpl: async (url, init) => {
        const path = new URL(String(url)).pathname;
        const method = init?.method ?? "GET";
        calls.push(method + " " + path);
        if (method === "POST") {
          assert.equal(path, rolePath);
          assert.equal(role, undefined);
          const body = JSON.parse(String(init?.body));
          assert.equal(body.displayName, roleName);
          // Intune may return the same GUID with different casing on GET.
          role = { ...body, id: createdId.toUpperCase(), isBuiltIn: false, roleScopeTagIds: ["0"] };
          return Response.json({ ...role, id: createdId }, { status: 201, headers: { "request-id": "create-request" } });
        }
        assert.equal(method, "GET");
        if (path === rolePath + "/" + createdId) return Response.json(role);
        if (path === rolePath + "/" + createdId + "/roleAssignments" && assigned) return Response.json({ value: [{ id: "assignment" }] });
        if (path === rolePath) return Response.json({ value: role ? [existing, role] : [existing] });
        return Response.json({ value: [] });
      },
    }),
  });
  let store = open();
  try {
    await assert.rejects(store.startRun(slug, { dryRun: true, rbacAuditRunId: "gone", tenantId: tenant.id }, boundary), /latest Intune RBAC audit/);
    const audit = await store.startRun("intune-rbac-auditor", { tenantId: tenant.id }, boundary);
    await until(store, audit.id, run => run.status === "completed");
    tokenScopes.length = 0;
    assert.ok((await store.precheckAgent(slug, tenant.id, null))?.ok);
    const dry = await store.startRun(slug, { dryRun: true, tenantId: tenant.id, rbacAuditRunId: audit.id }, boundary);
    const planned = await until(store, dry.id, run => run.status === "planned");
    assert.equal(planned.plan?.actions.length, 1);
    assert.equal((planned.plan?.actions[0]?.request?.body as { displayName: string }).displayName, roleName);
    const first = await store.startRun(slug, { runForRealOfRunId: dry.id, tenantId: tenant.id }, boundary);
    const review = await until(store, first.id, run => run.status === "awaiting-confirmation");
    assert.deepEqual(review.plan?.actions, planned.plan?.actions);
    await assert.rejects(store.confirmRun(first.id, "", boundary), /Confirmation phrase/);
    assert.ok(calls.every(call => call.startsWith("GET ")));
    assert.deepEqual([...new Set(tokenScopes.flat())].sort(), [
      "DeviceManagementRBAC.Read.All", "GroupMember.Read.All", "RoleManagement.Read.Directory", "User.Read.All",
    ]);
    assert.ok(tokenScopes.every(scopes => scopes.length && scopes.every(scope => readOnlyTenant.grantedScopes.includes("graph:" + scope))));
    await store.confirmRun(first.id, review.plan!.confirmationPhrase, boundary);
    const waiting = await until(store, first.id, () => Boolean(releaseConsent));
    assert.equal(waiting.rbacVerification, undefined);
    await store.cancelRun(first.id);
    assert.ok(releaseConsent);
    releaseConsent("late-token");
    const stopped = await store.getRun(first.id);
    assert.equal(stopped?.status, "cancelled");
    assert.equal(stopped?.uncertainWrite, undefined);
    assert.equal(stopped?.rbacVerification, undefined);
    assert.ok(calls.every(call => call.startsWith("GET ")));
    const chat = await store.sendIntuneChatMessage({ content: "How do I review an unassigned Intune role?" });
    const reviewId = () => Date.now() + "." + crypto.randomUUID();
    const chatDry = await store.startRun(slug, {
      tenantId: tenant.id, dryRun: true, rbacAuditRunId: audit.id, chatRequestId: reviewId(),
      source: { type: "intune-chat", conversationId: chat.conversation.id, messageId: chat.assistantMessage.id },
    }, boundary);
    await until(store, chatDry.id, run => run.status === "planned");
    const live = await store.startRun(slug, {
      runForRealOfRunId: chatDry.id, tenantId: tenant.id, chatRequestId: reviewId(),
    }, boundary);
    const freshReview = await until(store, live.id, run => run.status === "awaiting-confirmation");
    await store.confirmRun(live.id, freshReview.plan!.confirmationPhrase, boundary);
    const verified = await until(store, live.id, run => run.rbacVerification?.status === "matched");
    assert.equal(verified.status, "completed");
    assert.equal(verified.chatSource?.parentRunId, chatDry.id);
    assert.equal(verified.chatSource?.conversationId, chat.conversation.id);
    assert.equal(verified.rbacAuditRunId, audit.id);
    assert.deepEqual(verified.rbacVerification?.inventory?.roleIds, [existing.id]);
    assert.equal(verified.rbacVerification?.expected?.objectId, createdId);
    assert.equal(verified.rbacVerification?.observed?.objectId, createdId.toUpperCase());
    assert.equal(verified.rbacVerification?.requestId, "create-request");
    assert.equal(verified.rbacVerification?.observed?.assignmentCount, 0);
    assert.equal(verified.rbacVerification?.access?.status, "incomplete");
    assert.ok(calls.includes("GET " + rolePath + "/" + createdId + "/roleAssignments"));
    const undoSource = { undoRunId: live.id, tenantId: tenant.id };
    const linkedReview = { ...undoSource, chatRequestId: reviewId() };
    assert.ok((await store.getAppState()).chatRunLinks?.some(link => link.runId === live.id));
    await store.deleteIntuneChatConversation(chat.conversation.id);
    store.close();
    store = open();
    assert.deepEqual((await store.getAppState()).chatRunLinks, []);
    const beforeStaleReview = calls.length;
    await assert.rejects(store.startRun(slug, { runForRealOfRunId: chatDry.id, tenantId: tenant.id }, boundary), /prepare a new plan/);
    await assert.rejects(store.startRun(slug, linkedReview, boundary), /conversation|review/i);
    assert.equal(calls.length, beforeStaleReview);
    const freshUndo = { ...undoSource, undoReviewId: reviewId() };
    const undo = await store.startRun(slug, freshUndo, boundary);
    const deletion = await until(store, undo.id, run => run.status === "awaiting-confirmation");
    assert.equal(deletion.undoOfRunId, live.id);
    assert.equal(deletion.chatSource, undefined);
    assert.equal((await store.startRun(slug, freshUndo, boundary)).id, undo.id);
    assert.deepEqual(await store.listIntuneChatConversations(), []);
    assert.equal(deletion.plan?.confirmationPhrase, "DELETE 1 RBAC OBJECTS");
    assert.equal(deletion.plan?.actions[0]?.request?.path, "/deviceManagement/roleDefinitions/" + createdId);
    await assert.rejects(store.confirmRun(undo.id, "", boundary), /Confirmation phrase/);
    assigned = true;
    await store.confirmRun(undo.id, deletion.plan!.confirmationPhrase, boundary);
    const blocked = await until(store, undo.id, run => run.status === "failed");
    assert.match(blocked.error!, /unassigned role could not be verified/);
    await store.checkRbacVerification(live.id, "read");
    assert.equal((await store.getRun(live.id))?.rbacVerification?.status, "different");
    await assert.rejects(store.startRun(slug, { ...undoSource, undoReviewId: reviewId() }, boundary), /unassigned role could not be verified/);
    await store.checkRbacVerification(live.id, "close");
    await assert.rejects(store.checkRbacVerification(live.id, "read"), /no open role check/);
    assert.deepEqual(calls.filter(call => !call.startsWith("GET ")), ["POST " + rolePath]);
    assert.equal(tokenScopes.filter(scopes => scopes.includes("DeviceManagementRBAC.ReadWrite.All")).length, 2);
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
}));

test("fresh access uses raw grant and target IDs, distinguishes MDE inventory and respects missing coverage", async () => {
  const roleDefinitionId = "3a2c62db-5318-420d-8d74-23affee5d9d5";
  let principalId = "admin-1";
  let assignmentId = "grant-1";
  let displayName = "Administrator";
  let tag = "0";
  let assigned = true;
  let denyPim = false;
  let operator: Record<string, unknown> | undefined = { id: "operator", accountEnabled: true };
  let intune: Record<string, unknown> | undefined;
  let member: Record<string, unknown> = { id: "operator", "@odata.type": "#microsoft.graph.user" };
  const reads: string[] = [];
  const host = {
    read: async () => ({
      activeTenantId: tenant.id, tenants: [tenant], installedAgents: [{ slug: "intune-rbac-auditor", settings: { serverNamePattern: "SRV-*" } }],
    }),
    buildGraph: async () => ({ createGraph: () => ({
      request: async ({ method, path }: { method: string; path: string }) => {
        assert.equal(method, "GET");
        reads.push(path);
        if (path === "/deviceManagement/managedDevices") return { value: [
          { id: "srv", deviceName: "SRV-01", operatingSystem: "Windows", managementAgent: "mdm" },
          { id: "mde", deviceName: "SRV-02", operatingSystem: "Windows Server", managementAgent: "msSense" },
        ] };
        if (path.startsWith("/deviceManagement/managedDevices/")) return { id: path.split("/").at(-1), roleScopeTagIds: [tag] };
        if (path === "/servicePrincipals") return { value: [{ id: "msgraph", appRoles: [] }] };
        if (path === "/users") return { value: [{ id: principalId, accountEnabled: true }, ...(operator ? [operator] : [])] };
        if (path === "/deviceManagement/roleAssignments" && intune) return { value: [{ id: "assignment" }] };
        if (path === "/deviceManagement/roleAssignments/assignment") return intune;
        if (path === "/groups/operators") return { id: "operators", isAssignableToRole: false };
        if (path === "/groups/operators/transitiveMembers") return { value: [member] };
        if (path === "/roleManagement/directory/roleEligibilitySchedules" && denyPim) throw new Error("HTTP 403");
        if (assigned && path === "/roleManagement/directory/roleAssignments") return { value: [{
          id: assignmentId, principalId, roleDefinitionId, directoryScopeId: "/",
          principal: { "@odata.type": "#microsoft.graph.user", id: principalId, displayName },
        }] };
        return { value: [] };
      },
    }) }),
  } as unknown as RunServiceHost;
  const run = { tenantId: tenant.id, rbacConnection: { homeAccountId: tenant.homeAccountId } } as RunRecord;
  const capture = () => freshServerAccess(host, run, new AbortController().signal);
  const before = await capture();
  assert.deepEqual(before.serverIds, ["srv"]);
  assert.deepEqual(before.defenderOnlyIds, ["mde"]);
  assert.deepEqual(before.gaps, []);
  assert.equal(before.paths.length, 1);
  assert.equal(before.paths[0]?.principalId, principalId);
  assert.ok(before.paths[0]?.sourceIds.includes(assignmentId));
  displayName = "Renamed";
  assert.equal(compareServerAccess(before, await capture()).status, "unchanged");
  assignmentId = "grant-2";
  assert.equal(compareServerAccess(before, await capture()).status, "changed");
  principalId = "admin-2";
  assert.equal(compareServerAccess(before, await capture()).status, "changed");
  assigned = false;
  const removed = compareServerAccess(before, await capture());
  assert.equal(removed.status, "reduced");
  assert.match(removed.detail, /^1 path removed and 0 added/);
  tag = "1";
  assert.equal(compareServerAccess(before, await capture()).status, "incomplete");
  tag = "0";
  denyPim = true;
  const incomplete = await capture();
  assert.ok(incomplete.gaps.some(gap => gap.includes("PIM eligibility")));
  assert.equal(compareServerAccess(before, incomplete).status, "incomplete");
  assert.equal(compareServerAccess(before, { ...before, scopes: [] }).status, "incomplete");
  assert.equal(reads.filter(read => read === "/deviceManagement/managedDevices").length, 7);
  denyPim = false;
  const assignment = {
    id: "assignment", members: ["operators"], scopeType: "allDevices", roleScopeTagIds: [],
    roleDefinition: { id: "intune-role", rolePermissions: [{ resourceActions: [{
      allowedResourceActions: ["Microsoft.Intune_RemoteTasks_Wipe"], notAllowedResourceActions: [],
    }] }] },
  };
  intune = assignment;
  const full = await capture();
  assert.deepEqual(full.gaps, []);
  assert.equal(full.paths.length, 1);
  for (const omitted of ["members", "scopeType", "roleScopeTagIds"]) {
    intune = { ...assignment };
    delete intune[omitted];
    const partial = await capture();
    assert.ok(partial.gaps.some(gap => gap.includes("Intune role assignment")), omitted);
    assert.equal(compareServerAccess(full, partial).status, "incomplete", omitted);
  }
  intune = { ...assignment, scopeType: "resourceScope", resourceScopes: [] };
  assert.equal(compareServerAccess(full, await capture()).status, "incomplete");
  intune = { ...assignment, members: [] };
  assert.equal(compareServerAccess(full, await capture()).status, "reduced");
  intune = assignment;
  const checkMissing = async (control: typeof full, source: string) => {
    const snapshot = await capture();
    assert.ok(snapshot.gaps.some(gap => gap.includes(source)), source);
    assert.equal(compareServerAccess(control, snapshot).status, "incomplete");
    assert.equal(compareServerAccess(snapshot, control).status, "incomplete");
  };
  operator = { id: "operator", accountEnabled: false };
  const disabled = await capture();
  assert.equal(compareServerAccess(full, disabled).status, "reduced");
  for (operator of [{ id: "operator" }, { id: "operator", accountEnabled: "false" }, { accountEnabled: false }, undefined]) {
    await checkMissing(disabled, "Directory accounts");
  }
  operator = { id: "operator", accountEnabled: true };
  for (const type of ["device", "group"]) {
    member = { id: "operator", "@odata.type": "#microsoft.graph." + type };
    const nonOperator = await capture();
    assert.deepEqual(nonOperator.gaps, []);
    assert.deepEqual(nonOperator.paths, []);
    member = { id: "operator" };
    await checkMissing(nonOperator, "Group membership");
    member = { id: "operator", "@odata.type": "#microsoft.graph.unknownFutureValue" };
    await checkMissing(nonOperator, "Group membership");
  }
  member = { id: "operator", "@odata.type": "#microsoft.graph.user" };
  const actions = assignment.roleDefinition.rolePermissions[0]!.resourceActions[0]!;
  const withActions = (entry: Record<string, unknown>) => ({ ...assignment,
    roleDefinition: { ...assignment.roleDefinition, rolePermissions: [{ resourceActions: [entry] }] },
  });
  intune = withActions({ ...actions, notAllowedResourceActions: actions.allowedResourceActions });
  const denied = await capture();
  assert.equal(compareServerAccess(full, denied).status, "reduced");
  intune = withActions({ allowedResourceActions: actions.allowedResourceActions });
  await checkMissing(denied, "Role permissions");
  intune = assignment;
  member = { "@odata.type": "#microsoft.graph.user" };
  const partial = await capture();
  assert.ok(partial.gaps.some(gap => gap.includes("Group membership")));
  assert.ok(!partial.gaps.some(gap => gap.includes("assessment did not finish")));
  assert.deepEqual(partial.serverIds, ["srv"]);
  assert.equal(compareServerAccess(full, partial).status, "incomplete");
  const count = reads.length;
  run.rbacConnection = { homeAccountId: "other-account" };
  await assert.rejects(capture(), /organization, sign-in or service access changed/);
  assert.equal(reads.length, count);
});

const permission = { id: "privileged", value: "DeviceManagementManagedDevices.PrivilegedOperations.All" };
async function captureApplicationAccess(accountEnabled: unknown, roles = [permission], granted = true,
  policies: unknown[] = [], operatingSystem: unknown = "Windows Server") {
  const host = {
    read: async () => ({ activeTenantId: tenant.id, tenants: [tenant],
      installedAgents: [{ slug: "intune-rbac-auditor", settings: { serverNamePattern: "SRV-*" } }] }),
    buildGraph: async () => ({ createGraph: () => ({
      request: async ({ method, path }: { method: string; path: string }) => {
        assert.equal(method, "GET");
        if (path === "/deviceManagement/managedDevices") return { value: [
          { id: "srv", deviceName: "SRV-01", operatingSystem, managementAgent: "mdm" },
        ] };
        if (path === "/deviceManagement/managedDevices/srv") return { id: "srv", roleScopeTagIds: [] };
        if (path === "/deviceManagement/operationApprovalPolicies") return { value: policies };
        if (path === "/servicePrincipals") return { value: [{ id: "graph", appRoles: roles }] };
        if (path === "/servicePrincipals/graph/appRoleAssignedTo") return { value: granted ? [
          { principalId: "app", principalType: "ServicePrincipal", appRoleId: permission.id },
        ] : [] };
        if (path === "/servicePrincipals/app") return { id: "app", appId: "application", accountEnabled };
        return { value: [] };
      },
    }) }),
  } as unknown as RunServiceHost;
  const run = { tenantId: tenant.id, rbacConnection: { homeAccountId: tenant.homeAccountId } } as RunRecord;
  return freshServerAccess(host, run, new AbortController().signal);
}

test("a missing grant definition or service principal status cannot establish an access change", async () => {
  const capture = captureApplicationAccess;
  const full = await capture(true);
  const disabled = await capture(false);
  assert.equal(full.paths.length, 1);
  assert.equal(compareServerAccess(full, disabled).status, "reduced");
  assert.equal(compareServerAccess(full, await capture(true, [], false)).status, "reduced");
  for (const partial of [await capture(true, []), await capture(undefined), await capture(null), await capture("false")]) {
    assert.ok(partial.gaps.some(gap => /application/i.test(gap)));
    for (const control of [full, disabled]) {
      assert.equal(compareServerAccess(control, partial).status, "incomplete");
      assert.equal(compareServerAccess(partial, control).status, "incomplete");
    }
  }
});

test("approval changes require a known policy scope and a complete list of excluded applications on both sides", async () => {
  const scope = { policyType: "deviceWipe", policyPlatform: "windows10AndLater" };
  const policy = { ...scope, excludedAppIds: [] };
  const capture = (row: unknown, os?: unknown) => captureApplicationAccess(true, [permission], true, [row], os);
  const required = await capture(policy);
  const excluded = await capture({ ...policy, excludedAppIds: ["app"] });
  const unrelated = await capture({ ...policy, policyPlatform: "macOS" });
  assert.equal(required.paths[0]?.approval, "approval required");
  assert.equal(excluded.paths[0]?.approval, "excluded app");
  assert.equal(unrelated.paths[0]?.approval, "not covered");
  assert.equal(compareServerAccess(required, excluded).status, "changed");
  assert.equal(compareServerAccess(excluded, unrelated).status, "changed");
  for (const equivalent of [
    { ...policy, policySet: null }, { ...policy, policySet: scope },
    { policySet: scope, excludedServicePrincipalIds: [] },
    { ...scope, excludedEnterpriseAppIds: [] }, { ...policy, policyType: "deviceAction" },
  ]) assert.equal(compareServerAccess(required, await capture(equivalent)).status, "unchanged");
  for (const invalid of [
    null, scope, { ...policy, policyType: null }, { ...policy, policyType: "unknownFutureValue" },
    { ...policy, policyPlatform: undefined }, { ...policy, policyPlatform: "unknown" },
    { ...policy, policySet: { policyPlatform: scope.policyPlatform } },
    { ...policy, policySet: { ...scope, policyPlatform: "macOS" } },
    { ...policy, excludedAppIds: null }, { ...policy, excludedAppIds: "app" },
    { ...policy, excludedAppIds: [""] }, { ...policy, excludedAppIds: ["00000000-0000-0000-0000-000000000000"] },
    { ...policy, excludedEnterpriseAppIds: [null] }, { ...policy, "excludedAppIds@odata.nextLink": "more" },
  ]) {
    const partial = await capture(invalid);
    assert.ok(partial.gaps.some(gap => /approval/i.test(gap)), JSON.stringify(invalid));
    assert.equal(partial.paths.length, 1);
    for (const control of [required, excluded, unrelated]) {
      assert.equal(compareServerAccess(control, partial).status, "incomplete");
      assert.equal(compareServerAccess(partial, control).status, "incomplete");
    }
  }
  assert.equal(compareServerAccess(required, await capture(policy, null)).status, "incomplete");
});

test("scope joins preserve GUID identity and distinguish unavailable data from empty memberships and licenses", async () => {
  const capture = async (target: "device" | "user" | "licensed" | "deployment" | "licensedDeployment", omit?: string,
    upper?: "inventory" | "directory") => {
    const deployment = target === "deployment" || target === "licensedDeployment";
    const id = (n: number, source?: typeof upper) => {
      const value = "beccafee-ec32-4bbb-ac97-" + String(n).padStart(12, "0");
      return source && source === upper ? value.toUpperCase() : value;
    };
    const server: Record<string, unknown> = {
      id: id(1, "inventory"), azureADDeviceId: id(2, "inventory"), userId: id(3, "inventory"),
      operatingSystem: "Windows Server", managementAgent: "mdm",
    };
    const member: Record<string, unknown> = target === "user"
      ? { id: id(3, "directory"), "@odata.type": "#microsoft.graph.user" }
      : { id: "directory-object", deviceId: id(2, "directory"), "@odata.type": "#microsoft.graph.device" };
    const user: Record<string, unknown> = { id: id(3, "directory"), accountEnabled: true, assignedLicenses: omit === "empty" ? [] : [{ skuId: "license" }] };
    if (omit) for (const row of [server, member, user]) delete row[omit];
    if (omit === "zero") server.azureADDeviceId = server.userId = "00000000-0000-0000-0000-000000000000";
    const scopeType = deployment ? "allDevices" : target === "licensed" ? "allLicensedUsers" : "resourceScope";
    const permission = deployment ? "Microsoft.Intune_DeviceConfigurations_Update" : "Microsoft.Intune_RemoteTasks_Wipe";
    const assignment = {
      id: id(4, "inventory"), members: [id(5, "inventory")], scopeType, roleScopeTagIds: [],
      resourceScopes: scopeType === "resourceScope" ? [id(6, "inventory")] : [],
      roleDefinition: { id: id(7, "inventory"), rolePermissions: [{ resourceActions: [{ allowedResourceActions: [permission], notAllowedResourceActions: [] }] }] },
    };
    const host = {
      read: async () => ({ activeTenantId: tenant.id, tenants: [tenant], installedAgents: [{ slug: "intune-rbac-auditor" }] }),
      buildGraph: async () => ({ createGraph: () => ({
        request: async ({ method, path, query }: { method: string; path: string; query?: { $select?: string } }) => {
          assert.equal(method, "GET");
          if (path === "/deviceManagement/managedDevices") return { value: [
            server, { id: "workstation", operatingSystem: "Windows", managementAgent: "mdm" },
          ] };
          if (path.startsWith("/deviceManagement/managedDevices/")) return { id: path.split("/").at(-1), roleScopeTagIds: ["0"] };
          if (path === "/servicePrincipals") return { value: [{ id: "graph", appRoles: [] }] };
          if (path === "/users" && query?.$select?.includes("assignedLicenses")) return { value: [
            { id: id(8), accountEnabled: true }, ...(omit === "user" ? [] : [user]),
          ] };
          if (path === "/deviceManagement/roleAssignments") return { value: [{ id: id(4) }] };
          if (path === "/deviceManagement/roleAssignments/" + id(4)) return assignment;
          if (path === "/groups/" + id(5)) return { id: id(5, "directory"), isAssignableToRole: false };
          if (path === "/groups/" + id(6)) return { id: id(6, "directory"), isAssignableToRole: false };
          if (path === "/groups/" + id(5) + "/transitiveMembers") return { value: [{ id: id(8, "directory"), "@odata.type": "#microsoft.graph.user" }] };
          if (path === "/groups/" + id(6) + "/transitiveMembers") return { value: omit === "empty" ? [] : [member] };
          if (path === "/deviceManagement/deviceManagementScripts" && deployment) return { value: [{
            id: "script", roleScopeTagIds: [], runAsAccount: "system", assignments: omit === "assignments" ? undefined : [{ target: target === "licensedDeployment"
              ? { "@odata.type": "#microsoft.graph.allLicensedUsersAssignmentTarget" }
              : { "@odata.type": "#microsoft.graph.groupAssignmentTarget", groupId: id(6, "inventory") } }],
          }] };
          return { value: [] };
        },
      }) }),
    } as unknown as RunServiceHost;
    const run = { tenantId: tenant.id, rbacConnection: { homeAccountId: tenant.homeAccountId } } as RunRecord;
    return freshServerAccess(host, run, new AbortController().signal);
  };
  for (const [target, missing] of [
    ["device", ["azureADDeviceId", "deviceId", "@odata.type"]],
    ["user", ["userId"]],
    ["licensed", ["userId", "user", "assignedLicenses"]],
    ["deployment", ["deviceId", "assignments"]],
    ["licensedDeployment", ["assignedLicenses"]],
  ] as const) {
    const full = await capture(target);
    assert.deepEqual(full.gaps, [], target);
    assert.equal(full.paths.length, 1, target);
    for (const source of ["inventory", "directory"] as const) {
      const recased = await capture(target, undefined, source);
      assert.deepEqual(recased.gaps, [], target + " " + source);
      assert.deepEqual(recased.paths, full.paths, target + " " + source);
      assert.equal(compareServerAccess(full, recased).status, "unchanged");
    }
    for (const key of [...missing, "zero"]) {
      const partial = await capture(target, key);
      assert.ok(partial.gaps.some(gap => gap.includes(key === "@odata.type" ? "Group membership" : "Device scope membership")), target + " " + key);
      assert.equal(compareServerAccess(full, partial).status, "incomplete");
      assert.equal(compareServerAccess(partial, full).status, "incomplete");
    }
    assert.equal(compareServerAccess(full, await capture(target, "empty")).status, "reduced", target);
  }
});

test("pre-existing IDs block ownership and undo, ignoring case only for GUIDs", () => {
  const receipt = (objectId: string, previous: string) => {
    const item = { id: "server-operations-role", kind: "role", objectId, attemptId: "attempt" };
    const body = { displayName: "Example", rolePermissions: [{ resourceActions: [{ allowedResourceActions: ["read"] }] }] };
    const run = { status: "completed", plan: { actions: [{ request: { body } }] },
      result: { completed: [item], successCount: 1 } } as unknown as RunRecord;
    return withRoleReceipt(run, {
      status: "unknown", checkedAt: "", actionId: item.id, attemptId: item.attemptId, detail: "",
      inventory: { capturedAt: "", roleIds: [previous], matchingNameIds: [] },
    });
  };
  const id = "decafbad-1234-4a56-b789-abcdef123456";
  for (const result of [receipt("existing-role", "existing-role"), receipt(id, id.toUpperCase()), receipt(id.toUpperCase(), id)]) {
    assert.equal(result.rbacVerification?.status, "unknown");
    assert.equal(result.rbacVerification?.expected, undefined);
    assert.deepEqual((result.result as { completed: unknown[] }).completed, []);
    assert.match(result.summary!, /existed before/);
  }
  for (const returned of ["opaque-A", "opaque-a"]) {
    const previous = returned === "opaque-A" ? "opaque-a" : "opaque-A";
    assert.equal(receipt(returned, previous).rbacVerification?.expected?.objectId, returned);
  }
});

test("unresolved role checks and their source audits survive retention until closed", async () => {
  const dir = await mkdtemp(join(tmpdir(), "openadminos-rbac-retention-"));
  const filePath = join(dir, "state.json");
  const source = {
    id: "audit", agentSlug: "intune-rbac-auditor", status: "completed", tenantId: tenant.id,
    queuedAt: "2001-01-01T00:00:00Z", finishedAt: "2001-01-01T01:00:00Z", steps: [], logs: [],
  };
  const pending = {
    ...source, id: "create", agentSlug: slug, rbacAuditRunId: source.id, rbacConnection: { homeAccountId: tenant.homeAccountId, clientId: GRAPH_CLI_CLIENT_ID },
    confirmedAt: source.queuedAt, plan: { actions: [{ id: "server-operations-role", request: { method: "POST", path: "/deviceManagement/roleDefinitions" } }] },
    rbacVerification: { status: "pending", checkedAt: source.finishedAt, actionId: "server-operations-role", attemptId: "attempt", detail: "Not yet confirmed." },
  };
  const recent = { ...source, id: "recent", queuedAt: new Date().toISOString(), finishedAt: new Date().toISOString() };
  await writeFile(filePath, JSON.stringify({
    activeTenantId: tenant.id, tenants: [tenant], installedAgents: [], runs: [recent, pending, source],
    activeProviderId: "ollama", automaticNetworkRequestsEnabled: false,
  }));
  const store = createTestAppStateStore({
    filePath, userDataPath: dir, statsApiUrl: "", tokenStore: { read: async () => "", write: async () => {} },
    providerListFactory: () => [],
  });
  try {
    await store.setRunHistoryRetentionSettings({ neverPrune: false, keepLastRuns: 1, keepDays: 30 });
    await store.pruneRunHistoryNow();
    assert.ok(await store.getRun(source.id));
    assert.ok(await store.getRun(pending.id));
    await assert.rejects(store.checkRbacVerification(pending.id, "read"), /no confirmed role ID/);
    await store.checkRbacVerification(pending.id, "close");
    await store.pruneRunHistoryNow();
    assert.equal(await store.getRun(source.id), undefined);
    assert.equal(await store.getRun(pending.id), undefined);
    assert.ok(await store.getRun(recent.id));
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("reconnect allows audited local closure or GET-only rechecks without rebinding a write", async () => {
  const dir = await mkdtemp(join(tmpdir(), "openadminos-role-reconnect-"));
  const filePath = join(dir, "state.json");
  const now = new Date().toISOString();
  const actionId = "server-operations-role";
  const expected = { objectId: "role-1", displayName: "Example", allowedResourceActions: ["read"], roleScopeTagIds: ["0"] };
  const initial = {
    agentSlug: slug, status: "completed", tenantId: tenant.id, confirmedAt: now,
    queuedAt: now, finishedAt: now, steps: [], logs: [],
    rbacConnection: { homeAccountId: tenant.homeAccountId, connectionId: "original", clientId: GRAPH_CLI_CLIENT_ID },
    plan: { actions: [{ id: actionId, request: { method: "POST", path: "/deviceManagement/roleDefinitions" } }] },
  };
  const runs = ["pending", "unknown", "matched", "denied", "another-client", "another-admin"].map(id => ({
    ...initial, id, rbacVerification: { status: id === "matched" || id === "pending" ? id : "unknown",
      checkedAt: now, actionId, attemptId: id, detail: "Inspect this request.", ...(id !== "pending" ? { expected } : {}) },
    rbacConnection: {
      ...initial.rbacConnection, ...(id === "another-admin" ? { homeAccountId: "someone-else" } : {}),
      ...(id === "another-client" ? { clientId: "different-client" } : {}),
    },
  }));
  const requests: string[] = [];
  const open = async (grantedScopes: string[]) => {
    await writeFile(filePath, JSON.stringify({
      activeTenantId: tenant.id, tenants: [{ ...tenant, grantedScopes, connectionId: "replacement" }],
      installedAgents: [], runs, activeProviderId: "ollama", automaticNetworkRequestsEnabled: false,
    }));
    return createTestAppStateStore({
      filePath, userDataPath: dir, statsApiUrl: "", tokenStore: { read: async () => "", write: async () => {} },
      providerListFactory: () => [],
      graphFactory: ({ scopes }) => {
        assert.deepEqual(scopes, ["DeviceManagementRBAC.Read.All"]);
        return createGraphAdapter({
          tokenProvider: async () => "fixture", fetchImpl: async (url, init) => {
            requests.push(String(init?.method));
            if (new URL(String(url)).pathname === rolePath + "/role-1") return Response.json({
              ...expected, id: expected.objectId, isBuiltIn: false,
              rolePermissions: [{ resourceActions: [{ allowedResourceActions: expected.allowedResourceActions }] }],
            });
            return Response.json({ value: [] });
          },
        });
      },
    });
  };
  let store = await open(tenant.grantedScopes);
  try {
    await assert.rejects(store.checkRbacVerification("another-client", "read"), /organization, sign-in or service access changed/);
    await assert.rejects(store.checkRbacVerification("another-admin", "read"), /organization, sign-in or service access changed/);
    await assert.rejects(store.checkRbacVerification("matched", "close"), /already verified/);
    await assert.rejects(store.checkRbacVerification("pending", "read"), /no confirmed role ID/);
    await store.checkRbacVerification("pending", "close");
    assert.ok((await store.getRun("pending"))?.rbacVerification?.closedAt);
    assert.deepEqual(requests, []);
    for (const id of ["unknown", "matched"]) {
      await store.checkRbacVerification(id, "read");
      await store.checkRbacVerification(id, "read");
      const run = await store.getRun(id);
      assert.equal(run?.rbacVerification?.status, "matched");
      assert.equal(run?.rbacVerification?.readRebind?.connectionId, "replacement");
      assert.equal(run?.rbacConnection?.connectionId, "original");
    }
    const audit = JSON.parse((await store.exportAuditLog({ format: "json" })).content);
    const events = audit.events.filter((row: { type: string }) => row.type.startsWith("role.verification."));
    assert.deepEqual(events.map((row: { type: string }) => row.type).sort(), [
      "role.verification.closed", "role.verification.rebound", "role.verification.rebound",
    ]);
    assert.deepEqual(requests, Array(8).fill("GET"));
    store.close();
    store = await open([]);
    await assert.rejects(store.checkRbacVerification("denied", "read"), /organization, sign-in or service access changed/);
    await store.checkRbacVerification("denied", "close");
    assert.ok((await store.getRun("denied"))?.rbacVerification?.closedAt);
    assert.equal(requests.length, 8);
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("applicable deployments require verified scope, targets and execution account on both sides of the comparison", async () => {
  const allDevices = { target: { "@odata.type": "#microsoft.graph.allDevicesAssignmentTarget" } };
  const licensed = { target: { "@odata.type": "#microsoft.graph.allLicensedUsersAssignmentTarget" } };
  const group = { target: { "@odata.type": "#microsoft.graph.groupAssignmentTarget", groupId: "scope" } };
  const exclude = { target: { "@odata.type": "#microsoft.graph.exclusionGroupAssignmentTarget", groupId: "scope" } };
  for (const [source, permission, include] of [
    ["/deviceManagement/deviceManagementScripts", "DeviceConfigurations_Update", group],
    ["/deviceManagement/deviceHealthScripts", "RemoteTasks_OnDemandProactiveRemediation", licensed],
    ["/deviceAppManagement/mobileApps", "MobileApps_Update", allDevices],
  ] as const) {
    const app = source === "/deviceAppManagement/mobileApps";
    const identity = (runAsAccount: string | null) => app ? { installExperience: { runAsAccount } } : { runAsAccount };
    const artifact = { id: "deployment", roleScopeTagIds: ["0"], assignments: [include] };
    const system = { ...artifact, ...identity("system") };
    const capture = (deployments: Record<string, unknown>[], allowed: string = permission) => {
      const host = {
        read: async () => ({ activeTenantId: tenant.id, tenants: [tenant], installedAgents: [{ slug: "intune-rbac-auditor" }] }),
        buildGraph: async () => ({ createGraph: () => ({
          request: async ({ method, path }: { method: string; path: string }) => {
            assert.equal(method, "GET");
            if (path === source) return { value: deployments };
            if (path === "/deviceManagement/managedDevices") return { value: [{
              id: "srv", azureADDeviceId: "entra", userId: "licensed", operatingSystem: "Windows Server", managementAgent: "mdm",
            }] };
            if (path === "/deviceManagement/managedDevices/srv") return { id: "srv", roleScopeTagIds: ["0"] };
            if (path === "/servicePrincipals") return { value: [{ id: "graph", appRoles: [] }] };
            if (path === "/users") return { value: [
              { id: "operator", accountEnabled: true, assignedLicenses: [] },
              { id: "licensed", accountEnabled: true, assignedLicenses: [{ skuId: "license" }] },
            ] };
            if (path === "/deviceManagement/roleAssignments") return { value: [{ id: "assignment" }] };
            if (path === "/deviceManagement/roleAssignments/assignment") return {
              id: "assignment", members: ["operators"], scopeType: "allDevices", roleScopeTagIds: [],
              roleDefinition: { id: "role", rolePermissions: [{ resourceActions: [{
                allowedResourceActions: ["Microsoft.Intune_" + allowed], notAllowedResourceActions: [],
              }] }] },
            };
            if (path === "/groups/operators" || path === "/groups/scope") return { id: path.split("/").at(-1), isAssignableToRole: false };
            if (path === "/groups/operators/transitiveMembers") return { value: [{ id: "operator", "@odata.type": "#microsoft.graph.user" }] };
            if (path === "/groups/scope/transitiveMembers") return { value: [{ id: "object", deviceId: "entra", "@odata.type": "#microsoft.graph.device" }] };
            return { value: [] };
          },
        }) }),
      } as unknown as RunServiceHost;
      const run = { tenantId: tenant.id, rbacConnection: { homeAccountId: tenant.homeAccountId } } as RunRecord;
      return freshServerAccess(host, run, new AbortController().signal);
    };
    const full = await capture([system]);
    assert.deepEqual(full.gaps, [], source);
    assert.equal(full.paths.length, 1, source);
    const unrestricted = await capture([{ ...system, roleScopeTagIds: [] }]);
    assert.deepEqual(unrestricted.gaps, [], source);
    assert.equal(compareServerAccess(full, unrestricted).status, "unchanged", source);
    const excluded = await capture([{ ...system, assignments: [allDevices, exclude] }]);
    const otherTag = await capture([{ ...system, roleScopeTagIds: ["1"] }]);
    for (const limited of [excluded, otherTag]) {
      assert.deepEqual(limited.gaps, [], source);
      assert.equal(compareServerAccess(full, limited).status, "reduced", source);
    }
    const incompleteScope = async (item: Record<string, unknown>, complete: typeof full, reason: RegExp) => {
      const partial = await capture([item]);
      assert.ok(partial.gaps.some(gap => reason.test(gap)), source + " " + partial.gaps.join(", "));
      assert.equal(partial.paths.length, 0, source);
      assert.equal(compareServerAccess(partial, complete).status, "incomplete", source);
      assert.equal(compareServerAccess(complete, partial).status, "incomplete", source);
      const combined = await capture([item, { ...system, id: "known" }]);
      assert.deepEqual(combined.paths, full.paths, source);
      assert.ok(combined.gaps.some(gap => reason.test(gap)), source);
    };
    for (const roleScopeTagIds of [undefined, null, "", [null], ["0", ""]]) {
      await incompleteScope({ ...system, roleScopeTagIds }, otherTag, /deployment.*scope tags/i);
    }
    await incompleteScope({ ...system, assignments: [allDevices, null] }, excluded, /deployment.*target/i);
    await incompleteScope({ ...system, "assignments@odata.nextLink": "next" }, excluded, /deployment.*target/i);
    await incompleteScope({ ...system, "roleScopeTagIds@odata.nextLink": "next" }, otherTag, /deployment.*scope tags/i);
    for (const target of [
      undefined, null, { groupId: "scope" }, { "@odata.type": "#microsoft.graph.unknownAssignmentTarget", groupId: "scope" },
      { ...group.target, groupId: "" }, { ...exclude.target, groupId: "00000000-0000-0000-0000-000000000000" },
      { ...exclude.target, groupId: "unresolved" }, { ...exclude.target, deviceAndAppManagementAssignmentFilterType: "include" },
    ]) {
      await incompleteScope({ ...system, assignments: [{ target }] }, full, /deployment.*target/i);
      await incompleteScope({ ...system, assignments: [allDevices, { target }] }, excluded, /deployment.*target/i);
    }
    for (const fields of [{}, identity(null), identity("unknownFutureValue"), ...(app ? [{ installExperience: {} }] : [])]) {
      const partial = await capture([{ ...artifact, ...fields }]);
      assert.ok(partial.gaps.some(gap => gap.includes("execution account")), source);
      assert.equal(partial.paths.length, 0, source);
      assert.equal(compareServerAccess(full, partial).status, "incomplete", source);
      assert.equal(compareServerAccess(partial, full).status, "incomplete", source);
    }
    const both = await capture([system, { ...artifact, id: "other" }]);
    assert.deepEqual(both.paths, full.paths);
    assert.ok(both.gaps.some(gap => gap.includes("execution account")), source);
    const otherGroup = { target: { ...group.target, groupId: "operators" } };
    for (const fields of [
      identity("user"), { roleScopeTagIds: ["1"] }, { assignments: [] }, { assignments: [otherGroup] }, { assignments: [allDevices, exclude] },
      { roleScopeTagIds: undefined, assignments: [] }, { assignments: [{}], roleScopeTagIds: ["1"] },
      { roleScopeTagIds: undefined, assignments: [allDevices, exclude] }, { assignments: [allDevices, exclude, {}] },
    ]) {
      const absent = await capture([{ ...artifact, ...fields }]);
      assert.deepEqual(absent.gaps, [], source);
      assert.equal(compareServerAccess(full, absent).status, "reduced", source);
    }
    assert.deepEqual((await capture([artifact], "ManagedDevices_Read")).gaps, [], source);
  }
});
