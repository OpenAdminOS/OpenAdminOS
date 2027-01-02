import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes, useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";

import { providerCatalog, type ProviderSummary } from "@openadminos/agent-sdk";
import Settings from "./Settings";
import {
  createAwaitingConfirmationRun,
  createMockAppState,
  makeMockBridge,
  mockProviders,
  renderRoute,
} from "../test/test-utils";
import {
  DEFAULT_AZURE_OPENAI_API_VERSION,
  type RetrievalStatus,
  type SetAzureOpenAIProviderConfigInput,
} from "../shared/openAdminOS";
import { PROVIDER_DETECTION_COPY } from "../copy";
import { GATEWAY_TENANT_NOT_CONNECTED_COPY } from "../shared/gateway-copy";
import { setAnswerFont } from "../styles/answer-font";
import { setDensity } from "../styles/density";

function provider(id: string) {
  const match = mockProviders.find((entry) => entry.id === id);
  if (!match) throw new Error(`Missing provider fixture: ${id}`);
  return match;
}

it("shows approved instructions and withdraws a single instruction in the active organization", async () => {
  const user = userEvent.setup();
  const entry = {
    tenantId: "tenant-1", agentSlug: "review", status: "accepted" as const, source: "chat" as const,
    reason: "Requested in Chat", createdAt: "2026-11-05T06:00:00.000Z", decidedAt: "2026-11-05T07:00:00.000Z",
  };
  let suggestions = [
    { ...entry, id: "one", text: "Summarize first.", lastIncludedAt: "2026-11-05T08:00:00.000Z" },
    { ...entry, id: "two", text: "Prefer short answers." },
    { ...entry, id: "hidden", tenantId: "tenant-2", text: "Private to another organization." },
  ];
  const bridge = makeMockBridge({
    listSelfTrainingSuggestions: async () => suggestions,
    resetSelfTrainingSuggestions: vi.fn(async input => {
      suggestions = suggestions.filter(entry => entry.id !== input.suggestionId);
      return [];
    }),
  });
  renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/chat", bridge });
  await user.click(await screen.findByText(/Self-training suggestions .*2 approved/));
  expect(screen.queryByText("Private to another organization.")).toBeNull();
  expect(screen.getAllByText(/From Chat · Requested in Chat/)).toHaveLength(2);
  expect(screen.getByText(/Last included in a prompt/)).toHaveTextContent(new Date("2026-11-05T08:00:00.000Z").toLocaleString());
  expect(screen.getByText(/No recorded prompt use/)).toBeVisible();
  await user.click(screen.getAllByRole("button", { name: "Withdraw" })[0]!);
  expect(bridge.resetSelfTrainingSuggestions).toHaveBeenCalledWith({ tenantId: "tenant-1", agentSlug: "review", suggestionId: "one" });
  await waitFor(() => expect(screen.queryByText("Summarize first.")).toBeNull());
  expect(screen.getByText("Prefer short answers.")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Reset all" }));
  expect(bridge.resetSelfTrainingSuggestions).toHaveBeenLastCalledWith({ tenantId: "tenant-1", agentSlug: "review" });
});

describe("Settings provider section", () => {
  it("shows a Windows hardware restriction without asking to prepare or test the model", async () => {
    const windows = providerCatalog.find(entry => entry.id === "windows-ai")!;
    const detail = "Windows AI needs compatible hardware such as a Copilot+ PC.";
    const bridge = makeMockBridge({ platform: "windows" }, createMockAppState({ providers: [{ ...windows, status: "error", detail }] }));
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/providers", bridge });
    expect(await screen.findByText(detail)).toBeVisible();
    expect(screen.getByRole("radio", { name: "Set Windows AI active" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: /Install helper|Prepare model|^Test$/ })).toBeNull();
  });

  it("keeps the Windows AI helper and model setup separate and enables selection only after readiness", async () => {
    const user = userEvent.setup();
    const windows = providerCatalog.find(entry => entry.id === "windows-ai")!;
    let current: ProviderSummary = { ...windows, status: "error", windowsAiSetup: "install" };
    const getAppState = async () => createMockAppState({ providers: [current] });
    const setupWindowsAi = vi.fn(async () => {
      current = current.windowsAiSetup === "install"
        ? { ...windows, status: "error", windowsAiSetup: "prepare" }
        : { ...windows, status: "connected", models: ["windows-language-model"] };
    });
    const bridge = makeMockBridge({ platform: "windows", getAppState, setupWindowsAi });
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/providers", bridge });
    const install = await screen.findByRole("button", { name: "Install helper" });
    expect(setupWindowsAi).not.toHaveBeenCalled();
    expect(screen.getByRole("radio", { name: "Set Windows AI active" })).toBeDisabled();
    await user.click(install);
    const prepare = await screen.findByRole("button", { name: "Prepare model" });
    expect(setupWindowsAi).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("radio", { name: "Set Windows AI active" })).toBeDisabled();
    await user.click(prepare);
    const active = screen.getByRole("radio", { name: "Set Windows AI active" });
    expect(await within(active.closest("label")!.parentElement!).findByText("Ready")).toBeVisible();
    expect(active).toBeEnabled();
    expect(setupWindowsAi).toHaveBeenCalledTimes(2);
    expect(bridge.testProvider).not.toHaveBeenCalled();
    expect(bridge.setActiveProvider).not.toHaveBeenCalled();
  });

  it("keeps a failed Windows AI download retryable with the Windows recovery instructions", async () => {
    const windows = providerCatalog.find(entry => entry.id === "windows-ai")!;
    const bridge = makeMockBridge({
      platform: "windows",
      setupWindowsAi: async () => {
        throw new Error("Error invoking remote method 'openadminos:setup-windows-ai': Error: Check Windows Update and disk space.");
      },
    }, createMockAppState({ providers: [{ ...windows, status: "error", windowsAiSetup: "prepare" }] }));
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/providers", bridge });
    await userEvent.setup().click(await screen.findByRole("button", { name: "Prepare model" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/^Check Windows Update and disk space\.$/);
    expect(screen.getByRole("button", { name: "Prepare model" })).toBeEnabled();
  });

  it("says Installed, not running for a runtime the scan found installed, as the scan does (design round, L)", async () => {
    const providers = mockProviders.map((entry) =>
      entry.id === "lm-studio" ? { ...entry, status: "not-installed" as const, installed: true, models: [] } : entry,
    );
    renderRoute(<Settings />, {
      path: "/settings/:section?",
      route: "/settings/providers",
      bridge: makeMockBridge({}, createMockAppState({ providers })),
    });
    const heading = await screen.findByRole("heading", { name: "Providers" });
    const view = within(heading.closest("section") as HTMLElement);
    expect(view.getByText("Installed, not running")).toBeInTheDocument();
    expect(view.queryByRole("button", { name: "Install guide" })).toBeNull();
  });

  it.each([
    {
      name: "an off-device endpoint",
      overrides: { checkFailed: true, notContacted: true as const },
      label: "Not checked",
      toneClass: "text-[var(--color-text-soft)]",
    },
    {
      name: "an embedding-only runtime",
      overrides: {},
      label: "No model yet",
      toneClass: "text-[var(--color-text-soft)]",
    },
    {
      name: "a failed provider check",
      overrides: { checkFailed: true },
      label: "Could not check",
      toneClass: "text-[var(--color-danger)]",
    },
  ])("uses the display status badge tone for $name", async ({ overrides, label, toneClass }) => {
    renderRoute(<Settings />, {
      path: "/settings/:section?",
      route: "/settings/providers",
      bridge: makeMockBridge({}, createMockAppState({
        providers: [{ ...provider("ollama"), status: "error", models: [], ...overrides }],
      })),
    });
    const heading = await screen.findByRole("heading", { name: "Providers" });
    const view = within(heading.closest("section") as HTMLElement);
    expect(view.getByText(label)).toHaveClass(toneClass);
  });

  it("shows the same installed and signed-out status as the first-run scan", async () => {
    const signedOut = { ...provider("openai"), status: "error" as const, cli: { state: "signed-out" as const }, models: [] };
    renderRoute(<Settings />, {
      path: "/settings/:section?",
      route: "/settings/providers",
      bridge: makeMockBridge({}, createMockAppState({ providers: [signedOut] })),
    });
    expect(await screen.findByText("Installed, not signed in")).toBeVisible();
  });

  it("names how to start a stopped Lemonade in its details, and no detail for a connected provider", async () => {
    const user = userEvent.setup();
    const hint = "Start it with sudo launchctl kickstart -k system/ai.lemonadeserver.server, then scan again.";
    const providers = [
      ...mockProviders,
      { id: "lemonade" as const, name: "Lemonade", description: "Use Lemonade Server's local OpenAI-compatible API.", isLocal: true, status: "not-installed" as const, installed: true, detail: hint, models: [] },
    ];
    renderRoute(<Settings />, {
      path: "/settings/:section?",
      route: "/settings/providers",
      bridge: makeMockBridge({}, createMockAppState({ providers })),
    });
    await user.click(await screen.findByRole("button", { name: "Show details for Lemonade" }));
    expect(screen.getByText(hint)).toBeInTheDocument();

    const connected = mockProviders.find((entry) => entry.status === "connected" && entry.detail);
    if (connected) {
      await user.click(screen.getByRole("button", { name: `Show details for ${connected.name}` }));
      expect(screen.queryByText(connected.detail!)).toBeNull();
    }
  });

  it("shows a ready Ollama's capability warning in the provider row", async () => {
    const capabilityWarning = "Some model capabilities could not be verified. Ollama answered with a redirect to another address.";
    const ollama = { ...provider("ollama"), status: "connected" as const, capabilityWarning };
    renderRoute(<Settings />, {
      path: "/settings/:section?",
      route: "/settings/providers",
      bridge: makeMockBridge({}, createMockAppState({ providers: [ollama] })),
    });
    expect(await screen.findByText(capabilityWarning)).toBeVisible();
    const row = screen.getByRole("radio", { name: "Set Ollama active" }).closest("label")!.parentElement!;
    expect(within(row).getByText("Ready")).toBeInTheDocument();
  });

  it("stores the Chat answer font as a device-local General preference", async () => {
    const user = userEvent.setup();
    setAnswerFont("serif");
    setDensity("comfortable");
    renderRoute(<Settings />, {
      path: "/settings/:section?",
      route: "/settings/general",
      bridge: makeMockBridge(),
    });

    const picker = await screen.findByRole("radiogroup", { name: "Answer font" });
    expect(within(picker).getByRole("radio", { name: "Serif" })).toBeChecked();
    await user.click(within(picker).getByRole("radio", { name: "Sans" }));
    expect(document.documentElement.dataset.answerFont).toBe("sans");
    expect(localStorage.getItem("openadminos:answer-font:v1")).toBe("sans");

    const density = screen.getByRole("radiogroup", { name: "Density" });
    await user.click(within(density).getByRole("radio", { name: "Compact" }));
    expect(document.documentElement.dataset.density).toBe("compact");
    expect(localStorage.getItem("openadminos:density:v1")).toBe("compact");
  });

  it("saves audit exports in the host without resubmitting content through text-file IPC", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge();
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/general", bridge });
    await user.click(await screen.findByRole("button", { name: "Export audit log" }));
    expect(await screen.findByText(/Audit log saved locally/)).toBeInTheDocument();
    expect(bridge.exportAuditLog).toHaveBeenCalledWith({ format: "json", saveToFile: true });
    expect(bridge.saveTextFile).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "csv" }));
    await user.click(screen.getByRole("button", { name: "Export audit log" }));
    await waitFor(() => expect(bridge.exportAuditLog).toHaveBeenLastCalledWith({ format: "csv", saveToFile: true }));
    await user.click(screen.getByRole("checkbox", { name: /Only runs no person started/ }));
    await user.click(screen.getByRole("button", { name: "Export audit log" }));
    await waitFor(() => expect(bridge.exportAuditLog).toHaveBeenLastCalledWith({ format: "csv", saveToFile: true, notStartedByPerson: true }));
  });

  it("shows a failed audit log append with what to do, and clears it once the audit log records again", async () => {
    const user = userEvent.setup();
    const getAuditLogStatus = vi.fn()
      .mockResolvedValueOnce({ lastFailure: { failedAt: "2026-11-11T09:00:00.000Z", message: "database or disk is full" } })
      .mockResolvedValue({});
    const bridge = makeMockBridge({ getAuditLogStatus });
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/general", bridge });
    const notice = await screen.findByRole("alert");
    expect(notice).toHaveTextContent("The audit log could not record an event");
    expect(notice).toHaveTextContent("database or disk is full");
    expect(notice).toHaveTextContent("Check free disk space and permissions of the OpenAdminOS data folder.");
    await user.click(screen.getByRole("button", { name: "Export audit log" }));
    await waitFor(() => expect(screen.queryByText("The audit log could not record an event")).not.toBeInTheDocument());
  });

  it("counts audit events the audit log has not recorded yet, until they are recorded", async () => {
    const user = userEvent.setup();
    const getAuditLogStatus = vi.fn()
      .mockResolvedValueOnce({ unrecordedResults: { count: 2 } })
      .mockResolvedValue({});
    const bridge = makeMockBridge({ getAuditLogStatus });
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/general", bridge });
    const notice = await screen.findByRole("alert");
    expect(notice).toHaveTextContent("2 audit events are not in the audit log yet");
    expect(notice).toHaveTextContent("A kept Graph write result means the write was sent and its attempt is recorded");
    expect(notice).toHaveTextContent("recorded with the next audit log entry");
    await user.click(screen.getByRole("button", { name: "Export audit log" }));
    await waitFor(() => expect(screen.queryByText(/audit events are not in the audit log yet/)).not.toBeInTheDocument());
  });

  it("says when kept audit events are only in memory and what to do", async () => {
    const bridge = makeMockBridge({
      getAuditLogStatus: vi.fn(async () => ({ unrecordedResults: { count: 1, inMemoryOnly: true as const } })),
    });
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/general", bridge });
    const notice = await screen.findByRole("alert");
    expect(notice).toHaveTextContent("1 audit event is not in the audit log yet");
    expect(notice).toHaveTextContent(
      "This event could not be saved to disk either, so it is only in memory and lost if OpenAdminOS quits before the audit log records it. Keep OpenAdminOS open and free disk space in the OpenAdminOS data folder. OpenAdminOS saves it to disk with the next audit log entry or when this page is opened again.",
    );
  });

  it("names a file of kept audit events that cannot be read", async () => {
    const bridge = makeMockBridge({
      getAuditLogStatus: vi.fn(async () => ({ unrecordedResults: { count: 0, unreadableFile: "openadminos.db-audit-pending.json" } })),
    });
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/general", bridge });
    const notice = await screen.findByRole("alert");
    expect(notice).toHaveTextContent("Kept audit events cannot be read");
    expect(notice).toHaveTextContent("openadminos.db-audit-pending.json in the app data folder holds audit events kept from an earlier session and cannot be read");
    expect(notice).toHaveTextContent("Keep a copy of it for review, then remove it and restart OpenAdminOS.");
  });

  it("names Copilot Fusion tiers, greys out tiers the plan lacks with the reason, and says how Fusion uses models", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge({}, createMockAppState({
      activeProviderId: "ollama",
      providers: [...mockProviders, { ...provider("openai"), id: "copilot", name: "GitHub Copilot CLI", models: ["fusion-standard"], defaultModel: undefined,
        modelLabels: { "fusion-standard": "Copilot Fusion Standard", "fusion-max": "Copilot Fusion Max" },
        unavailableModels: [{ id: "fusion-max", reason: "Not included in your Copilot plan." }],
        cli: { state: "ready", version: "1.0.114", binaryPath: "/example/bin/copilot" } }],
    }));
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/providers", bridge });
    await user.click(await screen.findByRole("button", { name: "Show details for GitHub Copilot CLI" }));
    const max = screen.getByRole("button", { name: "Copilot Fusion Max" });
    expect(max).toHaveAttribute("aria-disabled", "true");
    await user.click(max);
    expect(bridge.setActiveModel).not.toHaveBeenCalled();
    expect(max).toHaveAccessibleDescription("Copilot Fusion Max: Not included in your Copilot plan.");
    expect(screen.getByText(/Standard uses one model per task\. High and Max can have one model draft and others review/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Copilot Fusion Standard" }));
    await waitFor(() => expect(bridge.setActiveModel).toHaveBeenCalledWith("copilot", "fusion-standard"));
  });

  it("names the custom Codex model provider in the connected details", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge({}, createMockAppState({
      activeProviderId: "ollama",
      providers: [{ ...provider("openai"), status: "connected", detail: "Connected via CLIProxyAPI",
        cli: { state: "ready", version: "0.175.0", binaryPath: "/example/bin/codex" } }],
    }));
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/providers", bridge });
    await user.click(await screen.findByRole("button", { name: /^Show details for / }));
    expect(screen.getByText("Connected via CLIProxyAPI")).toBeInTheDocument();
  });

  it("requires a real Gemini test and shows CLI diagnostics before activation", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge({
      testProvider: vi.fn(async () => ({ providerId: "gemini" as const, ok: false, message: "Sign in with Gemini CLI, then test again." })),
    }, createMockAppState({
      activeProviderId: "ollama",
      providers: [{ ...provider("openai"), id: "gemini", name: "Google Gemini", status: "available", models: [], defaultModel: undefined,
        cli: { state: "check-required", version: "0.59.0", binaryPath: "/example/bin/gemini" } }],
    }));
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/providers", bridge });
    expect(await screen.findByText("Installed, sign-in not confirmed")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show details for Google Gemini" }));
    expect(screen.getByText("/example/bin/gemini")).toBeInTheDocument();
    expect(screen.getByText("0.59.0")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Set Google Gemini active" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Test" }));
    await waitFor(() => expect(bridge.testProvider).toHaveBeenCalledWith("gemini", undefined));
    expect(await screen.findByText("Sign in with Gemini CLI, then test again.")).toBeInTheDocument();
  });

  it("restores a Settings section from its URL", async () => {
    renderRoute(<Settings />, {
      path: "/settings/:section?",
      route: "/settings/privacy",
      bridge: makeMockBridge(),
    });

    const heading = await screen.findByRole("heading", { name: "Privacy" });
    await waitFor(() => expect(heading).toHaveFocus());
  });

  it("returns to the selected section even if it is already in the URL", async () => {
    const user = userEvent.setup();
    renderRoute(<Settings />, {
      path: "/settings/:section?", route: "/settings/privacy", bridge: makeMockBridge(),
    });
    const heading = await screen.findByRole("heading", { name: "Privacy" });
    await waitFor(() => expect(heading).toHaveFocus());
    const root = heading.closest(".app-page-body") as HTMLElement;
    const scrollTo = vi.fn();
    root.scrollTo = scrollTo;
    await user.click(screen.getByRole("button", { name: "Privacy" }));
    await waitFor(() => expect(heading).toHaveFocus());
    expect(scrollTo).toHaveBeenCalled();
  });

  it("sends a legacy Tenants or Connectors section link to Connections", async () => {
    renderRoute(
      <Routes>
        <Route path="/settings/:section?" element={<Settings />} />
        <Route path="/connections" element={<ConnectionsLocation />} />
      </Routes>,
      { path: "*", route: "/settings?section=connectors&connector=jira", bridge: makeMockBridge() },
    );
    expect(await screen.findByTestId("location")).toHaveTextContent("/connections?connector=jira");
    expect(screen.queryByRole("navigation", { name: "Settings sections" })).not.toBeInTheDocument();
  });

  it("applies themes immediately and supports arrow-key selection", async () => {
    const user = userEvent.setup();
    const setAppearance = vi.fn(async () => undefined);
    const bridge = makeMockBridge({ setAppearance });
    renderRoute(<Settings />, {
      path: "/settings/:section?",
      route: "/settings/appearance",
      bridge,
    });

    const picker = await screen.findByRole("radiogroup", { name: "Color theme" });
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Appearance" })).toHaveFocus(),
    );
    expect(within(picker).getAllByRole("radio")).toHaveLength(4);
    const system = within(picker).getByRole("radio", { name: "System" });
    system.focus();
    await user.keyboard("{ArrowRight}");

    const light = within(picker).getByRole("radio", { name: "Light" });
    expect(light).toHaveFocus();
    expect(light).toHaveAttribute("aria-checked", "true");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.dataset.mode).toBe("light");
    expect(localStorage.getItem("openadminos:appearance:v1")).toBe("light");
    expect(setAppearance).toHaveBeenLastCalledWith({
      preference: "light",
      resolvedTheme: "light",
    });

    await user.keyboard("{ArrowRight}");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.dataset.mode).toBe("dark");

    await user.click(system);
  });

  it("scrolls deep links inside the Settings content container", async () => {
    const scrollTo = vi.fn();
    const originalScrollTo = HTMLElement.prototype.scrollTo;
    Object.defineProperty(HTMLElement.prototype, "scrollTo", {
      configurable: true,
      value: scrollTo,
    });

    try {
      renderRoute(<Settings />, {
        path: "/settings/:section?",
        route: "/settings/chat",
        bridge: makeMockBridge(),
      });

      const heading = await screen.findByRole("heading", { name: "Chat" });
      await waitFor(() => {
        expect(heading).toHaveFocus();
        expect(scrollTo).toHaveBeenCalledWith(
          expect.objectContaining({ behavior: "auto" }),
        );
      });
      expect(heading.closest(".app-page-body")).not.toBeNull();
    } finally {
      Object.defineProperty(HTMLElement.prototype, "scrollTo", {
        configurable: true,
        value: originalScrollTo,
      });
    }
  });

  it("enables the gateway, pairs a named client with a one-time token, revokes a client, and disables it", async () => {
    const user = userEvent.setup();
    const disabledStatus = {
      enabled: false,
      running: false,
      port: 47_891,
      clients: [],
    };
    const legacyClient = {
      id: "client-old",
      deviceControl: false,
      name: "Codex",
      createdAt: "2026-08-20T10:00:00.000Z",
      needsPairing: true as const,
    };
    const enabledStatus = {
      enabled: true,
      running: true,
      port: 47_891,
      listeningPort: 47_891,
      boundTenantId: "tenant-1",
      clients: [legacyClient],
    };
    const claude = {
      id: "client-1",
      deviceControl: false,
      name: "Claude Code",
      createdAt: "2026-08-28T10:00:00.000Z",
    };
    const pairedStatus = { ...enabledStatus, clients: [legacyClient, claude] };
    const enableGateway = vi.fn(async () => enabledStatus);
    const pairGatewayClient = vi.fn(async () => ({
      status: pairedStatus,
      client: claude,
      token: "OAO-Q7R4-LM2C",
    }));
    const revokeGatewayClient = vi.fn(async () => ({
      ...pairedStatus,
      clients: [legacyClient],
    }));
    const disableGateway = vi.fn(async () => disabledStatus);
    const bridge = makeMockBridge({
      getGatewayStatus: vi.fn(async () => disabledStatus),
      enableGateway,
      pairGatewayClient,
      revokeGatewayClient,
      disableGateway,
    });

    renderRoute(<Settings />, {
      path: "/settings/:section?",
      route: "/settings/gateway",
      bridge,
    });

    await user.click(await screen.findByRole("switch", { name: "Enable gateway" }));

    await waitFor(() => {
      expect(enableGateway).toHaveBeenCalledWith({ boundTenantId: "tenant-1" });
    });
    expect(screen.getByText("http://127.0.0.1:47891/")).toBeInTheDocument();
    // A client from before per-client tokens is marked for pairing again.
    expect(screen.getByText("Pair again")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Client name"), "Claude Code");
    await user.click(screen.getByRole("button", { name: "Pair client" }));
    await waitFor(() => {
      expect(pairGatewayClient).toHaveBeenCalledWith({ name: "Claude Code" });
    });
    expect(screen.getByText("Pairing token for Claude Code")).toBeInTheDocument();
    expect(screen.getAllByText("OAO-Q7R4-LM2C")).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Revoke Claude Code" }));
    await user.click(screen.getByRole("button", { name: "Revoke client" }));
    await waitFor(() => {
      expect(revokeGatewayClient).toHaveBeenCalledWith("client-1");
    });
    expect(screen.queryByText("OAO-Q7R4-LM2C")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Disable gateway" }));
    await user.click(screen.getByRole("button", { name: "Disable gateway now" }));
    await waitFor(() => {
      expect(disableGateway).toHaveBeenCalledOnce();
    });
  });

  it("opens each read-only client review and surfaces a missing handler without pairing", async () => {
    const openDesktopMcpClientSetup = vi.fn(async (client: "cursor" | "vscode") => client === "cursor"
      ? { unavailableReason: "Cursor isn't registered to open setup links. Install it and try again." }
      : {});
    const bridge = makeMockBridge({
      getDesktopMcpSetupStatus: async () => ({}),
      openDesktopMcpClientSetup,
    }, createMockAppState({ tenants: [], activeTenantId: undefined }));
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/gateway", bridge });
    await screen.findByText(/The helper logs tool names and outcomes locally/);
    await userEvent.click(screen.getByRole("button", { name: "Add to Cursor" }));
    expect(await screen.findByText(/Cursor isn't registered/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add to Visual Studio Code" }));
    expect(await screen.findByText("Review the installation in Visual Studio Code.")).toBeInTheDocument();
    expect(openDesktopMcpClientSetup.mock.calls).toEqual([["cursor"], ["vscode"]]);
  });

  it("shows macOS permission status even when desktop MCP setup is unavailable", async () => {
    const bridge = makeMockBridge({
      getDesktopMcpSetupStatus: async () => ({
        unavailableReason: "IT policy restricts standalone desktop MCP setup on this device.",
        permissions: { holder: "OpenAdminOS", screenRecording: "granted", accessibility: "not-granted" },
      }),
    });
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/gateway", bridge });

    expect(await screen.findByText(
      "Screen Recording is granted to OpenAdminOS · Accessibility is not granted to OpenAdminOS. When Visual Studio Code or Cursor starts the helper, macOS checks that app's grants.",
    )).toBeInTheDocument();
    expect(screen.getByText("IT policy restricts standalone desktop MCP setup on this device.")).toBeInTheDocument();
  });

  it("says the organization is no longer connected when the gateway cannot bind to it", async () => {
    const user = userEvent.setup();
    const enableGateway = vi.fn(async () => {
      throw new Error(`Error invoking remote method 'openadminos:enable-gateway': Error: ${GATEWAY_TENANT_NOT_CONNECTED_COPY}`);
    });
    const bridge = makeMockBridge({
      getGatewayStatus: vi.fn(async () => ({ enabled: false, running: false, port: 47_891, clients: [] })),
      enableGateway,
      pairGatewayClient: vi.fn(),
      revokeGatewayClient: vi.fn(),
      disableGateway: vi.fn(),
    });
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/gateway", bridge });

    await user.click(await screen.findByRole("switch", { name: "Enable gateway" }));

    expect((await screen.findByRole("alert")).textContent).toBe(GATEWAY_TENANT_NOT_CONNECTED_COPY);
    expect(screen.queryByText(/Check that the port is available/)).not.toBeInTheDocument();
  });

  it("never moves focus away from the search while the section opens (design round)", async () => {
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/providers", bridge: makeMockBridge() });
    // The admin starts typing before the section has scrolled into view:
    // focus lands in the search in the same frame as the first render.
    const search = screen.getByRole("combobox", { name: "Search settings" });
    search.focus();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
    expect(search).toHaveFocus();
  });

  it("focuses the chosen section's heading after a deliberate choice (design round review, Muse T)", async () => {
    const user = userEvent.setup();
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/providers", bridge: makeMockBridge() });
    const nav = await screen.findByRole("navigation", { name: "Settings sections" });
    const target = within(nav).getAllByRole("button").find((button) => button.getAttribute("aria-current") !== "location")!;
    await user.click(target);
    await waitFor(() => expect(document.activeElement?.id ?? "").toMatch(/^settings-heading-/));
  });

  it("finds a setting from the shared catalog and focuses the rendered row", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge();

    renderRoute(<Settings />, {
      path: "/settings/:section?",
      route: "/settings/providers",
      bridge,
    });

    const search = await screen.findByRole("combobox", { name: "Search settings" });
    await user.type(search, "tenant cache");
    const result = screen.getByRole("option", { name: /Tenant cache/ });
    await user.click(result);

    const row = await screen.findByText("Tenant cache");
    await waitFor(() => expect(row.closest(".setting-row")).toHaveFocus());
  });

  it.each([
    { available: false, local: true },
    { available: true, local: false },
    { available: true, local: true },
  ])("only finds Call assist when its switch is present (capture $available, local voice $local)", async ({ available, local }) => {
    const user = userEvent.setup();
    const profile = await makeMockBridge().novaProfile({ action: "get" });
    if (!local) profile.effective.allowedVoiceModes = ["openai"];
    const bridge = makeMockBridge({ novaProfile: async () => profile }, createMockAppState({
      novaCallAssistAvailable: available, novaProfile: profile.effective,
    }));
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/nova", bridge });
    await screen.findByLabelText("Nova greeting name");
    const search = screen.getByRole("combobox", { name: "Search settings" });
    await user.type(search, "call assist");
    if (available && local) {
      const toggle = screen.getByRole("switch", { name: "Call assist" });
      expect(toggle).not.toBeChecked();
      await user.click(screen.getByRole("option", { name: /Call assist/ }));
      await waitFor(() => expect(toggle.closest(".setting-row")).toHaveFocus());
    } else {
      expect(screen.queryByRole("switch", { name: "Call assist" })).toBeNull();
      expect(screen.queryByRole("option", { name: /Call assist/ })).toBeNull();
    }
  });

  it("finds tenant and connector topics and leads to Connections", async () => {
    const user = userEvent.setup();
    renderRoute(
      <Routes>
        <Route path="/settings/:section?" element={<Settings />} />
        <Route path="/connections" element={<ConnectionsLocation />} />
      </Routes>,
      { path: "*", route: "/settings/providers", bridge: makeMockBridge() },
    );
    const search = await screen.findByRole("combobox", { name: "Search settings" });
    await user.type(search, "slack");
    expect(await screen.findByRole("option", { name: /Result connectors/ })).toBeInTheDocument();
    expect(screen.queryByText(/No settings match this search/)).not.toBeInTheDocument();
    await user.clear(search);
    await user.type(search, "tenants");
    await user.keyboard("{Enter}");
    expect(await screen.findByTestId("location")).toHaveTextContent("/connections");
  });

  it("opens contextual tenant setup before refreshing an empty tenant cache", async () => {
    const user = userEvent.setup();
    const connectedState = createMockAppState();
    const bridge = makeMockBridge(
      { connectTenant: vi.fn(async () => connectedState) },
      createMockAppState({ tenants: [], activeTenantId: undefined }),
    );

    renderRoute(<Settings />, {
      path: "/settings/:section?",
      route: "/settings/data",
      bridge,
    });

    await user.click(await screen.findByRole("button", { name: "Refresh now" }));
    expect(
      await screen.findByRole("heading", { name: "Connect a Microsoft 365 tenant" }),
    ).toBeInTheDocument();
    expect(bridge.refreshGraphCache).not.toHaveBeenCalled();

    await user.click(screen.getByRole("radio", { name: "OpenAdminOS app" }));
    await user.click(await screen.findByRole("checkbox", { name: "Intune" }));
    await user.click(
      screen.getByRole("button", {
        name: /Approve \d+ read scopes and continue to Microsoft/,
      }),
    );
    expect(
      await screen.findByRole("button", { name: "Continue refresh" }),
    ).toBeInTheDocument();
    expect(bridge.refreshGraphCache).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Continue refresh" }));
    await waitFor(() => expect(bridge.refreshGraphCache).toHaveBeenCalledOnce());
  });

  it("renders implemented and coming-soon providers and sets the active provider", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge(
      {},
      createMockAppState({
        activeProviderId: "ollama",
        providers: [
          provider("ollama"),
          provider("lm-studio"),
          provider("openai"),
          provider("anthropic"),
          provider("azure-openai"),
        ],
      }),
    );

    renderRoute(<Settings />, {
      path: "/settings/:section?",
      route: "/settings/providers",
      bridge,
    });

    const providersHeading = await screen.findByRole("heading", { name: "Providers" });
    const providersSection = providersHeading.closest("section");
    expect(providersSection).not.toBeNull();
    const providerView = within(providersSection as HTMLElement);
    expect(providerView.getByText("Ollama")).toBeInTheDocument();
    expect(providerView.getByText("Codex")).toBeInTheDocument();
    expect(providerView.getAllByText("Ready")).toHaveLength(2);
    expect(providerView.getAllByText("Active")).toHaveLength(5);
    expect(providerView.getAllByText("Not installed")).toHaveLength(2);
    expect(providerView.getByText("Not configured")).toBeInTheDocument();
    expect(providerView.queryByText("Coming soon")).not.toBeInTheDocument();
    expect(providerView.getByText("Prompts leave this device through Codex; location set by your account")).toBeInTheDocument();
    expect(providerView.getByText("Prompts go to Azure OpenAI · location set by your deployment type")).toBeInTheDocument();
    expect(providerView.queryByText("Hosted via CLI")).not.toBeInTheDocument();

    await user.click(providerView.getByRole("radio", { name: "Set Codex active" }));

    await waitFor(() => {
      expect(bridge.setActiveProvider).toHaveBeenCalledWith("openai");
    });
  });

  it("lists a ready hosted provider first as detected when no local provider is ready", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge(
      {},
      createMockAppState({
        activeProviderId: "ollama",
        providers: [
          { ...provider("ollama"), status: "not-installed", models: [] },
          provider("lm-studio"),
          provider("anthropic"),
          provider("openai"),
        ],
      }),
    );
    renderRoute(<Settings />, {
      path: "/settings/:section?",
      route: "/settings/providers",
      bridge,
    });

    const detected = await screen.findByRole("region", { name: PROVIDER_DETECTION_COPY.detectedLabel });
    expect(within(detected).getByText(provider("openai").description)).toBeInTheDocument();
    expect(within(detected).queryByText("Anthropic")).not.toBeInTheDocument();
    // The detected provider also leads the full list, and stays inactive.
    const radios = screen.getAllByRole("radio", { name: /^Set .* active$/ });
    expect(radios[0]).toHaveAccessibleName("Set Codex active");
    expect(radios[0]).not.toBeChecked();
    expect(bridge.setActiveProvider).not.toHaveBeenCalled();

    await user.click(within(detected).getByRole("button", { name: PROVIDER_DETECTION_COPY.useDetected("Codex") }));
    await waitFor(() => expect(bridge.setActiveProvider).toHaveBeenCalledWith("openai"));
  });

  it("does not show detected hosted providers while a local provider is ready", async () => {
    renderRoute(<Settings />, {
      path: "/settings/:section?",
      route: "/settings/providers",
      bridge: makeMockBridge(
        {},
        createMockAppState({
          activeProviderId: "anthropic",
          providers: [provider("ollama"), provider("anthropic"), provider("openai")],
        }),
      ),
    });

    await screen.findByRole("heading", { name: "Providers" });
    expect(screen.queryByRole("region", { name: PROVIDER_DETECTION_COPY.detectedLabel })).not.toBeInTheDocument();
  });

  it("shows an unavailable inactive provider", async () => {
    renderRoute(<Settings />, {
      path: "/settings/:section?",
      route: "/settings/providers",
      bridge: makeMockBridge(
        {},
        createMockAppState({
          providers: [provider("ollama"), provider("apple-foundation")],
        }),
      ),
    });

    const picker = await screen.findByRole("radio", { name: "Set Apple Intelligence active" });
    const badge = within(picker.closest("label")!.parentElement!).getByText("Unavailable");
    expect(badge).toHaveClass("text-[var(--color-text-soft)]");
    expect(badge).not.toHaveClass("text-[var(--color-warning)]");
  });

  it("saves Azure OpenAI settings without displaying the stored key", async () => {
    const user = userEvent.setup();
    const getAzureOpenAIConfig = vi.fn(async () => ({
      endpoint: "https://contoso.openai.azure.com",
      deployment: "gpt-4o-admin",
      apiVersion: DEFAULT_AZURE_OPENAI_API_VERSION,
      hasKey: true,
    }));
    const setAzureOpenAIConfig = vi.fn(
      async (input: SetAzureOpenAIProviderConfigInput) => ({
        endpoint: input.endpoint,
        deployment: input.deployment,
        apiVersion: input.apiVersion,
        hasKey: input.apiKey === null ? false : true,
      }),
    );
    const bridge = makeMockBridge(
      {
        getAzureOpenAIConfig,
        setAzureOpenAIConfig,
      },
      createMockAppState(),
    );

    renderRoute(<Settings />, {
      path: "/settings/:section?",
      route: "/settings/providers",
      bridge,
    });

    await user.click(
      await screen.findByRole("button", { name: "Show details for Azure OpenAI" }),
    );
    expect(
      await screen.findByRole("heading", { name: "Azure OpenAI configuration" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Key stored").length).toBeGreaterThan(0);
    expect(screen.queryByLabelText("API key")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save Azure OpenAI" }));

    await waitFor(() => {
      expect(setAzureOpenAIConfig).toHaveBeenCalledTimes(1);
    });
    expect(setAzureOpenAIConfig.mock.calls[0]?.[0]).toEqual({
      endpoint: "https://contoso.openai.azure.com",
      deployment: "gpt-4o-admin",
      apiVersion: DEFAULT_AZURE_OPENAI_API_VERSION,
    });

    await user.click(screen.getByRole("button", { name: "Replace" }));
    const apiKeyInput = screen.getByLabelText("API key");
    expect(apiKeyInput).toHaveValue("");
    await user.type(apiKeyInput, "replacement-key");
    await user.click(screen.getByRole("button", { name: "Save Azure OpenAI" }));

    await waitFor(() => {
      expect(setAzureOpenAIConfig).toHaveBeenCalledTimes(2);
    });
    expect(setAzureOpenAIConfig).toHaveBeenLastCalledWith({
      endpoint: "https://contoso.openai.azure.com",
      deployment: "gpt-4o-admin",
      apiVersion: DEFAULT_AZURE_OPENAI_API_VERSION,
      apiKey: "replacement-key",
    });
    expect(screen.queryByDisplayValue("replacement-key")).not.toBeInTheDocument();
  });

  it("renders run-history retention controls and surfaces manual prune results", async () => {
    const user = userEvent.setup();
    const getRunHistoryRetentionSettings = vi.fn(async () => ({
      neverPrune: false,
      keepLastRuns: 500,
      keepDays: 180,
    }));
    const setRunHistoryRetentionSettings = vi.fn(async (input) => ({
      neverPrune: input.neverPrune,
      ...(input.keepLastRuns !== null && input.keepLastRuns !== undefined
        ? { keepLastRuns: input.keepLastRuns }
        : {}),
      ...(input.keepDays !== null && input.keepDays !== undefined
        ? { keepDays: input.keepDays }
        : {}),
      updatedAt: "2026-07-05T10:00:00.000Z",
    }));
    const pruneRunHistoryNow = vi.fn(async () => ({
      prunedAt: "2026-07-05T10:00:00.000Z",
      trigger: "manual" as const,
      policy: {
        neverPrune: false,
        keepLastRuns: 250,
        keepDays: 180,
      },
      beforeCount: 503,
      afterCount: 501,
      eligibleCount: 500,
      prunedCount: 2,
      protectedCount: 3,
      protectedWorkspaceCount: 1,
      protectedActiveCount: 1,
      protectedAwaitingConfirmationCount: 1,
      reason: "Pruned 2 runs older than 180 days.",
    }));
    const getDriftRetentionSettings = vi.fn(async () => ({
      neverPrune: false,
      keepDays: 180,
    }));
    const setDriftRetentionSettings = vi.fn(async (input) => ({
      neverPrune: input.neverPrune,
      ...(input.keepDays !== null && input.keepDays !== undefined
        ? { keepDays: input.keepDays }
        : {}),
      updatedAt: "2026-07-05T10:00:00.000Z",
    }));
    const pruneDriftHistoryNow = vi.fn(async () => ({
      prunedAt: "2026-07-05T10:00:00.000Z",
      trigger: "manual" as const,
      policy: {
        neverPrune: false,
        keepDays: 90,
      },
      snapshotsDeleted: 3,
      versionsDeleted: 7,
      reason: "Pruned 3 snapshots and 7 object versions older than 90 days.",
    }));
    const bridge = makeMockBridge(
      {
        getRunHistoryRetentionSettings,
        setRunHistoryRetentionSettings,
        pruneRunHistoryNow,
        getDriftRetentionSettings,
        setDriftRetentionSettings,
        pruneDriftHistoryNow,
      },
      createMockAppState({
        runs: [
          createAwaitingConfirmationRun({ id: "run-1" }),
          createAwaitingConfirmationRun({ id: "run-2" }),
        ],
      }),
    );

    renderRoute(<Settings />, {
      path: "/settings/:section?",
      route: "/settings/providers",
      bridge,
    });

    await user.click(await screen.findByRole("button", { name: "General" }));

    expect(await screen.findByText("Run history retention")).toBeInTheDocument();
    expect(await screen.findByText("Change history")).toBeInTheDocument();
    expect(screen.queryByText("Coming soon")).not.toBeInTheDocument();
    expect(screen.queryByText(/Automatic pruning is planned/i)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Runs to keep"), {
      target: { value: "250" },
    });
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(setRunHistoryRetentionSettings).toHaveBeenCalledWith({
        neverPrune: false,
        keepLastRuns: 250,
        keepDays: 180,
      });
    });

    await user.click(screen.getByRole("button", { name: "Prune now" }));

    await waitFor(() => {
      expect(pruneRunHistoryNow).toHaveBeenCalledTimes(1);
    });
    expect(screen.getAllByText(/Pruned 2 runs older than 180 days/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/501 run records remain/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Retention days"), {
      target: { value: "90" },
    });
    await user.click(screen.getByRole("button", { name: "Save change-history retention" }));

    await waitFor(() => {
      expect(setDriftRetentionSettings).toHaveBeenCalledWith({
        neverPrune: false,
        keepDays: 90,
      });
    });

    await user.click(screen.getByRole("button", { name: "Prune change history now" }));

    await waitFor(() => {
      expect(pruneDriftHistoryNow).toHaveBeenCalledTimes(1);
    });
    expect(
      screen.getAllByText(/Pruned 3 snapshots and 7 object versions older than 90 days/i).length,
    ).toBeGreaterThan(0);
    expect(screen.getByText(/10 local history rows removed/i)).toBeInTheDocument();
  });

  it("starts with all privacy switches on and pauses downloads and counts when automatic requests are off", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge({
      installRetrievalIndex: vi.fn(async () => ({ available: true })),
    });
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/privacy", bridge });

    const network = await screen.findByRole("switch", { name: "Automatic network requests" });
    const counts = screen.getByRole("switch", { name: "Registry install counts" });
    const docs = screen.getByRole("switch", { name: "Automatically install the documentation index" });
    await waitFor(() => expect(docs).toHaveAttribute("aria-checked", "true"));
    expect(network).toHaveAttribute("aria-checked", "true");
    expect(counts).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText(/Schedules, tenant cache refreshes, connector deliveries and model checks you set up still run/)).toBeVisible();

    await user.click(docs);
    expect(bridge.setRetrievalAutoInstall).toHaveBeenCalledWith(false);
    await waitFor(() => expect(docs).toHaveAttribute("aria-checked", "false"));
    await user.click(network);
    expect(bridge.setAutomaticNetworkRequestsEnabled).toHaveBeenCalledWith(false);
    await waitFor(() => expect(network).toHaveAttribute("aria-checked", "false"));
    expect(counts).toBeDisabled();
    expect(docs).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Download index" }));
    expect(bridge.installRetrievalIndex).toHaveBeenCalledWith({ source: "download" });

    await user.click(network);
    await waitFor(() => expect(counts).toBeEnabled());
    expect(counts).toHaveAttribute("aria-checked", "true");
    expect(docs).toHaveAttribute("aria-checked", "false");
  });

  it("shows the privacy switches locked by IT policy", async () => {
    const bridge = makeMockBridge({}, createMockAppState({
      automaticNetworkRequestsEnabled: false,
      registryInstallCountsEnabled: false,
      managedPolicy: {
        files: [],
        values: { automaticNetworkRequests: "off", registryInstallCounts: "off" },
        sources: { automaticNetworkRequests: "machine", registryInstallCounts: "machine" },
        locked: ["automaticNetworkRequests", "registryInstallCounts"],
        issues: [],
      },
    }));
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/privacy", bridge });

    const network = await screen.findByRole("switch", { name: "Automatic network requests" });
    const counts = screen.getByRole("switch", { name: "Registry install counts" });
    const docs = screen.getByRole("switch", { name: "Automatically install the documentation index" });
    for (const control of [network, counts, docs]) {
      expect(control).toHaveAttribute("aria-checked", "false");
      expect(control).toBeDisabled();
    }
    for (const control of [network, counts]) {
      const row = control.closest(".setting-row");
      expect(row).not.toBeNull();
      expect(within(row as HTMLElement).getByText("Set by your IT department")).toBeVisible();
    }
  });

  it("states in About that product names and logos belong to their owners", async () => {
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/about", bridge: makeMockBridge() });
    expect(
      await screen.findByText(
        "Product names and logos are trademarks or registered trademarks of their respective owners. OpenAdminOS is not affiliated with, endorsed by, or sponsored by any of them.",
      ),
    ).toBeInTheDocument();
  });

  it("switches to nightly builds from About and checks for updates", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge({
      checkForUpdatesNow: vi.fn(async () => ({ status: "not-available" as const })),
    });
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/about", bridge });

    const nightly = await screen.findByRole("switch", { name: "Get nightly builds" });
    await waitFor(() => expect(nightly).toBeEnabled());
    expect(nightly).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText(/moves you back to the current stable release/)).toBeInTheDocument();

    await user.click(nightly);
    await waitFor(() => expect(nightly).toHaveAttribute("aria-checked", "true"));
    expect(bridge.setUpdateChannel).toHaveBeenCalledWith("nightly");

    await user.click(screen.getByRole("button", { name: "Check for updates" }));
    expect(await screen.findByText("Up to date on the nightly channel.")).toBeInTheDocument();
    expect(bridge.checkForUpdatesNow).toHaveBeenCalledTimes(1);
  });

  it("checks for updates from About while automatic checks are paused", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge({
      checkForUpdatesNow: vi.fn(async () => ({ status: "not-available" as const })),
    }, createMockAppState({ automaticNetworkRequestsEnabled: false }));
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/about", bridge });
    const check = await screen.findByRole("button", { name: "Check for updates" });
    await waitFor(() => expect(check).toBeEnabled());
    expect(screen.getByText("Automatic checks are paused in Settings > Privacy. You can still check here.")).toBeVisible();
    await user.click(check);
    expect(await screen.findByText("Up to date on the stable channel.")).toBeVisible();
    expect(bridge.checkForUpdatesNow).toHaveBeenCalledTimes(1);
  });

  it.each([
    [true, "Paused"],
    [false, "Disabled"],
  ])("shows registry counts with preference %s as %s when automatic requests are off", async (countsEnabled, status) => {
    const user = userEvent.setup();
    const bridge = makeMockBridge({}, createMockAppState({
      automaticNetworkRequestsEnabled: false,
      registryInstallCountsEnabled: countsEnabled,
    }));
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/about", bridge });
    await user.click(await screen.findByText("Readiness diagnostics"));
    const detail = screen.getByText("Sends the agent slug, app version, and platform for aggregate public registry stats.");
    expect(detail).toBeVisible();
    expect(within(detail.parentElement as HTMLElement).getByText(status)).toBeVisible();
  });

  it("shows the update channel in Privacy only once it is known", async () => {
    const nightly = makeMockBridge({
      platform: "macos",
      getUpdateChannel: vi.fn(async () => ({ channel: "nightly" as const })),
    });
    const { unmount } = renderRoute(<Settings />, {
      path: "/settings/:section?",
      route: "/settings/privacy",
      bridge: nightly,
    });
    expect(
      await screen.findByText(/Nightly prereleases, plus any newer stable release\./),
    ).toBeInTheDocument();
    unmount();

    const failing = makeMockBridge({
      platform: "macos",
      getUpdateChannel: vi.fn(async () => {
        throw new Error("The settings store is locked.");
      }),
    });
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/privacy", bridge: failing });
    // Privacy row and the About alert.
    expect(
      await screen.findAllByText(
        "The update channel could not be read. The settings store is locked. Reopen Settings to try again.",
      ),
    ).toHaveLength(2);
    expect(screen.getByText("Unknown")).toBeInTheDocument();
    expect(screen.queryByText("Stable releases only.", { exact: false })).not.toBeInTheDocument();
  });

  it("updates the Privacy row when nightly builds are turned on in About", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge({ platform: "macos" });
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/about", bridge });

    expect(await screen.findByText(/Stable releases only\./)).toBeInTheDocument();
    const nightly = await screen.findByRole("switch", { name: "Get nightly builds" });
    await waitFor(() => expect(nightly).toBeEnabled());
    await user.click(nightly);

    expect(await screen.findByText(/Nightly prereleases, plus any newer stable release\./)).toBeInTheDocument();
    expect(screen.queryByText(/Stable releases only\./)).not.toBeInTheDocument();
  });

  it("disables the update channel with an explanation on Linux", async () => {
    const bridge = makeMockBridge({
      getUpdateChannel: vi.fn(async () => ({
        channel: "stable" as const,
        unavailableReason: "linux" as const,
      })),
    });
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/about", bridge });

    expect(
      await screen.findByText(/Linux updates come from the apt repository or a manual download/),
    ).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Get nightly builds" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Check for updates" })).toBeDisabled();
  });

  it("shows why the local index model could not download, with the fix (design and enterprise round)", async () => {
    const message = "The local index model download could not reach registry.ollama.ai: its name did not resolve. Ollama downloads it itself and uses the proxy set in its own environment (HTTPS_PROXY), not this device's proxy setting. If this device reaches the internet through a proxy, set HTTPS_PROXY where Ollama runs and restart it. Otherwise check the network connection, then try again.";
    const bridge = makeMockBridge({
      getRetrievalStatus: vi.fn(async () => ({ available: true, version: "2026-11-01", chunkCount: 10, embeddingModel: "nomic-embed-text", ollamaReachable: true, embeddingModelInstalled: false, embeddingModelError: message })),
    });
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/privacy", bridge });
    expect(await screen.findByRole("alert", { name: "" })).toHaveTextContent(message);
  });

  it("shows an embedding check failure without an index and says when Ollama is unreachable", async () => {
    const message = "Ollama answered with a redirect to another address. Check Ollama's local endpoint, then refresh.";
    const bridge = makeMockBridge({
      getRetrievalStatus: vi.fn(async () => ({
        available: false, ollamaReachable: true, embeddingModelInstalled: false, embeddingModelError: message,
      })),
      refreshRetrievalIndex: vi.fn(async () => ({
        available: false, ollamaReachable: false, embeddingModelInstalled: false,
      })),
    });
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/privacy", bridge });
    expect(await screen.findByText(message)).toBeVisible();
    expect(screen.queryByText(/Ollama not reachable/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Check for index" }));
    expect(await screen.findByText(/Ollama not reachable/)).toBeVisible();
    expect(screen.queryByText(message)).toBeNull();
  });

  it("says the embedding model downloads on its own while Ollama answers and it is missing (PR #206 review round 1, Muse)", async () => {
    const bridge = makeMockBridge({
      getRetrievalStatus: vi.fn(async () => ({ available: false, ollamaReachable: true, embeddingModelInstalled: false })),
    });
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/privacy", bridge });
    expect(await screen.findByText("The embedding model is not installed yet. OpenAdminOS downloads it through Ollama at launch.")).toBeVisible();
    expect(screen.queryByText(/setting above/)).toBeNull();
  });

  it("never runs a Refresh and an index install at once, so neither reply replaces the other's (PR #206 review rounds 3 and 4)", async () => {
    let answerRefresh: (status: RetrievalStatus) => void = () => undefined;
    let answerInstall: (status: RetrievalStatus) => void = () => undefined;
    const missing: RetrievalStatus = { available: false, reason: "The documentation index is not installed.", ollamaReachable: true, embeddingModelInstalled: true };
    const bridge = makeMockBridge({
      getRetrievalStatus: vi.fn(async () => missing),
      refreshRetrievalIndex: vi.fn(() => new Promise<RetrievalStatus>((resolve) => {
        answerRefresh = resolve;
      })),
      installRetrievalIndex: vi.fn(() => new Promise<RetrievalStatus>((resolve) => {
        answerInstall = resolve;
      })),
    });
    renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/privacy", bridge });
    await screen.findByText(missing.reason!);
    const refresh = screen.getByRole("button", { name: "Check for index" });
    const fromFolder = screen.getByRole("button", { name: /^Install from folder/ });

    await userEvent.click(refresh);
    await waitFor(() => expect(fromFolder).toBeDisabled());
    await act(async () => answerRefresh(missing));
    await waitFor(() => expect(fromFolder).toBeEnabled());

    await userEvent.click(fromFolder);
    await waitFor(() => expect(refresh).toBeDisabled());
    await act(async () => answerInstall({ available: true, version: "2026-11-01", chunkCount: 12, ollamaReachable: true, embeddingModelInstalled: true }));
    await waitFor(() => expect(screen.queryByText(missing.reason!)).toBeNull());
    expect(bridge.refreshRetrievalIndex).toHaveBeenCalledTimes(1);
    expect(bridge.installRetrievalIndex).toHaveBeenCalledTimes(1);
  });

  it("shows an unavailable retrieval reason and checks for a refreshed index", async () => {
    const user = userEvent.setup();
    const reason = "The local Microsoft documentation index is not installed.";
    const getRetrievalStatus = vi.fn(async () => ({
      available: false,
      reason,
    }));
    const refreshRetrievalIndex = vi.fn(async () => ({
      available: false,
      reason,
    }));
    const bridge = makeMockBridge({
      getRetrievalStatus,
      refreshRetrievalIndex,
    });

    renderRoute(<Settings />, {
      path: "/settings/:section?",
      route: "/settings/privacy",
      bridge,
    });

    expect(await screen.findByText(reason)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Check for index" }));

    await waitFor(() => {
      expect(refreshRetrievalIndex).toHaveBeenCalledTimes(1);
    });
  });
});

function ConnectionsLocation() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname + location.search}</div>;
}

