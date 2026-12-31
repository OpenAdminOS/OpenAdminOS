import { IncompleteModelReplyError, LlmCancelledError, LlmTimeoutError, readTextUntilAborted } from "./llm-errors.js";
import type {
  LlmCompletion,
  LlmOptions,
  LlmStreamChunk,
  LlmTokenUsage,
  RunLlmApi,
} from "@openadminos/agent-sdk";
import { describeModelServerCheckFailure, modelServerHttpFailure } from "./model-server-check-failure.js";

/**
 * A local model server that speaks the OpenAI chat completions API
 * (`GET {endpoint}/models`, `POST {endpoint}/chat/completions`). LM Studio
 * and Lemonade share this adapter; each supplies its name, default
 * endpoint, environment overrides and the copy for its states.
 */
export interface OpenAiCompatibleServer {
  /** Name used in every message, e.g. "LM Studio". */
  name: string;
  defaultEndpoint: string;
  /** Environment variable that overrides the endpoint. */
  endpointEnv: string;
  /** Environment variable that overrides the request timeout in ms. */
  timeoutEnv: string;
  /** Thrown when a request has no model to use. */
  noModelMessage: string;
  /** How to start the local server when it refuses the connection. */
  startHint: string;
  /** Probe detail when the server runs but lists no usable model. */
  noModelsDetail: string;
  /** Probe detail for an HTTP status, when the server has its own copy for it. */
  httpStatusDetail?: (status: number) => string | undefined;
  /** Keeps the ids of models that can answer a chat. Defaults to every id. */
  chatModelIds?: (data: OpenAiCompatibleModel[]) => string[];
  /**
   * When set, every request first checks the model against a fresh model
   * list, filtered by `chatModelIds`, and refuses an unlisted one with this
   * message (`entry` is the server's record of it, when it has one).
   * Lemonade downloads an unlisted registry model on request and routes
   * cloud models off the device, so it sends only a listed model.
   */
  unlistedModelMessage?: (model: string, entry: OpenAiCompatibleModel | undefined) => string;
  /**
   * Whether a response's `model` field names the model. Lemonade puts the
   * model file path there in streamed chunks, so its responses keep the
   * requested id. Defaults to true.
   */
  streamNamesModel?: boolean;
  /**
   * The message for a request that failed because the prompt did not fit in
   * the context the server loaded the model with, or undefined when the
   * failure is something else. Called with the failed response's body, or
   * the error a streamed or JSON answer carried.
   */
  contextOverflowMessage?: (failure: OpenAiCompatibleFailure) => Promise<string | undefined>;
  /**
   * Whether an `error` field that is a plain string fails the request.
   * LM Studio 0.3.x sends its errors that way. Context overflow errors fail
   * the request for either server. Defaults to false.
   */
  stringErrors?: boolean;
  acceptsImages?: (endpoint: string, model: string, fetchImpl?: typeof fetch) => Promise<boolean>;
  /** Image support advertised in a server's required pre-send model list. */
  listedModelAcceptsImages?: (entry: OpenAiCompatibleModel) => boolean;
}

