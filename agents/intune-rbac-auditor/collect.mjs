import { APP_PERMISSIONS, approvalScope, canonicalId, classifyDevices, excludedApps, hasCompleteExclusions, normalizeSettings, usableJoinId as validId } from "./access.mjs";

const rbac = "DeviceManagementRBAC.Read.All";
const roles = "RoleManagement.Read.Directory";
const config = "DeviceManagementConfiguration.Read.All";
const group = "GroupMember.Read.All";
const app = "Application.Read.All";
const audit = "AuditLog.Read.All";
const users = "User.Read.All";

export const SOURCES = {
  devices: ["/deviceManagement/managedDevices", ["DeviceManagementManagedDevices.Read.All"], {
    $select: "id,deviceName,operatingSystem,osVersion,skuFamily,managementAgent,userId,azureADDeviceId",
  }],
  deviceTags: ["/deviceManagement/managedDevices/{id}", ["DeviceManagementManagedDevices.Read.All"], { $select: "id,roleScopeTagIds" }],
  roleDefinitions: ["/deviceManagement/roleDefinitions", [rbac]],
  roleAssignments: ["/deviceManagement/roleAssignments", [rbac]],
  roleAssignment: ["/deviceManagement/roleAssignments/{id}", [rbac], { $expand: "roleDefinition" }],
  scopeTags: ["/deviceManagement/roleScopeTags", [rbac]],
  scopeTagAssignments: ["/deviceManagement/roleScopeTags/{id}/assignments", [rbac]],
  maaPolicies: ["/deviceManagement/operationApprovalPolicies", [rbac]],
  scriptPolicies: ["/deviceManagement/deviceManagementScripts", ["DeviceManagementScripts.Read.All"], { $select: "id,displayName,roleScopeTagIds,runAsAccount", $expand: "assignments" }],
  remediations: ["/deviceManagement/deviceHealthScripts", ["DeviceManagementScripts.Read.All"], { $select: "id,displayName,roleScopeTagIds,runAsAccount", $expand: "assignments" }],
  win32Apps: ["/deviceAppManagement/mobileApps", ["DeviceManagementApps.Read.All"], {
    $filter: "isof('microsoft.graph.win32LobApp')",
    $select: "id,displayName,roleScopeTagIds,microsoft.graph.win32LobApp/installExperience",
    $expand: "assignments",
  }],
  entraAssignments: ["/roleManagement/directory/roleAssignments", [roles], { $expand: "principal" }],
  entraDefinitions: ["/roleManagement/directory/roleDefinitions", [roles], { $select: "id,templateId,displayName" }],
  users: ["/users", [users], { $select: "id,displayName,userPrincipalName,assignedLicenses,accountEnabled" }],
  signIns: ["/users", [users, audit], { $select: "id,signInActivity" }],
  auditEvents: ["/deviceManagement/auditEvents", [config], { $select: "id,activityDateTime,actor" }],
  directoryAudits: ["/auditLogs/directoryAudits", [audit], { $select: "id,activityDateTime,activityDisplayName,result,targetResources" }],
  entraEligible: ["/roleManagement/directory/roleEligibilitySchedules", ["RoleEligibilitySchedule.Read.Directory"], { $expand: "principal" }, true],
  entraActive: ["/roleManagement/directory/roleAssignmentSchedules", ["RoleAssignmentSchedule.Read.Directory"], { $expand: "principal" }, true],
  groupEligibility: ["/identityGovernance/privilegedAccess/group/eligibilityScheduleInstances", ["PrivilegedEligibilitySchedule.Read.AzureADGroup"], {}, true],
  group: ["/groups/{id}", [group], { $select: "id,displayName,isAssignableToRole" }],
  groupMembers: ["/groups/{id}/transitiveMembers", [group], { $select: "id,displayName,userPrincipalName,deviceId,appId" }],
  directGroupMembers: ["/groups/{id}/members", [group], { $select: "id,displayName,userPrincipalName" }],
  groupOwners: ["/groups/{id}/owners", [group], { $select: "id,displayName,userPrincipalName,appId" }],
  graphApp: ["/servicePrincipals", [app], { $filter: "appId eq '00000003-0000-0000-c000-000000000000'", $select: "id,appId,appRoles" }],
  intuneGrants: ["/servicePrincipals/{id}/appRoleAssignedTo", [app]],
  app: ["/servicePrincipals/{id}", [app], { $select: "id,displayName,appId,accountEnabled" }],
  appOwners: ["/servicePrincipals/{id}/owners", [app], { $select: "id,displayName,userPrincipalName,appId" }],
};

