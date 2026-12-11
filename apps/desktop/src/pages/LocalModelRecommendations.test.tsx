import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MODEL_GIB, type HardwareProfile, type LocalModelSnapshot, type ManagedPolicyStatus } from "@openadminos/agent-sdk";
import { createMockAppState, makeMockBridge, mockProviders, renderRoute } from "../test/test-utils";
import Settings from "./Settings";

const ollama = mockProviders.find(({ id }) => id === "ollama")!;
const openAdmin = "openadminos/openadmin-8b:latest";
const memory = { value: 24 * MODEL_GIB, source: "sysctl hw.memsize" };
const hardware: HardwareProfile = {
  cpu: { value: "Apple M5", source: "sysctl machdep.cpu.brand_string" },
  gpu: { kind: "unified", memoryBytes: memory, bandwidthGBps: { value: 170, source: "Apple technical specifications" } },
  ramBytes: memory,
  ramBandwidthGBps: { value: 170, source: "Apple technical specifications" },
  freeDiskBytes: { value: 412.26e9, source: "Filesystem free space (statfs)" },
};

function setup(options: {
  snapshot?: LocalModelSnapshot;
  isLocal?: boolean;
  managedPolicy?: ManagedPolicyStatus;
  models?: string[];
  status?: typeof ollama.status;
  installed?: boolean;
} = {}) {
  let listener: ((snapshot: LocalModelSnapshot) => void) | undefined;
  const snapshot = options.snapshot ?? { revision: 1, hardware, activity: {}, installed: {} };
  const bridge = makeMockBridge({
    getLocalModelRecommendations: vi.fn(async () => snapshot),
    onLocalModelChange: vi.fn((receive) => {
      listener = receive;
      return () => { listener = undefined; };
    }),
  }, createMockAppState({
    providers: [{
      ...ollama, isLocal: options.isLocal ?? true, models: options.models ?? [],
      status: options.status ?? "connected", installed: options.installed,
    }],
    ...(options.managedPolicy ? { managedPolicy: options.managedPolicy } : {}),
  }));
  renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/providers", bridge });
  const publish = (next: Partial<LocalModelSnapshot>) => act(() => listener?.({ ...snapshot, revision: 2, ...next }));
  return { bridge, publish };
}

async function card() {
  const section = await screen.findByRole("region", { name: "Recommended for this device" });
  return within(section);
}

async function modelRow() {
  const name = await (await card()).findByText("OpenAdmin 8B");
  return within(name.closest("li")!);
}

