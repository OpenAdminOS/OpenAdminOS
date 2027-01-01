import type {
  LlmCompletion,
  LlmOptions,
  LlmStreamChunk,
  LlmTokenUsage,
  RunLlmApi,
} from "@openadminos/agent-sdk";

import { LlmCancelledError, LlmTimeoutError, readTextUntilAborted } from "./llm-errors.js";

export interface AzureOpenAiProviderOptions {
  endpoint: string;
  deployment: string;
  apiVersion: string;
  apiKey: string;
  defaultModel?: string;
  timeoutMs?: number;
}

export interface AzureOpenAiProbeResult {
  ready: boolean;
  endpoint: string;
  deployment: string;
  apiVersion: string;
  model: string;
  status: "connected" | "error";
  detail: string;
  durationMs?: number;
}

interface AzureOpenAiChatResponse {
  model?: string;
  choices?: Array<{
    message?: {
      content?: string;
    };
    delta?: {
      content?: string;
    };
    finish_reason?: string | null;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
  error?: {
    message?: string;
  };
}

const DEFAULT_AZURE_OPENAI_TIMEOUT_MS = 180_000;

// Azure counts hidden reasoning against the same limit as the visible answer.
// Keep the Settings probe's total cap separate from ordinary answer budgets.
const REASONING_ALLOWANCE = 1_024;
const REASONING_PROBE_TOKENS = 256;

const MODEL_CAPABILITIES = [
  { names: /^gpt-(?:4o(?:-mini)?|4\.1(?:-mini|-nano)?)$/, reasoning: false },
  { names: /^(?:gpt-5(?:-mini|-nano)?|o3|o4-mini)$/, reasoning: true },
];

function modelCapabilities(model: string) {
  const name = model.trim().toLowerCase().replace(/-\d{4}-\d{2}-\d{2}$/, "");
  return MODEL_CAPABILITIES.find((family) => family.names.test(name));
}

export function createAzureOpenAiLlm(
  options: AzureOpenAiProviderOptions,
): RunLlmApi {
  return azureClient(options, REASONING_ALLOWANCE);
}

function azureClient(options: AzureOpenAiProviderOptions, reasoningAllowance: number): RunLlmApi {
  const endpoint = options.endpoint.trim();
  const deployment = options.deployment.trim();
  const apiVersion = options.apiVersion.trim();
  const apiKey = options.apiKey.trim();
  const defaultModel = options.defaultModel ?? deployment;
  const available = Boolean(endpoint && deployment && apiVersion && apiKey);
  let responseModel: string | undefined;
  // An alias can require reasoning parameters without revealing its base
  // model. This alone is never evidence that the deployment accepts images.
  let aliasRequiresReasoning = false;
  const deploymentCapabilities = () => responseModel
    ? modelCapabilities(responseModel)
    : modelCapabilities(defaultModel) ?? modelCapabilities(deployment);
  const acceptsImages = (model: string) =>
    available && (model === defaultModel || model === deployment) && Boolean(deploymentCapabilities());
  const timeoutMs =
    options.timeoutMs ??
    Number.parseInt(
      process.env.OPENADMINOS_AZURE_OPENAI_TIMEOUT_MS ??
        String(DEFAULT_AZURE_OPENAI_TIMEOUT_MS),
      10,
    );

  // The URL always targets the configured deployment. Its reasoning parameters
  // apply to every request, even if the caller did not supply an image.
  async function* request(opts: LlmOptions, stream: boolean) {
    assertConfigured({ endpoint, deployment, apiVersion, apiKey });
    if (opts.images?.length && !acceptsImages(opts.model ?? defaultModel)) {
      throw new Error("Image input is unavailable for this Azure OpenAI deployment. Select a supported deployment or remove the image.");
    }
    const url = buildChatCompletionsUrl({ endpoint, deployment, apiVersion });
    const capabilities = deploymentCapabilities();
    let reasoning = aliasRequiresReasoning || Boolean(capabilities?.reasoning);
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => controller.abort(new LlmTimeoutError(
      `Azure OpenAI timed out after ${timeoutMs}ms at ${hostFromUrl(url)}.`,
    )), timeoutMs);
    const stop = () => controller.abort(new LlmCancelledError("Azure OpenAI request stopped by user."));
    if (opts.signal?.aborted) stop();
    else opts.signal?.addEventListener("abort", stop, { once: true });

    let response: Response | undefined;
    try {
      for (;;) {
        signal.throwIfAborted();
        const body = createChatRequestBody({ ...opts, stream }, reasoning, reasoningAllowance);
        // A transport failure on the retry has no response of its own.
        response = undefined;
        response = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json", "api-key": apiKey },
          body: JSON.stringify(body),
          ...(opts.images?.length ? { redirect: "error" as const } : {}),
          signal,
        });
        if (response.ok) {
          if (!capabilities && reasoning) aliasRequiresReasoning = true;
          break;
        }
        if (response.status === 401) throw new Error("Azure OpenAI rejected the key.");
        if (response.status === 404) throw new Error("Deployment not found — check the deployment name and endpoint.");
        const detail = await readTextUntilAborted(response, signal);
        // Only a rejected request can be sent again. The replacement omits
        // max_tokens, so this path runs at most once under the original deadline.
        if (!capabilities && !reasoning && response.status === 400 &&
            "max_tokens" in body && rejectsMaxTokens(detail)) {
          reasoning = true;
          continue;
        }
        throw new Error(`Azure OpenAI responded with HTTP ${response.status}: ${truncate(detail, 200)}`);
      }
      if (stream) {
        yield* readStream(response, signal);
      } else {
        yield JSON.parse(await readTextUntilAborted(response, signal)) as AzureOpenAiChatResponse;
      }
    } catch (error) {
      signal.throwIfAborted();
      if (!response) throw new Error(`Could not reach ${hostFromUrl(url)}.`);
      throw error;
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", stop);
      // Also close an unread error body or a stream the consumer left early.
      if (response?.body && !response.body.locked) void response.body.cancel().catch(() => undefined);
    }
  }

  return {
    available,
    defaultModel,
    streamsIncrementally: true,
    acceptsImages: async (model = defaultModel) => acceptsImages(model),
    async complete(opts: LlmOptions): Promise<LlmCompletion> {
      for await (const payload of request(opts, false)) {
        if (payload.error?.message) throw new Error(`Azure OpenAI error: ${payload.error.message}`);
        if (typeof payload.model === "string" && payload.model) responseModel = payload.model;
        const text = payload.choices?.[0]?.message?.content;
        if (!text?.trim()) break;
        const tokenUsage = tokenUsageFromAzureOpenAi(payload);
        return { text, model: deployment, ...(tokenUsage ? { tokenUsage } : {}) };
      }
      throw new Error("Azure OpenAI returned no content.");
    },
    async *stream(opts: LlmOptions): AsyncIterable<LlmStreamChunk> {
      let accumulated = "";
      let finalTokenUsage: LlmTokenUsage | undefined;
      for await (const payload of request(opts, true)) {
        if (payload.error?.message) throw new Error(`Azure OpenAI error: ${payload.error.message}`);
        if (typeof payload.model === "string" && payload.model) responseModel = payload.model;
        const tokenUsage = tokenUsageFromAzureOpenAi(payload);
        if (tokenUsage) finalTokenUsage = tokenUsage;
        const delta = payload.choices?.[0]?.delta?.content ?? "";
        if (delta.length === 0) continue;
        accumulated += delta;
        yield { delta, accumulated, done: false, model: deployment, ...(tokenUsage ? { tokenUsage } : {}) };
      }
      yield { delta: "", accumulated, done: true, model: deployment, ...(finalTokenUsage ? { tokenUsage: finalTokenUsage } : {}) };
    },
  };
}

