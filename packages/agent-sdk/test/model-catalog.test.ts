import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assessModelFit, bandwidthSpeed, catalogQuantRef, localModelCatalog, modelKvBytes, modelMemoryBudgets,
  modelMemoryBytes, recommendLocalModels, MODEL_GB, MODEL_GIB, MODEL_MIN_CONTEXT, MODEL_RECOMMENDED_CONTEXT,
  type CatalogModel, type ModelQuant,
} from "../src/model-catalog.js";
import type { HardwareProfile } from "../src/hardware-profile.js";

const reading = (value: number) => ({ value, source: "Fixture" });
const profile: HardwareProfile = {
  cpu: { value: "Apple M5", source: "Fixture" },
  ramBytes: reading(24 * MODEL_GIB),
  freeDiskBytes: reading(250 * MODEL_GB),
  ramBandwidthGBps: reading(170),
  gpu: { kind: "unified", memoryBytes: reading(24 * MODEL_GIB), bandwidthGBps: reading(170) },
};
const openAdmin = localModelCatalog[0]!;
const qwen = localModelCatalog[1]!;
const q4 = qwen.quants[0]!;
const close = (actual: number | undefined, expected: number) => assert.ok(actual !== undefined && Math.abs(actual - expected) < 0.001, String(actual));

test("computes model memory and split attention at the two context targets", () => {
  assert.equal(modelKvBytes(qwen, MODEL_RECOMMENDED_CONTEXT), 4_831_838_208);
  close(modelMemoryBytes(qwen, q4, MODEL_RECOMMENDED_CONTEXT), 8_183_651_529.6);
  const gpt = localModelCatalog.find((model) => model.id === "gpt-oss:20b")!;
  assert.equal(modelKvBytes(gpt, MODEL_MIN_CONTEXT), 405_798_912);
  assert.equal(modelKvBytes(gpt, 64), 3_145_728);
});

test("uses the unified-memory working set and discrete GPU and RAM reserves", () => {
  close(modelMemoryBudgets(profile).gpu, 24 * MODEL_GIB * 0.67 - 2 * MODEL_GB);
  close(modelMemoryBudgets({ ...profile, ramBytes: reading(36 * MODEL_GIB) }).gpu, 36 * MODEL_GIB * 0.67 - 2 * MODEL_GB);
  close(modelMemoryBudgets({ ...profile, ramBytes: reading(48 * MODEL_GIB) }).gpu, 48 * MODEL_GIB * 0.75 - 2 * MODEL_GB);
  assert.deepEqual(modelMemoryBudgets({ ...profile, gpu: { ...profile.gpu, kind: "discrete", memoryBytes: reading(12 * MODEL_GB) } }),
    { gpu: 11.2 * MODEL_GB, spill: 24 * MODEL_GIB - 6 * MODEL_GB });
});

test("distinguishes context, memory, disk, speed and CPU offload constraints", () => {
  const tooSmall = assessModelFit({ ...qwen, maxContext: 4096 }, q4, profile);
  assert.equal(tooSmall.rating, "no");
  assert.deepEqual(tooSmall.reasons, ["context-too-small"]);
  assert.deepEqual(assessModelFit(qwen, q4, { ...profile, freeDiskBytes: reading(1) }).reasons, ["disk"]);
  assert.equal(assessModelFit(qwen, q4, { ...profile, freeDiskBytes: reading(1) }, true).rating, "well");
  assert.deepEqual(assessModelFit(qwen, q4, { ...profile, ramBytes: reading(4 * MODEL_GIB) }).reasons, ["memory"]);
  const tight = { ...profile, ramBytes: reading(14 * MODEL_GIB) };
  assert.ok(assessModelFit(qwen, q4, tight).reasons.includes("16k"));
  const offload: HardwareProfile = { ...profile, gpu: { ...profile.gpu, kind: "discrete", memoryBytes: reading(4 * MODEL_GB) } };
  assert.ok(assessModelFit(qwen, q4, offload).reasons.includes("offload"));
  assert.ok(assessModelFit(qwen, q4, { ...profile, gpu: { ...profile.gpu, bandwidthGBps: reading(15) } }).reasons.includes("slow"));
  const unknown = assessModelFit(qwen, q4, { ...profile, gpu: { ...profile.gpu, bandwidthGBps: { source: "Unknown" } } });
  assert.equal(unknown.rating, "tight");
  assert.ok(unknown.reasons.includes("speed-unknown"));
  assert.equal(unknown.speed, undefined);
});

test("reports model context limits without lowering the fit rating", () => {
  const pinned = assessModelFit(openAdmin, openAdmin.quants[0]!, profile);
  assert.equal(pinned.rating, "well");
  assert.equal(pinned.contextLimit, MODEL_MIN_CONTEXT);
  assert.deepEqual(pinned.reasons, []);

  const limited = assessModelFit({ ...qwen, maxContext: 24_576 }, q4, profile);
  assert.equal(limited.rating, "well");
  assert.equal(limited.contextLimit, 24_576);
  assert.deepEqual(limited.reasons, []);
});

test("uses measured decode speed in place of a fast, slow, or unknown estimate", () => {
  const slowMeasurement = assessModelFit(qwen, q4, profile, true, "ollama", 7.9);
  assert.equal(slowMeasurement.rating, "tight");
  assert.deepEqual(slowMeasurement.reasons, ["measured-slow"]);

  for (const bandwidthGBps of [reading(15), { source: "Unknown" }]) {
    const hardware: HardwareProfile = { ...profile, gpu: { ...profile.gpu, bandwidthGBps } };
    const fastMeasurement = assessModelFit(qwen, q4, hardware, true, "ollama", 8);
    assert.equal(fastMeasurement.rating, "well");
    assert.deepEqual(fastMeasurement.reasons, []);
  }
});