describe("local model recommendations in Settings", () => {
  it("shows recommendations and hardware sources for a 24 GB M5", async () => {
    const user = userEvent.setup();
    const { bridge } = setup();
    const view = await card();
    expect(await view.findByText(/Apple M5 · 24 GB unified memory · about 14 GB usable for models · 412 GB free$/)).toBeVisible();
    const row = await modelRow();
    expect(row.getByText(/Q4_K_M.*Apache-2.0/)).toBeVisible();
    expect(row.getByText("Runs well")).toBeVisible();
    expect(row.getByText("Runs at 16K context, set by the model.")).toBeVisible();
    expect(view.getAllByRole("button", { name: "Download" })).toHaveLength(3);
    expect(view.getByText(/registry.ollama.ai/)).toBeVisible();
    await user.click(view.getByText("How this was measured"));
    expect(view.getByText(/sysctl hw.memsize/)).toBeVisible();
    expect(view.getByText(/Apple technical specifications/)).toBeVisible();
    await user.click(view.getByRole("button", { name: "Measure again" }));
    expect(bridge.getLocalModelRecommendations).toHaveBeenLastCalledWith(true);
  });

  it("shows a decimal for memory and model budgets below 10 GB", async () => {
    setup({ snapshot: {
      revision: 1, installed: {}, activity: {},
      hardware: { ...hardware, ramBytes: { ...memory, value: 8.5 * MODEL_GIB } },
    } });
    const view = await card();
    expect(await view.findByText(/8.5 GB unified memory · about 3.8 GB usable for models/)).toBeVisible();
  });

  it.each([
    { installed: false, label: "Not installed", message: "Ollama is not installed. Install it from ollama.com/download, then refresh providers." },
    { installed: true, label: "Installed, not running", message: "Ollama is not responding. Start the Ollama app or run ollama serve, then try again." },
  ])("keeps recommendations visible when Ollama is $label", async ({ installed, label, message }) => {
    const { bridge } = setup({
      status: "not-installed",
      installed,
      snapshot: {
        revision: 1, hardware, activity: {}, installed: {},
        ollamaError: "Ollama is not responding. Start the Ollama app or run ollama serve, then try again.",
      },
    });
    const view = await card();
    const row = await modelRow();
    expect(screen.getByText(label, { exact: true })).toBeVisible();
    expect(view.getByRole("alert")).toHaveTextContent(message);
    expect(view.getByText(/Apple M5 · 24 GB unified memory/)).toBeVisible();
    expect(row.getByText(/tok\/s est/)).toBeVisible();
    const download = row.getByRole("button", { name: "Download" });
    if (installed) {
      expect(download).toBeEnabled();
    } else {
      expect(download).toBeDisabled();
      expect(download).toHaveAccessibleDescription(message);
      await userEvent.click(download);
      expect(bridge.startLocalModelAction).not.toHaveBeenCalled();
    }
  });

  it("makes unknown GPU, bandwidth and disk explicit", async () => {
    setup({ snapshot: {
      revision: 1, installed: {}, activity: {},
      hardware: {
        ...hardware,
        gpu: { kind: "unknown", memoryBytes: { source: "nvidia-smi unavailable" }, bandwidthGBps: { source: "Unknown" } },
        ramBandwidthGBps: { source: "RAM transfer rate unknown" },
        freeDiskBytes: { source: "statfs failed" },
      },
    } });
    const view = await card();
    expect(await view.findByText(/GPU memory could not be read/)).toBeVisible();
    expect(view.getByText(/Free disk space unknown/)).toBeVisible();
    expect((await modelRow()).getByText(/Speed unknown on this hardware/)).toBeVisible();
  });

  it("downloads a catalog ref, shows aggregate progress and cancels, then reports a retryable failure", async () => {
    const user = userEvent.setup();
    const { bridge, publish } = setup();
    const row = await modelRow();
    await user.click(row.getByRole("button", { name: "Download" }));
    expect(bridge.startLocalModelAction).toHaveBeenCalledWith(openAdmin, "download");
    publish({ activity: { [openAdmin]: { phase: "downloading", progress: { completed: 2e9, total: 5e9, bytesPerSecond: 4e6 } } } });
    expect(row.getByRole("progressbar")).toHaveValue(2e9);
    expect(row.getByText("40% · 2 GB / 5 GB · 4.0 MB/s")).toBeVisible();
    await user.click(row.getByRole("button", { name: "Cancel" }));
    expect(bridge.cancelLocalModelAction).toHaveBeenCalledWith(openAdmin);
    publish({ activity: { [openAdmin]: { phase: "error", message: "Ollama could not download from registry.ollama.ai." } } });
    expect(row.getByRole("alert")).toHaveTextContent("registry.ollama.ai");
    expect(row.getByRole("button", { name: "Download" })).toBeEnabled();
  });

  it("shows the kept size and resumes a paused Ollama download", async () => {
    const user = userEvent.setup();
    const { bridge, publish } = setup();
    const row = await modelRow();

    publish({ activity: { [openAdmin]: { phase: "paused", keptBytes: 830e6 } } });
    expect(row.getByRole("status")).toHaveTextContent("Paused · 0.83 GB kept so the download can resume");
    expect(row.queryByRole("button", { name: "Download" })).toBeNull();
    expect(row.queryByRole("button", { name: "Delete" })).toBeNull();
    await user.click(row.getByRole("button", { name: "Resume" }));
    expect(bridge.startLocalModelAction).toHaveBeenCalledWith(openAdmin, "download");

    publish({ activity: { [openAdmin]: { phase: "downloading", progress: { completed: 830e6, total: 4.37e9 } } } });
    expect(row.getByRole("progressbar")).toHaveValue(830e6);
    expect(row.getByText("18% · 0.83 GB / 4.37 GB")).toBeVisible();
    expect(row.queryByRole("status")).toBeNull();
    expect(row.queryByRole("button", { name: "Resume" })).toBeNull();
  });

  it("updates speed and fit after calibration and uses the existing Chat model picker", async () => {
    const user = userEvent.setup();
    const { bridge, publish } = setup({ models: [openAdmin] });
    const row = await modelRow();
    expect(row.getByText(/tok\/s est/)).toBeVisible();
    publish({ activity: { [openAdmin]: { phase: "measuring", automatic: true } } });
    expect(row.getByRole("status")).toHaveTextContent("Measuring");
    await user.click(row.getByRole("button", { name: "Skip" }));
    expect(bridge.cancelLocalModelAction).toHaveBeenCalledWith(openAdmin);
    publish({ installed: { [openAdmin]: { name: openAdmin, measurement: { digest: "a", decodeTps: 7.5, prefillTps: 500 } } } });
    expect(row.getByText("Installed")).toBeVisible();
    expect(row.getByText("7.5 tok/s measured")).toBeVisible();
    expect(row.getByText("Tight")).toBeVisible();
    expect(row.getByText("Measured below 8 tok/s.")).toBeVisible();
    publish({ installed: { [openAdmin]: { name: openAdmin, measurement: { digest: "a", decodeTps: 31, prefillTps: 500 } } } });
    expect(row.getByText("31 tok/s measured")).toBeVisible();
    expect(row.getByText("Runs well")).toBeVisible();
    expect(row.queryByText("Measured below 8 tok/s.")).toBeNull();
    expect(row.queryByText(/tok\/s est/)).toBeNull();
    await user.click(row.getByRole("button", { name: "Measure speed" }));
    expect(bridge.startLocalModelAction).toHaveBeenCalledWith(openAdmin, "measure");
    await user.click(row.getByRole("button", { name: "Use in Chat" }));
    expect(bridge.setActiveModel).toHaveBeenCalledWith("ollama", openAdmin);
  });

  it.each([
    { values: { defaultProvider: "ollama", defaultModel: "locked" }, reason: "IT policy sets a different Ollama model." },
    { values: { allowedProviders: ["lm-studio"] }, reason: "IT policy does not allow Ollama in Chat." },
  ] as const)("shows the policy restriction $reason", async ({ values, reason }) => {
    setup({
      models: [openAdmin],
      snapshot: { hardware, revision: 1, activity: {}, installed: { [openAdmin]: { name: openAdmin } } },
      managedPolicy: { files: [], values: { ...values } as ManagedPolicyStatus["values"], sources: {}, issues: [], locked: ["defaultModel"] },
    });
    const row = await modelRow();
    expect(row.getByRole("button", { name: "Use in Chat" })).toBeDisabled();
    expect(row.getByText(reason)).toBeVisible();
  });

  it("keeps off-device Ollama endpoints out of the card and never requests a probe", async () => {
    const { bridge } = setup({ isLocal: false });
    await screen.findByRole("button", { name: "Show details for Ollama" });
    expect(screen.queryByRole("region", { name: "Recommended for this device" })).toBeNull();
    expect(bridge.getLocalModelRecommendations).not.toHaveBeenCalled();
  });
});
