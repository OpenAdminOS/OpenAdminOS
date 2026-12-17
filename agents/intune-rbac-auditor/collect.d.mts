import type { CoverageGap } from "./access.mjs";

export function collectEvidence(
  request: (input: { method: "GET"; path: string; query?: Record<string, string> },
    scopes: string[], optional?: boolean) => Promise<unknown>,
  settings?: Record<string, unknown>,
  options?: { now?: number; cached?: Record<string, unknown[]> },
): Promise<Record<string, unknown> & { coverageGaps: CoverageGap[] }>;
export const SOURCES: Record<string, [string, string[], Record<string, string>?, boolean?]>;
