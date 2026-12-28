import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router";
import { expect, it, vi } from "vitest";
import type { IncidentNote, RunRecord } from "@openadminos/agent-sdk";
import IntuneChat from "../pages/IntuneChat";
import { incidentScope } from "../shared/incidents";
import {
  createMockAgent, createMockAppState, makeMockBridge, mockTenant, renderRoute, renderWithAppState,
} from "../test/test-utils";
import { IncidentNotes } from "./IncidentNotes";

const tenant = { ...mockTenant, connectionId: "connection-1" };
const scope = incidentScope(tenant);
const agent = createMockAgent({ slug: "stale-guest-cleanup", name: "Stale guest cleanup" });
const then = "2026-12-01T10:00:00Z";
const run: RunRecord = {
  id: "current", tenantId: tenant.id, agentSlug: agent.slug, status: "completed", queuedAt: then,
  finishedAt: then, steps: [], logs: [], confirmedAt: then, result: { successCount: 1 },
  briefSource: { mode: "write", homeAccountId: tenant.homeAccountId, connectionId: tenant.connectionId },
};
const previous: IncidentNote = {
  runId: "earlier", agentSlug: agent.slug, note: "Confirmed ownership with the guest sponsor.",
  outcome: "Guests verified", revision: "earlier-v1", updatedAt: then,
};
const unrelated: IncidentNote = {
  ...previous, agentSlug: "compliance-overview", runId: "unrelated", note: "Device recovery notes.",
};
const snapshot = createMockAppState({
  tenants: [tenant], runs: [run, { ...run, id: previous.runId }], installedAgents: [agent],
  incidentSubjects: [previous.agentSlug, unrelated.agentSlug],
});

it("opens only the suggested workflow's earlier resolutions in Chat, without starting it or sending the notes", async () => {
  const user = userEvent.setup();
  const conversation = {
    id: "work", title: "Guest access", tenantId: tenant.id, scopeKind: "single-tenant" as const,
    createdAt: then, updatedAt: then,
  };
  const bridge = makeMockBridge({
    listIntuneChatConversations: vi.fn(async () => [conversation]),
    getIntuneChatMessages: vi.fn(async () => [{
      id: "suggestion", conversationId: conversation.id, role: "assistant" as const,
      status: "completed" as const, createdAt: then, content: "Review this guest workflow.",
      agentSuggestions: [{
        agentSlug: agent.slug, agentName: agent.name, mode: agent.mode,
        reason: "Requested change", confidence: 1, scopes: agent.scopes,
      }],
    }]),
    listIncidentNotes: vi.fn(async () => [previous, unrelated]),
    saveIncidentNote: vi.fn(),
  }, snapshot);
  renderRoute(<IntuneChat />, { path: "/chat/:conversationId", route: "/chat/work", bridge });
  expect(await screen.findByRole("button", { name: "Prepare changes" })).toBeVisible();
  expect(bridge.listIncidentNotes).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Resolution notes · 1" }));
  const drawer = within(await screen.findByRole("dialog", { name: "Resolution notes" }));
  expect(bridge.listIncidentNotes).toHaveBeenCalledExactlyOnceWith(scope);
  expect(await drawer.findByText(previous.note)).toBeVisible();
  expect(drawer.getByText("Guests verified when recorded")).toBeVisible();
  expect(drawer.queryByText(unrelated.note)).toBeNull();
  expect(drawer.getByRole("button", { name: "Open source run" })).toBeVisible();
  expect(drawer.queryByRole("button", { name: "Use as draft" })).toBeNull();
  expect(bridge.startRun).not.toHaveBeenCalled();
  expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
  expect(bridge.saveIncidentNote).not.toHaveBeenCalled();
});

