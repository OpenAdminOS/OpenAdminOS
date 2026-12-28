import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import type { GraphRequestInput, RunContext, RunGraphApi, WritePlan } from "@openadminos/agent-sdk";
import { PERMISSIONS } from "../../../agents/intune-rbac-auditor/access.mjs";
import { buildPlan, DEFAULT_STEPS, planFromTenant } from "../../../agents/intune-rbac-hardener/plan.mjs";
import {
  approverGroup, contosoHardenerEvidence, contosoHardenerSettings, contosoScopeTagSettings, serverDeviceGroup,
} from "../../../packages/qa-graph/fixtures/intune-rbac-hardener-contoso.mjs";
import { agentTemplateToRegistrySummary, parseAgentTemplate } from "./agent-template.js";
import { appVersionSatisfies, loadAgentModule } from "./index.js";
import { noopLlm } from "./llm-ollama.js";
import { createGraphAdapter } from "./graph-adapter.js";
import { intuneRbacWritePolicy, type HardenerCompletedChange } from "./intune-rbac-hardener.js";
import { createSandboxBroker } from "./sandbox-broker.js";

const agentDir = fileURLToPath(new URL("../../../agents/intune-rbac-hardener", import.meta.url));
const auditorDir = fileURLToPath(new URL("../../../agents/intune-rbac-auditor", import.meta.url));
const manifest = parseAgentTemplate(readFileSync(new URL("../../../agents/intune-rbac-hardener/manifest.yaml", import.meta.url), "utf8"));
const agent = agentTemplateToRegistrySummary(manifest);
const evidence = contosoHardenerEvidence();
const emptyGuid = "00000000-0000-0000-0000-000000000000";

test("the bundled hardener requires the nightly that ships undo", () => {
  const minimum = manifest.descriptor.minAppVersion!;
  assert.equal(minimum, "0.8.2-nightly.20261208120000");
  assert.equal(appVersionSatisfies("0.8.1", minimum), false);
  assert.equal(appVersionSatisfies("0.8.2-nightly.20261208092036", minimum), false);
  assert.equal(appVersionSatisfies("0.8.2-nightly.20261208120000", minimum), true);
  assert.equal(appVersionSatisfies("0.8.2", minimum), true);
});

function assertServerOperationsPlan(settings: Record<string, unknown>) {
  const plan = buildPlan({ ...evidence, roleAssignments: [] }, settings);
  assert.equal(plan.actions.length, 1);
  const request = plan.actions[0]?.request;
  assert.equal(request?.method, "POST");
  assert.equal(request.path, "/deviceManagement/roleDefinitions");
  assert.equal((request.body as { displayName: string }).displayName, "Server Operations (No Wipe)");
}

test("the bundled hardener defaults plan only the unassigned Server Operations role", () => {
  const settings = Object.fromEntries(
    (manifest.definition.settings ?? [])
      .filter(setting => setting.default !== undefined)
      .map(setting => [setting.id, setting.default]),
  );
  assert.equal(DEFAULT_STEPS, settings.steps);
  assertServerOperationsPlan(settings);
});

for (const [label, settings] of Object.entries({
  empty: { steps: "" },
  whitespace: { steps: "   " },
  commas: { steps: " , , " },
  missing: {},
})) {
  test(`the hardener uses the default step when steps are ${label}`, () => {
    assertServerOperationsPlan(settings);
  });
}

test("the hardener preserves a saved non-empty step selection", () => {
  assert.throws(
    () => buildPlan(evidence, { steps: "not-a-step" }),
    /Step "not-a-step" is unavailable for automation/,
  );
});

