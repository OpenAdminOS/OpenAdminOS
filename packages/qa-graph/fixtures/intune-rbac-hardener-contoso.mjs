import { ROLE_IDS } from "../../../agents/intune-rbac-auditor/access.mjs";

export const approverGroup = "01000000-0000-4000-8000-000000000001";
export const approverOne = "02000000-0000-4000-8000-000000000001";
export const approverTwo = "02000000-0000-4000-8000-000000000002";
export const serverDeviceGroup = "01000000-0000-4000-8000-000000000003";
export const contosoScopeTagSettings = {
  steps: "servers-scope-tag",
  serverDeviceGroupId: serverDeviceGroup,
};
export const contosoHardenerSettings = {
  steps: "server-operations-role,maa-deviceAction",
  approverGroupIds: approverGroup,
  policyPlatform: "windows10AndLater",
};
export function contosoHardenerEvidence() {
  const roleDefinitionId = Object.keys(ROLE_IDS).find(id => ROLE_IDS[id] === "Intune Administrator");
  const users = [approverOne, approverTwo].map((id, index) => ({
    id, "@odata.type": "#microsoft.graph.user", accountEnabled: true,
    userPrincipalName: `approver${index + 1}@contoso.onmicrosoft.com`,
  }));
  return {
    roleDefinitions: [], roleAssignments: [{ id: "contoso-approver-assignment", roleDefinition: null, roleScopeTagIds: [], displayName: "Contoso approver assignment", members: [approverGroup] }], scopeTags: [], maaPolicies: [],
    entraDefinitions: [{ id: roleDefinitionId, templateId: roleDefinitionId }],
    entraAssignments: users.map(principal => ({ principal, principalId: principal.id, roleDefinitionId, directoryScopeId: "/" })),
    users,
    groups: [
      { id: approverGroup, securityEnabled: true, mailEnabled: false, members: users, directMembers: users },
      { id: serverDeviceGroup, securityEnabled: true, mailEnabled: false, members: [], directMembers: [] },
    ],
    coverageGaps: [],
  };
}
