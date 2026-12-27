import type { CatalogModel, LocalModelRuntime, ModelQuant } from "./model-catalog.js";

// Weight bytes include model and projector files. Download bytes also include manifests
// and supporting blobs listed by the registry. Layer indices are zero-based.
export const localModelCatalog: readonly CatalogModel[] = [
  {
    id: "openadminos/openadmin-8b", displayName: "OpenAdmin 8B", family: "Ministral 3",
    paramsTotal: 8e9, nLayers: 34, nKvHeads: 8, headDim: 128, maxContext: 262_144,
    ollamaContextPin: 16_384,
    licence: { spdx: "Apache-2.0", osi: true }, toolCalling: { nativeTemplate: false, evalPassRate: 0.94, evalSuite: "OpenAdminOS public benchmark (100 tasks)" },
    quants: [
      { name: "Q4_K_M", bytes: 5_198_385_984, downloadBytes: 5_198_388_000, ollama: "openadminos/openadmin-8b:latest", manifestDigest: "61a73c8a94c1662232d7ca04b34beda78d80cb2ee65770e66fb131e6ceb04f07" },
      { name: "Q4_K_M", bytes: 5_198_385_984, downloadBytes: 5_198_385_984, lmStudio: { model: "https://huggingface.co/OpenAdminOS/openadmin-8b", quantization: "Q4_K_M" } },
    ],
    sources: [
      "https://ollama.com/openadminos/openadmin-8b/blobs/050f74746c39",
      "https://ollama.com/openadminos/openadmin-8b/blobs/317810153178",
      "https://huggingface.co/OpenAdminOS/openadmin-8b/tree/main",
      "https://huggingface.co/mistralai/Ministral-3-8B-Instruct-2512/raw/main/config.json",
      "https://github.com/OpenAdminOS/OpenAdminOS/blob/main/web/src/data/benchmarks/public-data.json",
      "https://registry.ollama.ai/v2/openadminos/openadmin-8b/manifests/latest",
    ],
  },
  {
    id: "qwen3:4b", displayName: "Qwen3 4B", family: "Qwen3",
    lmStudioKey: "qwen/qwen3-4b",
    paramsTotal: 4e9, nLayers: 36, nKvHeads: 8, headDim: 128, maxContext: 40_960,
    licence: { spdx: "Apache-2.0", osi: true }, toolCalling: { nativeTemplate: true },
    quants: [
      { name: "Q4_K_M", bytes: 2_620_774_592, downloadBytes: 2_620_789_119, ollama: "qwen3:4b-q4_K_M", manifestDigest: "2bfd38a7daaf4b1037efe517ccb73d1a3bbd4822cf89f1a82be1569050a114e0" },
      { name: "Q8_0", bytes: 4_368_878_272, downloadBytes: 4_368_892_797, ollama: "qwen3:4b-q8_0", manifestDigest: "6461746fd6b5a2327ba63d5cd1359af119852d82aa8c981efe948d1868a4dc20" },
      { name: "Q4_K_M", bytes: 2_497_280_704, downloadBytes: 2_497_280_704, lmStudio: { model: "https://huggingface.co/lmstudio-community/Qwen3-4B-GGUF", quantization: "Q4_K_M" } },
      { name: "Q8_0", bytes: 4_280_405_184, downloadBytes: 4_280_405_184, lmStudio: { model: "https://huggingface.co/lmstudio-community/Qwen3-4B-GGUF", quantization: "Q8_0" } },
      { name: "4-bit", format: "mlx", bytes: 2_263_022_417, downloadBytes: 2_278_970_157, lmStudio: { model: "https://huggingface.co/lmstudio-community/Qwen3-4B-MLX-4bit" } },
    ],
    sources: [
      "https://lmstudio.ai/models/qwen/qwen3-4b",
      "https://huggingface.co/lmstudio-community/Qwen3-4B-GGUF/tree/main",
      "https://huggingface.co/lmstudio-community/Qwen3-4B-MLX-4bit/tree/main",
      "https://huggingface.co/Qwen/Qwen3-4B/raw/main/config.json",
      "https://huggingface.co/Qwen/Qwen3-4B",
      "https://ollama.com/library/qwen3",
      "https://registry.ollama.ai/v2/library/qwen3/manifests/4b-q4_K_M",
      "https://registry.ollama.ai/v2/library/qwen3/manifests/4b-q8_0",
    ],
  },
  {
    id: "qwen3:8b", displayName: "Qwen3 8B", family: "Qwen3",
    lmStudioKey: "qwen/qwen3-8b",
    paramsTotal: 8.2e9, nLayers: 36, nKvHeads: 8, headDim: 128, maxContext: 40_960,
    licence: { spdx: "Apache-2.0", osi: true }, toolCalling: { nativeTemplate: true },
    quants: [
      { name: "Q4_K_M", bytes: 5_225_374_496, downloadBytes: 5_225_389_023, ollama: "qwen3:8b-q4_K_M", manifestDigest: "500a1f067a9f782620b40bee6f7b0c89e17ae61f686b92c24933e4ca4b2b8b41" },
      { name: "Q8_0", bytes: 8_851_075_872, downloadBytes: 8_851_090_397, ollama: "qwen3:8b-q8_0", manifestDigest: "e56358ca25dd14db6853a9f68a92d717aaa6f0a94250a72d1a0f3d86a9f30130" },
      { name: "Q4_K_M", bytes: 5_027_783_968, downloadBytes: 5_027_783_968, lmStudio: { model: "https://huggingface.co/lmstudio-community/Qwen3-8B-GGUF", quantization: "Q4_K_M" } },
      { name: "Q8_0", bytes: 8_709_518_624, downloadBytes: 8_709_518_624, lmStudio: { model: "https://huggingface.co/lmstudio-community/Qwen3-8B-GGUF", quantization: "Q8_0" } },
      { name: "4-bit", format: "mlx", bytes: 4_607_835_164, downloadBytes: 4_623_783_047, lmStudio: { model: "https://huggingface.co/lmstudio-community/Qwen3-8B-MLX-4bit" } },
    ],
    sources: [
      "https://lmstudio.ai/models/qwen/qwen3-8b",
      "https://huggingface.co/lmstudio-community/Qwen3-8B-GGUF/tree/main",
      "https://huggingface.co/lmstudio-community/Qwen3-8B-MLX-4bit/tree/main",
      "https://huggingface.co/Qwen/Qwen3-8B/raw/main/config.json",
      "https://huggingface.co/Qwen/Qwen3-8B",
      "https://ollama.com/library/qwen3",
      "https://registry.ollama.ai/v2/library/qwen3/manifests/8b-q4_K_M",
      "https://registry.ollama.ai/v2/library/qwen3/manifests/8b-q8_0",
    ],
  },
  {
    id: "qwen3:14b", displayName: "Qwen3 14B", family: "Qwen3",
    lmStudioKey: "qwen/qwen3-14b",
    paramsTotal: 14.8e9, nLayers: 40, nKvHeads: 8, headDim: 128, maxContext: 40_960,
    licence: { spdx: "Apache-2.0", osi: true }, toolCalling: { nativeTemplate: true },
    quants: [
      { name: "Q4_K_M", bytes: 9_276_184_896, downloadBytes: 9_276_199_424, ollama: "qwen3:14b-q4_K_M", manifestDigest: "bdbd181c33f2ed1b31c972991882db3cf4d192569092138a7d29e973cd9debe8" },
      { name: "Q8_0", bytes: 15_895_141_696, downloadBytes: 15_895_156_223, ollama: "qwen3:14b-q8_0", manifestDigest: "304bf7349c71ad37a07eec8be67212b3f05b0f243f4a6f7c98e90dd2f3009f48" },
      { name: "Q4_K_M", bytes: 9_001_753_376, downloadBytes: 9_001_753_376, lmStudio: { model: "https://huggingface.co/lmstudio-community/Qwen3-14B-GGUF", quantization: "Q4_K_M" } },
      { name: "Q8_0", bytes: 15_698_534_176, downloadBytes: 15_698_534_176, lmStudio: { model: "https://huggingface.co/lmstudio-community/Qwen3-14B-GGUF", quantization: "Q8_0" } },
      { name: "4-bit", format: "mlx", bytes: 8_307_898_514, downloadBytes: 8_323_867_277, lmStudio: { model: "https://huggingface.co/lmstudio-community/Qwen3-14B-MLX-4bit" } },
    ],
    sources: [
      "https://lmstudio.ai/models/qwen/qwen3-14b",
      "https://huggingface.co/lmstudio-community/Qwen3-14B-GGUF/tree/main",
      "https://huggingface.co/lmstudio-community/Qwen3-14B-MLX-4bit/tree/main",
      "https://huggingface.co/Qwen/Qwen3-14B/raw/main/config.json",
      "https://huggingface.co/Qwen/Qwen3-14B",
      "https://ollama.com/library/qwen3",
      "https://registry.ollama.ai/v2/library/qwen3/manifests/14b-q4_K_M",
      "https://registry.ollama.ai/v2/library/qwen3/manifests/14b-q8_0",
    ],
  },
  {
    id: "qwen3:30b-a3b", displayName: "Qwen3 30B-A3B", family: "Qwen3",
    lmStudioKey: "qwen/qwen3-30b-a3b",
    paramsTotal: 30.5e9, paramsActive: 3.3e9, nLayers: 48, nKvHeads: 4, headDim: 128, maxContext: 40_960,
    licence: { spdx: "Apache-2.0", osi: true }, toolCalling: { nativeTemplate: true },
    quants: [
      { name: "Q4_K_M", bytes: 18_622_549_504, downloadBytes: 18_622_564_039, ollama: "qwen3:30b-a3b-q4_K_M", manifestDigest: "0b28110b7a3364296d5cef609095537189fbb81547761de69fd22dd68d2166c2" },
      { name: "Q8_0", bytes: 32_531_117_568, downloadBytes: 32_531_132_101, ollama: "qwen3:30b-a3b-q8_0", manifestDigest: "a43c3bd181ce7ca7992e664c10311ddaa05c012c4ed03f34a1ede70ff8721283" },
      { name: "Q4_K_M", bytes: 18_632_183_808, downloadBytes: 18_632_183_808, lmStudio: { model: "https://huggingface.co/lmstudio-community/Qwen3-30B-A3B-GGUF", quantization: "Q4_K_M" } },
      { name: "Q8_0", bytes: 32_483_932_160, downloadBytes: 32_483_932_160, lmStudio: { model: "https://huggingface.co/lmstudio-community/Qwen3-30B-A3B-GGUF", quantization: "Q8_0" } },
      { name: "4-bit", format: "mlx", bytes: 17_174_780_538, downloadBytes: 17_190_784_164, lmStudio: { model: "https://huggingface.co/lmstudio-community/Qwen3-30B-A3B-MLX-4bit" } },
    ],
    sources: [
      "https://lmstudio.ai/models/qwen/qwen3-30b-a3b",
      "https://huggingface.co/lmstudio-community/Qwen3-30B-A3B-GGUF/tree/main",
      "https://huggingface.co/lmstudio-community/Qwen3-30B-A3B-MLX-4bit/tree/main",
      "https://huggingface.co/Qwen/Qwen3-30B-A3B/raw/main/config.json",
      "https://huggingface.co/Qwen/Qwen3-30B-A3B",
      "https://ollama.com/library/qwen3",
      "https://registry.ollama.ai/v2/library/qwen3/manifests/30b-a3b-q4_K_M",
      "https://registry.ollama.ai/v2/library/qwen3/manifests/30b-a3b-q8_0",
    ],
  },
  {
    id: "gpt-oss:20b", displayName: "gpt-oss 20B", family: "gpt-oss",
    lmStudioKey: "openai/gpt-oss-20b",
    paramsTotal: 20.9e9, paramsActive: 3.6e9, nLayers: 24, nKvHeads: 8, headDim: 64, maxContext: 131_072,
    slidingWindow: { tokens: 128, layers: Array.from({ length: 12 }, (_, i) => i * 2) },
    licence: { spdx: "Apache-2.0", osi: true }, toolCalling: { nativeTemplate: true },
    quants: [
      { name: "MXFP4", bytes: 13_793_422_816, downloadBytes: 13_793_442_617, ollama: "gpt-oss:20b", manifestDigest: "f38aa0c53da5f8c49d08c43a99df24ff53167fe68e24664a7777288e7656fdfe" },
      { name: "MXFP4", bytes: 12_109_565_632, downloadBytes: 12_109_565_632, lmStudio: { model: "https://huggingface.co/lmstudio-community/gpt-oss-20b-GGUF", quantization: "MXFP4" } },
      { name: "MXFP4/Q8", format: "mlx", bytes: 12_076_207_568, downloadBytes: 12_104_215_835, lmStudio: { model: "https://huggingface.co/mlx-community/gpt-oss-20b-MXFP4-Q8" } },
    ],
    sources: [
      "https://lmstudio.ai/models/openai/gpt-oss-20b",
      "https://huggingface.co/lmstudio-community/gpt-oss-20b-GGUF/tree/main",
      "https://huggingface.co/mlx-community/gpt-oss-20b-MXFP4-Q8/tree/main",
      "https://huggingface.co/openai/gpt-oss-20b/raw/main/config.json",
      "https://huggingface.co/openai/gpt-oss-20b",
      "https://ollama.com/library/gpt-oss:20b",
      "https://registry.ollama.ai/v2/library/gpt-oss/manifests/20b",
    ],
  },
  {
    id: "gemma3:12b", displayName: "Gemma 3 12B", family: "Gemma 3",
    lmStudioKey: "google/gemma-3-12b",
    paramsTotal: 12e9, nLayers: 48, nKvHeads: 8, headDim: 256, maxContext: 131_072,
    slidingWindow: { tokens: 1_024, layers: Array.from({ length: 48 }, (_, i) => i).filter((i) => (i + 1) % 6 !== 0) },
    licence: { spdx: "LicenseRef-Gemma", osi: false }, toolCalling: { nativeTemplate: false },
    quants: [
      { name: "Q4_K_M", bytes: 8_164_030_720, downloadBytes: 8_164_041_019, ollama: "gemma3:12b-it-q4_K_M", manifestDigest: "b92b218582c521ba287f38f1d6057dcd3c6cbff036f13cac97b5d861f5e58ec3" },
      { name: "Q8_0", bytes: 13_373_406_368, downloadBytes: 13_373_416_656, ollama: "gemma3:12b-it-q8_0", manifestDigest: "88c2e99b4a44ef8a4c855315927ae99f6ea77a06f4ec24ad2d08929f818f5f00" },
      { name: "Q4_K_M", bytes: 8_154_775_200, downloadBytes: 8_154_775_200, lmStudio: { model: "https://huggingface.co/lmstudio-community/gemma-3-12b-it-GGUF", quantization: "Q4_K_M" } },
      { name: "Q8_0", bytes: 13_364_149_920, downloadBytes: 13_364_149_920, lmStudio: { model: "https://huggingface.co/lmstudio-community/gemma-3-12b-it-GGUF", quantization: "Q8_0" } },
      { name: "4-bit", format: "mlx", bytes: 8_028_675_248, downloadBytes: 8_068_024_886, lmStudio: { model: "https://huggingface.co/mlx-community/gemma-3-12b-it-qat-4bit" } },
    ],
    sources: [
      "https://lmstudio.ai/models/google/gemma-3-12b",
      "https://huggingface.co/lmstudio-community/gemma-3-12b-it-GGUF/tree/main",
      "https://huggingface.co/mlx-community/gemma-3-12b-it-qat-4bit/tree/main",
      "https://ollama.com/library/gemma3/blobs/13576eb6dd8d",
      "https://github.com/ggml-org/llama.cpp/blob/master/src/models/gemma3.cpp",
      "https://huggingface.co/ggml-org/gemma-3-12b-it-GGUF",
      "https://registry.ollama.ai/v2/library/gemma3/manifests/12b-it-q4_K_M",
      "https://registry.ollama.ai/v2/library/gemma3/manifests/12b-it-q8_0",
    ],
  },
  {
    id: "mistral-small3.2:24b", displayName: "Mistral Small 3.2 24B", family: "Mistral Small",
    lmStudioKey: "mistralai/mistral-small-3.2",
    paramsTotal: 24e9, nLayers: 40, nKvHeads: 8, headDim: 128, maxContext: 131_072,
    licence: { spdx: "Apache-2.0", osi: true }, toolCalling: { nativeTemplate: true },
    quants: [
      { name: "Q4_K_M", bytes: 15_177_369_888, downloadBytes: 15_177_385_867, ollama: "mistral-small3.2:24b-instruct-2506-q4_K_M", manifestDigest: "5a408ab55df5c1b5cf46533c368813b30bf9e4d8fc39263bf2a3338cfa3b895b" },
      { name: "Q8_0", bytes: 25_909_741_856, downloadBytes: 25_909_757_833, ollama: "mistral-small3.2:24b-instruct-2506-q8_0", manifestDigest: "9b58e7bb625cc16ba3ff689a57b01fffa2557854712cc0094750cbcc02cae17a" },
      { name: "Q4_K_M", bytes: 15_211_963_200, downloadBytes: 15_211_963_200, lmStudio: { model: "https://huggingface.co/lmstudio-community/Mistral-Small-3.2-24B-Instruct-2506-GGUF", quantization: "Q4_K_M" } },
      { name: "Q8_0", bytes: 25_932_833_600, downloadBytes: 25_932_833_600, lmStudio: { model: "https://huggingface.co/lmstudio-community/Mistral-Small-3.2-24B-Instruct-2506-GGUF", quantization: "Q8_0" } },
      { name: "4-bit", format: "mlx", bytes: 13_508_129_424, downloadBytes: 13_544_896_219, lmStudio: { model: "https://huggingface.co/lmstudio-community/Mistral-Small-3.2-24B-Instruct-2506-MLX-4bit" } },
    ],
    sources: [
      "https://lmstudio.ai/models/mistralai/mistral-small-3.2",
      "https://huggingface.co/lmstudio-community/Mistral-Small-3.2-24B-Instruct-2506-GGUF/tree/main",
      "https://huggingface.co/lmstudio-community/Mistral-Small-3.2-24B-Instruct-2506-MLX-4bit/tree/main",
      "https://huggingface.co/mistralai/Mistral-Small-3.2-24B-Instruct-2506/raw/main/config.json",
      "https://huggingface.co/mistralai/Mistral-Small-3.2-24B-Instruct-2506",
      "https://ollama.com/library/mistral-small3.2",
      "https://registry.ollama.ai/v2/library/mistral-small3.2/manifests/24b-instruct-2506-q4_K_M",
      "https://registry.ollama.ai/v2/library/mistral-small3.2/manifests/24b-instruct-2506-q8_0",
    ],
  },
];

export function catalogQuantRef(quant: ModelQuant, runtime: LocalModelRuntime): string | undefined {
  if (runtime === "ollama") return quant.ollama;
  const source = quant.lmStudio;
  return source && (source.quantization ? `${source.model}#${source.quantization}` : source.model);
}

export function findCatalogQuant(ref: string, runtime: LocalModelRuntime = "ollama"): { model: CatalogModel; quant: ModelQuant } | undefined {
  for (const model of localModelCatalog) {
    const quant = model.quants.find((entry) => catalogQuantRef(entry, runtime) === ref);
    if (quant) return { model, quant };
  }
  return undefined;
}
