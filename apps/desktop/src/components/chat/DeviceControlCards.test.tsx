import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { ActiveDeviceControlSession, DeviceControlApproval, DeviceControlClickConfirmation } from "../../shared/openAdminOS";
import { makeMockBridge, renderWithAppState } from "../../test/test-utils";
import { DeviceControlReviewBanner, DeviceControlStatus } from "../DeviceControlStatus";
import { DeviceControlIntro, DeviceControlReviews } from "./DeviceControlCards";

const session: Extract<ActiveDeviceControlSession, { surface: "portal" }> = {
    surface: "portal", target: { kind: "portal", id: "intune", name: "Intune" },
  id: "session-1",
  conversationId: "chat-1",
  mcp: { id: "windows", name: "Windows MCP" },
  portal: { id: "intune", name: "Intune" },
  organization: { id: "org-1", name: "Contoso Demo" },
  mode: "write",
  startedAt: "",
};

function approval(provider: DeviceControlApproval["provider"]): DeviceControlApproval {
  return { ...session, sessionId: session.id, id: "request-1", provider, expiresAt: new Date(Date.now() + 102_000).toISOString() };
}

function click(): DeviceControlClickConfirmation {
  return {
    id: "click-1", session, portal: session.portal, url: "https://intune.microsoft.com/devices?param=private",
    role: "button", name: "Retire", verb: "portal_click", expiresAt: new Date(Date.now() + 120_000).toISOString(),
  };
}

describe("device control in Chat", () => {
  it.each([
    { provider: { name: "Ollama", kind: "local" } as const, label: "On this device", decision: "Deny", expected: "deny" },
    { provider: { name: "Hosted model", kind: "hosted", destination: "Hosted account" } as const, label: "Hosted account", decision: "Allow", expected: "allow" },
  ])("shows the approval facts and sends $decision", async ({ provider, label, decision, expected }) => {
    const request = approval(provider);
    const decideDeviceControlApproval = vi.fn(async () => {});
    const bridge = makeMockBridge({
      listDeviceControlApprovals: async () => [request, { ...request, id: "other", conversationId: "chat-2" }],
      decideDeviceControlApproval,
    });
    renderWithAppState(<DeviceControlReviews conversationId="chat-1" />, { bridge });
    const card = within(await screen.findByRole("region", { name: "Windows MCP wants to use Intune" }));
    for (const row of ["Portal", "Mode", "Organization", "Model", "Expires", "Intune", "Read and write", "Contoso Demo", provider.name, label]) {
      expect(card.getByText(row)).toBeInTheDocument();
    }
    expect(card.getByText(/^1:[0-5]\d left$/)).toBeInTheDocument();
    if (provider.kind === "hosted") expect(card.getByText("Page text goes to Hosted account after redaction.")).toBeInTheDocument();
    else expect(card.queryByText(/Page text goes to/)).toBeNull();
    await userEvent.click(card.getByRole("button", { name: decision }));
    expect(decideDeviceControlApproval).toHaveBeenCalledExactlyOnceWith(request.id, expected);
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

  it("refreshes on host changes and keeps a failed decision visible after the request disappears", async () => {
    const request = approval({ name: "Ollama", kind: "local" });
    let requests: DeviceControlApproval[] = [];
    let stateChanged: () => void = () => {};
    const unsubscribe = vi.fn();
    const bridge = makeMockBridge({
      onDeviceControlStateChanged: (listener) => { stateChanged = listener; return unsubscribe; },
      listDeviceControlApprovals: async () => requests,
      decideDeviceControlApproval: async () => {
        requests = [];
        stateChanged();
        throw new Error("Error invoking remote method 'device-control': Error: This portal request has expired.");
      },
    });
    const view = renderWithAppState(<DeviceControlReviews conversationId="chat-1" />, { bridge });
    requests = [request];
    act(() => stateChanged());
    await userEvent.click(await screen.findByRole("button", { name: "Allow" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This portal request has expired. Ask Chat to open the portal again.");
    view.unmount();
    expect(unsubscribe).toHaveBeenCalled();
  });

  it.each([["Confirm", "confirm"], ["Cancel", "cancel"]])("sends %s for the local click confirmation", async (label, decision) => {
    const decideDeviceControlClickConfirmation = vi.fn(async () => {});
    const bridge = makeMockBridge({ listDeviceControlClickConfirmations: async () => [click()], decideDeviceControlClickConfirmation });
    renderWithAppState(<DeviceControlReviews conversationId="chat-1" />, { bridge });
    const card = within(await screen.findByRole("region", { name: "Confirm: Retire" }));
    expect(card.getByText("intune.microsoft.com/devices").tagName).toBe("CODE");
    expect(card.getByText("Click")).toBeInTheDocument();
    expect(card.getByText("button")).toBeInTheDocument();
    await userEvent.click(card.getByRole("button", { name: label }));
    expect(decideDeviceControlClickConfirmation).toHaveBeenCalledExactlyOnceWith("click-1", decision);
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
  it("offers a route back to the conversation when another view is open", async () => {
    const bridge = makeMockBridge({ listDeviceControlClickConfirmations: async () => [click()] });
    renderWithAppState(<DeviceControlReviewBanner />, { bridge, route: "/settings/providers" });
    expect(await screen.findByRole("link", { name: "Review" })).toHaveAttribute("href", "/chat/chat-1");
    await userEvent.click(screen.getByRole("link", { name: "Review" }));
    expect(screen.queryByRole("link", { name: "Review" })).toBeNull();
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
