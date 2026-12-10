import { pairingQrDataUrl } from "@openadminos/connector-whatsapp-web";
import {
  machineFailureCopy, type MachinePoolModel, type MachinePoolStatus, type MachineRecord, type MachinesBridge,
} from "@openadminos/agent-sdk";

const GIB = 1024 ** 3;
const address = "192.0.2.10";
const appVersion = "0.8.1";
const llamaBuild = "b13146";
const model: MachinePoolModel = { name: "example-32b-q4.gguf", path: "example-32b-q4.gguf", sizeBytes: 19 * GIB, layers: 64 };
const idle: MachinePoolStatus = { state: "stopped", preview: true, machineIds: [], machineNames: [], warnings: [] };
const hardware = (memory: number) => ({ totalMemoryBytes: memory * GIB, unifiedMemory: true, gpus: [] });

export function createMachinesCapture() {
  const timestamp = new Date();
  const workers: MachineRecord[] = ["studio-pc", "mac-mini"].map((name, index) => ({
    id: `00000000-0000-4000-8000-00000000000${index + 1}`,
    name, host: `192.0.2.${11 + index}`, port: 8093, certificateFingerprint: "0".repeat(64),
    role: "worker", status: "online", pairedAt: timestamp.toISOString(), lastSeen: timestamp.toISOString(),
    rttMs: index ? 1.8 : 0.6,
    hello: { name, os: index ? "macOS" : "Windows", appVersion, llamaBuild, hardware: hardware(index ? 24 : 32), readyServers: ["ollama"], wifi: index === 1 },
  }));
  let sharing = false;
  let paired = false;
  let dropped = false;
  let pool = idle;
  const getMachinesStatus: MachinesBridge["getMachinesStatus"] = async () => ({
    appVersion, llamaBuild, hardware: hardware(24), sharing, sharingAllowed: true,
    host: sharing ? address : null, port: sharing ? 8093 : null,
    machines: !paired ? [] : workers.map((worker, index) =>
      index || !dropped ? worker : { ...worker, status: "offline", rttMs: undefined }),
  });
  return {
    getMachinesStatus,
    listMachineAddresses: () => [{ name: "Ethernet", address, family: "IPv4" }],
    pickMachinePoolModel: () => model,
    enableMachineSharing: () => { sharing = true; return getMachinesStatus(); },
    disableMachineSharing: () => { sharing = false; return getMachinesStatus(); },
    createMachinePairingToken: async () => {
      // Intentionally invalid. A capture must never contain a usable pairing credential.
      const token = `oaos-node:1:${address}:8093:${"0".repeat(64)}:sample-pairing-token`;
      return { token, expiresAt: new Date(Date.now() + 600_000).toISOString(), qrDataUrl: await pairingQrDataUrl(token) };
    },
    showWorkers: () => { sharing = false; paired = true; },
    startMachinePool: () => {
      dropped = false;
      return (pool = {
        state: "running", preview: true, model: "example-32b-q4",
        machineIds: workers.map(worker => worker.id), machineNames: workers.map(worker => worker.name),
        warnings: ["mac-mini is on Wi-Fi. Connect it by cable if the split model is slow or drops."],
      });
    },
    stopMachinePool: () => (pool = idle),
    getMachinePoolStatus: () => pool,
    dropWorker: () => {
      dropped = true;
      pool = { ...pool, state: "error", error: machineFailureCopy({ kind: "offline", name: "studio-pc" }) };
    },
  };
}
