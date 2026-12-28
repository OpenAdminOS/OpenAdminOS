import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import type { MfaAccountNames, RunRecord } from "../shared/openAdminOS";
import { createMockAppState, installMockBridge, makeMockBridge, mockTenant, renderRoute } from "../test/test-utils";
import RunResult from "../pages/RunResult";
import { ResultPanel } from "./ResultPanel";

const time = "2026-12-01T10:00:00Z";
const run: RunRecord = {
  id: "mfa", agentSlug: "mfa-gap-audit", tenantId: mockTenant.id, status: "completed", queuedAt: time,
  finishedAt: time, logs: [], steps: [], briefSource: { mode: "read", homeAccountId: mockTenant.homeAccountId },
  result: {
    usersWithoutUsableMfa: Array.from({ length: 9 }, (_, i) => ({
      id: "object-" + i, isAdmin: i === 0, isMfaCapable: false, isMfaRegistered: false,
      userType: "Member", lastUpdatedDateTime: time,
    })),
    mfaGrantPolicies: [{ id: "policy", state: "enabled" }],
  },
};
const response: MfaAccountNames = { status: "ok", accounts: [
  { id: "object-8", name: "guest@example.org" }, { id: "object-0", name: "Local Name" },
] };
const show = () => screen.getByRole("button", { name: "Show account names" });

function setup() {
  const resolve = vi.fn(async (): Promise<MfaAccountNames> => response);
  const cancel = vi.fn(async () => {});
  installMockBridge(makeMockBridge({ resolveMfaAccountNames: resolve, cancelMfaAccountNames: cancel }));
  const user = userEvent.setup();
  return { user, resolve, cancel, ...render(<ResultPanel run={run} activeTenant={mockTenant} />) };
}

it("adds a display-only column next to ID across pages, keeps raw JSON unchanged and forgets names on hide", async () => {
  const saved = JSON.stringify(run);
  const { user, resolve, container } = setup();
  expect(resolve).not.toHaveBeenCalled();
  expect(screen.queryByText("Account name")).toBeNull();
  expect(screen.getByText("object-0")).toBeVisible();
  await user.click(show());
  expect(resolve).toHaveBeenCalledWith(run.id);
  const row = (await screen.findByText("Local Name")).closest("tr")!;
  expect(within(row).getAllByRole("cell").map(cell => cell.textContent)).toEqual([
    "object-0", "Local Name", "Member", "true", "false", "false", time,
  ]);
  expect(screen.getAllByText("Unavailable")).toHaveLength(7);
  expect(screen.getAllByText("Account name")).toHaveLength(1);
  await user.click(screen.getByRole("button", { name: "Next" }));
  expect(screen.getByText("guest@example.org")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Show raw" }));
  expect(JSON.parse(container.querySelector("pre")!.textContent!)).toEqual(run.result);
  expect(JSON.stringify(run)).toBe(saved);
  expect(resolve).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "Hide account names" }));
  expect(screen.queryByText("Account name")).toBeNull();
  expect(screen.queryByText("guest@example.org")).toBeNull();
  resolve.mockResolvedValueOnce({ status: "ok", accounts: [] });
  await user.click(show());
  expect(await screen.findByText("Unavailable")).toBeVisible();
  expect(resolve).toHaveBeenCalledTimes(2);
});

it("clears the column when the tenant, account, permission, or run changes and after reopening", async () => {
  const { user, rerender } = setup();
  for (const activeTenant of [undefined, { ...mockTenant, id: "other" }, { ...mockTenant, homeAccountId: "other" },
    { ...mockTenant, connectionId: "new" }, { ...mockTenant, grantedScopes: [] }]) {
    await user.click(show());
    expect(await screen.findByText("Local Name")).toBeVisible();
    rerender(<ResultPanel run={run} activeTenant={activeTenant} />);
    expect(screen.queryByText("Local Name")).toBeNull();
    expect(screen.queryByRole("button", { name: "Show account names" })).toBeNull();
    rerender(<ResultPanel run={run} activeTenant={mockTenant} />);
    expect(screen.queryByText("Local Name")).toBeNull();
  }
  await user.click(show());
  rerender(<ResultPanel run={{ ...run, id: "another" }} activeTenant={mockTenant} />);
  expect(screen.queryByText("Local Name")).toBeNull();
  await user.click(show());
  rerender(<></>);
  rerender(<ResultPanel run={run} activeTenant={mockTenant} />);
  expect(screen.queryByText("Local Name")).toBeNull();
});

it("can cancel a pending lookup and discards late replies on navigation and tenant changes", async () => {
  const { user, resolve, cancel, rerender } = setup();
  for (const action of ["cancel", "switch", "close"]) {
    let finish!: (value: MfaAccountNames) => void;
    resolve.mockReturnValueOnce(new Promise(done => { finish = done; }));
    await user.click(show());
    expect(screen.getByText(/Reading account names/)).toBeVisible();
    if (action === "cancel") await user.click(screen.getByRole("button", { name: "Cancel lookup" }));
    if (action === "switch") rerender(<ResultPanel run={run} />);
    if (action === "close") rerender(<></>);
    rerender(<ResultPanel run={run} activeTenant={mockTenant} />);
    await act(async () => { finish(response); });
    expect(screen.queryByText("Local Name")).toBeNull();
    expect(show()).toBeEnabled();
  }
  expect(cancel).toHaveBeenCalledTimes(3);
});

it("keeps the IDs readable during errors and offers retry without displaying raw errors", async () => {
  const { user, resolve } = setup();
  resolve.mockRejectedValueOnce(new Error("private@example.org")).mockResolvedValueOnce({ status: "permission" });
  await user.click(show());
  expect(await screen.findByText(/Couldn’t read the Entra/)).toBeVisible();
  expect(screen.queryByText(/private@example.org/)).toBeNull();
  expect(screen.getByText("object-0")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Retry lookup" }));
  expect(await screen.findByText(/Check Entra sign-in logs access/)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Retry lookup" }));
  expect(await screen.findByText("Local Name")).toBeVisible();
});

it("exports, shares and copies the original report while a name is visible", async () => {
  const user = userEvent.setup();
  const bridge = makeMockBridge({ resolveMfaAccountNames: async () => response }, createMockAppState({ runs: [run] }));
  renderRoute(<RunResult />, { path: "/runs/:id", route: "/runs/mfa", bridge });
  await user.click(await screen.findByRole("button", { name: "Show account names" }));
  for (const name of ["Export", "Share", "Copy report"]) {
    expect(screen.getByText("Local Name")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Run actions" }));
    await user.click(screen.getByRole("menuitem", { name }));
  }
  const [json, markdown] = vi.mocked(bridge.saveTextFile).mock.calls.map(([file]) => file.content);
  expect(JSON.parse(json)).toEqual(run);
  expect(markdown).toContain("object-0");
  expect(markdown).not.toMatch(/Local Name|guest@example.org/);
  expect(bridge.writeClipboardText).toHaveBeenCalledWith(expect.stringContaining("completed"));
  expect(bridge.writeClipboardText).not.toHaveBeenCalledWith(expect.stringMatching(/Local Name|guest@example.org/));
});
