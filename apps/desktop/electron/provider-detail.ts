import { isOllamaCloudModel } from "../src/shared/model-fit.js";
import { fetchLoopback } from "./retrieval/retrieval.js";
import { access } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

import {
  classifyOllamaEndpoint,
  classifyLemonadeEndpoint,
  classifyLmStudioEndpoint,
  fetchLocal,
  isRefusedRedirect,
  isRemoteOllamaTag,
  modelServerRedirect,
  redirectRefusedDetail,
  describeModelServerCheckFailure,
  modelServerHttpFailure,
  probeAppleFoundationLlm,
  probeClaudeCodeLlm,
  probeCodexLlm,
  probeCopilotInstallation,
  probeCopilotLlm,
  probeGeminiLlm,
  type CliProbe,
  probeLemonadeLlm,
  probeLmStudioLlm,
  beginOllamaModelRead,
  recordOllamaModelList,
  resolveLemonadeEndpoint,
  resolveLmStudioEndpoint,
  resolveOllamaEndpoint,
  resolveOllamaModel,
  ollamaModelName,
  ollamaHostEndpoint,
  type LmStudioEndpointTrust,
  type LmStudioProbeResult,
  type LmStudioProviderOptions,
} from "@openadminos/runtime";
import {
  type AzureOpenAIProviderConfig,
  providerCatalog,
  type ProviderId,
  type ProviderSummary,
} from "@openadminos/agent-sdk";



export const providerIds = new Set<ProviderId>(
  providerCatalog.map((provider) => provider.id),
);



export interface OllamaTagsResponse {
  models?: Array<{
    name?: string;
    /** Some Ollama versions name an entry here instead of in name. */
    model?: string;
    digest?: string;
    details?: { family?: string };
    /** Set for a model whose prompts this server sends to another host (Ollama Cloud, remote aliases). */
    remote_model?: string;
    remote_host?: string;
  }>;
}

// Capabilities never change for a given model digest, so a refresh does not
// need to ask again. Keyed by endpoint, name, and digest.
const ollamaCompletionSupport = new Map<string, boolean>();
const OLLAMA_TAGS_TIMEOUT_MS = 1500;
// /api/show can be slow while Ollama is cold-starting or holds many models.
const OLLAMA_SHOW_TIMEOUT_MS = 5000;



export function isProviderId(value: unknown): value is ProviderId {
  return typeof value === "string" && providerIds.has(value as ProviderId);
}



/** Options for a check run by the first-launch scan. */
export interface ScanCheckOptions {
  /** Stops the check and its requests or processes. */
  signal?: AbortSignal;
  /** Never contact an endpoint outside this device. */
  localOnly?: boolean;
  /** A CLI binary to use instead of discovery (tests). */
  binaryPath?: string;
  /** How long an HTTP check may take: the scan passes its remaining budget. */
  timeoutMs?: number;
}

/** At most this many Ollama model capability reads run at once. */
const OLLAMA_SHOW_CONCURRENCY = 4;

async function mapLimited<T, R>(items: readonly T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index]!);
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * Whether Ollama runs this model on this device right now, from a fresh
 * /api/tags read (model metadata only; nothing is loaded). False when the
 * endpoint is outside this device, the model is not listed or is
 * remote-backed, or the list cannot be read: an on-device retry that cannot
 * be confirmed is not sent.
 */
export async function ollamaModelIsOnDevice(model: string, address = resolveOllamaEndpoint(), direct = false): Promise<boolean> {
  return (await readLocalOllamaModelCloud(model, address, direct)) === false;
}

// Never let an environment proxy answer for Ollama on this device. The
// PowerShell skill also requires direct verification with custom dispatchers.
function envProxyEnabled() {
  return process.env.NODE_USE_ENV_PROXY === "1" || process.execArgv.includes("--use-env-proxy") ||
    /(?:^|\s)--use-env-proxy(?:\s|$)/.test(process.env.NODE_OPTIONS ?? "");
}

