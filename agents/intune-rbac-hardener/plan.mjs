import { hardeningPlan, hasEmergencyAccountName, normalizeSettings, permissionsFor, PERMISSIONS, ROLE_IDS } from "../intune-rbac-auditor/access.mjs";
import { collectEvidence } from "../intune-rbac-auditor/collect.mjs";

export const DEFAULT_STEPS = "server-operations-role";

const ROOT = "/deviceManagement";
const PATHS = {
  role: ROOT + "/roleDefinitions",
  assignment: ROOT + "/roleAssignments",
  tag: ROOT + "/roleScopeTags",
  autoAssignment: ROOT + "/roleScopeTags/{createdScopeTagId}/assign",
  policy: ROOT + "/operationApprovalPolicies",
};
const WARNING = "Approval requests expire after 3 days. Intune sends no notifications.";
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const list = value => String(value ?? "").split(",").map(value => value.trim()).filter(Boolean);
const names = { deviceAction: "Device actions", script: "Scripts", role: "Roles" };
const platforms = new Set(["notApplicable", "androidDeviceAdministrator", "androidEnterprise", "iOSiPadOS", "macOS", "windows10AndLater", "windows81AndLater", "windows10X"]);
const refuse = (message, field) => { throw Object.assign(new Error(message), { field }); };
const ids = (settings, field, label, single = false) => {
  const values = [...new Set(list(settings[field]).map(value => value.toLowerCase()))];
  if (!values.length || values.some(value => !uuid.test(value)) || (single && values.length !== 1)) {
    refuse(`Enter ${single ? "one" : "at least one"} valid ${label} object ID in the agent settings, then run again.`, field);
  }
  return values;
};
const groupFields = ["approverGroupIds", "memberGroupIds", "workstationGroupId", "serverDeviceGroupId"];

function stepIds(settings) {
  const steps = list(settings.steps);
  return steps.length ? steps : list(DEFAULT_STEPS);
}

export async function planFromTenant(request, settings, details) {
  return buildPlan(await evidenceFromTenant(request, settings), settings, details);
}

export async function evidenceFromTenant(request, settings, candidateIds = []) {
  const extraGroupIds = groupFields.flatMap(field => list(settings[field]).filter(id => uuid.test(id)).map(id => id.toLowerCase()));
  const directMemberGroupIds = stepIds(settings).includes("maa-role")
    ? list(settings.approverGroupIds).filter(id => uuid.test(id)).map(id => id.toLowerCase()) : [];
  return collectEvidence(request, settings, {
    rbacOnly: true,
    extraGroupIds: [...extraGroupIds, ...candidateIds],
    directMemberGroupIds: [...directMemberGroupIds, ...candidateIds],
  });
}

