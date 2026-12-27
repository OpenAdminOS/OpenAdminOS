export type MachineRole = "coordinator" | "worker";
export type MachineStatus = "online" | "offline";
export type MachineModelServer = "ollama" | "lm-studio" | "lemonade";

// TODO(ugur): after PR #325 merges, replace MachineHardware with HardwareProfile
// and use assessModelFit and modelMemoryBudgets for fit and usable memory.
export interface MachineHardware {
  totalMemoryBytes: number;
  unifiedMemory: boolean;
  gpus: { name: string; vramBytes: number }[];
}

export interface MachineHello {
  name: string;
  os: string;
  appVersion: string;
  llamaBuild: string | null;
  hardware: MachineHardware;
  readyServers: MachineModelServer[];
  wifi?: boolean;
}

export interface MachineRecord {
  id: string;
  name: string;
  host: string;
  port: number;
  certificateFingerprint: string;
  role: MachineRole;
  pairedAt: string;
  lastSeen: string | null;
  status: MachineStatus;
  hello?: MachineHello;
  rttMs?: number;
  error?: string;
}

export type MachineFailure =
  | { kind: "offline"; name: string }
  | { kind: "version"; name: string; local: string; remote: string; component: "OpenAdminOS" | "llama.cpp" }
  | { kind: "latency"; name: string; rttMs: number }
  | { kind: "capacity"; requiredGb: number; usableGb: number }
  | { kind: "token-expired" }
  | { kind: "certificate"; name: string }
  | { kind: "server"; name: string; server: MachineModelServer };

export interface MachineSharingInput {
  /** Local interface address or a hostname resolving to that interface. */
  host: string;
}

export interface MachinePairingToken {
  token: string;
  expiresAt: string;
}

export interface MachinesStatus {
  sharing: boolean;
  sharingAllowed: boolean;
  host: string | null;
  port: number | null;
  hardware: MachineHardware;
  machines: MachineRecord[];
  error?: string;
}

export interface MachineNetworkAddress {
  name: string;
  address: string;
  family: "IPv4" | "IPv6";
}

export interface MachinePoolModel {
  path: string;
  name: string;
  sizeBytes: number;
  layers: number | null;
}

export interface MachinesBridge {
  listMachines(): Promise<MachineRecord[]>;
  getMachinesStatus(): Promise<MachinesStatus & Pick<MachineHello, "appVersion" | "llamaBuild">>;
  listMachineAddresses(): Promise<MachineNetworkAddress[]>;
  pickMachinePoolModel(): Promise<MachinePoolModel | null>;
  enableMachineSharing(input: MachineSharingInput): Promise<MachinesStatus>;
  disableMachineSharing(): Promise<MachinesStatus>;
  createMachinePairingToken(): Promise<MachinePairingToken & { qrDataUrl: string }>;
  addMachineFromToken(token: string): Promise<MachineRecord>;
  removeMachine(id: string): Promise<MachinesStatus>;
  startMachinePool(input: StartMachinePoolInput): Promise<MachinePoolStatus>;
  stopMachinePool(): Promise<MachinePoolStatus>;
  getMachinePoolStatus(): Promise<MachinePoolStatus>;
}

export interface StartMachinePoolInput {
  modelPath: string;
  machineIds: string[];
}

export interface MachinePoolStatus {
  state: "stopped" | "starting" | "running" | "error";
  preview: true;
  model?: string;
  machineIds: string[];
  machineNames: string[];
  warnings: string[];
  error?: string;
}

export const MACHINE_OS_RESERVE_BYTES = 2 * 1024 ** 3;
export const MACHINE_SPLIT_RTT_MS = 5;
export const MACHINE_SHARING_BLOCKED = "Your organization's policy blocks sharing this machine. Ask IT to change the policy before turning on sharing.";

export function usableMachineMemory(hardware: MachineHardware, reserveBytes = MACHINE_OS_RESERVE_BYTES): number {
  const systemMemory = Math.max(0, hardware.totalMemoryBytes - reserveBytes);
  if (hardware.unifiedMemory) return systemMemory;
  return systemMemory + hardware.gpus.reduce((sum, gpu) => sum + gpu.vramBytes, 0);
}