// On Ollama 0.18+ ":local" can select ":latest" even when both tags exist.
// Check the literal tag and the runtime's resolved target. When the version
// is unavailable the runtime assumes the newer interpretation, so both
// possible targets must be present and local to qualify for on-device use.
async function ollamaTagIsRemote(
  endpoint: string,
  model: string,
  entries: NonNullable<OllamaTagsResponse["models"]>,
  signal: AbortSignal,
): Promise<boolean | undefined> {
  const entry = entries.find(candidate => (candidate.name ?? candidate.model) === model);
  if (!entry) return undefined;
  if (isRemoteOllamaTag(entry, model)) return true;
  if (!model.trim().toLowerCase().endsWith(":local")) return false;
  const resolved = await resolveOllamaModel(endpoint, model, signal, async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    return (await fetchLoopback(url, "", init ?? {})).response;
  });
  if (signal.aborted) return undefined;
  const targets = entries.filter(candidate => ollamaModelName(candidate.name ?? candidate.model ?? "") === resolved);
  return targets.length ? targets.some(target => isRemoteOllamaTag(target, resolved)) : undefined;
}

/** True for a cloud model, false for an installed local model, undefined if unverifiable. */
export async function readLocalOllamaModelCloud(model: string, address = resolveOllamaEndpoint(), direct = false): Promise<boolean | undefined> {
  const endpoint = address.replace(/\/$/, "");
  if (!classifyOllamaEndpoint(endpoint).isLocal) return undefined;
  if (isOllamaCloudModel(model)) return true;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), OLLAMA_TAGS_TIMEOUT_MS);
  try {
    const response = direct || envProxyEnabled()
      ? (await fetchLoopback(endpoint, "/api/tags", { signal: controller.signal })).response
      : await fetchLocal(`${endpoint}/api/tags`, { signal: controller.signal });
    if (!response.ok) return undefined;
    const payload = (await response.json()) as OllamaTagsResponse;
    return await ollamaTagIsRemote(endpoint, model, payload.models ?? [], controller.signal);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timeout);
  }
}

