import assert from "node:assert/strict";
import { it } from "node:test";
import type { AgentSummary, RunRecord, TenantRecord } from "@openadminos/agent-sdk";
import { chatRunStatus } from "../src/shared/chat-runs.js";
import {
  evaluateRunDeliveryRule, formatTeamsDeliveryMessage, formatWhatsAppDeliveryMessage,
  formatOutlookDeliveryMessage, formatChatDeliveryMessage, formatPlainDeliveryMessage, formatDeliveryEmailSubject,
} from "./run-delivery-format.js";
import { notificationBodyForRun, runNotificationTitle, shouldNotifyScheduledRun } from "./run-outcome.js";

const time = "2026-10-31T12:00:00Z";
const applied: RunRecord = {
  id: "apply", agentSlug: "test", status: "completed", trigger: "schedule",
  queuedAt: time, confirmedAt: time, steps: [], logs: [],
};
const failureOnly = { notifyOnSuccess: false, notifyOnFailure: true, notifyOnChangeOnly: true };
const successOnly = { notifyOnSuccess: true, notifyOnFailure: false };

for (const [label, result] of [
  ["Completed", { successCount: 2 }],
  ["Failed", { failureCount: 2 }],
  ["Partially applied", { successCount: 1, failureCount: 1 }],
  ["Partially applied", { completed: [{}], pendingApproval: [{}] }],
  ["Outcome unknown", { unknownCount: 1 }],
  ["Pending", { pendingApprovalCount: 1 }],
] as const) {
  it(`reports and routes a completed write with outcome ${label} (${Object.keys(result).join(", ")})`, () => {
    const run = { ...applied, result };
    const agent = { name: "Test" } as AgentSummary;
    const tenant = { displayName: "Test tenant" } as TenantRecord;
    const failure = label !== "Completed";
    assert.equal(chatRunStatus(run), label);
    assert.equal(runNotificationTitle(run), `Scheduled agent run ${label.toLowerCase()}`);
    assert.equal(notificationBodyForRun(run), `test · ${label.toLowerCase()}`);
    for (const format of [formatTeamsDeliveryMessage, formatWhatsAppDeliveryMessage, formatOutlookDeliveryMessage, formatChatDeliveryMessage, formatPlainDeliveryMessage]) {
      assert.ok(format(run, agent, tenant).includes(label), format.name);
    }
    assert.equal(formatDeliveryEmailSubject(run, agent), `OpenAdminOS: Test ${label.toLowerCase()}`);
    for (const rule of [failureOnly, successOnly]) {
      const expected = failure ? rule.notifyOnFailure : rule.notifyOnSuccess;
      assert.equal(shouldNotifyScheduledRun(run, rule), expected);
      assert.equal(evaluateRunDeliveryRule(run, rule, "Teams").shouldSend, expected);
      assert.equal(evaluateRunDeliveryRule({ ...run, trigger: "manual" }, rule, "Slack").shouldSend, expected);
    }
    const unchanged = { ...run, changeState: "unchanged" as const };
    assert.equal(shouldNotifyScheduledRun(unchanged, failureOnly), failure);
    assert.equal(evaluateRunDeliveryRule(unchanged, failureOnly, "Teams").shouldSend, failure);
    if (failure) assert.ok(notificationBodyForRun(unchanged).includes(label.toLowerCase()));
    assert.equal(evaluateRunDeliveryRule({ ...run, dryRun: true }, failureOnly, "Teams").shouldSend, false);
  });
}

it("does not interpret read results as writes or send unchanged successes with a change-only rule", () => {
  const read = { ...applied, confirmedAt: undefined, result: { failureCount: 3, unknown: [{}] } };
  assert.equal(shouldNotifyScheduledRun(read, failureOnly), false);
  assert.equal(evaluateRunDeliveryRule(read, successOnly, "Teams").shouldSend, true);
  const unchanged = { ...read, changeState: "unchanged" as const };
  const changeOnly = { ...successOnly, notifyOnChangeOnly: true };
  assert.equal(shouldNotifyScheduledRun(unchanged, changeOnly), false);
  assert.equal(evaluateRunDeliveryRule(unchanged, changeOnly, "Teams").shouldSend, false);
});
