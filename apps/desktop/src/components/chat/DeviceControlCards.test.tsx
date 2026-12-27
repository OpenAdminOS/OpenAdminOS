import type { DeviceControlPermissionNotice } from "@openadminos/agent-sdk";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { ActiveDeviceControlSession, DeviceControlActionConfirmation, DeviceControlApproval, DeviceControlClickConfirmation, DeviceControlCaptureConsent } from "../../shared/openAdminOS";
import { makeMockBridge, renderWithAppState } from "../../test/test-utils";
import { DeviceControlReviewBanner, DeviceControlStatus } from "../DeviceControlStatus";
import { ActionCard, CaptureConsentCard, WAITING_FOR_CONFIRMATION } from "../DeviceControlDecisionCards";
import { DeviceControlIntro, DeviceControlReviews } from "./DeviceControlCards";

const chatOrigin = (conversationId: string) => ({ origin: { kind: "chat" as const, conversationId }, conversationId });

const session: Extract<ActiveDeviceControlSession, { surface: "portal"; conversationId: string }> = {
    surface: "portal", target: { kind: "portal", id: "intune", name: "Intune" },
  id: "session-1",
  ...chatOrigin("chat-1"),
  mcp: { id: "windows", name: "Windows MCP" },
  portal: { id: "intune", name: "Intune" },
  organization: { id: "org-1", name: "Contoso Demo" },
  mode: "write",
  startedAt: "",
};

function approval(provider: DeviceControlApproval["provider"]): Extract<DeviceControlApproval, { conversationId: string }> {
  return { ...session, sessionId: session.id, id: "request-1", provider, expiresAt: new Date(Date.now() + 102_000).toISOString() };
}

function click(): DeviceControlClickConfirmation {
  return {
    id: "click-1", ...chatOrigin("chat-1"), session, portal: session.portal, url: "https://intune.microsoft.com/devices?param=private",
    role: "button", name: "Retire", verb: "portal_click", expiresAt: new Date(Date.now() + 120_000).toISOString(),
  };
}

const desktopSession = {
  ...session, surface: "desktop", portal: undefined, organization: null,
  target: { kind: "app", name: "Sample Notes", image: "SampleNotes.exe" },
} as const satisfies ActiveDeviceControlSession;

function desktopAction(fields: Partial<Extract<DeviceControlActionConfirmation, { conversationId: string }>> = {}): Extract<DeviceControlActionConfirmation, { conversationId: string }> {
  return {
    id: "action-1", sessionId: desktopSession.id, ...chatOrigin(desktopSession.conversationId),
    target: desktopSession.target, surface: "desktop", verb: "desktop_invoke", name: "Save note", role: "button",
    expiresAt: new Date(Date.now() + 120_000).toISOString(), requiresTypedPhrase: false, ...fields,
  };
}

