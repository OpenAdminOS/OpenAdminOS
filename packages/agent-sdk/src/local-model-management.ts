import type { CatalogModel, LocalModelRuntime } from "./model-catalog.js";
import type { HardwareProfile } from "./hardware-profile.js";

export interface LocalModelSpeedMeasurement {
  digest: string;
  decodeTps: number;
  prefillTps?: number;
}

export function ollamaSpeedKey(name: string, digest: string): string {
  return JSON.stringify([name, digest]);
}

export function lmStudioSpeedKey(key: string, fingerprint: string): string {
  return JSON.stringify(["lm-studio", key, fingerprint]);
}

export type LocalModelActivity =
  | { phase: "downloading"; progress?: { completed: number; total: number; bytesPerSecond?: number; paused?: boolean; estimatedCompletion?: string } }
  | { phase: "paused"; keptBytes: number; message?: string }
  | { phase: "loading" }
  | { phase: "polling-stopped" }
  | { phase: "measuring"; automatic: boolean }
  | { phase: "error"; message: string };

export interface LocalModelCatalogStatus {
  version: number;
  canRefresh: boolean;
  warning?: string;
  // Bundled rows are already available to the renderer.
  signed?: { expiresAt: number; models: readonly CatalogModel[] };
}

export interface LocalModelSnapshot {
  catalog?: LocalModelCatalogStatus;
  revision: number;
  runtime?: LocalModelRuntime;
  hardware?: HardwareProfile;
  ollamaError?: string | undefined;
  lmStudioError?: string | undefined;
  installed: Record<string, { name: string; contextLength?: number; measurement?: LocalModelSpeedMeasurement }>;
  activity: Record<string, LocalModelActivity>;
}