it("copies into an empty incident draft, requires explicit save, and confirms deletion against the saved revision", async () => {
  const user = userEvent.setup();
  const edited = previous.note + " Access removed.";
  const saved = { ...previous, note: edited, revision: "current-v1", runId: run.id };
  const save = vi.fn().mockResolvedValueOnce([saved, previous]).mockResolvedValueOnce([previous]);
  const bridge = makeMockBridge({
    listIncidentNotes: vi.fn(async () => [previous, unrelated]), saveIncidentNote: save,
  }, snapshot);
  renderWithAppState(<IncidentNotes run={run} />, { bridge });
  await user.click(await screen.findByRole("button", { name: /Incident record/ }));
  const drawer = within(await screen.findByRole("dialog", { name: "Incident record" }));
  const draft = drawer.getByRole("textbox", { name: "What happened and what worked?" });
  const useDraft = await drawer.findByRole("button", { name: "Use as draft" });
  const submit = drawer.getByRole("button", { name: "Save resolution" });
  expect(submit).toBeDisabled();
  await user.click(useDraft);
  expect(draft).toHaveValue(previous.note);
  expect(useDraft).toBeDisabled();
  await user.type(draft, " Access removed. ");
  expect(save).not.toHaveBeenCalled();
  await user.click(submit);
  expect(save).toHaveBeenCalledExactlyOnceWith(scope, run.id, edited, undefined);
  expect(await drawer.findByText("Resolution note saved on this device.")).toBeVisible();
  expect(draft).toHaveValue(edited);
  expect(submit).toBeDisabled();
  const current = within(draft.closest("section")!);
  await user.click(current.getByRole("button", { name: "Delete note" }));
  await user.click(current.getByRole("button", { name: "Keep note" }));
  expect(save).toHaveBeenCalledTimes(1);
  await user.click(current.getByRole("button", { name: "Delete note" }));
  await user.click(current.getByRole("button", { name: "Confirm deletion" }));
  expect(save).toHaveBeenLastCalledWith(scope, run.id, null, saved.revision);
  expect(await drawer.findByText("Note deleted.")).toBeVisible();
  expect(draft).toHaveValue("");
  expect(drawer.getByText(previous.note)).toBeVisible();
  expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
  expect(bridge.startRun).not.toHaveBeenCalled();
});

it("keeps the editor's original revision for save and delete when deleting another note returns a newer copy", async () => {
  const user = userEvent.setup();
  const original = { ...previous, runId: run.id, note: "Initial review.", revision: "v1" };
  const external = { ...original, note: "Other window's review.", revision: "v2" };
  const conflict = "This resolution note changed. Reopen the notes and review the latest version.";
  const save = vi.fn().mockResolvedValueOnce([external])
    .mockRejectedValue(new Error("Error invoking remote method 'openadminos:save-incident-note': Error: " + conflict));
  const bridge = makeMockBridge({
    listIncidentNotes: vi.fn().mockResolvedValueOnce([original, previous]).mockResolvedValue([external]),
    saveIncidentNote: save,
  }, snapshot);
  renderWithAppState(<IncidentNotes run={run} />, { bridge });
  const open = async () => user.click(await screen.findByRole("button", { name: /Incident record/ }));
  await open();
  const drawer = within(await screen.findByRole("dialog"));
  const draft = drawer.getByRole("textbox");
  await user.type(draft, " My edits.");
  const earlier = within(drawer.getByRole("article"));
  await user.click(earlier.getByRole("button", { name: "Delete note" }));
  await user.click(earlier.getByRole("button", { name: "Confirm deletion" }));
  expect(save).toHaveBeenCalledExactlyOnceWith(scope, previous.runId, null, previous.revision);
  await user.click(drawer.getByRole("button", { name: "Save resolution" }));
  expect(save).toHaveBeenLastCalledWith(scope, run.id, "Initial review. My edits.", original.revision);
  expect((await drawer.findByRole("alert")).textContent).toBe(conflict);
  await user.click(drawer.getByRole("button", { name: "Delete note" }));
  await user.click(drawer.getByRole("button", { name: "Confirm deletion" }));
  expect(save).toHaveBeenLastCalledWith(scope, run.id, null, original.revision);
  expect(draft).toHaveValue("Initial review. My edits.");
  await user.click(drawer.getByRole("button", { name: "Close drawer" }));
  await user.click(drawer.getByRole("button", { name: "Discard changes" }));
  await open();
  expect(await screen.findByRole("textbox")).toHaveValue(external.note);
  await user.type(screen.getByRole("textbox"), " Reviewed.");
  await user.click(screen.getByRole("button", { name: "Save resolution" }));
  expect(save).toHaveBeenLastCalledWith(scope, run.id, external.note + " Reviewed.", external.revision);
});

it("guards unsaved changes on Escape, drawer close and source navigation, and restores keyboard focus", async () => {
  const user = userEvent.setup();
  const bridge = makeMockBridge({
    listIncidentNotes: vi.fn(async () => [previous]), saveIncidentNote: vi.fn(),
  }, snapshot);
  renderWithAppState(<Routes>
    <Route path="/" element={<IncidentNotes run={run} />} />
    <Route path={"/runs/" + previous.runId} element={<p>Earlier run</p>} />
  </Routes>, { bridge });
  await user.click(await screen.findByRole("button", { name: /Incident record/ }));
  const drawer = within(await screen.findByRole("dialog"));
  await user.click(drawer.getByRole("button", { name: "Use as draft" }));
  await user.keyboard("{Escape}");
  expect(drawer.getByRole("alert")).toHaveTextContent("Discard unsaved changes");
  expect(drawer.getByRole("button", { name: "Continue editing" })).toHaveFocus();
  await user.keyboard("{Escape}");
  expect(drawer.getByRole("textbox")).toHaveFocus();
  expect(drawer.getByRole("textbox")).toHaveValue(previous.note);
  await user.click(drawer.getByRole("button", { name: "Close drawer" }));
  await user.click(drawer.getByRole("button", { name: "Continue editing" }));
  expect(drawer.getByRole("textbox")).toHaveValue(previous.note);
  await user.click(drawer.getByRole("button", { name: "Open source run" }));
  expect(screen.queryByText("Earlier run")).toBeNull();
  await user.click(drawer.getByRole("button", { name: "Discard changes" }));
  expect(await screen.findByText("Earlier run")).toBeVisible();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(bridge.saveIncidentNote).not.toHaveBeenCalled();
});

