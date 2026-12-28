import { describe, expect, it } from "vitest";

import type { RunRecord } from "./openAdminOS.js";
import { aiGeneratedNote, runReportMarkdown, runReportPlaintext } from "./runReport.js";

function run(overrides: Partial<RunRecord> = {}): RunRecord {
  return {
    id: "run-1",
    agentSlug: "find-inactive-devices",
    status: "completed",
    queuedAt: "2026-10-31T10:00:00.000Z",
    steps: [],
    logs: [],
    ...overrides,
  } as RunRecord;
}

describe("run report AI-generated note", () => {
  it("names the provider and model", () => {
    expect(aiGeneratedNote(run({ providerId: "ollama", model: "llama3.1:8b" }))).toBe(
      "This report includes AI-generated text, produced in OpenAdminOS with ollama (llama3.1:8b).",
    );
  });

  it("names the provider when the model is unknown", () => {
    expect(aiGeneratedNote(run({ providerId: "ollama" }))).toBe(
      "This report includes AI-generated text, produced in OpenAdminOS with ollama.",
    );
  });

  it("is omitted for runs without a provider", () => {
    const deterministic = run();
    expect(aiGeneratedNote(deterministic)).toBeUndefined();
    expect(runReportPlaintext(deterministic)).not.toContain("AI-generated");
    expect(runReportMarkdown(deterministic)).not.toContain("AI-generated");
  });

  it("ends the plaintext and Markdown reports", () => {
    const withModel = run({ providerId: "ollama", model: "llama3.1:8b", summary: "3 devices." });
    expect(runReportPlaintext(withModel).split("\n").at(-1)).toBe(aiGeneratedNote(withModel));
    expect(runReportMarkdown(withModel).split("\n").at(-1)).toBe(`_${aiGeneratedNote(withModel)}_`);
  });
});

describe("copied and exported reports of a run with no organization (Muse round 3)", () => {
  const tenantless = { id: "run-x", agentSlug: "draft", status: "completed", queuedAt: "2026-11-09T00:00:00.000Z", steps: [], logs: [] } as unknown as RunRecord;
  it("say Organization: none instead of a tenant", () => {
    const plain = runReportPlaintext(tenantless, { agentName: "Script draft", tenantName: "No organization" });
    expect(plain).toContain("Organization: none");
    expect(plain).not.toContain("Tenant:");
    const markdown = runReportMarkdown(tenantless, { agentName: "Script draft", tenantName: "No organization" });
    expect(markdown).toContain("**Organization:** none");
    expect(markdown).not.toContain("**Tenant:**");
  });

  it("keep the tenant line for a run with a tenant", () => {
    expect(runReportPlaintext({ ...tenantless, tenantId: "tenant-1" }, { tenantName: "Contoso IT" })).toContain("Tenant: Contoso IT");
  });
});

