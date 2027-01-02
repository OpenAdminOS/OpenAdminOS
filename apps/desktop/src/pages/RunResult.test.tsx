import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Routes, Route, useLocation } from "react-router";

import { buildPlan } from "../../../../agents/intune-rbac-hardener/plan.mjs";
import { contosoHardenerEvidence, contosoHardenerSettings } from "../../../../packages/qa-graph/fixtures/intune-rbac-hardener-contoso.mjs";

import { RERUN_COPY } from "../copy";
import RunResult from "./RunResult";
import Agents from "./Agents";
import {
  createAwaitingConfirmationRun,
  createMockAgent,
  createMockAppState,
  makeMockBridge,
  mockProviders,
  mockTenant,
  renderRoute,
  renderWithAppState,
} from "../test/test-utils";
import { readPendingIntent } from "../setup/pending-intent";
import { chatDraftKey, chatDraftSlot, readComposerDraft, writeChatDraft } from "../shared/chat-drafts";
import type { RunRecord } from "../shared/openAdminOS";

describe("Ask about a report from Runs", () => {
  const date = "2026-12-01T10:00:00.000Z";
  const conversation = { id: "mfa-chat", title: "MFA gap audit", tenantId: mockTenant.id, createdAt: date, updatedAt: date };
  const slot = chatDraftSlot(conversation.id, mockTenant);
  const preview = {
    conversationId: conversation.id, tenantId: mockTenant.id, runId: "manual-mfa", digest: "a".repeat(64),
    finishedAt: date, thresholds: "", rows: [], total: 2, omitted: 0,
    summary: { title: conversation.title, fields: [
      { key: "r0", label: "Reported accounts", value: 35 }, { key: "r7", label: "Admins without usable MFA", value: 3 },
    ] },
  };
  function show(overrides: Partial<RunRecord> = {}, response = { conversation, preview }) {
    const run: RunRecord = {
      id: preview.runId, tenantId: mockTenant.id, agentSlug: "mfa-gap-audit", status: "completed",
      queuedAt: date, finishedAt: date, logs: [], steps: [], summary: "Private report text",
      briefSource: { mode: "read", homeAccountId: mockTenant.homeAccountId! },
      result: { overview: [{ reported: 35 }], gapBreakdown: [{ admins: 3 }] }, ...overrides,
    };
    const bridge = makeMockBridge({ openRunConversation: vi.fn(async () => response) }, createMockAppState({ runs: [run] }));
    renderWithAppState(<Routes>
      <Route path="/runs/:id" element={<RunResult />} />
      <Route path="/chat/mfa-chat" element={<p>Report conversation</p>} />
    </Routes>, { bridge, route: "/runs/" + run.id });
    return bridge;
  }
  async function ask() {
    await userEvent.setup().click(await screen.findByRole("button", { name: "Ask about this result" }));
  }

  it("reviews an unconfirmed delivery by reference without rerunning the agent", async () => {
    const bridge = show({ steps: [{
      runId: preview.runId, id: "step_delivery_1", label: "Send run report to WhatsApp", status: "failed",
      startedAt: date, finishedAt: date, deliveryIssue: "unconfirmed",
      detail: "Delivery unconfirmed. Check the original destination before resending.",
    }] });
    const issue = within(await screen.findByRole("region", { name: "Report delivery" }));
    expect(issue.getByText(/Delivery unconfirmed/)).toBeInTheDocument();
    await userEvent.setup().click(issue.getByRole("button", { name: "Review resend" }));
    expect(bridge.reviewRunDelivery).toHaveBeenCalledWith(preview.runId, "step_delivery_1");
    expect(bridge.startRun).not.toHaveBeenCalled();
  });

  it("opens the report chat using only references, without sending or rerunning", async () => {
    const bridge = show();
    await ask();
    expect(await screen.findByText("Report conversation")).toBeInTheDocument();
    expect(bridge.openRunConversation).toHaveBeenCalledWith(preview.runId);
    expect(JSON.parse(sessionStorage.getItem(chatDraftKey(slot))!)).toEqual({
      text: "", selection: { runId: preview.runId, digest: preview.digest, rowIds: ["r0", "r7"] },
    });
    expect(bridge.startRun).not.toHaveBeenCalled();
    expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
  });

  it.each([undefined, { runId: preview.runId, digest: preview.digest, rowIds: [] },
    { runId: "other", digest: "b".repeat(64), rowIds: ["r1"] }])("preserves previous drafts and deselections (%j)", async selection => {
    writeChatDraft(slot, "Existing question", selection);
    show();
    await ask();
    expect(await screen.findByText("Report conversation")).toBeInTheDocument();
    expect(readComposerDraft(slot)).toEqual({ text: "Existing question", selection });
    if (selection?.runId !== preview.runId) expect(screen.getByText(/existing draft was kept/)).toBeInTheDocument();
  });

  it("explains how to replace an older report without guessing its account", async () => {
    const bridge = show({ briefSource: undefined });
    await ask();
    expect(await screen.findByText(/Choose Run again/)).toBeInTheDocument();
    expect(bridge.openRunConversation).not.toHaveBeenCalled();
  });

  it("rejects a response for a different organization", async () => {
    show({}, { conversation, preview: { ...preview, tenantId: "other" } });
    await ask();
    expect(await screen.findByText(/Could not verify the conversation/)).toBeInTheDocument();
    expect(screen.queryByText("Report conversation")).toBeNull();
  });

  it.each([{ dryRun: true }, { tenantId: "other" }, { agentSlug: "stale-guest-cleanup" },
    { agentSlug: "find-inactive-devices", result: { buckets: { retire: [], stale: [], warn: [] } } },
  ])("omits unsupported reports (%j)", async change => {
    show(change);
    await screen.findByRole("region", { name: "Run status" });
    expect(screen.queryByRole("button", { name: "Ask about this result" })).toBeNull();
  });
});