export async function checkOllama(provider: ProviderSummary, options: ScanCheckOptions = {}): Promise<ProviderSummary> {
  const endpointSetting = process.env.OPENAGENTS_OLLAMA_URL !== undefined
    ? "OPENAGENTS_OLLAMA_URL"
    : ollamaHostEndpoint(process.env.OLLAMA_HOST) !== undefined
      ? "OLLAMA_HOST"
      : undefined;
  const endpoint = resolveOllamaEndpoint().replace(/\/$/, "");
  const endpointTrust = classifyOllamaEndpoint(endpoint);
  if (options.localOnly && !endpointTrust.isLocal) {
    return {
      ...provider,
      isLocal: false,
      description: "Use an Ollama-compatible endpoint outside this device. Tenant prompts leave this device when active.",
      status: "error",
      checkFailed: true,
      notContacted: true,
      detail: `Ollama is set to ${endpoint}, outside this device, so it is not checked here.`,
      models: [],
    };
  }
  const controller = new AbortController();
  // With a budget (a scan check), the tags request and the capability reads share it.
  const deadline = options.timeoutMs !== undefined ? Date.now() + options.timeoutMs : undefined;
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? OLLAMA_TAGS_TIMEOUT_MS);
  const abortFromCaller = () => controller.abort();
  options.signal?.addEventListener("abort", abortFromCaller, { once: true });
  if (options.signal?.aborted) abortFromCaller();
  const trustedProvider = endpointTrust.isLocal
    ? provider
    : {
        ...provider,
        description:
          "Use an Ollama-compatible endpoint outside this device. Tenant prompts leave this device when active.",
        isLocal: false,
      };

  const tagsUrl = `${endpoint}/api/tags`;
  let httpStatus: number | undefined;
  try {
    // Numbered before it is sent, so an adapter's read that starts later wins.
    const modelRead = beginOllamaModelRead();
    const direct = endpointTrust.isLocal && envProxyEnabled();
    const response = direct
      ? (await fetchLoopback(endpoint, "/api/tags", { signal: controller.signal })).response
      : await fetchLocal(tagsUrl, { signal: controller.signal });
    httpStatus = response.status;

    if (!response.ok) {
      return {
        ...trustedProvider,
        status: "error",
        checkFailed: true,
        detail: ollamaEndpointDetail(
          endpointTrust,
          isRefusedRedirect(response, tagsUrl)
            ? redirectRefusedDetail("Ollama", tagsUrl)
            : modelServerHttpFailure("Ollama", endpoint, response.status, { isLocal: endpointTrust.isLocal }),
        ),
        models: [],
      };
    }

    const payload = (await response.json()) as OllamaTagsResponse;
    clearTimeout(timeout);
    if (!Array.isArray(payload?.models)) throw new TypeError("The model list has an unexpected shape.");
    const installed = payload.models.map((model) => {
      const name = model?.name ?? model?.model;
      if (typeof name !== "string" || !name.trim()) throw new TypeError("A model has no name.");
      return { ...model, name };
    });
    // The family sets the think value Chat and runs send to each model. The
    // list is read on every check, so a model replaced under the same name,
    // or restored to a digest seen before, never keeps an old family.
    // A model missing from the list is forgotten, so one installed later under its name starts fresh.
    recordOllamaModelList(endpoint, installed, modelRead);
    const installedModels = installed.map((model) => model.name);
    // /api/tags also includes embedding-only models. Ask Ollama instead of
    // guessing capabilities from names, which can be arbitrary local aliases.
    let unverified = false;
    // A capability read answered with a redirect, which is not followed: its reason is shown.
    let redirectedShow: string | undefined;
    const showController = new AbortController();
    const showTimeout = setTimeout(() => showController.abort(), deadline !== undefined ? Math.max(deadline - Date.now(), 0) : OLLAMA_SHOW_TIMEOUT_MS);
    options.signal?.addEventListener("abort", () => showController.abort(), { once: true });
    const remote = new Set<string>();
    const supported = await mapLimited(installed, OLLAMA_SHOW_CONCURRENCY, async entry => {
      const { name: model, digest } = entry;
      const cloud = endpointTrust.isLocal && model.trim().toLowerCase().endsWith(":local")
        ? await ollamaTagIsRemote(endpoint, model, installed, showController.signal)
        : isRemoteOllamaTag(entry, model);
      if (cloud === undefined) {
        unverified = true;
        return false;
      }
      if (cloud) remote.add(model);
      const key = digest ? `${endpoint}\0${model}\0${digest}` : undefined;
      const known = key ? ollamaCompletionSupport.get(key) : undefined;
      if (known !== undefined) return known;
      try {
        const request: RequestInit = {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model }),
          signal: showController.signal,
          // A model server on this device never sends a capability read elsewhere.
          redirect: modelServerRedirect(`${endpoint}/api/show`),
        };
        const details = direct
          ? (await fetchLoopback(endpoint, "/api/show", request)).response
          : await fetch(`${endpoint}/api/show`, request);
        if (isRefusedRedirect(details, `${endpoint}/api/show`)) redirectedShow = redirectRefusedDetail("Ollama", `${endpoint}/api/show`);
        if (!details.ok) throw new Error("Model details unavailable");
        const data = await details.json() as { capabilities?: unknown };
        if (!Array.isArray(data.capabilities)) throw new Error("Model capabilities unavailable");
        const completion = data.capabilities.includes("completion");
        if (key) ollamaCompletionSupport.set(key, completion);
        return completion;
      } catch {
        unverified = true;
        return false;
      }
    }).finally(() => clearTimeout(showTimeout));
    const models = installedModels.filter((_, i) => supported[i]);
    // A remote-backed model is listed like a local one, but its prompts leave this device.
    const remoteModels = models.filter(model => remote.has(model));
    const capabilityWarning = models.length > 0 && redirectedShow
      ? `Some model capabilities could not be verified. ${redirectedShow} Check Ollama's endpoint and refresh providers.`
      : undefined;

    return {
      ...trustedProvider,
      status: models.length ? "connected" : "error",
      // Capabilities that could not be read are a failed check, not "no text model".
      ...(models.length === 0 && unverified ? { checkFailed: true } : {}),
      ...(capabilityWarning ? { capabilityWarning } : {}),
      detail: ollamaEndpointDetail(
        endpointTrust,
        models.length > 0
          ? `Running on ${endpoint}${capabilityWarning ? `. ${capabilityWarning}` : unverified ? ". Some model capabilities could not be verified; refresh to retry" : ""}`
          : unverified
            ? redirectedShow ?? "Ollama is running, but text-generation capabilities could not be verified. Check the server's /api/show support and refresh providers."
            : "Ollama has no text-generation models available. Install a text-generation model, then refresh providers.",
      ),
      models,
      defaultModel: models.find((model) => !remoteModels.includes(model)) ?? models[0],
      ...(remoteModels.length > 0 ? { remoteModels } : {}),
    };
  } catch (error) {
    const { notRunning, detail } = describeModelServerCheckFailure({
      name: "Ollama",
      endpoint,
      endpointSetting,
      defaultPort: "11434",
      isLocal: endpointTrust.isLocal,
      startHint: "Start Ollama with ollama serve, then try again.",
    }, error, { httpStatus, stopped: options.signal?.aborted });
    return {
      ...trustedProvider,
      status: notRunning ? "not-installed" : "error",
      ...(notRunning ? {} : { checkFailed: true }),
      ...(notRunning && (await installedOnDisk("ollama")) ? { installed: true } : {}),
      detail: ollamaEndpointDetail(endpointTrust, detail),
      models: [],
    };
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener("abort", abortFromCaller);
  }
}