export interface OpenAiCompatibleFailure {
  fetchImpl?: typeof fetch;
  endpoint: string;
  model: string;
  /** What the server said. */
  detail: string;
  /** The caller's token limit for the answer, when it set one. */
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface OpenAiCompatibleModel {
  id?: string;
  labels?: unknown;
  recipe?: unknown;
  downloaded?: unknown;
  /** Lemonade: set on a model it routes to a cloud provider. */
  cloud_provider?: unknown;
}

export interface OpenAiCompatibleProviderOptions {
  /** Optional direct transport for all requests to a paired machine. */
  fetchImpl?: typeof fetch;
  /** Optional direct transport for image-bearing requests to the on-device server. */
  imageFetch?: typeof fetch;
  endpoint?: string;
  /** Stops the request, for the first-launch scan timeout. */
  signal?: AbortSignal;
  defaultModel?: string;
  timeoutMs?: number;
}

export interface OpenAiCompatibleEndpointTrust {
  endpoint: string;
  isLocal: boolean;
  reason: string;
}

export interface OpenAiCompatibleProbeResult {
  ready: boolean;
  endpoint: string;
  isLocal: boolean;
  models: string[];
  defaultModel?: string;
  status: "connected" | "not-running" | "error";
  detail?: string;
}

interface ModelsResponse {
  data?: OpenAiCompatibleModel[];
}

interface ChatResponse {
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
  /** An object in the OpenAI shape; older LM Studio releases send a string. */
  error?: { message?: string; type?: string; code?: string; n_prompt_tokens?: number; n_ctx?: number } | string;
}

const DEFAULT_TIMEOUT_MS = 180_000;
const DEFAULT_PROBE_TIMEOUT_MS = 1_500;

function malformedReply(name: string) {
  return new IncompleteModelReplyError(`${name} returned a malformed reply. Check the model server and try again.`);
}

function interruptedReply(name: string) {
  return new IncompleteModelReplyError(`${name} stopped sending the reply before it finished. Check the connection and try again.`);
}

/** A replacement character could turn damaged bytes into valid but different tool arguments. */
async function* readReplyBody(name: string, response: Response, signal: AbortSignal) {
  if (!response.body) throw interruptedReply(name);
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const cancel = () => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    signal.throwIfAborted();
    while (true) {
      const { value, done } = await reader.read().catch(() => { throw interruptedReply(name); });
      signal.throwIfAborted();
      let text: string;
      try {
        text = decoder.decode(value, { stream: !done });
      } catch {
        throw malformedReply(name);
      }
      yield { text, done };
      if (done) return;
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
    reader.releaseLock();
  }
}

function parseReply(name: string, text: string): ChatResponse {
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    // JSON parser diagnostics can include private text from the reply.
    throw malformedReply(name);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw malformedReply(name);
  return payload as ChatResponse;
}

/** We only request one text choice. A standalone JSON reply may omit the
 * reason, while a stream needs a stop frame or a separate [DONE] marker. */
function checkedChoice(name: string, payload: ChatResponse, streaming: boolean) {
  const choices = payload.choices;
  if (!Array.isArray(choices) || choices.length !== 1 || !choices[0] || typeof choices[0] !== "object") {
    throw malformedReply(name);
  }
  const choice = choices[0];
  const reason = choice.finish_reason;
  if (reason === "length") {
    throw new IncompleteModelReplyError(`${name} reached the output limit before finishing the reply. Ask for a shorter answer or split the question.`);
  }
  if (reason === "content_filter") {
    throw new IncompleteModelReplyError(`${name} filtered the reply. Review the question before trying again.`);
  }
  if (reason !== undefined && reason !== "stop" && !(streaming && reason === null)) throw malformedReply(name);
  return choice;
}

export function createOpenAiCompatibleLlm(
  server: OpenAiCompatibleServer,
  options: OpenAiCompatibleProviderOptions = {},
): RunLlmApi {
  const { name } = server;
  const endpoint = resolveOpenAiCompatibleEndpoint(server, options.endpoint);
  const defaultModel = options.defaultModel;
  const timeoutMs =
    options.timeoutMs ??
    Number.parseInt(process.env[server.timeoutEnv] ?? String(DEFAULT_TIMEOUT_MS), 10);
  const url = `${endpoint.replace(/\/$/, "")}/chat/completions`;
  const modelsUrl = `${endpoint.replace(/\/$/, "")}/models`;

  const requestError = (error: unknown, target: string, callerSignal: AbortSignal | undefined): Error => {
    if (error instanceof Error && error.name === "AbortError") {
      if (callerSignal?.aborted) {
        return new LlmCancelledError(`${name} request stopped by user.`);
      }
      return new LlmTimeoutError(`${name} timed out after ${timeoutMs}ms at ${target}.`);
    }
    return new Error(`${name} not reachable at ${target}: ${describe(error)}`);
  };

  const readErrorBody = async (response: Response, signal: AbortSignal, callerSignal?: AbortSignal) => {
    try {
      return await readTextUntilAborted(response, signal);
    } catch {
      if (signal.aborted) throw requestError(signal.reason, url, callerSignal);
      return "";
    }
  };

  const readReply = async (response: Response, signal: AbortSignal) => {
    let text = "";
    for await (const chunk of readReplyBody(name, response, signal)) text += chunk.text;
    signal.throwIfAborted();
    return parseReply(name, text);
  };

  const readModelList = async (signal: AbortSignal, callerSignal: AbortSignal | undefined, imageCatalog = false) => {
    let response: Response;
    try {
      const send = options.fetchImpl ?? (imageCatalog ? options.imageFetch : undefined);
      response = send
        ? await send(modelsUrl, { signal, redirect: "error" })
        : await fetchLocal(modelsUrl, { signal });
    } catch (error) {
      throw requestError(error, modelsUrl, callerSignal);
    }
    if (isRefusedRedirect(response, modelsUrl)) throw new Error(redirectRefusedDetail(name, modelsUrl));
    if (!response.ok) {
      throw new Error(
        server.httpStatusDetail?.(response.status) ??
          `${name} responded with HTTP ${response.status} at ${modelsUrl}.`,
      );
    }
    let data: OpenAiCompatibleModel[];
    try {
      const payload = (await response.json()) as ModelsResponse;
      if (!Array.isArray(payload.data)) throw new TypeError("The model list is not an array.");
      if (imageCatalog && payload.data.some((entry) => typeof entry?.id !== "string" || !entry.id.trim())) {
        throw new TypeError("The model list has an unexpected shape.");
      }
      data = payload.data;
    } catch (error) {
      // A stopped or timed-out read is that, not a missing model.
      if (error instanceof Error && error.name === "AbortError") throw requestError(error, modelsUrl, callerSignal);
      throw new Error(`${name} answered ${modelsUrl} with a model list OpenAdminOS could not read. Try again.`);
    }
    return data;
  };

  let listedImageModels: Set<string> | undefined;
  let pendingImageModels: Promise<Set<string>> | undefined;
  const getListedImageModels = (data: OpenAiCompatibleModel[]) =>
    new Set((server.chatModelIds ?? allModelIds)(data.filter((entry) => server.listedModelAcceptsImages?.(entry))));
  const ensureListed = async (model: string, images: boolean, signal: AbortSignal, callerSignal: AbortSignal | undefined) => {
    if (!server.unlistedModelMessage) return;
    const data = await readModelList(signal, callerSignal, images);
    if (images && server.listedModelAcceptsImages) listedImageModels = getListedImageModels(data);
    if (!(server.chatModelIds ?? allModelIds)(data).includes(model)) {
      throw new Error(server.unlistedModelMessage(model, data.find((entry) => entry.id === model)));
    }
    if (images && listedImageModels && !listedImageModels.has(model)) {
      throw new Error(`The selected ${name} model does not advertise image input. Select a model with vision support or remove the image.`);
    }
  };
  const supportsImageInput = server.acceptsImages || server.listedModelAcceptsImages;

  /** The server's own error for a prompt larger than the loaded context, if it is one. */
  const contextOverflow = async (detail: string, model: string, opts: LlmOptions): Promise<Error | undefined> => {
    if (!server.contextOverflowMessage) return undefined;
    const message = await server.contextOverflowMessage({
      fetchImpl: options.fetchImpl,
      endpoint,
      model,
      detail,
      ...(typeof opts.maxTokens === "number" ? { maxTokens: opts.maxTokens } : {}),
      ...(opts.signal ? { signal: opts.signal } : {}),
    });
    if (message === undefined) return undefined;
    if (opts.signal?.aborted) return new LlmCancelledError(`${name} request stopped by user.`);
    return new Error(message);
  };

  return {
    available: true,
    defaultModel,
    streamsIncrementally: true,
    async acceptsImages(model = defaultModel) {
      if (!model) return false;
      if (!server.listedModelAcceptsImages) return (await server.acceptsImages?.(endpoint, model, options.fetchImpl)) === true;
      if (listedImageModels) return listedImageModels.has(model);
      try {
        const catalog = await (pendingImageModels ??= readModelList(AbortSignal.timeout(1500), undefined, true)
          .then(getListedImageModels)
          .finally(() => { pendingImageModels = undefined; }));
        return (listedImageModels ??= catalog).has(model);
      } catch {
        return false;
      }
    },
    async complete(opts: LlmOptions): Promise<LlmCompletion> {
      const model = opts.model ?? defaultModel;
      if (!model) {
        throw new Error(server.noModelMessage);
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const abortFromCaller = () => controller.abort();
      if (opts.signal?.aborted) {
        controller.abort();
      } else {
        opts.signal?.addEventListener("abort", abortFromCaller, { once: true });
      }

      const images = supportsImageInput && opts.images?.length ? opts.images : undefined;
      const send = options.fetchImpl ?? (images ? options.imageFetch : undefined) ?? fetch;
      let response: Response;
      try {
        await ensureListed(model, Boolean(images), controller.signal, opts.signal);
        try {
          response = await send(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(createChatRequestBody({ ...opts, images, model, stream: false })),
            signal: controller.signal,
            redirect: images ? "error" : modelServerRedirect(url),
          });
        } catch (error) {
          throw requestError(error, url, opts.signal);
        }
        if (isRefusedRedirect(response, url)) throw new Error(redirectRefusedDetail(name, url));
        if (!response.ok) {
          const detail = await readErrorBody(response, controller.signal, opts.signal);
          throw (await contextOverflow(detail, model, opts)) ??
            new Error(`${name} responded with HTTP ${response.status}: ${truncate(detail, 200)}`);
        }
        const payload = await readReply(response, controller.signal);
        const payloadError = errorMessage(payload, server.stringErrors ?? false);
        if (payloadError) {
          throw (await contextOverflow(payloadError, model, opts)) ?? new Error(`${name} error: ${payloadError}`);
        }
        const text = checkedChoice(name, payload, false).message?.content;
        if (typeof text !== "string" || !text.trim()) throw malformedReply(name);
        const tokenUsage = tokenUsageFrom(payload);
        return {
          text,
          model: (server.streamNamesModel ?? true) ? payload.model ?? model : model,
          ...(tokenUsage ? { tokenUsage } : {}),
        };
      } catch (error) {
        if (controller.signal.aborted && !(error instanceof LlmTimeoutError || error instanceof LlmCancelledError)) throw requestError(controller.signal.reason, url, opts.signal);
        throw error;
      } finally {
        clearTimeout(timer);
        opts.signal?.removeEventListener("abort", abortFromCaller);
      }
    },
    async *stream(opts: LlmOptions): AsyncIterable<LlmStreamChunk> {
      const model = opts.model ?? defaultModel;
      if (!model) {
        throw new Error(server.noModelMessage);
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const abortFromCaller = () => controller.abort();
      if (opts.signal?.aborted) {
        controller.abort();
      } else {
        opts.signal?.addEventListener("abort", abortFromCaller, { once: true });
      }

      const images = supportsImageInput && opts.images?.length ? opts.images : undefined;
      const send = options.fetchImpl ?? (images ? options.imageFetch : undefined) ?? fetch;
      let response: Response;
      try {
        await ensureListed(model, Boolean(images), controller.signal, opts.signal);
        try {
          response = await send(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(createChatRequestBody({ ...opts, images, model, stream: true })),
            signal: controller.signal,
            redirect: images ? "error" : modelServerRedirect(url),
          });
        } catch (error) {
          throw requestError(error, url, opts.signal);
        }

        if (!response.ok) {
          if (isRefusedRedirect(response, url)) throw new Error(redirectRefusedDetail(name, url));
          const detail = await readErrorBody(response, controller.signal, opts.signal);
          throw (await contextOverflow(detail, model, opts)) ??
            new Error(`${name} responded with HTTP ${response.status}: ${truncate(detail, 200)}`);
        }
        // A server can return a regular JSON error even when streaming was requested.
        if (response.headers.get("content-type")?.includes("application/json")) {
          const payload = await readReply(response, controller.signal);
          const detail = errorMessage(payload, server.stringErrors ?? false);
          if (detail) throw (await contextOverflow(detail, model, opts)) ?? new Error(`${name} error: ${detail}`);
          throw new IncompleteModelReplyError(`${name} returned JSON without a stream. Try again.`);
        }

        let buffer = "";
        let accumulated = "";
        const streamNamesModel = server.streamNamesModel ?? true;
        let actualModel = model;
        let finalTokenUsage: LlmTokenUsage | undefined;
        let stopped = false;

        stream: for await (const { text, done } of readReplyBody(name, response, controller.signal)) {
          buffer += text;
          const lines = buffer.split(/\r?\n/);
          // A last unterminated line may contain the stop reason or a broken frame.
          buffer = done ? "" : lines.pop() ?? "";

          for (const line of lines) {
            controller.signal.throwIfAborted();
            const trimmed = line.trim();
            if (!trimmed || /^(?:event|id|retry)?:/.test(trimmed)) continue;
            if (!trimmed.startsWith("data:")) throw malformedReply(name);
            const data = trimmed.slice("data:".length).trim();
            if (data === "[DONE]") break stream;
            const payload = parseReply(name, data);
            const payloadError = errorMessage(payload, server.stringErrors ?? false);
            if (payloadError) {
              throw (await contextOverflow(payloadError, model, opts)) ?? new Error(`${name} error: ${payloadError}`);
            }
            if (streamNamesModel && typeof payload.model === "string" && payload.model.length > 0) {
              actualModel = payload.model;
            }
            const tokenUsage = tokenUsageFrom(payload);
            if (tokenUsage) finalTokenUsage = tokenUsage;
            // Some servers send accounting after the stop frame. Another
            // choice at that point would append text to a completed answer.
            if (tokenUsage && (payload.choices === undefined || (Array.isArray(payload.choices) && !payload.choices.length))) continue;
            if (stopped) throw malformedReply(name);
            const choice = checkedChoice(name, payload, true);
            stopped = choice.finish_reason === "stop";
            if (choice.delta == null) {
              if (!stopped) throw malformedReply(name);
              continue;
            }
            if (typeof choice.delta !== "object" || Array.isArray(choice.delta)) throw malformedReply(name);
            const delta = choice.delta.content ?? "";
            if (typeof delta !== "string") throw malformedReply(name);
            if (delta.length === 0) continue;
            accumulated += delta;
            yield {
              delta,
              accumulated,
              done: false,
              model: actualModel,
              ...(tokenUsage ? { tokenUsage } : {}),
            };
          }
          if (done) {
            if (!stopped) throw interruptedReply(name);
            break;
          }
        }

        controller.signal.throwIfAborted();
        if (!accumulated.trim()) throw malformedReply(name);
        yield {
          delta: "",
          accumulated,
          done: true,
          model: actualModel,
          ...(finalTokenUsage ? { tokenUsage: finalTokenUsage } : {}),
        };
      } catch (error) {
        if (controller.signal.aborted && !(error instanceof LlmTimeoutError || error instanceof LlmCancelledError)) throw requestError(controller.signal.reason, url, opts.signal);
        throw error;
      } finally {
        clearTimeout(timer);
        opts.signal?.removeEventListener("abort", abortFromCaller);
      }
    },
  };
}

export async function probeOpenAiCompatibleLlm(
  server: OpenAiCompatibleServer,
  options: OpenAiCompatibleProviderOptions = {},
): Promise<OpenAiCompatibleProbeResult> {
  const { name } = server;
  const endpointSetting = options.endpoint === undefined && process.env[server.endpointEnv] !== undefined
    ? server.endpointEnv
    : undefined;
  const resolvedEndpoint = resolveOpenAiCompatibleEndpoint(server, options.endpoint);
  const endpoint = options.endpoint === undefined ? resolvedEndpoint.replace(/\/$/, "") : resolvedEndpoint;
  const endpointTrust = classifyOpenAiCompatibleEndpoint(name, endpoint);
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const abortFromCaller = () => controller.abort();
  options.signal?.addEventListener("abort", abortFromCaller, { once: true });
  if (options.signal?.aborted) abortFromCaller();
  const url = `${endpoint.replace(/\/$/, "")}/models`;

  let httpStatus: number | undefined;
  try {
    const response = await fetchLocal(url, { signal: controller.signal });
    httpStatus = response.status;
    if (isRefusedRedirect(response, url)) {
      return { ready: false, endpoint, isLocal: endpointTrust.isLocal, models: [], status: "error", detail: redirectRefusedDetail(name, url) };
    }
    if (!response.ok) {
      return {
        ready: false,
        endpoint,
        isLocal: endpointTrust.isLocal,
        models: [],
        status: "error",
        detail: modelServerHttpFailure(name, endpoint, response.status, {
          isLocal: endpointTrust.isLocal,
          recovery: server.httpStatusDetail?.(response.status),
        }),
      };
    }
    const payload = (await response.json()) as ModelsResponse;
    if (!Array.isArray(payload?.data) || payload.data.some((model) => typeof model?.id !== "string" || !model.id.trim())) {
      throw new TypeError("The model list has an unexpected shape.");
    }
    const models = (server.chatModelIds ?? allModelIds)(payload.data);
    return {
      ready: true,
      endpoint,
      isLocal: endpointTrust.isLocal,
      models,
      defaultModel: models[0],
      status: "connected",
      detail:
        models.length > 0
          ? `${name} server is running on ${endpoint}.`
          : server.noModelsDetail,
    };
  } catch (error) {
    const { notRunning, detail } = describeModelServerCheckFailure({
      name,
      endpoint,
      endpointSetting,
      defaultPort: new URL(server.defaultEndpoint).port,
      isLocal: endpointTrust.isLocal,
      startHint: server.startHint,
    }, error, { httpStatus, stopped: options.signal?.aborted });
    return {
      ready: false,
      endpoint,
      isLocal: endpointTrust.isLocal,
      models: [],
      status: notRunning ? "not-running" : "error",
      detail,
    };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", abortFromCaller);
  }
}

export function resolveOpenAiCompatibleEndpoint(
  server: Pick<OpenAiCompatibleServer, "defaultEndpoint" | "endpointEnv">,
  endpoint?: string,
): string {
  return (endpoint ?? process.env[server.endpointEnv] ?? server.defaultEndpoint).trim();
}

export function classifyOpenAiCompatibleEndpoint(
  name: string,
  endpoint: string,
): OpenAiCompatibleEndpointTrust {
  const trimmed = endpoint.trim();
  if (!trimmed) {
    return {
      endpoint: trimmed,
      isLocal: false,
      reason: `${name} endpoint is empty.`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      endpoint: trimmed,
      isLocal: false,
      reason: `${name} endpoint is not a valid URL.`,
    };
  }

  const host = normalizeHost(parsed.hostname);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      endpoint: trimmed,
      isLocal: false,
      reason: `${name} endpoint uses unsupported protocol ${parsed.protocol}`,
    };
  }

  if (host === "localhost" || host === "localhost.") {
    return {
      endpoint: trimmed,
      isLocal: true,
      reason: `${name} endpoint uses localhost.`,
    };
  }

  if (isIpv4Loopback(host) || isIpv6Loopback(host)) {
    return {
      endpoint: trimmed,
      isLocal: true,
      reason: `${name} endpoint uses a loopback address.`,
    };
  }

  return {
    endpoint: trimmed,
    isLocal: false,
    reason: `${name} endpoint host ${host || "(empty)"} is not loopback.`,
  };
}