describe("RunResult write confirmation", () => {
  it("shows each guest and the full caution before typed confirmation", async () => {
    const user = userEvent.setup();
    const actions = [
      { label: "Disable Alex (alex@example.test)", description: "Check with Alex’s sponsor before disabling this guest." },
      {
        label: "Disable Blake (blake@example.test)",
        description: "Blake has not signed in since the migration began. The account may still be needed for the final review of the tenant configuration. Verify with the project owner before disabling it.",
      },
    ].map((details, index) => ({
      ...details, id: `graph-write:${index}`, kind: "graph-write", severity: "destructive" as const,
      request: { method: "PATCH" as const, path: `/users/guest-${index}`, body: { accountEnabled: false } },
    }));
    const run = createAwaitingConfirmationRun({
      agentSlug: "stale-guest-cleanup",
      plan: { summary: "Disable two guests", confirmationPhrase: "DISABLE 2 GUESTS", actions },
    });
    const bridge = makeMockBridge({}, createMockAppState({ runs: [run] }));
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    for (const action of actions) {
      const label = await screen.findByText(action.label);
      expect(label).not.toHaveClass("truncate");
      const description = within(label.parentElement!).getByText(action.description);
      expect(description).toBeVisible();
      expect(description).not.toHaveClass("truncate");
      expect(description).toHaveClass("[overflow-wrap:anywhere]");
    }
    const apply = screen.getByRole("button", { name: "Apply 2 changes" });
    expect(apply).toBeDisabled();
    await user.type(screen.getByRole("textbox", { name: "Type confirmation phrase" }), "DISABLE 2 GUESTS");
    expect(apply).toBeEnabled();
    expect(bridge.confirmRun).not.toHaveBeenCalled();
  });

  it("keeps a missing pending plan rejectable without offering cancellation or approval", async () => {
    const user = userEvent.setup();
    const run = createAwaitingConfirmationRun({ plan: undefined });
    const bridge = makeMockBridge({}, createMockAppState({ runs: [run] }));
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    await user.click(await screen.findByRole("button", { name: "Reject plan" }));
    expect(bridge.rejectRun).toHaveBeenCalledWith(run.id);
    expect(bridge.cancelRun).not.toHaveBeenCalled();
    expect(bridge.confirmRun).not.toHaveBeenCalled();
  });

  it("shows failed rollback progress as a partial outcome with a review action", async () => {
    const run = createAwaitingConfirmationRun({
      status: "failed", origin: "baseline-rollback", agentSlug: "baseline-rollback",
      confirmedAt: "2026-10-31T12:00:00Z", summary: "Rollback stopped after applying 1 of 2 actions.",
      result: { appliedActions: 1, totalActions: 2, failureCount: 1, unattemptedActions: 0 },
    });
    const bridge = makeMockBridge({}, createMockAppState({ runs: [run] }));
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    const status = await screen.findByRole("region", { name: "Run status" });
    expect(status).toHaveTextContent("Partially applied");
    expect(status).toHaveTextContent("applying 1 of 2 actions");
    expect(screen.getByRole("button", { name: "Mark reviewed" })).toBeEnabled();
  });

  it("acknowledges a partial result locally without changing or confirming the run", async () => {
    const user = userEvent.setup();
    const run = createAwaitingConfirmationRun({ status: "completed", confirmedAt: "2026-10-31T12:00:00Z",
      result: { successCount: 1, failureCount: 1 } });
    let state = createMockAppState({ runs: [run] });
    const markRunReviewed = vi.fn(async () => {
      state = { ...state, runs: [{ ...run, writeReview: { reviewedAt: run.confirmedAt!, homeAccountId: "a", username: "Admin" } }] };
    });
    const bridge = makeMockBridge({ getAppState: vi.fn(async () => state), markRunReviewed }, state);
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    const panel = within(await screen.findByRole("region", { name: "Outcome review" }));
    expect(panel.getByText("Partially applied")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Run status" })).getByText("Partially applied")).toBeInTheDocument();
    await user.click(panel.getByRole("button", { name: "Mark reviewed" }));
    expect(await panel.findByText(/Reviewed on this device/)).toBeInTheDocument();
    expect(panel.getByText("Partially applied")).toBeInTheDocument();
    expect(panel.queryByRole("button")).toBeNull();
    expect(markRunReviewed).toHaveBeenCalledWith(run.id);
    expect(bridge.startRun).not.toHaveBeenCalled();
    expect(bridge.confirmRun).not.toHaveBeenCalled();
    expect(bridge.rejectRun).not.toHaveBeenCalled();
  });

  it("keeps local review in the original active organization", async () => {
    const run = createAwaitingConfirmationRun({ status: "cancelled", confirmedAt: "2026-10-31T12:00:00Z", uncertainWrite: true });
    const bridge = makeMockBridge({}, createMockAppState({ activeTenantId: "other", runs: [run] }));
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    expect(await screen.findByText("Switch to the original organization to mark this run reviewed.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark reviewed" })).toBeNull();
  });

  it("renders the hardener before and after rows and the expiry warning before typed confirmation", async () => {
    const plan = buildPlan(contosoHardenerEvidence(), contosoHardenerSettings);
    const run = createAwaitingConfirmationRun({ agentSlug: "intune-rbac-hardener", plan });
    const bridge = makeMockBridge({}, createMockAppState({ runs: [run] }));
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    expect(await screen.findAllByText("Before")).toHaveLength(2);
    expect(screen.getAllByText("After")).toHaveLength(2);
    expect(screen.getByText(/Approval requests expire after 3 days/)).toBeInTheDocument();
    expect(screen.getByText(/Permissions: ManagedDevices/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apply 2 changes" })).toBeDisabled();
  });

  it("shows a partial hardener outcome with recovery for the failed object", async () => {
    const user = userEvent.setup();
    const run = createAwaitingConfirmationRun({
      agentSlug: "intune-rbac-hardener", status: "completed", plan: undefined,
      result: {
        completed: [{ id: "role", name: "Create Server Operations (No Wipe)" }],
        failed: [{ id: "policy", name: "Require approval for Device actions", error: "Check pending approvals in Intune before retrying." }],
      },
    });
    const openExternal = vi.fn().mockRejectedValue(new Error("Could not open browser"));
    const bridge = makeMockBridge({ openExternal }, createMockAppState({ runs: [run] }));
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    const outcomes = within(await screen.findByRole("region", { name: /Change outcomes/ }));
    expect(outcomes.getByText("Applied")).toBeInTheDocument();
    expect(outcomes.getByText("Failed")).toBeInTheDocument();
    expect(outcomes.getByText("Check pending approvals in Intune before retrying.")).toBeInTheDocument();
    expect(outcomes.getByText("This run was applied before undo was available. Remove its objects in Intune under Tenant administration.")).toBeInTheDocument();
    expect(outcomes.getAllByRole("button")).toHaveLength(1);
    await user.click(outcomes.getByRole("button", { name: "Open Intune admin center" }));
    expect(openExternal).toHaveBeenCalledWith("https://intune.microsoft.com/");
    expect(await screen.findByText("Open the Intune admin center in your browser and choose Tenant administration.")).toBeInTheDocument();
  });

  const undoSourceId = "contoso-original";
  it("keeps ambiguous and accepted creates out of undo and requires deliberate closure", async () => {
    const user = userEvent.setup();
    const run = createAwaitingConfirmationRun({
      agentSlug: "intune-rbac-hardener", status: "completed", plan: undefined,
      rbacVerification: { status: "unknown", attemptId: "attempt", actionId: "server-operations-role",
        detail: "Inspect this request in Intune.", checkedAt: "2026-10-31T12:00:00Z" },
      result: { completed: [], failed: [],
        pending: [{ id: "p", name: "Create policy", detail: "Check pending requests." }],
        unknown: [{ id: "r", name: "Create role", detail: "The response was lost." }],
      },
    });
    const checkRbacVerification = vi.fn().mockResolvedValue(undefined);
    const bridge = makeMockBridge({ checkRbacVerification }, createMockAppState({ runs: [run] }));
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    const outcomes = within(await screen.findByRole("region", { name: "Change outcomes" }));
    expect(outcomes.getByText("Pending completion")).toBeInTheDocument();
    expect(outcomes.getByText("Unknown effect")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark reviewed" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Undo changes" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Check again" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close as unverified" }));
    expect(checkRbacVerification).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Confirm closure" }));
    expect(checkRbacVerification).toHaveBeenCalledWith(run.id, "close");
    expect(bridge.startRun).not.toHaveBeenCalled();
  });

  it("keeps remaining access visible and requests a fresh read of only the original role", async () => {
    const user = userEvent.setup();
    const expected = { objectId: "role-1", displayName: "Example", allowedResourceActions: ["read"], roleScopeTagIds: ["0"] };
    const run = createAwaitingConfirmationRun({
      agentSlug: "intune-rbac-hardener", status: "completed", plan: undefined,
      result: { completed: [{ kind: "role", name: "Example", objectId: "role-1" }], failed: [] },
      rbacVerification: { status: "matched", attemptId: "attempt", actionId: "server-operations-role",
        detail: "Role matches.", checkedAt: "2026-10-31T12:00:00Z", expected,
        observed: { ...expected, assignmentCount: 0 },
        access: { status: "unchanged", detail: "The same server wipe paths remain." },
      },
    });
    const checkRbacVerification = vi.fn().mockRejectedValue(new Error("Switch to the original organization."));
    const bridge = makeMockBridge({ checkRbacVerification }, createMockAppState({ runs: [run] }));
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    expect(await screen.findByText("Role verified")).toBeInTheDocument();
    expect(screen.getByText("The same server wipe paths remain.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Close as unverified" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Check again" }));
    expect(checkRbacVerification).toHaveBeenCalledWith(run.id, "read");
    expect(await screen.findByRole("alert")).toHaveTextContent("Switch to the original organization.");
    expect(bridge.startRun).not.toHaveBeenCalled();
  });
  const skipped = { id: "servers-scope-tag", label: "Servers", reason: "Scope tags can be used by profiles, apps and scripts that undo cannot check. Review its use, then delete it in Intune under Tenant administration, Scope tags." };

  it.each(["tenant-1", "contoso-other"])("opens the run review first for undo in the original organization (%s)", async (activeTenantId) => {
    const run = createAwaitingConfirmationRun({ id: undoSourceId, agentSlug: "intune-rbac-hardener",
      status: "completed", plan: undefined, result: { completed: [
        { id: "contoso-role", objectId: "contoso-role-id", kind: "role", name: "Create Contoso Operators" },
      ], failed: [] } });
    const contoso = createMockAppState().tenants[0]!;
    const bridge = makeMockBridge({}, createMockAppState({
      runs: [run], activeTenantId, installedAgents: [createMockAgent({ slug: run.agentSlug, mode: "write" })],
      chatRunLinks: [{ tenantId: run.tenantId!, conversationId: "chat", runId: run.id, receiptId: "missing",
        agentSlug: run.agentSlug, missingReceipt: true }],
      tenants: [contoso, { ...contoso, id: "contoso-other", displayName: "Contoso Other" }],
    }));
    renderWithAppState(<Routes>
      <Route path="/runs/:id" element={<RunResult />} />
      <Route path="/agents/:slug/confirm" element={<Agents startRunOnOpen />} />
    </Routes>, { route: `/runs/${run.id}`, bridge });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Undo changes" }));
    expect(bridge.startRun).not.toHaveBeenCalled();
    if (activeTenantId === run.tenantId) {
      const review = within(await screen.findByRole("dialog", { name: "Review run" }));
      expect(review.getByText("Contoso IT")).toBeInTheDocument();
      await user.click(review.getByRole("button", { name: "Prepare changes" }));
      await waitFor(() => expect(bridge.startRun).toHaveBeenCalledWith(run.agentSlug, expect.objectContaining({
        undoRunId: run.id, tenantId: run.tenantId, chatRequestId: expect.any(String),
      })));
    } else {
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Undo can only run in Contoso IT, where the original run was applied. Switch to Contoso IT and try again.");
      expect(bridge.startRun).not.toHaveBeenCalled();
    }
  });

  it("starts a separate undo review in Runs when the original conversation was deleted", async () => {
    const user = userEvent.setup();
    const run = createAwaitingConfirmationRun({
      id: undoSourceId, agentSlug: "intune-rbac-hardener", status: "completed", plan: undefined,
      chatSource: { accountId: "account", conversationId: "gone", requestId: "original", fingerprint: "saved" },
      result: { completed: [{ kind: "role", name: "Example", objectId: "role-1" }], failed: [] },
    });
    const bridge = makeMockBridge({}, createMockAppState({
      runs: [run], chatRunLinks: [], installedAgents: [createMockAgent({ slug: run.agentSlug, mode: "write" })],
    }));
    renderWithAppState(<Routes>
      <Route path="/runs/:id" element={<RunResult />} />
      <Route path="/agents/:slug/confirm" element={<Agents startRunOnOpen />} />
    </Routes>, { route: `/runs/${run.id}`, bridge });
    await user.click(await screen.findByRole("button", { name: "Undo changes" }));
    const review = await screen.findByRole("dialog", { name: "Review run" });
    expect(review).toHaveTextContent("Review the removal in Runs.");
    expect(bridge.startRun).not.toHaveBeenCalled();
    await user.click(within(review).getByRole("button", { name: "Prepare changes" }));
    await waitFor(() => expect(bridge.startRun).toHaveBeenCalledOnce());
    const options = vi.mocked(bridge.startRun).mock.calls[0]?.[1];
    expect(options).toMatchObject({ undoRunId: run.id, tenantId: run.tenantId, undoReviewId: expect.stringMatching(/^\d{13}\./) });
    expect(options?.chatRequestId).toBeUndefined();
    expect(options?.source).toBeUndefined();
    expect(bridge.confirmRun).not.toHaveBeenCalled();
  });

  it("shows undo diffs, skipped objects and typed confirmation", async () => {
    const plan = { summary: "2 Intune RBAC objects to delete. 1 skipped.", confirmationPhrase: "DELETE 2 RBAC OBJECTS", skipped: [skipped],
      actions: ([["operationApprovalPolicies", "Contoso Approval"], ["roleDefinitions", "Contoso Operators"]] as const).map(([collection, label]) => ({
        id: label, kind: "graph-write", label: `Delete ${label}`, severity: "destructive" as const, metadata: { before: label, after: "Deleted" },
        request: { method: "DELETE" as const, path: `/deviceManagement/${collection}/contoso-object` },
      })) };
    const run = createAwaitingConfirmationRun({ agentSlug: "intune-rbac-hardener", undoOfRunId: undoSourceId, plan });
    const bridge = makeMockBridge({}, createMockAppState({ runs: [run] }));
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    expect(await screen.findAllByText("Before")).toHaveLength(2);
    expect(screen.getAllByText("Deleted")).toHaveLength(2);
    expect(screen.getByRole("heading", { name: "Skipped" })).toBeInTheDocument();
    expect(screen.getByText(skipped.label).closest("li")).toHaveTextContent(skipped.reason);
    expect(screen.getByText(plan.confirmationPhrase)).toBeInTheDocument();
  });

  it("shows deleted and already removed objects and pending approvals for a completed undo", async () => {
    const run = createAwaitingConfirmationRun({ agentSlug: "intune-rbac-hardener", undoOfRunId: undoSourceId,
      status: "completed", plan: undefined, result: { mode: "undo", completed: [{ id: "contoso-role", name: "Delete Contoso Operators" }],
        alreadyRemoved: [{ id: "contoso-assignment", name: "Delete Contoso Assignment" }],
        pendingApproval: [{ id: "contoso-policy", name: "Delete Contoso Approval" }], skipped: [skipped], failed: [] } });
    const bridge = makeMockBridge({}, createMockAppState({ runs: [run] }));
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    const outcomes = within(await screen.findByRole("region", { name: "Change outcomes" }));
    expect(outcomes.getByText("Deleted")).toBeInTheDocument();
    expect(outcomes.getByText("Already removed")).toBeInTheDocument();
    expect(outcomes.getByText("Pending approval in Intune")).toBeInTheDocument();
    expect(outcomes.getByText("A second admin must approve this removal in Intune. Requests expire after 3 days.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Undo changes" })).not.toBeInTheDocument();
  });

  it("requires danger acknowledgement and the exact phrase, and marks the affected action", async () => {
    const user = userEvent.setup();
    const run = createAwaitingConfirmationRun();
    run.riskAssessment = { status: "complete", flags: [{
      id: "managed-device-destructive", severity: "danger", title: "Destructive managed device action",
      explanation: "Retiring a device can interrupt access.", actionIds: [run.plan!.actions[0]!.id],
    }] };
    const bridge = makeMockBridge({}, createMockAppState({ installedAgents: [createMockAgent({ slug: run.agentSlug })], runs: [run] }));
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    const acknowledgement = await screen.findByRole("checkbox", { name: "I have reviewed the flagged actions" });
    const apply = screen.getByRole("button", { name: "Apply 2 changes" });
    const phrase = screen.getByRole("textbox", { name: "Type confirmation phrase" });
    expect(screen.getByRole("region", { name: "Write plan risk flags" })).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: `Risk flags for ${run.plan!.actions[0]!.label}` })).getByText("Danger: Destructive managed device action")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: `Risk flags for ${run.plan!.actions[1]!.label}` })).not.toBeInTheDocument();
    await user.click(acknowledgement);
    expect(apply).toBeDisabled();
    await user.type(phrase, "OFFBOARD 2 DEVICES");
    expect(apply).toBeEnabled();
    await user.click(acknowledgement);
    expect(apply).toBeDisabled();
    expect(bridge.confirmRun).not.toHaveBeenCalled();
    await user.click(acknowledgement);
    await user.click(apply);
    await waitFor(() => expect(bridge.confirmRun).toHaveBeenCalledWith(run.id, "OFFBOARD 2 DEVICES"));
  });

  it("keeps warning flags informational", async () => {
    const user = userEvent.setup();
    const run = createAwaitingConfirmationRun();
    run.riskAssessment = { status: "complete", flags: [{ id: "unusual-plan-size", severity: "warn", title: "Unusual plan size", explanation: "This plan exceeds the usual count.", actionIds: run.plan!.actions.map((action) => action.id) }] };
    const bridge = makeMockBridge({}, createMockAppState({ runs: [run] }));
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    expect(await screen.findByText("Unusual plan size")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Type confirmation phrase" }), "OFFBOARD 2 DEVICES");
    expect(screen.getByRole("button", { name: "Apply 2 changes" })).toBeEnabled();
  });

  it("resets approval inputs only when the reviewed plan or assessment changes", async () => {
    const user = userEvent.setup();
    const run = createAwaitingConfirmationRun({ riskAssessment: { status: "complete", flags: [{ id: "danger", severity: "danger", title: "Review device action", explanation: "This changes a device.", actionIds: ["one"] }] } });
    let appState = createMockAppState({ runs: [run] });
    const bridge = makeMockBridge({ getAppState: vi.fn(async () => appState) }, appState);
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    await user.click(await screen.findByRole("checkbox", { name: "I have reviewed the flagged actions" }));
    await user.type(screen.getByRole("textbox", { name: "Type confirmation phrase" }), "OFFBOARD 2 DEVICES");
    appState = structuredClone(appState);
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(screen.getByRole("checkbox")).toBeChecked();
    expect(screen.getByRole("button", { name: "Apply 2 changes" })).toBeEnabled();
    appState = { ...appState, runs: [{ ...run, plan: { ...run.plan!, summary: "A changed proposal needs a fresh review." } }] };
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    expect(screen.getByRole("textbox", { name: "Type confirmation phrase" })).toHaveValue("");
    expect(screen.getByRole("button", { name: "Apply 2 changes" })).toBeDisabled();
  });

  it.each([
    { status: "failed" as const, reason: "A proposed Graph request path contains invalid encoding" },
    undefined,
  ])("shows manual review when the risk check failed or was never recorded", async (riskAssessment) => {
    const user = userEvent.setup();
    const run = createAwaitingConfirmationRun({ riskAssessment });
    const bridge = makeMockBridge({}, createMockAppState({ runs: [run] }));
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    expect(await screen.findByRole("alert")).toHaveTextContent(/Risk check could not run:.*Review every action manually/);
    expect(screen.queryByText(/No flags from the current rules/)).not.toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Type confirmation phrase" }), "OFFBOARD 2 DEVICES");
    await user.click(screen.getByRole("button", { name: "Apply 2 changes" }));
    await waitFor(() => expect(bridge.confirmRun).toHaveBeenCalledWith(run.id, "OFFBOARD 2 DEVICES"));
  });

  it("shows retained flags in terminal run history", async () => {
    const run = createAwaitingConfirmationRun({ status: "rejected", riskAssessment: { status: "complete", flags: [{ id: "privileged-role", severity: "danger", title: "Privileged role change", explanation: "This request changes privileged access.", actionIds: ["one"] }] } });
    const bridge = makeMockBridge({}, createMockAppState({ runs: [run] }));
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    expect(await screen.findByText("Privileged role change")).toBeInTheDocument();
    expect(screen.getByText("This request changes privileged access.")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("does not report an unavailable risk check for a completed empty plan", async () => {
    const run = createAwaitingConfirmationRun({ status: "completed", plan: { summary: "No changes matched.", confirmationPhrase: "APPLY CHANGES", actions: [] } });
    const bridge = makeMockBridge({}, createMockAppState({ runs: [run] }));
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    await screen.findByRole("region", { name: "Run status" });
    expect(screen.queryByText(/Risk check could not run/)).not.toBeInTheDocument();
  });

  it("keeps Apply disabled until the exact confirmation phrase is typed", async () => {
    const user = userEvent.setup();
    const run = createAwaitingConfirmationRun();
    const bridge = makeMockBridge(
      {},
      createMockAppState({
        installedAgents: [createMockAgent({ slug: run.agentSlug })],
        runs: [run],
      }),
    );

    renderRoute(<RunResult />, {
      path: "/runs/:id",
      route: `/runs/${run.id}`,
      bridge,
    });

    expect(
      await screen.findByRole("heading", {
        name: "Retire two stale Windows devices after offboarding review.",
      }),
    ).toBeInTheDocument();

    const applyButton = screen.getByRole("button", { name: "Apply 2 changes" });
    const phraseInput = screen.getByRole("textbox", { name: "Type confirmation phrase" });

    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    expect(phraseInput).not.toHaveFocus();
    expect(applyButton).toBeDisabled();

    await user.type(phraseInput, "offboard 2 devices");
    expect(applyButton).toBeDisabled();

    await user.clear(phraseInput);
    await user.type(phraseInput, "OFFBOARD 2 DEVICES ");
    expect(applyButton).toBeDisabled();

    await user.clear(phraseInput);
    await user.type(phraseInput, "OFFBOARD 2 DEVICES");
    expect(applyButton).toBeEnabled();

    await user.click(applyButton);

    await waitFor(() => {
      expect(bridge.confirmRun).toHaveBeenCalledWith(run.id, "OFFBOARD 2 DEVICES");
    });
  });

  it("rejects an awaiting confirmation run through the bridge", async () => {
    const user = userEvent.setup();
    const run = createAwaitingConfirmationRun();
    const bridge = makeMockBridge(
      {},
      createMockAppState({
        installedAgents: [createMockAgent({ slug: run.agentSlug })],
        runs: [run],
      }),
    );

    renderRoute(<RunResult />, {
      path: "/runs/:id",
      route: `/runs/${run.id}`,
      bridge,
    });

    await screen.findByText("Type the phrase below to confirm");
    expect(screen.getByRole("textbox", { name: "Type confirmation phrase" }))
      .toHaveAccessibleDescription(run.plan!.confirmationPhrase);

    await user.click(screen.getByRole("button", { name: "Reject plan" }));

    await waitFor(() => {
      expect(bridge.rejectRun).toHaveBeenCalledWith(run.id);
    });
    expect(bridge.confirmRun).not.toHaveBeenCalled();
  });

  it.each(["default", "destructive"] as const)("shows the warning and hint only for a destructive plan (%s)", async severity => {
    const user = userEvent.setup();
    const fixture = createAwaitingConfirmationRun();
    const run = { ...fixture, plan: { ...fixture.plan!, actions: [
      { id: "action-first", kind: "graph-write", label: "Update a setting", severity: "default" as const },
      { id: "action-second", kind: "graph-write", label: "Change a device assignment", severity },
    ] } };
    const bridge = makeMockBridge({}, createMockAppState({ runs: [run] }));
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    const apply = await screen.findByRole("button", { name: "Apply 2 changes" });
    expect(screen.getByRole("heading", { name: "Type the phrase below to confirm" })).toBeVisible();
    const input = screen.getByRole("textbox", { name: "Type confirmation phrase" });
    expect(input).toHaveAttribute("placeholder", "Type here to enable Apply");
    const warning = screen.queryByText(/Every destructive operation requires a typed phrase/);
    const hint = screen.queryByText(/OpenAdminOS will not proceed until the exact phrase is typed/);
    const destructiveCount = screen.queryByText(/· \d+ destructive/);
    if (severity === "destructive") {
      expect(warning).toBeVisible();
      expect(hint).toBeVisible();
      expect(destructiveCount).toHaveTextContent("1 destructive");
    } else {
      expect(warning).toBeNull();
      expect(hint).toBeNull();
      expect(destructiveCount).toBeNull();
    }
    expect(apply).toBeDisabled();
    await user.type(input, run.plan.confirmationPhrase);
    expect(apply).toBeEnabled();
    expect(bridge.confirmRun).not.toHaveBeenCalled();
  });

  it("keeps paused confirmation focused by hiding empty telemetry and detail tabs", async () => {
    const run = createAwaitingConfirmationRun({ steps: [], logs: [] });
    const bridge = makeMockBridge(
      {},
      createMockAppState({
        installedAgents: [createMockAgent({ slug: run.agentSlug })],
        runs: [run],
      }),
    );

    renderRoute(<RunResult />, {
      path: "/runs/:id",
      route: `/runs/${run.id}`,
      bridge,
    });

    expect(await screen.findByText("Type the phrase below to confirm")).toBeInTheDocument();
    expect(screen.queryByRole("tablist", { name: "Run detail views" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Telemetry" })).not.toBeInTheDocument();
  });

  it("describes arbitrary Graph writes without inventing a device-retirement impact", async () => {
    const run = createAwaitingConfirmationRun({
      id: "run-disable-user",
      plan: {
        summary: "Block one compromised user after review.",
        confirmationPhrase: "BLOCK 1 USER",
        actions: [
          {
            id: "action-disable-user",
            kind: "disable-user",
            label: "Block sign-in for Alex Wilber",
            description: "Sets accountEnabled to false.",
            severity: "destructive",
            request: {
              method: "PATCH",
              path: "/users/user-1",
              body: { accountEnabled: false },
            },
          },
        ],
      },
    });
    const bridge = makeMockBridge(
      {},
      createMockAppState({
        installedAgents: [createMockAgent({ slug: run.agentSlug })],
        runs: [run],
      }),
    );

    renderRoute(<RunResult />, {
      path: "/runs/:id",
      route: `/runs/${run.id}`,
      bridge,
    });

    expect(await screen.findByText(/1 planned change will be applied/)).toBeInTheDocument();
    expect(screen.getByText(/Microsoft Graph changes may not be reversible/)).toBeInTheDocument();
    expect(screen.queryByText(/will be retired/i)).not.toBeInTheDocument();
  });

  it("summarizes every PATCH field and a DELETE from the actual requests", async () => {
    const run = createAwaitingConfirmationRun({
      id: "run-request-summary",
      plan: {
        summary: "Review a multi-field update and deletion.",
        confirmationPhrase: "APPLY 2 CHANGES",
        actions: [
          {
            id: "action-patch",
            kind: "update-user",
            label: "Update Alex Wilber",
            request: {
              method: "PATCH",
              path: "/users/user-1",
              body: {
                accountEnabled: false,
                department: "Security Operations",
                employeeOrgData: { division: "Response" },
              },
            },
          },
          {
            id: "action-delete",
            kind: "delete-device",
            label: "Delete stale device",
            severity: "destructive",
            request: {
              method: "DELETE",
              path: "/deviceManagement/managedDevices/device-1",
            },
          },
        ],
      },
    });
    const bridge = makeMockBridge(
      {},
      createMockAppState({
        installedAgents: [createMockAgent({ slug: run.agentSlug })],
        runs: [run],
      }),
    );

    renderRoute(<RunResult />, {
      path: "/runs/:id",
      route: `/runs/${run.id}`,
      bridge,
    });

    expect(
      await screen.findByText(/PATCH \/users\/user-1.*accountEnabled: false/),
    ).toHaveTextContent("department: Security Operations");
    expect(screen.getByText(/employeeOrgData:.*division.*Response/)).toBeInTheDocument();
    expect(
      screen.getByText("DELETE /deviceManagement/managedDevices/device-1"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Current tenant state|Current value/)).not.toBeInTheDocument();
  });

  it("renders rollback runs without a rerun action and reports manual changes", async () => {
    const run = createAwaitingConfirmationRun({
      id: "run-baseline-rollback",
      agentSlug: "baseline-rollback",
      origin: "baseline-rollback",
      status: "completed",
      finishedAt: "2026-07-05T10:01:00.000Z",
      rollback: {
        baselineId: "baseline-1",
        requiredScopes: ["DeviceManagementConfiguration.ReadWrite.All"],
        manualCount: 3,
      },
    });
    const bridge = makeMockBridge(
      {},
      createMockAppState({ installedAgents: [], runs: [run] }),
    );

    renderRoute(<RunResult />, {
      path: "/runs/:id",
      route: `/runs/${run.id}`,
      bridge,
    });

    expect(
      await screen.findByRole("heading", { name: "Baseline rollback" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Run again" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "3 changes need manual review and are not part of this plan.",
      ),
    ).toBeInTheDocument();
  });

  it("labels external proposals with their client and scopes without a rerun action", async () => {
    const run = createAwaitingConfirmationRun({
      id: "run-external-proposal",
      agentSlug: "external-proposal",
      origin: "external-proposal",
      status: "completed",
      finishedAt: "2026-08-29T10:01:00.000Z",
      external: {
        clientName: "Claude Code",
        requiredScopes: [
          "Policy.ReadWrite.ConditionalAccess",
          "Directory.Read.All",
        ],
      },
    });
    const bridge = makeMockBridge(
      {},
      createMockAppState({ installedAgents: [], runs: [run] }),
    );

    renderRoute(<RunResult />, {
      path: "/runs/:id",
      route: `/runs/${run.id}`,
      bridge,
    });

    expect(
      await screen.findByRole("heading", {
        name: "External proposal from Claude Code",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Required scopes: Policy.ReadWrite.ConditionalAccess, Directory.Read.All",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Run again" }),
    ).not.toBeInTheDocument();
  });
});

it("opens terminal runs as a full run page with collapsible details", async () => {
  const user = userEvent.setup();
  const run = createAwaitingConfirmationRun({
    status: "completed",
    plan: undefined,
    startedAt: "2026-10-10T10:00:00.000Z",
    finishedAt: "2026-10-10T10:01:00.000Z",
    summary: "## Summary\n\nTwo stale devices were found.",
  });
  const bridge = makeMockBridge(
    {},
    createMockAppState({
      installedAgents: [createMockAgent({ slug: run.agentSlug })],
      runs: [run],
    }),
  );

  renderRoute(<RunResult />, {
    path: "/runs/:id",
    route: `/runs/${run.id}`,
    bridge,
  });

  expect(await screen.findByRole("heading", { level: 1, name: "Device Offboard" })).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(within(screen.getByRole("region", { name: "Run status" })).getByRole("status")).toHaveTextContent("Completed in 1m 00s");
  expect(screen.getByRole("region", { name: "Report" })).toHaveTextContent("Two stale devices were found.");
  expect(screen.queryByRole("tablist", { name: "Run detail views" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /Run details/ }));
  expect(screen.getByRole("tablist", { name: "Run detail views" })).toBeInTheDocument();
});

it("shows queued and running runs on the run page with live progress and cancel", async () => {
  const user = userEvent.setup();
  const run = createAwaitingConfirmationRun({
    status: "running",
    plan: undefined,
    steps: [
      { id: "step-1", runId: "run-write-1", label: "Load managed devices", status: "completed", startedAt: "2026-10-10T10:00:00.000Z", finishedAt: "2026-10-10T10:00:02.000Z" },
      { id: "step-2", runId: "run-write-1", label: "Write the report", status: "running", startedAt: "2026-10-10T10:00:02.000Z" },
      { id: "step-3", runId: "run-write-1", label: "Deliver report", status: "pending" },
    ],
  });
  const bridge = makeMockBridge(
    {},
    createMockAppState({
      installedAgents: [createMockAgent({ slug: run.agentSlug })],
      runs: [run],
    }),
  );

  renderRoute(<RunResult />, {
    path: "/runs/:id",
    route: `/runs/${run.id}`,
    bridge,
  });

  expect(await screen.findByRole("heading", { level: 1, name: "Device Offboard" })).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(within(screen.getByRole("region", { name: "Run status" })).getByRole("status")).toHaveTextContent("Running step 2 of 3");
  expect(screen.getByRole("progressbar", { name: "Run progress" })).toHaveAttribute("aria-valuenow", "1");
  expect(within(screen.getByRole("region", { name: "Progress" })).getByText("Write the report")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Run in background" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Cancel run" }));
  await waitFor(() => expect(bridge.cancelRun).toHaveBeenCalledWith(run.id));
});

it('retries Team evidence by source ID without sending evidence through the renderer', async () => {
  const user = userEvent.setup();
  const run = createAwaitingConfirmationRun({ status: 'failed', plan: undefined, officeContext: { tenantId: 'tenant-1', question: 'Draft a diagnostic.', evidence: [] } });
  const bridge = makeMockBridge({}, createMockAppState({ installedAgents: [createMockAgent({ slug: run.agentSlug, mode: 'read' })], runs: [run] }));
  renderRoute(<RunResult />, { path: '/runs/:id', route: `/runs/${run.id}`, bridge });
  await user.click(await screen.findByRole('button', { name: 'Run again' }));
  await waitFor(() => expect(bridge.startRun).toHaveBeenCalledWith(run.agentSlug, expect.objectContaining({ retryOfRunId: run.id })));
  expect(bridge.startRun).toHaveBeenCalledWith(run.agentSlug, { retryOfRunId: run.id, tenantId: run.tenantId, providerId: run.providerId, model: run.model });
});

it('routes hosted Team retries to the owning assignment for review', async () => {
  const user = userEvent.setup();
  const run = createAwaitingConfirmationRun({ status: 'failed', plan: undefined, providerId: 'openai', office: { personaId: 'script-bot', missionId: 'mission-1', step: 0 }, officeContext: { tenantId: 'tenant-1', question: 'Draft a diagnostic.', evidence: [] } });
  const bridge = makeMockBridge({}, createMockAppState({ activeTenantId: 'another-tenant', installedAgents: [createMockAgent({ slug: run.agentSlug, mode: 'read' })], runs: [run] }));
  function TeamDestination() { const location = useLocation(); return <p>{`Team review ${location.search}`}</p>; }
  renderWithAppState(<Routes><Route path="/runs/:id" element={<RunResult />} /><Route path="/office" element={<TeamDestination />} /></Routes>, { route: `/runs/${run.id}`, bridge });
  await screen.findByRole('button', { name: 'Review in Agent Team' });
  expect(screen.queryByRole('button', { name: 'Re-run against current tenant' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Review in Agent Team' }));
  expect(await screen.findByText('Team review ?persona=script-bot')).toBeInTheDocument();
  expect(bridge.startRun).not.toHaveBeenCalled();
});



it("shows the complete dry-run plan without Apply and starts a fresh normal run", async () => {
  const user = userEvent.setup();
  const run = createAwaitingConfirmationRun({ status: "planned", dryRun: true, finishedAt: "2026-10-31T12:00:00Z" });
  const bridge = makeMockBridge({}, createMockAppState({ runs: [run] }));
  renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
  expect(await screen.findByText(/Dry run. Nothing was changed in Contoso/)).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: run.plan!.summary })).toBeInTheDocument();
  for (const action of run.plan!.actions) expect(screen.getByText(action.label)).toBeInTheDocument();
  expect(screen.queryByPlaceholderText("Type here to enable Apply")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Apply/ })).not.toBeInTheDocument();
  expect(screen.queryByText("Awaiting confirmation")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Run for real" }));
  await waitFor(() => expect(bridge.startRun).toHaveBeenCalledWith(run.agentSlug, expect.objectContaining({ runForRealOfRunId: run.id, tenantId: run.tenantId })));
  expect(vi.mocked(bridge.startRun).mock.calls[0]?.[1]?.dryRun).toBeUndefined();
  expect(bridge.confirmRun).not.toHaveBeenCalled();
});

it("keeps a recoverable dry run linked when requesting Run for real", async () => {
  const user = userEvent.setup();
  const run = createAwaitingConfirmationRun({ status: "planned", dryRun: true, finishedAt: "2026-10-31T12:00:00Z" });
  const bridge = makeMockBridge({}, createMockAppState({ runs: [run], chatRunLinks: [
    { tenantId: run.tenantId!, conversationId: "chat", runId: run.id, receiptId: "missing", agentSlug: run.agentSlug, missingReceipt: true },
  ] }));
  renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
  await user.click(await screen.findByRole("button", { name: "Run for real" }));
  await waitFor(() => expect(bridge.startRun).toHaveBeenCalledWith(run.agentSlug, expect.objectContaining({
    runForRealOfRunId: run.id, tenantId: run.tenantId, chatRequestId: expect.any(String),
  })));
});

it("keeps a model fit dry run's safeguards when Run for real opens setup", async () => {
  const user = userEvent.setup();
  window.localStorage.clear();
  const run = { ...createAwaitingConfirmationRun({ status: "planned", dryRun: true, finishedAt: "2026-10-31T12:00:00Z", providerId: "openai", model: "gpt-5" }),
    providerEndpointBinding: { endpoint: undefined, scope: "model-fit" as const } };
  // Codex is not ready, so Run for real opens setup first.
  const providers = mockProviders.map((provider) => (provider.id === "openai" ? { ...provider, status: "error" as const } : provider));
  const bridge = makeMockBridge({}, createMockAppState({ runs: [run], providers }));
  renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
  await user.click(await screen.findByRole("button", { name: "Run for real" }));
  await waitFor(() => expect(readPendingIntent()).toMatchObject({ kind: "agent-run", runForRealOfRunId: run.id, providerId: "openai", safeguards: { onDevice: false } }));
  expect(bridge.startRun).not.toHaveBeenCalled();
});

it("blocks Run for real when its saved on-device model is now an Ollama Cloud alias", async () => {
  const user = userEvent.setup();
  const alias = "original-model";
  const run = createAwaitingConfirmationRun({
    status: "planned", dryRun: true, providerId: "ollama", model: alias,
    requireOnDeviceModel: true,
    providerEndpointBinding: { endpoint: "http://127.0.0.1:11434", scope: "model-fit" },
  });
  const providers = mockProviders.map((provider) => provider.id === "ollama"
    ? { ...provider, models: [alias, "other-local-model"], remoteModels: [alias] }
    : provider);
  const bridge = makeMockBridge({}, createMockAppState({ runs: [run], providers }));
  renderWithPreflight(run.id, bridge);
  await user.click(await screen.findByRole("button", { name: "Run for real" }));
  const dialog = await screen.findByRole("dialog", { name: "Check the dry run provider" });
  expect(within(dialog).getByText("The dry run model now runs in Ollama Cloud. Restore the local model, then recheck.")).toBeInTheDocument();
  expect(readPendingIntent()).toMatchObject({ runForRealOfRunId: run.id, model: alias, safeguards: { onDevice: true } });
  expect(bridge.startRun).not.toHaveBeenCalled();
});

it("does not present host status text as the report while a run is live", async () => {
  const run = createAwaitingConfirmationRun({
    status: "running",
    plan: undefined,
    summary: "Device Offboard is running.",
  });
  const bridge = makeMockBridge(
    {},
    createMockAppState({ installedAgents: [createMockAgent({ slug: run.agentSlug })], runs: [run] }),
  );
  renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });

  const report = await screen.findByRole("region", { name: "Report" });
  expect(report).toHaveTextContent("The report appears here as the agent writes it.");
  expect(report).not.toHaveTextContent("Device Offboard is running.");
  expect(screen.queryByText(/Written by/)).not.toBeInTheDocument();
});

it("tells the admin when cancelling a live run fails instead of failing silently", async () => {
  const user = userEvent.setup();
  const run = createAwaitingConfirmationRun({ status: "running", plan: undefined });
  const bridge = makeMockBridge(
    { cancelRun: vi.fn(async () => { throw new Error("Run not found"); }) },
    createMockAppState({ installedAgents: [createMockAgent({ slug: run.agentSlug })], runs: [run] }),
  );
  renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });

  await user.click(await screen.findByRole("button", { name: "Cancel run" }));
  expect(await screen.findByText(/The run could not be cancelled: Run not found/)).toBeInTheDocument();
});