describe("desktop reviews in Chat", () => {
  it.each([
    { provider: { name: "Local model", kind: "local" } as const, label: "On this device" },
    { provider: { name: "Hosted model", kind: "hosted", destination: "Hosted account" } as const, label: "Hosted account" },
  ])("shows desktop Allow details and offers to show the confirmation window", async ({ provider, label }) => {
    const request = { ...desktopSession, sessionId: desktopSession.id, id: "desktop-allow", provider, expiresAt: desktopAction().expiresAt };
    const showDeviceControlConfirmation = vi.fn(async () => {});
    const bridge = makeMockBridge({ listDeviceControlApprovals: async () => [request], showDeviceControlConfirmation });
    renderWithAppState(<DeviceControlReviews conversationId="chat-1" />, { bridge });
    const region = await screen.findByRole("region", { name: "Windows MCP wants to use Sample Notes" });
    expect(region).toHaveAttribute("data-device-control-desktop-allow");
    const card = within(region);
    for (const row of ["App", "Sample Notes", "SampleNotes.exe", "Mode", "Read and write", "Scope", "This device", "Model", provider.name, label, "Expires"]) {
      expect(card.getByText(row)).toBeInTheDocument();
    }
    const imageName = card.getByText("SampleNotes.exe");
    expect(imageName.tagName).toBe("CODE");
    expect(imageName.parentElement?.className).toBe(card.getByText("Sample Notes").className);
    const disclosure = card.queryByText("Window text goes to Hosted account after redaction.");
    if (provider.kind === "hosted") expect(disclosure).toBeInTheDocument();
    else expect(disclosure).toBeNull();
    expect(card.getByText(WAITING_FOR_CONFIRMATION)).toBeInTheDocument();
    expect(card.queryByRole("button", { name: /^(Allow|Deny)$/ })).toBeNull();
    await userEvent.click(card.getByRole("button", { name: "Show confirmation window" }));
    expect(showDeviceControlConfirmation).toHaveBeenCalledExactlyOnceWith();
  });

  it.each([
    { verb: "desktop_invoke", title: "Confirm: Save note", name: "Save note", role: "button" },
    { verb: "desktop_type", title: "Confirm typing in Sample Notes", text: "The first line.  Two spaces.\nThe full second line contains another sentence. ".repeat(9) },
    { verb: "desktop_key", title: "Confirm key Delete", key: "Delete", name: "Note", role: "edit" },
    { verb: "desktop_launch", title: "Confirm: open Sample Notes" },
  ] as const)("shows the relevant $verb details without Cancel", async ({ title, ...fields }) => {
    const action = desktopAction({ name: undefined, role: undefined, ...fields });
    const bridge = makeMockBridge({
      listDeviceControlActionConfirmations: async () => [action, { ...action, id: "other", name: "Other", ...chatOrigin("chat-2") }],
    });
    renderWithAppState(<DeviceControlReviews conversationId="chat-1" />, { bridge });
    const region = await screen.findByRole("region", { name: title });
    expect(region).toHaveAttribute("data-device-control-desktop-action");
    const card = within(region);
    for (const text of ["App", "Sample Notes", "SampleNotes.exe", "Expires"]) expect(card.getByText(text)).toBeInTheDocument();
    expect(card.queryByText("Element") !== null).toBe(Boolean(action.name || action.role));
    if (action.role) expect(card.getByText(action.role)).toBeInTheDocument();
    expect(card.queryByText("Key") !== null).toBe(Boolean(action.key));
    if (action.key) expect(card.getByText(action.key)).toBeInTheDocument();
    expect(card.queryByText("Text") !== null).toBe(action.text !== undefined);
    if (action.text) {
      expect(card.getByText("Text").parentElement?.querySelector("code")?.textContent).toBe(action.text);
    }
    expect(card.queryByText("File")).toBeNull();
    expect(screen.queryByText("Other")).toBeNull();
    expect(card.queryByRole("button", { name: /^(Confirm|Cancel)$/ })).toBeNull();
    expect(card.queryByRole("textbox")).toBeNull();
    expect(card.getByText(WAITING_FOR_CONFIRMATION)).toBeInTheDocument();
  });

  it("opens the full capture and handles typed confirmation and a host refusal", async () => {
    const action = desktopAction({
      name: "sample.msi", fileName: "sample.msi", fileType: "Windows Installer Package",
      screenshot: "data:image/png;base64,fixture", screenshotFocus: { x: 0.75, y: 0.6 },
      requiresTypedPhrase: true, typedPhrase: "OPEN SAMPLE.MSI",
    });
    const decideDeviceControlActionConfirmation = vi.fn(async () => {
      throw new Error("Type the confirmation phrase exactly as shown, then confirm again.");
    });
    const user = userEvent.setup();
    render(<ActionCard action={action} decide={decideDeviceControlActionConfirmation} />);
    const card = within(await screen.findByRole("region", { name: "Confirm: sample.msi" }));
    expect(card.getByText("File")).toBeInTheDocument();
    expect(card.getByText("Windows Installer Package")).toBeInTheDocument();
    expect(card.getByRole("img", { name: "Outlined capture of Sample Notes" })).toHaveAttribute("src", action.screenshot);
    await user.click(card.getByRole("button", { name: "Open full capture of Sample Notes" }));
    const dialog = within(screen.getByRole("dialog", { name: "Outlined capture of Sample Notes" }));
    expect(dialog.getByRole("img", { name: "Outlined capture of Sample Notes" })).toHaveAttribute("src", action.screenshot);
    await user.click(dialog.getByRole("button", { name: "Close" }));
    const input = card.getByRole("textbox", { name: "Confirmation phrase" });
    expect(card.getByText("Confirmation phrase", { selector: "label" })).toBeVisible();
    expect(input).toHaveAccessibleDescription("Type OPEN SAMPLE.MSI to confirm.");
    const confirm = card.getByRole("button", { name: "Confirm" });
    expect(confirm).toBeDisabled();
    await user.type(input, "open sample.msi");
    expect(confirm).toBeDisabled();
    await user.clear(input);
    await user.type(input, " OPEN SAMPLE.MSI ");
    expect(confirm).toBeEnabled();
    await user.click(confirm);
    expect(decideDeviceControlActionConfirmation).toHaveBeenCalledExactlyOnceWith(true, "OPEN SAMPLE.MSI");
    expect(await card.findByRole("alert")).toHaveTextContent("Type the confirmation phrase exactly as shown, then confirm again. Ask Chat to try again.");
    expect(card.getByRole("textbox", { name: "Confirmation phrase" })).toHaveValue(" OPEN SAMPLE.MSI ");
  });
});