export function pooledMachineCapacity(nodes: readonly MachineHardware[], reserveBytes = MACHINE_OS_RESERVE_BYTES): number {
  return nodes.reduce((sum, node) => sum + usableMachineMemory(node, reserveBytes), 0);
}

/** llama.cpp picks a device for each layer using cumulative normalized split weights. */
export function previewMachineLayerSplit(layers: number, freeBytes: readonly number[]): number[] {
  const total = freeBytes.reduce((sum, bytes) => sum + bytes, 0);
  let cumulative = 0;
  let previousBoundary = 0;
  return freeBytes.map(bytes => {
    cumulative += bytes;
    const boundary = total > 0 ? Math.ceil(cumulative * layers / total) : 0;
    const count = boundary - previousBoundary;
    previousBoundary = boundary;
    return count;
  });
}

export function machineSplitLink(name: string, rttMs: number, wifi: boolean): {
  failure?: MachineFailure;
  warning?: string;
} {
  if (!Number.isFinite(rttMs) || rttMs < 0) return { failure: { kind: "offline", name } };
  if (rttMs >= MACHINE_SPLIT_RTT_MS) return { failure: { kind: "latency", name, rttMs } };
  return wifi ? { warning: "This machine is on Wi-Fi. Connect it by cable if the split model is slow or drops." } : {};
}

export function machineSplitVersion(
  local: Pick<MachineHello, "appVersion" | "llamaBuild">,
  remote: Pick<MachineHello, "appVersion" | "llamaBuild" | "name">,
): MachineFailure | undefined {
  if (local.appVersion !== remote.appVersion) {
    return { kind: "version", name: remote.name, local: local.appVersion, remote: remote.appVersion, component: "OpenAdminOS" };
  }
  if (!local.llamaBuild || local.llamaBuild !== remote.llamaBuild) {
    return { kind: "version", name: remote.name, local: local.llamaBuild ?? "no build", remote: remote.llamaBuild ?? "no build", component: "llama.cpp" };
  }
  return undefined;
}

export function machinePoolWorkerBlock(
  local: Pick<MachineHello, "appVersion" | "llamaBuild">,
  worker: MachineRecord,
): string | undefined {
  const { hello, rttMs, name } = worker;
  if (worker.role !== "worker" || worker.status !== "online" || !hello || rttMs === undefined) {
    return `${name} is unavailable for the pool. Check that the selected machines are paired, awake and sharing, then try again.`;
  }
  const failure = machineSplitVersion(local, hello) ?? machineSplitLink(name, rttMs, hello.wifi === true).failure;
  return failure && machineFailureCopy(failure);
}

export function machineFailureCopy(failure: MachineFailure): string {
  switch (failure.kind) {
    case "offline":
      return `${failure.name} stopped responding, so the pooled model was stopped. Start it again with the remaining machines, or check that ${failure.name} is awake and on the network.`;
    case "version":
      return `${failure.name} runs ${failure.component} ${failure.remote} and this machine runs ${failure.local}. Update OpenAdminOS on ${failure.name}, then try again.`;
    case "latency":
      return `The link to ${failure.name} takes ${Number(failure.rttMs.toFixed(2))} ms per round trip. A split model needs under 5 ms. Connect it by cable or on the same network, or use a model that fits on one machine.`;
    case "capacity":
      return `This model needs about ${failure.requiredGb} GB and the pool has ${failure.usableGb} GB usable. Add a machine or pick a smaller quantization.`;
    case "token-expired":
      return "This pairing token expired or was already used. On the other machine, select Share this machine again to get a new token.";
    case "certificate":
      return `${failure.name} presented a different identity than when it was paired. If you reinstalled OpenAdminOS there, remove it and pair it again.`;
    case "server":
      if (failure.server === "ollama") return `Ollama isn't running on ${failure.name}. Start it there with \`ollama serve\`, then try again.`;
      return `${failure.server === "lm-studio" ? "LM Studio" : "Lemonade"} isn't running on ${failure.name}. Start its local server there, then try again.`;
  }
}
