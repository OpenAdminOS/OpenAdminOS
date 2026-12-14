import { isRefusedRedirect, redirectRefusedDetail } from "./llm-openai-compatible.js";
import { classifyOllamaEndpoint, ollamaModelName } from "./llm-ollama.js";

/** Desktop injects its direct, no-proxy loopback transport. */
export type OllamaLoopbackFetch = (endpoint: string, path: string, init: RequestInit) =>
  Promise<{ response: Response; url: string }>;

export interface OllamaPullProgress {
  completed: number;
  total: number;
  bytesPerSecond?: number;
  paused?: boolean;
  estimatedCompletion?: string;
}

export const OLLAMA_REGISTRY_HOST = "registry.ollama.ai";

async function request(fetchLoopback: OllamaLoopbackFetch, endpoint: string, path: string,
  signal: AbortSignal, body?: object): Promise<Response> {
  if (!classifyOllamaEndpoint(endpoint).isLocal) throw new OllamaModelRequestError("Use an Ollama endpoint on this device.");
  const { response, url } = await fetchLoopback(endpoint, path, body ? {
    method: "POST", headers: { "Content-Type": "application/json" }, signal, body: JSON.stringify(body),
  } : { signal });
  if (isRefusedRedirect(response, url)) {
    await response.body?.cancel();
    throw new OllamaModelRequestError(redirectRefusedDetail("Ollama", url));
  }
  return response;
}

class OllamaModelRequestError extends Error {}

function registryError(message: unknown, status?: number): Error {
  if (typeof message === "string" && /no space left|not enough (?:free )?space|disk full/i.test(message)) {
    return new OllamaModelRequestError("Ollama ran out of disk space. Free space on the Ollama models volume and try again.");
  }
  if (status === 404 || (typeof message === "string" && /manifest.*(?:does not exist|not found)|model.*not found/i.test(message))) {
    return new OllamaModelRequestError(`The model was not found on ${OLLAMA_REGISTRY_HOST}. Refresh the catalog by updating OpenAdminOS, then try again.`);
  }
  return new OllamaModelRequestError(`Ollama could not download from ${OLLAMA_REGISTRY_HOST}. Check your network or proxy settings and try again.`);
}

