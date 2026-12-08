import { hardeningPlan, hasEmergencyAccountName, normalizeSettings, permissionsFor, PERMISSIONS, ROLE_IDS } from "../intune-rbac-auditor/access.mjs";
import { collectEvidence, SOURCES } from "../intune-rbac-auditor/collect.mjs";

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
  if (isUndoSettings(settings)) {
    return buildUndoPlan(await undoEvidenceFromTenant(request, settings.__undoObjects), settings.__undoObjects, details);
  }
  return buildPlan(await evidenceFromTenant(request, settings), settings, details);
}

const undoCollections = {
  approvalPolicy: "maaPolicies",
  assignment: "roleAssignments",
  scopeTag: "scopeTags",
  role: "roleDefinitions",
};
const undoId = id => typeof id === "string" && /^[a-z0-9_-]+$/i.test(id);
const undoEntries = objects => (Array.isArray(objects) ? objects : []).filter(entry =>
  undoId(entry?.objectId) && (Object.hasOwn(undoCollections, entry.kind) || entry.kind === "scopeTagAssignment"));

export function isUndoSettings(settings) {
  return typeof settings?.__undoRunId === "string" && settings.__undoRunId.length > 0;
}

async function undoPages(request, path, query, scopes, limit = 25_000) {
  const rows = [];
  for (let page = 0; page < 100; page++) {
    const payload = await request({ method: "GET", path, query }, scopes);
    if (!Array.isArray(payload?.value) || payload.value.length > limit - rows.length ||
        payload.value.some(row => !undoId(row?.id))) throw new Error("Incomplete collection");
    rows.push(...payload.value);
    const link = payload["@odata.nextLink"];
    if (link === undefined || link === null || link === "") return rows;
    if (typeof link !== "string" || rows.length >= limit) break;
    const url = new URL(link);
    if (url.origin !== "https://graph.microsoft.com" || url.username || url.password ||
        url.pathname !== `/beta${path}` || url.hash) break;
    query = Object.fromEntries(url.searchParams);
  }
  throw new Error("Incomplete collection");
}

async function undoBatch(rows, read) {
  const result = [];
  for (let start = 0; start < rows.length; start += 4) {
    result.push(...await Promise.all(rows.slice(start, start + 4).map(read)));
  }
  return result;
}

const assignmentRoleId = assignment => assignment.roleDefinition?.id ?? assignment.roleDefinitionId;

export async function undoEvidenceFromTenant(request, undoObjects) {
  const entries = undoEntries(undoObjects);
  const kinds = new Set(entries.map(entry => entry.kind));
  const evidence = {};
  const readIncomplete = label => new Error(`The ${label} read was incomplete. Check your Intune read access, then start the undo again.`);
  const collection = async (key, label) => {
    try {
      return await undoPages(request, SOURCES[key][0], {});
    } catch {
      throw readIncomplete(label);
    }
  };
  if (kinds.has("approvalPolicy")) {
    evidence.maaPolicies = await collection("maaPolicies", "Multi Admin Approval policies");
  }
  if (kinds.has("role") || kinds.has("assignment") || kinds.has("scopeTag")) {
    evidence.roleDefinitions = await collection("roleDefinitions", "role definitions");
    const assignments = await collection("roleAssignments", "role assignments");
    try {
      evidence.roleAssignments = await undoBatch(assignments, async assignment => {
        const path = `${PATHS.assignment}/${assignment.id}`;
        const detail = await request({ method: "GET", path, query: { $expand: "roleDefinition" } });
        const roleId = detail && assignmentRoleId(detail);
        if (detail?.id !== assignment.id || !undoId(roleId)) throw readIncomplete("role assignments");
        return { ...assignment, ...detail, roleDefinition: { ...detail.roleDefinition, id: roleId } };
      });
    } catch {
      throw readIncomplete("role assignments");
    }
  }
  if (kinds.has("scopeTag")) {
    const scopeTags = await collection("scopeTags", "scope tags");
    const targetIds = new Set(entries.filter(entry => entry.kind === "scopeTag").map(entry => entry.objectId));
    evidence.scopeTags = await undoBatch(scopeTags, async tag => {
      if (!targetIds.has(tag.id)) return tag;
      try {
        const assignments = await undoPages(request, `${PATHS.tag}/${tag.id}/assignments`, {});
        return { ...tag, assignments };
      } catch {
        return { ...tag, assignments: undefined };
      }
    });
    const [path, scopes] = SOURCES.devices;
    try {
      const devices = await undoPages(request, path, { $select: "id,deviceName" }, scopes, 1000);
      evidence.devices = await undoBatch(devices, async device => {
        if (Array.isArray(device.roleScopeTagIds)) return device;
        const detail = await request({
          method: "GET", path: `${path}/${device.id}`, query: { $select: "id,roleScopeTagIds" },
        }, scopes);
        if (detail?.id !== device.id || !Array.isArray(detail?.roleScopeTagIds)) throw readIncomplete("device scope tags");
        return detail;
      });
    } catch {
      evidence.deviceTagsIncomplete = true;
    }
  }
  return evidence;
}

