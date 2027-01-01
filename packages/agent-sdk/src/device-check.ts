/** Closed vocabulary shared by Chat's deterministic answers and the template runtime. */
export interface DeviceCheck {
  platform?: "Windows" | "macOS" | "Linux" | "Android" | "iOS/iPadOS";
  compliance?: "compliant" | "noncompliant" | "inGracePeriod";
  sync?: { operator: "lt" | "gte"; days: number };
  breakdown: ("operatingSystem" | "complianceState")[];
  list: boolean;
  excludeKioskCategory: boolean;
}

export function isDeviceCheck(value: unknown): value is DeviceCheck {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const check = value as DeviceCheck;
  return Object.keys(value).every(key => ["platform", "compliance", "sync", "breakdown", "list", "excludeKioskCategory"].includes(key)) &&
    (check.platform === undefined || ["Windows", "macOS", "Linux", "Android", "iOS/iPadOS"].includes(check.platform)) &&
    (check.compliance === undefined || ["compliant", "noncompliant", "inGracePeriod"].includes(check.compliance)) &&
    (check.sync === undefined || (!!check.sync && typeof check.sync === "object" &&
      Object.keys(check.sync).length === 2 && ["lt", "gte"].includes(check.sync.operator) &&
      Number.isInteger(check.sync.days) && check.sync.days >= 1 && check.sync.days <= 3650)) &&
    Array.isArray(check.breakdown) && check.breakdown.length <= 2 &&
    check.breakdown.every(field => field === "operatingSystem" || field === "complianceState") &&
    new Set(check.breakdown).size === check.breakdown.length &&
    typeof check.list === "boolean" && typeof check.excludeKioskCategory === "boolean";
}

export interface DeviceCheckRequest {
  conversationId: string;
  messageId: string;
  excludeKioskCategory: boolean;
}

export interface DeviceCheckReview {
  organization: string;
  scope: string;
  name: string;
  slug: string;
  steps: string[];
  fingerprint: string;
  match?: { slug: string; name: string; exact: boolean; installed: boolean };
}
