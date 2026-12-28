import { setTimeout as delay } from "node:timers/promises";
import type { RunGraphApi, ServerRoleExpectation, ServerRoleReadBack } from "@openadminos/agent-sdk";

const lowerCase = (value: string) => value.toLowerCase();
const identifier = (value: string) =>
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value) ? value.toLowerCase() : value;
/** Compare Graph identities without changing recorded evidence or reviewed request paths. */
export function sameRbacObjectId(left: unknown, right: unknown): boolean {
  return typeof left === "string" && typeof right === "string" && !!left && identifier(left) === identifier(right);
}
const normal = (list: string[], normalize = lowerCase) => [...new Set(list.map(normalize))].sort();
const stringSet = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(item => typeof item === "string" && item.trim().length > 0);
const same = (left: string[], right: string[], normalize = lowerCase) =>
  JSON.stringify(normal(left, normalize)) === JSON.stringify(normal(right, normalize));
const tags = (ids: string[]) => ids.length ? ids : ["0"];

// A nil GUID is a placeholder, never evidence of a created object.
export function isRbacObjectId(value: unknown, autoAssignment = false): value is string {
  return typeof value === "string" && value !== "00000000-0000-0000-0000-000000000000" &&
    (autoAssignment ? /^[a-z0-9][a-z0-9_-]{0,255}$/i : /^[a-z0-9][a-z0-9-]{0,127}$/i).test(value);
}

type Permission = {
  actions?: string[];
  resourceActions?: Array<{ allowedResourceActions?: string[]; notAllowedResourceActions?: string[] }>;
};

function permissions(groups: unknown) {
  if (!Array.isArray(groups) || !groups.length) return;
  const actions: string[] = [];
  for (const group of groups as Permission[]) {
    if (!Array.isArray(group?.resourceActions) || !group.resourceActions.length) return;
    const allowed: string[] = [];
    for (const entry of group.resourceActions) {
      if (!stringSet(entry?.allowedResourceActions)) return;
      if (entry.notAllowedResourceActions !== undefined &&
          (!stringSet(entry.notAllowedResourceActions) || entry.notAllowedResourceActions.length > 0)) return;
      allowed.push(...entry.allowedResourceActions);
    }
    // Some beta responses echo allowed actions in two representations.
    if (group.actions !== undefined && (!stringSet(group.actions) || !same(group.actions, allowed))) return;
    actions.push(...allowed);
  }
  return normal(actions);
}

/** Re-read one specific server operations role, never infer ownership from a name. */
export async function readServerRole(
  graph: Pick<RunGraphApi, "request">,
  expected: ServerRoleExpectation,
  signal?: AbortSignal,
): Promise<ServerRoleReadBack> {
  const outcome = (status: ServerRoleReadBack["status"], detail: string): ServerRoleReadBack =>
    ({ status, detail, checkedAt: new Date().toISOString() });
  if (!isRbacObjectId(expected.objectId) || !expected.displayName ||
      !stringSet(expected.allowedResourceActions) || !expected.allowedResourceActions.length ||
      !stringSet(expected.roleScopeTagIds)) {
    return outcome("unknown", "The reviewed role or its identifier is incomplete. Check the original change in Intune.");
  }
  const path = "/deviceManagement/roleDefinitions/" + expected.objectId;
  // The Graph adapter already handles transient 429/5xx. Only retry a
  // not-yet-visible object here. Never retry a write during verification.
  for (let pass = 0; ; pass++) {
    signal?.throwIfAborted();
    try {
      const role = await graph.request({ method: "GET", path, signal }) as {
        id?: string; displayName?: string; isBuiltIn?: boolean; isBuiltInRoleDefinition?: boolean;
        roleScopeTagIds?: string[]; rolePermissions?: unknown;
      };
      const allowed = permissions(role?.rolePermissions);
      if (typeof role?.id !== "string" || !sameRbacObjectId(role.id, expected.objectId) ||
          typeof role.displayName !== "string" || !allowed ||
          !stringSet(role.roleScopeTagIds) || typeof role.isBuiltIn !== "boolean") {
        return outcome("unknown", "Intune returned incomplete or conflicting role data. Check the role ID and permissions in Intune.");
      }
      const page = await graph.request({ method: "GET", path: path + "/roleAssignments", signal }) as {
        value?: unknown[]; "@odata.nextLink"?: unknown;
      };
      if (!Array.isArray(page?.value) || page["@odata.nextLink"] !== undefined) {
        return outcome("unknown", "The assignment list is incomplete. Review assignments in Intune.");
      }
      const observed = {
        objectId: role.id, displayName: role.displayName, allowedResourceActions: allowed,
        roleScopeTagIds: tags(role.roleScopeTagIds), assignmentCount: page.value.length,
      };
      const matches = !role.isBuiltIn && role.isBuiltInRoleDefinition !== true &&
        observed.displayName === expected.displayName && same(allowed, expected.allowedResourceActions) &&
        same(observed.roleScopeTagIds, tags(expected.roleScopeTagIds), identifier) && !observed.assignmentCount;
      return {
        ...outcome(matches ? "matched" : "different", matches
          ? "Intune returned the reviewed custom role, permissions and tags with no assignments."
          : "The live role or its assignments differ from the reviewed change. Inspect the role in Intune."),
        observed,
      };
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof Error && /^Graph responded with HTTP 404\b/.test(error.message)) {
        if (pass === 0) {
          await delay(500, undefined, { signal });
          continue;
        }
        return outcome("pending", "The created role is not visible yet. Check again or confirm its ID in Intune.");
      }
      return outcome("unknown", "Intune could not confirm the role and assignments. Check read access in Connections and try again.");
    }
  }
}
