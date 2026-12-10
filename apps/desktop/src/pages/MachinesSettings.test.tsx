import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { MachineRecord, MachinesBridge, OpenAdminOSApi } from "@openadminos/agent-sdk";
import { makeMockBridge, renderRoute } from "../test/test-utils";
import Settings from "./Settings";

const GIB = 1024 ** 3;
const hardware = { totalMemoryBytes: 16 * GIB, unifiedMemory: true, gpus: [] };
const idle = { state: "stopped", preview: true, machineIds: [], machineNames: [], warnings: [] } as const;
const worker: MachineRecord = {
  id: "00000000-0000-4000-8000-000000000001", name: "studio-pc", host: "192.0.2.11",
  port: 8093, certificateFingerprint: "0".repeat(64), role: "worker", status: "online",
  pairedAt: "2026-12-10T12:00:00Z", lastSeen: "2026-12-10T12:00:00Z", rttMs: 1.2,
  hello: { name: "studio-pc", os: "Windows", appVersion: "0.8.1", llamaBuild: "b13146", hardware, readyServers: [], wifi: true },
};
const gguf = { path: "C:/Models/example.gguf", name: "example.gguf", sizeBytes: 20 * GIB, layers: 32 };

function setup(overrides: Partial<MachinesBridge & Pick<OpenAdminOSApi, "writeClipboardText">> = {}) {
  const status = {
    sharing: false, sharingAllowed: true, host: null, port: null,
    hardware, machines: [], appVersion: "0.8.1", llamaBuild: "b13146",
  };
  const bridge = {
    getMachinesStatus: vi.fn().mockResolvedValue(status),
    listMachineAddresses: vi.fn().mockResolvedValue([{ address: "192.0.2.10", name: "Ethernet", family: "IPv4" }]),
    pickMachinePoolModel: vi.fn().mockResolvedValue(gguf),
    getMachinePoolStatus: vi.fn().mockResolvedValue(idle),
    enableMachineSharing: vi.fn().mockResolvedValue(status),
    disableMachineSharing: vi.fn().mockResolvedValue(status),
    createMachinePairingToken: vi.fn(),
    addMachineFromToken: vi.fn(),
    removeMachine: vi.fn().mockResolvedValue(status),
    startMachinePool: vi.fn().mockResolvedValue(idle),
    stopMachinePool: vi.fn().mockResolvedValue(idle),
    ...overrides,
  };
  renderRoute(<Settings />, {
    path: "/settings/:section?",
    route: "/settings/local-models",
    bridge: makeMockBridge(bridge),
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
      getMachinePoolStatus: vi.fn().mockResolvedValue({ ...idle, state: "error", error, machineIds: [worker.id] }),
    });
    expect(await screen.findByText(/studio-pc stopped responding/)).toHaveAttribute("role", "alert");
    expect(screen.getByText("Pool stopped with an error")).toBeInTheDocument();
    const choice = screen.getByRole("checkbox", { name: "studio-pc" });
    expect(choice).toBeChecked();
    await user.click(choice);
    expect(choice).not.toBeChecked();
    await waitFor(() => expect(screen.getByRole("button", { name: "Start" })).toBeDisabled());
  });
});
