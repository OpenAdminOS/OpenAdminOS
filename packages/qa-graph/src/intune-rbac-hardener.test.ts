import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PERMISSIONS } from "../../../agents/intune-rbac-auditor/access.mjs";
import * as planner from "../../../agents/intune-rbac-hardener/plan.mjs";
import {
  approverGroup, approverOne, contosoHardenerEvidence, contosoHardenerSettings, contosoScopeTagSettings, serverDeviceGroup,
} from "../fixtures/intune-rbac-hardener-contoso.mjs";

const { buildPlan, buildUndoPlan } = planner as typeof planner & {
  buildUndoPlan(evidence: Record<string, unknown>, objects: unknown[]): ReturnType<typeof planner.buildPlan>;
};

describe("Intune RBAC hardener plans", () => {
  const roleSettings = { ...contosoHardenerSettings, steps: "maa-role" };

  it("plans a custom role and device-action policy with the expiry warning", () => {
    const plan = buildPlan(contosoHardenerEvidence(), contosoHardenerSettings);
    assert.deepEqual(plan.actions.map(action => action.id), ["server-operations-role", "maa-deviceAction"]);
    assert.equal(plan.confirmationPhrase, "APPLY 2 RBAC CHANGES");
    assert.ok(plan.actions.every(action => action.request?.method === "POST"));
    assert.equal((plan.actions[0]?.request?.body as Record<string, unknown>)["@odata.type"], "#microsoft.graph.deviceAndAppManagementRoleDefinition");
    assert.doesNotMatch(JSON.stringify(plan.actions[0]?.request?.body), /_Wipe|_Retire|_Delete/);
    assert.match(plan.actions[1]?.description ?? "", /expire after 3 days.*no notifications/);
  });

  it("refuses a device-action policy with only one distinct enabled approver", () => {
    const evidence = contosoHardenerEvidence();
    const group = evidence.groups[0]!;
    group.members = evidence.users.slice(0, 1);
    const secondGroupId = "01000000-0000-4000-8000-000000000002";
    evidence.groups.push({ ...group, id: secondGroupId });
    const settings = { ...contosoHardenerSettings, steps: "maa-deviceAction" };
    for (const approverGroupIds of [approverGroup, `${approverGroup},${secondGroupId}`]) {
      assert.throws(() => buildPlan(evidence, { ...settings, approverGroupIds }),
        /Approval for device actions needs at least two enabled human approvers.*Add a second approver/);
    }

    assert.throws(() => buildPlan(evidence, { ...settings, breakGlass: approverOne }), /break-glass account/);
  });

  it("plans a device-action policy with two enabled approvers across separate groups", () => {
    const evidence = contosoHardenerEvidence();
    const group = evidence.groups[0]!;
    const secondGroupId = "01000000-0000-4000-8000-000000000002";
    const secondGroup = { ...group, id: secondGroupId, members: evidence.users.slice(1), directMembers: [] };
    group.members = evidence.users.slice(0, 1);
    evidence.groups.push(secondGroup);
    const plan = buildPlan(evidence, {
      ...contosoHardenerSettings, steps: "maa-deviceAction", approverGroupIds: `${approverGroup},${secondGroupId}`,
    });
    assert.deepEqual(plan.actions.map(action => action.id), ["maa-deviceAction"]);
    const body = plan.actions[0]?.request?.body as { approverGroupIds: string[] };
    assert.deepEqual(body.approverGroupIds, [approverGroup, secondGroupId]);
  });

  it("refuses a script policy when the second approver's account is disabled", () => {
    const evidence = contosoHardenerEvidence();
    evidence.users = evidence.users.map((user, index) => ({ ...user, accountEnabled: index === 0 }));
    assert.throws(() => buildPlan(evidence, { ...contosoHardenerSettings, steps: "maa-script" }),
      /Approval for scripts needs at least two enabled human approvers/);
  });

  it("requires two enabled Intune Administrators who are direct members of the Roles approver group", () => {
    assert.equal(buildPlan(contosoHardenerEvidence(), roleSettings).actions.length, 1);
    const evidence = contosoHardenerEvidence();
    evidence.users[1]!.accountEnabled = false;
    assert.throws(() => buildPlan(evidence, roleSettings), /lock out.*two enabled human approvers/);
    evidence.users[1]!.accountEnabled = true;
    evidence.entraAssignments.pop();
    assert.throws(() => buildPlan(evidence, roleSettings), /two enabled human approvers/);
    assert.throws(() => buildPlan({ ...evidence, groups: [] }, roleSettings), /membership could not be verified/);
    const nested = contosoHardenerEvidence();
    nested.groups[0]!.directMembers = [];
    assert.throws(() => buildPlan(nested, roleSettings), /two enabled human approvers/);
    assert.equal(buildPlan({ ...contosoHardenerEvidence(), roleAssignments: [] }, roleSettings).actions.length, 1);
  });

  it("refuses a Roles approver group assigned only Roles Read even with all scope tags", () => {
    const evidence = contosoHardenerEvidence();
    const definition = {
      id: "read-only-role",
      rolePermissions: [{ resourceActions: [{ allowedResourceActions: ["Microsoft.Intune_Roles_Read"] }] }],
    };
    assert.throws(() => buildPlan({
      ...evidence,
      entraAssignments: [],
      roleDefinitions: [definition],
      roleAssignments: [{
        ...evidence.roleAssignments[0],
        roleDefinitionId: definition.id,
        roleScopeTagIds: [],
      }],
    }, roleSettings), /Approval for Multi Admin Approval permission/);
  });

  it("accepts a group role with approval permission and Default tag access", () => {
    const evidence = contosoHardenerEvidence();
    const permissions = [{ actions: [], resourceActions: [{ allowedResourceActions: [PERMISSIONS.maaApproval] }] }];
    const roleDefinition = { id: "contoso-approval-role", permissions, rolePermissions: permissions };
    const assignment = { ...evidence.roleAssignments[0], roleDefinition };
    const delegated = { ...evidence, entraAssignments: [],
      roleAssignments: [{ ...assignment, roleScopeTagIds: ["0", "contoso-tag"] }] };
    assert.equal(buildPlan(delegated, roleSettings).actions.length, 1);
    assert.equal(buildPlan({ ...delegated, roleDefinitions: [roleDefinition], roleAssignments: [
      { ...assignment, roleDefinition: null, roleDefinitionId: roleDefinition.id, roleScopeTagIds: [] },
    ] }, roleSettings).actions.length, 1);
    assert.throws(() => buildPlan({ ...delegated,
      roleAssignments: [{ ...assignment, roleScopeTagIds: ["contoso-tag"] }],
    }, roleSettings), /two enabled human approvers/);
    evidence.groups[0]!.directMembers = evidence.users.slice(0, 1);
    assert.throws(() => buildPlan(delegated, roleSettings), /two enabled human approvers/);
  });

  it("protects Global Administrators and explicit break-glass principals", () => {
    const evidence = contosoHardenerEvidence();
    for (const breakGlass of [approverOne, "approver1@contoso.onmicrosoft.com"]) {
      assert.throws(() => buildPlan(evidence, { ...roleSettings, breakGlass }), /break-glass account/);
    }
    const emergencyNamed = contosoHardenerEvidence();
    emergencyNamed.users[0]!.displayName = "Contoso emergency access";
    assert.throws(() => buildPlan(emergencyNamed, roleSettings), /break-glass account/);
    const globalAdmin = "62e90394-69f5-4237-9190-012177145e10";
    evidence.entraDefinitions.push({ id: globalAdmin, templateId: globalAdmin });
    evidence.entraAssignments[0]!.roleDefinitionId = globalAdmin;
    assert.throws(() => buildPlan(evidence, roleSettings), /Global Administrator/);
  });

  it("refuses manual tenant settings and approval request operations", () => {
    for (const steps of ["scoped-permissions", "unlicensed-admins", "maa-requests",
      "approve", "complete", "cancel", "delete-role", "patch-assignment"]) {
      assert.throws(() => buildPlan(contosoHardenerEvidence(), { steps }), /unavailable for automation/);
    }
  });

  it("skips an existing role by display name", () => {
    const evidence = contosoHardenerEvidence();
    evidence.roleDefinitions.push({ displayName: "server operations (no wipe)", isBuiltIn: true });
    const plan = buildPlan(evidence, contosoHardenerSettings);
    assert.match(plan.summary, /already exists and was skipped/);
    assert.deepEqual(plan.actions.map(action => action.id), ["maa-deviceAction"]);
  });

  it("plans the exact scope-tag auto-assignment request for the selected device group", () => {
    const evidence = contosoHardenerEvidence();
    assert.throws(() => buildPlan(evidence, { steps: "servers-scope-tag" }), /server device group object ID/);
    const plan = buildPlan(evidence, contosoScopeTagSettings);
    const assignment = plan.actions[1];
    assert.deepEqual(assignment?.request, {
      method: "POST",
      path: "/deviceManagement/roleScopeTags/{createdScopeTagId}/assign",
      body: {
        assignments: [{
          "@odata.type": "#microsoft.graph.roleScopeTagAutoAssignment",
          target: { "@odata.type": "#microsoft.graph.groupAssignmentTarget", groupId: serverDeviceGroup },
        }],
      },
    });
    assert.deepEqual(assignment?.metadata, {
      before: "New tag has no auto-assignment",
      after: `Device group: ${serverDeviceGroup}`,
    });
  });

  it("builds a workstation role and dependent create-only assignment", () => {
    const evidence = contosoHardenerEvidence();
    evidence.scopeTags.push({ id: "1", displayName: "Workstations" });
    const helpdesk = buildPlan(evidence, { steps: "workstation-helpdesk-role",
      memberGroupIds: approverGroup, workstationGroupId: approverGroup, workstationScopeTagId: "1" });
    assert.equal(helpdesk.actions[1]?.request?.path, "/deviceManagement/roleAssignments");
    const operations = new Set(JSON.parse(readFileSync(new URL("../fixtures/intune-resource-operations.json", import.meta.url), "utf8")));
    const roleBody = helpdesk.actions[0]?.request?.body as {
      rolePermissions: Array<{ resourceActions: Array<{ allowedResourceActions: string[] }> }>;
    };
    for (const entry of roleBody.rolePermissions.flatMap(permission => permission.resourceActions)) {
      assert(entry.allowedResourceActions.every(id => operations.has(id)));
    }
    assert.match(JSON.stringify(helpdesk.actions[1]?.request?.body), /resourceScope.*roleScopeTagIds.*createdRoleId/);
  });
});

