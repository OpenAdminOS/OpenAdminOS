import type { RunEvidencePreview, RunRecord } from "@openadminos/agent-sdk";

type Metrics = NonNullable<RunEvidencePreview["summary"]> & { scopes: string[] };

function own(source: unknown, key: string): unknown {
  return source && typeof source === "object" && !Array.isArray(source) && Object.hasOwn(source, key)
    ? (source as Record<string, unknown>)[key] : undefined;
}

/** Project only documented counts. The host checks the original connection,
 * the required scopes and the selected fields again before each send. */
export function runMetrics(run: RunRecord): Metrics | undefined {
  if (run.status !== "completed" || run.dryRun || run.plan || run.confirmedAt || run.origin ||
      run.office || run.officeContext || run.attestedBy || run.executedOn?.kind === "sandbox" ||
      run.briefSource?.mode === "write") return;

  const data = run.result;
  const fields: Metrics["fields"] = [];
  let position = 0;
  // Enumerate the fixed schema, never keys supplied by the report. Missing
  // values leave a gap so a selection cannot shift to a different count.
  function add(source: unknown, labels: Record<string, string>) {
    for (const [name, label] of Object.entries(labels)) {
      const key = "r" + position++;
      const raw = own(source, name);
      const value = typeof raw === "string" && /^(0|[1-9]\d{0,15})$/.test(raw) ? Number(raw) : raw;
      if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) fields.push({ key, label, value });
    }
  }
  function report(title: string, ...scopes: string[]): Metrics | undefined {
    if (fields.length && position <= 20) return { title, scopes, fields };
  }
  function deviceReport(title: string, counts: "counts" | "byCompliance" | "compliance") {
    add(data, { totalDevices: "Managed devices" });
    add(own(data, counts), {
      compliant: "Compliant devices", noncompliant: "Noncompliant devices", unknown: "Devices with unknown compliance",
      inGracePeriod: "Devices in grace period", error: "Devices with compliance errors", conflict: "Devices with compliance conflicts",
      notApplicable: "Devices with compliance not applicable", notEvaluated: "Devices awaiting evaluation",
    });
    if (counts === "compliance") {
      add(own(data, "staleSync"), {
        days30: "Last sync at least 30 days ago", days60: "Last sync at least 60 days ago", days90: "Last sync at least 90 days ago",
      });
      add(own(data, "missingPrimaryUser"), { count: "Devices without a primary user" });
      add(own(data, "duplicateNames"), { count: "Duplicate name groups" });
    } else {
      const days = own(own(data, "thresholds"), "staleSyncDays");
      const threshold = (typeof days === "string" || typeof days === "number") && /^(0|[1-9]\d{0,3})$/.test(String(days))
        ? "last sync at least " + days + (Number(days) === 1 ? " day ago" : " days ago") : "configured threshold";
      add(data, { staleInventoryCount: "Stale inventory records (" + threshold + ")" });
    }
    return report(title, "DeviceManagementManagedDevices.Read.All");
  }
  switch (run.agentSlug) {
    case "mfa-gap-audit": {
      // These four tables each have one aggregate row. The individual
      // account and policy tables never participate in a preview.
      const row = (name: string) => {
        const table = own(data, name);
        return Array.isArray(table) && table.length === 1 && Object.hasOwn(table, 0) ? table[0] : undefined;
      };
      add(row("overview"), {
        reported: "Reported accounts", capable: "MFA-capable accounts",
        notCapable: "Accounts without usable MFA", capabilityUnknown: "Accounts with unknown MFA capability",
      });
      add(row("gapBreakdown"), {
        notRegistered: "Unregistered accounts without usable MFA", registeredButNotCapable: "Registered accounts without usable MFA",
        registrationUnknown: "Accounts without usable MFA with unknown registration",
        admins: "Admins without usable MFA", guests: "Guests without usable MFA",
      });
      add(row("policyOverview"), {
        policies: "Conditional Access policies", enabled: "Enabled policies", reportOnly: "Report-only policies",
        disabled: "Disabled policies", mfaStrengthsAllStates: "Policies with an MFA strength across all states",
        alternativeGrantsAllStates: "Policies allowing alternative grants across all states",
      });
      add(row("policiesWithBuiltInMfa"), {
        enabled: "Enabled policies listing a built-in MFA grant", reportOnly: "Report-only policies listing a built-in MFA grant",
        disabled: "Disabled policies listing a built-in MFA grant",
      });
      return report("MFA gap audit", "AuditLog.Read.All", "Policy.Read.All");
    }
    case "compliance-overview":
      return deviceReport("Compliance overview", "counts");
    case "tenant-health-report":
      return deviceReport("Tenant health report", "counts");
    case "os-update-posture":
      return deviceReport("OS update posture", "byCompliance");
    case "intune-device-posture-auditor":
      return deviceReport("Intune device posture auditor", "compliance");
    case "conditional-access-explainer":
      add(data, { total: "Conditional Access policies" });
      add(own(data, "byState"), { enabled: "Enabled policies", enabledForReportingButNotEnforced: "Report-only policies", disabled: "Disabled policies" });
      return report("Conditional Access explainer", "Policy.Read.All");
    case "risky-sign-in-triage":
      add(data, { total: "Risky users in the report", triaged: "Users selected for triage" });
      add(own(data, "byRiskLevel"), { high: "High-risk users", medium: "Medium-risk users", low: "Low-risk users" });
      return report("Risky user triage", "IdentityRiskyUser.Read.All");
    case "sign-in-failure-explainer":
      add(data, { total: "Sign-in failures in the sample" });
      add(own(data, "byConditionalAccessStatus"), { failure: "Conditional Access failures", success: "Conditional Access successes", notApplied: "Conditional Access not applied" });
      return report("Sign-in failure explainer", "AuditLog.Read.All");
    case "tenant-change-audit":
      add(data, { total: "Directory events in the sample" });
      add(own(data, "byResult"), { failure: "Failed directory events", success: "Successful directory events" });
      return report("Tenant change audit", "AuditLog.Read.All", "Directory.Read.All");
    case "user-license-overview":
      add(data, { total: "Reported users" });
      add(own(data, "byAccountEnabled"), { true: "Enabled accounts", false: "Disabled accounts" });
      add(own(data, "byUserType"), { Member: "Members", Guest: "Guests" });
      return report("User license overview", "User.Read.All");
    case "dormant-app-registrations":
      add(data, { total: "App registrations in the report" });
      add(own(data, "byAudience"), { AzureADMyOrg: "Single-tenant apps", AzureADMultipleOrgs: "Multitenant work or school apps",
        AzureADandPersonalMicrosoftAccount: "Work, school and personal account apps", PersonalMicrosoftAccount: "Personal account apps" });
      return report("Dormant app registrations", "Application.Read.All");
    case "secure-score-prioritizer":
      add(data, { total: "Secure Score control profiles" });
      add(own(data, "byCategory"), { Identity: "Identity controls", Device: "Device controls", Data: "Data controls", Apps: "App controls" });
      return report("Secure Score prioritizer", "SecurityEvents.Read.All");
    case "intune-rbac-auditor":
      if (own(data, "kind") !== "intune-rbac-audit" || own(data, "version") !== 1) return;
      add(own(data, "summary"), { serverWipePrincipals: "Principals with server wipe access", criticalPaths: "Critical paths", coverageGaps: "Coverage gaps" });
      return report("Intune RBAC audit", "DeviceManagementManagedDevices.Read.All", "DeviceManagementRBAC.Read.All",
        "DeviceManagementScripts.Read.All", "DeviceManagementApps.Read.All", "RoleManagement.Read.Directory",
        "User.Read.All", "AuditLog.Read.All", "DeviceManagementConfiguration.Read.All", "GroupMember.Read.All", "Application.Read.All");
  }
}
