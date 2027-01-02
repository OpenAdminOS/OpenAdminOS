import type { HardwareProfile } from "./hardware-profile.js";
import type { LocalModelActivity } from "./local-model-management.js";

export type LocalModelRuntime = "ollama" | "lm-studio";

export interface LmStudioModelRef {
  model: string;
  quantization?: string;
}

export interface ModelQuant {
  name: "Q4_K_M" | "Q8_0" | "MXFP4" | "4-bit" | "MXFP4/Q8";
  bytes: number;
  downloadBytes: number;
  ollama?: string;
  manifestDigest?: string;
  lmStudio?: LmStudioModelRef;
  format?: "gguf" | "mlx";
}

export interface CatalogModel {
  id: string;
  displayName: string;
  family: string;
  paramsTotal: number;
  paramsActive?: number;
  nLayers: number;
  nKvHeads: number;
  headDim: number;
  slidingWindow?: { tokens: number; layers: readonly number[] };
  maxContext: number;
  ollamaContextPin?: number;
  lmStudioKey?: string;
  licence: { spdx: string; osi: boolean };
  toolCalling: { nativeTemplate: boolean; evalPassRate?: number; evalSuite?: string };
  quants: readonly ModelQuant[];
  sources: readonly string[];
}

export { localModelCatalog, findCatalogQuant, catalogQuantRef } from "./model-catalog-data.js";
import { localModelCatalog, catalogQuantRef } from "./model-catalog-data.js";

export const MODEL_GB = 1e9;
export const MODEL_GIB = 1024 ** 3;
export const MODEL_MIN_CONTEXT = 16_384;
export const MODEL_RECOMMENDED_CONTEXT = 32_768;

export function modelMemoryBudgets(profile: HardwareProfile) {
  const ram = profile.ramBytes.value;
  if (profile.gpu.kind === "unified") {
    const workingSet = ram === undefined ? undefined : ram * (ram <= 36 * MODEL_GIB ? 0.67 : 0.75);
    return { gpu: workingSet === undefined ? undefined : Math.max(0, workingSet - 2 * MODEL_GB), spill: 0 };
  }
  return {
    gpu: Math.max(0, (profile.gpu.memoryBytes.value ?? 0) - 0.8 * MODEL_GB),
    spill: ram === undefined ? undefined : Math.max(0, ram - 6 * MODEL_GB),
  };
}

export function modelKvBytes(model: CatalogModel, context: number): number {
  const sliding = model.slidingWindow;
  const slidingCount = sliding?.layers.length ?? 0;
  const attentionTokens = (model.nLayers - slidingCount) * context
    + slidingCount * Math.min(context, sliding?.tokens ?? context);
  return 4 * model.nKvHeads * model.headDim * attentionTokens;
}

export function modelMemoryBytes(model: CatalogModel, quant: ModelQuant, context: number): number {
  return quant.bytes * 1.05 + modelKvBytes(model, context) + 0.6 * MODEL_GB;
}

export interface ModelSpeedEstimate {
  tps: number;
  low: number;
  high: number;
  source: string;
  rough: boolean;
}

export function bandwidthSpeed(
  bytes: number,
  gpuShare: number,
  gpuBandwidth: HardwareProfile["ramBandwidthGBps"],
  ramBandwidth: HardwareProfile["ramBandwidthGBps"],
  rough = false,
): ModelSpeedEstimate | undefined {
  const gpu = gpuBandwidth.value ?? 0;
  const ram = ramBandwidth.value ?? 0;
  if ((gpuShare > 0 && gpu <= 0) || (gpuShare < 1 && ram <= 0)) return undefined;
  const gpuTime = gpuShare > 0 ? (bytes / MODEL_GB) * gpuShare / gpu : 0;
  const ramTime = gpuShare < 1 ? (bytes / MODEL_GB) * (1 - gpuShare) / ram : 0;
  const speed = (factor: number) => 1 / (gpuTime / factor + ramTime / (factor - 0.2));
  return {
    tps: speed(0.7), low: speed(0.6), high: speed(0.8), rough,
    source: [gpuTime ? gpuBandwidth.source : "", ramTime ? ramBandwidth.source : ""].filter(Boolean).join(" and "),
  };
}

export type CatalogModelFitReason = "context-too-small" | "disk" | "memory" | "memory-unknown"
  | "16k" | "headroom" | "offload" | "slow" | "measured-slow" | "speed-unknown" | "disk-unknown";

export interface ModelFit {
  rating: "well" | "tight" | "no";
  reasons: CatalogModelFitReason[];
  contextLimit?: number;
  speed?: ModelSpeedEstimate;
}

/** Ollama keeps completed layers on the volume whose free space we just read. */
export function remainingDownloadBytes(quant: ModelQuant, activity?: LocalModelActivity): number {
  const kept = activity?.phase === "paused" ? activity.keptBytes : 0;
  return Math.max(0, quant.downloadBytes - kept);
}

