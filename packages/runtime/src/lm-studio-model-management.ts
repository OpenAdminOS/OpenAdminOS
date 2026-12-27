import { setTimeout as delay } from "node:timers/promises";
import type { LmStudioModelRef } from "@openadminos/agent-sdk";
import { classifyLmStudioEndpoint, isRefusedRedirect, redirectRefusedDetail } from "./llm-lm-studio.js";
import { calibrationPrompt, type OllamaLoopbackFetch, type OllamaPullProgress } from "./ollama-model-management.js";

export interface LmStudioInstance {
  id: string;
  config: { context_length: number };
}

export interface LmStudioLocalModel {
  key: string;
  format: "gguf" | "mlx";
  quantization?: { name: string | null } | null;
  size_bytes: number;
  max_context_length: number;
  loaded_instances: LmStudioInstance[];
}

async function request(fetchLoopback: OllamaLoopbackFetch, endpoint: string, path: string, signal: AbortSignal, body?: object) {
  signal.throwIfAborted();
  if (!classifyLmStudioEndpoint(endpoint).isLocal) throw new Error("Use an LM Studio endpoint on this device.");
  const base = new URL(endpoint);
  if (base.username || base.password || base.search || base.hash) throw new Error("Use an LM Studio endpoint without credentials, a query, or a fragment.");
  base.pathname = base.pathname.replace(/\/(?:api\/v0|v1)\/?$/i, "").replace(/\/$/, "");
  const { response, url } = await fetchLoopback(base.toString().replace(/\/$/, ""), path, body ? {
    method: "POST", headers: { "Content-Type": "application/json" }, signal, body: JSON.stringify(body),
  } : { signal });
  if (isRefusedRedirect(response, url) || !response.ok) {
    await response.body?.cancel();
    if (isRefusedRedirect(response, url)) throw new Error(redirectRefusedDetail("LM Studio", url));
    if (response.status === 401 || response.status === 403) {
      throw new Error("LM Studio refused access. Check authentication in LM Studio's Developer tab.");
    }
    throw new Error(`LM Studio returned HTTP ${response.status}. Check the local server in LM Studio's Developer tab and try again.`);
  }
  return response;
}

