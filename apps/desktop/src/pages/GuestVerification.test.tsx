import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { createAwaitingConfirmationRun, createMockAppState, makeMockBridge, renderRoute } from "../test/test-utils";
import RunResult from "./RunResult";

it("separates an accepted guest PATCH from an account that still appears enabled", async () => {
  const user = userEvent.setup();
  const run = createAwaitingConfirmationRun({
    agentSlug: "stale-guest-cleanup", status: "completed", confirmedAt: "2026-10-31T12:00:00Z",
    plan: {
      confirmationPhrase: "DISABLE 1 GUESTS", summary: "Disable one account.",
      actions: [{ id: "approved", label: "Disable Test Guest", kind: "graph-write" }],
    },
    result: { mode: "real", successCount: 1, failureCount: 0 },
    guestVerification: {
      checkedAt: "2026-10-31T12:00:01Z", status: "different",
      detail: "Entra confirmed 0 of 1 guest account disabled. 1 still enabled.",
      checks: [{ actionId: "approved", status: "different", detail: "Still enabled at read-back." }],
    },
  });
  const bridge = makeMockBridge({}, createMockAppState({ runs: [run] }));
  renderRoute(<RunResult />, { path: "/runs/:id", route: `/runs/${run.id}`, bridge });
  const section = await screen.findByRole("region", { name: "Guest account verification" });
  expect(within(section).getByText(/1 still enabled/)).toBeVisible();
  expect(within(section).getByText(/Existing sessions may remain active/)).toBeVisible();
  await user.click(within(section).getByText("Reviewed accounts and observed state"));
  expect(within(section).getByText("Disable Test Guest")).toBeVisible();
  expect(within(section).getByText(/Still enabled at read-back/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Mark reviewed" })).toBeVisible();
  expect(bridge.confirmRun).not.toHaveBeenCalled();
});