async function* readStream(response: Response, signal: AbortSignal): AsyncGenerator<AzureOpenAiChatResponse> {
  if (!response.body) throw new Error("Azure OpenAI response had no body to stream.");
  const reader = response.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener("abort", cancel, { once: true });
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      signal.throwIfAborted();
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      if (done) return;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        // Several events can arrive together before the caller presses Stop.
        signal.throwIfAborted();
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const data = trimmed.slice("data:".length).trim();
        if (data === "[DONE]") return;
        let payload: AzureOpenAiChatResponse;
        try {
          payload = JSON.parse(data) as AzureOpenAiChatResponse;
        } catch {
          continue;
        }
        yield payload;
      }
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}

export async function probeAzureOpenAi(
  options: AzureOpenAiProviderOptions,
): Promise<AzureOpenAiProbeResult> {
  const startedAt = Date.now();
  const model = options.defaultModel ?? options.deployment.trim();
  try {
    const completion = await azureClient(options, REASONING_PROBE_TOKENS - 1).complete({
      prompt: "Reply with exactly: OK",
      maxTokens: 1,
    });
    return {
      ready: true,
      endpoint: options.endpoint.trim(),
      deployment: options.deployment.trim(),
      apiVersion: options.apiVersion.trim(),
      model: completion.model || model,
      status: "connected",
      detail: "Azure OpenAI returned a minimal chat completion.",
      durationMs: Date.now() - startedAt,
    };
  } catch (error) {
    return {
      ready: false,
      endpoint: options.endpoint.trim(),
      deployment: options.deployment.trim(),
      apiVersion: options.apiVersion.trim(),
      model,
      status: "error",
      detail: error instanceof Error ? error.message : String(error),
      durationMs: Date.now() - startedAt,
    };
  }
}