export async function checkAppleFoundation(provider: ProviderSummary, options: ScanCheckOptions = {}): Promise<ProviderSummary> {
  const probe = await probeAppleFoundationLlm(options.signal ? { signal: options.signal } : {});
  if (probe.failed) {
    return { ...provider, status: "error", checkFailed: true, detail: probe.detail ?? "The Apple Foundation helper did not answer.", models: [] };
  }
  if (!probe.installed) {
    return {
      ...provider,
      status: "not-installed",
      detail:
        probe.detail ??
        "Apple Foundation helper is not available. Build OpenAdminOS on a compatible Mac.",
      models: [],
    };
  }

  if (!probe.ready) {
    return {
      ...provider,
      status: "error",
      detail:
        probe.detail ??
        "Apple Intelligence Foundation Models are not available on this Mac.",
      models: probe.models,
      defaultModel: probe.defaultModel,
    };
  }

  return {
    ...provider,
    status: "connected",
    detail: appleFoundationProbeDetail(probe),
    models: probe.models,
    defaultModel: probe.defaultModel,
  };
}



/** A local OpenAI-compatible server: LM Studio or Lemonade. */
interface LocalOpenAiServerCheck {
  id: "lm-studio" | "lemonade";
  name: string;
  resolveEndpoint(): string;
  classifyEndpoint(endpoint: string): LmStudioEndpointTrust;
  probe(options: LmStudioProviderOptions): Promise<LmStudioProbeResult>;
  notRunningDetail: string;
  /** Replaces the probe's detail when the server refuses the connection. */
  notRunningHint?: () => string;
}

const LM_STUDIO_CHECK: LocalOpenAiServerCheck = {
  id: "lm-studio",
  name: "LM Studio",
  resolveEndpoint: resolveLmStudioEndpoint,
  classifyEndpoint: classifyLmStudioEndpoint,
  probe: probeLmStudioLlm,
  notRunningDetail:
    "LM Studio isn't running or the local server is off. Start the server from LM Studio's Developer tab, then try again.",
};

const LEMONADE_CHECK: LocalOpenAiServerCheck = {
  id: "lemonade",
  name: "Lemonade",
  resolveEndpoint: resolveLemonadeEndpoint,
  classifyEndpoint: classifyLemonadeEndpoint,
  probe: probeLemonadeLlm,
  notRunningDetail: "Lemonade isn't running. Start Lemonade Server, then try again.",
  notRunningHint: () => lemonadeStartHint(),
};