describe("Intune RBAC undo plans", () => {
  const role = { id: "contoso-role", displayName: "Contoso Operators", permissions: ["ManagedDevices_Read"] };
  const tag = { id: "contoso-tag", displayName: "Servers", assignments: [{ target: { groupId: serverDeviceGroup } }] };
  const assignment = { id: "contoso-assignment", displayName: "Contoso Assignment", roleDefinitionId: role.id, roleScopeTagIds: [tag.id] };
  const policySettings = { policyType: "deviceAction", policyPlatform: "windows10AndLater", approverGroupIds: [approverGroup] };
  const policy = { id: "contoso-policy", displayName: "Contoso Approval", ...policySettings };
  const objects = [
    { ...role, kind: "role", properties: { allowedResourceActions: role.permissions } },
    { ...tag, kind: "scopeTag" },
    { id: "contoso-tag-assignment", displayName: "Contoso Servers", kind: "scopeTagAssignment",
      properties: { scopeTagId: tag.id, groupId: serverDeviceGroup } },
    { ...assignment, kind: "assignment", properties: { roleDefinitionId: role.id, roleScopeTagIds: [tag.id] } },
    { ...policy, kind: "approvalPolicy", properties: policySettings },
  ].map(row => ({ ...row, name: row.displayName, objectId: row.id }));
  const evidence = { roleDefinitions: [role], roleAssignments: [assignment], maaPolicies: [policy] };
  const roleId = "aaaaaaab-1234-5678-abcd-000000000001";
  const assignmentId = "bbbbbbba-1234-5678-abcd-000000000002";
  const createdRole = { ...role, kind: "role", objectId: roleId, properties: { allowedResourceActions: role.permissions } };

  it("matches GUIDs in either case and keeps the original reviewed role ID in the delete request", () => {
    for (const id of [roleId, roleId.toUpperCase()]) {
      const live = { roleDefinitions: [{ ...role, id }], roleAssignments: [] };
      const plan = buildUndoPlan(live, [{ ...createdRole, objectId: roleId.toUpperCase() }]);
      assert.equal(plan.actions[0]?.request?.path, `/deviceManagement/roleDefinitions/${roleId.toUpperCase()}`);
      assert.equal(plan.actions[0]?.metadata?.objectId, roleId.toUpperCase());
    }
    const distinct = { roleDefinitions: [{ ...role, id: "opaque-a" }], roleAssignments: [] };
    assert.throws(() => buildUndoPlan(distinct, [{ ...createdRole, objectId: "opaque-A" }]), /Nothing left to undo/);
  });

  it("blocks role deletion for an external assignment even if its role GUID differs in case", () => {
    const live = {
      roleDefinitions: [{ ...role, id: roleId }],
      roleAssignments: [{ ...assignment, roleDefinition: { id: roleId.toUpperCase() } }],
    };
    assert.throws(() => buildUndoPlan(live, [createdRole]), /Nothing left to undo/);
  });

  it("reconciles assignment detail and dependency GUIDs without changing the reviewed diff", async () => {
    const settings = { __undoRunId: "run", __undoObjects: [createdRole, {
      ...assignment, kind: "assignment", objectId: assignmentId, properties: { roleDefinitionId: roleId, members: ["opaque-A"] },
    }] };
    const plan = (upper: boolean, member = "opaque-A") => planner.planFromTenant(async ({ method, path }) => {
      assert.equal(method, "GET");
      if (path === "/deviceManagement/roleDefinitions") return { value: [{ ...role, id: roleId }] };
      if (path === "/deviceManagement/roleAssignments") return { value: [{ id: assignmentId }] };
      assert.equal(path, `/deviceManagement/roleAssignments/${assignmentId}`);
      return { id: upper ? assignmentId.toUpperCase() : assignmentId, displayName: assignment.displayName,
        roleDefinition: { id: upper ? roleId.toUpperCase() : roleId }, members: [member] };
    }, settings);
    const reviewed = await plan(false);
    assert.deepEqual(reviewed.actions.map(action => action.metadata?.objectId), [assignmentId, roleId]);
    assert.deepEqual(await plan(true), reviewed);
    await assert.rejects(plan(false, "opaque-a"), /Nothing left to undo/);
  });

  it("deletes in reverse dependency order and skips created scope tags", () => {
    const plan = buildUndoPlan(evidence, objects);
    assert.deepEqual(plan.actions.map(action => [action.id, action.request?.method, action.severity, action.metadata?.after]),
      [policy, assignment, role].map(row => [`undo-${row.id}`, "DELETE", "destructive", "Deleted"]));
    assert.equal(plan.confirmationPhrase, "DELETE 3 RBAC OBJECTS");
    assert.deepEqual(plan.skipped, [{ id: tag.id, label: tag.displayName,
      reason: "Scope tags can be used by profiles, apps and scripts that undo cannot check. Review its use, then delete it in Intune under Tenant administration, Scope tags." }]);
  });

  it("refuses an undo plan when every recorded object is skipped", () => {
    assert.throws(() => buildUndoPlan({ roleDefinitions: [], roleAssignments: [], maaPolicies: [] }, objects), {
      message: "Nothing left to undo. 4 objects were already removed or changed; see the list in Intune under Tenant administration.",
    });
  });

  for (const field of Object.keys(policySettings) as Array<keyof typeof policySettings>) {
    it(`skips approval policies missing recorded ${field}`, () => {
      const plan = buildUndoPlan(evidence, objects.map(entry => entry.id === policy.id
        ? { ...entry, properties: { ...policySettings, [field]: undefined } } : entry));
      assert.ok(plan.skipped?.some(item => item.id === policy.id &&
        item.reason === "Recorded settings are incomplete, so changes could not be verified."));
      assert.ok(!plan.actions.some(action => action.id === `undo-${policy.id}`));
    });
  }

  for (const [changes, id, label, reason] of [
    [{ maaPolicies: [] }, policy.id, policy.displayName, "Already removed in Intune."],
    [{ maaPolicies: [{ ...policy, displayName: "Contoso Renamed" }] }, policy.id, policy.displayName, "Display name changed since this run."],
    [{ maaPolicies: [{ ...policy, policyType: "script" }] }, policy.id, policy.displayName, "Policy settings changed since this run."],
    [{ roleDefinitions: [{ ...role, permissions: [] }] }, role.id, role.displayName, "Role permissions or scope tags changed since this run."],
    [{ roleAssignments: [{ ...assignment, members: [approverGroup] }] }, assignment.id, assignment.displayName, "Role assignment settings changed since this run."],
    [{ roleAssignments: [assignment, { ...assignment, id: "contoso-other-assignment", roleScopeTagIds: [] }] },
      role.id, role.displayName, "Role has assignments other than the one this run created."],
  ] as const) {
    it(`skips unsafe deletions: ${reason}`, () => {
      const plan = buildUndoPlan({ ...evidence, ...changes }, objects);
      assert.ok(plan.skipped?.some(item => item.id === id && item.label === label && item.reason === reason));
      assert.ok(!plan.actions.some(action => action.id === `undo-${id}`));
      assert.equal(plan.actions.length, id === assignment.id ? 1 : 2);
      assert.equal(plan.confirmationPhrase, `DELETE ${plan.actions.length} RBAC OBJECTS`);
    });
  }
});
