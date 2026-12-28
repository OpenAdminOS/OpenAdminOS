import { collectEvidence, SOURCES } from "../../../agents/intune-rbac-auditor/collect.mjs";
import { ACTIONS, PERMISSIONS } from "../../../agents/intune-rbac-auditor/access.mjs";

export const observedAt = Date.parse("2026-12-04T12:00:00Z");
export const settings = { tier0GroupIds: ["tier0-group"], breakGlass: "emergency@contoso.onmicrosoft.com" };

const snapshot = {
  "devices": [
    {"id":"srv","deviceName":"SRV-SQL01","operatingSystem":"Windows","skuFamily":"Server","roleScopeTagIds":["servers"],"azureADDeviceId":"entra-srv"},
    {"id":"dc","deviceName":"DC-01","operatingSystem":"Windows","azureADDeviceId":"entra-dc"},
    {"id":"pc","deviceName":"PC-01","operatingSystem":"Windows","userId":"primary-user","roleScopeTagIds":["workstations"]},
    {"id":"mde","deviceName":"SRV-MDE","operatingSystem":"Windows Server","managementAgent":"msSense"}
  ],
  "users": [
    {"id":"global-admin","displayName":"Contoso global admin","userPrincipalName":"ga@contoso.onmicrosoft.com","signInActivity":{"lastSignInDateTime":"2026-12-01T10:00:00Z"}},
    {"id":"eligible","displayName":"Contoso eligible admin","userPrincipalName":"eligible@contoso.onmicrosoft.com"},
    {"id":"emergency","displayName":"Contoso Emergency Access","userPrincipalName":"emergency@contoso.onmicrosoft.com"},
    {"id":"helpdesk","displayName":"Contoso Help Desk","userPrincipalName":"helpdesk@contoso.onmicrosoft.com"},
    {"id":"merge","displayName":"Contoso scoped operator","userPrincipalName":"scoped@contoso.onmicrosoft.com"},
    {"id":"owner","displayName":"Contoso group owner","userPrincipalName":"owner@contoso.onmicrosoft.com"},
    {"id":"primary-user","displayName":"Contoso workstation user","assignedLicenses":[{"skuId":"contoso-license"}]}
  ],
  "groups": [
    {"id":"contoso-tag-targets","displayName":"Contoso auto-assignment targets","isAssignableToRole":false,"members":[],"owners":[]},
    {"id":"ga-group","displayName":"Contoso Global Administrators","isAssignableToRole":true,"members":[{"id":"global-admin"}],"owners":[]},
    {"id":"helpdesk-operators","displayName":"Contoso Help Desk Operators","isAssignableToRole":false,"members":[{"id":"helpdesk"}],"owners":[{"id":"owner"}]},
    {"id":"scoped-operators","displayName":"Contoso scoped operators","isAssignableToRole":true,"members":[{"id":"merge"}],"owners":[]},
    {"id":"workstations","displayName":"Contoso workstation devices","isAssignableToRole":false,"members":[{"id":"primary-user"}],"owners":[]},
    {"id":"server-group","displayName":"Contoso servers","isAssignableToRole":false,"members":[{"id":"server-obj","deviceId":"entra-srv","@odata.type":"#microsoft.graph.device"}],"owners":[]},
    {"id":"tier0-group","displayName":"Contoso Tier-0","isAssignableToRole":false,"members":[{"id":"domain-controller","deviceId":"entra-dc","@odata.type":"#microsoft.graph.device"}],"owners":[]}
  ],
  "scopeTags": [
    {"id":"0","displayName":"Default","assignments":[]},
    {"id":"servers","displayName":"Contoso servers","assignments":[
      {"id":"contoso-tag-targets_0","target":{"@odata.type":"#microsoft.graph.groupAssignmentTarget","deviceAndAppManagementAssignmentFilterId":null,"deviceAndAppManagementAssignmentFilterType":"none","groupId":"contoso-tag-targets"}}
    ]},
    {"id":"workstations","displayName":"Contoso workstations","assignments":[]}
  ],
  "roleAssignments": [
    {"id":"helpdesk-global","displayName":"Default help desk assignment","roleDefinitionId":"helpdesk-role","scopeType":"allDevices","roleScopeTagIds":[],"members":["helpdesk-operators"]},
    {"id":"helpdesk-workstations","displayName":"Workstation help desk assignment","roleDefinitionId":"helpdesk-role","scopeType":"resourceScope","resourceScopes":["workstations"],"roleScopeTagIds":["workstations"],"members":["scoped-operators"]},
    {"id":"server-view","displayName":"Server remote operations","roleDefinitionId":"remote-view","scopeType":"resourceScope","resourceScopes":["server-group"],"roleScopeTagIds":["servers"],"members":["scoped-operators"]}
  ],
  "entraAssignments": [
    {"directoryScopeId":"/","roleDefinitionId":"62e90394-69f5-4237-9190-012177145e10","principalId":"ga-group"},
    {"directoryScopeId":"/","roleDefinitionId":"62e90394-69f5-4237-9190-012177145e10","principalId":"emergency"}
  ],
  "entraEligible": [
    {"directoryScopeId":"/","roleDefinitionId":"3a2c62db-5318-420d-8d74-23affee5d9d5","principalId":"eligible","scheduleInfo":{"expiration":{"type":"noExpiration"}}}
  ],
  "auditEvents": [{"actor":{"userId":"helpdesk"},"activityDateTime":"2026-11-28T00:00:00Z"}],
  "apps": [
    {"id":"app-sp","appId":"contoso-app","displayName":"Contoso device automation","permissions":["DeviceManagementManagedDevices.PrivilegedOperations.All"],"owners":[{"id":"owner"}]}
  ],
  "maaPolicies": [
    {"id":"maa-device","displayName":"Contoso device approvals","policyType":"deviceAction","policyPlatform":"windows10AndLater","excludedAppIds":["app-sp"]}
  ]
};