function context(writes: GraphRequestInput[], users = evidence.users, createPolicy = false): RunContext {
  const values = new Map([
    ["/deviceManagement/roleDefinitions", evidence.roleDefinitions],
    ["/deviceManagement/roleAssignments", evidence.roleAssignments],
    ["/deviceManagement/roleScopeTags", evidence.scopeTags],
    ["/deviceManagement/operationApprovalPolicies", evidence.maaPolicies],
    ["/roleManagement/directory/roleAssignments", evidence.entraAssignments],
    ["/roleManagement/directory/roleDefinitions", evidence.entraDefinitions],
    ["/users", users],
    [`/groups/${approverGroup}/transitiveMembers`, evidence.users],
    [`/groups/${approverGroup}/members`, evidence.users],
    [`/groups/${serverDeviceGroup}/transitiveMembers`, []],
  ]);
  const graph = {
    async request(input: GraphRequestInput) {
      if (input.method !== "GET") {
        writes.push(structuredClone(input));
        return createGraphAdapter({
          tokenProvider: async () => "fixture", unauditedWrites: true,
          fetchImpl: async () => {
            if (input.path.endsWith("operationApprovalPolicies")) {
              return createPolicy ? Response.json({ id: "contoso-policy-id" }, { status: 201 })
                : new Response("Intune refused the policy.", { status: 400 });
            }
            if (input.path === "/deviceManagement/roleScopeTags") return Response.json({ id: "contoso-tag-id" }, { status: 201 });
            if (input.path === "/deviceManagement/roleScopeTags/contoso-tag-id/assign") {
              return Response.json({ value: [{
                id: `${serverDeviceGroup}_0`,
                target: { "@odata.type": "#microsoft.graph.groupAssignmentTarget", groupId: serverDeviceGroup },
              }] });
            }
            return Response.json({ id: "contoso-role-id" }, { status: 201 });
          },
        }).request(input);
      }
      if (input.path === "/deviceManagement/roleAssignments/contoso-approver-assignment") {
        assert.equal(input.query?.$expand, "roleDefinition");
        return { ...evidence.roleAssignments[0], roleDefinition: { id: "contoso-role", rolePermissions: [] } };
      }
      const group = evidence.groups.find(group => input.path === `/groups/${group.id}`);
      if (group) return group;
      if (!values.has(input.path)) throw new Error(`Unexpected fixture read ${input.path}`);
      return { value: values.get(input.path) };
    },
  } as unknown as RunGraphApi;
  return { agent, graph, providerId: "ollama", llm: noopLlm, settings: contosoHardenerSettings, realWrites: true, log() {},
    async step(_label, _detail, fn) { return fn(); },
  };
}

test("only the verified bundled hardener can enter the script write flow", async () => {
  const bundled = await loadAgentModule({ ...agent, registryPath: "agents/intune-rbac-hardener" });
  assert.equal(bundled.mode, "write");
  await assert.rejects(loadAgentModule({ ...agent, registryPath: agentDir }), /Only verified bundled scripts/);

  const ctx = context([]);
  const policy = intuneRbacWritePolicy(agentDir, auditorDir);
  const plan = buildPlan(evidence, contosoHardenerSettings);
  const unverified = createSandboxBroker({ agent, ctx });
  assert.equal((await unverified.handle({ id: "write", method: "write.plan", params: plan })).ok, false);
  const verified = createSandboxBroker({ agent, ctx, allowWritePlan: true, validateScriptWritePlan: policy.validate });
  assert.equal((await verified.handle({ id: "write", method: "write.plan", params: plan })).ok, true);
  assert.deepEqual(verified.getWritePlan(), plan);
  const direct = await verified.handle({ id: "direct", method: "graph.request", params: { method: "POST", path: plan.actions[0]!.request!.path } });
  assert.equal(direct.ok, false);
});

