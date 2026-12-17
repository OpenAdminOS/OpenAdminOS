import assert from "node:assert/strict";
import { test } from "node:test";
import { MODEL_GIB } from "@openadminos/agent-sdk";
import { createHardwareProbe, probeHardware, type HardwareProbeInputs } from "./hardware-probe.js";

const base = {
  cpuName: () => "Fixture CPU",
  totalMemory: () => 32 * MODEL_GIB,
  availableDisk: async () => 200e9,
  home: "/home",
  modelDir: "/models",
};

function commands(values: Record<string, string>): NonNullable<HardwareProbeInputs["run"]> {
  return async (command, args) => {
    const value = values[[command, ...args].join(" ")] ?? values[command];
    if (value === undefined) throw Object.assign(new Error("Command missing"), { code: "ENOENT" });
    return value;
  };
}

test("detects Apple Silicon under Rosetta and distinguishes M5 and binned Max bandwidth", async () => {
  const mac = {
    ...base, platform: "darwin" as const, arch: "x64",
  };
  const readings = { "sysctl -n hw.optional.arm64": "1", "sysctl -n hw.memsize": String(24 * MODEL_GIB) };
  const apple = await probeHardware({ ...mac, run: commands({
    ...readings, "sysctl -n machdep.cpu.brand_string": "Apple M5",
    "system_profiler SPHardwareDataType -json": '{"SPHardwareDataType":[{"machine_name":"MacBook Pro"}]}',
    "system_profiler SPDisplaysDataType -json": '{"SPDisplaysDataType":[{"sppci_cores":"10"}]}',
  }) });
  assert.equal(apple.gpu.kind, "unified");
  assert.equal(apple.gpu.cores?.value, 10);
  assert.equal(apple.ramBytes.value, 24 * MODEL_GIB);
  assert.equal(apple.gpu.bandwidthGBps.value, 170);
  assert.match(apple.gpu.bandwidthGBps.source, /apple.com/);
  const max = await probeHardware({ ...mac, run: commands({
    ...readings, "sysctl -n machdep.cpu.brand_string": "Apple M3 Max",
    system_profiler: '{"SPDisplaysDataType":[{"sppci_cores":"30 cores"}]}',
  }) });
  assert.equal(max.gpu.bandwidthGBps.value, 300);
});

test("reads NVIDIA VRAM and Windows DIMMs, including a single-DIMM CPU-only machine", async () => {
  const windows = { ...base, platform: "win32" as const };
  const desktop = await probeHardware({ ...windows, run: commands({
    "nvidia-smi": "NVIDIA GeForce RTX 4090, 24564\r\nNVIDIA GeForce RTX 4060, 8192",
    "powershell.exe": '[{"ConfiguredClockSpeed":5200},{"ConfiguredClockSpeed":5600}]',
  }) });
  assert.equal(desktop.gpu.kind, "discrete");
  assert.equal(desktop.gpu.memoryBytes.value, 24564 * 1024 ** 2);
  assert.equal(desktop.gpu.bandwidthGBps.value, 1008);
  assert.equal(desktop.ramBandwidthGBps.value, 83.2);
  const cpu = await probeHardware({ ...windows, run: commands({ "powershell.exe": '{"ConfiguredClockSpeed":3200}' }) });
  assert.equal(cpu.gpu.kind, "unknown");
  assert.equal(cpu.ramBandwidthGBps.value, 25.6);
  assert.match(cpu.gpu.memoryBytes.source, /nvidia-smi was unavailable/);
});

test("Linux falls back to the home volume and caches the probe until measured again", async () => {
  let statCalls = 0;
  const read = createHardwareProbe({
    ...base, platform: "linux", meminfo: async () => "MemTotal:       32000000 kB", run: commands({
      "nvidia-smi": "NVIDIA GeForce RTX 5090, 32600",
    }),
    availableDisk: async (path) => {
      statCalls++;
      if (path === "/models") throw Object.assign(new Error(), { code: "ENOENT" });
      return 123e9;
    },
  });
  const profile = await read();
  assert.equal(profile.ramBytes.value, 32000000 * 1024);
  assert.equal(profile.gpu.bandwidthGBps.value, 1792);
  assert.equal(profile.ramBandwidthGBps.value, undefined);
  assert.equal(profile.freeDiskBytes.value, 123e9);
  assert.match(profile.freeDiskBytes.source, /Home volume fallback/);
  assert.equal(await read(), profile);
  await read(true);
  assert.equal(statCalls, 4);
});

test("Windows RAM bandwidth allows a slow PowerShell cold start", async () => {
  const coldStartMs = 4_000;
  const profile = await probeHardware({
    ...base, platform: "win32",
    run: async (file, _args, timeout = 2_500) => {
      if (file !== "powershell.exe") {
        assert.equal(timeout, 2_500);
        return "NVIDIA GeForce RTX 4090, 24564";
      }
      if (coldStartMs > timeout) throw Object.assign(new Error(), { killed: true });
      assert.equal(timeout, 10_000);
      return '[{"ConfiguredClockSpeed":5600},{"ConfiguredClockSpeed":5600}]';
    },
  });
  assert.equal(profile.gpu.kind, "discrete");
  assert.equal(profile.ramBandwidthGBps.value, 89.6);
});

for (const failure of [{ killed: true }, { signal: "SIGTERM" }, { code: "ETIMEDOUT" }]) {
  test(`Windows RAM bandwidth reports a PowerShell timeout with ${Object.keys(failure)[0]}`, async () => {
    const profile = await probeHardware({
      ...base, platform: "win32",
      run: async (file) => {
        if (file === "powershell.exe") throw Object.assign(new Error(), failure);
        return "";
      },
    });
    assert.equal(profile.ramBandwidthGBps.value, undefined);
    assert.match(profile.ramBandwidthGBps.source, /timed out/);
  });
}

test("timeout and malformed command output give sourced unknown readings", async () => {
  const profile = await probeHardware({
    ...base, platform: "win32",
    run: async (file) => {
      if (file === "powershell.exe") return "unparseable";
      throw Object.assign(new Error(), { killed: true });
    },
    availableDisk: async () => { throw new Error("Cannot read disk."); },
  });
  assert.equal(profile.gpu.kind, "unknown");
  assert.match(profile.gpu.bandwidthGBps.source, /timed out/);
  assert.equal(profile.ramBandwidthGBps.value, undefined);
  assert.match(profile.ramBandwidthGBps.source, /did not return a usable reading/);
  assert.equal(profile.freeDiskBytes.value, undefined);
});
