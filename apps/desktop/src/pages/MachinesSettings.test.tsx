import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { AppState, MachinePoolStatus, MachineRecord, MachinesBridge, OpenAdminOSApi } from "@openadminos/agent-sdk";
import { createMockAppState, makeMockBridge, renderRoute } from "../test/test-utils";
import Settings from "./Settings";

const GIB = 1024 ** 3;
const hardware = { totalMemoryBytes: 16 * GIB, unifiedMemory: true, gpus: [] };
const idle: MachinePoolStatus = { state: "stopped", preview: true, machineIds: [], machineNames: [], warnings: [] };
const worker: MachineRecord = {
  id: "00000000-0000-4000-8000-000000000001", name: "studio-pc", host: "192.0.2.11",
  port: 8093, certificateFingerprint: "0".repeat(64), role: "worker", status: "online",
  pairedAt: "2026-12-10T12:00:00Z", lastSeen: "2026-12-10T12:00:00Z", rttMs: 1.2,
  hello: { name: "studio-pc", os: "Windows", appVersion: "0.8.1", llamaBuild: "b13146", hardware, readyServers: [], wifi: true },
};
const gguf = { path: "C:/Models/example.gguf", name: "example.gguf", sizeBytes: 20 * GIB, layers: 32 };

const off = {
  sharing: false, sharingAllowed: true, host: null, port: null,
  hardware, machines: [] as MachineRecord[], appVersion: "0.8.1", llamaBuild: "b13146",
};
const sharing = { ...off, sharing: true, host: "192.0.2.10", port: 8093 };
const coordinator: MachineRecord = { ...worker, name: "control-pc", role: "coordinator", port: 0 };
const running: MachinePoolStatus = { ...idle, state: "running", model: gguf.name, machineIds: [worker.id], machineNames: [worker.name] };

function pairingToken(lifetimeMs = 600_000) {
  return {
    token: "oaos-node:fixture", qrDataUrl: "data:image/png;base64,fixture",
    expiresAt: new Date(Date.now() + lifetimeMs).toISOString(),
  };
}

function setup(
  overrides: Partial<MachinesBridge & Pick<OpenAdminOSApi, "writeClipboardText">> = {},
  state: Partial<AppState> = {},
) {
  const bridge = {
    getMachinesStatus: vi.fn().mockResolvedValue(off),
    listMachineAddresses: vi.fn().mockResolvedValue([{ address: "192.0.2.10", name: "Ethernet", family: "IPv4" }]),
    pickMachinePoolModel: vi.fn().mockResolvedValue(gguf),
    getMachinePoolStatus: vi.fn().mockResolvedValue(idle),
    enableMachineSharing: vi.fn().mockResolvedValue(off),
    disableMachineSharing: vi.fn().mockResolvedValue(off),
    createMachinePairingToken: vi.fn(),
    addMachineFromToken: vi.fn(),
    removeMachine: vi.fn().mockResolvedValue(off),
    startMachinePool: vi.fn().mockResolvedValue(idle),
    stopMachinePool: vi.fn().mockResolvedValue(idle),
    ...overrides,
  };
  renderRoute(<Settings />, {
    path: "/settings/:section?",
    route: "/settings/local-models",
    bridge: makeMockBridge(bridge, createMockAppState(state)),
  });
  return { bridge, user: userEvent.setup() };
}