test("host validation refuses unreviewable Intune writes and preserves per-object outcomes", async () => {
  const module = await loadAgentModule(agent);
  assert.equal(module.mode, "write");
  const writes: GraphRequestInput[] = [];
  const ctx = context(writes);
  const plan = buildPlan(evidence, contosoHardenerSettings);
  for (const [method, target] of [
    ["PATCH", "/deviceManagement/roleDefinitions/1"],
    ["DELETE", "/deviceManagement/managedDevices/1"],
    ["PATCH", "/deviceManagement/settings/scopedPermissions"],
    ["PATCH", "/deviceManagement/settings/allowUnlicensedAdmins"],
    ["POST", "/deviceManagement/operationApprovalRequests/1/approve"],
    ["POST", "/deviceManagement/operationApprovalRequests/1/complete"],
    ["POST", "/deviceManagement/operationApprovalRequests/1/cancel"],
  ] as const) {
    const modified: WritePlan = structuredClone(plan);
    modified.actions[0]!.request = { method, path: target };
    await assert.rejects(module.apply(ctx, modified), /is not declared/);
  }
  const spoofed = structuredClone(plan);
  spoofed.actions[1]!.request!.body = { displayName: "Unreviewed Roles policy", policyType: "role" };
  await assert.rejects(module.apply(ctx, spoofed), /differs from the verified/);
  spoofed.actions[1]!.request = { method: "DELETE", path: "/deviceManagement/roleAssignments/1" };
  await assert.rejects(module.apply(ctx, spoofed), /differs from the verified/);
  assert.deepEqual(writes, []);
  const outcome = await module.apply(ctx, plan);
  assert.equal(writes.length, 2);
  assert.match(outcome.summary, /Applied 1 of 2.*1 failed/);
  assert.match(JSON.stringify(outcome.result), /Intune refused the policy.*Check Intune for this object/);
});

test("the host posts the reviewed scope-tag assignment to the newly created tag", async () => {
  const module = await loadAgentModule(agent);
  assert.equal(module.mode, "write");
  const writes: GraphRequestInput[] = [];
  const ctx = { ...context(writes), settings: contosoScopeTagSettings };
  const plan = buildPlan(evidence, contosoScopeTagSettings);
  const outcome = await module.apply(ctx, plan);

  assert.deepEqual(writes, [{
    method: "POST",
    path: "/deviceManagement/roleScopeTags",
    body: { displayName: "Servers" },
  }, {
    method: "POST",
    path: "/deviceManagement/roleScopeTags/contoso-tag-id/assign",
    body: {
      assignments: [{
        "@odata.type": "#microsoft.graph.roleScopeTagAutoAssignment",
        target: { "@odata.type": "#microsoft.graph.groupAssignmentTarget", groupId: serverDeviceGroup },
      }],
    },
  }]);
  assert.equal(outcome.summary, "Applied 2 of 2 Intune RBAC changes.");
});

test("host validation blocks apply if the device-action policy loses an enabled approver", async () => {
  const module = await loadAgentModule(agent);
  assert.equal(module.mode, "write");
  const plan = buildPlan(evidence, contosoHardenerSettings);
  const writes: GraphRequestInput[] = [];
  const users = evidence.users.map((user, index) => ({ ...user, accountEnabled: index === 0 }));

  await assert.rejects(module.apply(context(writes, users), plan),
    /Approval for device actions needs at least two enabled human approvers/);
  assert.deepEqual(writes, []);
});

test("hardener settings metadata parses and rejects malformed options, pickers and conditions", () => {
  const source = readFileSync(new URL("../../../agents/intune-rbac-hardener/manifest.yaml", import.meta.url), "utf8");
  const fields = parseAgentTemplate(source).definition.settings!;
  assert.equal(fields.find(field => field.id === "steps")?.options?.length, 6);
  assert.equal(fields.find(field => field.id === "approverGroupIds")?.picker, "entra-group");
  assert.deepEqual(fields.find(field => field.id === "policyPlatform")?.requiredWhen?.includes, ["maa-deviceAction", "maa-script", "maa-role"]);
  assert.throws(() => parseAgentTemplate(source.replace("picker: entra-group", "picker: made-up")), /unknown directory picker/);
  assert.throws(() => parseAgentTemplate(source.replace("value: maa-role", "value: maa-script")), /unique values/);
  assert.throws(() => parseAgentTemplate(source.replace("setting: steps", "setting: missing")), /reference another setting/);
});