it("does not cancel a live run when Escape is pressed on the page", async () => {
  const user = userEvent.setup();
  const run = createAwaitingConfirmationRun({ status: "running", plan: undefined });
  const bridge = makeMockBridge(
    {},
    createMockAppState({ installedAgents: [createMockAgent({ slug: run.agentSlug })], runs: [run] }),
  );
  renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });

  await screen.findByRole("button", { name: "Cancel run" });
  await user.keyboard("{Escape}");
  expect(bridge.cancelRun).not.toHaveBeenCalled();
});

it("keeps a local run labelled local when its provider entry is no longer configured", async () => {
  const run = createAwaitingConfirmationRun({
    status: "completed",
    plan: undefined,
    providerId: "ollama",
    finishedAt: "2026-10-10T10:01:00.000Z",
  });
  const bridge = makeMockBridge(
    {},
    createMockAppState({ providers: [], installedAgents: [createMockAgent({ slug: run.agentSlug })], runs: [run] }),
  );
  renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });

  const status = await screen.findByRole("region", { name: "Run status" });
  expect(status).toHaveTextContent("Local, not billed");
  expect(status).not.toHaveTextContent("Hosted");
});

it("opens run details on the Logs tab when a failed run has no error playbook", async () => {
  const run = createAwaitingConfirmationRun({
    status: "failed",
    plan: undefined,
    error: undefined,
    result: undefined,
    logs: [{ id: "log-1", runId: "run-write-1", timestamp: "2026-10-10T10:01:00.000Z", level: "error", message: "Request failed" }],
    finishedAt: "2026-10-10T10:01:00.000Z",
  });
  const bridge = makeMockBridge(
    {},
    createMockAppState({ installedAgents: [createMockAgent({ slug: run.agentSlug })], runs: [run] }),
  );
  renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });

  expect(await screen.findByText("Run failed before producing a result. See the Logs tab for details.")).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "Logs" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("region", { name: "Run status" })).toHaveTextContent("Open Run details below for the logs.");
});