export function contosoRbacEvidence() {
  const roleDefinition = (id, displayName, allowedResourceActions) => {
    const permissions = [{ actions: [], resourceActions: [{ allowedResourceActions, notAllowedResourceActions: [] }] }];
    return { id, displayName, permissions, rolePermissions: permissions };
  };
  const roleDefinitions = [
    roleDefinition("helpdesk-role", "Help Desk Operator", [ACTIONS.wipe, ACTIONS.retire, ACTIONS.freshStart, PERMISSIONS.remediation]),
    roleDefinition("remote-view", "Remote Operations", [PERMISSIONS.serverOperations.find(permission => permission.endsWith("_RebootNow"))]),
  ];
  const evidence = structuredClone(snapshot);
  return {
    ...evidence,
    roleDefinitions,
    roleAssignments: evidence.roleAssignments.map(({ roleDefinitionId, ...assignment }) => ({
      ...assignment, roleDefinition: roleDefinitions.find(role => role.id === roleDefinitionId),
    })),
  };
}

export async function contosoRbacEvidenceWithoutPim() {
  const snapshot = contosoRbacEvidence();
  const appRoles = [...new Set(snapshot.apps.flatMap(app => app.permissions))]
    .map((value, index) => ({ id: `graph-role-${index}`, value }));
  const graphApp = { id: "contoso-graph", appRoles };
  const collections = {
    ...snapshot,
    graphApp: [graphApp],
    roleAssignments: snapshot.roleAssignments.map(assignment => ({ ...assignment, roleDefinition: null })),
    scopeTags: snapshot.scopeTags.map(tag => ({ ...tag, assignments: [] })),
    devices: snapshot.devices.map(device => ({ ...device, roleScopeTagIds: [] })),
    entraAssignments: snapshot.entraAssignments.map((assignment, index) => ({
      ...assignment,
      id: `assignment-${index}`,
      principal: {
        id: assignment.principalId,
        "@odata.type": snapshot.groups.some(group => group.id === assignment.principalId)
          ? "#microsoft.graph.group" : "#microsoft.graph.user",
      },
    })),
    signIns: snapshot.users.map(({ id, signInActivity }) => ({ id, signInActivity })),
  };
  return collectEvidence(async ({ path, query }, _scopes, optional) => {
    if (optional) throw new Error("HTTP 400 AadPremiumLicenseRequired");
    const id = path.split("/")[path.startsWith("/deviceManagement/") ? 3 : 2];
    if (path === SOURCES.roleAssignment[0].replace("{id}", id)) {
      return snapshot.roleAssignments.find(entry => entry.id === id);
    }
    if (path === SOURCES.scopeTagAssignments[0].replace("{id}", id)) {
      if (id === "workstations") throw new Error("HTTP 403");
      return { value: snapshot.scopeTags.find(tag => tag.id === id).assignments };
    }
    if (path === SOURCES.deviceTags[0].replace("{id}", id)) {
      if (id === "pc") throw new Error("HTTP 403");
      const device = snapshot.devices.find(entry => entry.id === id);
      return { id, roleScopeTagIds: device.roleScopeTagIds ?? ["0"] };
    }
    const group = snapshot.groups.find(entry => entry.id === id);
    if (path === SOURCES.group[0].replace("{id}", id)) return group;
    const typed = entry => ({ "@odata.type": "#microsoft.graph.user", ...entry });
    if (path === SOURCES.groupMembers[0].replace("{id}", id)) return { value: group.members.map(typed) };
    if (path === SOURCES.groupOwners[0].replace("{id}", id)) return { value: group.owners.map(typed) };
    if (path === SOURCES.intuneGrants[0].replace("{id}", graphApp.id)) {
      return { value: snapshot.apps.flatMap(app => app.permissions.map(permission => ({
        appRoleId: appRoles.find(role => role.value === permission).id, principalId: app.id, principalType: "ServicePrincipal",
      }))) };
    }
    const app = snapshot.apps.find(entry => entry.id === id);
    if (path === SOURCES.app[0].replace("{id}", id)) return { ...app, accountEnabled: true };
    if (path === SOURCES.appOwners[0].replace("{id}", id)) return { value: app.owners.map(typed) };
    if (path === SOURCES.users[0]) {
      return { value: query.$select === SOURCES.signIns[2].$select ? collections.signIns : snapshot.users.map(user => ({ ...user, accountEnabled: true })) };
    }
    const source = Object.keys(SOURCES).find(key => SOURCES[key][0] === path);
    return { value: collections[source] ?? [] };
  }, settings, { now: observedAt });
}