/**
 * How to start Lemonade by hand, as plain text (the model choice shows it
 * as written). It installs as a system service on macOS (a launch daemon)
 * and Linux (systemd), which an app cannot start without admin rights, and
 * as a tray app on Windows.
 */
export function lemonadeStartHint(platform: NodeJS.Platform = process.platform): string {
  if (platform === "win32") return "Start Lemonade Server from the Start menu, then scan again.";
  if (platform === "darwin") return "Start it with sudo launchctl kickstart -k system/ai.lemonadeserver.server, then scan again.";
  return "Start it with sudo systemctl start lemond, then scan again.";
}

export function checkLmStudio(provider: ProviderSummary, options: ScanCheckOptions = {}): Promise<ProviderSummary> {
  return checkLocalOpenAiServer(LM_STUDIO_CHECK, provider, options);
}

export function checkLemonade(provider: ProviderSummary, options: ScanCheckOptions = {}): Promise<ProviderSummary> {
  return checkLocalOpenAiServer(LEMONADE_CHECK, provider, options);
}

async function checkLocalOpenAiServer(
  server: LocalOpenAiServerCheck,
  provider: ProviderSummary,
  options: ScanCheckOptions,
): Promise<ProviderSummary> {
  const endpoint = server.resolveEndpoint().replace(/\/$/, "");
  const endpointTrust = server.classifyEndpoint(endpoint);
  if (options.localOnly && !endpointTrust.isLocal) {
    return {
      ...provider,
      isLocal: false,
      description: `Use an ${server.name}-compatible endpoint outside this device. Tenant prompts leave this device when active.`,
      status: "error",
      checkFailed: true,
      notContacted: true,
      detail: `${server.name} is set to ${endpoint}, outside this device, so it is not checked here.`,
      models: [],
    };
  }
  const trustedProvider = endpointTrust.isLocal
    ? provider
    : {
        ...provider,
        description:
          `Use an ${server.name}-compatible endpoint outside this device. Tenant prompts leave this device when active.`,
        isLocal: false,
      };
  const probe = await server.probe({
    ...(options.signal ? { signal: options.signal } : {}),
    ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
  });

  if (!probe.ready) {
    return {
      ...trustedProvider,
      status: probe.status === "error" ? "error" : "not-installed",
      ...(probe.status === "error" ? { checkFailed: true } : {}),
      ...(probe.status !== "error" && endpointTrust.isLocal && (await installedOnDisk(server.id)) ? { installed: true } : {}),
      detail: lmStudioEndpointDetail(
        endpointTrust,
        probe.status === "not-running" && server.notRunningHint
          ? `The connection to ${server.name} on ${endpoint} was refused. ${server.notRunningHint()}`
          : probe.detail ?? server.notRunningDetail,
      ),
      models: probe.models,
      defaultModel: probe.defaultModel,
    };
  }

  return {
    ...trustedProvider,
    status: "connected",
    detail: lmStudioEndpointDetail(
      endpointTrust,
      probe.detail ?? `${server.name} server is running on ${endpoint}.`,
    ),
    models: probe.models,
    defaultModel: probe.defaultModel,
  };
}



export function checkAzureOpenAI(
  provider: ProviderSummary,
  config: AzureOpenAIProviderConfig,
): ProviderSummary {
  const endpoint = config.endpoint.trim();
  const deployment = config.deployment.trim();
  const apiVersion = config.apiVersion.trim();
  if (!endpoint || !deployment || !apiVersion || !config.hasKey) {
    return {
      ...provider,
      status: "not-installed",
      detail: "Add your Azure OpenAI endpoint, deployment, and key in Settings.",
      models: [],
    };
  }

  let host: string;
  try {
    host = new URL(endpoint).host;
  } catch {
    return {
      ...provider,
      status: "error",
      // The saved settings could not be read as an endpoint: a failed check, not "not configured".
      checkFailed: true,
      detail: "Azure OpenAI endpoint is not a valid URL. Check Settings.",
      models: [deployment],
      defaultModel: deployment,
    };
  }

  return {
    ...provider,
    status: "available",
    detail: `Configured for ${host} · deployment ${deployment} · API ${apiVersion}. Use Test to verify the key before sending tenant context.`,
    models: [deployment],
    defaultModel: deployment,
  };
}