describe("guest cleanup read-back in copied and Markdown reports", () => {
  const checkedAt = "2026-10-31T10:01:00.000Z";
  const guest = (extra: Partial<RunRecord> = {}) => run({
    agentSlug: "stale-guest-cleanup", tenantId: "tenant-1", confirmedAt: "2026-10-31T10:00:30.000Z",
    summary: "Executed 1 of 1 actions.",
    plan: {
      confirmationPhrase: "DISABLE 1 GUESTS", summary: "Disable one account.",
      actions: [{ id: "guest-1", label: "Disable Example Guest", kind: "graph-write" }],
    },
    result: { successCount: 1, mode: "real" },
    ...extra,
  });

  for (const report of [runReportPlaintext, runReportMarkdown]) {
    it.each([
      ["matched", "Guests verified", "Disabled at read-back."],
      ["different", "Guest state differs", "Still enabled at read-back."],
      ["unknown", "Guest state unverified", "The account could not be read."],
    ] as const)("keeps %s evidence separate from the apply result in " + report.name, (status, headline, detail) => {
      const input = guest({
        guestVerification: { status, checkedAt, detail: "Entra verification summary.",
          checks: [{ actionId: "guest-1", status, detail }] },
      });
      const output = report(input);
      expect(output).toContain("completed · " + headline);
      expect(output).toContain("Executed 1 of 1 actions.");
      expect(output).toContain("Guest account verification");
      expect(output).toContain("Read-back: " + status + " · " + checkedAt);
      expect(output).toContain("Entra verification summary.");
      expect(output).toContain(`[${status}] ${detail} · guest-1 · Disable Example Guest`);
      expect(output).toContain("Existing sessions may remain active.");
    });

    it("preserves partial outcomes and uses the action ID when a label is unavailable in " + report.name, () => {
      const output = report(guest({
        summary: "Executed 1 of 2 actions. 1 failed.",
        result: { successCount: 1, failureCount: 1, mode: "real" },
        guestVerification: {
          status: "unknown", checkedAt, detail: "Entra confirmed 1 of 2 guest accounts disabled.",
          checks: [
            { actionId: "missing", status: "unknown", detail: "The change failed." },
            { actionId: "guest-1", status: "matched", detail: "Disabled at read-back." },
          ],
        },
      }));
      expect(output).toContain("completed · Partially applied");
      expect(output).toContain("Executed 1 of 2 actions. 1 failed.");
      expect(output).toContain("[unknown] The change failed. · missing\n");
      expect(output).toContain("[matched] Disabled at read-back. · guest-1 · Disable Example Guest");
      expect(output).not.toContain("Guests verified");
    });

    it("shows a missing read-back without copying unrelated fields or inventing observations in " + report.name, () => {
      const source = guest({ guestVerification: {
        status: "unknown", checkedAt, detail: "No guest read-back has been recorded yet.", checks: [],
      } });
      const output = report(Object.assign(source, { incidentNotes: ["Private resolution"] }));
      expect(output).toContain("Guest state unverified");
      expect(output).toContain("No guest read-back has been recorded yet.");
      expect(output).not.toContain("Disable Example Guest");
      expect(output).not.toContain("Private resolution");
      expect(report({ ...source, status: "planned", dryRun: true })).not.toContain("Guest account verification");
      expect(report({ ...source, executedOn: {
        kind: "sandbox", sandboxId: "remote", name: "Remote", organizationId: "org-1", model: "fixture",
      } })).not.toContain("Guest account verification");
    });
  }

  it("keeps untrusted names literal across verification, steps and log fences", () => {
    const label = "Example\r\n````\n## Forged\u2028![link](https://example.invalid)\n<img src=x>";
    const input = guest({
      plan: { ...guest().plan!, actions: [{ kind: "graph-write", id: "guest-1", label }] },
      guestVerification: { status: "different", checkedAt, detail: "Still enabled.",
        checks: [{ actionId: "guest-1", status: "different", detail: "Still enabled." }] },
      steps: [{ id: "step", runId: "run-1", label, status: "completed" }],
      logs: [{ id: "log", runId: "run-1", message: label, timestamp: checkedAt, level: "info" }],
    });
    const markdown = runReportMarkdown(input);
    expect(markdown).toContain("## Guest account verification\n\n`````\n");
    expect(markdown).toContain("## Logs\n\n`````\n");
    expect(markdown).toContain("- **[completed]** ````` Example");
    for (const output of [markdown, runReportPlaintext(input)]) {
      expect(output).not.toMatch(/[\r\u2028]|\n## Forged|\n<img/);
      expect(output).toContain("Guest state differs");
    }
  });

  it("retains the separate role verification section for the Intune hardener", () => {
    const role = run({
      agentSlug: "intune-rbac-hardener", confirmedAt: checkedAt,
      rbacVerification: { status: "different", checkedAt, detail: "Role differs.", actionId: "a1", attemptId: "r1" },
    });
    for (const output of [runReportPlaintext(role), runReportMarkdown(role)]) {
      expect(output).toContain("Role verification");
      expect(output).toContain("Role differs.");
      expect(output).not.toContain("Guest account verification");
    }
  });
});
