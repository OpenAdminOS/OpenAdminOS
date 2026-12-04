export const approverGroup: string;
export const approverOne: string;
export const approverTwo: string;
export const serverDeviceGroup: string;
export const contosoScopeTagSettings: Record<string, string>;
export const contosoHardenerSettings: Record<string, string>;
export function contosoHardenerEvidence(): {
  roleDefinitions: Array<Record<string, unknown>>;
  roleAssignments: Array<Record<string, unknown>>;
  scopeTags: Array<Record<string, unknown>>;
  maaPolicies: Array<Record<string, unknown>>;
  entraDefinitions: Array<Record<string, unknown>>;
  entraAssignments: Array<Record<string, unknown>>;
  users: Array<Record<string, unknown>>;
  groups: Array<Record<string, unknown>>;
  coverageGaps: Array<Record<string, unknown>>;
};