describe("Machines in Settings", () => {
  it("shows a locked, off sharing toggle when managed policy blocks it", async () => {
    const { bridge } = setup({
      getMachinesStatus: vi.fn().mockResolvedValue({
        sharing: false, sharingAllowed: false, hardware, machines: [], appVersion: "0.8.1", llamaBuild: "b13146",
      }),
    });
    const toggle = await screen.findByRole("switch", { name: "Share this machine" });
    expect(toggle).not.toBeChecked();
    expect(toggle).toBeDisabled();
    expect(screen.getByText(/policy blocks sharing this machine. Ask IT/)).toBeInTheDocument();
    expect(screen.getByText("No paired machines")).toBeInTheDocument();
    expect(bridge.enableMachineSharing).not.toHaveBeenCalled();
  });

  it("explains the firewall before enabling, then shows the pairing token, its QR, a countdown and copy", async () => {
    const fakeToken = "oaos-node:1:192.0.2.10:8093:sample";
    const sharing = {
      sharing: true, sharingAllowed: true, host: "192.0.2.10", port: 8093,
      hardware, machines: [], appVersion: "0.8.1", llamaBuild: "b13146",
    };
    const writeClipboardText = vi.fn().mockResolvedValue(undefined);
    const { bridge, user } = setup({
      getMachinesStatus: vi.fn().mockResolvedValueOnce({ ...sharing, sharing: false, host: null }).mockResolvedValue(sharing),
      enableMachineSharing: vi.fn().mockResolvedValue(sharing),
      createMachinePairingToken: vi.fn().mockResolvedValue({
        token: fakeToken, qrDataUrl: "data:image/png;base64,fixture", expiresAt: new Date(Date.now() + 600_000).toISOString(),
      }),
      writeClipboardText,
    });
    const toggle = await screen.findByRole("switch", { name: "Share this machine" });
    expect(toggle).toHaveAccessibleDescription(/Windows Firewall/);
    await user.click(toggle);
    expect(bridge.enableMachineSharing).toHaveBeenCalledWith({ host: "192.0.2.10" });
    expect(await screen.findByRole("textbox", { name: "Pairing token" })).toHaveValue(fakeToken);
    expect(screen.getByRole("img", { name: "Pairing token QR code" })).toHaveAttribute("src", "data:image/png;base64,fixture");
    expect(screen.getByText(/Expires in (?:10:00|9:\d\d)/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create new token" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Copy token" }));
    expect(writeClipboardText).toHaveBeenCalledWith(fakeToken);
  });

  it("keeps a failed Add machine attempt editable and displays its recovery", async () => {
    const error = "This pairing token is invalid. Copy a new token from Share this machine, then try again.";
    const { bridge, user } = setup({
      addMachineFromToken: vi.fn().mockRejectedValue(new Error(`Error invoking remote method 'openadminos:add-machine-from-token': Error: ${error}`)),
    });
    const field = await screen.findByRole("textbox", { name: "Paste pairing token" });
    fireEvent.change(field, { target: { value: "  expired-token  " } });
    await user.click(screen.getByRole("button", { name: "Add machine" }));
    expect(bridge.addMachineFromToken).toHaveBeenCalledWith("expired-token");
    expect(await screen.findByText(error)).toHaveAttribute("role", "alert");
    expect(field).toHaveValue("  expired-token  ");
  });

  it("shows worker facts, confirms removal, and gates Start on a compatible worker and file", async () => {
    const getMachinesStatus = vi.fn().mockResolvedValue({
      sharing: false, sharingAllowed: true, hardware, machines: [worker], appVersion: "0.8.1", llamaBuild: "b13146",
    });
    const { bridge, user } = setup({ getMachinesStatus });
    const row = (await screen.findByRole("heading", { name: "studio-pc Worker" })).closest("li")!;
    expect(within(row).getByText("Online")).toBeInTheDocument();
    expect(within(row).getByText("1.2 ms")).toBeInTheDocument();
    expect(within(row).getByText("Wi-Fi")).toBeInTheDocument();
    expect(within(row).getByText("14 GB")).toBeInTheDocument();
    expect(within(row).getByText("Last seen")).toBeInTheDocument();
    expect(screen.getByText("14 GB usable across 1 machine")).toBeInTheDocument();

    await user.click(within(row).getByRole("button", { name: "Remove studio-pc" }));
    expect(bridge.removeMachine).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));

    const start = screen.getByRole("button", { name: "Start" });
    expect(start).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Choose GGUF file" }));
    expect(await screen.findByText("example.gguf · 20 GB")).toBeInTheDocument();
    expect(start).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: "studio-pc" }));
    expect(screen.getByText("28 GB usable across 2 machines")).toBeInTheDocument();
    expect(screen.getByRole("meter", { name: "Usable pooled memory" })).toHaveAttribute("aria-valuenow", String(28 * GIB));
    expect(screen.getByText("Estimated layer split")).toBeInTheDocument();
    expect(screen.getAllByText("16 layers")).toHaveLength(2);
    expect(start).toBeEnabled();
    await user.click(start);
    expect(bridge.startMachinePool).toHaveBeenCalledWith({ modelPath: gguf.path, machineIds: [worker.id] });
  });

  it("shows recovery when a worker drops and lets the user deselect that worker", async () => {
    const error = "studio-pc stopped responding, so the pooled model was stopped. Start it again with the remaining machines, or check that studio-pc is awake and on the network.";
    const { user } = setup({
      getMachinesStatus: vi.fn().mockResolvedValue({
        sharing: false, sharingAllowed: true, hardware, machines: [{ ...worker, status: "offline", rttMs: undefined }],
        appVersion: "0.8.1", llamaBuild: "b13146",
      }),
      getMachinePoolStatus: vi.fn().mockResolvedValue({ ...running, state: "error", error }),
    });
    expect(await screen.findByText(/studio-pc stopped responding/)).toHaveAttribute("role", "alert");
    expect(screen.getByText("Pool stopped with an error")).toBeInTheDocument();
    expect(screen.getByText("Choose the GGUF file again to restart the pool.")).toBeVisible();
    expect(screen.queryByText(gguf.name)).not.toBeInTheDocument();
    const choice = screen.getByRole("checkbox", { name: "studio-pc" });
    expect(choice).toBeChecked();
    await user.click(choice);
    expect(choice).not.toBeChecked();
    await waitFor(() => expect(screen.getByRole("button", { name: "Start" })).toBeDisabled());
  });

  it("clears the token and countdown when it expires", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      const first = pairingToken(2_000);
      const next = { ...pairingToken(), token: "oaos-node:replacement" };
      setup({
        getMachinesStatus: vi.fn().mockResolvedValue(sharing),
        createMachinePairingToken: vi.fn().mockResolvedValueOnce(first).mockResolvedValue(next),
      });
      const create = await screen.findByRole("button", { name: "Create new token" });
      fireEvent.click(create);
      expect(await screen.findByRole("textbox", { name: "Pairing token" })).toHaveValue(first.token);
      expect(screen.getByText("Expires in 0:02")).toBeVisible();
      await act(async () => vi.advanceTimersByTime(2_000));
      expect(screen.queryByRole("textbox", { name: "Pairing token" })).not.toBeInTheDocument();
      expect(screen.queryByRole("img", { name: "Pairing token QR code" })).not.toBeInTheDocument();
      expect(screen.getByText("This token expired. Create a new token to pair.")).toBeVisible();
      fireEvent.click(create);
      expect(await screen.findByRole("textbox", { name: "Pairing token" })).toHaveValue(next.token);
      expect(screen.queryByText(/This token expired/)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("clears a consumed token and keeps it cleared after confirmed coordinator removal", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const paired = { ...sharing, machines: [coordinator] };
      const getMachinesStatus = vi.fn().mockResolvedValue(sharing);
      const removeMachine = vi.fn(async () => {
        getMachinesStatus.mockResolvedValue(sharing);
        return sharing;
      });
      setup({ getMachinesStatus, removeMachine, createMachinePairingToken: vi.fn().mockResolvedValue(pairingToken()) });
      fireEvent.click(await screen.findByRole("button", { name: "Create new token" }));
      expect(await screen.findByRole("textbox", { name: "Pairing token" })).toBeVisible();
      getMachinesStatus.mockResolvedValue(paired);
      await act(async () => vi.advanceTimersByTime(2_500));
      expect(screen.getByText(/This machine already has a coordinator/)).toBeVisible();
      expect(screen.queryByRole("textbox", { name: "Pairing token" })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Remove control-pc" }));
      const dialog = within(screen.getByRole("dialog", { name: "Remove control-pc?" }));
      fireEvent.click(dialog.getByRole("button", { name: "Remove machine" }));
      expect(await screen.findByText("No paired machines")).toBeVisible();
      expect(removeMachine).toHaveBeenCalledExactlyOnceWith(coordinator.id);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(screen.getByText("Create a token to pair this machine with a coordinator.")).toBeVisible();
      expect(screen.queryByRole("textbox", { name: "Pairing token" })).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("clears the token and copy feedback when sharing turns off", async () => {
    const getMachinesStatus = vi.fn().mockResolvedValue(sharing);
    const disableMachineSharing = vi.fn(async () => {
      getMachinesStatus.mockResolvedValue(off);
      return off;
    });
    const enableMachineSharing = vi.fn(async () => {
      getMachinesStatus.mockResolvedValue(sharing);
      return sharing;
    });
    const createMachinePairingToken = vi.fn().mockResolvedValueOnce(pairingToken()).mockRejectedValue(new Error("Wait a few seconds."));
    const { user } = setup({
      getMachinesStatus, disableMachineSharing, enableMachineSharing, createMachinePairingToken,
      writeClipboardText: vi.fn().mockResolvedValue(undefined),
    });
    await user.click(await screen.findByRole("button", { name: "Create new token" }));
    await user.click(await screen.findByRole("button", { name: "Copy token" }));
    expect(await screen.findByText("Token copied.")).toBeVisible();
    const toggle = screen.getByRole("switch", { name: "Share this machine" });
    await user.click(toggle);
    await waitFor(() => expect(toggle).not.toBeChecked());
    await user.click(toggle);
    expect(await screen.findByText("Wait a few seconds.")).toBeVisible();
    expect(screen.queryByRole("textbox", { name: "Pairing token" })).not.toBeInTheDocument();
    expect(screen.queryByText("Token copied.")).not.toBeInTheDocument();
  });

  it("keeps the confirmation open after removal fails", async () => {
    const error = "Machine removal could not be saved. Check that the app data folder is writable.";
    const removeMachine = vi.fn().mockRejectedValue(new Error(error));
    const { user } = setup({
      getMachinesStatus: vi.fn().mockResolvedValue({ ...off, machines: [worker] }),
      removeMachine,
    });
    await user.click(await screen.findByRole("button", { name: "Remove studio-pc" }));
    const dialog = within(screen.getByRole("dialog", { name: "Remove studio-pc?" }));
    await user.click(dialog.getByRole("button", { name: "Remove machine" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent(error);
    expect(dialog.getByRole("button", { name: "Remove machine" })).toBeEnabled();
    expect(screen.getByRole("heading", { name: "studio-pc Worker" })).toBeInTheDocument();
    expect(removeMachine).toHaveBeenCalledExactlyOnceWith(worker.id);
  });

  it("blocks pool selection and startup when policy excludes paired inference", async () => {
    const { bridge } = setup({
      getMachinesStatus: vi.fn().mockResolvedValue({ ...off, machines: [worker] }),
    }, { managedPolicy: { values: { allowedProviders: ["ollama"] }, files: [], locked: [], sources: {}, issues: [] } });
    expect(await screen.findByText(/policy blocks the Your machines provider/)).toHaveAttribute("role", "alert");
    expect(screen.getByRole("button", { name: "Choose GGUF file" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "studio-pc" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Start" })).toBeDisabled();
    expect(bridge.startMachinePool).not.toHaveBeenCalled();
  });

  it("retries after the initial machine status request fails", async () => {
    const getMachinesStatus = vi.fn().mockRejectedValueOnce(new Error("Status unavailable")).mockResolvedValue(off);
    const { user } = setup({ getMachinesStatus });
    expect(await screen.findByText(/Machine status could not be loaded/)).toHaveAttribute("role", "alert");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("switch", { name: "Share this machine" })).toBeVisible();
    expect(getMachinesStatus).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/Machine status could not be loaded/)).not.toBeInTheDocument();
  });

  it("stops a running pool and asks for a file before restarting", async () => {
    const getMachinePoolStatus = vi.fn().mockResolvedValue(running);
    const stopMachinePool = vi.fn(async () => {
      const stopped: MachinePoolStatus = { ...running, state: "stopped" };
      getMachinePoolStatus.mockResolvedValue(stopped);
      return stopped;
    });
    const { user } = setup({
      getMachinePoolStatus, stopMachinePool, getMachinesStatus: vi.fn().mockResolvedValue({ ...off, machines: [worker] }),
    });
    expect(await screen.findByText("Running")).toBeVisible();
    expect(screen.getByText(gguf.name)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByText("Choose the GGUF file again to restart the pool.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Stop" })).toBeDisabled();
    expect(stopMachinePool).toHaveBeenCalledExactlyOnceWith();
  });

  it("shows percent shares if the file has no layer count in its preview", async () => {
    const { user } = setup({
      getMachinesStatus: vi.fn().mockResolvedValue({ ...off, machines: [worker] }),
      pickMachinePoolModel: vi.fn().mockResolvedValue({ ...gguf, layers: null }),
    });
    await user.click(await screen.findByRole("button", { name: "Choose GGUF file" }));
    await user.click(screen.getByRole("checkbox", { name: "studio-pc" }));
    expect(screen.getByText("Estimated layer shares")).toBeVisible();
    expect(screen.getAllByText("50%")).toHaveLength(2);
  });

});