const stringList = value => Array.isArray(value) ? value : [];
const sameList = (live, recorded, normalize = value => value) => {
  const actual = stringList(live).map(normalize).sort();
  const expected = stringList(recorded).map(normalize).sort();
  return actual.length === expected.length && actual.every((value, index) => value === expected[index]);
};
const lower = value => typeof value === "string" ? value.toLowerCase() : value;
const displayList = values => stringList(values).toSorted().join(", ") || "None";
const policyType = policy => policy.policySet?.policyType ?? policy.policyType;
const policyPlatform = policy => policy.policySet?.policyPlatform ?? policy.policyPlatform;
const assignedGroup = assignment => assignment?.target?.groupId ?? assignment?.targetGroupId;
const referencesTag = (row, id) => stringList(row.roleScopeTagIds).includes(id);

function undoSkipReason(entry, live, evidence, autoAssignment, plannedDeleteIds, runCreatedAssignmentIds) {
  if (!live) return "Already removed in Intune.";
  if (typeof live.displayName !== "string" || typeof entry.displayName !== "string" ||
      live.displayName.trim() !== entry.displayName.trim()) {
    return "Display name changed since this run.";
  }
  const properties = entry.properties ?? {};
  switch (entry.kind) {
    case "approvalPolicy":
      if ((properties.policyType !== undefined && policyType(live) !== properties.policyType) ||
          (properties.policyPlatform !== undefined && policyPlatform(live) !== properties.policyPlatform) ||
          (properties.approverGroupIds !== undefined && !sameList(live.approverGroupIds, properties.approverGroupIds, lower))) {
        return "Policy settings changed since this run.";
      }
      break;
    case "assignment":
      if (assignmentRoleId(live) !== properties.roleDefinitionId ||
          !sameList(live.members, properties.members, lower) ||
          !sameList(live.resourceScopes, properties.resourceScopes, lower) ||
          !sameList(live.roleScopeTagIds, properties.roleScopeTagIds)) {
        return "Role assignment settings changed since this run.";
      }
      break;
    case "scopeTag": {
      if (!Array.isArray(live.assignments)) return "Scope tag assignments could not be verified.";
      const group = autoAssignment?.properties?.groupId;
      if (!sameList(live.assignments.map(assignedGroup), group ? [group] : [], lower)) {
        return "Scope tag auto-assignments changed since this run.";
      }
      if (evidence.roleDefinitions.some(role => !plannedDeleteIds.has(role.id) && referencesTag(role, entry.objectId))) {
        return "Still referenced by another Intune role.";
      }
      if (evidence.roleAssignments.some(assignment => !plannedDeleteIds.has(assignment.id) && referencesTag(assignment, entry.objectId))) {
        return "Still referenced by an Intune role assignment.";
      }
      if (evidence.deviceTagsIncomplete || !Array.isArray(evidence.devices)) {
        return "Could not verify whether managed devices still use this scope tag.";
      }
      if (evidence.devices.some(device => referencesTag(device, entry.objectId))) return "Still assigned to managed devices.";
      break;
    }
    case "role": {
      const expectedTags = properties.roleScopeTagIds;
      const tagsMatch = expectedTags !== undefined
        ? sameList(live.roleScopeTagIds, expectedTags)
        : sameList(live.roleScopeTagIds, []) || sameList(live.roleScopeTagIds, ["0"]);
      if (!sameList(permissionsFor(live), properties.allowedResourceActions, lower) || !tagsMatch) {
        return "Role permissions or scope tags changed since this run.";
      }
      const assignments = evidence.roleAssignments.filter(assignment => assignmentRoleId(assignment) === entry.objectId);
      if (assignments.some(assignment => !runCreatedAssignmentIds.has(assignment.id))) {
        return "Role has assignments other than the one this run created.";
      }
      if (assignments.some(assignment => !plannedDeleteIds.has(assignment.id))) {
        return "Role still has an assignment that was skipped by this undo.";
      }
      break;
    }
  }
}

