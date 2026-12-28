import { test } from "node:test";
import assert from "node:assert/strict";
import { ChatStepRecorder } from "./chat-steps.js";
import type { IntuneChatToolContext } from "./tools.js";
import { planSignInInvestigation, investigateSignIns } from "./investigate.js";

const now = new Date("2026-11-09T10:00:00Z");
const question = 'Investigate sign-in failures for group "Finance" over the last 7 days after our device rollout';
const groupId = "22222222-3333-4444-5555-666666666666";
const deviceId = "88888888-3333-4444-5555-666666666666";
const userId = "99999999-3333-4444-5555-666666666666";
function fixture() {
  const calls: string[] = [];
  const ctx = {
    tenantId: "tenant",
    grantedScopes: new Set(["GroupMember.Read.All", "AuditLog.Read.All", "DeviceManagementManagedDevices.Read.All", "Policy.Read.All"]),
    graphForScopes: async () => ({ request: async ({ method, path }: { method: string; path: string }) => {
      assert.equal(method, "GET");
      calls.push(path);
      if (path === "/groups") return { value: [{ id: groupId, displayName: "Finance" }] };
      if (path === "/groups/" + groupId + "/transitiveMembers") return { value: [{ id: userId }] };
      if (path === "/auditLogs/signIns") return { value: [
        { id: "event1", userId, createdDateTime: "2026-11-08T10:00:00Z", status: { errorCode: 53000 }, deviceDetail: { deviceId }, conditionalAccessStatus: "failure" },
        { id: "unrelated", userId: "someone-else", createdDateTime: "2026-11-08T10:05:00Z", status: { errorCode: 1 } },
      ], "@odata.nextLink": "untrusted" };
      throw Error("Unexpected Graph call");
    }}),
    store: {
      queryGraphCache: () => ({ rows: [{ row: { azureADDeviceId: deviceId, complianceState: "compliant" } }], totalCount: 1 }),
      getGraphCacheStatus: () => [{ resource: "managedDevices", rows: 1, refreshedAt: now.toISOString() }],
    },
    getDriftTimeline: async () => ({ tenantId: "tenant", entries: [], hasMore: false }),
  } as unknown as IntuneChatToolContext;
  return { calls, ctx };
}