test("hardener precheck returns the same read-only action count and tags settings refusals", async () => {
  const writes: GraphRequestInput[] = [];
  const ctx = context(writes);
  const policy = intuneRbacWritePolicy(agentDir, auditorDir);
  const success = await policy.precheck(ctx.graph, contosoHardenerSettings);
  assert.deepEqual(success, { ok: true, actionsCount: 2, skipped: [], approvers: 2,
    summary: buildPlan(evidence, contosoHardenerSettings).summary });
  const result = await policy.precheck(ctx.graph, { steps: "123" });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.field, "steps");
  assert.throws(() => buildPlan(evidence, { steps: "servers-scope-tag" }), { field: "serverDeviceGroupId" });
  assert.throws(() => buildPlan(evidence, { ...contosoHardenerSettings, policyPlatform: "unavailable" }), { field: "policyPlatform" });
  assert.deepEqual(buildPlan(evidence, { ...contosoHardenerSettings, policyPlatform: "" }), buildPlan(evidence, contosoHardenerSettings));
  assert.deepEqual(writes, []);
});

test("apply records IDs and reviewed properties only for real creations", async () => {
  const module = await loadAgentModule(agent);
  assert.equal(module.mode, "write");
  const writes: GraphRequestInput[] = [];
  const settings = { ...contosoHardenerSettings, ...contosoScopeTagSettings,
    steps: `${contosoHardenerSettings.steps},${contosoScopeTagSettings.steps}` };
  const ctx = { ...context(writes, evidence.users, true), settings };
  const plan = buildPlan(evidence, settings);
  const completed = (await module.apply(ctx, plan)).result as { completed: HardenerCompletedChange[] };
  const byKind = Object.fromEntries(completed.completed.map(({ kind, objectId, displayName, properties }) =>
    [String(kind), { objectId, displayName, properties }]));
  assert.deepEqual(byKind, {
    role: { objectId: "contoso-role-id", displayName: "Server Operations (No Wipe)",
      properties: { allowedResourceActions: PERMISSIONS.serverOperations } },
    scopeTag: { objectId: "contoso-tag-id", displayName: "Servers", properties: undefined },
    scopeTagAssignment: { objectId: `${serverDeviceGroup}_0`,
      displayName: plan.actions.find(action => action.request?.path.endsWith("/assign"))!.label,
      properties: { scopeTagId: "contoso-tag-id", groupId: serverDeviceGroup } },
    approvalPolicy: { objectId: "contoso-policy-id", displayName: "Require approval for Device actions",
      properties: { policyType: "deviceAction", policyPlatform: "windows10AndLater", approverGroupIds: [approverGroup] } },
  });
  const simulated = (await module.apply({ ...ctx, realWrites: false }, plan)).result as typeof completed;
  assert.equal(writes.length, 4);
  assert.equal(simulated.completed.length, 4);
  assert.ok(simulated.completed.every(change => !Object.hasOwn(change, "objectId")));
});

async function undoFixture(policyReply: () => unknown = () => undefined, roleReply: () => unknown = () => undefined) {
  const module = await loadAgentModule(agent);
  assert.equal(module.mode, "write");
  const writes: GraphRequestInput[] = [];
  const role = { id: "contoso-role", displayName: "Contoso Operators" };
  const assignment = { id: "contoso-assignment", displayName: "Contoso Assignment", roleDefinitionId: role.id };
  const tag = { id: "contoso-tag", displayName: "Servers" };
  const policySettings = { policyType: "deviceAction", policyPlatform: "windows10AndLater", approverGroupIds: [] };
  const policy = { id: "contoso-policy", displayName: "Contoso Approval", ...policySettings };
  const __undoObjects = [
    { ...role, kind: "role" }, { ...tag, kind: "scopeTag" },
    { ...assignment, kind: "assignment", properties: { roleDefinitionId: role.id } },
    { ...policy, kind: "approvalPolicy", properties: policySettings },
  ].map(row => ({ ...row, name: row.displayName, objectId: row.id }));
  const rows = new Map<string, unknown>([
    ["roleDefinitions", { value: [role] }], ["roleAssignments", { value: [assignment] }],
    [`roleAssignments/${assignment.id}`, assignment],
    ["operationApprovalPolicies", { value: [policy] }],
  ]);
  const graph = { async request(input: GraphRequestInput) {
    if (input.method === "GET") {
      const path = input.path.replace("/deviceManagement/", "");
      assert.ok(rows.has(path), `Unexpected undo read: ${input.path}`);
      return rows.get(path);
    }
    writes.push(input);
    if (input.path.endsWith(policy.id)) return policyReply();
    if (input.path.endsWith(role.id)) return roleReply();
  } } as RunGraphApi;
  const settings = { __undoRunId: "contoso-original", __undoObjects };
  const plan = await planFromTenant(input => graph.request(input), settings);
  return { module, ctx: { ...context(writes), graph, settings }, plan, writes, role };
}