describe("device control in Chat", () => {
  it.each([
    { provider: { name: "Ollama", kind: "local" } as const, label: "On this device" },
    { provider: { name: "Hosted model", kind: "hosted", destination: "Hosted account" } as const, label: "Hosted account" },
  ])("shows the approval facts and offers to show the confirmation window", async ({ provider, label }) => {
    const request = approval(provider);
    const showDeviceControlConfirmation = vi.fn(async () => {});
    const bridge = makeMockBridge({
      listDeviceControlApprovals: async () => [request, { ...request, id: "other", ...chatOrigin("chat-2") }],
      showDeviceControlConfirmation,
    });
    renderWithAppState(<DeviceControlReviews conversationId="chat-1" />, { bridge });
    const card = within(await screen.findByRole("region", { name: "Windows MCP wants to use Intune" }));
    for (const row of ["Portal", "Mode", "Organization", "Model", "Expires", "Intune", "Read and write", "Contoso Demo", provider.name, label]) {
      expect(card.getByText(row)).toBeInTheDocument();
    }
    expect(card.getByText(/^1:[0-5]\d left$/)).toBeInTheDocument();
    if (provider.kind === "hosted") expect(card.getByText("Page text goes to Hosted account after redaction.")).toBeInTheDocument();
    else expect(card.queryByText(/Page text goes to/)).toBeNull();
    expect(card.getByText(WAITING_FOR_CONFIRMATION)).toBeInTheDocument();
    expect(card.queryByRole("button", { name: /^(Allow|Deny)$/ })).toBeNull();
    await userEvent.click(card.getByRole("button", { name: "Show confirmation window" }));
    expect(showDeviceControlConfirmation).toHaveBeenCalledExactlyOnceWith();
  });

  it("shows where page text goes with paired inference", async () => {
    const destination = "Prompts leave this device for Studio PC over an encrypted link.";
    const request = approval({ name: "Your machines", kind: "local", destination });
    const bridge = makeMockBridge({ listDeviceControlApprovals: async () => [request] });
    renderWithAppState(<DeviceControlReviews conversationId="chat-1" />, { bridge });
    const card = within(await screen.findByRole("region", { name: "Windows MCP wants to use Intune" }));
    expect(card.getByText(destination)).toBeInTheDocument();
    expect(card.getByText("Page text is included in the prompt sent for inference.")).toBeInTheDocument();
    expect(card.queryByText("On this device")).toBeNull();
  });

  it("counts down in the Expires row without repeating its label", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      const request = {
        ...approval({ name: "Ollama", kind: "local" }),
        expiresAt: new Date(Date.now() + 120_000).toISOString(),
      };
      const bridge = makeMockBridge({ listDeviceControlApprovals: async () => [request] });
      await act(async () => {
        renderWithAppState(<DeviceControlReviews conversationId="chat-1" />, { bridge });
      });

      const row = screen.getByText("Expires").closest("div")!;
      const value = within(row).getByRole("definition");
      expect(value).toHaveTextContent(/^2:00 left$/);
      act(() => vi.advanceTimersByTime(18_000));
      expect(value).toHaveTextContent(/^1:42 left$/);
    } finally {
      vi.useRealTimers();
    }
  });

  it("refreshes on host changes and keeps a failed attempt to reopen visible after the request disappears", async () => {
    const request = approval({ name: "Ollama", kind: "local" });
    let requests: DeviceControlApproval[] = [];
    let stateChanged: () => void = () => {};
    const unsubscribe = vi.fn();
    const bridge = makeMockBridge({
      onDeviceControlStateChanged: (listener) => { stateChanged = listener; return unsubscribe; },
      listDeviceControlApprovals: async () => requests,
      showDeviceControlConfirmation: async () => {
        requests = [];
        stateChanged();
        throw new Error("Error invoking remote method 'device-control': Error: This portal request has expired.");
      },
    });
    const view = renderWithAppState(<DeviceControlReviews conversationId="chat-1" />, { bridge });
    requests = [request];
    act(() => stateChanged());
    await userEvent.click(await screen.findByRole("button", { name: "Show confirmation window" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This portal request has expired. Ask Chat to open the portal again.");
    view.unmount();
    expect(unsubscribe).toHaveBeenCalled();
  });

  it("shows a click confirmation without decision controls", async () => {
    const bridge = makeMockBridge({ listDeviceControlClickConfirmations: async () => [click()] });
    renderWithAppState(<DeviceControlReviews conversationId="chat-1" />, { bridge });
    const card = within(await screen.findByRole("region", { name: "Confirm: Retire" }));
    expect(card.getByText("intune.microsoft.com/devices").tagName).toBe("CODE");
    expect(card.getByText("Click")).toBeInTheDocument();
    expect(card.getByText("button")).toBeInTheDocument();
    expect(card.getByText(WAITING_FOR_CONFIRMATION)).toBeInTheDocument();
    expect(card.queryByRole("button", { name: /^(Confirm|Cancel)$/ })).toBeNull();
  });

  it("shows the introduction once and persists Got it", async () => {
    let seen = false;
    const setDeviceControlIntroSeen = vi.fn(async () => { seen = true; });
    const getDeviceControlIntroSeen = vi.fn(async () => seen);
    const bridge = makeMockBridge({ platform: "macos", getDeviceControlIntroSeen, setDeviceControlIntroSeen });
    const view = renderWithAppState(<DeviceControlIntro />, { bridge });
    expect(await screen.findByText(/Cmd\+Option\+Shift\+X/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(setDeviceControlIntroSeen).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("region", { name: "Portal tools in Chat" })).toBeNull());
    view.unmount();
    renderWithAppState(<DeviceControlIntro />, { bridge });
    await waitFor(() => expect(getDeviceControlIntroSeen).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("region", { name: "Portal tools in Chat" })).toBeNull();
  });
});

describe("device control in the shell", () => {
  it("opens the confirmation window when another view is open", async () => {
    const showDeviceControlConfirmation = vi.fn(async () => {});
    const bridge = makeMockBridge({ listDeviceControlClickConfirmations: async () => [click()], showDeviceControlConfirmation });
    renderWithAppState(<DeviceControlReviewBanner />, { bridge, route: "/settings/providers" });
    await userEvent.click(await screen.findByRole("button", { name: "Review" }));
    expect(showDeviceControlConfirmation).toHaveBeenCalledExactlyOnceWith();
  });

  it("counts pending desktop actions outside the current conversation", async () => {
    const bridge = makeMockBridge({ listDeviceControlActionConfirmations: async () => [desktopAction(), desktopAction({ id: "action-2" })] });
    renderWithAppState(<DeviceControlReviewBanner />, { bridge, route: "/settings/providers" });
    expect(await screen.findByRole("status")).toHaveTextContent("Windows MCP is waiting for 2 desktop action confirmations.");
    expect(screen.getByRole("button", { name: "Review" })).toBeInTheDocument();
  });

  it.each([
    [desktopSession.target, "Windows MCP is controlling Sample Notes · Read and write"],
    [{ ...desktopSession.target!, name: "A long Windows desktop application name" }, "Windows MCP is controlling A long Windows desktop application name · Read and write"],
    [null, "Windows MCP is reading the window list · Read and write"],
  ] as const)("shows the active desktop status for %j", async (target, label) => {
    const stopDeviceControlSession = vi.fn(async () => {});
    const bridge = makeMockBridge({ listDeviceControlSessions: async () => [{ ...desktopSession, target }], stopDeviceControlSession });
    renderWithAppState(<DeviceControlStatus />, { bridge });
    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent(label);
    expect(status).toHaveAttribute("title", label);
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(stopDeviceControlSession).toHaveBeenCalledExactlyOnceWith(desktopSession.id);
  });

  it("shows the active session and sends Stop", async () => {
    const stopDeviceControlSession = vi.fn(async () => {});
    const bridge = makeMockBridge({ listDeviceControlSessions: async () => [session], stopDeviceControlSession });
    renderWithAppState(<DeviceControlStatus />, { bridge });
    expect(await screen.findByText("Windows MCP is using Intune · Read and write")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(stopDeviceControlSession).toHaveBeenCalledExactlyOnceWith(session.id);
  });
});

function captureConsent(fields: Partial<Extract<DeviceControlCaptureConsent, { conversationId: string }>> = {}): DeviceControlCaptureConsent {
  return {
    id: "capture-1", sessionId: desktopSession.id, ...chatOrigin("chat-1"), surface: "desktop",
    target: desktopSession.target, screenshot: "data:image/png;base64,c2FtcGxl",
    provider: { name: "Claude Code", kind: "hosted", destination: "Claude Code · location set by your account" },
    expiresAt: new Date(Date.now() + 120_000).toISOString(), ...fields,
  };
}

describe("desktop capture consent", () => {
  it.each(["Send", "Skip"] as const)("shows the exact preview and sends %s", async (decision) => {
    const capture = captureConsent();
    const decideDeviceControlCaptureConsent = vi.fn(async () => {});
    render(<CaptureConsentCard capture={capture} decide={decideDeviceControlCaptureConsent} />);
    const region = await screen.findByRole("region", { name: "Send this capture to Claude Code?" });
    expect(region).toHaveAttribute("data-device-control-capture-consent");
    const card = within(region);
    for (const text of ["App", "Sample Notes", "SampleNotes.exe", "Destination", capture.provider.destination, "Redaction", "Not applied to images", "Expires"]) {
      expect(card.getByText(text)).toBeInTheDocument();
    }
    const preview = card.getByRole("img", { name: "Window capture of Sample Notes" });
    expect(preview).toHaveAttribute("src", capture.screenshot);
    expect(card.getByRole("button", { name: "Send" })).toBeDisabled();
    fireEvent.load(preview);
    await userEvent.click(card.getByRole("button", { name: decision }));
    expect(decideDeviceControlCaptureConsent).toHaveBeenCalledExactlyOnceWith(decision === "Send");
  });

  it("shows a capture expiry with recovery", async () => {
    const bridge = makeMockBridge({
      listDeviceControlCaptureConsents: async () => [captureConsent({ expiresAt: new Date(0).toISOString() })],
    });
    renderWithAppState(<DeviceControlReviews conversationId="chat-1" />, { bridge });
    const card = within(await screen.findByRole("region", { name: "Send this capture to Claude Code?" }));
    expect(card.getByRole("alert")).toHaveTextContent("The capture request expired. Ask Chat to try again.");
    expect(card.queryByRole("button", { name: /^(Send|Skip)$/ })).toBeNull();
    expect(card.getByRole("button", { name: "Show confirmation window" })).toBeDisabled();
  });

  it("counts window capture consents and desktop actions in the shell", async () => {
    const bridge = makeMockBridge({
      listDeviceControlCaptureConsents: async () => [captureConsent()],
      listDeviceControlActionConfirmations: async () => [desktopAction({ ...chatOrigin("chat-2") })],
    });
    renderWithAppState(<DeviceControlReviewBanner />, { bridge });
    expect(await screen.findByText("Windows MCP is waiting for 2 desktop reviews.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Review" })).toBeInTheDocument();
  });
});

const macPermissions: Extract<DeviceControlPermissionNotice, { conversationId: string }> = {
  kind: "permissions", id: "mac-permissions", ...chatOrigin("chat-1"),
  permissions: { accessibility: "denied", screenRecording: "granted" },
};

describe("macOS desktop permission notices", () => {
  it("shows each permission, opens only the settings for denied permissions, and shows the recheck error", async () => {
    const openDeviceControlPermissionSettings = vi.fn(async () => {});
    const recheckDeviceControlPermissions = vi.fn(async () => {
      throw new Error("Accessibility is still off. Turn it on and check again.");
    });
    const bridge = makeMockBridge({
      listDeviceControlPermissionNotices: async () => [macPermissions, { ...macPermissions, id: "elsewhere", ...chatOrigin("chat-2") }],
      openDeviceControlPermissionSettings, recheckDeviceControlPermissions,
    });
    renderWithAppState(<DeviceControlReviews conversationId="chat-1" />, { bridge });
    const region = await screen.findByRole("region", { name: "macOS MCP needs permission to control this Mac" });
    expect(region).toHaveAttribute("data-device-control-permissions");
    const card = within(region);
    expect(card.getByText("macOS MCP · System Settings")).toBeInTheDocument();
    expect(card.getByText("Accessibility").nextElementSibling).toHaveTextContent("Off");
    expect(card.getByText("Screen Recording").nextElementSibling).toHaveTextContent("On");
    expect(card.queryByRole("button", { name: "Open Screen Recording settings" })).toBeNull();
    await userEvent.click(card.getByRole("button", { name: "Open Accessibility settings" }));
    expect(openDeviceControlPermissionSettings).toHaveBeenCalledExactlyOnceWith("accessibility");
    await userEvent.click(card.getByRole("button", { name: "Check again" }));
    expect(recheckDeviceControlPermissions).toHaveBeenCalledExactlyOnceWith(macPermissions.id);
    expect(await card.findByRole("alert")).toHaveTextContent("Accessibility is still off. Turn it on and check again.");
  });

  it("counts permission notices in the Review banner", async () => {
    const bridge = makeMockBridge({
      listDeviceControlPermissionNotices: async () => [macPermissions, { ...macPermissions, id: "mac-permissions-2", ...chatOrigin("chat-2") }],
    });
    renderWithAppState(<DeviceControlReviewBanner />, { bridge, route: "/settings/providers" });
    expect(await screen.findByText("macOS MCP is waiting for 2 permission notices.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Review" })).toHaveAttribute("href", "/chat/chat-1");
  });

  it("shows the macOS app and the missing capture reason on the action card", async () => {
    const bridge = makeMockBridge({
      listDeviceControlActionConfirmations: async () => [desktopAction({
        mcp: { id: "macos", name: "macOS MCP" }, noCaptureReason: "screen-recording-denied",
        target: { kind: "app", name: "Sample Notes", image: "com.example.SampleNotes" },
      })],
    });
    renderWithAppState(<DeviceControlReviews conversationId="chat-1" />, { bridge });
    const card = within(await screen.findByRole("region", { name: "Confirm: Save note" }));
    expect(card.getByText("macOS MCP · Desktop action")).toBeInTheDocument();
    expect(card.getByText("No capture: Screen Recording is off.")).toBeInTheDocument();
    expect(card.getByText("com.example.SampleNotes").tagName).toBe("CODE");
    expect(card.queryByRole("img")).toBeNull();
  });
});