function errorMessage(payload: ChatResponse, stringErrors: boolean): string | undefined {
  const { error } = payload;
  if (typeof error === "string") {
    return (stringErrors && error.length > 0) || /exceed_context_size_error|exceeds the available context size|context size has been exceeded/i.test(error) ? error : undefined;
  }
  if (error?.type === "exceed_context_size_error" || error?.code === "exceed_context_size_error") {
    const { message, type, code, n_prompt_tokens, n_ctx } = error;
    return JSON.stringify({ type, code, n_prompt_tokens, n_ctx, message });
  }
  return error?.message || undefined;
}

function allModelIds(data: OpenAiCompatibleModel[]): string[] {
  return data
    .map((model) => model.id)
    .filter((id): id is string => typeof id === "string" && id.length > 0);
}

function createChatRequestBody(
  opts: LlmOptions & { model: string; stream: boolean },
): Record<string, unknown> {
  type ContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
  const messages: { role: string; content: string | ContentPart[] }[] = [];
  if (opts.system) {
    messages.push({ role: "system", content: opts.system });
  }
  const content: string | ContentPart[] = opts.images?.length ? [
    { type: "text", text: opts.prompt },
    ...opts.images.map((image): ContentPart => ({
      type: "image_url", image_url: { url: `data:${image.mimeType};base64,${image.base64}` },
    })),
  ] : opts.prompt;
  messages.push({ role: "user", content });

  const body: Record<string, unknown> = {
    model: opts.model,
    messages,
    stream: opts.stream,
  };
  if (typeof opts.temperature === "number") {
    body.temperature = opts.temperature;
  }
  if (typeof opts.maxTokens === "number") {
    body.max_tokens = opts.maxTokens;
  }
  return body;
}

