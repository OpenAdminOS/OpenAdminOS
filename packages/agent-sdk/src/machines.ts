export type MachineRole = "coordinator" | "worker";
export type MachineStatus = "online" | "offline";
export type MachineModelServer = "ollama" | "lm-studio" | "lemonade";

// TODO(ugur): replace with the local model explorer's HardwareProfile once it lands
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

export interface MachinesBridge {
  listMachines(): Promise<MachineRecord[]>;
  getMachinesStatus(): Promise<MachinesStatus>;
  enableMachineSharing(input: MachineSharingInput): Promise<MachinesStatus>;
  disableMachineSharing(): Promise<MachinesStatus>;
  createMachinePairingToken(): Promise<MachinePairingToken>;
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