export function appleFoundationProbeDetail(
  probe: Awaited<ReturnType<typeof probeAppleFoundationLlm>>,
): string {
  const parts = [
    probe.detail ?? "Apple Intelligence Foundation Models available locally.",
  ];
  if (typeof probe.contextSize === "number") {
    parts.push(`Context window: ${probe.contextSize.toLocaleString()} tokens`);
  }
  if (probe.supportedLanguages && probe.supportedLanguages.length > 0) {
    parts.push(`${probe.supportedLanguages.length} supported locales`);
  }
  return parts.join(" · ");
}



export function ollamaEndpointDetail(
  endpointTrust: { isLocal: boolean },
  detail: string,
): string {
  if (endpointTrust.isLocal) return detail;
  return `${detail.replace(/\.$/, "")}. Endpoint is not loopback; prompts leave this device if this provider is active.`;
}



export function lmStudioEndpointDetail(
  endpointTrust: { isLocal: boolean },
  detail: string,
): string {
  if (endpointTrust.isLocal) return detail;
  return `${detail.replace(/\.$/, "")}. Endpoint is not loopback; prompts leave this device if this provider is active.`;
}



export async function checkClaudeCode(provider: ProviderSummary, options: ScanCheckOptions = {}): Promise<ProviderSummary> {
  const probe = await probeClaudeCodeLlm({ ...(options.binaryPath ? { binaryPath: options.binaryPath } : {}), ...(options.signal ? { signal: options.signal } : {}) });
  const cli: ProviderSummary["cli"] = {
    binaryPath: probe.binaryPath, version: probe.version,
    state: !probe.installed ? "not-installed" : probe.ready ? "ready" : probe.failure ?? "request-failed",
  };
  if (!probe.installed) {
    return {
      ...provider, cli,
      status: "not-installed",
      detail: probe.detail ?? "Claude Code CLI (`claude`) is not installed or not on PATH.",
      models: [],
    };
  }

  if (!probe.ready) {
    return {
      ...provider, cli,
      status: "error",
      detail:
        probe.detail ??
        "Claude Code is installed but not authenticated. Run `claude auth login` and try again.",
      models: probe.models,
      defaultModel: probe.defaultModel,
    };
  }

  return {
    ...provider, cli,
    status: "connected",
    detail: probe.detail ?? "Authenticated through the local Claude Code CLI.",
    models: probe.models,
    defaultModel: probe.defaultModel,
  };
}



export async function checkCodex(provider: ProviderSummary, options: ScanCheckOptions = {}): Promise<ProviderSummary> {
  const probe = await probeCodexLlm({ ...(options.binaryPath ? { binaryPath: options.binaryPath } : {}), ...(options.signal ? { signal: options.signal } : {}) });
  const cli: ProviderSummary["cli"] = {
    binaryPath: probe.binaryPath, version: probe.version,
    state: !probe.installed ? "not-installed" : probe.ready ? "ready" : probe.failure ?? "request-failed",
  };
  if (!probe.installed) {
    return {
      ...provider, cli,
      status: "not-installed",
      detail: probe.detail ?? "Codex CLI (`codex`) is not installed or not on PATH.",
      models: [],
    };
  }

  if (!probe.ready) {
    return {
      ...provider, cli,
      status: "error",
      detail:
        probe.detail ??
        `Codex CLI is installed but not authenticated. Run \`codex login\` and try again.`,
      models: probe.models,
      defaultModel: probe.defaultModel,
    };
  }

  return {
    ...provider, cli,
    status: "connected",
    detail: probe.detail ?? `Authenticated via ${probe.authPath}`,
    models: probe.models,
    defaultModel: probe.defaultModel,
  };
}