it("clears a pending discard and its draft on account change", async () => {
  const user = userEvent.setup();
  let active = snapshot;
  let changed!: () => void;
  const bridge = makeMockBridge({
    getAppState: vi.fn(async () => active),
    onAppStateChanged(listener) {
      changed = () => listener({ reason: "switch" });
      return () => {};
    },
    listIncidentNotes: vi.fn(async () => []), saveIncidentNote: vi.fn(),
  }, snapshot);
  renderWithAppState(<IncidentNotes run={run} />, { bridge });
  const open = async () => user.click(await screen.findByRole("button", { name: /Incident record/ }));
  await open();
  await user.type(await screen.findByRole("textbox"), "Private draft.");
  await user.keyboard("{Escape}");
  expect(screen.getByRole("alert")).toHaveTextContent("Discard unsaved changes");
  active = { ...snapshot, tenants: [{ ...tenant, homeAccountId: "different-admin" }] };
  await act(async () => changed());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  active = snapshot;
  await act(async () => changed());
  await open();
  expect(screen.getByRole("textbox")).toHaveValue("");
  expect(bridge.saveIncidentNote).not.toHaveBeenCalled();
});

it("drops a pending read and closes visible notes on same-tenant account switches", async () => {
  const user = userEvent.setup();
  let active = snapshot;
  let changed!: () => void;
  let release!: (notes: IncidentNote[]) => void;
  const late = new Promise<IncidentNote[]>(resolve => { release = resolve; });
  const replacement = { ...tenant, homeAccountId: "different-admin" };
  const next = { ...previous, note: "Other admin's earlier work." };
  const bridge = makeMockBridge({
    getAppState: vi.fn(async () => active),
    onAppStateChanged(listener) {
      changed = () => listener({ reason: "switch" });
      return () => {};
    },
    listIncidentNotes: vi.fn(async (key: string) => key === scope ? late : [next]),
    saveIncidentNote: vi.fn(),
  }, snapshot);
  renderWithAppState(<IncidentNotes />, { bridge });
  const open = async () => user.click(await screen.findByRole("button", { name: /Resolution notes/ }));
  await open();
  expect(await screen.findByText("Updating notes…")).toBeVisible();
  active = { ...snapshot, tenants: [replacement] };
  await act(async () => changed());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await open();
  expect(bridge.listIncidentNotes).toHaveBeenLastCalledWith(incidentScope(replacement));
  expect(await screen.findByText(next.note)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Open source run" })).toBeNull();
  await act(async () => release([previous]));
  expect(screen.queryByText(previous.note)).toBeNull();
  expect(screen.getByText(next.note)).toBeVisible();
  active = snapshot;
  await act(async () => changed());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.queryByText(next.note)).toBeNull();
  expect(bridge.saveIncidentNote).not.toHaveBeenCalled();
});

it("retains the saved note and distinguishes a failed count refresh from a failed save", async () => {
  const user = userEvent.setup();
  const saved = { ...previous, runId: run.id };
  let savedOnDisk = false;
  const bridge = makeMockBridge({
    getAppState: vi.fn(async () => {
      if (savedOnDisk) throw new Error("Refresh unavailable.");
      return snapshot;
    }),
    listIncidentNotes: vi.fn(async () => []),
    saveIncidentNote: vi.fn(async () => { savedOnDisk = true; return [saved]; }),
  }, snapshot);
  renderWithAppState(<IncidentNotes run={run} />, { bridge });
  await user.click(await screen.findByRole("button", { name: /Incident record/ }));
  const drawer = within(await screen.findByRole("dialog", { name: "Incident record" }));
  await user.type(drawer.getByRole("textbox"), saved.note);
  await user.click(drawer.getByRole("button", { name: "Save resolution" }));
  expect(await drawer.findByText("Resolution note saved on this device.")).toBeVisible();
  expect(await drawer.findByRole("alert")).toHaveTextContent("Reload the window to refresh the count.");
  expect(bridge.saveIncidentNote).toHaveBeenCalledTimes(1);
  expect(drawer.getByRole("button", { name: "Save resolution" })).toBeDisabled();
});