test("undo verifies current tenant evidence before sending a delete", async () => {
  const { module, ctx, plan, writes, role } = await undoFixture();
  role.displayName = "Contoso Renamed";
  await assert.rejects(module.apply(ctx, plan),
    { message: "The tenant changed since this undo was planned. Start the undo again and review the new plan." });
  assert.deepEqual(writes, []);
});

test("pending assignment removal blocks undo of its role across GUID casing differences", async () => {
  const module = await loadAgentModule(agent);
  assert.equal(module.mode, "write");
  const roleId = "aaaaaaab-1234-5678-abcd-000000000001";
  const role = { id: roleId, displayName: "Operators" };
  const assignment = { id: "assignment", displayName: "Assignment", roleDefinitionId: roleId };
  const settings = { __undoRunId: "original", __undoObjects: [
    { ...role, kind: "role", objectId: roleId },
    { ...assignment, kind: "assignment", objectId: assignment.id, properties: { roleDefinitionId: roleId.toUpperCase() } },
  ] };
  const writes: GraphRequestInput[] = [];
  const ctx = { ...context(writes), settings };
  ctx.graph.request = async ({ method, path }) => {
    if (method === "GET") {
      if (path === "/deviceManagement/roleDefinitions") return { value: [role] };
      if (path === "/deviceManagement/roleAssignments") return { value: [assignment] };
      assert.equal(path, "/deviceManagement/roleAssignments/assignment");
      return assignment;
    }
    writes.push({ method, path });
    return { status: 202 };
  };
  const plan = await planFromTenant(input => ctx.graph.request(input), settings);
  assert.equal(plan.actions.length, 2);
  const outcome = await module.apply(ctx, plan);
  assert.deepEqual(writes, [{ method: "DELETE", path: "/deviceManagement/roleAssignments/assignment" }]);
  assert.equal((outcome.result as { pendingApprovalCount: number }).pendingApprovalCount, 1);
});

for (const label of ["completed", "accepted", "approval error"] as const) {
  test(`undo sends deletes in dependency order with a policy response of ${label}`, async () => {
    const adapter = createGraphAdapter({ tokenProvider: async () => "contoso-token", unauditedWrites: true,
      fetchImpl: async () => new Response(null, { status: 202 }) });
    const response = label === "accepted" ? await adapter.request({
      method: "DELETE", path: "/deviceManagement/operationApprovalPolicies/contoso-policy",
    }) : undefined;
    if (label === "accepted") assert.deepEqual(response, { status: 202 });
    const { module, ctx, plan, writes } = await undoFixture(() => {
      if (label === "approval error") throw new Error("An approval request is required.");
      return response;
    });
    const { completed, pendingApproval, failed } = (await module.apply(ctx, plan)).result as {
      completed: HardenerCompletedChange[]; pendingApproval: Array<HardenerCompletedChange & { detail: string }>; failed: unknown[];
    };
    assert.deepEqual(writes, [
      "operationApprovalPolicies/contoso-policy", "roleAssignments/contoso-assignment",
      "roleDefinitions/contoso-role",
    ].map(path => ({ method: "DELETE", path: `/deviceManagement/${path}` })));
    assert.deepEqual(completed.map(change => change.kind),
      label === "completed" ? ["approvalPolicy", "assignment", "role"] : ["assignment", "role"]);
    assert.deepEqual(failed, []);
    assert.deepEqual(pendingApproval.map(change => [change.objectId, change.kind, change.detail]), label === "completed" ? [] : [
      ["contoso-policy", "approvalPolicy", "A second admin must approve this removal in Intune. Requests expire after 3 days."],
    ]);
  });
}