describe("paired client reviews", () => {
  it("opens only gateway requests in the drawer and dismisses without deciding", async () => {
    const { conversationId: _conversation, origin: _chatOrigin, ...desktop } = desktopSession;
    const origin = { kind: "gateway", clientId: "client_sample", clientName: "Sample Client" } as const;
    const provider = { name: "Sample Client", kind: "hosted", destination: "Sample Client (paired client)" } as const;
    const showDeviceControlConfirmation = vi.fn(async () => {});
    const bridge = makeMockBridge({
      listDeviceControlApprovals: async () => [{
        ...desktop, origin, sessionId: desktop.id, id: "gateway-allow", provider,
        expiresAt: new Date(Date.now() + 120_000).toISOString(),
      }, approval({ name: "Chat model", kind: "local" })],
      listDeviceControlActionConfirmations: async () => [desktopAction(chatOrigin("chat-2"))],
      showDeviceControlConfirmation,
    });
    renderWithAppState(<DeviceControlReviewBanner />, { bridge });
    await userEvent.click(await screen.findByRole("button", { name: "View requests" }));
    const drawer = screen.getByRole("dialog", { name: "Requests from paired clients" });
    expect(within(drawer).getByText("From Sample Client via gateway")).toBeInTheDocument();
    expect(within(drawer).getByText("Windows MCP wants to use Sample Notes")).toBeInTheDocument();
    expect(within(drawer).getByText("Window text goes to Sample Client (paired client) under the organization’s redaction settings.")).toBeInTheDocument();
    expect(within(drawer).queryByText("Chat model")).not.toBeInTheDocument();
    expect(within(drawer).queryByText("Save note")).not.toBeInTheDocument();
    expect(within(drawer).getByText(WAITING_FOR_CONFIRMATION)).toBeInTheDocument();
    expect(within(drawer).queryByRole("button", { name: /^(Allow|Deny)$/ })).toBeNull();
    await userEvent.click(within(drawer).getByRole("button", { name: "Show confirmation window" }));
    expect(showDeviceControlConfirmation).toHaveBeenCalledExactlyOnceWith();
    showDeviceControlConfirmation.mockClear();
    fireEvent.mouseDown(drawer.parentElement!);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "View requests" }));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(showDeviceControlConfirmation).not.toHaveBeenCalled();
  });
});