it("offers recovery without directing a failed run to empty logs", async () => {
  const run = createAwaitingConfirmationRun({
    status: "failed", plan: undefined, error: "Failure at /tmp/provider/session.log", result: undefined, logs: [],
  });
  const bridge = makeMockBridge({}, createMockAppState({ installedAgents: [createMockAgent({ slug: run.agentSlug })], runs: [run] }));
  renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });

  expect(await screen.findByText("Run failed before producing a result.")).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "Logs" })).toHaveAttribute("aria-selected", "false");
  expect(screen.getByRole("region", { name: "Run status" })).toHaveTextContent("Check the agent configuration");
  expect(screen.queryByText(/\/tmp\/provider|for the logs|See the Logs tab|Check the logs/)).toBeNull();
});

function renderWithPreflight(runId: string, bridge: ReturnType<typeof makeMockBridge>) {
  return renderWithAppState(
    <Routes>
      <Route path="/runs/:id" element={<RunResult />} />
      <Route path="/agents/:slug/confirm" element={<Agents startRunOnOpen />} />
    </Routes>,
    { route: `/runs/${runId}`, bridge },
  );
}

it("opens the preflight for Run again on a tenant-bound run, keeps its provider and model, and shows a failed start", async () => {
  const user = userEvent.setup();
  const run = createAwaitingConfirmationRun({ status: "failed", plan: undefined, providerId: "openai", model: "gpt-5", tenantId: "tenant-1" });
  const startRun = vi.fn(async () => { throw new Error("OpenAI Codex isn't ready. Open Settings to check the connection."); });
  const bridge = makeMockBridge({ startRun }, createMockAppState({ installedAgents: [createMockAgent({ slug: run.agentSlug, mode: "read" })], runs: [run] }));
  renderWithPreflight(run.id, bridge);
  await user.click(await screen.findByRole("button", { name: "Run again" }));
  const dialog = await screen.findByRole("dialog", { name: /Review run/ });
  expect(within(dialog).getByText("Contoso IT")).toBeInTheDocument();
  expect(within(dialog).getByText(/leave this device through Codex; location set by your account/)).toBeInTheDocument();
  expect(within(dialog).getByText("gpt-5")).toBeInTheDocument();
  expect(startRun).not.toHaveBeenCalled();
  await user.click(within(dialog).getByRole("button", { name: "Start run" }));
  await waitFor(() => expect(startRun).toHaveBeenCalledWith(run.agentSlug, expect.objectContaining({ providerId: "openai", model: "gpt-5" })));
  expect(await screen.findByText(/OpenAI Codex isn't ready/)).toBeInTheDocument();
});

it("opens the preflight for Run again on a run with no organization and starts it without a tenant", async () => {
  const user = userEvent.setup();
  const run = { ...createAwaitingConfirmationRun({ status: "completed", plan: undefined }), tenantId: undefined };
  const { activeTenantId: _none, ...state } = createMockAppState({
    installedAgents: [createMockAgent({ slug: run.agentSlug, mode: "read", scopes: [], services: [] })],
    runs: [run],
  });
  const bridge = makeMockBridge({}, { ...state, tenants: [] });
  renderWithPreflight(run.id, bridge);
  await user.click(await screen.findByRole("button", { name: "Run again" }));
  const dialog = await screen.findByRole("dialog", { name: /Review run/ });
  expect(within(dialog).getByText("None needed")).toBeInTheDocument();
  expect(screen.queryByRole("radio", { name: "OpenAdminOS app" })).not.toBeInTheDocument();
  await user.click(within(dialog).getByRole("button", { name: "Start run" }));
  await waitFor(() => expect(bridge.startRun).toHaveBeenCalledOnce());
  expect(vi.mocked(bridge.startRun).mock.calls[0]?.[1]).not.toHaveProperty("tenantId");
});

describe("Run again for a run from another organization (review round 2)", () => {
  const fabrikam = { ...createMockAppState().tenants[0]!, id: "tenant-2", displayName: "Fabrikam" };

  it("offers to switch to the run's organization or run in the active one, instead of a raw refusal", async () => {
    const user = userEvent.setup();
    const run = createAwaitingConfirmationRun({ status: "failed", plan: undefined, tenantId: "tenant-2", providerId: "ollama", model: "llama3.1" });
    const state = createMockAppState({ tenants: [createMockAppState().tenants[0]!, fabrikam], installedAgents: [createMockAgent({ slug: run.agentSlug, mode: "read" })], runs: [run] });
    const bridge = makeMockBridge({}, state);
    renderWithPreflight(run.id, bridge);
    await user.click(await screen.findByRole("button", { name: "Run again" }));
    const dialog = await screen.findByRole("dialog", { name: /This run was in Fabrikam/ });
    expect(dialog).toHaveTextContent("Fabrikam is not the active organization. An agent runs only in the active organization.");
    await user.click(within(dialog).getByRole("button", { name: "Run in Contoso IT" }));
    const review = await screen.findByRole("dialog", { name: /Review run/ });
    expect(within(review).getByText("Contoso IT")).toBeInTheDocument();
    expect(bridge.startRun).not.toHaveBeenCalled();
  });

  it("switches to the run's organization and then opens the review there", async () => {
    const user = userEvent.setup();
    const run = createAwaitingConfirmationRun({ status: "failed", plan: undefined, tenantId: "tenant-2" });
    const state = createMockAppState({ tenants: [createMockAppState().tenants[0]!, fabrikam], installedAgents: [createMockAgent({ slug: run.agentSlug, mode: "read" })], runs: [run] });
    const bridge = makeMockBridge({}, state);
    renderWithPreflight(run.id, bridge);
    await user.click(await screen.findByRole("button", { name: "Run again" }));
    await user.click(within(await screen.findByRole("dialog", { name: /This run was in Fabrikam/ })).getByRole("button", { name: "Switch to Fabrikam" }));
    await waitFor(() => expect(bridge.setActiveOrganization).toHaveBeenCalledWith("org-tenant-2"));
    expect(await screen.findByRole("dialog", { name: /Review run/ })).toBeInTheDocument();
  });

  it("only offers the switch for Run for real of a dry run planned in another organization", async () => {
    const user = userEvent.setup();
    const run = createAwaitingConfirmationRun({ status: "planned", dryRun: true, tenantId: "tenant-2", finishedAt: "2026-10-31T12:00:00Z" });
    const state = createMockAppState({ tenants: [createMockAppState().tenants[0]!, fabrikam], installedAgents: [createMockAgent({ slug: run.agentSlug, mode: "write" })], runs: [run] });
    const bridge = makeMockBridge({}, state);
    renderWithPreflight(run.id, bridge);
    await user.click(await screen.findByRole("button", { name: /Run for real/ }));
    const dialog = await screen.findByRole("dialog", { name: /This run was in Fabrikam/ });
    expect(dialog).toHaveTextContent("Switch to Fabrikam to continue this run there.");
    expect(within(dialog).queryByRole("button", { name: /Run in/ })).not.toBeInTheDocument();
    expect(bridge.startRun).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Switch to Fabrikam" }));
    await waitFor(() => expect(bridge.startRun).toHaveBeenCalledWith(run.agentSlug, expect.objectContaining({ runForRealOfRunId: run.id, tenantId: "tenant-2" })));
    expect(screen.queryByText(/Error invoking remote method/)).not.toBeInTheDocument();
  });

  it("says when the run's organization was removed and offers the active one", async () => {
    const user = userEvent.setup();
    const run = createAwaitingConfirmationRun({ status: "failed", plan: undefined, tenantId: "tenant-gone" });
    const state = createMockAppState({ installedAgents: [createMockAgent({ slug: run.agentSlug, mode: "read" })], runs: [run] });
    renderWithPreflight(run.id, makeMockBridge({}, state));
    await user.click(await screen.findByRole("button", { name: "Run again" }));
    const dialog = await screen.findByRole("dialog", { name: /This run's organization is not on this device/ });
    expect(within(dialog).queryByRole("button", { name: /Switch to/ })).not.toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Run in Contoso IT" })).toBeInTheDocument();
  });
});

describe("applying a plan from another organization (review round 3)", () => {
  const fabrikam = { ...createMockAppState().tenants[0]!, id: "tenant-2", displayName: "Fabrikam" };

  it("offers a switch instead of cancelling another organization's live run", async () => {
    const user = userEvent.setup();
    const run = createAwaitingConfirmationRun({ status: "running", plan: undefined, tenantId: fabrikam.id });
    const bridge = makeMockBridge({}, createMockAppState({
      tenants: [createMockAppState().tenants[0]!, fabrikam], runs: [run],
    }));
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    const change = await screen.findByRole("button", { name: "Switch to Fabrikam" });
    expect(screen.queryByRole("button", { name: "Cancel run" })).toBeNull();
    await user.click(change);
    await waitFor(() => expect(bridge.setActiveOrganization).toHaveBeenCalledWith("org-tenant-2"));
    expect(bridge.cancelRun).not.toHaveBeenCalled();
  });

  for (const [label, activeTenantId] of [["No organization", undefined], ["another organization", "tenant-2"]] as const) {
    it(`keeps Apply disabled with ${label} active and offers to switch back`, async () => {
      const user = userEvent.setup();
      const run = createAwaitingConfirmationRun({ tenantId: "tenant-1" });
      const { activeTenantId: _active, ...base } = createMockAppState({
        tenants: [createMockAppState().tenants[0]!, fabrikam],
        installedAgents: [createMockAgent({ slug: run.agentSlug, mode: "write" })],
        runs: [run],
      });
      const state = activeTenantId ? { ...base, activeTenantId } : base;
      const bridge = makeMockBridge({}, state);
      renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
      const alert = (await screen.findAllByRole("alert")).find((element) => element.textContent?.includes("This plan was prepared in Contoso IT"))!;
      expect(alert).toHaveTextContent("Contoso IT is not the active organization, so the plan cannot be applied now. The plan is kept unchanged.");
      await user.type(screen.getByRole("textbox", { name: "Type confirmation phrase" }), run.plan!.confirmationPhrase);
      expect(screen.getByRole("button", { name: /^Apply / })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Reject plan" })).toBeDisabled();
      expect(bridge.confirmRun).not.toHaveBeenCalled();
      await user.click(within(alert).getByRole("button", { name: "Switch to Contoso IT" }));
      await waitFor(() => expect(bridge.setActiveOrganization).toHaveBeenCalledWith("org-tenant-1"));
      // Switching never retargets the plan: no approval or new run was sent.
      expect(bridge.confirmRun).not.toHaveBeenCalled();
      expect(bridge.startRun).not.toHaveBeenCalled();
    });
  }

  it("shows the host's designed refusal when the organization changed during approval", async () => {
    const user = userEvent.setup();
    const run = createAwaitingConfirmationRun({ tenantId: "tenant-1" });
    const message = "This plan was prepared in Contoso IT, which is not the active organization. The plan is kept unchanged. Switch to Contoso IT to review and apply it.";
    const bridge = makeMockBridge(
      { confirmRun: vi.fn(async () => { throw new Error(`Error invoking remote method 'openadminos:confirm-run': OrganizationBoundaryError: ${message}`); }) },
      createMockAppState({ installedAgents: [createMockAgent({ slug: run.agentSlug, mode: "write" })], runs: [run] }),
    );
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    await user.type(await screen.findByRole("textbox", { name: "Type confirmation phrase" }), run.plan!.confirmationPhrase);
    await user.click(screen.getByRole("button", { name: /^Apply / }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByText(/Error invoking remote method/)).not.toBeInTheDocument();
  });
});

it("shows a refused Run again start inside the review (review round 3)", async () => {
  const user = userEvent.setup();
  const run = createAwaitingConfirmationRun({ status: "failed", plan: undefined, tenantId: "tenant-1" });
  const startRun = vi.fn(async () => { throw new Error("Ollama isn't reachable. Start it with `ollama serve`, then try again."); });
  const bridge = makeMockBridge({ startRun }, createMockAppState({ installedAgents: [createMockAgent({ slug: run.agentSlug, mode: "read" })], runs: [run] }));
  renderWithPreflight(run.id, bridge);
  await user.click(await screen.findByRole("button", { name: "Run again" }));
  const dialog = await screen.findByRole("dialog", { name: /Review run/ });
  await user.click(within(dialog).getByRole("button", { name: "Start run" }));
  expect(await within(dialog).findByText("The run did not start.")).toBeInTheDocument();
  expect(within(dialog).getByText(/Ollama isn't reachable/)).toBeInTheDocument();
});

it.each([
  { id: "openai", name: "Codex", readyStatus: "connected" },
  { id: "azure-openai", name: "Azure OpenAI", readyStatus: "available" },
] as const)("keeps Run for real on the dry run model when setup rechecks $name", async ({ id, name, readyStatus }) => {
  const user = userEvent.setup();
  const run = createAwaitingConfirmationRun({
    status: "planned", dryRun: true, tenantId: "tenant-1", providerId: id, model: "original-model",
  });
  const buildState = (checked: number) => createMockAppState({
    providers: mockProviders.map((provider) => provider.id === id
      ? { ...provider, status: checked ? readyStatus : "error", models: [checked >= 2 ? "original-model" : "different-model"] }
      : provider),
    runs: [run],
    installedAgents: [createMockAgent({ slug: run.agentSlug, mode: "write" })],
  });
  let checked = 0;
  const recheckProvider = vi.fn(async () => { checked += 1; });
  const bridge = makeMockBridge({ recheckProvider, getAppState: vi.fn(async () => buildState(checked)) }, buildState(checked));
  renderWithPreflight(run.id, bridge);
  await user.click(await screen.findByRole("button", { name: /Run for real/ }));
  const dialog = await screen.findByRole("dialog", { name: "Check the dry run provider" });
  expect(within(dialog).getByText(/with original-model/)).toBeInTheDocument();
  expect(within(dialog).getByText(`Connect ${name} to continue.`)).toBeInTheDocument();
  expect(within(dialog).queryByRole("button", { name: /Ollama|different-model|Continue/ })).not.toBeInTheDocument();
  expect(within(dialog).getByRole("button", { name: "Open agent page" })).toBeInTheDocument();
  await user.click(within(dialog).getByRole("button", { name: "Recheck" }));
  await waitFor(() => expect(recheckProvider).toHaveBeenCalledWith(id));
  expect(await within(dialog).findByText(`${name} no longer lists original-model. Restore the model, then recheck.`)).toBeInTheDocument();
  const recheck = within(dialog).getByRole("button", { name: "Recheck dry run provider" });
  expect(within(dialog).queryByRole("button", { name: /Review .* run/ })).not.toBeInTheDocument();
  await user.click(recheck);
  await user.click(await screen.findByRole("button", { name: /Review .* run/ }));
  const review = await screen.findByRole("dialog", { name: /Review run/ });
  expect(within(review).getByText("original-model")).toBeInTheDocument();
  expect(bridge.setActiveProvider).not.toHaveBeenCalled();
  expect(bridge.startRun).not.toHaveBeenCalled();
});

it("runs Run for real after Switch from No organization without opening setup (Muse round 3)", async () => {
  const user = userEvent.setup();
  const run = createAwaitingConfirmationRun({ status: "planned", dryRun: true, tenantId: "tenant-1", finishedAt: "2026-10-31T12:00:00Z" });
  const { activeTenantId: _none, ...state } = createMockAppState({
    installedAgents: [createMockAgent({ slug: run.agentSlug, mode: "write" })],
    runs: [run],
  });
  const bridge = makeMockBridge({}, state);
  renderWithPreflight(run.id, bridge);
  await user.click(await screen.findByRole("button", { name: /Run for real/ }));
  const dialog = await screen.findByRole("dialog", { name: /This run was in Contoso IT/ });
  await user.click(within(dialog).getByRole("button", { name: "Switch to Contoso IT" }));
  await waitFor(() => expect(bridge.setActiveOrganization).toHaveBeenCalledWith("org-tenant-1"));
  await waitFor(() =>
    expect(bridge.startRun).toHaveBeenCalledWith(run.agentSlug, expect.objectContaining({ runForRealOfRunId: run.id, tenantId: "tenant-1" })),
  );
  expect(screen.queryByRole("radio", { name: "OpenAdminOS app" })).not.toBeInTheDocument();
  expect(bridge.startRun).toHaveBeenCalledTimes(1);
});

describe("a plan stored with an empty tenant (Muse round 5)", () => {
  it("gets the no-organization notice and keeps Apply disabled", async () => {
    const user = userEvent.setup();
    const run = createAwaitingConfirmationRun({ tenantId: "" });
    const bridge = makeMockBridge({}, createMockAppState({ installedAgents: [createMockAgent({ slug: run.agentSlug, mode: "write" })], runs: [run] }));
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    const alert = (await screen.findAllByRole("alert")).find((element) => element.textContent?.includes(RERUN_COPY.planNoOrganizationTitle))!;
    expect(alert).toHaveTextContent(RERUN_COPY.planNoOrganizationBody);
    expect(screen.queryByText(/This plan was prepared in/)).not.toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Type confirmation phrase" }), run.plan!.confirmationPhrase);
    expect(screen.getByRole("button", { name: /^Apply / })).toBeDisabled();
    expect(bridge.confirmRun).not.toHaveBeenCalled();
  });
});

describe("a plan prepared with no organization (Muse round 4)", () => {
  it("keeps Apply disabled under No organization and says the plan stays unchanged", async () => {
    const user = userEvent.setup();
    const { tenantId: _tenant, ...run } = createAwaitingConfirmationRun({});
    const { activeTenantId: _active, ...state } = createMockAppState({
      installedAgents: [createMockAgent({ slug: run.agentSlug, mode: "write" })],
      runs: [run],
    });
    const bridge = makeMockBridge({}, state);
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    const alert = (await screen.findAllByRole("alert")).find((element) => element.textContent?.includes(RERUN_COPY.planNoOrganizationTitle))!;
    expect(alert).toHaveTextContent(RERUN_COPY.planNoOrganizationBody);
    expect(screen.queryByText(/Apply will be simulated/)).not.toBeInTheDocument();
    expect(screen.queryByText(/This plan was prepared in/)).not.toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Type confirmation phrase" }), run.plan!.confirmationPhrase);
    expect(screen.getByRole("button", { name: /^Apply / })).toBeDisabled();
    expect(bridge.confirmRun).not.toHaveBeenCalled();
  });
});

it("says Run again did not continue when the run page closes before the switch lands (Muse round 4)", async () => {
  const user = userEvent.setup();
  const run = createAwaitingConfirmationRun({ status: "planned", dryRun: true, tenantId: "tenant-1", finishedAt: "2026-10-31T12:00:00Z" });
  const { activeTenantId: _none, ...state } = createMockAppState({
    installedAgents: [createMockAgent({ slug: run.agentSlug, mode: "write" })],
    runs: [run],
  });
  // The switch never lands while the page is open.
  const bridge = makeMockBridge({ setActiveOrganization: vi.fn(() => new Promise<never>(() => undefined)) }, state);
  renderWithAppState(
    <Routes>
      <Route path="/runs/:id" element={<RunResult />} />
      <Route path="/runs" element={<div>Runs list</div>} />
    </Routes>,
    { route: `/runs/${run.id}`, bridge },
  );
  await user.click(await screen.findByRole("button", { name: /Run for real/ }));
  const dialog = await screen.findByRole("dialog", { name: /This run was in Contoso IT/ });
  await user.click(within(dialog).getByRole("button", { name: "Switch to Contoso IT" }));
  await waitFor(() => expect(bridge.setActiveOrganization).toHaveBeenCalledWith("org-tenant-1"));
  await user.click(screen.getByRole("button", { name: "Runs" }));
  expect(await screen.findByText("Runs list")).toBeInTheDocument();
  expect(await screen.findByText(RERUN_COPY.rerunNotContinued)).toBeInTheDocument();
  expect(bridge.startRun).not.toHaveBeenCalled();
});

describe("RunResult: where the run executed", () => {
  const sandboxExecutedOn = { kind: "sandbox" as const, sandboxId: "mini-pc", name: "Mini PC", organizationId: "org-1", model: "qwen3:8b" };

  const completedRun = (overrides: Parameters<typeof createAwaitingConfirmationRun>[0] = {}) =>
    createAwaitingConfirmationRun({ id: "run-where", status: "completed", plan: undefined, finishedAt: "2026-10-10T10:01:00.000Z", ...overrides });

  const renderRun = (run: ReturnType<typeof createAwaitingConfirmationRun>) => {
    const bridge = makeMockBridge({}, createMockAppState({ runs: [run] }));
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
  };

  const whereValue = (card: HTMLElement) => within(card).getByText("Where").nextElementSibling;

  it("does not offer undo for a sandbox report that resembles an applied role", async () => {
    renderRun(completedRun({
      executedOn: sandboxExecutedOn, agentSlug: "intune-rbac-hardener",
      result: { completed: [{ kind: "role", name: "Example", objectId: "role-1" }], failed: [] },
    }));
    expect(await screen.findByRole("region", { name: "Run status" })).toHaveTextContent("Mini PC");
    expect(screen.queryByRole("button", { name: "Undo changes" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Change outcomes" })).toBeNull();
  });

  it("shows this computer when the run recorded no location", async () => {
    renderRun(completedRun());
    const card = await screen.findByRole("region", { name: "Run status" });
    expect(whereValue(card)).toHaveTextContent("This computer");
    expect(card).toHaveTextContent("Tenant data stays on this device.");
  });

  it.each([
    [{ providerId: "machines" as const, model: "m", modelLocation: { name: "Your machines", isLocal: true, remoteMachines: ["Office GPU"] as string[] } }, "Prompts leave this device for Office GPU"],
    [{ providerId: "ollama" as const, model: "alias", ollamaCloud: true }, "sent to ollama.com"],
    [{ providerId: "ollama" as const, model: "alias", ollamaOffDevice: true as const }, "sent to Ollama (alias)"],
    [{ providerId: "ollama" as const, model: "alias", ollamaCloud: false }, "Prompts use Ollama (alias) locally."],
    [{ providerId: "lm-studio" as const, model: "m", modelLocation: { name: "LM Studio", isLocal: false } }, "sent to LM Studio (m)"],
  ] as const)("keeps the recorded inference destination after a provider change %j", async (destination, detail) => {
    const run = completedRun(destination);
    const bridge = makeMockBridge({}, createMockAppState({ runs: [run], providers: [] }));
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    expect(await screen.findByRole("region", { name: "Run status" })).toHaveTextContent(detail);
  });

  it("shows this computer for a desktop run", async () => {
    renderRun(completedRun({ executedOn: { kind: "desktop" } }));
    const card = await screen.findByRole("region", { name: "Run status" });
    expect(whereValue(card)).toHaveTextContent("This computer");
  });

  it("says a sandbox run was verified against its audit chain only when the desktop attested it", async () => {
    renderRun(completedRun({
      executedOn: { ...sandboxExecutedOn, pairingKeyFingerprint: "A".repeat(52) },
      attestedBy: { sandboxId: "mini-pc", pairingKeyFingerprint: "A".repeat(52), checkpointSeq: 12, verifiedAt: "2026-10-10T10:02:00.000Z" },
    }));
    const card = await screen.findByRole("region", { name: "Run status" });
    expect(within(card).getByText("Audit").nextElementSibling).toHaveTextContent("Verified against Mini PC's audit chain");
    expect(card).not.toHaveTextContent("not verified");
  });

  it("says a sandbox run without an attestation was reported, not verified", async () => {
    renderRun(completedRun({ executedOn: sandboxExecutedOn }));
    const card = await screen.findByRole("region", { name: "Run status" });
    expect(within(card).getByText("Audit").nextElementSibling).toHaveTextContent("Reported by Mini PC, not verified");
  });

  // The audit fact's icon: the shield path starts "M12 3 L20 6", the warning triangle "M12 3 L21 19".
  const auditFact = (card: HTMLElement) => {
    const value = within(card).getByText("Audit").nextElementSibling as HTMLElement;
    const icon = value.querySelector("span[aria-hidden='true']") as HTMLElement;
    return { value, icon, path: icon.querySelector("path")?.getAttribute("d") ?? "" };
  };

  it("shows the shield and success tone for a verified run", async () => {
    renderRun(completedRun({
      executedOn: { ...sandboxExecutedOn, pairingKeyFingerprint: "A".repeat(52) },
      attestedBy: { sandboxId: "mini-pc", pairingKeyFingerprint: "A".repeat(52), checkpointSeq: 12, verifiedAt: "2026-10-10T10:02:00.000Z" },
    }));
    const fact = auditFact(await screen.findByRole("region", { name: "Run status" }));
    expect(fact.path.startsWith("M12 3 L20 6")).toBe(true);
    expect(fact.icon.className).toContain("color-success");
  });

  it("does not take an attestation for another sandbox: warning label, icon and tone", async () => {
    renderRun(completedRun({
      id: "run-other",
      executedOn: sandboxExecutedOn,
      attestedBy: { sandboxId: "other-pc", pairingKeyFingerprint: "A".repeat(52), checkpointSeq: 1, verifiedAt: "2026-10-10T10:02:00.000Z" },
    }));
    const fact = auditFact(await screen.findByRole("region", { name: "Run status" }));
    expect(fact.value).toHaveTextContent("Reported by Mini PC, not verified");
    expect(fact.path.startsWith("M12 3 L21 19")).toBe(true);
    expect(fact.icon.className).toContain("color-warning");
    expect(fact.icon.className).not.toContain("color-success");
  });

  it.each([
    ["a negative checkpoint", { checkpointSeq: -1 }, "A".repeat(52)],
    ["a malformed key fingerprint", { pairingKeyFingerprint: "short" }, "A".repeat(52)],
    ["a time that is not a time", { verifiedAt: "yesterday" }, "A".repeat(52)],
    ["another key than the one recorded at import", {}, "B".repeat(52)],
    ["no key recorded at import", {}, undefined],
  ])("does not take an attestation with %s", async (_name, change, recorded) => {
    renderRun(completedRun({
      executedOn: { ...sandboxExecutedOn, ...(recorded ? { pairingKeyFingerprint: recorded } : {}) },
      attestedBy: { sandboxId: "mini-pc", pairingKeyFingerprint: "A".repeat(52), checkpointSeq: 1, verifiedAt: "2026-10-10T10:02:00.000Z", ...change },
    }));
    const fact = auditFact(await screen.findByRole("region", { name: "Run status" }));
    expect(fact.value).toHaveTextContent("Reported by Mini PC, not verified");
    expect(fact.icon.className).toContain("color-warning");
  });

  it("shows no audit line for a run on this computer", async () => {
    renderRun(completedRun());
    const card = await screen.findByRole("region", { name: "Run status" });
    expect(within(card).queryByText("Audit")).toBeNull();
  });

  it("names the sandbox and its model and makes no on-device claim for a sandbox run", async () => {
    renderRun(completedRun({ executedOn: sandboxExecutedOn }));
    const card = await screen.findByRole("region", { name: "Run status" });
    expect(whereValue(card)).toHaveTextContent("Mini PC");
    expect(within(card).getByText("Ran on Mini PC · local model qwen3:8b")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/this device|No data leaves/i);
  });

  const factValue = (card: HTMLElement, label: string) => within(card).getByText(label).nextElementSibling;
  const warningDots = (card: HTMLElement) => card.querySelectorAll(".bg-\\[var\\(--color-warning\\)\\]");

  it("takes a sandbox run's locality, model server and model from the run, with no desktop provider for it", async () => {
    renderRun(completedRun({
      executedOn: sandboxExecutedOn,
      // An id this desktop has no provider for.
      providerId: "ollama-on-sandbox" as unknown as NonNullable<Parameters<typeof createAwaitingConfirmationRun>[0]>["providerId"],
      model: "llama3.1",
    }));
    const card = await screen.findByRole("region", { name: "Run status" });
    expect(factValue(card, "Provider")).toHaveTextContent("Local model on Mini PC");
    expect(factValue(card, "Model")).toHaveTextContent("qwen3:8b");
    expect(factValue(card, "Cost")).toHaveTextContent("Local, not billed");
    expect(warningDots(card)).toHaveLength(0);
    expect(card).not.toHaveTextContent(/ollama-on-sandbox|llama3\.1|leaves this device/);
  });

  it("ignores a desktop provider with the same id as a sandbox run's", async () => {
    renderRun(completedRun({ executedOn: sandboxExecutedOn, providerId: "anthropic", model: "claude-sonnet" }));
    const card = await screen.findByRole("region", { name: "Run status" });
    expect(factValue(card, "Provider")).toHaveTextContent("Local model on Mini PC");
    expect(factValue(card, "Model")).toHaveTextContent("qwen3:8b");
    expect(warningDots(card)).toHaveLength(0);
    expect(card).not.toHaveTextContent(/Claude Code|Hosted/);
  });

  it("names the sandbox on the review page of a sandbox run", async () => {
    renderRun(createAwaitingConfirmationRun({ executedOn: sandboxExecutedOn }));
    expect(await screen.findByText("Ran on Mini PC · local model qwen3:8b")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/stays on this device|No data leaves/i);
  });
});

describe("Run with another provider after a model fit failure (mockup 36, section F)", () => {
  const CONTEXT_ERROR = "Ollama context size too small: This request needs 40,652 tokens of context, but Ollama could only give llama3.1 16,384, usually because free memory ran out.";
  const REASONING_ERROR = 'Ollama returned only reasoning from "llama3.1" and no answer. Retry, or pick a model that answers without reasoning.';
  // What the host records with such a failure, after confirming the model ran on this device.
  const FIT = { modelFit: { reason: "context-too-small" as const, providerId: "ollama" as const, model: "llama3.1", neededTokens: 40652, limitTokens: 16384 } };

  it.each([
    { agentSlug: "device-health-sample" },
    { agentSlug: "intune-device-health" },
    { agentSlug: "os-update-posture", executedOn: { kind: "sandbox" as const, sandboxId: "mini-pc", name: "Mini PC", organizationId: "org-1", model: "llama3.1" } },
  ])("keeps a failed $agentSlug run out of desktop provider recovery", async (source) => {
    const run = createAwaitingConfirmationRun({
      ...source, status: "failed", plan: undefined, providerId: "ollama", model: "llama3.1", error: CONTEXT_ERROR, ...FIT,
    });
    const getModelFitContextWindow = vi.fn(async () => 65536);
    const bridge = makeMockBridge({ getModelFitContextWindow }, createMockAppState({ runs: [run] }));
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    expect(await screen.findByRole("region", { name: "Run status" })).toBeVisible();
    expect(screen.queryByRole("region", { name: "llama3.1 cannot fit this run" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Run with Codex" })).toBeNull();
    expect(getModelFitContextWindow).not.toHaveBeenCalled();
  });

  it.each([
    "",
    "The proposal could not be checked against the tenant before applying, so nothing was applied. ",
  ])("uses kept-context recovery even with a stored model fit issue: %j", async (wrapper) => {
    const error = wrapper + "Ollama could not load llama3.1 with the 45,056 token context size kept from an earlier request, usually because free memory ran out. Ollama said: out of memory";
    const providers = mockProviders.map((provider) => provider.id === "ollama"
      ? { ...provider, models: ["llama3.1", "gpt-oss:20b"] }
      : provider);
    const run = createAwaitingConfirmationRun({ status: "failed", plan: undefined, providerId: "ollama", model: "llama3.1", tenantId: "tenant-1", error, ...FIT });
    const getModelFitContextWindow = vi.fn(async () => 65536);
    const bridge = makeMockBridge({ getModelFitContextWindow }, createMockAppState({ providers, runs: [run] }));
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    expect(await screen.findByText("Ollama failed with a kept context size")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "llama3.1 cannot fit this run" })).not.toBeInTheDocument();
    expect(getModelFitContextWindow).not.toHaveBeenCalled();
  });

  it("offers the ready hosted provider with its location label, accepts in the run review, and reruns with it", async () => {
    const user = userEvent.setup();
    const run = createAwaitingConfirmationRun({ status: "failed", plan: undefined, providerId: "ollama", model: "llama3.1", tenantId: "tenant-1", error: CONTEXT_ERROR, ...FIT });
    const bridge = makeMockBridge({}, createMockAppState({ installedAgents: [createMockAgent({ slug: run.agentSlug, mode: "write" })], runs: [run] }));
    renderWithPreflight(run.id, bridge);
    const notice = await screen.findByRole("region", { name: "llama3.1 cannot fit this run" });
    expect(within(notice).getByText("This run needs about 40,652 tokens. llama3.1 is set to 16,384.")).toBeInTheDocument();
    expect(within(notice).getByText("Codex · location set by your account")).toBeInTheDocument();
    await user.click(within(notice).getByRole("button", { name: "Run with Codex" }));

    // The run review is the accept step: it names the provider, where prompts go and why.
    const dialog = await screen.findByRole("dialog", { name: /Review run/ });
    expect(within(dialog).getByText("llama3.1 could not fit the last run, so this run uses Codex. This run only: the agent keeps its model for later runs.")).toBeInTheDocument();
    expect(within(dialog).getByText(/leave this device through Codex; location set by your account/)).toBeInTheDocument();
    // A write agent still stops at the diff.
    expect(within(dialog).getByText("Pauses for a diff and typed confirmation before anything is applied.")).toBeInTheDocument();
    expect(bridge.startRun).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Prepare changes" }));
    // Pinned to the organization the review showed, so a switch before admission cannot move it.
    await waitFor(() => expect(bridge.startRun).toHaveBeenCalledWith(run.agentSlug, expect.objectContaining({ providerId: "openai", model: "gpt-5", tenantId: "tenant-1", bindProviderEndpoint: true, expectedProviderDestination: "dest-openai" })));
  });

  it.each([
    "Nothing was applied: The proposal could not be checked against the tenant before applying, so nothing was applied. ",
    'MXC script agent "intune-device-posture-auditor" failed: Error: llm.complete: ',
  ])("keeps the recovery card and offers on-device alternatives for an older reasoning-only failure wrapped with %s", async (prefix) => {
    const run = createAwaitingConfirmationRun({
      status: "failed", plan: undefined, providerId: "ollama", model: "llama3.1",
      error: prefix + REASONING_ERROR,
    });
    const providers = mockProviders.map((provider) => provider.id === "ollama"
      ? { ...provider, models: ["llama3.1", "cloud-alias", "qwen:32b-cloud", "qwen:4b", "custom"], remoteModels: ["cloud-alias"] }
      : provider);
    const getModelFitContextWindow = vi.fn();
    const bridge = makeMockBridge({ getModelFitContextWindow }, createMockAppState({ providers, runs: [run] }));
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });

    const notice = await screen.findByRole("region", { name: "llama3.1 reasoned without answering" });
    expect(screen.getByText("Model reasoned without answering")).toBeInTheDocument();
    expect(screen.getByText(/run it with another model below/)).toBeInTheDocument();
    expect(screen.queryByText(/pick a model that answers without reasoning in Settings/)).not.toBeInTheDocument();
    expect(within(notice).getByText("Run this agent with another model")).toBeInTheDocument();
    expect(within(notice).getByRole("button", { name: "Use qwen:4b" })).toBeInTheDocument();
    expect(within(notice).getByRole("button", { name: "Use custom" })).toBeInTheDocument();
    expect(within(notice).queryByRole("button", { name: /Use (llama3\.1|cloud-alias|qwen:32b-cloud)/ })).toBeNull();
    expect(within(notice).queryByText(/context|tokens/i)).toBeNull();
    expect(getModelFitContextWindow).not.toHaveBeenCalled();
  });

  it("requires hosted review for a reasoning-only write rerun and still waits for diff confirmation", async () => {
    const user = userEvent.setup();
    const run = createAwaitingConfirmationRun({
      status: "failed", plan: undefined, providerId: "ollama", model: "llama3.1", tenantId: "tenant-1",
      failureCause: "reasoning-without-answer", error: REASONING_ERROR,
    });
    const proposed = createAwaitingConfirmationRun({
      id: "hosted-rerun", agentSlug: run.agentSlug, providerId: "openai", model: "gpt-5", tenantId: "tenant-1",
    });
    const state = createMockAppState({ installedAgents: [createMockAgent({ slug: run.agentSlug, mode: "write" })], runs: [run] });
    let runs = [run];
    const bridge = makeMockBridge({
      startRun: vi.fn(async () => { runs = [proposed, run]; return proposed; }),
      getAppState: vi.fn(async () => ({ ...state, runs })),
    }, state);
    renderWithPreflight(run.id, bridge);

    const notice = await screen.findByRole("region", { name: "llama3.1 reasoned without answering" });
    expect(within(notice).getByText("Codex · location set by your account")).toBeInTheDocument();
    await user.click(within(notice).getByRole("button", { name: "Run with Codex" }));
    const review = await screen.findByRole("dialog", { name: "Review run" });
    expect(within(review).getByText(/llama3\.1 reasoned without answering on the last run, so this run uses Codex/)).toBeInTheDocument();
    expect(within(review).getByText(/leave this device through Codex; location set by your account/)).toBeInTheDocument();
    expect(bridge.startRun).not.toHaveBeenCalled();
    await user.click(within(review).getByRole("button", { name: "Prepare changes" }));
    expect(bridge.startRun).toHaveBeenCalledWith(run.agentSlug, expect.objectContaining({
      providerId: "openai", model: "gpt-5", tenantId: "tenant-1", bindProviderEndpoint: true, expectedProviderDestination: "dest-openai",
    }));
    expect(await screen.findByRole("button", { name: "Apply 2 changes" })).toBeDisabled();
    expect(bridge.confirmRun).not.toHaveBeenCalled();
  });

  it.each([
    { ollamaCloud: true },
    { ollamaOffDevice: true as const },
  ])("keeps the reasoning card without an offer for an off-device run: %j", async (destination) => {
    const run = createAwaitingConfirmationRun({
      status: "failed", plan: undefined, providerId: "ollama", model: "llama3.1", error: REASONING_ERROR, ...destination,
    });
    const bridge = makeMockBridge({}, createMockAppState({ runs: [run] }));
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    expect(await screen.findByText("Model reasoned without answering")).toBeInTheDocument();
    expect(screen.getByText(/pick a model that answers without reasoning in Settings → LLM Providers, then re-run/)).toBeInTheDocument();
    expect(screen.queryByText(/run it with another model below/)).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "llama3.1 reasoned without answering" })).toBeNull();
  });

  it("keeps the full reasoning recovery when no other model is available", async () => {
    const run = createAwaitingConfirmationRun({
      status: "failed", plan: undefined, providerId: "ollama", model: "llama3.1", error: REASONING_ERROR,
    });
    const providers = mockProviders.filter((provider) => provider.id === "ollama");
    const bridge = makeMockBridge({}, createMockAppState({ providers, runs: [run] }));
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });

    const notice = await screen.findByRole("region", { name: "llama3.1 reasoned without answering" });
    expect(within(notice).queryByText("Run this agent with another model")).not.toBeInTheDocument();
    expect(screen.getByText(/pick a model that answers without reasoning in Settings/)).toBeInTheDocument();
  });

  it("shows one recovery for a typed context failure: the notice, not also the remediation text", async () => {
    const run = createAwaitingConfirmationRun({ status: "failed", plan: undefined, providerId: "ollama", model: "llama3.1", tenantId: "tenant-1", error: CONTEXT_ERROR, ...FIT,
      failureReason: { code: "context-too-small", promptTokens: 40000, answerTokens: 652, neededTokens: 40652, limitTokens: 16384, model: "llama3.1" } });
    const bridge = makeMockBridge({}, createMockAppState({ runs: [run] }));
    renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
    expect(await screen.findByRole("region", { name: "llama3.1 cannot fit this run" })).toBeInTheDocument();
    expect(screen.queryByText("Prompt larger than the model's context")).toBeNull();
  });

  it("does not start a model fit rerun when the review cannot read where the provider is reached", async () => {
    const user = userEvent.setup();
    const run = createAwaitingConfirmationRun({ status: "failed", plan: undefined, providerId: "ollama", model: "llama3.1", tenantId: "tenant-1", error: CONTEXT_ERROR, ...FIT });
    const bridge = makeMockBridge({ getProviderDestination: vi.fn(async () => { throw new Error("no answer"); }) }, createMockAppState({ installedAgents: [createMockAgent({ slug: run.agentSlug, mode: "read" })], runs: [run] }));
    renderWithPreflight(run.id, bridge);
    await user.click(within(await screen.findByRole("region", { name: "llama3.1 cannot fit this run" })).getByRole("button", { name: "Run with Codex" }));
    const dialog = await screen.findByRole("dialog", { name: /Review run/ });
    expect(await within(dialog).findByText("OpenAdminOS could not read where Codex is reached, so this run cannot start. Close the review and choose the provider again.")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Start run" })).toBeDisabled();
    expect(bridge.startRun).not.toHaveBeenCalled();
  });

  it("asks the host to check a larger local model again before the rerun", async () => {
    const user = userEvent.setup();
    const providers = mockProviders.map((provider) => (provider.id === "ollama" ? { ...provider, models: ["llama3.1", "gpt-oss:20b"] } : provider));
    const run = createAwaitingConfirmationRun({ status: "failed", plan: undefined, providerId: "ollama", model: "openadmin-8b", tenantId: "tenant-1", error: CONTEXT_ERROR, modelFit: { ...FIT.modelFit, model: "openadmin-8b" } });
    const bridge = makeMockBridge({ getModelFitContextWindow: vi.fn(async () => 65536) }, createMockAppState({ providers, installedAgents: [createMockAgent({ slug: run.agentSlug, mode: "read" })], runs: [run] }));
    renderWithPreflight(run.id, bridge);
    const notice = await screen.findByRole("region", { name: "OpenAdmin 8B cannot fit this run" });
    const useLocalModel = await within(notice).findByRole("button", { name: "Use gpt-oss:20b" });
    expect(within(notice).getByText("Reported context window: 65,536 tokens.")).toBeInTheDocument();
    expect(bridge.getModelFitContextWindow).toHaveBeenCalledWith("ollama", "gpt-oss:20b");
    await user.click(useLocalModel);
    const dialog = await screen.findByRole("dialog", { name: /Review run/ });
    await user.click(within(dialog).getByRole("button", { name: "Start run" }));
    await waitFor(() => expect(bridge.startRun).toHaveBeenCalledWith(run.agentSlug, expect.objectContaining({ providerId: "ollama", model: "gpt-oss:20b", requireOnDeviceModel: true })));
  });

  it("blocks a reviewed on-device rerun when its Ollama model is now a Cloud alias", async () => {
    const user = userEvent.setup();
    const run = createAwaitingConfirmationRun({
      status: "failed", plan: undefined, providerId: "ollama", model: "alias",
      tenantId: "tenant-1", requireOnDeviceModel: true,
      providerEndpointBinding: { endpoint: "http://127.0.0.1:11434", scope: "model-fit" },
    });
    const providers = mockProviders.map((provider) => provider.id === "ollama"
      ? { ...provider, models: ["alias", "llama3.1"], remoteModels: ["alias"] }
      : provider);
    const bridge = makeMockBridge({}, createMockAppState({ providers, runs: [run] }));
    renderWithPreflight(run.id, bridge);
    await user.click(await screen.findByRole("button", { name: "Run again" }));
    const dialog = await screen.findByRole("dialog", { name: "Review run" });
    expect(within(dialog).getByText("alias is unavailable for an on-device rerun. Choose a model that runs on this device.")).toBeInTheDocument();
    expect(within(dialog).queryByText(/Prompts stay on this device/)).toBeNull();
    expect(within(dialog).getByRole("button", { name: "Prepare changes" })).toBeDisabled();
    expect(bridge.startRun).not.toHaveBeenCalled();
  });

  it.each([
    { error: CONTEXT_ERROR, ...FIT },
    { error: REASONING_ERROR, failureCause: "reasoning-without-answer" as const },
  ])("keeps a failed dry run a dry run when it is run again with another provider: %j", async (failure) => {
    const user = userEvent.setup();
    const run = createAwaitingConfirmationRun({ status: "failed", plan: undefined, dryRun: true, providerId: "ollama", model: "llama3.1", tenantId: "tenant-1", ...failure });
    const bridge = makeMockBridge({}, createMockAppState({ installedAgents: [createMockAgent({ slug: run.agentSlug, mode: "write" })], runs: [run] }));
    renderWithPreflight(run.id, bridge);
    await user.click(await screen.findByRole("button", { name: "Run with Codex" }));
    const dialog = await screen.findByRole("dialog", { name: /Review dry run/ });
    await user.click(within(dialog).getByRole("button", { name: /Start/ }));
    await waitFor(() => expect(bridge.startRun).toHaveBeenCalledWith(run.agentSlug, expect.objectContaining({ dryRun: true, providerId: "openai" })));
  });

  it("keeps a model fit rerun's safeguards when it is run again", async () => {
    const user = userEvent.setup();
    const run = { ...createAwaitingConfirmationRun({ status: "failed", plan: undefined, providerId: "ollama", model: "llama3.1", tenantId: "tenant-1", error: "OpenAdminOS could not confirm that llama3.1 still runs on this device, so nothing was sent to it. Start the run again." }),
      requireOnDeviceModel: true as const, providerEndpointBinding: { endpoint: "http://127.0.0.1:11434", scope: "model-fit" as const } };
    const bridge = makeMockBridge({}, createMockAppState({ installedAgents: [createMockAgent({ slug: run.agentSlug, mode: "read" })], runs: [run] }));
    renderWithPreflight(run.id, bridge);
    await user.click(await screen.findByRole("button", { name: "Run again" }));
    const dialog = await screen.findByRole("dialog", { name: /Review run/ });
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Start run" })).toBeEnabled());
    await user.click(within(dialog).getByRole("button", { name: "Start run" }));
    await waitFor(() => expect(bridge.startRun).toHaveBeenCalledWith(run.agentSlug, expect.objectContaining({
      providerId: "ollama", model: "llama3.1", requireOnDeviceModel: true, bindProviderEndpoint: true, expectedProviderDestination: "dest-ollama", tenantId: "tenant-1",
    })));
  });

  it("keeps Run again on the run's own provider", async () => {
    const user = userEvent.setup();
    const run = createAwaitingConfirmationRun({ status: "failed", plan: undefined, providerId: "ollama", model: "llama3.1", tenantId: "tenant-1", error: CONTEXT_ERROR, ...FIT });
    const bridge = makeMockBridge({}, createMockAppState({ installedAgents: [createMockAgent({ slug: run.agentSlug, mode: "read" })], runs: [run] }));
    renderWithPreflight(run.id, bridge);
    await user.click(await screen.findByRole("button", { name: "Run again" }));
    const dialog = await screen.findByRole("dialog", { name: /Review run/ });
    expect(within(dialog).queryByText(/could not fit the last run/)).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "Start run" }));
    await waitFor(() => expect(bridge.startRun).toHaveBeenCalledWith(run.agentSlug, expect.objectContaining({ providerId: "ollama", model: "llama3.1" })));
  });

  it("keeps the chosen provider through Run in the active organization, and drops it on Cancel", async () => {
    const user = userEvent.setup();
    const fabrikam = { ...createMockAppState().tenants[0]!, id: "tenant-2", displayName: "Fabrikam" };
    const run = createAwaitingConfirmationRun({ status: "failed", plan: undefined, providerId: "ollama", model: "llama3.1", tenantId: "tenant-2", error: CONTEXT_ERROR, ...FIT });
    const state = createMockAppState({ tenants: [createMockAppState().tenants[0]!, fabrikam], installedAgents: [createMockAgent({ slug: run.agentSlug, mode: "read" })], runs: [run] });
    const bridge = makeMockBridge({}, state);
    const first = renderWithPreflight(run.id, bridge);
    const notice = await screen.findByRole("region", { name: "llama3.1 cannot fit this run" });
    // Cancel drops the choice: a later Run again keeps the run's own provider.
    await user.click(within(notice).getByRole("button", { name: "Run with Codex" }));
    await user.click(within(await screen.findByRole("dialog", { name: /This run was in Fabrikam/ })).getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Run again" }));
    await user.click(within(await screen.findByRole("dialog", { name: /This run was in Fabrikam/ })).getByRole("button", { name: "Run in Contoso IT" }));
    let review = await screen.findByRole("dialog", { name: /Review run/ });
    expect(within(review).queryByText(/could not fit the last run/)).toBeNull();
    first.unmount();

    renderWithPreflight(run.id, bridge);
    await user.click(within(await screen.findByRole("region", { name: "llama3.1 cannot fit this run" })).getByRole("button", { name: "Run with Codex" }));
    await user.click(within(await screen.findByRole("dialog", { name: /This run was in Fabrikam/ })).getByRole("button", { name: "Run in Contoso IT" }));
    review = await screen.findByRole("dialog", { name: /Review run/ });
    expect(within(review).getByText(/could not fit the last run, so this run uses Codex/)).toBeInTheDocument();
    await user.click(within(review).getByRole("button", { name: "Start run" }));
    await waitFor(() => expect(bridge.startRun).toHaveBeenCalledWith(run.agentSlug, expect.objectContaining({ providerId: "openai", model: "gpt-5" })));
  });

  it("does not offer anything for a run on a remote-backed model of a local server", async () => {
    const providers = mockProviders.map((provider) => (provider.id === "ollama" ? { ...provider, remoteModels: ["llama3.1"] } : provider));
    const run = createAwaitingConfirmationRun({ status: "failed", plan: undefined, providerId: "ollama", model: "llama3.1", tenantId: "tenant-1", error: CONTEXT_ERROR, ...FIT });
    const bridge = makeMockBridge({}, createMockAppState({ providers, installedAgents: [createMockAgent({ slug: run.agentSlug, mode: "read" })], runs: [run] }));
    renderWithPreflight(run.id, bridge);
    await screen.findByRole("button", { name: "Run again" });
    expect(screen.queryByRole("region", { name: /cannot fit this run/ })).toBeNull();
  });

  it("does not offer a hosted provider for a failure that is not about the context, or a run on a hosted provider", async () => {
    const run = createAwaitingConfirmationRun({ status: "failed", plan: undefined, providerId: "ollama", model: "llama3.1", tenantId: "tenant-1", error: "Ollama not reachable at http://127.0.0.1:11434: connect ECONNREFUSED" });
    const hosted = createAwaitingConfirmationRun({ id: "run-hosted", status: "failed", plan: undefined, providerId: "openai", model: "gpt-5", tenantId: "tenant-1", error: CONTEXT_ERROR });
    const bridge = makeMockBridge({}, createMockAppState({ installedAgents: [createMockAgent({ slug: run.agentSlug, mode: "read" })], runs: [run, hosted] }));
    const { unmount } = renderWithPreflight(run.id, bridge);
    await screen.findByRole("button", { name: "Run again" });
    expect(screen.queryByRole("region", { name: /cannot fit this run/ })).toBeNull();
    unmount();
    renderWithPreflight(hosted.id, bridge);
    await screen.findByRole("button", { name: "Run again" });
    expect(screen.queryByRole("region", { name: /cannot fit this run/ })).toBeNull();
  });
});
