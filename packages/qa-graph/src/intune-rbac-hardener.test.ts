import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildPlan } from "../../../agents/intune-rbac-hardener/plan.mjs";
import { approverGroup, approverOne, contosoHardenerEvidence, contosoHardenerSettings } from "../fixtures/intune-rbac-hardener-contoso.mjs";

describe("Intune RBAC hardener plans", () => {
  const roleSettings = { ...contosoHardenerSettings, steps: "maa-role" };

  it("plans a custom role and device-action policy with the expiry warning", () => {
    const plan = buildPlan(contosoHardenerEvidence(), contosoHardenerSettings);
    assert.deepEqual(plan.actions.map(action => action.id), ["server-operations-role", "maa-deviceAction"]);
    assert.equal(plan.confirmationPhrase, "APPLY 2 RBAC CHANGES");
    assert.ok(plan.actions.every(action => action.request?.method === "POST"));
    assert.doesNotMatch(JSON.stringify(plan.actions[0]?.request?.body), /_Wipe|_Retire|_Delete/);
    assert.match(plan.actions[1]?.description ?? "", /expire after 3 days.*no notifications/);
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
    assert.throws(() => buildPlan(nested, roleSettings), /direct members/);
    assert.throws(() => buildPlan({ ...contosoHardenerEvidence(), roleAssignments: [] }, roleSettings), /assigned directly/);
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
    }, roleSettings), /Approval for Multi Admin Approval permission.*Intune Administrator/);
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

  it("requires explicit scope targets and builds dependent create-only actions", () => {
    const evidence = contosoHardenerEvidence();
    const settings = { steps: "servers-scope-tag" };
    assert.throws(() => buildPlan(evidence, settings), /server device group object ID/);
    const plan = buildPlan(evidence, { ...settings, serverDeviceGroupId: approverGroup });
    assert.equal(plan.actions[1]?.request?.path, "/deviceManagement/roleScopeTags/{createdScopeTagId}/assign");
    evidence.scopeTags.push({ id: "1", displayName: "Workstations" });
    const helpdesk = buildPlan(evidence, { steps: "workstation-helpdesk-role",
      memberGroupIds: approverGroup, workstationGroupId: approverGroup, workstationScopeTagId: "1" });
    assert.equal(helpdesk.actions[1]?.request?.path, "/deviceManagement/roleAssignments");
    assert.match(JSON.stringify(helpdesk.actions[1]?.request?.body), /resourceScope.*roleScopeTagIds.*createdRoleId/);
  });
});
