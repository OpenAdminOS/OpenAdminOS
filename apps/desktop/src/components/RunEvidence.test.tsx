import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { RunEvidencePreview, RunEvidenceSelection, RunRecord } from "@openadminos/agent-sdk";
import { expect, it, vi } from "vitest";
import { RunEvidenceAction, RunEvidencePanel } from "./RunEvidence";

const preview: RunEvidencePreview = {
  runId: "run-1", conversationId: "chat-1", tenantId: "tenant-1", digest: "a".repeat(64),
  finishedAt: "2026-12-28T13:55:00Z", total: 3, omitted: 0, thresholds: "", rows: [],
  summary: { title: "MFA gap audit", fields: [
    { key: "r0", label: "Reported accounts", value: 35 },
    { key: "r1", label: "Without usable MFA", value: 28 },
    { key: "r2", label: "Admins without usable MFA", value: 3 },
  ] },
};
const selection: RunEvidenceSelection = { runId: preview.runId, digest: preview.digest, rowIds: ["r0", "r2"] };
const context = { organization: "Contoso", destination: "Hosted · Test provider" };

it("offers follow-up on an eligible linked report and keeps the device count rule", async () => {
  const user = userEvent.setup();
  const onSelect = vi.fn();
  const run: RunRecord = {
    id: preview.runId, agentSlug: "mfa-gap-audit", tenantId: preview.tenantId, status: "completed",
    queuedAt: preview.finishedAt, finishedAt: preview.finishedAt, logs: [], steps: [],
    chatSource: { conversationId: preview.conversationId, accountId: "account", requestId: "request", fingerprint: "key" },
  };
  const renderAction = (value: RunRecord, allowSummary = true) =>
    <RunEvidenceAction run={value} allowSummary={allowSummary} disabled={false} onSelect={onSelect} />;
  const view = render(renderAction(run));
  await user.click(screen.getByRole("button", { name: "Ask about this result" }));
  expect(onSelect).toHaveBeenCalledOnce();
  view.rerender(renderAction(run, false));
  expect(screen.queryByRole("button")).toBeNull();
  for (const change of [{ chatSource: undefined }, { status: "failed" as const }, { dryRun: true }]) {
    view.rerender(renderAction({ ...run, ...change }));
    expect(screen.queryByRole("button")).toBeNull();
  }
  view.rerender(renderAction({ ...run, agentSlug: "find-inactive-devices",
    result: { inactiveCounts: { warn: 0, stale: 0, retire: 0 } } }));
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByText("0 inactive devices")).toBeVisible();
});

it("shows only the report counts, changes selection by key and offers questions without submitting", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  const onAsk = vi.fn();
  const submit = vi.fn();
  const draw = (locked: boolean, selected = selection) => (
    <form onSubmit={event => { event.preventDefault(); submit(); }}>
      <RunEvidencePanel {...context} value={{ preview, selection: selected }} locked={locked} onChange={onChange} onAsk={onAsk} />
    </form>
  );
  const view = render(draw(false));
  const panel = within(screen.getByRole("region", { name: "Run evidence" }));
  expect(panel.getByText(/MFA gap audit · 2 of 3/)).toBeVisible();
  expect(panel.getByText(/Contoso · Hosted · Test provider · This question only/)).toBeVisible();
  expect(panel.getByText(/Run run-1/)).toHaveTextContent(new Date(preview.finishedAt).toLocaleString());
  expect(panel.getByRole("checkbox", { name: /Reported accounts.*35/ })).toBeChecked();
  expect(panel.queryByText(/Last sync|inactive devices/)).toBeNull();
  const gap = panel.getByRole("checkbox", { name: /Without usable MFA.*28/ });
  expect(gap).not.toBeChecked();
  await user.click(gap);
  expect(onChange).toHaveBeenLastCalledWith({ ...selection, rowIds: ["r0", "r2", "r1"] });
  await user.click(panel.getByRole("checkbox", { name: /Admins without usable MFA.*3/ }));
  expect(onChange).toHaveBeenLastCalledWith({ ...selection, rowIds: ["r0"] });
  const ask = panel.getByRole("button", { name: "Which accounts should I prioritize?" });
  await user.click(ask);
  expect(onAsk).toHaveBeenCalledExactlyOnceWith("Which accounts should I prioritize?");
  expect(submit).not.toHaveBeenCalled();
  view.rerender(draw(false, { ...selection, rowIds: [] }));
  expect(ask).toBeDisabled();
  expect(panel.getByText(/Select at least one count/)).toBeVisible();
  view.rerender(draw(true));
  for (const control of [...panel.getAllByRole("button"), ...panel.getAllByRole("checkbox")]) {
    expect(control).toBeDisabled();
  }
  view.rerender(draw(false));
  await user.click(panel.getByRole("button", { name: "Remove" }));
  expect(onChange).toHaveBeenLastCalledWith(null);
  expect(submit).not.toHaveBeenCalled();
});

it("keeps device rows out of a summary preview and hides draft suggestions while editing", () => {
  const report: RunEvidencePreview = {
    ...preview, summary: { title: "Compliance overview", fields: [{ key: "r0", label: "Noncompliant", value: 0 }] },
    total: 1, rows: [{ key: "r0", device: "PRIVATE-DEVICE", ownership: "Unknown", lastSync: "Unknown" }],
  };
  const value = { preview: report, selection: { ...selection, rowIds: ["r0"] } };
  const view = render(<RunEvidencePanel {...context} value={value} locked={false} onChange={vi.fn()} />);
  expect(screen.queryByText("PRIVATE-DEVICE")).toBeNull();
  expect(screen.getByRole("checkbox", { name: "Noncompliant 0" })).toBeChecked();
  expect(screen.queryByRole("group", { name: "Draft a question" })).toBeNull();
  view.rerender(<RunEvidencePanel {...context} value={value} locked={false} onChange={vi.fn()} onAsk={vi.fn()} />);
  expect(screen.getByRole("button", { name: "What should I check first?" })).toBeVisible();
});

it("keeps the original device preview and omits the count prompts", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  const devices: RunEvidencePreview = { ...preview, summary: undefined, total: 1, thresholds: "Stale after 90 days",
    rows: [{ key: "r0", device: "FIN-05", ownership: "Company", lastSync: "2026-01-21" }] };
  render(<RunEvidencePanel {...context} locked={false} onChange={onChange} onAsk={vi.fn()}
    value={{ preview: devices, selection: { ...selection, rowIds: ["r0"] } }} />);
  expect(screen.getByText("Find inactive devices · 1 of 1 selected")).toBeVisible();
  expect(screen.getByText(/Stale after 90 days/)).toBeVisible();
  expect(screen.getAllByRole("button")).toHaveLength(1);
  await user.click(screen.getByRole("checkbox", { name: /FIN-05 Company Last sync 2026-01-21/ }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...selection, rowIds: [] });
});
