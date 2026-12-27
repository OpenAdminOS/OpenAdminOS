import type { MachineModelServer, RunLlmApi } from "@openadminos/agent-sdk";

import { createLemonadeLlm, lemonadeChatModelIds } from "./llm-lemonade.js";
import { createOllamaLlm, isRemoteOllamaTag } from "./llm-ollama.js";
import { createOpenAiCompatibleLlm, type OpenAiCompatibleModel, type OpenAiCompatibleServer } from "./llm-openai-compatible.js";

export type MachineModelRoute = {
  port: number;
  model: string;
} & (
  | { server: MachineModelServer; name: string }
  | { server: "pool"; apiKey: string; signal: AbortSignal }
);

const MODEL_UNAVAILABLE = "This paired-machine model is unavailable. Check the worker or restart the pool, then select an available model.";
const LM_STUDIO: OpenAiCompatibleServer = {
  name: "LM Studio on a paired machine",
  defaultEndpoint: "",
  endpointEnv: "",
  timeoutEnv: "OPENADMINOS_LM_STUDIO_TIMEOUT_MS",
  noModelMessage: MODEL_UNAVAILABLE,
  startHint: "Start the worker's local server, then try again.",
  noModelsDetail: "Load a model in LM Studio on the paired machine, then try again.",
  unlistedModelMessage: () => MODEL_UNAVAILABLE,
};
const POOL: OpenAiCompatibleServer = {
  ...LM_STUDIO,
  name: "Pooled model",
  timeoutEnv: "OPENADMINOS_MACHINES_TIMEOUT_MS",
  startHint: "Start the pool again, then retry.",
  noModelsDetail: "Start the pool and wait for it to be ready.",
  unlistedModelMessage: undefined,
};

function loopback(port: number): string {
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error(MODEL_UNAVAILABLE);
  return `http://127.0.0.1:${port}`;
}

export async function listMachineModels(
  server: MachineModelServer, port: number, transport: typeof fetch, signal?: AbortSignal,
): Promise<string[]> {
  const timeout = AbortSignal.timeout(2_000);
  const response = await transport(loopback(port) + (server === "ollama" ? "/api/tags" : "/v1/models"), {
    redirect: "error", signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error("The paired model server did not return its models. Check that its local server is running, then retry.");
  }
  const catalog = await response.json() as {
    models?: Array<{ name?: string; model?: string; remote_host?: unknown; remote_model?: unknown }>;
    data?: OpenAiCompatibleModel[];
  } | null;
  let ids: Array<string | undefined>;
  if (server === "ollama") {
    if (!Array.isArray(catalog?.models)) throw new Error(MODEL_UNAVAILABLE);
    ids = catalog.models.flatMap(entry => {
      const id = entry?.name ?? entry?.model;
      return typeof id === "string" && !isRemoteOllamaTag(entry, id) ? [id] : [];
    });
  } else {
    if (!Array.isArray(catalog?.data)) throw new Error(MODEL_UNAVAILABLE);
    const models = catalog.data.filter(Boolean);
    ids = server === "lemonade" ? lemonadeChatModelIds(models) : models.map(entry => entry.id);
  }
  return [...new Set(ids.filter((id): id is string => typeof id === "string" && id.length > 0))];
}

export function createMachinesLlm(
  defaultModel: string | undefined,
  resolve: (id: string) => Promise<MachineModelRoute>,
  directFetch: typeof fetch,
): RunLlmApi {
  const select = async (id: string | undefined) => {
    if (!id) throw new Error(MODEL_UNAVAILABLE);
    const route = await resolve(id);
    const endpoint = loopback(route.port);
    const model = route.model;
    const transport: typeof fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.origin !== endpoint || url.username || url.password) return Promise.reject(new Error(MODEL_UNAVAILABLE));
      if (route.server !== "pool") return directFetch(input, { ...init, redirect: "error" });
      route.signal.throwIfAborted();
      const headers = new Headers(init?.headers);
      headers.set("authorization", `Bearer ${route.apiKey}`);
      return directFetch(input, {
        ...init, headers, redirect: "error",
        signal: init?.signal ? AbortSignal.any([route.signal, init.signal]) : route.signal,
      });
    };
    const shared = { defaultModel: model, fetchImpl: transport };
    if (route.server === "ollama") {
      const beforeSend = async () => {
        const models = await listMachineModels("ollama", route.port, transport).catch((): string[] => []);
        if (!models.includes(model)) {
          throw new Error(`OpenAdminOS could not verify that this model runs locally on ${route.name}. Choose a downloaded Ollama model there and try again.`);
        }
      };
      return { id, route, beforeSend, llm: createOllamaLlm({ endpoint, ...shared }) };
    }
    const options = { endpoint: `${endpoint}/v1`, ...shared };
    const llm = route.server === "lemonade" ? createLemonadeLlm(options)
      : createOpenAiCompatibleLlm(route.server === "pool" ? POOL : LM_STUDIO, options);
    return { id, route, llm };
  };
  return {
    available: true,
    defaultModel,
    streamsIncrementally: true,
    async contextWindow(id = defaultModel) {
      const { llm } = await select(id);
      return llm.contextWindow?.();
    },
    async acceptsImages(id = defaultModel) {
      const { llm } = await select(id);
      return await llm.acceptsImages?.() ?? false;
    },
    async complete(opts) {
      const { id, route, llm, beforeSend } = await select(opts.model ?? defaultModel);
      try {
        const result = await llm.complete({
          ...opts, model: route.model,
          beforeOllamaSend: beforeSend && (async () => { await opts.beforeOllamaSend?.(); await beforeSend(); }),
        });
        return { ...result, model: id };
      } catch (error) {
        if (route.server === "pool") route.signal.throwIfAborted();
        throw error;
      }
    },
    async *stream(opts) {
      const { id, route, llm, beforeSend } = await select(opts.model ?? defaultModel);
      try {
        const options = {
          ...opts, model: route.model,
          beforeOllamaSend: beforeSend && (async () => { await opts.beforeOllamaSend?.(); await beforeSend(); }),
        };
        for await (const chunk of llm.stream(options)) yield { ...chunk, model: id };
      } catch (error) {
        if (route.server === "pool") route.signal.throwIfAborted();
        throw error;
      }
    },
  };
}
