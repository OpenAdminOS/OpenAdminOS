import { MODEL_GB, MODEL_GIB, type CatalogModelFitReason, type ModelSpeedEstimate } from "@openadminos/agent-sdk";

export const modelCopy = {
  title: "Recommended for this device",
  trust: "Downloads model files from registry.ollama.ai. No prompts or tenant data are sent.",
  lmStudioTrust: "LM Studio downloads model files from Hugging Face. No prompts or tenant data are sent.",
  detecting: "Reading this device and its Ollama models.",
  lmStudioDetecting: "Reading this device and its LM Studio models.",
  lmStudioStopped: "LM Studio keeps downloading in the background. Stop it in LM Studio.",
  lmStudioSmallContext: "LM Studio sets the context length when the model is loaded. Raise Context Length to at least 16,384 in the model's load settings in LM Studio (My Models or the Developer tab), then reload it.",
  retry: "Measure again",
  hardwareDetails: "How this was measured",
  unifiedBudget: "Estimated model budget from 67% of unified memory through 36 GB, or 75% above 36 GB, with 2 GB reserved.",
  discreteBudget: "Estimated model budget from NVIDIA GPU memory with 0.8 GB reserved. CPU offload allows system RAM minus a 6 GB reserve.",
  cpuBudget: "Estimated model budget from system RAM with 6 GB reserved.",
  unknownGpu: "GPU memory could not be read. Recommendations assume CPU only.",
  checking: "Preparing download",
  pausedDownload: (keptBytes: number) => `Paused · ${gb(keptBytes)} kept so the download can resume`,
  resumeDownload: "Resume",
  noModels: "No catalog model meets the recommendation criteria on this device.",
  otherModels: "Other catalog models on this device",
  ollamaNotInstalled: "Ollama is not installed. Install it from ollama.com/download, then refresh providers.",
  speedUnknown: "Speed unknown on this hardware. Measure it after download.",
  installed: "Installed",
  notRated: "Not rated for admin tasks",
  providerMissingModel: "Ollama's provider check has not listed this model. Refresh providers and try again.",
} as const;

export const modelFitLabel = { well: "Runs well", tight: "Tight", no: "Won't fit" } as const;

export const modelFitReason: Record<CatalogModelFitReason, string> = {
  "context-too-small": "Context too small for agents.",
  disk: "The download exceeds the free disk space.",
  memory: "The model exceeds the available memory budget at 16K context.",
  "memory-unknown": "Available model memory could not be determined.",
  "16k": "Fits at 16K context.",
  headroom: "Less than 15% GPU memory headroom.",
  offload: "Requires CPU memory.",
  slow: "Estimated below 8 tok/s.",
  "measured-slow": "Measured below 8 tok/s.",
  "speed-unknown": modelCopy.speedUnknown,
  "disk-unknown": "Free disk space could not be read.",
};

export const gb = (bytes: number) => `${(bytes / MODEL_GB).toLocaleString(undefined, { maximumFractionDigits: 2 })} GB`;
export const diskGb = (bytes: number) => `${(bytes / MODEL_GB).toLocaleString(undefined, { maximumFractionDigits: 0 })} GB`;
export const memoryGb = (bytes: number) => {
  const size = bytes / MODEL_GIB;
  return `${size.toLocaleString(undefined, { maximumFractionDigits: size < 10 ? 1 : 0 })} GB`;
};
export const tps = (speed: number) => speed.toLocaleString(undefined, { maximumFractionDigits: speed < 10 ? 1 : 0 });

export function speedExplanation(speed: ModelSpeedEstimate) {
  return `Estimate from memory bandwidth (${speed.source}) and model size. Real speed is usually 60 to 80% of the theoretical maximum. `
    + `Estimated range ${tps(speed.low)} to ${tps(speed.high)} tok/s.`
    + (speed.rough ? " Rougher estimate because only some weights are active per token." : "");
}