function normalizeHost(host: string): string {
  return host.trim().replace(/^\[/, "").replace(/\]$/, "").toLowerCase();
}

function isIpv4Loopback(host: string): boolean {
  const parts = host.split(".");
  if (parts.length !== 4) return false;
  const octets = parts.map((part) => {
    if (!/^\d+$/.test(part)) return Number.NaN;
    return Number.parseInt(part, 10);
  });
  return octets.every((octet) => Number.isInteger(octet) && octet >= 0 && octet <= 255) && octets[0] === 127;
}

function isIpv6Loopback(host: string): boolean {
  if (host === "::1" || host === "0:0:0:0:0:0:0:1") return true;
  const dottedMapped = host.match(/^::ffff:(127(?:\.\d{1,3}){3})$/);
  if (dottedMapped) return isIpv4Loopback(dottedMapped[1] ?? "");
  const hexMapped = host.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (!hexMapped) return false;
  const high = Number.parseInt(hexMapped[1] ?? "", 16);
  const low = Number.parseInt(hexMapped[2] ?? "", 16);
  if (!Number.isInteger(high) || !Number.isInteger(low)) return false;
  const ipv4 = [
    (high >> 8) & 255,
    high & 255,
    (low >> 8) & 255,
    low & 255,
  ].join(".");
  return isIpv4Loopback(ipv4);
}