function undoBefore(kind, live) {
  switch (kind) {
    case "approvalPolicy":
      return `Approval policy: ${live.displayName}\nType: ${policyType(live)}\nPlatform: ${policyPlatform(live)}\nApprover groups: ${displayList(live.approverGroupIds)}`;
    case "assignment":
      return `Role assignment: ${live.displayName}\nRole: ${assignmentRoleId(live)}\nMember groups: ${displayList(live.members)}\nScope groups: ${displayList(live.resourceScopes)}\nScope tags: ${displayList(live.roleScopeTagIds)}`;
    case "scopeTag":
      return `Scope tag: ${live.displayName}\nAuto-assigned groups: ${displayList(live.assignments.map(assignedGroup))}`;
    case "role":
      return `Role: ${live.displayName}\nPermissions: ${displayList(permissionsFor(live))}\nScope tags: ${displayList(live.roleScopeTagIds)}`;
  }
}

export function buildUndoPlan(evidence, undoObjects, details) {
  const entries = undoEntries(undoObjects);
  const order = Object.keys(undoCollections);
  const deletable = entries.filter(entry => Object.hasOwn(undoCollections, entry.kind))
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  if (!deletable.length) {
    refuse("This run was applied before undo was available. Remove its objects in Intune under Tenant administration.");
  }
  const plannedDeleteIds = new Set();
  const runCreatedAssignmentIds = new Set(entries.filter(entry => entry.kind === "assignment").map(entry => entry.objectId));
  const actions = [];
  const skipped = [];
  for (const entry of deletable) {
    const key = undoCollections[entry.kind];
    const live = evidence[key].find(row => row.id === entry.objectId);
    const autoAssignment = entry.kind === "scopeTag" && entries.find(row =>
      row.kind === "scopeTagAssignment" && row.properties?.scopeTagId === entry.objectId);
    const reason = undoSkipReason(entry, live, evidence, autoAssignment, plannedDeleteIds, runCreatedAssignmentIds);
    if (reason) {
      skipped.push({ id: entry.id, label: entry.displayName ?? entry.name, reason });
      continue;
    }
    plannedDeleteIds.add(entry.objectId);
    const description = entry.kind === "approvalPolicy"
      ? "Deleting an approval policy may require Multi Admin Approval in Intune. Requests expire after 3 days."
      : autoAssignment ? "Deleting this scope tag also removes its auto-assignment." : undefined;
    actions.push({
      id: `undo-${entry.id}`,
      kind: "graph-write",
      label: `Delete ${live.displayName}${entry.kind === "scopeTag" ? " scope tag" : ""}`,
      ...(description ? { description } : {}),
      severity: "destructive",
      metadata: { before: undoBefore(entry.kind, live), after: "Deleted", undoKind: entry.kind,
        objectId: entry.objectId, displayName: live.displayName },
      request: { method: "DELETE", path: `${SOURCES[key][0]}/${entry.objectId}` },
    });
  }
  if (details) details.skipped = skipped.map(entry => entry.reason);
  return {
    summary: `${actions.length} Intune RBAC ${actions.length === 1 ? "object" : "objects"} to delete.${skipped.length ? ` ${skipped.length} skipped.` : ""}`,
    confirmationPhrase: `DELETE ${actions.length} RBAC OBJECTS`,
    actions,
    ...(skipped.length ? { skipped } : {}),
  };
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
