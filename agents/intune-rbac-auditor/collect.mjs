import { APP_PERMISSIONS, classifyDevices, excludedApps, hasExclusionField, normalizeSettings } from "./access.mjs";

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
const distinct = (ids) => [...new Set(ids.filter(id => typeof id === "string" && /^[a-z0-9-]+$/i.test(id)))].sort();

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
          if (payload?.id !== id) throw new Error("Invalid collection item");
          return payload;
        }
        if (!Array.isArray(payload?.value)) throw new Error("Microsoft Graph returned no collection");
        const remaining = COLLECTION_LIMIT - rows.length;
        rows.push(...payload.value.slice(0, remaining));
        if (payload.value.some(row => row["assignments@odata.nextLink"])) nested.push(key);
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
    if (Object.hasOwn(cached, key)) return cached[key];
    const field = ["auditEvents", "directoryAudits"].includes(key) ? "activityDateTime" : undefined;
    return read(key, field ? { query: { $filter: `${field} ge ${since}` } } : undefined);
  });
  const result = Object.fromEntries(baseKeys.map((key, index) => [key, values[index]]));
  const signInsById = new Map(array(result.signIns).map(record => [record.id, record.signInActivity]));
  result.users = array(result.users).map(user => ({ ...user, signInActivity: signInsById.get(user.id) }));
  if (result.maaPolicies?.length && result.maaPolicies.some(policy => !hasExclusionField(policy))) {
    gap("MAA app exclusions", "Some policies omitted exclusion fields", "Verify enterprise app exclusions in Intune.");
  }
  result.scripts = [...array(result.scriptPolicies), ...array(result.remediations)];
  if ([...result.scripts, ...array(result.win32Apps)].some(item => array(item.assignments).some(assignment =>
    assignment.target?.deviceAndAppManagementAssignmentFilterId &&
    assignment.target?.deviceAndAppManagementAssignmentFilterType !== "none"))) {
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
    if (item && !item.roleDefinition?.id) {
      gap(detail, "Role definition missing from assignment details", "Verify the assignment's role in Intune.");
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
    .flatMap(item => array(item.assignments).map(assignment => assignment.target?.groupId ?? assignment.targetGroupId));
  const groupIds = distinct([...extraGroupIds, ...settings.serverGroupIds, ...settings.tier0GroupIds, ...assignmentGroupIds, ...directoryGroupIds,
    ...targetedGroups, ...array(result.maaPolicies).flatMap(policy => array(policy.approverGroupIds))]);
  const excluded = distinct(array(result.maaPolicies).flatMap(excludedApps));
  const graphApp = result.graphApp?.[0];
  const wantedRoles = new Map(array(graphApp?.appRoles).filter(role => Object.hasOwn(APP_PERMISSIONS, role.value)).map(role => [role.id, role.value]));
  const grants = graphApp?.id ? await read("intuneGrants", { id: graphApp.id }) : undefined;
  if (!rbacOnly && !graphApp?.id) gap("Graph application permissions", "Microsoft Graph service principal unavailable", "Verify application read access.");
  const byApp = new Map();
  for (const grant of array(grants)) {
    const permission = wantedRoles.get(grant.appRoleId);
    if (!permission || grant.principalType !== "ServicePrincipal") continue;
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
      ? 2 + Number(directMemberGroupIds.includes(reference.id))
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
      const directMembers = directMemberGroupIds.includes(id)
        ? await read("directGroupMembers", { id, detail: `Direct group members ${id}` }) : undefined;
      const owners = rbacOnly ? [] : await read("groupOwners", { id, detail: `Group owners ${id}` });
      // Only groups whose membership grants or bounds RBAC access need PIM eligibility.
      const eligibility = !rbacOnly && (assignmentGroupIds.includes(id) || directoryGroupIds.includes(id))
        ? await read("groupEligibility", { query: { $filter: `groupId eq '${id}'` } }) : [];
      result.groupEligibility.push(...array(eligibility));
      result.groups.push({ ...object, members: array(members), directMembers, owners: array(owners) });
    } else {
      const owners = await read("appOwners", { id, detail: `Service principal owners ${id}` });
      result.apps.push({ ...object, permissions: array(byApp.get(id)), owners: array(owners) });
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
    if (Array.isArray(item?.roleScopeTagIds)) device.roleScopeTagIds = item.roleScopeTagIds;
  });
  result.devices = devices;
  result.groups.sort((a, b) => a.id.localeCompare(b.id));
  result.apps.sort((a, b) => a.id.localeCompare(b.id));
  result.groupEligibility.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  result.coverageGaps = [...new Map(coverageGaps.map(entry => [JSON.stringify(entry), entry])).values()]
    .sort((a, b) => a.source.localeCompare(b.source));
  return result;
}