test("estimates dense, MoE, mixed GPU/CPU and CPU-only generation", () => {
  const dense = bandwidthSpeed(21.1 * MODEL_GB, 1, reading(1008), { source: "Unknown" })!;
  close(dense.tps, 33.440758);
  close(dense.low, 28.663507);
  close(dense.high, 38.218009);
  const split = bandwidthSpeed(20 * MODEL_GB, 0.75, reading(300), reading(100))!;
  close(split.tps, 1 / (15 / (300 * 0.7) + 5 / (100 * 0.5)));
  close(bandwidthSpeed(20 * MODEL_GB, 0, { source: "Unknown" }, reading(120))?.tps, 3);
  assert.equal(bandwidthSpeed(20 * MODEL_GB, 0.75, reading(300), { source: "Unknown" }), undefined);
  const gpt = localModelCatalog.find((model) => model.id === "gpt-oss:20b")!;
  const speed = assessModelFit(gpt, gpt.quants[0]!, { ...profile, ramBytes: reading(48 * MODEL_GIB) }).speed;
  assert.ok(speed?.rough);
  close(speed?.tps, 0.7 * 170 / ((gpt.quants[0]!.bytes * 3.6 / 20.9 + modelKvBytes(gpt, MODEL_MIN_CONTEXT)) / MODEL_GB));
});

test("picks the largest well-fitting quant and ranks evaluation, native tooling and context before catalog order", () => {
  const lightweight: ModelQuant = { ...q4, bytes: 1e9 };
  const entry = (id: string, nativeTemplate: boolean, bytes: number): CatalogModel => ({
    ...qwen, id, quants: [{ ...lightweight, bytes }], toolCalling: { nativeTemplate },
  });
  const strict = [
    entry("no-tools", false, 1e9), { ...entry("short", true, 1e9), maxContext: MODEL_MIN_CONTEXT },
    entry("slower", true, 4e9), entry("faster", true, 3e9), openAdmin,
  ];
  const result = recommendLocalModels(profile, new Set(), strict);
  assert.deepEqual(result.map(({ model }) => model.id), [openAdmin.id, "slower", "faster"]);
  assert.equal(result[0]!.fit.rating, "well");
  assert.equal(result[0]!.fit.contextLimit, MODEL_MIN_CONTEXT);
  const recommended = recommendLocalModels(profile);
  assert.equal(recommended.find(({ model }) => model.id === qwen.id)?.quant.name, "Q8_0");
  assert.deepEqual(recommended.map(({ model }) => model.id), [openAdmin.id, "qwen3:4b", "qwen3:8b"]);
});

test("LM Studio keeps a runnable benchmarked model alongside better-fitting alternatives", () => {
  const hardware = (ram: number, bandwidth: number, vram?: number): HardwareProfile => ({
    ...profile,
    appleSilicon: !vram,
    ramBytes: reading(ram * MODEL_GIB),
    ramBandwidthGBps: reading(vram ? 80 : bandwidth),
    gpu: {
      kind: vram ? "discrete" : "unified",
      memoryBytes: reading((vram ?? ram) * MODEL_GIB),
      bandwidthGBps: reading(bandwidth),
    },
  });
  for (const device of [hardware(32, 504, 12), hardware(16, 120), hardware(32, 80)]) {
    const recommended = recommendLocalModels(device, new Set(), localModelCatalog, "lm-studio");
    assert.equal(recommended.length, 3);
    assert.equal(recommended[0]?.fit.rating, "well");
    assert.ok(recommended.some(entry => entry.model.id === openAdmin.id && entry.fit.rating === "tight"));
  }
  const tooSmall = recommendLocalModels(hardware(12, 120), new Set(), localModelCatalog, "lm-studio");
  assert.ok(tooSmall.length > 0 && !tooSmall.some(entry => entry.model.id === openAdmin.id));
});

test("catalog entries have unique refs, verified source URLs and at least one four-bit-or-better quant", () => {
  for (const runtime of ["ollama", "lm-studio"] as const) {
    const refs = localModelCatalog.flatMap(({ quants }) => quants.flatMap(quant => catalogQuantRef(quant, runtime) ?? []));
    assert.equal(new Set(refs).size, refs.length);
  }
  assert.equal(localModelCatalog.filter((model) => model.toolCalling.evalPassRate !== undefined).length, 1);
  for (const model of localModelCatalog) {
    assert.ok(model.sources.length >= 2 && model.sources.every((url) => new URL(url).protocol === "https:"));
    assert.ok(model.quants.some((q) => ["Q4_K_M", "MXFP4", "Q8_0"].includes(q.name)));
    for (const quant of model.quants) {
      if (quant.ollama) assert.match(quant.manifestDigest ?? "", /^[a-f0-9]{64}$/);
      assert.ok(quant.downloadBytes >= quant.bytes && quant.bytes > 1e9);
    }
    const layers = model.slidingWindow?.layers ?? [];
    assert.equal(new Set(layers).size, layers.length);
    assert.ok(layers.every((layer) => layer >= 0 && layer < model.nLayers));
  }
});


test("LM Studio offers MLX only on Apple Silicon and keeps Ollama recommendations on GGUF", () => {
  const apple = { ...profile, appleSilicon: true };
  for (const [hardware, runtime, format] of [
    [apple, "lm-studio", "mlx"], [profile, "lm-studio", "gguf"], [apple, "ollama", "gguf"],
  ] as const) {
    const [recommendation] = recommendLocalModels(hardware, new Set(), [qwen], runtime);
    assert.ok(recommendation);
    assert.equal(recommendation.quant.format ?? "gguf", format);
  }
});
