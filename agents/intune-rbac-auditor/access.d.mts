export const ACTIONS: Readonly<Record<"wipe" | "retire" | "delete" | "freshStart", string>>;
export type Action = keyof typeof ACTIONS;
export interface Principal {
  id: string;
  displayName: string;
  upn?: string;
  appId?: string;
  type: string;
}
export interface AccessRow {
  principal: Principal;
  bucket: "entra-bypass" | "direct-intune" | "scope-merge" | "escalation" | "non-human";
  path: string[];
  assignmentMode: string;
  activity: { status: string; source: string };
  severity: string;
  actions: Action[];
  maa: string;
  maaByAction: Partial<Record<Action, string>>;
  blockedByMaa: boolean;
  breakGlass: boolean;
}
export interface CoverageGap {
  source: string;
  reason: string;
  recovery: string;
}
export interface RbacAudit {
  kind: "intune-rbac-audit";
  version: 1;
  targets: { id: string; label: string }[];
  selectedTarget: string;
  access: Record<string, AccessRow[]>;
  defaultActions: Action[];
  activityWindowDays: number;
  coverageGaps: CoverageGap[];
  activeAdmins: {
    principal: Principal;
    roles: string[];
    assignmentModes: string[];
    activity: AccessRow["activity"];
    breakGlass: boolean;
  }[];
  attackPaths: { principal: Principal; path: string[]; severity: string; mitigation: string }[];
  hardeningPlan: { id: string; title: string; detail: string; automatable: boolean; blueprint?: unknown }[];
  summary: { serverWipePrincipals: number; criticalPaths: number; maa: string; coverageGaps: number };
}
export function buildAudit(
  evidence: Record<string, unknown>, settings?: Record<string, unknown>, now?: number,
  selection?: {
    target?: string;
    action?: Action;
    onServers?: (servers: Array<{ id: string; mdeOnly: boolean; scopeTagIds: string[] }>) => void;
    onGrant?: (grant: {
      principalId: string; targetId: string; sourceIds: string[]; kind: string; assignmentMode: string; approval: string;
    }) => void;
  },
): RbacAudit;
export const PERMISSIONS: Record<string, string | string[]> & { serverOperations: string[]; maaApproval: string };
export function coversDevice(assignment: Record<string, unknown>, device: Record<string, unknown>,
  groups: Map<string, unknown>, users: Map<string, unknown>): boolean;