function positive(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

type DownloadJob = {
  status?: string;
  job_id?: string;
  total_size_bytes?: number;
  downloaded_bytes?: number;
  bytes_per_second?: number;
  estimated_completion?: string;
};

export async function downloadLmStudioModel(fetchLoopback: OllamaLoopbackFetch, endpoint: string, ref: LmStudioModelRef,
  signal: AbortSignal, onProgress: (progress: OllamaPullProgress) => void, pollMs = 1000): Promise<void> {
  const quantization = ref.model.startsWith("https://huggingface.co/") ? ref.quantization : undefined;
  const response = await request(fetchLoopback, endpoint, "/api/v1/models/download", signal, {
    model: ref.model, ...(quantization ? { quantization } : {}),
  });
  let job = await response.json() as DownloadJob;
  let total = 0;
  const jobId = job?.job_id;
  while (true) {
    signal.throwIfAborted();
    if (job?.status === "completed" || job?.status === "already_downloaded") return;
    if (job?.status === "failed") throw new Error("LM Studio could not download the model. Check the download in LM Studio and try again.");
    if ((job?.status !== "downloading" && job?.status !== "paused") || typeof jobId !== "string" || !jobId) {
      throw new Error("LM Studio did not report a download job. Check downloads in LM Studio and try again.");
    }
    if (positive(job.total_size_bytes)) total = job.total_size_bytes;
    onProgress({
      completed: positive(job.downloaded_bytes) ? Math.min(job.downloaded_bytes, total) : 0,
      total,
      ...(positive(job.bytes_per_second) && job.status === "downloading" ? { bytesPerSecond: job.bytes_per_second } : {}),
      ...(typeof job.estimated_completion === "string" ? { estimatedCompletion: job.estimated_completion } : {}),
      ...(job.status === "paused" ? { paused: true } : {}),
    });
    await delay(pollMs, undefined, { signal });
    const status = await request(fetchLoopback, endpoint, `/api/v1/models/download/status/${encodeURIComponent(jobId)}`, signal);
    job = await status.json() as DownloadJob;
  }
}

export async function readLmStudioLocalModels(fetchLoopback: OllamaLoopbackFetch, endpoint: string, signal: AbortSignal): Promise<LmStudioLocalModel[]> {
  const response = await request(fetchLoopback, endpoint, "/api/v1/models", signal);
  const data = await response.json() as { models?: (LmStudioLocalModel & { type?: string })[] };
  if (!Array.isArray(data?.models)) throw new Error("LM Studio did not return its model list. Update LM Studio and try again.");
  return data.models.filter(model => model?.type === "llm" && typeof model.key === "string" && positive(model.size_bytes)
    && (model.format === "gguf" || model.format === "mlx") && Array.isArray(model.loaded_instances)
    && model.loaded_instances.every(instance => typeof instance?.id === "string" && positive(instance.config?.context_length)));
}

export async function loadLmStudioModel(fetchLoopback: OllamaLoopbackFetch, endpoint: string, model: LmStudioLocalModel,
  context: number, signal: AbortSignal): Promise<LmStudioInstance> {
  if (model.loaded_instances[0]) return model.loaded_instances.find(instance => instance.id === model.key) ?? model.loaded_instances[0];
  if (!positive(model.max_context_length)) throw new Error("LM Studio did not report the maximum context. Load the model in LM Studio and try again.");
  const response = await request(fetchLoopback, endpoint, "/api/v1/models/load", signal, {
    model: model.key, context_length: Math.min(context, model.max_context_length), echo_load_config: true,
  });
  const result = await response.json() as { status?: string; instance_id?: string; load_config?: LmStudioInstance["config"] };
  if (result?.status !== "loaded" || typeof result.instance_id !== "string" || !result.load_config || !positive(result.load_config.context_length)) {
    throw new Error("LM Studio did not confirm the loaded model and its context. Check the model in LM Studio and try again.");
  }
  return { id: result.instance_id, config: result.load_config };
}

type Completion = {
  choices?: { delta?: { content?: string; reasoning_content?: string } }[];
  usage?: { completion_tokens?: number };
  stats?: { tokens_per_second?: number };
  error?: unknown;
};

export async function measureLmStudioModelSpeed(fetchLoopback: OllamaLoopbackFetch, endpoint: string, instance: string,
  signal: AbortSignal, now = performance.now.bind(performance)): Promise<{ decodeTps: number }> {
  const response = await request(fetchLoopback, endpoint, "/v1/chat/completions", signal, {
    model: instance, messages: [{ role: "user", content: calibrationPrompt }],
    max_tokens: 128, stream: true, stream_options: { include_usage: true },
  });
  const failure = () => new Error("LM Studio did not report enough timing or token data. Check that the model runs locally, then measure again.");
  if (!response.body) throw failure();
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let first: number | undefined;
  let last: number | undefined;
  let tokens: number | undefined;
  let reported: number | undefined;
  let finished = false;
  try {
    while (!finished) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += value;
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") { finished = true; break; }
        const chunk = JSON.parse(data) as Completion;
        if (chunk.error) throw failure();
        if (positive(chunk.usage?.completion_tokens)) tokens = chunk.usage.completion_tokens;
        if (positive(chunk.stats?.tokens_per_second)) reported = chunk.stats.tokens_per_second;
        if (chunk.choices?.some(({ delta }) => delta?.content || delta?.reasoning_content)) {
          last = now();
          first ??= last;
        }
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  signal.throwIfAborted();
  const rate = reported ?? (tokens && tokens > 1 && first !== undefined && last !== undefined && last > first
    ? (tokens - 1) * 1000 / (last - first) : undefined);
  if (!finished || !positive(rate)) throw failure();
  return { decodeTps: rate };
}
