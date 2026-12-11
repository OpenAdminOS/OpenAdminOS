import type { HardwareProfile } from "./hardware-profile.js";

export interface LocalModelSpeedMeasurement {
  digest: string;
  decodeTps: number;
  prefillTps: number;
}

export function ollamaSpeedKey(name: string, digest: string): string {
  return JSON.stringify([name, digest]);
}

export type LocalModelActivity =
  | { phase: "downloading"; progress?: { completed: number; total: number; bytesPerSecond?: number } }
  | { phase: "paused"; keptBytes: number }
  | { phase: "measuring"; automatic: boolean }
  | { phase: "error"; message: string };

export interface LocalModelSnapshot {
  revision: number;
  hardware?: HardwareProfile;
  ollamaError?: string | undefined;
  installed: Record<string, { name: string; measurement?: LocalModelSpeedMeasurement }>;
  activity: Record<string, LocalModelActivity>;
}