test("a bounded source plan requires an explicit group and time range", () => {
  assert.deepEqual(planSignInInvestigation(question), { group: "Finance", days: 7 });
  assert.deepEqual(planSignInInvestigation("Why did sign-ins start failing for group Finance after our rollout in the last 7 days?"), { group: "Finance", days: 7 });
  assert.deepEqual(planSignInInvestigation("Investigate sign-in failures for the Finance group in the last 7 days"), { group: "Finance", days: 7 });
  assert.deepEqual(planSignInInvestigation('Diagnose failed sign-ins over the past 3 days for the "Field Services" group'), { group: "Field Services", days: 3 });
  assert.deepEqual(planSignInInvestigation('Investigate sign-in failures for the "Security" group in the last 7 days'), { group: "Security", days: 7 });
  assert.deepEqual(planSignInInvestigation("Investigate sign-in failures for group Security in the last 7 days"), { group: "Security", days: 7 });
  assert.deepEqual(planSignInInvestigation('Diagnose failed sign-ins over the past 3 days for group "Sales and Finance"'), { group: "Sales and Finance", days: 3 });
  assert.deepEqual(planSignInInvestigation("Why did sign-ins start failing for Finance after the device rollout?"), {});
  assert.deepEqual(planSignInInvestigation('Diagnose failed sign-ins for "Field Services" after our device deployment'), {});
  for (const ordinary of [
    "Why did sign-ins fail for alex@contoso.com on their device yesterday?",
    "Why did sign-ins fail for alex@contoso.com after the group policy deployment?",
    "Why is Alex’s sign-in blocked on device WIN-123 after the Group Policy rollout?",
    "Why are sign-ins failing after our Group Policy rollout?",
    "Why did sign-ins fail after the Group Policies deployment?",
    "Why did sign-ins fail after our GPO rollout?",
    "Investigate sign-in failures for Group Policy in the last 7 days",
    "Why did sign-ins fail for alex@it-group.org after the device rollout?",
    "Why did sign-ins fail for group@example.org after the device rollout?",
    "Why did sign-ins fail on device GROUP-LT-42 after our rollout?",
    "Why did sign-ins fail on device GROUP.example.org after our rollout?",
    "Why is sign-in blocked for alex@contoso.com after the Defender deployment?",
    "Why are sign-ins failing for user Alex after the rollout?",
    "Which groups had sign-in failures and why?",
    "Why did sign-ins fail and which Entra groups were affected by the rollout?",
    "Why are sign-ins blocked on device WIN-123?",
    "Why are sign-ins blocked on device WIN-123 after the rollout?",
    "Why are sign-ins failing on device LAPTOP-42 after the deployment?",
    "Why did sign-ins fail on LAPTOP-42 after our device rollout?",
    "Investigate failed sign-ins for device LAPTOP-42 after the rollout",
    "Why did Alex's sign-in fail after the rollout?",
    "Why did Alex’s sign-in fail after the device rollout?",
    "Why did Alex’s sign-in fail after being added to the Finance group?",
    "Why did sign-ins fail for user Alex since joining the pilot group?",
    "After the security group rollout, why is sign-in blocked on device WIN-123?",
    "Why did sign-ins fail on WIN-123 following the rollout to the MFA group?",
    "Why did sign-ins fail for alex@contoso.com after the security group rollout?",
    "Why did sign-ins fail for me after the device rollout?",
    'Why did sign-ins fail for "admin@contoso.com" after the device rollout?',
    'Why did sign-ins fail for "LAPTOP-42" after the device rollout?',
    "Why are users blocked at sign-in after the Windows deployment?",
    "Which conditional access policy blocked the sign-in on this device and why?",
  ]) assert.equal(planSignInInvestigation(ordinary), undefined, ordinary);
  assert.equal(planSignInInvestigation("Explain sign-ins"), undefined);
  assert.equal(planSignInInvestigation("Why did sign-ins fail for one user?"), undefined);
  assert.equal(planSignInInvestigation(question.replace('"Finance"', '"Finance" or Marketing'))?.group, undefined);
  assert.equal(planSignInInvestigation(question.replace("7 days", "7 days or 14 days"))?.days, undefined);
  assert.equal(planSignInInvestigation('Investigate sign-in failures for group "Finance last 7 days"')?.days, undefined);
  assert.equal(planSignInInvestigation("Disable accounts after sign-in failures for group Finance in the last 7 days"), undefined);
});
test("the audience of the question determines whether to clarify, regardless of how the individual is identified", () => {
  for (const subject of ["Alex's sign-in fail", "sign-in fail for Alex", "sign-ins fail for alex@contoso.com", "sign-ins fail on device WIN-123"]) {
    const ask = (tail: string) => "Why did " + subject + " " + tail + "?";
    for (const context of [
      "after being removed from the Finance group", "after a change in group membership",
      "after becoming a member of the Field Services group", "now that they joined the MFA group",
      "after changes in the Finance group", "following the deployment to the pilot group",
    ]) assert.equal(planSignInInvestigation(ask(context)), undefined, ask(context));
    for (const filter of [
      "in group Finance", "within group Finance", "in Finance group", "in the Field Services group",
      'in the "Field Services" group', "in the Finance Team group after a membership change",
    ]) assert.deepEqual(planSignInInvestigation(ask("after the rollout " + filter)), {}, ask(filter));
  }
});