const LABELS = {
  entraEligible: "PIM eligibility", entraActive: "PIM activations", groupEligibility: "PIM group eligibility",
  signIns: "Entra sign-ins", directoryAudits: "Entra directory audits", auditEvents: "Intune audit events",
  maaPolicies: "Multi Admin Approval policies", deviceTags: "Device scope tag reads",
};

const COLLECTION_LIMIT = 25_000;
const PAGE_LIMIT = 100;
const FANOUT_LIMIT = 600;
const DEVICE_TAG_LIMIT = 1000;
const CONCURRENCY = 4;
const array = (value) => Array.isArray(value) ? value : [];
const validIds = ids => Array.isArray(ids) && ids.every(validId);
const validActions = actions => Array.isArray(actions) && actions.every(action => typeof action === "string" && action.trim());
const memberTypes = new Set(["user", "group", "device", "servicePrincipal", "orgContact"].map(type => "#microsoft.graph." + type));
const knownMember = row => validId(row?.id) && memberTypes.has(row["@odata.type"]);
const distinct = (ids) => [...new Set(ids.filter(validId).map(canonicalId))].sort();

// Graph supplies DateTimeOffset. Date.parse alone accepts bare numbers and
// rolls invalid calendar dates into the next month.
function scheduleTime(value) {
  if (typeof value !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return NaN;
  const time = Date.parse(value);
  const date = value.slice(0, 10);
  return Number.isFinite(time) && new Date(date).toISOString().startsWith(date) ? time : NaN;
}

function validSchedule(start, end, permanent) {
  const from = scheduleTime(start);
  return Number.isFinite(from) && (permanent ? end == null : scheduleTime(end) > from);
}

function validRoleSchedule(row) {
  const info = row?.scheduleInfo;
  const expiry = info?.expiration;
  if (!expiry || ![undefined, "afterDateTime", "afterDuration", "noExpiration"].includes(expiry.type)) return false;
  if (expiry.type === "noExpiration" && row.endDateTime != null) return false;
  return validSchedule(info.startDateTime, expiry.endDateTime, expiry.type === "noExpiration");
}

// Normalize identifiers before any joins, relationship reads or grant hashing.
// Leave names, permission strings, paging links and cached source rows intact.
function normalizeIds(row) {
  if (!row || typeof row !== "object") return row;
  const result = { ...row };
  for (const [field, value] of Object.entries(row)) {
    if (field === "id" || field.endsWith("Id")) result[field] = canonicalId(value);
    else if (Array.isArray(value) && (field.endsWith("Ids") || field === "members" || field === "resourceScopes")) {
      result[field] = value.map(canonicalId);
    } else if (["roleDefinition", "principal", "target", "actor"].includes(field)) {
      result[field] = normalizeIds(value);
    } else if (Array.isArray(value) && ["appRoles", "assignments", "targetResources"].includes(field)) {
      result[field] = value.map(normalizeIds);
    }
  }
  return result;
}

async function batch(items, evaluate) {
  const values = [];
  for (let index = 0; index < items.length; index += CONCURRENCY) {
    values.push(...await Promise.all(items.slice(index, index + CONCURRENCY).map(evaluate)));
  }
  return values;
}

function reasonFor(error) {
  const message = String(error?.message ?? error);
  if (/P2|AadPremiumLicenseRequired|premium.*licen|license.*required/i.test(message)) return "The tenant needs the applicable Entra license";
  if (/consent|not granted|silent/i.test(message)) return "The required read consent is unavailable";
  const status = message.match(/\b(400|401|403|404|408|429|5\d\d)\b/)?.[1];
  if (status) return `Microsoft Graph returned HTTP ${status}`;
  if (/no collection|unexpected beta paging|invalid collection/i.test(message)) return message;
  return "The beta read did not complete";
}

export async function collectEvidence(request, rawSettings, { now = Date.now(), cached = {}, rbacOnly = false, extraGroupIds = [], directMemberGroupIds = [] } = {}) {
  const settings = normalizeSettings(rawSettings);
  const directGroups = new Set(directMemberGroupIds.map(canonicalId));
  const since = new Date(now - settings.activityWindowDays * 86400000).toISOString();
  const coverageGaps = [];
  let relationshipRequests = 0;
  const gap = (source, reason, recovery) => coverageGaps.push({ source: LABELS[source] ?? source, reason, recovery });
  async function read(key, { id, query: extra, detail, single = false } = {}) {
    const [pattern, scopes, query, optional] = SOURCES[key];
    let requestPath = pattern.replace("{id}", id ?? "");
    const expectedPath = requestPath;
    let requestQuery = { ...query, ...extra };
    const source = detail ?? key;
    const rows = [];
    const nested = [];
    try {
      for (let page = 0; page < PAGE_LIMIT; page++) {
        if (key !== "deviceTags" && (id || key === "groupEligibility")) {
          if (relationshipRequests >= FANOUT_LIMIT) {
            gap(detail ?? "Referenced principal fan-out", `Fan-out capped at ${FANOUT_LIMIT} relationship reads`, "Review the omitted relationships separately.");
            return rows.length ? rows : undefined;
          }
          relationshipRequests++;
        }
        const payload = await request({ method: "GET", path: requestPath, query: requestQuery }, scopes, optional);
        if (single) {
          if (canonicalId(payload?.id) !== id) throw new Error("Invalid collection item");
          return normalizeIds(payload);
        }
        if (!Array.isArray(payload?.value)) throw new Error("Microsoft Graph returned no collection");
        const remaining = COLLECTION_LIMIT - rows.length;
        rows.push(...payload.value.slice(0, remaining).map(normalizeIds));
        if (payload.value.some(row => row?.["assignments@odata.nextLink"])) nested.push(key);
        const link = payload["@odata.nextLink"];
        if (payload.value.length > remaining || (link && rows.length >= COLLECTION_LIMIT)) break;
        if (!link) return rows;
        const url = new URL(link);
        if (url.origin !== "https://graph.microsoft.com" || url.username || url.password ||
            url.pathname !== `/beta${expectedPath}` || url.hash) throw new Error("Unexpected beta paging URL");
        requestPath = expectedPath;
        requestQuery = Object.fromEntries(url.searchParams);
      }
      gap(source, "Collection reached the paging cap", "Narrow the assessment or rerun after reducing the collection.");
      return rows;
    } catch (error) {
      if (key === "groupEligibility" && /\bResourceTypeNotSupported\b/.test(String(error?.message))) {
        gap(source, "Microsoft Graph does not support PIM eligibility reads for one or more of these groups",
          "Check the group types and membership in Entra before drawing conclusions about access.");
        return rows.length ? rows : undefined;
      }
      gap(source, reasonFor(error), optional
        ? "Add PIM eligibility reads in Connections and verify Entra P2 or Governance licensing."
        : "Check the connected account's read permissions and licensing, then run again.");
      return rows.length ? rows : undefined;
    } finally {
      if (nested.length) gap(source, "Expanded assignments were truncated", "Review remaining assignments in Intune.");
    }
  }

  const baseKeys = ["devices", "roleDefinitions", "roleAssignments", "scopeTags", "maaPolicies", "scriptPolicies",
    "remediations", "win32Apps", "entraAssignments", "entraDefinitions", "users", "signIns", "auditEvents",
    "directoryAudits", "entraEligible", "entraActive", "graphApp"];
  if (rbacOnly) baseKeys.splice(0, baseKeys.length, "roleDefinitions", "roleAssignments", "scopeTags",
    "maaPolicies", "entraAssignments", "entraDefinitions", "users");
  const values = await batch(baseKeys, key => {
    if (Object.hasOwn(cached, key)) return cached[key].map(normalizeIds);
    const field = ["auditEvents", "directoryAudits"].includes(key) ? "activityDateTime" : undefined;
    return read(key, field ? { query: { $filter: `${field} ge ${since}` } } : undefined);
  });
  const result = Object.fromEntries(baseKeys.map((key, index) => [key, values[index]]));
  if (!rbacOnly) {
    if (Array.isArray(result.entraActive)) {
      const schedules = result.entraActive.filter(row => ["Assigned", "Activated"].includes(row?.assignmentType));
      if (schedules.length !== result.entraActive.length) {
        gap("entraActive", "A role schedule has a missing or unknown assignment type", "Verify active assignments in Entra PIM.");
        result.entraActive = schedules;
      }
    }
    // Assigned roles come from the live assignment list. Only activations
    // and eligibility use the schedule itself to establish access.
    for (const key of ["entraEligible", "entraActive"]) {
      if (!Array.isArray(result[key])) continue;
      const schedules = result[key].filter(row => (key === "entraActive" && row.assignmentType === "Assigned") || validRoleSchedule(row));
      if (schedules.length !== result[key].length) {
        gap(key, "A role schedule has incomplete or invalid dates", "Verify the start and expiration in Entra PIM.");
        result[key] = schedules;
      }
    }
    for (const key of ["entraAssignments", "entraEligible", "entraActive"]) {
      // The assignment ID may be opaque. Without the expanded object type a
      // role-assignable group could be mistaken for an individual principal.
      if (array(result[key]).some(row => typeof row?.id !== "string" || !row.id.trim() ||
          !validId(row.principalId) || !validId(row.roleDefinitionId) ||
          typeof row.directoryScopeId !== "string" || !row.directoryScopeId ||
          row.principal?.id !== row.principalId ||
          !["#microsoft.graph.user", "#microsoft.graph.group", "#microsoft.graph.servicePrincipal"].includes(row.principal["@odata.type"]))) {
        gap(key, "A directory assignment is missing its ID, principal type, role or scope", "Review assignment details in Entra.");
      }
    }
    if (array(result.devices).some(device => !validId(device?.id) || !device.managementAgent)) {
      gap("Device inventory", "A device is missing its ID or management source", "Verify enrollment in Intune.");
    }
    if (array(result.users).some(user => !validId(user?.id) || typeof user.accountEnabled !== "boolean")) {
      gap("Directory accounts", "A user ID or account status is missing", "Check user account status and directory read access in Entra.");
    }
  }
  const signInsById = new Map(array(result.signIns).map(record => [record?.id, record?.signInActivity]));
  result.users = array(result.users).filter(user => rbacOnly || validId(user?.id))
    .map(user => ({ ...user, signInActivity: signInsById.get(user.id) }));
  if (array(result.maaPolicies).some(policy => !approvalScope(policy))) {
    gap("maaPolicies", "Approval policy type or platform is incomplete or conflicting", "Check policy types and platforms in Intune.");
  }
  if (array(result.maaPolicies).some(policy => !hasCompleteExclusions(policy))) {
    gap("MAA app exclusions", "Approval policy exclusions are incomplete", "Verify enterprise app exclusions in Intune.");
  }
  result.scripts = [...array(result.scriptPolicies), ...array(result.remediations)];
  if ([...result.scripts, ...array(result.win32Apps)].some(item => array(item?.assignments).some(assignment =>
    assignment?.target?.deviceAndAppManagementAssignmentFilterId &&
    assignment.target.deviceAndAppManagementAssignmentFilterType !== "none"))) {
    gap("Deployment filters", "Filtered assignments require device-level evaluation", "Review Intune assignment filter results.");
  }
  const assignments = array(result.roleAssignments);
  result.roleAssignments = await batch(assignments, async assignment => {
    const detail = `Intune role assignment ${assignment.id ?? "(missing ID)"}`;
    const [id] = distinct([assignment.id]);
    if (!id) {
      gap(detail, "Invalid role assignment ID", "Refresh Intune role assignments.");
      return assignment;
    }
    const item = await read("roleAssignment", { id, single: true, detail });
    if (item && !validId(item.roleDefinition?.id)) {
      gap(detail, "Role definition missing from assignment details", "Verify the assignment's role in Intune.");
    }
    // Missing membership is unknown. An explicitly empty array is the only
    // evidence of an assignment with no members. Check the fresh detail,
    // since merging list fields back in can hide a partial response.
    if (item && !rbacOnly) {
      if (!validIds(item.members) || item["members@odata.nextLink"]) {
        gap(detail, "Role membership is incomplete", "Verify the member groups in Intune.");
      }
      if (!validIds(item.roleScopeTagIds) || item["roleScopeTagIds@odata.nextLink"] ||
          !["resourceScope", "allDevices", "allLicensedUsers", "allDevicesAndLicensedUsers"].includes(item.scopeType) ||
          (item.scopeType === "resourceScope" && (!validIds(item.resourceScopes) || !item.resourceScopes.length)) ||
          item["resourceScopes@odata.nextLink"]) {
        gap(detail, "Role assignment scope is incomplete", "Review scope groups and scope tags in Intune.");
      }
      const permissions = item.roleDefinition?.rolePermissions ?? item.roleDefinition?.permissions;
      if (!Array.isArray(permissions) || permissions.some(permission => !Array.isArray(permission?.resourceActions) ||
          permission.resourceActions.some(entry => !validActions(entry?.allowedResourceActions) ||
            !validActions(entry?.notAllowedResourceActions)))) {
        gap(detail, "Role permissions are incomplete", "Verify the assigned role's resource actions in Intune.");
      }
    }
    return { ...assignment, ...item };
  });
  result.scopeTags = await batch(array(result.scopeTags), async tag => {
    if (tag.id === "0") return tag;
    const detail = `Intune scope tag assignments ${tag.id ?? "(missing ID)"}`;
    const [id] = distinct([tag.id]);
    if (!id) {
      gap(detail, "Invalid scope tag ID", "Refresh Intune scope tags.");
      return { ...tag, assignments: undefined };
    }
    return { ...tag, assignments: await read("scopeTagAssignments", { id, detail }) };
  });
  const assignmentGroupIds = array(result.roleAssignments).flatMap(entry => [...array(entry.members), ...array(entry.resourceScopes)]);
  const directoryGroupIds = [...array(result.entraAssignments), ...array(result.entraEligible), ...array(result.entraActive)]
    .filter(row => row.principal?.["@odata.type"] === "#microsoft.graph.group" || !row.principal)
    .map(row => row.principalId);
  const targetedGroups = [...array(result.scopeTags), ...result.scripts, ...array(result.win32Apps)]
    .flatMap(item => array(item?.assignments).map(assignment => assignment?.target?.groupId ?? assignment?.targetGroupId));
  const groupIds = distinct([...extraGroupIds, ...settings.serverGroupIds, ...settings.tier0GroupIds, ...assignmentGroupIds, ...directoryGroupIds,
    ...targetedGroups, ...array(result.maaPolicies).flatMap(policy => array(policy?.approverGroupIds))]);
  const excluded = distinct(array(result.maaPolicies).flatMap(excludedApps));
  const graphApp = result.graphApp?.[0];
  const appRoles = array(graphApp?.appRoles).filter(role =>
    validId(role?.id) && typeof role.value === "string" && /^\S+$/.test(role.value));
  // Resolve every grant against the whole catalog before limiting the audit
  // to recognized Intune permissions. An unresolvable grant is not a removal.
  const rolesById = new Map(appRoles.map(role => [role.id, role.value]));
  const grants = graphApp?.id ? await read("intuneGrants", { id: graphApp.id }) : undefined;
  if (!rbacOnly && !graphApp?.id) gap("Graph application permissions", "Microsoft Graph service principal unavailable", "Verify application read access.");
  if (!rbacOnly && graphApp?.id && (!Array.isArray(graphApp.appRoles) || appRoles.length !== graphApp.appRoles.length ||
      graphApp["appRoles@odata.nextLink"] || rolesById.size !== appRoles.length ||
      array(grants).some(grant => !validId(grant?.principalId) || !rolesById.has(grant.appRoleId) ||
        !["ServicePrincipal", "User", "Group"].includes(grant.principalType)))) {
    gap("Graph application permissions", "Application roles or principal IDs are incomplete", "Review app grants in Entra.");
  }
  const byApp = new Map();
  for (const grant of array(grants)) {
    const permission = rolesById.get(grant?.appRoleId);
    if (!permission || !Object.hasOwn(APP_PERMISSIONS, permission) || grant.principalType !== "ServicePrincipal") continue;
    const permissions = byApp.get(grant.principalId) ?? [];
    permissions.push(permission);
    byApp.set(grant.principalId, permissions);
  }
  const appIds = distinct([...byApp.keys(), ...excluded]);
  const references = [
    ...groupIds.map(id => ({ id, kind: "group" })),
    ...appIds.map(id => ({ id, kind: "app" })),
  ];
  // Count each planned relationship query, including the optional PIM group query.
  let budget = FANOUT_LIMIT - relationshipRequests;
  const withinBudget = references.filter(reference => {
    const cost = reference.kind === "app" ? 2 : rbacOnly
      ? 2 + Number(directGroups.has(reference.id))
      : 4;
    if (budget < cost) return false;
    budget -= cost;
    return true;
  });
  if (withinBudget.length < references.length) {
    gap("Referenced principal fan-out", `Fan-out capped at ${FANOUT_LIMIT} relationship reads`, "Review the omitted group and application relationships separately.");
  }
  result.groups = [];
  result.apps = [];
  result.groupEligibility = [];
  await batch(withinBudget, async ({ id, kind }) => {
    const object = await read(kind, {
      id, single: true, detail: `Referenced ${kind} ${id}`,
      ...(rbacOnly && kind === "group" ? { query: { $select: `${SOURCES.group[2].$select},securityEnabled,mailEnabled` } } : {}),
    });
    if (!object) return;
    if (kind === "group") {
      const members = await read("groupMembers", { id, detail: `Group members ${id}` });
      const directMembers = directGroups.has(id)
        ? await read("directGroupMembers", { id, detail: `Direct group members ${id}` }) : undefined;
      const owners = rbacOnly ? [] : await read("groupOwners", { id, detail: `Group owners ${id}` });
      if (!rbacOnly && (typeof object.isAssignableToRole !== "boolean" ||
          [...array(members), ...array(owners)].some(member => !knownMember(member)))) {
        gap(`Group membership ${id}`, "A member or owner lacks an ID or directory type, or group role eligibility is missing",
          "Verify group membership, owners and role eligibility in Entra.");
      }
      // Only groups whose membership grants or bounds RBAC access need PIM eligibility.
      const eligibility = !rbacOnly && (assignmentGroupIds.includes(id) || directoryGroupIds.includes(id))
        ? await read("groupEligibility", { query: { $filter: `groupId eq '${id}'` } }) : [];
      // Group instances use flat dates. An explicit null end is permanent.
      const schedules = array(eligibility).filter(row => row?.groupId === id && typeof row.id === "string" && row.id.trim() &&
        validId(row.principalId) && ["member", "owner"].includes(row.accessId) && row.scheduleInfo == null &&
        validSchedule(row.startDateTime, row.endDateTime, row.endDateTime === null));
      if (schedules.length !== array(eligibility).length) {
        gap("groupEligibility", "A group schedule has incomplete or invalid identifiers, access type or dates",
          "Verify the group, principal, access type and eligibility dates in Entra PIM.");
      }
      result.groupEligibility.push(...schedules);
      // The auditor can still display known paths beside the coverage warning.
      // A partial principal must never enter identity or emergency-account checks.
      result.groups.push({
        ...object, directMembers,
        members: rbacOnly ? array(members) : array(members).filter(knownMember),
        owners: array(owners).filter(knownMember),
      });
    } else {
      const detail = `Service principal owners ${id}`;
      const owners = array(await read("appOwners", { id, detail }));
      const knownOwners = owners.filter(knownMember);
      if (knownOwners.length !== owners.length) gap(detail, "An app owner lacks a valid ID or directory type", "Verify enterprise app owners in Entra.");
      if (!rbacOnly && typeof object.accountEnabled !== "boolean") {
        gap("Enterprise applications", "A service principal lacks an account status", "Verify application status in Entra.");
      }
      result.apps.push({ ...object, permissions: array(byApp.get(id)), owners: knownOwners });
    }
  });
  const devices = array(result.devices).map(device => ({ ...device, roleScopeTagIds: null }));
  const groups = new Map(result.groups.map(group => [group.id, group]));
  const target = settings.targetDevice.toLowerCase();
  const matchesId = devices.some(device => device.id?.toLowerCase() === target);
  const priority = classifyDevices(devices, groups, settings).map((device, index) => {
    const selected = target && (matchesId ? device.id : device.name)?.toLowerCase() === target;
    return { index, rank: selected ? 0 : device.tier0 ? 1 : device.server ? 2 : 3 };
  }).sort((a, b) => a.rank - b.rank);
  await batch(priority.slice(0, DEVICE_TAG_LIMIT), async ({ index }) => {
    const device = devices[index];
    const [id] = distinct([device.id]);
    if (!id) return;
    const item = await read("deviceTags", { id, single: true });
    if (validIds(item?.roleScopeTagIds)) device.roleScopeTagIds = item.roleScopeTagIds;
  });
  result.devices = devices;
  result.groups.sort((a, b) => a.id.localeCompare(b.id));
  result.apps.sort((a, b) => a.id.localeCompare(b.id));
  result.groupEligibility.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  result.coverageGaps = [...new Map(coverageGaps.map(entry => [JSON.stringify(entry), entry])).values()]
    .sort((a, b) => a.source.localeCompare(b.source));
  return result;
}
