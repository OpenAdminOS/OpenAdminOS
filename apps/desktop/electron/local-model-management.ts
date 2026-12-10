import {
  findCatalogQuant, localModelCatalog, MODEL_GB, ollamaSpeedKey,
  type LocalModelActivity, type LocalModelSnapshot, type LocalModelSpeedMeasurement,
} from "@openadminos/agent-sdk";
import {
  classifyOllamaEndpoint, measureOllamaModelSpeed, ollamaModelName, pullOllamaModel,
  readOllamaLocalDigests,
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

  constructor(private readonly host: ModelManagementHost, private readonly readDisk = readOllamaDisk) {}

  private async endpoint() {
    const endpoint = await this.host.endpoint();
    return endpoint && classifyOllamaEndpoint(endpoint).isLocal ? endpoint.replace(/\/$/, "") : undefined;
  }

  private update(patch: Partial<LocalModelSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch, revision: this.snapshot.revision + 1 };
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

  async get(refreshHardware: boolean) {
    const endpoint = await this.endpoint();
    if (!endpoint) return undefined;
    const hardware = await readModelHardware(refreshHardware);
    this.update({ hardware });
    await this.tags(endpoint, new AbortController().signal).catch(() => undefined);
    return this.snapshot;
  }

  start(ref: string, action: "download" | "measure") {
    const entry = findCatalogQuant(ref);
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
      if (!endpoint) throw new Error("Use an Ollama endpoint on this device.");
      const initialTags = await this.tags(endpoint, signal);
      let tag = installedQuant(ref, initialTags);
      if (action === "download") {
        if (!tag) {
          const disk = await this.readDisk();
          if (disk.value !== undefined && disk.value < entry.quant.downloadBytes) {
            const gb = (bytes: number) => (bytes / MODEL_GB).toFixed(2);
            throw new Error(`The download needs ${gb(entry.quant.downloadBytes)} GB and ${gb(disk.value)} GB is free. Free space on the Ollama models volume and try again.`);
          }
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
          const keptBytes = activity?.phase === "downloading" ? activity.progress?.completed ?? 0 : 0;
          finish(keptBytes > 0 ? { phase: "paused", keptBytes } : undefined);
        } else {
          finish({ phase: "error", message: error instanceof Error ? error.message : "Check Ollama and try again." });
        }
      },
    );
  }

  cancel(ref: string) {
    this.jobs.get(ref)?.abort();
  }
}
