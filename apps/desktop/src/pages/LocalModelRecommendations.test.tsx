import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { localModelCatalog, MODEL_GIB, type HardwareProfile, type LocalModelSnapshot, type ManagedPolicyStatus } from "@openadminos/agent-sdk";
import { createMockAppState, makeMockBridge, mockProviders, renderRoute } from "../test/test-utils";
import Settings from "./Settings";

const ollama = mockProviders.find(({ id }) => id === "ollama")!;
const lmStudio = { ...ollama, id: "lm-studio", name: "LM Studio" } as const;
const lmStudioRef = "https://huggingface.co/OpenAdminOS/openadmin-8b#Q4_K_M";
const lmStudioKey = "openadminos/openadmin-8b";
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
  lmStudio?: Partial<typeof lmStudio>;
  ollamaStatus?: typeof ollama.status;
  ollamaInstalled?: boolean;
} = {}) {
  const listeners = new Set<(snapshot: LocalModelSnapshot) => void>();
  const snapshot = options.snapshot ?? { revision: 1, hardware, activity: {}, installed: {} };
  const bridge = makeMockBridge({
    refreshLocalModelCatalog: vi.fn(async () => {}),
    getLocalModelRecommendations: vi.fn(async (_refresh, runtime) => runtime === "lm-studio"
      ? { ...snapshot, runtime } : snapshot),
    startLocalRuntime: vi.fn(async () => ({ started: false, message: "Run lms server start, then try again." })),
    onLocalModelChange: vi.fn((receive) => {
      listeners.add(receive);
      return () => { listeners.delete(receive); };
    }),
  }, createMockAppState({
    providers: [
      {
        ...ollama, isLocal: options.isLocal ?? true, models: options.models ?? [],
        status: options.ollamaStatus ?? "connected", installed: options.ollamaInstalled,
      },
      ...(options.lmStudio ? [{ ...lmStudio, status: "connected" as const, ...options.lmStudio }] : []),
    ],
    ...(options.managedPolicy ? { managedPolicy: options.managedPolicy } : {}),
  }));
  renderRoute(<Settings />, { path: "/settings/:section?", route: "/settings/providers", bridge });
  const publish = (next: Partial<LocalModelSnapshot>) => act(() => listeners.forEach(listener => listener({ ...snapshot, revision: 2, ...next })));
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
      ollamaStatus: "not-installed",
      ollamaInstalled: installed,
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


describe("LM Studio recommendations in Settings", () => {
  async function cards() {
    return (await screen.findAllByRole("region", { name: "Recommended for this device" })).map(element => within(element));
  }

  it("preselects the provider's runtime and switches only when both runtimes are available", async () => {
    const user = userEvent.setup();
    const { bridge } = setup({ lmStudio: {} });
    const [ollamaCard, lmStudioCard] = await cards();
    const selector = ollamaCard!.getByRole("combobox", { name: "Runtime" });
    expect(selector).toHaveValue("ollama");
    expect(lmStudioCard!.getByRole("combobox", { name: "Runtime" })).toHaveValue("lm-studio");
    await user.selectOptions(selector, "lm-studio");
    expect(await ollamaCard!.findAllByText(/LM Studio · GGUF/)).not.toHaveLength(0);
    expect(bridge.getLocalModelRecommendations).toHaveBeenCalledWith(false, "lm-studio");
  });

  it.each([{ isLocal: false }, { status: "not-installed" as const, installed: false }])(
    "keeps the LM Studio card hidden for an off-device or missing runtime ($isLocal $status)",
    async (options) => {
      const { bridge } = setup({ lmStudio: options });
      const sections = await cards();
      expect(sections).toHaveLength(1);
      expect(sections[0]!.queryByRole("combobox", { name: "Runtime" })).toBeNull();
      expect(bridge.getLocalModelRecommendations).not.toHaveBeenCalledWith(expect.anything(), "lm-studio");
    },
  );

  it("renders download progress and explains what stopping tracking does", async () => {
    const user = userEvent.setup();
    const { bridge, publish } = setup({ lmStudio: {} });
    const [, view] = await cards();
    const row = within((await view!.findByText("OpenAdmin 8B")).closest("li")!);
    await user.click(row.getByRole("button", { name: "Download" }));
    expect(bridge.startLocalModelAction).toHaveBeenCalledWith(lmStudioRef, "download", "lm-studio");
    publish({ runtime: "lm-studio", activity: { [lmStudioRef]: { phase: "downloading", progress: { completed: 2e9, total: 5e9, bytesPerSecond: 4e6 } } } });
    expect(row.getByRole("progressbar")).toHaveValue(2e9);
    expect(row.getByText("40% · 2 GB / 5 GB · 4.0 MB/s")).toBeVisible();
    await user.click(row.getByRole("button", { name: "Stop tracking" }));
    expect(bridge.cancelLocalModelAction).toHaveBeenCalledWith(lmStudioRef, "lm-studio");
    publish({ runtime: "lm-studio", activity: { [lmStudioRef]: { phase: "polling-stopped" } } });
    expect(row.getByRole("status")).toHaveTextContent("LM Studio keeps downloading in the background. Stop it in LM Studio.");
  });

  it("shows a loaded instance's small context and uses the LM Studio Chat picker", async () => {
    const user = userEvent.setup();
    const { bridge, publish } = setup({ lmStudio: { models: [lmStudioKey] } });
    const [, view] = await cards();
    const row = within((await view!.findByText("OpenAdmin 8B")).closest("li")!);
    publish({ runtime: "lm-studio", installed: { [lmStudioRef]: { name: lmStudioKey, contextLength: 4096 } } });
    expect(row.getByText("Loaded context · 4,096 tokens")).toBeVisible();
    expect(row.getByText(/Raise Context Length to at least 16,384/)).toBeVisible();
    await user.click(row.getByRole("button", { name: "Measure speed" }));
    expect(bridge.startLocalModelAction).toHaveBeenCalledWith(lmStudioRef, "measure", "lm-studio");
    await user.click(row.getByRole("button", { name: "Use in Chat" }));
    expect(bridge.setActiveModel).toHaveBeenCalledWith("lm-studio", lmStudioKey);
  });

  it("applies measured speed to LM Studio fit without applying the Ollama context pin", async () => {
    const { publish } = setup({ lmStudio: {} });
    const [, view] = await cards();
    const row = within((await view!.findByText("OpenAdmin 8B")).closest("li")!);
    expect(row.getByText("Runs well")).toBeVisible();
    expect(row.queryByText("Runs at 16K context, set by the model.")).toBeNull();

    publish({
      runtime: "lm-studio",
      installed: { [lmStudioRef]: { name: lmStudioKey, measurement: { digest: "a", decodeTps: 7.5 } } },
    });
    const measuredRow = within(view!.getByText("OpenAdmin 8B").closest("li")!);
    expect(measuredRow.getByText("Tight")).toBeVisible();
    expect(measuredRow.getByText("Measured below 8 tok/s.")).toBeVisible();
  });

  it("uses the existing start path when LM Studio is installed and stopped", async () => {
    const user = userEvent.setup();
    const { bridge } = setup({ lmStudio: { installed: true, status: "not-installed" }, ollamaStatus: "not-installed" });
    const [, view] = await cards();
    expect(view!.queryByRole("combobox", { name: "Runtime" })).toBeNull();
    expect(view!.queryByRole("button", { name: "Download" })).toBeNull();
    await user.click(view!.getByRole("button", { name: "Start LM Studio" }));
    expect(bridge.startLocalRuntime).toHaveBeenCalledWith("lm-studio");
    expect(view!.getByRole("alert")).toHaveTextContent("Run lms server start");
    expect(bridge.getLocalModelRecommendations).not.toHaveBeenCalledWith(expect.anything(), "lm-studio");
  });
});

describe("local model browser", () => {
  async function openBrowser() {
    await userEvent.click(await screen.findByRole("button", { name: "Browse local models" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Browse local models" }));
    await dialog.findByRole("searchbox");
    return dialog;
  }

  it("keeps an active pull recommended and checks only remaining bytes on resume", async () => {
    const { publish, bridge } = setup();
    const dialog = await openBrowser();
    const row = () => within(dialog.getByText("OpenAdmin 8B").closest("li")!);
    const disk = (value: number) => ({ ...hardware, freeDiskBytes: { ...hardware.freeDiskBytes, value } });
    publish({ hardware: disk(1e9), activity: { [openAdmin]: { phase: "downloading", progress: { completed: 3.1e9, total: 5.2e9 } } } });
    expect(row().getByText("Recommended")).toBeVisible();
    expect(row().queryByText("Won't fit")).toBeNull();
    const activity = { [openAdmin]: { phase: "paused" as const, keptBytes: 3.1e9 } };
    publish({ revision: 3, hardware: disk(1e9), activity });
    expect(row().getByRole("button", { name: "Resume" })).toBeDisabled();
    publish({ revision: 4, hardware: disk(4.9e9), activity });
    expect(row().getByText("Recommended")).toBeVisible();
    await userEvent.click(row().getByRole("button", { name: "Resume" }));
    expect(bridge.startLocalModelAction).toHaveBeenCalledWith(openAdmin, "download");
  });

  it("searches all compatible builds locally, explains fit, and starts only the reviewed download", async () => {
    const { bridge } = setup({ snapshot: {
      revision: 1, hardware, activity: {}, installed: {}, catalog: { version: 1, canRefresh: false },
    } });
    const dialog = await openBrowser();
    expect(dialog.getByText("28 of 28 builds · 15 models")).toBeVisible();
    expect(dialog.queryByText("Check for catalog updates")).toBeNull();
    const search = dialog.getByRole("searchbox");
    await userEvent.type(search, "llama 3.2 q4_k_m");
    expect(dialog.getByText("1 of 28 builds · 1 model")).toBeVisible();
    await userEvent.click(dialog.getByText("Fit details"));
    expect(dialog.getByText(/32,768 tokens .*KV cache/)).toBeVisible();
    await userEvent.selectOptions(dialog.getByLabelText("Model filter"), "installed");
    expect(dialog.getByText(/No matching builds/)).toBeVisible();
    await userEvent.click(dialog.getByText("Clear filters"));
    await userEvent.selectOptions(dialog.getByLabelText("Hardware fit"), "no");
    for (const button of dialog.getAllByRole("button", { name: "Review download" })) expect(button).toBeDisabled();
    await userEvent.selectOptions(dialog.getByLabelText("Hardware fit"), "fits");
    await userEvent.type(search, "llama 3.2 q4_k_m");
    await userEvent.click(dialog.getByText("Review download"));
    expect(dialog.getByText(/will download .*registry.ollama.ai/)).toBeVisible();
    expect(bridge.startLocalModelAction).not.toHaveBeenCalled();
    await userEvent.click(dialog.getByRole("button", { name: "Download and measure" }));
    expect(bridge.startLocalModelAction).toHaveBeenCalledWith("llama3.2:3b-instruct-q4_K_M", "download", "ollama", 1);
    expect(bridge.refreshLocalModelCatalog).not.toHaveBeenCalled();
  });

  it("offers to start a stopped Ollama before download and shows the start failure", async () => {
    const { bridge } = setup({ ollamaInstalled: true, ollamaStatus: "not-installed", snapshot: {
      revision: 1, hardware, activity: {}, installed: {}, ollamaError: "Ollama is not responding.",
    } });
    vi.mocked(bridge.startLocalRuntime!).mockResolvedValue({ started: false, message: "Run ollama serve." });
    const dialog = await openBrowser();
    expect(dialog.getAllByRole("button", { name: "Review download" })[0]).toBeDisabled();
    await userEvent.click(dialog.getByRole("button", { name: "Start Ollama" }));
    expect(bridge.startLocalRuntime).toHaveBeenCalledWith("ollama");
    expect(dialog.getByRole("alert")).toHaveTextContent("Run ollama serve.");
  });

  it("opens on the provider card's runtime and restricts MLX to Apple Silicon", async () => {
    const { bridge } = setup({ lmStudio: {}, snapshot: {
      revision: 1, hardware: { ...hardware, appleSilicon: true }, activity: {}, installed: {},
    } });
    const cards = await screen.findAllByRole("region", { name: "Recommended for this device" });
    await userEvent.click(within(cards[1]!).getByRole("button", { name: "Browse all models" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Browse local models" }));
    expect(dialog.getByRole("button", { name: "LM Studio" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.type(await dialog.findByRole("searchbox"), "mlx phi-4");
    await userEvent.click(dialog.getByText("Review download"));
    expect(dialog.getByText(/LM Studio loads the model/)).toBeVisible();
    await userEvent.click(dialog.getByText("Download and measure"));
    expect(bridge.startLocalModelAction).toHaveBeenCalledWith("https://huggingface.co/mlx-community/phi-4-4bit", "download", "lm-studio");
    await userEvent.click(dialog.getByRole("button", { name: "Ollama" }));
    await userEvent.type(await dialog.findByRole("searchbox"), "mlx");
    expect(dialog.getByText(/No matching builds/)).toBeVisible();
  });

  it("refreshes explicitly, replaces the bundle for browsing and preserves the verified catalog on error", async () => {
    const snapshot: LocalModelSnapshot = {
      revision: 1, hardware, installed: {}, activity: {}, catalog: { version: 1, canRefresh: true },
    };
    const { bridge, publish } = setup({ snapshot });
    const dialog = await openBrowser();
    expect(bridge.refreshLocalModelCatalog).not.toHaveBeenCalled();
    const check = dialog.getByText("Check for catalog updates");
    const model = { ...localModelCatalog[0]!, displayName: "Signed fixture" };
    vi.mocked(bridge.getLocalModelRecommendations!).mockResolvedValue({
      ...snapshot, revision: 2, catalog: {
        version: 4, canRefresh: true, signed: { models: [model], expiresAt: Date.now() + 86_400_000 },
      },
    });
    await userEvent.click(check);
    expect(await dialog.findByText(/Signed catalog v4/)).toBeVisible();
    expect(dialog.queryByText("OpenAdmin 8B")).toBeNull();
    publish({ revision: 3, activity: {}, catalog: undefined });
    expect(dialog.getByText("Signed fixture")).toBeVisible();
    vi.mocked(bridge.refreshLocalModelCatalog!).mockRejectedValue(new Error("Error invoking remote method 'openadminos:refresh-local-model-catalog': Error: Signature refused. Try again."));
    await userEvent.click(check);
    expect(await dialog.findByRole("alert")).toHaveTextContent(/^Signature refused\. Try again\.$/);
    expect(dialog.getByText("Signed fixture")).toBeVisible();
    await userEvent.click(dialog.getByText("Review download"));
    await userEvent.click(dialog.getByText("Download and measure"));
    expect(bridge.startLocalModelAction).toHaveBeenCalledWith(openAdmin, "download", "ollama", 4);
  });
});