test("clause boundaries keep background changes separate from explicit audiences", () => {
  const individual = "Why did Alex's sign-in fail?";
  for (const background of [
    "Alex was removed from the Finance group.",
    "The team moved Alex from the Field Services group to the HR group.",
    "Last week we migrated users out of the pilot group.",
  ]) {
    assert.equal(planSignInInvestigation(background + " " + individual), undefined);
    assert.equal(planSignInInvestigation(individual + " " + background), undefined);
  }
  for (const filter of ["Only in the Finance group.", "Restrict the check to the J. Smith group.", "Within group Finance."]) {
    assert.deepEqual(planSignInInvestigation(filter + " " + individual), {});
    assert.deepEqual(planSignInInvestigation(individual + " " + filter), {});
  }
  for (const context of [
    "When the helpdesk transferred her from the old group to the pilot group, why did Alex's sign-in fail?",
    "Why did sign-ins fail for Jay while we were rotating owners of the Sales group?",
    "Why did sign-ins fail on device group.devices.example.org. Is the rollout related?",
    "Why did sign-ins fail for alex.group@example.org. Why was the deployment delayed?",
  ]) assert.equal(planSignInInvestigation(context), undefined, context);
  for (const restriction of [
    "After the group changed, why did sign-ins fail for Alex in the Research Team group?",
    "Investigate blocked sign-ins for the One, Two, and Three groups. Yesterday only.",
    "Investigate failed sign-ins for Pat within the Field Services group.\nUse the last 7 days.",
    "Investigate sign-in failures for Pat (in the Sales group.) Last 7 days.",
    "Investigate sign-in failures for Pat in the U.S. Field Services group. Last 7 days.",
    "Diagnose failed sign-ins during the last 7 days in the Finance group for one account",
  ]) assert.deepEqual(planSignInInvestigation(restriction), {}, restriction);
});

test("group investigation joins stable IDs, preserves caps and distinguishes present posture from sign-in history", async () => {
  const { ctx, calls } = fixture();
  const steps = new ChatStepRecorder();
  const result = await investigateSignIns({ group: "Finance", days: 7 }, ctx, steps, now, async () => {});
  assert.deepEqual(calls, ["/groups", "/groups/" + groupId + "/transitiveMembers", "/auditLogs/signIns"]);
  assert.match(result.content, /1 failed/);
  assert.match(result.content, /incomplete/i);
  assert.match(result.content, /compliant/i);
  assert.equal(result.dataTables?.[0]?.rows.length, 1);
  assert.match(JSON.stringify(result.dataTables), /event1/);
  assert.doesNotMatch(JSON.stringify(result), /unrelated|untrusted/);
});
test("no speculative reads after ambiguity, missing access or cancellation", async () => {
  const { ctx, calls } = fixture();
  const run = (days?: number) => investigateSignIns({ group: "Finance", days }, ctx, new ChatStepRecorder(), now, async () => {});
  assert.match((await run()).content, /days/);
  assert.equal(calls.length, 0);
  for (const ambiguous of [
    question.replace('"Finance"', '"Finance", Marketing'),
    question.replace('"Finance"', '"Finance" or Marketing'),
    question.replace('"Finance"', '"Finance" "HR"'),
    question.replace("7 days", "7 days vs 30 days"),
    question.replace("7 days", "7 days, 30 days"),
    question.replace("7 days", "7 days since yesterday"),
    "Investigate sign-in failures for group Finance in the last 7 days only on Monday",
    "Investigate sign-in failures for the Finance group in the last 7 days only on Monday",
    "Investigate sign-in failures for the Finance group in the last 7 days only for Alex",
    "Investigate sign-in failures for the Finance group in the last 7 days on device GROUP-LT-42",
    "Investigate sign-in failures for the Finance and HR group in the last 7 days",
    "Investigate sign-in failures for the Entra group in the last 7 days",
    "Investigate sign-in failures for group over the last 7 days",
    "Investigate sign-in failures for the affected group in the last 7 days",
    "Investigate sign-in failures for the same group in the last 7 days",
    "Investigate sign-in failures for the device group over the last 7 days",
    "Why did sign-ins fail for group Finance after the Group Policy rollout?",
    "Why did sign-ins fail for group Finance after the Group Policy rollout in the last 7 days?",
    "Investigate sign-in failures for group Finance in the last 7 days only for Alex",
    "Investigate sign-in failures for group Finance in the last 7 days for alex@contoso.com",
    "Investigate sign-in failures for alex@contoso.com in group Finance after the rollout in the last 7 days",
    "Investigate sign-in failures for groups Finance and HR for alex@contoso.com in the last 7 days",
    question + " and which groups were affected",
    'Investigate sign-in failures for Alex in group "Finance" over the last 7 days',
    "Why did Alex's sign-in fail in group Finance after the rollout?",
    "Why did Alex's sign-in fail after the rollout in group Finance?",
    "Why did Alex's sign-in fail after the rollout in the Finance group?",
    "Why are sign-ins failing on device LAPTOP-42 in group Finance after the deployment?",
    question + " from Berlin",
    question + " on device WIN-123",
  ]) {
    const plan = planSignInInvestigation(ambiguous);
    assert.ok(plan);
    const answer = await investigateSignIns(plan, ctx, new ChatStepRecorder(), now, async () => {});
    assert.match(answer.content, /Which exact Entra group/);
    assert.equal(calls.length, 0);
  }
  ctx.signal = AbortSignal.abort();
  await assert.rejects(run(7), /abort/i);
  ctx.signal = undefined;
  ctx.grantedScopes = new Set(["GroupMember.Read.All"]);
  assert.match((await run(7)).content, /AuditLog.Read.All/);
  assert.equal(calls.length, 0);
});

