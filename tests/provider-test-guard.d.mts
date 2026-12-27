import type { ChildProcess } from "node:child_process";

export const createDirectHttpFixture: typeof import("node:http").createServer;
export const fetchWithoutNetwork: typeof fetch;
export function assertProviderTestGuardActive(): void;
export function allowPowerShellIsolation(): void;
export function allowSandboxPairing(): void;
export function registerProviderFixtureDirectory(directory: string): void;
export function waitForProviderFixtureSpawn(executable: string): Promise<ChildProcess>;
export function stubLoopbackConnectionRefused(): void;
export function allowLiveMcpOrigin(endpoint: string): void;
export function installProviderTestGuard(): void;