export async function pullOllamaModel(fetchLoopback: OllamaLoopbackFetch, endpoint: string, model: string,
  signal: AbortSignal, onProgress: (progress: OllamaPullProgress) => void, now = Date.now): Promise<void> {
  const layers = new Map<string, { total: number; completed: number }>();
  let baseline: { time: number; bytes: number } | undefined;
  let changedAt = 0;
  let success = false;
  function accept(line: string) {
    if (!line.trim()) return;
    const message = JSON.parse(line) as { digest?: unknown; error?: unknown; status?: string; total?: number; completed?: number };
    if (message.error) throw registryError(message.error);
    if (message.status === "success") success = true;
    if (typeof message.digest !== "string" || !Number.isSafeInteger(message.total) || message.total! <= 0) return;
    const previous = layers.get(message.digest);
    const completed = Number.isSafeInteger(message.completed) ? Math.max(0, message.completed!) : 0;
    layers.set(message.digest, { total: message.total!, completed: Math.min(message.total!, Math.max(previous?.completed ?? 0, completed)) });
    const sums = { completed: 0, total: 0 };
    for (const layer of layers.values()) {
      sums.completed += layer.completed;
      sums.total += layer.total;
    }
    const time = now();
    baseline ??= { time, bytes: sums.completed };
    if (changedAt && time - changedAt < 200 && sums.total !== sums.completed) return;
    changedAt = time;
    const seconds = (time - baseline.time) / 1000;
    const bytesPerSecond = seconds > 0 ? (sums.completed - baseline.bytes) / seconds : 0;
    onProgress({ ...sums, ...(bytesPerSecond > 0 ? { bytesPerSecond } : {}) });
  }
  try {
    const response = await request(fetchLoopback, endpoint, "/api/pull", signal, { model, stream: true });
    if (!response.ok) {
      const error = await response.json().catch(() => undefined) as { error?: unknown } | undefined;
      throw registryError(error?.error, response.status);
    }
    if (!response.body) throw new Error("Missing Ollama pull stream.");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let pending = "";
    try {
      while (!success) {
        signal.throwIfAborted();
        const { done, value } = await reader.read();
        if (done) break;
        pending += decoder.decode(value, { stream: true });
        const lines = pending.split("\n");
        pending = lines.pop() ?? "";
        if (pending.length > 64 * 1024) throw new Error("Invalid Ollama pull stream.");
        for (const line of lines) accept(line);
      }
      if (!success) accept(pending + decoder.decode());
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
    signal.throwIfAborted();
    if (!success) throw new Error("Ollama omitted the pull success status.");
  } catch (error) {
    if (signal.aborted || error instanceof OllamaModelRequestError) throw error;
    if (error instanceof SyntaxError) {
      throw new Error("Ollama returned unreadable download progress. Update Ollama and try again.", { cause: error });
    }
    throw new Error("Ollama stopped responding during the download. Start Ollama and retry the download.", { cause: error });
  }
}

export interface OllamaModelSpeed {
  decodeTps: number;
  prefillTps: number;
}

export function parseOllamaModelSpeed(value: unknown): OllamaModelSpeed | undefined {
  if (!value || typeof value !== "object") return undefined;
  const data = value as Record<string, unknown>;
  if (data.done !== true) return undefined;
  const rate = (count: unknown, nanos: unknown) =>
    typeof count === "number" && Number.isFinite(count) && count > 0
    && typeof nanos === "number" && Number.isFinite(nanos) && nanos > 0
      ? 1e9 * count / nanos : 0;
  const decodeTps = rate(data.eval_count, data.eval_duration);
  const prefillTps = rate(data.prompt_eval_count, data.prompt_eval_duration);
  return decodeTps && prefillTps ? { decodeTps, prefillTps } : undefined;
}

export const calibrationPrompt = [
  "The garden has four beds of herbs and flowers. In spring, visitors follow the gravel path past the roses.",
  "A wooden bench sits beside a shallow pond. In the afternoon, shade covers the path and the nearby seats.",
  "Each bed is labelled with its plants. Volunteers water new seedlings and check the soil before opening.",
].join("\n").concat("\n").repeat(23) + "\nDescribe the garden and write a detailed plan for a visitor to spend an afternoon there.";

export async function measureOllamaModelSpeed(fetchLoopback: OllamaLoopbackFetch, endpoint: string, model: string,
  signal: AbortSignal): Promise<OllamaModelSpeed> {
  const response = await request(fetchLoopback, endpoint, "/api/generate", signal, {
    model, prompt: calibrationPrompt, stream: false, options: { num_predict: 128 },
  });
  const result = await response.json().catch(() => undefined);
  const speed = response.ok ? parseOllamaModelSpeed(result) : undefined;
  if (!speed) throw new Error("Ollama did not report speed for this model. Check that the model runs locally, then measure again.");
  return speed;
}

export async function readOllamaLocalDigests(fetchLoopback: OllamaLoopbackFetch, endpoint: string, signal: AbortSignal):
  Promise<Map<string, { name: string; digest?: string }>> {
  let response: Response;
  try {
    response = await request(fetchLoopback, endpoint, "/api/tags", AbortSignal.any([signal, AbortSignal.timeout(3_000)]));
  } catch (error) {
    if (signal.aborted || error instanceof OllamaModelRequestError) throw error;
    throw new Error("Ollama is not responding. Start the Ollama app or run ollama serve, then try again.", { cause: error });
  }
  const payload = (await response.json().catch(() => undefined)) as { models?: unknown } | undefined;
  if (!response.ok || !Array.isArray(payload?.models)) {
    throw new Error("Ollama could not list installed models. Check that Ollama is running and try again.");
  }
  const models = new Map<string, { name: string; digest?: string }>();
  for (const entry of payload.models) {
    const name: unknown = entry?.name ?? entry?.model;
    if (typeof name !== "string" || /[:-]cloud$/i.test(name) || entry.remote_host || entry.remote_model) continue;
    const digest = typeof entry.digest === "string" && entry.digest.length > 0 ? entry.digest : undefined;
    models.set(ollamaModelName(name), { name, ...(digest ? { digest: digest.replace(/^sha256:/, "") } : {}) });
  }
  return models;
}