test("undo records a role delete accepted for approval without reporting it as deleted", async () => {
  const { module, ctx, plan } = await undoFixture(undefined, () => ({ status: 202 }));
  const outcome = await module.apply(ctx, plan);
  const { completed, pendingApproval, failed } = outcome.result as {
    completed: HardenerCompletedChange[]; pendingApproval: HardenerCompletedChange[]; failed: unknown[];
  };
  assert.ok(completed.every(change => change.kind !== "role"));
  assert.deepEqual(pendingApproval.map(change => [change.objectId, change.kind]), [["contoso-role", "role"]]);
  assert.deepEqual(failed, []);
});

test("undo records a Graph 404 as already removed", async () => {
  const adapter = createGraphAdapter({ tokenProvider: async () => "contoso-token", unauditedWrites: true,
    fetchImpl: async () => new Response(null, { status: 404 }) });
  const { module, ctx, plan } = await undoFixture(undefined, () => adapter.request({
    method: "DELETE", path: "/deviceManagement/roleDefinitions/contoso-role",
  }));
  const outcome = await module.apply(ctx, plan);
  const { completed, alreadyRemoved, failed } = outcome.result as {
    completed: HardenerCompletedChange[]; alreadyRemoved: HardenerCompletedChange[]; failed: unknown[];
  };
  assert.ok(completed.every(change => change.kind !== "role"));
  assert.deepEqual(alreadyRemoved.map(change => change.objectId), ["contoso-role"]);
  assert.deepEqual(failed, []);
  assert.match(outcome.summary, /1 already removed/);
});

for (const [label, status, body, expected] of [
  ["created", 201, { id: "role-1", status: 202 }, "completed"],
  ["empty accepted", 202, null, "pending"],
  ["accepted with ID", 202, { id: "approval-1", httpStatus: 201 }, "pending"],
  ["approval with ID", 202, { id: "approval-1", "@odata.type": "#microsoft.graph.operationApprovalRequest" }, "pendingApproval"],
  ["approval error", 400, { error: { code: "OperationApprovalRequestCreated" } }, "pendingApproval"],
  ["pending approval with ID", 201, { id: "request-1", approvalStatus: "pending" }, "pendingApproval"],
  ["approval created on denial", 403, { error: { code: "Forbidden", message: "An approval request has been submitted." } }, "pendingApproval"],
  ["approval prerequisite", 403, { error: { code: "Forbidden", message: "This operation requires approval. Supply a justification to create a request." } }, "failed"],
  ["approval request not created", 403, { error: { code: "OperationApprovalRequestRequired", message: "Approval request was not created." } }, "failed"],
  ["missing ID", 201, {}, "unknown"],
  ["malformed ID", 201, { id: "../object" }, "unknown"],
  ["empty GUID", 201, { id: emptyGuid }, "unknown"],
  ["ambiguous server error", 503, {}, "unknown"],
  ["lost response", 0, null, "unknown"],
  ["audit result unavailable", 201, { id: "role-1" }, "unknown"],
] as const) {
  test(`the real Graph create and hardener report ${label} as ${expected}`, async () => {
    const attempts: string[] = [];
    let posts = 0;
    const graph = createGraphAdapter({
      tokenProvider: async () => "fixture",
      writeAudit: {
        attempted: event => { attempts.push(event.attemptId); assert.equal(event.actionId, DEFAULT_STEPS); },
        result: event => {
          assert.equal(event.attemptId, attempts[0]);
          if (label === "audit result unavailable") throw new Error("storage is full");
        },
      },
      log() {},
      fetchImpl: async (_url, init) => {
        posts++;
        assert.equal(init?.method, "POST");
        if (!status) throw new Error("connection lost after dispatch");
        return new Response(body && JSON.stringify(body), { status });
      },
    });
    const output = await intuneRbacWritePolicy(agentDir, auditorDir).apply(
      { ...context([]), graph, settings: {} }, buildPlan(evidence, {}));
    const result = output.result as Record<string, Array<{ objectId?: string; attemptId?: string }>>;
    assert.equal(posts, 1);
    assert.equal(attempts.length, 1);
    assert.equal(result[expected]?.length, 1);
    assert.equal(result[expected]?.[0]?.attemptId, attempts[0]);
    assert.equal(result[expected]?.[0]?.objectId, expected === "completed" ? "role-1" : undefined);
    assert.equal(result.completed?.length, expected === "completed" ? 1 : 0);
    assert.match(output.summary, expected === "completed" ? /^Applied 1 of 1/ : /^Applied 0 of 1/);
    if (expected !== "pendingApproval") assert.doesNotMatch(output.summary, /pending approval/i);
  });
}

