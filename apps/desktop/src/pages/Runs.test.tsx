import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes, useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";
import Runs from "./Runs";
import RunResult from "./RunResult";
import {
  createAwaitingConfirmationRun,
  createMockAgent,
  createMockAppState,
  makeMockBridge,
  mockTenant,
  renderRoute,
  renderWithAppState,
} from "../test/test-utils";

const secondTenant = {
  ...mockTenant,
  id: "tenant-2",
  displayName: "Fabrikam",
  homeAccountId: "home-account-2",
};

describe("Runs", () => {
  it("scopes every section and its filter choices to the active organization until All is selected", async () => {
    const user = userEvent.setup();
    const foreign = { tenantId: secondTenant.id, agentSlug: "other-audit" };
    const bridge = makeMockBridge({}, createMockAppState({
      tenants: [mockTenant, secondTenant],
      runs: [
        createAwaitingConfirmationRun({ id: "local", status: "completed", plan: undefined }),
        createAwaitingConfirmationRun({ ...foreign, id: "foreign-review" }),
        createAwaitingConfirmationRun({ ...foreign, id: "foreign-live", status: "running" }),
        createAwaitingConfirmationRun({ ...foreign, id: "foreign", status: "completed", plan: undefined }),
      ],
    }));
    renderRoute(<Runs />, { path: "/runs", route: "/runs", bridge });
    const history = await screen.findByRole("list", { name: "Run history" });
    expect(history).toHaveTextContent("local");
    expect(history).not.toHaveTextContent("foreign");
    expect(screen.queryByRole("heading", { name: "Running" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Needs review" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Filter" }));
    expect(screen.queryByRole("menuitem", { name: /other-audit/ })).toBeNull();
    await user.click(screen.getByRole("menuitem", { name: "Organization: All" }));
    expect(history).toHaveTextContent("foreign");
    expect(screen.getByRole("heading", { name: "Running" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Needs review" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Filter (1)" }));
    await user.click(screen.getByRole("menuitem", { name: "Organization: Contoso IT" }));
    expect(history).not.toHaveTextContent("foreign");
    await user.click(screen.getByRole("button", { name: /1 awaiting review outside this view/ }));
    expect(screen.getByRole("button", { name: "Review" })).toBeVisible();
    expect(screen.getByRole("radio", { name: "Needs review" })).toHaveAttribute("aria-checked", "true");
  });

  it("shows only runs without an organization by default when none is active", async () => {
    const bridge = makeMockBridge({}, createMockAppState({ activeTenantId: undefined, runs: [
      createAwaitingConfirmationRun({ id: "unassigned", tenantId: undefined, status: "completed", plan: undefined }),
      createAwaitingConfirmationRun({ id: "private", status: "completed", plan: undefined }),
    ] }));
    renderRoute(<Runs />, { path: "/runs", route: "/runs", bridge });
    const history = await screen.findByRole("list", { name: "Run history" });
    expect(history).toHaveTextContent("unassigned");
    expect(history).not.toHaveTextContent("private");
  });

  it("shows the review target and retains the search when returning from a plan", async () => {
    const run = createAwaitingConfirmationRun({ tenantId: secondTenant.id });
    const bridge = makeMockBridge({}, createMockAppState({ tenants: [mockTenant, secondTenant], runs: [run] }));
    const user = userEvent.setup();
    renderWithAppState(
      <Routes>
        <Route path="/runs" element={<Runs />} />
        <Route path="/runs/:id" element={<RunResult />} />
      </Routes>,
      { route: "/runs?status=review&tenant=all", bridge },
    );
    const search = await screen.findByRole("searchbox", { name: "Search runs" });
    await user.type(search, "absent");
    expect(screen.getByText("No runs awaiting review")).toBeVisible();
    await user.clear(search);
    await user.type(search, "Fabrikam");
    expect(screen.queryByText("No runs awaiting review")).toBeNull();
    expect(screen.getByText("Fabrikam")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Review" }));
    expect(await screen.findByRole("button", { name: "Apply 2 changes" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Runs" }));
    expect(await screen.findByRole("searchbox", { name: "Search runs" })).toHaveValue("Fabrikam");
    expect(screen.getByRole("radio", { name: "Needs review" })).toHaveAttribute("aria-checked", "true");
  });

  it("renders review and running sections only when populated, with addressable anchors", async () => {
    const reviewManual = createAwaitingConfirmationRun({ id: "review-manual" });
    const reviewGateway = createAwaitingConfirmationRun({
      id: "review-gateway",
      agentSlug: "external-proposal",
      origin: "external-proposal",
      external: { clientName: "Gateway client", requiredScopes: [] },
    });
    const running = createAwaitingConfirmationRun({
      id: "run-live",
      status: "running",
      plan: undefined,
      steps: [
        {
          id: "step-1",
          runId: "run-live",
          label: "Read inventory",
          status: "completed",
        },
        {
          id: "step-2",
          runId: "run-live",
          label: "Build report",
          status: "running",
        },
      ],
    });
    const bridge = makeMockBridge(
      {},
      createMockAppState({ runs: [reviewManual, reviewGateway, running] }),
    );

    renderRoute(<Runs />, { path: "/runs", route: "/runs", bridge });

    expect((await screen.findByRole("heading", { name: "Needs review" })).closest("section"))
      .toHaveAttribute("id", "needs-review");
    expect(screen.getByRole("heading", { name: "Running" }).closest("section"))
      .toHaveAttribute("id", "running");
    expect(screen.getByRole("heading", { name: "History" }).closest("section"))
      .toHaveAttribute("id", "history");

    const reviewButtons = screen.getAllByRole("button", { name: "Review" });
    expect(reviewButtons).toHaveLength(2);
    expect(reviewButtons[0]).toHaveClass("bg-transparent", "shadow-[inset_0_0_0_1px_var(--color-border)]");
    expect(reviewButtons[1]).toHaveClass("bg-transparent", "shadow-[inset_0_0_0_1px_var(--color-border)]");
    expect(screen.getByText("1 of 2 steps")).toBeInTheDocument();
  });

  it("supports agent, status, and tenant query filters", async () => {
    const failed = createAwaitingConfirmationRun({
      id: "run-failed-fabrikam",
      agentSlug: "agent-b",
      tenantId: secondTenant.id,
      status: "failed",
      plan: undefined,
      finishedAt: "2026-10-10T10:01:00.000Z",
      error: "Provider request failed.",
    });
    const completed = createAwaitingConfirmationRun({
      id: "run-completed-contoso",
      agentSlug: "agent-a",
      status: "completed",
      plan: undefined,
      finishedAt: "2026-10-10T10:02:00.000Z",
    });
    const bridge = makeMockBridge(
      {},
      createMockAppState({
        tenants: [mockTenant, secondTenant],
        installedAgents: [
          createMockAgent({ id: "agent-a", slug: "agent-a", name: "Agent A" }),
          createMockAgent({ id: "agent-b", slug: "agent-b", name: "Agent B" }),
        ],
        runs: [completed, failed],
      }),
    );

    renderRoute(<Runs />, {
      path: "/runs",
      route: "/runs?agent=agent-b&status=failed&tenant=tenant-2",
      bridge,
    });

    const history = await screen.findByRole("list", { name: "Run history" });
    expect(within(history).getByText("Agent B")).toBeInTheDocument();
    expect(within(history).getByText("Fabrikam")).toBeInTheDocument();
    expect(within(history).queryByText("Agent A")).not.toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Failed" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("button", { name: "Filter (2)" })).toBeInTheDocument();
  });

  it("scrolls an addressable section into view after its runs load", async () => {
    const original = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "scrollTo",
    );
    const scrollTo = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollTo", {
      configurable: true,
      value: scrollTo,
    });
    const run = createAwaitingConfirmationRun({ id: "review-anchor" });
    const bridge = makeMockBridge({}, createMockAppState({ runs: [run] }));

    try {
      renderRoute(<Runs />, {
        path: "/runs",
        route: "/runs?status=review#needs-review",
        bridge,
      });

      await waitFor(() =>
        expect(scrollTo).toHaveBeenCalledWith(
          expect.objectContaining({ behavior: "auto" }),
        ),
      );
    } finally {
      if (original) {
        Object.defineProperty(HTMLElement.prototype, "scrollTo", original);
      } else {
        delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
      }
    }
  });

  it("distinguishes an empty finished history from active filters", async () => {
    const review = createAwaitingConfirmationRun({ id: "review-only" });
    const bridge = makeMockBridge({}, createMockAppState({ runs: [review] }));

    const view = renderRoute(<Runs />, { path: "/runs", route: "/runs", bridge });
    expect(await screen.findByText("No finished runs yet")).toBeInTheDocument();
    expect(screen.queryByText(/Change the search or filters/)).not.toBeInTheDocument();

    view.unmount();
    renderRoute(<Runs />, {
      path: "/runs",
      route: "/runs?status=failed",
      bridge,
    });
    expect(await screen.findByText("No runs found")).toBeInTheDocument();
    expect(screen.getByText(/Change the search or filters/)).toBeInTheDocument();
  });

  it("opens running rows and completed history rows at their run routes", async () => {
    const user = userEvent.setup();
    const running = createAwaitingConfirmationRun({
      id: "run-live",
      status: "running",
      plan: undefined,
    });
    const completed = createAwaitingConfirmationRun({
      id: "run-done",
      status: "completed",
      plan: undefined,
      finishedAt: "2026-10-10T10:01:00.000Z",
    });
    const bridge = makeMockBridge(
      {},
      createMockAppState({ runs: [running, completed] }),
    );

    const view = renderWithAppState(
      <Routes>
        <Route path="/runs" element={<Runs />} />
        <Route path="/runs/:id" element={<LocationProbe />} />
      </Routes>,
      { route: "/runs?tenant=tenant-1", bridge },
    );

    await user.click(await screen.findByRole("button", { name: /Device Offboard.*Running/i }));
    expect(await screen.findByTestId("location")).toHaveTextContent(
      "/runs/run-live?tenant=tenant-1",
    );

    view.unmount();
    renderWithAppState(
      <Routes>
        <Route path="/runs" element={<Runs />} />
        <Route path="/runs/:id" element={<LocationProbe />} />
      </Routes>,
      { route: "/runs", bridge },
    );
    const history = await screen.findByRole("list", { name: "Run history" });
    await user.click(within(history).getByText("run-done"));
    expect(await screen.findByTestId("location")).toHaveTextContent("/runs/run-done");
  });
});

function LocationProbe() {
  const location = useLocation();
  return (
    <div data-testid="location">
      {location.pathname + location.search + location.hash}
    </div>
  );
}


it("lists dry runs in terminal history and filters them separately from pending review", async () => {
  const user = userEvent.setup();
  const planned = createAwaitingConfirmationRun({ id: "dry", status: "planned", dryRun: true });
  const pending = createAwaitingConfirmationRun({ id: "pending" });
  const bridge = makeMockBridge({}, createMockAppState({ runs: [planned, pending] }));
  renderRoute(<Runs />, { path: "/runs", route: "/runs", bridge });
  expect(await screen.findByText("Dry run: not applied")).toBeInTheDocument();
  expect(screen.getAllByRole("button", { name: "Review" })).toHaveLength(1);
  await user.click(screen.getByRole("radio", { name: "Dry runs" }));
  expect(screen.getByText("Dry run: not applied")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Review" })).not.toBeInTheDocument();
});

describe("Runs: where each run executed", () => {
  const sandboxExecutedOn = {
    kind: "sandbox" as const,
    sandboxId: "mini-pc",
    name: "Mini PC",
    organizationId: "org-1",
    model: "qwen3:8b",
  };

  const runsWithLocations = () => [
    createAwaitingConfirmationRun({ id: "run-absent", agentSlug: "agent-a", status: "completed", plan: undefined, finishedAt: "2026-10-10T10:01:00.000Z" }),
    createAwaitingConfirmationRun({ id: "run-desktop", agentSlug: "agent-b", status: "completed", plan: undefined, finishedAt: "2026-10-10T10:02:00.000Z", executedOn: { kind: "desktop" } }),
    createAwaitingConfirmationRun({ id: "run-sandbox", agentSlug: "agent-c", status: "completed", plan: undefined, finishedAt: "2026-10-10T10:03:00.000Z", executedOn: sandboxExecutedOn }),
  ];

  const agents = [
    createMockAgent({ id: "agent-a", slug: "agent-a", name: "Agent A" }),
    createMockAgent({ id: "agent-b", slug: "agent-b", name: "Agent B" }),
    createMockAgent({ id: "agent-c", slug: "agent-c", name: "Agent C" }),
  ];

  const rowFor = (history: HTMLElement, name: string) =>
    within(history).getByText(name).closest("button") as HTMLElement;

  it("labels absent and desktop runs as this computer, and sandbox runs by name", async () => {
    const bridge = makeMockBridge({}, createMockAppState({ installedAgents: agents, runs: runsWithLocations() }));
    renderRoute(<Runs />, { path: "/runs", route: "/runs", bridge });

    const history = await screen.findByRole("list", { name: "Run history" });
    expect(rowFor(history, "Agent A")).toHaveTextContent(/This computer · .*local, stays on this device/);
    expect(rowFor(history, "Agent B")).toHaveTextContent(/This computer · /);
    const sandboxRow = rowFor(history, "Agent C");
    expect(sandboxRow).toHaveTextContent(/Mini PC · .*local model on Mini PC/);
    expect(sandboxRow).not.toHaveTextContent(/This computer|stays on this device/);
  });

  it("names the sandbox's model, not a desktop provider with the same id", async () => {
    const run = createAwaitingConfirmationRun({
      id: "run-sandbox-shared-id",
      agentSlug: "agent-c",
      status: "completed",
      plan: undefined,
      finishedAt: "2026-10-10T10:03:00.000Z",
      executedOn: sandboxExecutedOn,
      providerId: "anthropic",
      model: "claude-sonnet",
    });
    const bridge = makeMockBridge({}, createMockAppState({ installedAgents: agents, runs: [run] }));
    renderRoute(<Runs />, { path: "/runs", route: "/runs", bridge });

    const row = rowFor(await screen.findByRole("list", { name: "Run history" }), "Agent C");
    expect(row).toHaveTextContent(`Mini PC · Local model on Mini PC · ${sandboxExecutedOn.model} · local model on Mini PC`);
    expect(row).not.toHaveTextContent(/Claude Code|claude-sonnet|hosted/);
  });

  it("keeps local, paired, cloud and sandbox destinations together after the provider changes", async () => {
    const desktop = runsWithLocations()[0]!;
    const runs = [
      { ...desktop, providerId: "ollama" as const, model: "alias", ollamaCloud: false },
      { ...desktop, id: "paired", providerId: "machines" as const, model: "m", modelLocation: { name: "Your machines", isLocal: true, remoteMachines: ["Office GPU"] } },
      { ...desktop, id: "cloud", providerId: "ollama" as const, model: "alias", ollamaCloud: true },
      runsWithLocations()[2]!,
    ];
    const bridge = makeMockBridge({}, createMockAppState({ runs, providers: [] }));
    renderRoute(<Runs />, { path: "/runs", route: "/runs", bridge });
    const history = await screen.findByRole("list", { name: "Run history" });
    expect(history).toHaveTextContent("alias · local, stays on this device");
    expect(history).toHaveTextContent("Prompts leave this device for Office GPU over an encrypted link.");
    expect(history).toHaveTextContent("Ollama Cloud · prompts processed on ollama.com");
    expect(history).toHaveTextContent("local model on Mini PC");
  });

  it("filters by this computer or by a sandbox", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge({}, createMockAppState({ installedAgents: agents, runs: runsWithLocations() }));
    renderRoute(<Runs />, { path: "/runs", route: "/runs?where=sandbox:mini-pc", bridge });

    const history = await screen.findByRole("list", { name: "Run history" });
    expect(within(history).getByText("Agent C")).toBeInTheDocument();
    expect(within(history).queryByText("Agent A")).not.toBeInTheDocument();
    expect(within(history).queryByText("Agent B")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Filter (1)" }));
    expect(screen.getByRole("menuitem", { name: "Where: Mini PC (selected)" })).toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: "Where: This computer" }));

    expect(within(history).getByText("Agent A")).toBeInTheDocument();
    expect(within(history).getByText("Agent B")).toBeInTheDocument();
    expect(within(history).queryByText("Agent C")).not.toBeInTheDocument();
  });
});
