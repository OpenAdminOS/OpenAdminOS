import {
  assessModelFit, catalogQuantRef, findCatalogQuant, lmStudioSpeedKey, localModelCatalog, MODEL_GB,
  MODEL_MIN_CONTEXT, MODEL_RECOMMENDED_CONTEXT, ollamaSpeedKey, type CatalogModel, type LocalModelRuntime, type ModelQuant,
  type LocalModelActivity, type LocalModelSnapshot, type LocalModelSpeedMeasurement,
} from "@openadminos/agent-sdk";
import {
  classifyLmStudioEndpoint, classifyOllamaEndpoint, downloadLmStudioModel, loadLmStudioModel, measureLmStudioModelSpeed, measureOllamaModelSpeed, ollamaModelName, pullOllamaModel,
  readLmStudioLocalModels, readOllamaLocalDigests, type LmStudioLocalModel,
} from "@openadminos/runtime";
import { readModelHardware, readOllamaDisk } from "./hardware-probe.js";
import { fetchLoopback } from "./retrieval/retrieval.js";

type Digests = Awaited<ReturnType<typeof readOllamaLocalDigests>>;

export function currentModelSpeed(digest: string | undefined, saved: LocalModelSpeedMeasurement | undefined) {
  return digest && saved?.digest === digest ? saved : undefined;
}

function installedQuant(ref: string, tags: Digests) {
  const quant = findCatalogQuant(ref)?.quant;
  if (!quant) return undefined;
  return tags.get(ollamaModelName(ref)) ?? [...tags.values()].find((tag) => tag.digest === quant.manifestDigest);
}

export function lmStudioFingerprint(model: Pick<LmStudioLocalModel, "size_bytes" | "format">): string {
  return `${model.size_bytes}:${model.format}`;
}