function tokenUsageFrom(payload: ChatResponse): LlmTokenUsage | undefined {
  const prompt =
    typeof payload.usage?.prompt_tokens === "number" ? payload.usage.prompt_tokens : undefined;
  const completion =
    typeof payload.usage?.completion_tokens === "number"
      ? payload.usage.completion_tokens
      : undefined;
  const total =
    typeof payload.usage?.total_tokens === "number" ? payload.usage.total_tokens : undefined;
  if (prompt === undefined && completion === undefined && total === undefined) return undefined;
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

function describe(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function truncate(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max)}...`;
}

/**
 * A GET to a local server that retries once when the pooled keep-alive
 * socket it reused had already been closed (`UND_ERR_SOCKET`, "other side
 * closed"). A server stopped after an earlier check leaves that socket in
 * the pool; on Linux the reuse fails before the close is noticed. The
 * retry opens a new connection, which is refused when the server is gone.
 */
export async function fetchLocal(url: string, init: { signal?: AbortSignal } = {}): Promise<Response> {
  const request = { ...init, redirect: modelServerRedirect(url) };
  try {
    return await fetch(url, request);
  } catch (error) {
    const code = (error as { cause?: { code?: unknown } } | undefined)?.cause?.code;
    if (code !== "UND_ERR_SOCKET" || init.signal?.aborted) throw error;
    return fetch(url, request);
  }
}

/**
 * A request to a model server on this device never follows a redirect: a
 * loopback server that answers 3xx could otherwise send a model-list read
 * or a prompt to another host. The 3xx answer is returned as it is.
 */
export function modelServerRedirect(url: string): "manual" | "follow" {
  return classifyOpenAiCompatibleEndpoint("Model server", url).isLocal ? "manual" : "follow";
}

/** A model server on this device answered with a redirect, which was not followed. */
export function isRefusedRedirect(response: Response, url: string): boolean {
  return response.status >= 300 && response.status < 400 && modelServerRedirect(url) === "manual";
}

export function redirectRefusedDetail(name: string, url: string): string {
  return `${name} at ${url} answered with a redirect to another address. OpenAdminOS does not follow redirects from a model server on this device, so nothing was sent there.`;
}

const NOT_RUNNING_CODES = new Set(["ECONNREFUSED", "ECONNRESET", "EHOSTUNREACH", "ENOTFOUND", "EADDRNOTAVAIL"]);

/**
 * A refused or unreachable loopback connection: the server is not running.
 * `fetch` puts the socket error in `cause`. A host name with both an IPv4
 * and an IPv6 address (`localhost`) fails with an AggregateError of one
 * error per address; it counts only when every address was refused.
 */
export function isConnectionRefused(error: unknown): boolean {
  type Coded = { code?: unknown; cause?: unknown; errors?: unknown };
  const notRunning = (value: unknown, depth: number): boolean => {
    if (!value || typeof value !== "object" || depth > 3) return false;
    const { code, cause, errors } = value as Coded;
    if (typeof code === "string" && NOT_RUNNING_CODES.has(code)) return true;
    if (Array.isArray(errors) && errors.length > 0) return errors.every((entry) => notRunning(entry, depth + 1));
    return notRunning(cause, depth + 1);
  };
  return notRunning(error, 0);
}
