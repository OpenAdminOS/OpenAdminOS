import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Button } from "../components/Button";
import {
  createMockAppState,
  makeMockBridge,
  mockProviders,
  renderWithAppState,
} from "../test/test-utils";
import { clearPendingIntent, createPendingIntent, readPendingIntent, writePendingIntent } from "./pending-intent";
import { OPENADMINOS_APP_CLIENT_ID } from "../shared/openAdminOS";

const INTUNE_PARTS = ["intune.people", "intune.devices", "intune.apps"];
import { useSetupFlow } from "./SetupFlowContext";
import { ORGANIZATION_COPY, PROVIDER_DETECTION_COPY, SETUP_COPY } from "../copy";

function SetupTrigger() {
  const { requireTenant } = useSetupFlow();
  return (
    <Button
      onClick={() =>
        requireTenant(
          createPendingIntent({ kind: "view-changes", returnTo: "/changes" }),
        )
      }
    >
      View changes
    </Button>
  );
}

describe("contextual tenant setup", () => {
  beforeEach(() => clearPendingIntent());

  it("cancels an in-flight browser sign-in and discards the pending action", async () => {
    const user = userEvent.setup();
    const emptyState = createMockAppState({ tenants: [], activeTenantId: undefined });
    const cancelConnectTenant = vi.fn(async () => undefined);
    const connectTenant = vi.fn(() => new Promise<never>(() => undefined));
    const bridge = makeMockBridge(
      { connectTenant, cancelConnectTenant },
      emptyState,
    );
    renderWithAppState(<SetupTrigger />, { route: "/changes", bridge });

    await user.click(await screen.findByRole("button", { name: "View changes" }));
    await user.click(await screen.findByRole("radio", { name: "OpenAdminOS app" }));
    await user.click(await screen.findByRole("checkbox", { name: "Intune" }));
    await user.click(
      await screen.findByRole("button", { name: /Approve \d+ read scopes and continue to Microsoft/ }),
    );
    await user.click(await screen.findByRole("button", { name: "Cancel sign-in" }));

    await waitFor(() => expect(cancelConnectTenant).toHaveBeenCalledOnce());
    expect(
      screen.queryByRole("heading", { name: "Connect a Microsoft 365 tenant" }),
    ).not.toBeInTheDocument();
  });

  it("restores a safe pending action after the renderer reloads", async () => {
    writePendingIntent(
      createPendingIntent(
        { kind: "view-changes", returnTo: "/changes" },
        new Date(),
      ),
    );
    renderWithAppState(<div>App content</div>, { route: "/chat" });

    expect(
      await screen.findByRole("heading", { name: "Tenant connected" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open Changes" })).toBeInTheDocument();
  });

  it("shows the OpenAdminOS enterprise application summary alongside a pending intent", async () => {
    writePendingIntent(
      createPendingIntent({ kind: "view-changes", returnTo: "/changes" }),
    );
    const tenant = {
      ...createMockAppState().tenants[0]!,
      appRegistration: {
        kind: "openadminos" as const,
        clientId: OPENADMINOS_APP_CLIENT_ID,
      },
    };
    renderWithAppState(<div>App content</div>, {
      route: "/chat",
      bridge: makeMockBridge(
        { getRequestedScopes: vi.fn(() => new Promise<never>(() => undefined)) },
        createMockAppState({ tenants: [tenant] }),
      ),
    });

    expect(
      await screen.findByText(new RegExp(`The enterprise application OpenAdminOS \\(app ID ${OPENADMINOS_APP_CLIENT_ID}\\)`)),
    ).toHaveTextContent("with delegated Microsoft Graph permissions, all read-only");
    expect(screen.queryByText(/with 3 delegated Microsoft Graph permissions/)).not.toBeInTheDocument();
    expect(
      screen.getByText(/Your original action is ready\. Continuing sends it through the normal tenant/),
    ).toBeInTheDocument();
  });

  it("names the legacy Graph CLI client instead of OpenAdminOS for a tenant connected before v0.5", async () => {
    writePendingIntent(
      createPendingIntent({ kind: "view-changes", returnTo: "/changes" }),
    );
    const tenant = {
      ...createMockAppState().tenants[0]!,
      appRegistration: {
        kind: "openadminos" as const,
        clientId: "14d82eec-204b-4c2f-b7e8-296a70dab67e",
      },
    };
    renderWithAppState(<div>App content</div>, {
      route: "/chat",
      bridge: makeMockBridge(
        { getRequestedScopes: vi.fn(() => new Promise<never>(() => undefined)) },
        createMockAppState({ tenants: [tenant] }),
      ),
    });

    expect(
      await screen.findByText(
        "Signed in with Microsoft Graph Command Line Tools, client ID 14d82eec-204b-4c2f-b7e8-296a70dab67e.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/The enterprise application OpenAdminOS/)).not.toBeInTheDocument();
  });

  it("shows the custom registration summary alongside a pending intent", async () => {
    writePendingIntent(
      createPendingIntent({ kind: "view-changes", returnTo: "/changes" }),
    );
    const tenant = {
      ...createMockAppState().tenants[0]!,
      appRegistration: {
        kind: "custom" as const,
        clientId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
      },
    };
    renderWithAppState(<div>App content</div>, {
      route: "/chat",
      bridge: makeMockBridge({}, createMockAppState({ tenants: [tenant] })),
    });

    expect(
      await screen.findByText(
        "Signed in with your app registration aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Your original action is ready\. Continuing sends it through the normal tenant/),
    ).toBeInTheDocument();
  });

  it("checks the provider pinned to a restored run instead of the active provider", async () => {
    writePendingIntent(
      createPendingIntent({
        kind: "agent-run",
        slug: "device-offboard",
        providerId: "anthropic",
        model: "claude-sonnet",
        returnTo: "/runs/run-1",
      }),
    );
    renderWithAppState(<div>App content</div>, { route: "/chat" });

    expect(
      await screen.findByRole("heading", { name: "Pick an LLM provider" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Tenant connected" })).not.toBeInTheDocument();
  });

  it("keeps a provider picked for a model fit rerun on that run, without changing the active provider", async () => {
    const user = userEvent.setup();
    writePendingIntent(
      createPendingIntent({
        kind: "agent-run",
        slug: "device-offboard",
        providerId: "anthropic",
        model: "claude-sonnet",
        modelFit: { reason: "context-too-small", providerId: "ollama", model: "llama3.1" },
        returnTo: "/runs/run-1",
      }),
    );
    const recheckProvider = vi.fn(async () => undefined);
    const bridge = makeMockBridge({ recheckProvider }, createMockAppState({ activeProviderId: "ollama" }));
    renderWithAppState(<div>App content</div>, { route: "/chat", bridge });

    await screen.findByRole("heading", { name: "Pick an LLM provider" });
    await user.click(screen.getByRole("button", { name: /Codex/ }));
    expect(await screen.findByRole("heading", { name: "Tenant connected" })).toBeInTheDocument();
    expect(readPendingIntent()).toMatchObject({ kind: "agent-run", providerId: "openai" });
    expect(readPendingIntent()).not.toHaveProperty("model");
    expect(bridge.setActiveProvider).not.toHaveBeenCalled();
    // The pick still gets the full check selecting a provider runs.
    expect(recheckProvider).toHaveBeenCalledWith("openai");
  });

  it("moves a one-run provider pick on only once its full check is done", async () => {
    const user = userEvent.setup();
    writePendingIntent(
      createPendingIntent({
        kind: "agent-run",
        slug: "device-offboard",
        providerId: "anthropic",
        modelFit: { reason: "context-too-small", providerId: "ollama", model: "llama3.1" },
        returnTo: "/runs/run-1",
      }),
    );
    const pending: Array<() => void> = [];
    const recheckProvider = vi.fn(() => new Promise<void>((resolve) => { pending.push(resolve); }));
    const bridge = makeMockBridge({ recheckProvider }, createMockAppState({ activeProviderId: "ollama" }));
    renderWithAppState(<div>App content</div>, { route: "/chat", bridge });

    await screen.findByRole("heading", { name: "Pick an LLM provider" });
    await user.click(screen.getByRole("button", { name: /Codex/ }));
    await waitFor(() => expect(recheckProvider).toHaveBeenCalledWith("openai"));
    // Codex shows as connected from the cached result, but setup waits for its check.
    expect(screen.getByRole("heading", { name: "Pick an LLM provider" })).toBeInTheDocument();
    // A second pick while the first check runs: the first one finishing does not move setup on.
    await user.click(screen.getByRole("button", { name: /Codex/ }));
    await waitFor(() => expect(recheckProvider).toHaveBeenCalledTimes(2));
    const reads = vi.mocked(bridge.getAppState).mock.calls.length;
    pending[0]!();
    // The first check's refresh has run.
    await waitFor(() => expect(vi.mocked(bridge.getAppState).mock.calls.length).toBeGreaterThan(reads));
    expect(screen.getByRole("heading", { name: "Pick an LLM provider" })).toBeInTheDocument();
    pending[1]!();
    expect(await screen.findByRole("heading", { name: "Tenant connected" })).toBeInTheDocument();
  });

  it("keeps an on-device rerun in setup when Ollama lists only Cloud models", async () => {
    const user = userEvent.setup();
    writePendingIntent(createPendingIntent({
      kind: "agent-run", slug: "device-offboard", providerId: "ollama",
      safeguards: { onDevice: true }, returnTo: "/runs/run-1",
    }));
    const providers = mockProviders.map((provider) => provider.id === "ollama"
      ? { ...provider, status: "connected" as const, models: ["alias", "glm-4.6:cloud"], defaultModel: "alias", remoteModels: ["alias"] }
      : provider);
    let state = createMockAppState({ providers });
    const bridge = makeMockBridge({ getAppState: vi.fn(async () => state) }, state);
    renderWithAppState(<div>App content</div>, { route: "/chat", bridge });

    expect(await screen.findByText(/Ollama has no available model for this on-device rerun/)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Tenant connected" })).toBeNull();

    state = { ...state, providers: providers.map((provider) => provider.id === "ollama"
      ? { ...provider, models: [...provider.models, "llama3.1"] } : provider) };
    await user.click(screen.getByRole("button", { name: "Recheck providers" }));
    expect(await screen.findByRole("heading", { name: "Tenant connected" })).toBeInTheDocument();
  });

  it("does not offer a self-hosted server outside this device for a model fit rerun", async () => {
    writePendingIntent(
      createPendingIntent({
        kind: "agent-run",
        slug: "device-offboard",
        providerId: "anthropic",
        modelFit: { reason: "context-too-small", providerId: "ollama", model: "llama3.1" },
        returnTo: "/runs/run-1",
      }),
    );
    const providers = mockProviders.map((provider) => (provider.id === "lm-studio" ? { ...provider, isLocal: false, status: "connected" as const } : provider));
    renderWithAppState(<div>App content</div>, { route: "/chat", bridge: makeMockBridge({}, createMockAppState({ activeProviderId: "ollama", providers })) });

    await screen.findByRole("heading", { name: "Pick an LLM provider" });
    expect(screen.queryByRole("button", { name: /LM Studio/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Codex/ })).toBeInTheDocument();
  });

  it("does not offer a connected hosted provider without a model the run could name for a model fit rerun", async () => {
    writePendingIntent(
      createPendingIntent({
        kind: "agent-run",
        slug: "device-offboard",
        providerId: "anthropic",
        modelFit: { reason: "context-too-small", providerId: "ollama", model: "llama3.1" },
        returnTo: "/runs/run-1",
      }),
    );
    // Codex reports only a CLI default placeholder.
    const providers = mockProviders.map((provider) => (provider.id === "openai" ? { ...provider, models: ["gemini-default"], defaultModel: "gemini-default" } : provider));
    renderWithAppState(<div>App content</div>, { route: "/chat", bridge: makeMockBridge({}, createMockAppState({ activeProviderId: "ollama", providers })) });

    await screen.findByRole("heading", { name: "Pick an LLM provider" });
    expect(screen.queryByRole("button", { name: /Codex/ })).toBeNull();
  });

  it("checks Azure OpenAI at its ready state for a usable model for a model fit rerun", async () => {
    writePendingIntent(
      createPendingIntent({
        kind: "agent-run",
        slug: "device-offboard",
        providerId: "azure-openai",
        modelFit: { reason: "context-too-small", providerId: "ollama", model: "llama3.1" },
        returnTo: "/runs/run-1",
      }),
    );
    // Azure is at "available" (its ready state), but its one model came from a policy lock.
    const providers = mockProviders.map((provider) => (provider.id === "azure-openai" ? { ...provider, status: "available" as const, models: ["dep"], defaultModel: "dep", modelsFromPolicy: true as const } : provider));
    renderWithAppState(<div>App content</div>, { route: "/chat", bridge: makeMockBridge({}, createMockAppState({ activeProviderId: "ollama", providers })) });

    expect(await screen.findByRole("heading", { name: "Pick an LLM provider" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Azure OpenAI/ })).toBeNull();
  });

  it("treats a configured Azure provider at available as ready, matching the host", async () => {
    const providers = mockProviders.map((provider) =>
      provider.id === "azure-openai"
        ? { ...provider, status: "available" as const, models: ["gpt-4o"], defaultModel: "gpt-4o" }
        : provider,
    );
    writePendingIntent(
      createPendingIntent({
        kind: "agent-run",
        slug: "device-offboard",
        providerId: "azure-openai",
        model: "gpt-4o",
        returnTo: "/runs/run-1",
      }),
    );
    renderWithAppState(<div>App content</div>, {
      route: "/chat",
      bridge: makeMockBridge({}, createMockAppState({ activeProviderId: "azure-openai", providers })),
    });

    expect(
      await screen.findByRole("heading", { name: "Tenant connected" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Pick an LLM provider" })).not.toBeInTheDocument();
  });

  it("connects with the OpenAdminOS app once the admin chooses it", async () => {
    const user = userEvent.setup();
    const emptyState = createMockAppState({ tenants: [], activeTenantId: undefined });
    const connectTenant = vi.fn(async () => createMockAppState());
    renderSetup(makeMockBridge({ connectTenant }, emptyState));

    await user.click(await screen.findByRole("button", { name: "Connect tenant" }));
    await user.click(await screen.findByRole("radio", { name: "OpenAdminOS app" }));
    await user.click(await screen.findByRole("checkbox", { name: "Intune" }));
    await user.click(
      await screen.findByRole("button", { name: /Approve \d+ read scopes and continue to Microsoft/ }),
    );
    expect(connectTenant).toHaveBeenCalledWith({
      partIds: INTUNE_PARTS,
    });
  });

  it("shows the loaded delegated permission count after an OpenAdminOS connection", async () => {
    const user = userEvent.setup();
    const emptyState = createMockAppState({ tenants: [], activeTenantId: undefined });
    const tenant = {
      ...createMockAppState().tenants[0]!,
      appRegistration: {
        kind: "openadminos" as const,
        clientId: OPENADMINOS_APP_CLIENT_ID,
      },
    };
    const connectedState = createMockAppState({ tenants: [tenant] });
    const bridge = makeMockBridge(
      {
        getRequestedScopes: vi.fn(async () => [
          { service: "intune" as const, partId: "intune.devices", name: "Device.Read.All", mode: "read" as const, rationale: "Read devices" },
          { service: "intune" as const, partId: "intune.people", name: "User.Read.All", mode: "read" as const, rationale: "Read users" },
        ]),
        connectTenant: vi.fn(async () => connectedState),
      },
      emptyState,
    );
    renderSetup(bridge);

    await user.click(await screen.findByRole("button", { name: "Connect tenant" }));
    await user.click(await screen.findByRole("radio", { name: "OpenAdminOS app" }));
    await user.click(await screen.findByRole("checkbox", { name: "Intune" }));
    await user.click(
      await screen.findByRole("button", { name: /Approve \d+ read scopes and continue to Microsoft/ }),
    );

    expect(
      await screen.findByText(/with 5 delegated Microsoft Graph permissions, all read-only/),
    ).toBeInTheDocument();
  });

  it("connects with a custom app registration when the admin supplies one", async () => {
    const user = userEvent.setup();
    const emptyState = createMockAppState({ tenants: [], activeTenantId: undefined });
    const connectTenant = vi.fn(async () => createMockAppState());
    renderSetup(makeMockBridge({ connectTenant }, emptyState));

    await user.click(
      await screen.findByRole("button", { name: OWN_REGISTRATION_ENTRY }),
    );
    await user.type(
      screen.getByLabelText(/Application \(client\) ID/i),
      "d1de0a94-f67a-421d-8804-a235955ffd69",
    );
    await user.type(
      screen.getByLabelText(/Directory \(tenant\) ID/i),
      "contoso.onmicrosoft.com",
    );
    await user.click(
      screen.getByRole("button", { name: SETUP_COPY.ownRegistrationSignIn }),
    );

    expect(connectTenant).toHaveBeenCalledWith({
      appRegistration: {
        clientId: "d1de0a94-f67a-421d-8804-a235955ffd69",
        directoryTenantId: "contoso.onmicrosoft.com",
      },
    });
  });

  it("requires at least one service and counts shared scopes once", async () => {
    const user = userEvent.setup();
    const emptyState = createMockAppState({ tenants: [], activeTenantId: undefined });
    renderSetup(makeMockBridge({}, emptyState));

    await user.click(await screen.findByRole("button", { name: "Connect tenant" }));
    await user.click(await screen.findByRole("radio", { name: "OpenAdminOS app" }));
    for (const name of ["Intune", "Entra", "Defender"]) {
      expect(await screen.findByRole("checkbox", { name })).not.toBeChecked();
    }
    const approve = screen.getByRole("button", { name: /Approve \d+ read scopes/ });
    expect(approve).toBeDisabled();
    expect(approve).toHaveAccessibleDescription(SETUP_COPY.selectServiceReason);

    await user.click(screen.getByRole("checkbox", { name: "Intune" }));
    expect(
      screen.getByRole("button", { name: "Approve 10 read scopes and continue to Microsoft" }),
    ).toBeEnabled();
    // Entra shares users, groups, organization and Entra devices with Intune.
    await user.click(screen.getByRole("checkbox", { name: "Entra" }));
    expect(
      screen.getByRole("button", { name: "Approve 17 read scopes and continue to Microsoft" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Defender" }));
    expect(
      screen.getByRole("button", { name: "Approve 20 read scopes and continue to Microsoft" }),
    ).toBeInTheDocument();
  });

  it("shows a part another selected service already covers as included", async () => {
    const user = userEvent.setup();
    const emptyState = createMockAppState({ tenants: [], activeTenantId: undefined });
    const connectTenant = vi.fn(async () => createMockAppState());
    renderSetup(makeMockBridge({ connectTenant }, emptyState));

    await user.click(await screen.findByRole("button", { name: "Connect tenant" }));
    await user.click(await screen.findByRole("radio", { name: "OpenAdminOS app" }));
    await user.click(await screen.findByRole("checkbox", { name: "Intune" }));
    await user.click(screen.getByRole("button", { name: "Review Entra parts and scopes" }));

    const people = screen.getByRole("checkbox", { name: "Entra users and groups" });
    expect(people).toBeChecked();
    expect(people).toBeDisabled();
    expect(people).toHaveAccessibleDescription("Included with Intune");
    const devices = screen.getByRole("checkbox", { name: "Entra devices" });
    expect(devices).toBeChecked();
    expect(devices).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Entra sign-in logs" })).not.toBeChecked();
    // Two of six Entra parts are included, so Entra is partly selected.
    expect(screen.getByRole("checkbox", { name: "Entra" })).toHaveAttribute("aria-checked", "mixed");

    // Selecting all of Entra adds no scope twice, and the request lists explicit parts.
    await user.click(screen.getByRole("checkbox", { name: "Entra" }));
    expect(screen.getByRole("checkbox", { name: "Entra" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Entra PIM eligibility reads" })).not.toBeChecked();
    await user.click(
      screen.getByRole("button", { name: "Approve 17 read scopes and continue to Microsoft" }),
    );
    expect(connectTenant).toHaveBeenCalledWith({
      partIds: [
        "intune.people",
        "intune.devices",
        "intune.apps",
        "entra.people",
        "entra.devices",
        "entra.apps",
        "entra.access",
        "entra.policies",
        "entra.signins",
      ],
    });
  });

  it("shows the Intune people part as included when Entra is selected", async () => {
    const user = userEvent.setup();
    const emptyState = createMockAppState({ tenants: [], activeTenantId: undefined });
    renderSetup(makeMockBridge({}, emptyState));

    await user.click(await screen.findByRole("button", { name: "Connect tenant" }));
    await user.click(await screen.findByRole("radio", { name: "OpenAdminOS app" }));
    await user.click(await screen.findByRole("checkbox", { name: "Entra" }));
    await user.click(screen.getByRole("button", { name: "Review Intune parts and scopes" }));

    const people = screen.getByRole("checkbox", { name: "Intune users and groups" });
    expect(people).toBeChecked();
    expect(people).toBeDisabled();
    expect(people).toHaveAccessibleDescription("Included with Entra");
    expect(screen.getByRole("checkbox", { name: "Intune" })).toHaveAttribute("aria-checked", "mixed");
    expect(
      screen.getByRole("button", { name: "Approve 11 read scopes and continue to Microsoft" }),
    ).toBeEnabled();
  });

  it("expands a service to its parts and sends only the chosen parts", async () => {
    const user = userEvent.setup();
    const emptyState = createMockAppState({ tenants: [], activeTenantId: undefined });
    const connectTenant = vi.fn(async () => createMockAppState());
    renderSetup(makeMockBridge({ connectTenant }, emptyState));

    await user.click(await screen.findByRole("button", { name: "Connect tenant" }));
    await user.click(await screen.findByRole("radio", { name: "OpenAdminOS app" }));
    await user.click(await screen.findByRole("button", { name: "Review Entra parts and scopes" }));
    // Parts start unselected like their service.
    const signIns = screen.getByRole("checkbox", { name: "Entra sign-in logs" });
    expect(signIns).not.toBeChecked();
    expect(screen.getByText("AuditLog.Read.All")).toBeVisible();
    await user.click(signIns);
    expect(screen.getByRole("checkbox", { name: "Entra" })).toHaveAttribute("aria-checked", "mixed");
    await user.click(screen.getByRole("checkbox", { name: "Entra Conditional Access and policies" }));
    await user.click(
      screen.getByRole("button", { name: "Approve 3 read scopes and continue to Microsoft" }),
    );
    expect(connectTenant).toHaveBeenCalledWith({
      partIds: ["entra.policies", "entra.signins"],
    });
  });

  it("hides the service picker for an own app registration", async () => {
    const user = userEvent.setup();
    const emptyState = createMockAppState({ tenants: [], activeTenantId: undefined });
    renderSetup(makeMockBridge({}, emptyState));

    await user.click(await screen.findByRole("button", { name: "Connect tenant" }));
    await user.click(await screen.findByRole("radio", { name: "OpenAdminOS app" }));
    expect(await screen.findByRole("button", { name: "Review Intune parts and scopes" })).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Your own app registration" }));
    expect(screen.getByText(SETUP_COPY.ownRegistrationServicesNote)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Review Intune parts and scopes" })).not.toBeInTheDocument();
    expect(screen.queryByText(/scopes selected/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: SETUP_COPY.ownRegistrationSignIn })).toBeInTheDocument();
  });

  it("generates, copies, and saves an admin registration script", async () => {
    const user = userEvent.setup();
    const emptyState = createMockAppState({ tenants: [], activeTenantId: undefined });
    const bridge = makeMockBridge({}, emptyState);
    renderSetup(bridge);

    await user.click(
      await screen.findByRole("button", {
        name: OWN_REGISTRATION_ENTRY,
      }),
    );
    const displayName = screen.getByLabelText("Application display name");
    await user.click(screen.getByRole("button", { name: "Generate setup script" }));
    expect(screen.getByRole("alert")).toHaveTextContent(SETUP_COPY.selectServiceReason);
    await user.click(await screen.findByRole("checkbox", { name: "Intune" }));
    await user.clear(displayName);
    await user.type(displayName, "Contoso's OpenAdminOS");
    await user.click(screen.getByRole("button", { name: "Generate setup script" }));

    const script = screen.getByLabelText("PowerShell setup script");
    expect((script as HTMLTextAreaElement).value).toContain("Contoso''s OpenAdminOS");
    expect(
      (screen.getByLabelText("Message for your admin") as HTMLTextAreaElement).value,
    ).toContain("delegated and read-only");

    await user.click(screen.getByRole("button", { name: "Copy script" }));
    expect(bridge.writeClipboardText).toHaveBeenCalledWith(
      expect.stringContaining("New-MgApplication"),
    );
    await user.click(screen.getByRole("button", { name: "Save script" }));
    expect(bridge.saveTextFile).toHaveBeenCalledWith(
      expect.objectContaining({
        suggestedName: "OpenAdminOS-registration-setup.ps1",
        filters: [{ name: "PowerShell script", extensions: ["ps1"] }],
      }),
    );
    await user.click(screen.getByRole("button", { name: "Copy message" }));
    expect(bridge.writeClipboardText).toHaveBeenLastCalledWith(
      expect.stringContaining("trust-model/authentication"),
    );
  });

  it("never asks for a client secret", async () => {
    const user = userEvent.setup();
    const emptyState = createMockAppState({ tenants: [], activeTenantId: undefined });
    renderSetup(makeMockBridge({}, emptyState));
    await user.click(
      await screen.findByRole("button", { name: OWN_REGISTRATION_ENTRY }),
    );
    expect(screen.queryByLabelText(/secret/i)).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "No client secret is used. OpenAdminOS signs in as a public client (Authorization Code with PKCE), so there is no secret to store on this device.",
      ),
    ).toBeInTheDocument();
  });

  it("opens no welcome screen and no setup dialog on a launch with no tenants", async () => {
    const emptyState = createMockAppState({ tenants: [], activeTenantId: undefined });
    renderSetup(makeMockBridge({}, emptyState));

    expect(await screen.findByText("App content")).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Welcome to OpenAdminOS" })).not.toBeInTheDocument();
  });

  it("opens setup on the permissions stage with nothing chosen", async () => {
    const user = userEvent.setup();
    const emptyState = createMockAppState({ tenants: [], activeTenantId: undefined });
    renderSetup(makeMockBridge({}, emptyState));

    await user.click(await screen.findByRole("button", { name: "Connect tenant" }));
    expect(
      await screen.findByRole("heading", { name: "Connect a Microsoft 365 tenant" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Approve \d+ read scopes and continue to Microsoft/ })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Application \(client\) ID/i)).not.toBeInTheDocument();
    expectUnchosenSignIn();
  });

  it("preselects the service parts an entry point names and keeps the app choice open", async () => {
    const user = userEvent.setup();
    const connectTenant = vi.fn(async () => createMockAppState());
    const emptyState = createMockAppState({ tenants: [], activeTenantId: undefined });
    renderSetup(makeMockBridge({ connectTenant }, emptyState));

    await user.click(await screen.findByRole("button", { name: "Connect Intune devices" }));
    expectUnchosenSignIn();
    await user.click(screen.getByRole("radio", { name: "OpenAdminOS app" }));
    await user.click(
      await screen.findByRole("button", { name: /Approve \d+ read scopes and continue to Microsoft/ }),
    );
    await waitFor(() => expect(connectTenant).toHaveBeenCalledWith({ partIds: ["intune.devices"] }));
  });

  it("continues first-run setup into provider selection when no provider is connected", async () => {
    const user = userEvent.setup();
    const providers = mockProviders.map((provider) => ({
      ...provider,
      status: "available" as const,
    }));
    const emptyState = createMockAppState({
      tenants: [],
      activeTenantId: undefined,
      providers,
    });
    renderSetup(makeMockBridge({}, emptyState));

    await user.click(await screen.findByRole("button", { name: "Connect tenant" }));
    await user.click(await screen.findByRole("radio", { name: "OpenAdminOS app" }));
    await user.click(await screen.findByRole("checkbox", { name: "Intune" }));
    await user.click(
      await screen.findByRole("button", { name: /Approve \d+ read scopes and continue to Microsoft/ }),
    );

    expect(
      await screen.findByRole("heading", { name: "Pick an LLM provider" }),
    ).toBeInTheDocument();
  });

  it("lists a ready hosted provider first as detected, without selecting it", async () => {
    const user = userEvent.setup();
    // No local provider is ready; only the Codex CLI is signed in.
    const providers = mockProviders.map((provider) =>
      provider.id === "openai"
        ? provider
        : { ...provider, status: provider.isLocal ? ("error" as const) : ("not-installed" as const) },
    );
    const emptyState = createMockAppState({
      tenants: [],
      activeTenantId: undefined,
      activeProviderId: "ollama",
      providers,
    });
    const bridge = makeMockBridge({}, emptyState);
    renderSetup(bridge);

    await user.click(await screen.findByRole("button", { name: "Connect tenant" }));
    await user.click(await screen.findByRole("radio", { name: "OpenAdminOS app" }));
    await user.click(await screen.findByRole("checkbox", { name: "Intune" }));
    await user.click(
      await screen.findByRole("button", { name: /Approve \d+ read scopes and continue to Microsoft/ }),
    );

    const detected = await screen.findByRole("region", { name: PROVIDER_DETECTION_COPY.detectedLabel });
    const openai = providers.find((provider) => provider.id === "openai")!;
    expect(within(detected).getByText(openai.description)).toBeInTheDocument();
    expect(within(detected).queryByText("Anthropic")).not.toBeInTheDocument();
    // Detected first: the section precedes the provider grid.
    const grid = screen.getByRole("button", { name: /Ollama/ });
    expect(detected.compareDocumentPosition(grid) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(bridge.setActiveProvider).not.toHaveBeenCalled();

    await user.click(within(detected).getByRole("button", { name: PROVIDER_DETECTION_COPY.useDetected("Codex") }));
    await waitFor(() => expect(bridge.setActiveProvider).toHaveBeenCalledWith("openai"));
  });

  it("opens every connect entry point on two equal, unchosen sign-in choices", async () => {
    const user = userEvent.setup();
    const emptyState = createMockAppState({ tenants: [], activeTenantId: undefined });
    renderWithAppState(
      <>
        <SetupTrigger />
        <OpenSetupButton />
        <RequireProviderButton onReady={() => undefined} />
      </>,
      { route: "/changes", bridge: makeMockBridge({}, emptyState) },
    );

    for (const name of ["View changes", "Open setup", "Run agent"]) {
      await user.click(await screen.findByRole("button", { name }));
      await screen.findByRole("heading", { name: "Connect a Microsoft 365 tenant" });
      expectUnchosenSignIn();
      expect(await screen.findByRole("checkbox", { name: "Intune" })).not.toBeChecked();
      expect(screen.queryByRole("button", { name: "Change" })).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Cancel" }));
    }
  });

  it("explains each choice and keeps Approve disabled with a visible reason until one is chosen", async () => {
    const user = userEvent.setup();
    const emptyState = createMockAppState({ tenants: [], activeTenantId: undefined });
    const connectTenant = vi.fn(async (_options?: unknown) => createMockAppState());
    renderWithAppState(<OpenSetupButton />, {
      route: "/chat",
      bridge: makeMockBridge({ connectTenant }, emptyState),
    });
    await user.click(await screen.findByRole("button", { name: "Open setup" }));

    const openAdminOS = await screen.findByRole("radio", { name: "OpenAdminOS app" });
    const own = screen.getByRole("radio", { name: "Your own app registration" });
    expect(openAdminOS).toHaveAccessibleDescription(
      new RegExp(`sign-in logs as OpenAdminOS, client ID ${OPENADMINOS_APP_CLIENT_ID}`),
    );
    expect(openAdminOS).toHaveAccessibleDescription(/No client secret\. Tokens are stored on this device only\./);
    expect(own).toHaveAccessibleDescription(/organization creates and owns/);
    expect(own).toHaveAccessibleDescription(/Conditional Access/);
    expect(own).toHaveAccessibleDescription(/No client secret\. Tokens are stored on this device only\./);

    const approve = await screen.findByRole("button", { name: /Approve \d+ read scopes/ });
    await waitFor(() => expect(approve).toHaveAccessibleDescription(SETUP_COPY.chooseSignInReason));
    expect(screen.getByText(SETUP_COPY.chooseSignInReason)).toBeVisible();

    await user.click(await screen.findByRole("checkbox", { name: "Intune" }));
    await user.click(own);
    expect(approve).toBeDisabled();
    expect(screen.getByText(SETUP_COPY.clientIdRequiredReason)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Application \(client\) ID/i), "not-a-guid");
    expect(screen.getByText(SETUP_COPY.clientIdInvalidReason)).toBeInTheDocument();
    await user.clear(screen.getByLabelText(/Application \(client\) ID/i));
    await user.type(
      screen.getByLabelText(/Application \(client\) ID/i),
      "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    );
    expect(approve).toBeEnabled();

    await user.click(openAdminOS);
    expect(approve).toBeEnabled();
    expect(screen.queryByLabelText(/Application \(client\) ID/i)).not.toBeInTheDocument();

    // The custom client ID typed before switching back must not be sent.
    await user.click(approve);
    await waitFor(() => expect(connectTenant).toHaveBeenCalledTimes(1));
    expect(connectTenant).toHaveBeenCalledWith({ partIds: INTUNE_PARTS });
    expect(connectTenant.mock.calls[0]?.[0]).not.toHaveProperty("appRegistration");
  });

  it("announces loading permissions in the collapsed service summary", async () => {
    const user = userEvent.setup();
    const emptyState = createMockAppState({ tenants: [], activeTenantId: undefined });
    renderSetup(makeMockBridge({
      getRequestedScopes: vi.fn(() => new Promise<never>(() => undefined)),
    }, emptyState));

    await user.click(await screen.findByRole("button", { name: "Connect with Intune summary" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByRole("status")).toHaveTextContent("Intune · Loading requested permissions…");
    expect(dialog.getByRole("button", { name: "Change" })).toHaveAttribute("aria-expanded", "false");
    expect(dialog.queryByText(/0 read-only permissions/)).not.toBeInTheDocument();
  });

  it("uses the singular label for one requested permission in the service summary", async () => {
    const user = userEvent.setup();
    const emptyState = createMockAppState({ tenants: [], activeTenantId: undefined });
    renderSetup(makeMockBridge({
      getRequestedScopes: vi.fn(async () => [
        { service: "intune" as const, partId: "intune.devices", name: "Device.Read.All", mode: "read" as const, rationale: "Read devices" },
      ]),
    }, emptyState));

    await user.click(await screen.findByRole("button", { name: "Connect with Intune summary" }));
    expect(await screen.findByText("Intune · 1 read-only permission")).toBeInTheDocument();
  });

  it("opens generic setup with an unchosen app and the full picker after cancelling a guided setup", async () => {
    const user = userEvent.setup();
    const emptyState = createMockAppState({ tenants: [], activeTenantId: undefined });
    renderSetup(makeMockBridge({}, emptyState));

    for (const entry of ["Connect tenant", "Connect Intune devices"]) {
      await user.click(await screen.findByRole("button", { name: "Connect with Intune summary" }));
      expect(await screen.findByRole("radio", { name: "OpenAdminOS app" })).toBeChecked();
      expect(screen.getByRole("button", { name: "Change" })).toHaveAttribute("aria-expanded", "false");
      await user.click(screen.getByRole("button", { name: "Cancel" }));

      await user.click(await screen.findByRole("button", { name: entry }));
      await screen.findByRole("checkbox", { name: "Intune" });
      expectUnchosenSignIn();
      for (const service of ["Entra", "Defender"]) {
        expect(screen.getByRole("checkbox", { name: service })).toBeInTheDocument();
      }
      expect(screen.queryByRole("button", { name: "Change" })).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Cancel" }));
    }
  });

  it("opens with the own registration chosen from an own-registration entry point", async () => {
    const user = userEvent.setup();
    const emptyState = createMockAppState({ tenants: [], activeTenantId: undefined });
    renderSetup(makeMockBridge({}, emptyState));
    await user.click(
      await screen.findByRole("button", { name: OWN_REGISTRATION_ENTRY }),
    );
    expect(await screen.findByRole("radio", { name: "Your own app registration" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "OpenAdminOS app" })).not.toBeChecked();
  });

  it("preselects the most recent saved registration and allows another one", async () => {
    const user = userEvent.setup();
    const connectTenant = vi.fn(async () => createMockAppState());
    const emptyState = createMockAppState({
      tenants: [],
      activeTenantId: undefined,
      savedAppRegistrations: [
        {
          clientId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
          directoryTenantId: "contoso.onmicrosoft.com",
          label: "Contoso admin app",
          lastUsedAt: "2026-11-03T10:00:00.000Z",
        },
        { clientId: "11111111-2222-4333-8444-555555555555", lastUsedAt: "2026-11-01T10:00:00.000Z" },
      ],
    });
    renderWithAppState(<OpenSetupButton />, {
      route: "/chat",
      bridge: makeMockBridge({ connectTenant }, emptyState),
    });
    await user.click(await screen.findByRole("button", { name: "Open setup" }));
    expect(screen.queryByRole("radio", { name: /Contoso admin app/ })).not.toBeInTheDocument();

    await user.click(await screen.findByRole("radio", { name: "Your own app registration" }));
    expect(screen.getByRole("radio", { name: /Contoso admin app/ })).toBeChecked();
    expect(screen.queryByLabelText(/Application \(client\) ID/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: SETUP_COPY.ownRegistrationSignIn }));
    expect(connectTenant).toHaveBeenLastCalledWith({
      appRegistration: {
        clientId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
        directoryTenantId: "contoso.onmicrosoft.com",
        label: "Contoso admin app",
      },
    });
  });

  it("enters a different registration next to saved ones", async () => {
    const user = userEvent.setup();
    const connectTenant = vi.fn(async () => createMockAppState());
    const emptyState = createMockAppState({
      tenants: [],
      activeTenantId: undefined,
      savedAppRegistrations: [
        { clientId: "11111111-2222-4333-8444-555555555555", lastUsedAt: "2026-11-01T10:00:00.000Z" },
      ],
    });
    renderWithAppState(<OpenSetupButton />, {
      route: "/chat",
      bridge: makeMockBridge({ connectTenant }, emptyState),
    });
    await user.click(await screen.findByRole("button", { name: "Open setup" }));
    await user.click(await screen.findByRole("radio", { name: "Your own app registration" }));
    await user.click(screen.getByRole("radio", { name: SETUP_COPY.newRegistrationOption }));
    await user.type(
      screen.getByLabelText(/Application \(client\) ID/i),
      "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    );
    await user.type(screen.getByLabelText(/Label \(optional\)/), "Fabrikam app");
    await user.click(screen.getByRole("button", { name: SETUP_COPY.ownRegistrationSignIn }));
    expect(connectTenant).toHaveBeenLastCalledWith({
      appRegistration: { clientId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", label: "Fabrikam app" },
    });
  });

  it("requests consent, retries, and edits with the same own registration", async () => {
    const user = userEvent.setup();
    const connectTenant = vi.fn(async () => {
      throw new Error("Admin consent has not been granted for your app registration.");
    });
    const writeClipboardText = vi.fn(async (_text: string) => undefined);
    const emptyState = createMockAppState({ tenants: [], activeTenantId: undefined });
    renderSetup(makeMockBridge({ connectTenant, writeClipboardText }, emptyState));
    await user.click(
      await screen.findByRole("button", { name: OWN_REGISTRATION_ENTRY }),
    );
    await user.type(
      screen.getByLabelText(/Application \(client\) ID/i),
      "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    );
    await user.click(screen.getByRole("button", { name: SETUP_COPY.ownRegistrationSignIn }));
    expect(await screen.findByRole("heading", { name: "Admin approval needed" })).toBeInTheDocument();
    const expected = {
      appRegistration: { clientId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee" },
    };
    await user.click(screen.getByRole("button", { name: "Ask an admin" }));
    const link = new URL(writeClipboardText.mock.calls[0]![0].match(/https:\/\/\S+/)![0]);
    expect(link.searchParams.get("client_id")).toBe(expected.appRegistration.clientId);
    expect(link.searchParams.get("scope")).toBe("https://graph.microsoft.com/.default");

    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(connectTenant).toHaveBeenCalledTimes(2));
    expect(connectTenant).toHaveBeenNthCalledWith(2, expected);

    await user.click(await screen.findByRole("button", { name: SETUP_COPY.editSignIn }));
    expect(await screen.findByRole("radio", { name: "Your own app registration" })).toBeChecked();
    expect(screen.getByLabelText(/Application \(client\) ID/i)).toHaveValue(
      "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    );
  });
});

const OWN_REGISTRATION_ENTRY = "Use your own app registration";

/** The setup entry points the app offers: Connect, own registration and a named service part. */
function SetupEntryPoints() {
  const { openSetup, openSetupForParts, openOwnRegistration } = useSetupFlow();
  return (
    <div>
      <div>App content</div>
      <Button onClick={() => openSetup()}>Connect tenant</Button>
      <Button onClick={() => openOwnRegistration()}>{OWN_REGISTRATION_ENTRY}</Button>
      <Button onClick={() => openSetupForParts(["intune.devices"])}>Connect Intune devices</Button>
      <Button onClick={() => openSetupForParts(["intune.devices"], { initialApp: "openadminos", summarizePickedServices: true })}>
        Connect with Intune summary
      </Button>
    </div>
  );
}

function renderSetup(bridge?: ReturnType<typeof makeMockBridge>) {
  return renderWithAppState(<SetupEntryPoints />, { route: "/chat", ...(bridge ? { bridge } : {}) });
}


function expectUnchosenSignIn() {
  const openAdminOS = screen.getByRole("radio", { name: "OpenAdminOS app" });
  const own = screen.getByRole("radio", { name: "Your own app registration" });
  expect(openAdminOS).not.toBeChecked();
  expect(own).not.toBeChecked();
  expect(screen.getByRole("button", { name: /Approve \d+ read scopes/ })).toBeDisabled();
  expect(screen.getByText(SETUP_COPY.chooseSignInReason)).toBeInTheDocument();
}

function OpenSetupButton() {
  const { openSetup } = useSetupFlow();
  return <Button onClick={() => openSetup()}>Open setup</Button>;
}

function RequireProviderButton({ onReady }: { onReady: () => void }) {
  const { requireTenantAndProvider } = useSetupFlow();
  return (
    <Button
      onClick={() => {
        if (
          requireTenantAndProvider(
            createPendingIntent({ kind: "agent-run", slug: "find-inactive-devices", returnTo: "/agents" }),
          )
        ) {
          onReady();
        }
      }}
    >
      Run agent
    </Button>
  );
}

describe("connecting an organization whose disconnect is still cleaning up (Disconnect redesign)", () => {
  beforeEach(() => clearPendingIntent());

  it("shows the designed message with Retry cleanup in the sign-in error", async () => {
    const user = userEvent.setup();
    const pending = { tenantId: "tenant-1", displayName: "Contoso", removedAt: "2026-11-09T10:00:00.000Z", error: "The Microsoft sign-in could not be removed. Locked." };
    const emptyState = createMockAppState({ tenants: [], activeTenantId: undefined, tenantCleanups: [pending] });
    const message = "Disconnecting Contoso has not finished on this device: The Microsoft sign-in could not be removed. Locked. Retry cleanup on Connections, then connect again.";
    const connectTenant = vi.fn(async () => {
      throw new Error(message);
    });
    const bridge = makeMockBridge({ connectTenant }, emptyState);
    renderSetup(bridge);

    await user.click(await screen.findByRole("button", { name: "Connect tenant" }));
    await user.click(await screen.findByRole("radio", { name: "OpenAdminOS app" }));
    await user.click(await screen.findByRole("checkbox", { name: "Intune" }));
    await user.click(await screen.findByRole("button", { name: /Approve \d+ read scopes and continue to Microsoft/ }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(message)).toBeInTheDocument();
    const notice = within(dialog).getByRole("region", { name: ORGANIZATION_COPY.cleanupHeading });
    await user.click(within(notice).getByRole("button", { name: `${ORGANIZATION_COPY.retryCleanup}, Contoso` }));
    await waitFor(() => expect(bridge.retryTenantCleanup).toHaveBeenCalledWith("tenant-1"));
  });
});
