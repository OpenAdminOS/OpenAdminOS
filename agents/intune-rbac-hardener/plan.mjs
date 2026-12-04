import { hardeningPlan, hasEmergencyAccountName, normalizeSettings, permissionsFor, PERMISSIONS, ROLE_IDS } from "../intune-rbac-auditor/access.mjs";
import { collectEvidence } from "../intune-rbac-auditor/collect.mjs";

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
const refuse = message => { throw new Error(message); };
const ids = (settings, field, label, single = false) => {
  const values = [...new Set(list(settings[field]).map(value => value.toLowerCase()))];
  if (!values.length || values.some(value => !uuid.test(value)) || (single && values.length !== 1)) {
    refuse(`Enter ${single ? "one" : "at least one"} valid ${label} object ID in the agent settings, then run again.`);
  }
  return values;
};
const groupFields = ["approverGroupIds", "memberGroupIds", "workstationGroupId", "serverDeviceGroupId"];

export async function planFromTenant(request, settings) {
  const extraGroupIds = groupFields.flatMap(field => list(settings[field]).filter(id => uuid.test(id)).map(id => id.toLowerCase()));
  const directMemberGroupIds = list(settings.steps).includes("maa-role")
    ? list(settings.approverGroupIds).filter(id => uuid.test(id)).map(id => id.toLowerCase()) : [];
  const evidence = await collectEvidence(request, settings, { rbacOnly: true, extraGroupIds, directMemberGroupIds });
  return buildPlan(evidence, settings);
}

export function buildPlan(evidence, settings) {
  const normalized = normalizeSettings(settings);
  const choices = new Set(list(settings.steps));
  if (!choices.size) refuse("Select at least one hardening step in the agent settings, then run again.");
  const steps = hardeningPlan(normalized, []);
  for (const id of choices) {
    if (!steps.some(step => step.id === id && step.automatable)) {
      refuse(`Step "${id}" is unavailable for automation. Review manual steps in the audit and select an automatable step.`);
    }
  }

  function requireCollection(key, label = key) {
    if (!Array.isArray(evidence[key]) || evidence.coverageGaps?.some(gap => gap.source === label)) {
      refuse(`The ${label} read was incomplete. Check your Intune and Entra read access, then run again.`);
    }
    return evidence[key];
  }

  const groups = new Map((evidence.groups ?? []).map(group => [group.id.toLowerCase(), group]));
  function members(id) {
    const group = groups.get(id);
    if (!group || group.securityEnabled !== true || !Array.isArray(group.members) || evidence.coverageGaps?.some(gap => gap.source === `Group members ${id}`)) {
      refuse(`Group ${id} and its membership could not be verified. Check the group ID and directory read permissions, then run again.`);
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

  function checkGroups(groupIds, policyType) {
    const roleApprovers = policyType === "role";
    const policyApprovers = new Set();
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
      if (protectedAccounts.has(id)) refuse("A selected group is marked as break-glass. Choose another group and run again.");
      const groupMembers = members(id);
      const enabled = new Set();
      const group = groups.get(id);
      const direct = new Set((group.directMembers ?? []).map(member => member.id.toLowerCase()));
      const verifiedApproverGroup = roleApprovers && group.mailEnabled === false &&
        Array.isArray(group.directMembers) && !evidence.coverageGaps?.some(gap => gap.source === `Direct group members ${id}`);
      for (const entry of groupMembers) {
        const memberId = entry.id.toLowerCase();
        const user = users.get(memberId);
        const upn = user?.userPrincipalName ?? entry.userPrincipalName ?? "";
        const emergencyNamed = hasEmergencyAccountName(user?.displayName ?? entry.displayName, upn);
        if (directory.get(memberId)?.has("Global Administrator") || protectedAccounts.has(memberId) ||
            protectedAccounts.has(upn.toLowerCase()) || emergencyNamed) {
          refuse(`Group ${id} contains a Global Administrator or break-glass account. Choose a group without protected members and run again.`);
        }
        if (entry["@odata.type"] !== "#microsoft.graph.user" || user?.accountEnabled !== true) continue;
        if (verifiedApproverGroup && direct.has(memberId) &&
            (directory.get(memberId)?.has("Intune Administrator") || assignedApproverGroups.has(id))) enabled.add(memberId);
        if (policyType && !roleApprovers) policyApprovers.add(memberId);
      }
      if (roleApprovers && enabled.size < 2) {
        refuse(`Roles approval could lock out Intune RBAC administration. Group ${id} needs at least two enabled human approvers with the Approval for Multi Admin Approval permission. Use a non-mail-enabled security group with tenant-wide Intune Administrators or assign the group an Intune role that grants the approval permission with Default scope tag access.`);
      }
    }
    if (policyType && !roleApprovers && policyApprovers.size < 2) {
      refuse(`Approval for ${names[policyType].toLowerCase()} needs at least two enabled human approvers across the selected approver groups. Requests cannot be approved by the person who made them. Add a second approver, then run again.`);
    }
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
        checkGroups([...memberGroupIds, ...resourceScopes]);
        const tagId = String(settings.workstationScopeTagId ?? "").trim();
        if (!tagId || tagId === "0" || !requireCollection("scopeTags").some(tag => tag.id === tagId)) {
          refuse("Enter the ID of an existing workstation scope tag other than Default, then run again.");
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
      const [entraObjectId] = ids(settings, "serverDeviceGroupId", "server device group", true);
      checkGroups([entraObjectId]);
      create(id, `Create ${name} scope tag`, PATHS.tag, { displayName: name }, `Scope tag: ${name}`);
      create(id + "-assignment", `Assign ${name} scope tag`, PATHS.autoAssignment, {
        assignments: [{
          "@odata.type": "#microsoft.graph.roleScopeTagAutoAssignment",
          target: { "@odata.type": "#microsoft.graph.scopeTagGroupAssignmentTarget",
            deviceAndAppManagementAssignmentFilterType: "none", targetType: "device", entraObjectId },
        }],
      }, `Device group: ${entraObjectId}`);
    } else {
      const { policyType } = blueprint;
      const policyPlatform = String(settings.policyPlatform ?? "").trim();
      if (!platforms.has(policyPlatform)) refuse("Select the Intune approval policy platform, then run again.");
      const displayName = `Require approval for ${names[policyType]}`;
      const policies = requireCollection("maaPolicies", "Multi Admin Approval policies");
      if (duplicate(policies, displayName) || policies.some(row =>
        (row.policySet?.policyType ?? row.policyType) === policyType &&
        (row.policySet?.policyPlatform ?? row.policyPlatform) === policyPlatform)) {
        skippedName(displayName);
        continue;
      }
      const approverGroupIds = ids(settings, "approverGroupIds", "approver group");
      checkGroups(approverGroupIds, policyType);
      create(id, displayName, PATHS.policy, {
        displayName, policyType, policyPlatform, policySet: { policyType, policyPlatform }, approverGroupIds,
      }, `Approval area: ${names[policyType]}\nPlatform: ${policyPlatform}\nApprover groups: ${approverGroupIds.join(", ")}`, WARNING);
    }
  }

  return {
    summary: [`${actions.length} Intune RBAC changes proposed.`, ...skipped].join(" "),
    confirmationPhrase: `APPLY ${actions.length} RBAC CHANGES`,
    actions,
  };
}
