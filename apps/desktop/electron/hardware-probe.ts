import { execFile } from "node:child_process";
import { readFile, statfs } from "node:fs/promises";
import { cpus, homedir, totalmem } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { appleMemoryBandwidth, nvidiaMemoryBandwidth, type HardwareProfile, type HardwareReading } from "@openadminos/agent-sdk";

type Command = (file: string, args: string[], timeout?: number) => Promise<string>;
const exec = promisify(execFile);
const runCommand: Command = async (file, args, timeout = 2_500) =>
  (await exec(file, args, { timeout, windowsHide: true, maxBuffer: 256 * 1024 })).stdout.trim();

export interface HardwareProbeInputs {
  platform?: NodeJS.Platform;
  arch?: string;
  run?: Command;
  cpuName?: () => string | undefined;
  totalMemory?: () => number;
  meminfo?: () => Promise<string>;
  availableDisk?: (path: string) => Promise<number>;
  modelDir?: string;
  home?: string;
}

const unknownGpu = (source: string): HardwareProfile["gpu"] => ({
  kind: "unknown", memoryBytes: { source }, bandwidthGBps: { source },
});

async function read<T>(source: string, input: () => T | Promise<T | undefined> | undefined): Promise<HardwareReading<T>> {
  try {
    const value = await input();
    if (value !== undefined) return { value, source };
  } catch (error) {
    const failure = error as NodeJS.ErrnoException & { killed?: boolean; signal?: string } | undefined;
    if (failure?.code === "ENOENT") return { source: `${source} was unavailable.` };
    if (failure?.code === "ETIMEDOUT" || failure?.killed || failure?.signal === "SIGTERM") {
      return { source: `${source} timed out.` };
    }
  }
  return { source: `${source} did not return a usable reading.` };
}

function positive(value: unknown): number | undefined {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : undefined;
}

function appleGpuCores(text: string): number | undefined {
  const displays = JSON.parse(text).SPDisplaysDataType;
  if (!Array.isArray(displays)) return undefined;
  for (const display of displays) {
    const raw: unknown = display.sppci_cores ?? display.spdisplays_cores;
    const cores = positive(typeof raw === "string" ? /^(\d+)\b/.exec(raw.trim())?.[1] : raw);
    if (cores) return cores;
  }
  return undefined;
}

function nvidiaGpu(text: string) {
  return text.split(/\r?\n/).flatMap((line) => {
    const row = /^(.+),\s*(\d+)\s*$/.exec(line);
    if (!row?.[1] || !positive(row[2])) return [];
    return [{ name: row[1].trim(), bytes: Number(row[2]) * 1024 ** 2 }];
  }).sort((a, b) => b.bytes - a.bytes)[0];
}

function windowsRamBandwidth(text: string): number | undefined {
  const devices: unknown = JSON.parse(text);
  const modules = Array.isArray(devices) ? devices : [devices];
  const speeds = modules.map((module) => positive(module?.ConfiguredClockSpeed));
  if (!speeds.length || speeds.some((speed) => speed === undefined)) return undefined;
  return Math.min(...speeds as number[]) * 8 * Math.min(modules.length, 2) / 1000;
}

async function freeDisk(inputs: HardwareProbeInputs, lmStudio = false): Promise<HardwareReading<number>> {
  const home = inputs.home ?? homedir();
  const dir = inputs.modelDir ?? (lmStudio ? join(home, ".lmstudio", "models") : process.env.OLLAMA_MODELS || join(home, ".ollama", "models"));
  const available = inputs.availableDisk ?? (async (path) => {
    const { bavail, bsize } = await statfs(path);
    return bavail * bsize;
  });
  const result = await read(`Filesystem free space (statfs) on the ${lmStudio ? "LM Studio" : "Ollama"} models volume`, () => available(dir));
  if (result.value !== undefined) return result;
  return read(`${result.source} Home volume fallback (statfs)`, () => available(home));
}