export function buildPlan(evidence, settings, details) {
  const normalized = normalizeSettings(settings);
  const choices = new Set(stepIds(settings));
  const steps = hardeningPlan(normalized, []);
  for (const id of choices) {
    if (!steps.some(step => step.id === id && step.automatable)) {
      refuse(`Step "${id}" is unavailable for automation. Review manual steps in the audit and select an automatable step.`, "steps");
    }
  }

  function requireCollection(key, label = key) {
    if (!Array.isArray(evidence[key]) || evidence.coverageGaps?.some(gap => gap.source === label)) {
      refuse(`The ${label} read was incomplete. Check your Intune and Entra read access, then run again.`);
    }
    return evidence[key];
  }

  const groups = new Map((evidence.groups ?? []).map(group => [group.id.toLowerCase(), group]));
  function members(id, field) {
    const group = groups.get(id);
    if (!group || group.securityEnabled !== true || !Array.isArray(group.members) || evidence.coverageGaps?.some(gap => gap.source === `Group members ${id}`)) {
      const incomplete = evidence.coverageGaps?.some(gap =>
        gap.source === `Group members ${id}` || (gap.source === `Referenced group ${id}` && !/HTTP 404/.test(gap.reason)));
      refuse(`Group ${id} and its membership could not be verified. Check the group ID and directory read permissions, then run again.`,
        incomplete ? undefined : field);
    }
    return group.members;
  }

  function directoryAdmins() {
    const definitions = new Map(requireCollection("entraDefinitions").map(role => [role.id, role.templateId]));
    const knownUserIds = new Set(requireCollection("users").map(user => user.id.toLowerCase()));
    const out = new Map();
    for (const row of requireCollection("entraAssignments")) {
      if (!definitions.has(row.roleDefinitionId) && !Object.hasOwn(ROLE_IDS, row.roleDefinitionId)) {
        refuse("A directory role definition could not be verified. Refresh role reads and run again before changing group access.");
      }
      const role = ROLE_IDS[definitions.get(row.roleDefinitionId) ?? row.roleDefinitionId];
      if (role !== "Global Administrator" && (role !== "Intune Administrator" || row.directoryScopeId !== "/")) continue;
      const principalId = row.principalId.toLowerCase();
      const principal = row.principal;
      if (!principal?.["@odata.type"] && !groups.has(principalId) && !knownUserIds.has(principalId)) {
        refuse("An Entra administrator assignment has an unresolved principal. Verify directory role and group membership reads, then run again.");
      }
      const principals = principal?.["@odata.type"] === "#microsoft.graph.group" || groups.has(principalId)
        ? members(principalId) : [principal ?? { id: principalId }];
      for (const person of principals) {
        const id = person.id.toLowerCase();
        if (!out.has(id)) out.set(id, new Set());
        out.get(id).add(role);
      }
    }
    return out;
  }

  function checkGroups(groupIds, policyType, field) {
    const roleApprovers = policyType === "role";
    const policyApprovers = new Set();
    let minimumQualified = Infinity;
    const directory = directoryAdmins();
    const users = new Map(requireCollection("users").map(person => [person.id.toLowerCase(), person]));
    const protectedAccounts = new Set(normalized.breakGlass);
    const assignedApproverGroups = new Set();
    if (roleApprovers) {
      const definitions = new Map((evidence.roleDefinitions ?? []).map(role => [role.id, role]));
      const approval = PERMISSIONS.maaApproval.toLowerCase();
      for (const assignment of requireCollection("roleAssignments")) {
        const tags = assignment.roleScopeTagIds;
        if (!Array.isArray(tags) || (tags.length && !tags.includes("0"))) continue;
        const role = assignment.roleDefinition ?? definitions.get(assignment.roleDefinitionId);
        if (!permissionsFor(role).includes(approval)) continue;
        for (const id of assignment.members ?? []) assignedApproverGroups.add(id.toLowerCase());
      }
    }
    for (const id of groupIds) {
      if (protectedAccounts.has(id)) refuse("A selected group is marked as break-glass. Choose another group and run again.", field);
      const groupMembers = members(id, field);
      const enabled = new Set();
      const group = groups.get(id);
      const direct = new Set((group.directMembers ?? []).map(member => member.id.toLowerCase()));
      const incompleteDirectRead = evidence.coverageGaps?.some(gap => gap.source === `Direct group members ${id}`);
      if (roleApprovers && incompleteDirectRead) {
        refuse("Direct approver membership could not be verified. Check directory read access, then run again.");
      }
      const verifiedApproverGroup = roleApprovers && group.mailEnabled === false && Array.isArray(group.directMembers);
      for (const entry of groupMembers) {
        const memberId = entry.id.toLowerCase();
        const user = users.get(memberId);
        const upn = user?.userPrincipalName ?? entry.userPrincipalName ?? "";
        const emergencyNamed = hasEmergencyAccountName(user?.displayName ?? entry.displayName, upn);
        if (directory.get(memberId)?.has("Global Administrator") || protectedAccounts.has(memberId) ||
            protectedAccounts.has(upn.toLowerCase()) || emergencyNamed) {
          refuse(`Group ${id} contains a Global Administrator or break-glass account. Choose a group without protected members and run again.`, field);
        }
        if (entry["@odata.type"] !== "#microsoft.graph.user" || user?.accountEnabled !== true) continue;
        if (verifiedApproverGroup && direct.has(memberId) &&
            (directory.get(memberId)?.has("Intune Administrator") || assignedApproverGroups.has(id))) enabled.add(memberId);
        if (policyType && !roleApprovers) policyApprovers.add(memberId);
      }
      minimumQualified = Math.min(minimumQualified, enabled.size);
      if (roleApprovers && enabled.size < 2) {
        refuse(`Roles approval could lock out Intune RBAC administration. Group ${id} needs at least two enabled human approvers with the Approval for Multi Admin Approval permission. Use a non-mail-enabled security group with tenant-wide Intune Administrators or assign the group an Intune role that grants the approval permission with Default scope tag access. Found ${enabled.size} qualified ${enabled.size === 1 ? "approver" : "approvers"}.`, field);
      }
    }
    if (policyType && !roleApprovers && policyApprovers.size < 2) {
      refuse(`Approval for ${names[policyType].toLowerCase()} needs at least two enabled human approvers across the selected approver groups. Requests cannot be approved by the person who made them. Add a second approver, then run again. Found ${policyApprovers.size} enabled ${policyApprovers.size === 1 ? "approver" : "approvers"}.`, field);
    }
    return roleApprovers ? minimumQualified : policyApprovers.size;
  }

  if (details?.suggestApprovers) {
    details.approverGroups = [...groups.values()].filter(group => {
      try {
        checkGroups([group.id.toLowerCase()], "role", "approverGroupIds");
        return true;
      } catch {
        return false;
      }
    });
  }

  const actions = [];
  const skipped = [];
  const duplicate = (rows, name) => rows.some(row => row.displayName?.trim().toLowerCase() === name.toLowerCase());
  const create = (id, label, path, body, after, description) => {
    actions.push({ id, kind: "graph-write", label, ...(description ? { description } : {}), severity: path === PATHS.policy ? "destructive" : "default",
      metadata: { before: id === "servers-scope-tag-assignment" ? "New tag has no auto-assignment" : "Object does not exist", after },
      request: { method: "POST", path, body } });
  };
  const skippedName = name => skipped.push(`${name} already exists and was skipped.`);

  for (const { id, blueprint } of steps.filter(step => choices.has(step.id))) {
    if (blueprint.kind === "customRole" || blueprint.kind === "scopedCustomRole") {
      const { displayName, allowedResourceActions } = blueprint;
      const existing = requireCollection("roleDefinitions").find(row => duplicate([row], displayName));
      let tags;
      let memberGroupIds;
      let resourceScopes;
      if (blueprint.kind === "scopedCustomRole") {
        memberGroupIds = ids(settings, "memberGroupIds", "helpdesk member group");
        resourceScopes = ids(settings, "workstationGroupId", "workstation device group", true);
        checkGroups(memberGroupIds, undefined, "memberGroupIds");
        checkGroups(resourceScopes, undefined, "workstationGroupId");
        const tagId = String(settings.workstationScopeTagId ?? "").trim();
        if (!tagId || tagId === "0" || !requireCollection("scopeTags").some(tag => tag.id === tagId)) {
          refuse("Enter the ID of an existing workstation scope tag other than Default, then run again.", "workstationScopeTagId");
        }
        tags = [tagId];
      }
      if (existing) skippedName(displayName);
      else create(id, `Create ${displayName}`, PATHS.role, {
        "@odata.type": "#microsoft.graph.deviceAndAppManagementRoleDefinition", displayName, isBuiltIn: false,
        rolePermissions: [{ resourceActions: [{ allowedResourceActions }] }],
        ...(tags ? { roleScopeTagIds: tags } : {}),
      }, `Custom role: ${displayName}\nPermissions: ${allowedResourceActions.map(action => action.replace("Microsoft.Intune_", "").replace("_", " / ")).join(", ")}${tags ? `\nScope tag: ${tags[0]}` : ""}`);
      if (tags) {
        const name = `${displayName} assignment`;
        if (duplicate(requireCollection("roleAssignments"), name)) skippedName(name);
        else if (existing) skipped.push(`The assignment was skipped because ${displayName} already exists. Review its permissions before assigning it manually.`);
        else create(id + "-assignment", `Create ${name}`, PATHS.assignment, {
          "@odata.type": "#microsoft.graph.deviceAndAppManagementRoleAssignment", displayName: name,
          scopeType: "resourceScope", members: memberGroupIds, resourceScopes, roleScopeTagIds: tags,
          "roleDefinition@odata.bind": `https://graph.microsoft.com/beta${PATHS.role}/{createdRoleId}`,
        }, `Role: ${displayName}\nMember groups: ${memberGroupIds.join(", ")}\nScope groups: ${resourceScopes.join(", ")}\nScope tags: ${tags.join(", ")}`);
      }
    } else if (blueprint.kind === "scopeTag") {
      const name = blueprint.displayName;
      if (duplicate(requireCollection("scopeTags"), name)) { skippedName(name); continue; }
      const [groupId] = ids(settings, "serverDeviceGroupId", "server device group", true);
      checkGroups([groupId], undefined, "serverDeviceGroupId");
      create(id, `Create ${name} scope tag`, PATHS.tag, { displayName: name }, `Scope tag: ${name}`);
      create(id + "-assignment", `Assign ${name} scope tag`, PATHS.autoAssignment, {
        assignments: [{
          "@odata.type": "#microsoft.graph.roleScopeTagAutoAssignment",
          target: { "@odata.type": "#microsoft.graph.groupAssignmentTarget", groupId },
        }],
      }, `Device group: ${groupId}`);
    } else {
      const { policyType } = blueprint;
      const policyPlatform = String(settings.policyPlatform ?? "").trim() || "windows10AndLater";
      if (!platforms.has(policyPlatform)) refuse("Select the Intune approval policy platform, then run again.", "policyPlatform");
      const displayName = `Require approval for ${names[policyType]}`;
      const policies = requireCollection("maaPolicies", "Multi Admin Approval policies");
      if (duplicate(policies, displayName) || policies.some(row =>
        (row.policySet?.policyType ?? row.policyType) === policyType &&
        (row.policySet?.policyPlatform ?? row.policyPlatform) === policyPlatform)) {
        skippedName(displayName);
        continue;
      }
      const approverGroupIds = ids(settings, "approverGroupIds", "approver group");
      const count = checkGroups(approverGroupIds, policyType, "approverGroupIds");
      if (details) details.approvers = Math.min(details.approvers ?? Infinity, count);
      create(id, displayName, PATHS.policy, {
        displayName, policyType, policyPlatform, policySet: { policyType, policyPlatform }, approverGroupIds,
      }, `Approval area: ${names[policyType]}\nPlatform: ${policyPlatform}\nApprover groups: ${approverGroupIds.join(", ")}`, WARNING);
    }
  }

  if (details) details.skipped = skipped;
  return {
    summary: [`${actions.length} Intune RBAC changes proposed.`, ...skipped].join(" "),
    confirmationPhrase: `APPLY ${actions.length} RBAC CHANGES`,
    actions,
  };
}
