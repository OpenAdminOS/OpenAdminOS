import type { RunRecord } from "@openadminos/agent-sdk";
import { describe, expect, it } from "vitest";
import registry from "../../../../agents/index.json";
import { runMetrics } from "./run-metrics";

const at = "2026-12-28T11:00:00Z";
const mfa = {
  overview: [{ reported: 35, capable: 7, notCapable: 28, capabilityUnknown: 0 }],
  gapBreakdown: [{ notRegistered: 28, registeredButNotCapable: 0, registrationUnknown: 0, admins: 3, guests: 3 }],
  policyOverview: [{ policies: 3, enabled: 1, reportOnly: 2, disabled: 0, mfaStrengthsAllStates: 0, alternativeGrantsAllStates: 0 }],
  policiesWithBuiltInMfa: [{ enabled: 0, reportOnly: 0, disabled: 0 }],
};
function run(patch: Partial<RunRecord> = {}): RunRecord {
  return {
    id: "private-run", agentSlug: "mfa-gap-audit", tenantId: "private-tenant", status: "completed",
    queuedAt: at, finishedAt: at, steps: [], summary: "private model text",
    logs: [{ id: "log", runId: "private-run", level: "info", timestamp: at, message: "private log" }],
    result: mfa, ...patch,
  };
}

describe("Counts available to Ask about this result", () => {
  it("keeps all 18 MFA counts including zeroes, with no report prose, IDs or unrecognized fields", () => {
    const metrics = runMetrics(run({ result: {
      ...mfa,
      overview: [{ ...mfa.overview[0], "private@example.test": 42, id: "private-id", label: "private" }],
      usersWithoutUsableMfa: [{ id: "private-user", isAdmin: true }],
      mfaGrantPolicies: [{ id: "private-policy" }], llmSummary: "private recommendation",
    } }));
    expect(metrics?.title).toBe("MFA gap audit");
    expect(metrics?.fields.map(field => field.key)).toEqual(Array.from({ length: 18 }, (_, i) => "r" + i));
    expect(metrics?.fields.map(field => field.value)).toEqual([35, 7, 28, 0, 28, 0, 0, 3, 3, 3, 1, 2, 0, 0, 0, 0, 0, 0]);
    expect(metrics?.fields.slice(7, 9)).toEqual([
      { key: "r7", label: "Admins without usable MFA", value: 3 },
      { key: "r8", label: "Guests without usable MFA", value: 3 },
    ]);
    expect(JSON.stringify(metrics)).not.toContain("private");
  });

  it("uses only a validated day count to describe the saved inventory threshold", () => {
    const label = (staleSyncDays: unknown) => runMetrics(run({ agentSlug: "compliance-overview",
      result: { thresholds: { staleSyncDays }, staleInventoryCount: 2 } }))?.fields[0]?.label;
    expect(label("30")).toBe("Stale inventory records (last sync at least 30 days ago)");
    expect(label("private")).toBe("Stale inventory records (configured threshold)");
    expect(label(0)).toBe("Stale inventory records (last sync at least 0 days ago)");
    expect(label("0")).toBe(label(0));
    expect(label(-1)).toBe(label(undefined));
  });

  it("ignores malformed or inherited counts and keeps later selections stable", () => {
    const metrics = runMetrics(run({ result: {
      overview: [{ reported: 35 }, { reported: 16 }],
      gapBreakdown: [Object.assign(Object.create({ admins: 3 }), { guests: "0" })],
      policyOverview: { enabled: 2 },
      policiesWithBuiltInMfa: [{ enabled: "1e2", reportOnly: "23", disabled: "private" }],
    } }));
    expect(metrics?.fields).toEqual([
      { key: "r8", label: "Guests without usable MFA", value: 0 },
      { key: "r16", label: "Report-only policies listing a built-in MFA grant", value: 23 },
    ]);
    for (const reported of [null, true, undefined, "", "-1", "01", " 5", "0.5", [5], { count: 5 }, -2, 1.5, NaN, Infinity, "9007199254740992"]) {
      expect(runMetrics(run({ result: { overview: [{ reported }] } }))).toBeUndefined();
    }
  });

  it("excludes writes, other sources, unknown agent types and reports without a recognized schema", () => {
    const invalid: Partial<RunRecord>[] = [
      { status: "failed" }, { status: "running" }, { dryRun: true }, { origin: "external-proposal" },
      { confirmedAt: at }, { plan: { summary: "Apply", confirmationPhrase: "APPLY", actions: [] } },
      { briefSource: { mode: "write", homeAccountId: "private" } },
      { office: { missionId: "m", personaId: "p", step: 0 } },
      { executedOn: { kind: "sandbox", name: "Lab", model: "model", sandboxId: "s", organizationId: "org" } },
      { attestedBy: { sandboxId: "s", pairingKeyFingerprint: "fixture", checkpointSeq: 1, verifiedAt: at } },
      { agentSlug: "custom-agent" }, { agentSlug: "team-evidence-review" }, { agentSlug: "find-inactive-devices" },
      { agentSlug: "intune-rbac-auditor", result: { kind: "intune-rbac-audit", version: 2, summary: { criticalPaths: 1 } } },
      { result: undefined }, { result: { usersWithoutUsableMfa: [{ id: "private" }] } },
    ];
    for (const patch of invalid) expect(runMetrics(run(patch))).toBeUndefined();
  });

  // Only the test reads registry metadata. No registry label or arbitrary
  // report key should become part of a prompt.
  const examples: [string, unknown][] = [
    ["mfa-gap-audit", { overview: [{ reported: 1 }] }],
    ["compliance-overview", { counts: { noncompliant: 1 } }],
    ["tenant-health-report", { counts: { inGracePeriod: 1 } }],
    ["os-update-posture", { byCompliance: { unknown: 1 } }],
    ["intune-device-posture-auditor", { staleSync: { days30: 1, oldest: [{ name: "private" }] } }],
    ["conditional-access-explainer", { byState: { enabledForReportingButNotEnforced: 1 } }],
    ["risky-sign-in-triage", { byRiskLevel: { high: 1 } }],
    ["sign-in-failure-explainer", { byConditionalAccessStatus: { failure: 1 }, byUser: { private: 4 } }],
    ["tenant-change-audit", { byResult: { success: 1 }, byActor: { private: 1 } }],
    ["user-license-overview", { byAccountEnabled: { true: 1 } }],
    ["dormant-app-registrations", { byAudience: { AzureADMyOrg: 1 } }],
    ["secure-score-prioritizer", { byCategory: { Identity: 1 } }],
    ["intune-rbac-auditor", { kind: "intune-rbac-audit", version: 1, summary: { criticalPaths: 1 } }],
  ];
  it.each(examples)("uses only documented counts and the original read scopes for %s", (agentSlug, result) => {
    const agent = registry.agents.find(item => item.slug === agentSlug);
    const metrics = runMetrics(run({ agentSlug, result }));
    expect(agent?.mode).toBe("read");
    expect(metrics?.scopes.slice().sort()).toEqual(agent?.scopes.slice().sort());
    expect(metrics?.fields).toEqual([{ key: expect.stringMatching(/^r\d+$/), label: expect.any(String), value: 1 }]);
    expect(JSON.stringify(metrics)).not.toContain("private");
  });
});