export async function probeHardware(inputs: HardwareProbeInputs = {}): Promise<HardwareProfile> {
  const platform = inputs.platform ?? process.platform;
  const run = inputs.run ?? runCommand;
  const disk = freeDisk(inputs);
  const osCpu = () => (inputs.cpuName ?? (() => cpus()[0]?.model))()?.trim() || undefined;
  const osRam = () => positive((inputs.totalMemory ?? totalmem)());
  let gpu = unknownGpu("GPU memory is unknown on this hardware.");
  let cpu = await read("OS CPU details", osCpu);
  let ramBytes = await read("OS total memory", osRam);
  let appleSilicon = false;
  let ramBandwidthGBps: HardwareReading<number> = { source: "RAM transfer rate is unknown. A dual-channel assumption alone cannot determine bandwidth." };
  if (platform === "darwin") {
    const [arm, brand, memory] = await Promise.all([
      read("sysctl hw.optional.arm64", () => run("sysctl", ["-n", "hw.optional.arm64"])),
      read("sysctl machdep.cpu.brand_string", async () => (await run("sysctl", ["-n", "machdep.cpu.brand_string"])).trim() || undefined),
      read("sysctl hw.memsize", async () => positive(await run("sysctl", ["-n", "hw.memsize"]))),
    ]);
    if (brand.value) cpu = brand;
    else cpu = { ...cpu, source: `${brand.source} OS CPU details fallback` };
    if (memory.value) ramBytes = memory;
    else ramBytes = { ...ramBytes, source: `${memory.source} OS total memory fallback` };
    if (arm.value?.trim() === "1" || (inputs.arch ?? process.arch) === "arm64") {
      appleSilicon = true;
      const [cores, product] = await Promise.all([
        read("system_profiler SPDisplaysDataType", async () =>
          appleGpuCores(await run("system_profiler", ["SPDisplaysDataType", "-json"]))),
        cpu.value === "Apple M5" ? read("system_profiler SPHardwareDataType", async () => {
          const info = JSON.parse(await run("system_profiler", ["SPHardwareDataType", "-json"]));
          const name: unknown = info.SPHardwareDataType?.[0]?.machine_name;
          return typeof name === "string" ? name : undefined;
        }) : undefined,
      ]);
      const bandwidthGBps = appleMemoryBandwidth(cpu.value, cores.value, ramBytes.value, product?.value);
      ramBandwidthGBps = bandwidthGBps;
      gpu = { kind: "unified", cores, memoryBytes: ramBytes, bandwidthGBps, ...(cpu.value ? { name: cpu.value } : {}) };
    }
  } else if (platform === "linux" || platform === "win32") {
    const [nvidia, memory, bandwidth] = await Promise.all([
      read("nvidia-smi", async () => nvidiaGpu(await run("nvidia-smi", [
        "--query-gpu=name,memory.total", "--format=csv,noheader,nounits",
      ]))),
      platform === "linux" ? read("/proc/meminfo MemTotal", async () => {
        const meminfo = await (inputs.meminfo ?? (() => readFile("/proc/meminfo", "utf8")))();
        const kib = positive(/^MemTotal:\s+(\d+)\s+kB/m.exec(meminfo)?.[1]);
        return kib === undefined ? undefined : kib * 1024;
      }) : undefined,
      platform === "win32" ? read("Get-CimInstance Win32_PhysicalMemory (slowest configured transfer rate, up to two channels estimated)", async () =>
        windowsRamBandwidth(await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
          "Get-CimInstance Win32_PhysicalMemory | Select-Object ConfiguredClockSpeed | ConvertTo-Json -Compress"], 10_000))) : undefined,
    ]);
    if (memory) ramBytes = memory.value ? memory : { ...ramBytes, source: `${memory.source} OS total memory fallback` };
    if (bandwidth) ramBandwidthGBps = bandwidth;
    const card = nvidia.value;
    if (card) {
      gpu = {
        kind: "discrete", name: card.name, memoryBytes: { value: card.bytes, source: "nvidia-smi (largest reported GPU by VRAM)" },
        bandwidthGBps: nvidiaMemoryBandwidth(card.name, card.bytes),
      };
    } else gpu = unknownGpu(nvidia.source);
  }
  return { cpu, ramBytes, gpu, ramBandwidthGBps, freeDiskBytes: await disk, ...(appleSilicon ? { appleSilicon } : {}) };
}

export function createHardwareProbe(inputs?: HardwareProbeInputs) {
  let cached: Promise<HardwareProfile> | undefined;
  return (refresh = false) => cached = refresh || !cached ? probeHardware(inputs) : cached;
}

export const readModelHardware = createHardwareProbe();
export const readOllamaDisk = () => freeDisk({});

export const readLmStudioDisk = (inputs: HardwareProbeInputs = {}) => freeDisk(inputs, true);