const helpdeskSettings = {
  steps: "workstation-helpdesk-role", memberGroupIds: approverGroup,
  workstationGroupId: serverDeviceGroup, workstationScopeTagId: "7",
};
for (const [label, settings, status, id, expected] of [
  ["pending scope tag", contosoScopeTagSettings, 202, "approval-42", "pending"],
  ["scope tag with an empty GUID", contosoScopeTagSettings, 201, emptyGuid, "unknown"],
  ["reserved Default scope tag", contosoScopeTagSettings, 201, "0", "unknown"],
  ["role with an empty GUID", helpdeskSettings, 201, emptyGuid, "unknown"],
] as const) {
  test(`a ${label} cannot be used for assignment or undo`, async () => {
    const calls: string[] = [];
    const graph = createGraphAdapter({
      tokenProvider: async () => "fixture", unauditedWrites: true,
      fetchImpl: async url => {
        calls.push(String(url));
        return Response.json({ id }, { status });
      },
    });
    const plan = buildPlan({ ...evidence, scopeTags: [{ id: "7" }] }, settings);
    assert.equal(plan.actions.length, 2);
    const result = (await intuneRbacWritePolicy(agentDir, auditorDir).apply(
      { ...context([]), graph, settings }, plan)).result as Record<string, HardenerCompletedChange[]>;
    assert.equal(calls.length, 1);
    assert.equal(result[expected]?.length, 1);
    assert.equal(result[expected]?.[0]?.objectId, undefined);
    assert.equal(JSON.stringify(result).includes(JSON.stringify(id)), false);
    assert.deepEqual(result.completed, []);
    assert.equal(result.failed?.[0]?.id, plan.actions[1]?.id);
  });
}

test("an empty GUID in the scope-tag assignment collection cannot confirm the assignment", async () => {
  const calls: string[] = [];
  const graph = createGraphAdapter({
    tokenProvider: async () => "fixture", unauditedWrites: true,
    fetchImpl: async url => {
      calls.push(String(url));
      return calls.length === 1 ? Response.json({ id: "3" }, { status: 201 })
        : Response.json({ value: [{ id: emptyGuid }] });
    },
  });
  const plan = buildPlan(evidence, contosoScopeTagSettings);
  const outcome = await intuneRbacWritePolicy(agentDir, auditorDir).apply(
    { ...context([]), graph, settings: contosoScopeTagSettings }, plan);
  const result = outcome.result as { completed: HardenerCompletedChange[]; unknown: HardenerCompletedChange[] };
  assert.equal(calls.length, 2);
  assert.match(calls[1]!, /roleScopeTags\/3\/assign$/);
  assert.deepEqual(result.completed.map(change => change.objectId), ["3"]);
  assert.deepEqual(result.unknown.map(change => change.id), [plan.actions[1]?.id]);
  assert.doesNotMatch(JSON.stringify(result), new RegExp(emptyGuid));
  assert.match(outcome.summary, /Applied 1 of 2.*1 with unknown effect/);
});