function installedLmStudioQuant(entry: { model: CatalogModel; quant: ModelQuant }, models: LmStudioLocalModel[]) {
  const { model: catalog, quant } = entry;
  const ref = quant.lmStudio;
  if (!ref) return undefined;
  const repo = ref.model.replace(/^https:\/\/huggingface\.co\//i, "").toLowerCase();
  const stem = repo.slice(repo.lastIndexOf("/") + 1).replace(/-gguf$/, "");
  const normalize = (value: string) => value.toLowerCase().replace(/[-_ ]/g, "");
  const matches = models.filter(model => {
    if (model.format !== (quant.format ?? "gguf")) return false;
    const key = model.key.toLowerCase().split("@")[0]!.replace(/\.gguf$/, "");
    const name = key.split("/").at(-1);
    const quantization = model.quantization?.name;
    const byRepo = key === repo || key.startsWith(`${repo}/`);
    const knownSize = model.size_bytes === quant.bytes || model.size_bytes === quant.downloadBytes;
    const byName = knownSize && (name === stem || name === `${stem}-${ref.quantization?.toLowerCase()}`
      || (quant.format === "mlx" && name === stem.replace(/-\d+bit$/, "")));
    const byCatalogKey = key === catalog.lmStudioKey && (quant.format !== "mlx" || knownSize);
    return (byRepo || byName || byCatalogKey) && (!ref.quantization
      || (quantization !== undefined && quantization !== null && normalize(quantization) === normalize(ref.quantization)));
  });
  return matches.length === 1 ? matches[0] : undefined;
}

interface ModelManagementHost {
  endpoint(): Promise<string | undefined>;
  readSpeeds(): Promise<Record<string, LocalModelSpeedMeasurement>>;
  saveSpeed(name: string, speed: LocalModelSpeedMeasurement): Promise<void>;
  recheckProvider(): Promise<void>;
  changed(snapshot: LocalModelSnapshot): void;
}

export class LocalModelManagement {
  private snapshot: LocalModelSnapshot = { revision: 0, activity: {}, installed: {} };
  private jobs = new Map<string, AbortController>();
  private latestRead = 0;

  constructor(private readonly host: ModelManagementHost, private readonly readDisk = readOllamaDisk,
    private readonly runtime: LocalModelRuntime = "ollama", private readonly readHardware = readModelHardware) {}

  private get lmStudio() { return this.runtime === "lm-studio"; }
  private get runtimeName() { return this.lmStudio ? "LM Studio" : "Ollama"; }

  private async endpoint() {
    const endpoint = await this.host.endpoint();
    return endpoint && (this.lmStudio ? classifyLmStudioEndpoint : classifyOllamaEndpoint)(endpoint).isLocal ? endpoint.replace(/\/$/, "") : undefined;
  }

  private update(patch: Partial<LocalModelSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch, runtime: this.runtime, revision: this.snapshot.revision + 1 };
    this.host.changed(this.snapshot);
  }

  private activity(ref: string, state?: LocalModelActivity) {
    const activity = { ...this.snapshot.activity };
    if (state) activity[ref] = state;
    else delete activity[ref];
    this.update({ activity });
  }

  private async tags(endpoint: string, signal: AbortSignal) {
    const read = ++this.latestRead;
    try {
      const tags = await readOllamaLocalDigests(fetchLoopback, endpoint, signal);
      const speeds = await this.host.readSpeeds();
      const installed: LocalModelSnapshot["installed"] = {};
      for (const model of localModelCatalog) {
        for (const { ollama } of model.quants) {
          if (!ollama) continue;
          const tag = installedQuant(ollama, tags);
          if (!tag) continue;
          const measurement = tag.digest ? currentModelSpeed(tag.digest, speeds[ollamaSpeedKey(tag.name, tag.digest)]) : undefined;
          installed[ollama] = { name: tag.name, ...(measurement ? { measurement } : {}) };
        }
      }
      if (read === this.latestRead) {
        this.update({ installed, ollamaError: undefined });
      }
      return tags;
    } catch (error) {
      if (!signal.aborted && read === this.latestRead) {
        this.update({ installed: {}, ollamaError: error instanceof Error ? error.message : "Check Ollama and try again." });
      }
      throw error;
    }
  }

  private async lmStudioModels(endpoint: string, signal: AbortSignal) {
    const read = ++this.latestRead;
    try {
      const models = await readLmStudioLocalModels(fetchLoopback, endpoint, AbortSignal.any([signal, AbortSignal.timeout(5000)]));
      const speeds = await this.host.readSpeeds();
      const installed: LocalModelSnapshot["installed"] = {};
      for (const catalog of localModelCatalog) {
        for (const quant of catalog.quants) {
          const ref = catalogQuantRef(quant, "lm-studio");
          const model = ref && installedLmStudioQuant({ model: catalog, quant }, models);
          if (!ref || !model) continue;
          const instance = model.loaded_instances.find(item => item.id === model.key) ?? model.loaded_instances[0];
          const fingerprint = lmStudioFingerprint(model);
          const measurement = currentModelSpeed(fingerprint, speeds[lmStudioSpeedKey(model.key, fingerprint)]);
          installed[ref] = { name: instance?.id ?? model.key, ...(instance ? { contextLength: instance.config.context_length } : {}),
            ...(measurement ? { measurement } : {}) };
        }
      }
      if (read === this.latestRead) this.update({ installed, lmStudioError: undefined });
      return models;
    } catch (error) {
      if (!signal.aborted && read === this.latestRead) this.update({ installed: {}, lmStudioError: this.failure(error) });
      throw error;
    }
  }

  private failure(error: unknown) {
    return error instanceof Error && !(error instanceof TypeError || error instanceof SyntaxError || error.name === "TimeoutError")
      ? error.message : `${this.runtimeName} did not return a usable response. Check the local server and try again.`;
  }

  private async checkDisk(bytes: number) {
    const disk = await this.readDisk();
    if (disk.value !== undefined && disk.value < bytes) {
      const gb = (value: number) => (value / MODEL_GB).toFixed(2);
      throw new Error(`The download needs ${gb(bytes)} GB and ${gb(disk.value)} GB is free. Free space on the ${this.runtimeName} models volume and try again.`);
    }
  }

  private async runLmStudio(endpoint: string, ref: string, entry: NonNullable<ReturnType<typeof findCatalogQuant>>,
    action: "download" | "measure", signal: AbortSignal) {
    const hardware = await this.readHardware();
    if (entry.quant.format === "mlx" && !hardware.appleSilicon) throw new Error("Choose a GGUF model on this device. MLX requires Apple Silicon.");
    let model = installedLmStudioQuant(entry, await this.lmStudioModels(endpoint, signal));
    if (action === "download") {
      if (!model) {
        await this.checkDisk(entry.quant.downloadBytes);
        await downloadLmStudioModel(fetchLoopback, endpoint, entry.quant.lmStudio!, signal,
          progress => this.activity(ref, { phase: "downloading", progress }));
        signal.throwIfAborted();
        this.activity(ref, { phase: "loading" });
        model = installedLmStudioQuant(entry, await this.lmStudioModels(endpoint, signal));
      }
      if (!model) throw new Error("LM Studio did not list the downloaded model. Check My Models in LM Studio and try again.");
      signal.throwIfAborted();
      if (this.snapshot.activity[ref]?.phase !== "loading") this.activity(ref, { phase: "loading" });
      const fit = assessModelFit(entry.model, entry.quant, hardware, true, this.runtime);
      if (fit.rating === "no" && !model.loaded_instances.length) {
        throw new Error("The model is installed but does not fit at the minimum context. Check device memory before loading it in LM Studio.");
      }
      await loadLmStudioModel(fetchLoopback, endpoint, model,
        fit.rating === "well" ? MODEL_RECOMMENDED_CONTEXT : MODEL_MIN_CONTEXT, AbortSignal.any([signal, AbortSignal.timeout(180_000)]));
      model = installedLmStudioQuant(entry, await this.lmStudioModels(endpoint, signal));
      await this.host.recheckProvider();
      this.activity(ref, { phase: "measuring", automatic: true });
    }
    signal.throwIfAborted();
    const key = model?.key;
    const instance = model?.loaded_instances.find(item => item.id === key) ?? model?.loaded_instances[0];
    if (!model || !instance) throw new Error("Load the model in LM Studio before measuring speed.");
    const fingerprint = lmStudioFingerprint(model);
    const speed = await measureLmStudioModelSpeed(fetchLoopback, endpoint, instance.id,
      AbortSignal.any([signal, AbortSignal.timeout(180_000)]));
    const after = installedLmStudioQuant(entry, await this.lmStudioModels(endpoint, signal));
    if (!after || after.key !== model.key || lmStudioFingerprint(after) !== fingerprint) {
      throw new Error("The model changed during measurement. Measure the installed version again.");
    }
    signal.throwIfAborted();
    await this.host.saveSpeed(model.key, { ...speed, digest: fingerprint });
    await this.lmStudioModels(endpoint, signal);
  }

  async get(refreshHardware: boolean) {
    const endpoint = await this.endpoint();
    if (!endpoint) return undefined;
    const probed = await this.readHardware(refreshHardware);
    const hardware = this.lmStudio ? { ...probed, freeDiskBytes: await this.readDisk() } : probed;
    this.update({ hardware });
    const signal = new AbortController().signal;
    await (this.lmStudio ? this.lmStudioModels(endpoint, signal) : this.tags(endpoint, signal)).catch(() => undefined);
    return this.snapshot;
  }

  start(ref: string, action: "download" | "measure") {
    const entry = findCatalogQuant(ref, this.runtime);
    if (!entry) throw new Error("Choose a model from the bundled catalog.");
    if (this.jobs.has(ref)) return;
    const controller = new AbortController();
    this.jobs.set(ref, controller);
    const signal = controller.signal;
    const finish = (state?: LocalModelActivity) => {
      this.jobs.delete(ref);
      this.activity(ref, state);
    };
    this.activity(ref, action === "download" ? { phase: "downloading" } : { phase: "measuring", automatic: false });
    void (async () => {
      const endpoint = await this.endpoint();
      if (!endpoint) throw new Error(`Use an ${this.runtimeName} endpoint on this device.`);
      if (this.lmStudio) return this.runLmStudio(endpoint, ref, entry, action, signal);
      const initialTags = await this.tags(endpoint, signal);
      let tag = installedQuant(ref, initialTags);
      if (action === "download") {
        if (!tag) {
          await this.checkDisk(entry.quant.downloadBytes);
          signal.throwIfAborted();
          await pullOllamaModel(fetchLoopback, endpoint, ref, signal, (progress) => {
            if (!signal.aborted) this.activity(ref, { phase: "downloading", progress });
          });
        }
        this.activity(ref, { phase: "measuring", automatic: true });
        // Refresh the provider list even when the admin skips calibration.
        await this.host.recheckProvider();
        const refreshedTags = await this.tags(endpoint, new AbortController().signal);
        tag = installedQuant(ref, refreshedTags);
      }
      signal.throwIfAborted();
      if (!tag?.digest) throw new Error("Ollama did not confirm the installed model and its revision. Check the model list and try again.");
      const measurementSignal = AbortSignal.any([signal, AbortSignal.timeout(180_000)]);
      let speed;
      try {
        speed = await measureOllamaModelSpeed(fetchLoopback, endpoint, tag.name, measurementSignal);
      } catch (error) {
        if (signal.aborted) throw error;
        if (measurementSignal.aborted) throw new Error("The speed measurement timed out. Close other model workloads and measure again.");
        if (error instanceof TypeError) throw new Error("Ollama stopped responding during the measurement. Start Ollama and measure again.");
        throw error;
      }
      const after = await this.tags(endpoint, signal);
      if (after.get(ollamaModelName(tag.name))?.digest !== tag.digest) {
        throw new Error("The model changed during measurement. Measure the installed version again.");
      }
      signal.throwIfAborted();
      await this.host.saveSpeed(tag.name, { ...speed, digest: tag.digest });
      await this.tags(endpoint, signal);
    })().then(
      () => finish(),
      (error: unknown) => {
        if (signal.aborted) {
          const activity = this.snapshot.activity[ref];
          if (activity?.phase !== "downloading") {
            finish();
          } else if (this.lmStudio) {
            finish({ phase: "polling-stopped" });
          } else {
            const keptBytes = activity.progress?.completed ?? 0;
            finish(keptBytes > 0 ? { phase: "paused", keptBytes } : undefined);
          }
        } else {
          finish({ phase: "error", message: this.lmStudio ? this.failure(error) : error instanceof Error ? error.message : "Check Ollama and try again." });
        }
      },
    );
  }

  cancel(ref: string) {
    if (this.snapshot.activity[ref]?.phase !== "loading") this.jobs.get(ref)?.abort();
  }
}
