export const REDACTION_CATEGORIES = [
  "users", "devices", "groups", "apps", "policies", "scripts", "certificates",
  "organization", "network", "hardwareIds", "objectIds", "posture",
] as const;

export type RedactionCategory = (typeof REDACTION_CATEGORIES)[number];
export type RedactionCategories = Record<RedactionCategory, boolean>;

export interface RedactionSettings {
  enabled: boolean;
  localModels: boolean;
  categories: RedactionCategories;
  locks: { enabled: boolean; localModels: boolean; categories: RedactionCategory[] };
}

export type RedactionSettingChange = {
  organizationId?: string;
  setting: RedactionCategory | "enabled" | "localModels";
  value: boolean;
};

export interface RedactionDisclosure {
  calls: Array<{ prompt: string; system?: string }>;
  replacements: Array<{ token: string; value: string }>;
  truncated?: boolean;
  withheld?: number;
}

export const REDACTION_EXAMPLES = {
  users: { label: "Users", field: "userPrincipalName", before: "adele.vance@contoso.com", after: "USER_1" },
  devices: { label: "Device names", field: "deviceName", before: "CONTOSO-LT-0042", after: "DEVICE_1" },
  groups: { label: "Groups", field: "groupName", before: "Contoso Laptop Enrollment", after: "GROUP_1" },
  apps: { label: "Apps", field: "appName", before: "Contoso Inventory Portal", after: "APP_1" },
  policies: { label: "Policies and profiles", field: "policyName", before: "Contoso Laptop Baseline", after: "POLICY_1" },
  scripts: { label: "Scripts and remediations", field: "scriptName", before: "Contoso Inventory Script", after: "SCRIPT_1" },
  certificates: { label: "Certificates", field: "subjectName", before: "CN=Contoso Enrollment", after: "CERT_1" },
  organization: { label: "Organization, domains and locations", field: "domainName", before: "contoso.onmicrosoft.com", after: "DOMAIN_1" },
  network: { label: "Network addresses", field: "ipAddress", before: "192.0.2.42", after: "IP_1" },
  hardwareIds: { label: "Hardware identifiers", field: "serialNumber", before: "CTSO-SN-0042", after: "DEVICE_SERIAL_1" },
  objectIds: { label: "Object IDs", field: "id", before: "d3daa1fb-b66e-4400-8d55-834c5938b249", after: "ID_1" },
  posture: { label: "Posture and configuration", field: "passkeyEnabled", before: true, after: "[withheld: posture]" },
} as const satisfies Record<RedactionCategory, { label: string; field: string; before: string | boolean; after: string }>;