function assertConfigured(input: {
  endpoint: string;
  deployment: string;
  apiVersion: string;
  apiKey: string;
}): void {
  if (!input.endpoint || !input.deployment || !input.apiVersion || !input.apiKey) {
    throw new Error(
      "Azure OpenAI is not configured. Add your endpoint, deployment, API version, and key in Settings.",
    );
  }
}

function buildChatCompletionsUrl(input: {
  endpoint: string;
  deployment: string;
  apiVersion: string;
}): string {
  let base: URL;
  try {
    base = new URL(input.endpoint.trim().replace(/\/+$/, ""));
  } catch {
    throw new Error("Azure OpenAI endpoint is not a valid URL.");
  }
  const path = [
    base.pathname.replace(/\/+$/, ""),
    "openai",
    "deployments",
    encodeURIComponent(input.deployment),
    "chat",
    "completions",
  ]
    .filter(Boolean)
    .join("/");
  base.pathname = path.startsWith("/") ? path : `/${path}`;
  base.search = "";
  base.searchParams.set("api-version", input.apiVersion);
  return base.toString();
}

function createChatRequestBody(
  opts: LlmOptions & { stream: boolean },
  reasoning: boolean,
  reasoningAllowance: number,
): Record<string, unknown> {
  type ContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
  const messages: { role: string; content: string | ContentPart[] }[] = [];
  if (opts.system) {
    messages.push({ role: "system", content: opts.system });
  }
  const content: string | ContentPart[] = opts.images?.length ? [
    { type: "text", text: opts.prompt },
    ...opts.images.map((image): ContentPart => ({
      type: "image_url",
      image_url: { url: `data:image/png;base64,${image.base64}` },
    })),
  ] : opts.prompt;
  messages.push({ role: "user", content });

  const body: Record<string, unknown> = {
    messages,
    stream: opts.stream,
  };
  if (!reasoning && typeof opts.temperature === "number") {
    body.temperature = opts.temperature;
  }
  if (typeof opts.maxTokens === "number") {
    body[reasoning ? "max_completion_tokens" : "max_tokens"] =
      reasoning && opts.maxTokens > 0 ? opts.maxTokens + reasoningAllowance : opts.maxTokens;
  }
  return body;
}

function rejectsMaxTokens(detail: string): boolean {
  let message: unknown = detail;
  try {
    const payload = JSON.parse(detail);
    const error = payload?.error ?? payload;
    if (error?.param != null && error.param !== "max_tokens") return false;
    if (error?.param === "max_tokens" && error.code === "unsupported_parameter") return true;
    message = typeof error === "string" ? error : error?.message;
  } catch {
    // Some deployments return a plain-text parameter error.
  }
  if (typeof message !== "string") return false;
  const text = message.trim().replace(/['"`]/g, "");
  return /^unsupported parameter\s*:?\s*max_tokens\b/i.test(text) ||
    /^(?:the )?(?:parameter )?max_tokens(?: parameter)?:? (?:is )?(?:unsupported|not supported)\b/i.test(text);
}

function tokenUsageFromAzureOpenAi(
  payload: AzureOpenAiChatResponse,
): LlmTokenUsage | undefined {
  const prompt =
    typeof payload.usage?.prompt_tokens === "number"
      ? payload.usage.prompt_tokens
      : undefined;
  const completion =
    typeof payload.usage?.completion_tokens === "number"
      ? payload.usage.completion_tokens
      : undefined;
  const total =
    typeof payload.usage?.total_tokens === "number"
      ? payload.usage.total_tokens
      : undefined;
  if (prompt === undefined && completion === undefined && total === undefined) {
    return undefined;
  }
  const usage: LlmTokenUsage = {};
  if (prompt !== undefined) usage.promptTokens = prompt;
  if (completion !== undefined) usage.completionTokens = completion;
  if (total !== undefined) {
    usage.totalTokens = total;
  } else if (prompt !== undefined && completion !== undefined) {
    usage.totalTokens = prompt + completion;
  }
  return usage;
}

function hostFromUrl(url: string): string {
  try {
    return new URL(url).host || "(empty host)";
  } catch {
    return "(invalid endpoint)";
  }
}

function truncate(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max)}...`;
}