export async function checkAdditionalCli(provider: ProviderSummary, options: ScanCheckOptions & { scan?: boolean } = {}): Promise<ProviderSummary> {
  const cliOptions = { ...(options.binaryPath ? { binaryPath: options.binaryPath } : {}), ...(options.signal ? { signal: options.signal } : {}) };
  // The scan reads Copilot's installation only: its full probe starts an RPC server and lists models from GitHub.
  const probe: CliProbe = provider.id === "copilot"
    ? options.scan ? await probeCopilotInstallation(cliOptions) : await probeCopilotLlm(cliOptions)
    : await probeGeminiLlm(cliOptions);
  // Labels and unavailable models come from this check only, never from an earlier one.
  const { modelLabels: _labels, unavailableModels: _unavailable, ...base } = provider;
  return {
    ...base,
    status: !probe.installed ? "not-installed" : probe.ready ? "connected" : probe.failure ? "error" : "available",
    detail: probe.detail, models: probe.models, defaultModel: probe.defaultModel,
    ...(probe.modelLabels ? { modelLabels: probe.modelLabels } : {}),
    ...(probe.unavailableModels?.length ? { unavailableModels: probe.unavailableModels } : {}),
    cli: { binaryPath: probe.binaryPath, version: probe.version, state: probe.ready ? "ready" : probe.failure ?? "check-required" },
  };
}

/** Whether a runtime is installed, from local files only: a binary on PATH or a known app location. */
export async function installedOnDisk(providerId: "ollama" | "lm-studio" | "lemonade", env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): Promise<boolean> {
  const binaries = providerId === "ollama" ? ["ollama"] : providerId === "lm-studio" ? ["lms"] : ["lemond", "lemonade"];
  const names = binaries.flatMap((binary) => (platform === "win32" ? [`${binary}.exe`, `${binary}.cmd`] : [binary]));
  const pathDirs = (env.PATH ?? "").split(delimiter).filter(Boolean);
  const home = env.HOME ?? env.USERPROFILE ?? homedir();
  const localAppData = env.LOCALAPPDATA ?? join(home, "AppData", "Local");
  const known =
    providerId === "ollama"
      ? platform === "darwin"
        ? ["/Applications/Ollama.app", "/usr/local/bin/ollama", "/opt/homebrew/bin/ollama"]
        : platform === "win32"
          ? [join(localAppData, "Programs", "Ollama", "ollama.exe")]
          : ["/usr/local/bin/ollama", "/usr/bin/ollama"]
      : providerId === "lm-studio"
        ? platform === "darwin"
          ? ["/Applications/LM Studio.app", join(home, ".lmstudio", "bin", "lms")]
          : platform === "win32"
            ? [join(localAppData, "Programs", "LM Studio", "LM Studio.exe"), join(home, ".lmstudio", "bin", "lms.exe")]
            : [join(home, ".lmstudio", "bin", "lms")]
        : // Lemonade: the macOS package's server and launch daemon, the
          // Windows installer's per-user and all-users locations, and the
          // Linux deb, rpm and snap layouts.
          platform === "darwin"
          ? ["/usr/local/bin/lemond", "/Library/LaunchDaemons/ai.lemonadeserver.server.plist"]
          : platform === "win32"
            ? [
                join(localAppData, "lemonade_server", "bin", "LemonadeServer.exe"),
                join(env.ProgramFiles ?? "C:\\Program Files", "Lemonade Server", "bin", "LemonadeServer.exe"),
              ]
            : ["/usr/bin/lemond", "/opt/bin/lemond", "/snap/bin/lemonade-server"];
  const candidates = [...known, ...pathDirs.flatMap((dir) => names.map((name) => join(dir, name)))];
  for (const candidate of candidates) {
    try {
      await access(candidate);
      return true;
    } catch {
      // Not here.
    }
  }
  return false;
}