it("requires inline confirmation before enabling a paired client's device control", async () => {
  const state = createMockAppState();
  const client = {
    id: "client_sample", name: "Sample Client", deviceControl: false, createdAt: "2026-08-20T10:00:00.000Z",
  };
  const status = {
    enabled: true, running: true, port: 47_891, listeningPort: 47_891, clients: [client],
  };
  const setGatewayClientDeviceControl = vi.fn(async (_id: string, enabled: boolean) => ({
    ...status, clients: [{ ...client, deviceControl: enabled }],
  }));
  const bridge = makeMockBridge({
    getGatewayStatus: async () => status,
    enableGateway: vi.fn(),
    disableGateway: vi.fn(),
    pairGatewayClient: vi.fn(),
    revokeGatewayClient: vi.fn(),
    setGatewayClientDeviceControl,
  }, state);
  renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/gateway", bridge });
  const toggle = await screen.findByRole("switch", { name: "Device control for Sample Client" });
  expect(toggle).toHaveAttribute("aria-checked", "false");
  await userEvent.click(toggle);
  expect(screen.getByText("Sample Client can ask to control portals and apps on this device. Each session needs your Allow in OpenAdminOS, and every action waits for your confirmation.")).toBeInTheDocument();
  expect(setGatewayClientDeviceControl).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: /^Cancel$/ }));
  expect(toggle).toHaveAttribute("aria-checked", "false");
  await userEvent.click(toggle);
  await userEvent.click(screen.getByRole("button", { name: "Enable device control" }));
  await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "true"));
  expect(setGatewayClientDeviceControl).toHaveBeenLastCalledWith(client.id, true);
  await userEvent.click(toggle);
  await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "false"));
  expect(setGatewayClientDeviceControl).toHaveBeenLastCalledWith(client.id, false);
});