export function assessModelFit(
  model: CatalogModel, quant: ModelQuant, profile: HardwareProfile, installed = false,
  runtime: LocalModelRuntime = "ollama", measuredDecodeTps?: number, activity?: LocalModelActivity,
): ModelFit {
  const pin = runtime === "ollama" ? model.ollamaContextPin : undefined;
  const maxContext = Math.min(model.maxContext, pin ?? Infinity);
  if (maxContext < MODEL_MIN_CONTEXT) return { rating: "no", reasons: ["context-too-small"] };
  const free = profile.freeDiskBytes.value;
  const checkDisk = !installed && activity?.phase !== "downloading" && activity?.phase !== "loading";
  if (checkDisk && free !== undefined && remainingDownloadBytes(quant, activity) > free) return { rating: "no", reasons: ["disk"] };

  const { gpu, spill } = modelMemoryBudgets(profile);
  const target = Math.min(maxContext, MODEL_RECOMMENDED_CONTEXT);
  const need = modelMemoryBytes(model, quant, target);
  const minimum = modelMemoryBytes(model, quant, MODEL_MIN_CONTEXT);
  if (gpu !== undefined && spill !== undefined && minimum > gpu + spill) {
    return { rating: "no", reasons: ["memory"] };
  }
  const reasons: CatalogModelFitReason[] = [];
  if (gpu === undefined || (spill === undefined && need > gpu)) reasons.push("memory-unknown");
  const minOnly = gpu !== undefined && need > gpu && (minimum <= gpu || (spill !== undefined && need > gpu + spill));
  const context = minOnly ? MODEL_MIN_CONTEXT : target;
  if (minOnly) reasons.push("16k");
  const contextLimit = !minOnly && target < MODEL_RECOMMENDED_CONTEXT ? target : undefined;
  const load = modelMemoryBytes(model, quant, context);
  if (gpu !== undefined) {
    if (load > gpu) reasons.push("offload");
    else if (load > gpu * 0.85) reasons.push("headroom");
  }
  // Active parameter ratio approximates the share of quantized weights read per token.
  const weightRead = quant.bytes * (model.paramsActive ?? model.paramsTotal) / model.paramsTotal;
  const bytesRead = weightRead + modelKvBytes(model, MODEL_RECOMMENDED_CONTEXT / 2);
  const speed = gpu === undefined ? undefined : bandwidthSpeed(bytesRead, Math.min(1, gpu / load),
    profile.gpu.bandwidthGBps, profile.ramBandwidthGBps, model.paramsActive !== undefined);
  if (measuredDecodeTps !== undefined) {
    if (measuredDecodeTps < 8) reasons.push("measured-slow");
  } else if (!speed) reasons.push("speed-unknown");
  else if (speed.tps < 8) reasons.push("slow");
  // Unknown disk space is disclosed, with a fresh check before a pull.
  const rating = reasons.length ? "tight" : "well";
  if (checkDisk && free === undefined) reasons.push("disk-unknown");
  return { rating, reasons, ...(contextLimit === undefined ? {} : { contextLimit }), ...(speed ? { speed } : {}) };
}

export interface ModelRecommendation {
  model: CatalogModel;
  quant: ModelQuant;
  fit: ModelFit;
}

export function recommendLocalModels(profile: HardwareProfile, installed: ReadonlySet<string> = new Set(),
  catalog: readonly CatalogModel[] = localModelCatalog, runtime: LocalModelRuntime = "ollama",
  measuredDecodeTps: Readonly<Record<string, number | undefined>> = {},
  activity: Readonly<Record<string, LocalModelActivity>> = {}): ModelRecommendation[] {
  const candidates = catalog.flatMap((model) => {
    const choices = model.quants
      .flatMap((quant) => {
        const ref = catalogQuantRef(quant, runtime);
        if (!ref || (quant.format === "mlx" && !profile.appleSilicon)) return [];
        return [{ model, quant, fit: assessModelFit(model, quant, profile, installed.has(ref), runtime, measuredDecodeTps[ref], activity[ref]) }];
      })
      .sort((a, b) => Number(b.quant.format === "mlx") - Number(a.quant.format === "mlx") || b.quant.bytes - a.quant.bytes);
    const well = choices.find(({ fit }) => fit.rating === "well");
    if (well) return [well];
    const tight = runtime === "lm-studio" || model.toolCalling.evalPassRate !== undefined
      ? choices.find(({ fit }) => fit.rating === "tight" && !fit.reasons.includes("memory-unknown"))
      : undefined;
    return tight ? [tight] : [];
  });
  // Speed already affects fit. Preserve the reviewed catalog order for ties
  // so faster, unevaluated models do not displace equally suitable entries.
  const context = (fit: ModelFit) => fit.reasons.includes("16k")
    ? MODEL_MIN_CONTEXT : fit.contextLimit ?? MODEL_RECOMMENDED_CONTEXT;
  candidates.sort((a, b) =>
    Number(b.fit.rating === "well") - Number(a.fit.rating === "well")
    || (b.model.toolCalling.evalPassRate ?? -1) - (a.model.toolCalling.evalPassRate ?? -1)
    || Number(b.model.toolCalling.nativeTemplate) - Number(a.model.toolCalling.nativeTemplate)
    || context(b.fit) - context(a.fit));
  const picks = candidates.slice(0, 3);
  // A tighter fit can still run the admin tasks it was evaluated on. Keep
  // one such option visible without moving it ahead of better-fitting models.
  const rated = candidates.find(({ model }) => model.toolCalling.evalPassRate !== undefined);
  if (rated && !picks.includes(rated)) picks[picks.length - 1] = rated;
  return picks;
}
