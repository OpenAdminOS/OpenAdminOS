import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { DeviceControlConfirmation } from "./DeviceControlConfirmation";
import type { ConfirmationBridge, ConfirmationItem, ConfirmationState } from "./shared/device-control-confirmation";

it("shows only the oldest request and locks controls on open, advancement and refocus", async () => {
  vi.useFakeTimers();
  try {
    const expiresAt = new Date(Date.now() + 120_000).toISOString();
    const target = { kind: "app", name: "Sample Notes", image: "sample.exe" } as const;
    const mcp = { id: "windows", name: "Windows MCP" } as const;
    const approval: ConfirmationItem = { kind: "approval", fields: {
      id: "allow", expiresAt, gateway: false, target, mcp, surface: "desktop", mode: "write", provider: { name: "Local model", kind: "local" },
    } };
    const action: ConfirmationItem = { kind: "action", fields: {
      id: "action", expiresAt, gateway: false, target, mcp, verb: "desktop_launch", requiresTypedPhrase: true, typedPhrase: "OPEN SETUP.MSI",
    } };
    let publish!: (state: ConfirmationState) => void;
    const decide = vi.fn(async () => {});
    const api: ConfirmationBridge = {
      list(listener) { publish = listener; return () => {}; },
      decide,
      async showNext() { return { item: approval, count: 3, revision: 1, gate: 1, focused: true }; },
    };
    await act(async () => { render(<DeviceControlConfirmation api={api} />); });
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
    const allow = screen.getByRole("button", { name: "Allow" });
    expect(allow).toBeDisabled();
    act(() => vi.advanceTimersByTime(599));
    expect(allow).toBeDisabled();
    act(() => vi.advanceTimersByTime(1));
    expect(allow).toBeEnabled();

    allow.focus();
    expect(fireEvent.keyDown(allow, { key: "Enter" })).toBe(false);
    expect(decide).not.toHaveBeenCalled();
    act(() => publish({ item: action, count: 2, revision: 2, gate: 2, focused: true }));
    expect(screen.getByText("1 of 2")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
    const phrase = screen.getByRole("textbox", { name: "Confirmation phrase" });
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(phrase).toBeDisabled();
    expect(cancel).toBeDisabled();
    act(() => vi.advanceTimersByTime(600));
    expect(phrase).toBeEnabled();
    expect(cancel).toBeEnabled();
    act(() => publish({ item: action, count: 2, revision: 3, gate: 3, focused: false }));
    expect(phrase).toBeDisabled();
    act(() => publish({ item: action, count: 2, revision: 4, gate: 4, focused: true }));
    expect(phrase).toBeDisabled();
    act(() => vi.advanceTimersByTime(600));
    expect(phrase).toBeEnabled();
  } finally {
    vi.useRealTimers();
  }
});