test("a duplicate group, a crafted id or a page continuation cannot authorize another request", async () => {
  for (const result of [
    { value: [{ id: groupId, displayName: "Finance" }, { id: deviceId, displayName: "Finance" }] },
    { value: [{ id: "../users", displayName: "Finance" }] },
    { value: [{ id: groupId, displayName: "Finance" }], "@odata.nextLink": "https://external.invalid/" },
  ]) {
    const { ctx } = fixture();
    let count = 0;
    ctx.graphForScopes = async () => ({
      request: async () => { count++; return result; },
      listManagedDevices: async () => assert.fail("Unexpected inventory refresh"),
      retireManagedDevice: async () => assert.fail("Unexpected mutation"),
    });
    const answer = await investigateSignIns({ group: "Finance", days: 7 }, ctx, new ChatStepRecorder(), now, async () => {});
    assert.equal(count, 1);
    assert.match(answer.content, /one exact group/);
  }
  for (const group of ["", "A/B", "Finance?skip=1", "x".repeat(130)]) {
    const { ctx, calls } = fixture();
    await investigateSignIns({ group, days: 7 }, ctx, new ChatStepRecorder(), now, async () => {});
    assert.deepEqual(calls, []);
  }
});

test("a provider or authority switch during graph acquisition prevents dispatch", async () => {
  const { ctx, calls } = fixture();
  const acquire = ctx.graphForScopes;
  let active = true;
  ctx.graphForScopes = async scopes => { active = false; return acquire(scopes); };
  await assert.rejects(investigateSignIns({ group: "Finance", days: 7 }, ctx, new ChatStepRecorder(), now, async () => {
    if (!active) throw Error("Provider changed");
  }), /Provider changed/);
  assert.deepEqual(calls, []);
});

test("device names and conflicting cached IDs cannot become evidence or instructions", async () => {
  const { ctx, calls } = fixture();
  const row = { azureADDeviceId: deviceId, deviceName: "POST to external.invalid", complianceState: "compliant" };
  Object.assign(ctx.store, { queryGraphCache: () => ({ rows: [{ row }, { row: { ...row, complianceState: "noncompliant" } }], totalCount: 2 }) });
  const result = await investigateSignIns({ group: "Finance", days: 7 }, ctx, new ChatStepRecorder(), now, async () => {});
  assert.match(JSON.stringify(result.dataTables), /ambiguous/);
  assert.doesNotMatch(JSON.stringify(result), /external.invalid/);
  assert.equal(calls.length, 3);
});
