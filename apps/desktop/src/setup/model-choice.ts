import { OLLAMA_CLOUD_NAME, activeModelProvider, machineTrustLabel, providerForModel, providerModelLabel, resolveProviderDefaultModel } from "@openadminos/agent-sdk";
import { MODEL_CHOICE_COPY, PROVIDER_TOOL_NAMES, promptsGoTo } from "../copy";
import type { ModelScanOutcome, ModelScanProbe, ProviderId, ProviderSummary } from "../shared/openAdminOS";
import { PROVIDER_STATUS_LABELS, providerDisplayStatus } from "../shared/provider-status";

/**
 * The one choice of what answers in Chat (mockup 32, section B), shared by
 * the first-launch scan and the in-Chat model choice so both show the same
 * rows the same way: models on this device first, then signed-in tools,
 * each hosted row saying where prompts go.
 */

/** What the primary button does for the chosen row. */
export type ChoiceAction =
  /** A ready model: select it if needed, then open Chat. */
  | "open"
  /** Installed but not running: start it, then open Chat once it answers. */
  | "start"
  /** A signed-in hosted tool: select it, then open Chat. */
  | "use"
  /** Ollama without a model: set up OpenAdmin 8B. */
  | "get-model"
  /** LM Studio without a loaded model, or Lemonade not running or without a chat model: scan again after fixing it. */
  | "rescan"
  | "sign-in";

export interface ChoiceOption {
  providerId: ProviderId;
  name: string;
  where: "local" | "hosted";
  /** "On this device. ..." for local rows; "Prompts go to ..." for hosted rows. */
  whereLine: string;
  /** The provider status label shown on the right. */
  state: string;
  action: ChoiceAction;
  signInCommand?: string;
  /** The model Chat answers with, when known. */
  model?: string;
  /** The row cannot be chosen in its current state. */
  unavailable?: boolean;
  /** Its endpoint is outside this device and was not contacted: no Retry, the reason points to Settings. */
  notContacted?: true;
  /** A finished check found it cannot answer (IT set a model this account cannot use): no Retry, the reason says what to do. */
  noRetry?: true;
}

const LOCAL_ORDER: readonly ProviderId[] = ["ollama", "lm-studio", "lemonade", "apple-foundation", "windows-ai", "machines"];
const HOSTED_ORDER: readonly ProviderId[] = ["anthropic", "openai", "copilot", "gemini", "azure-openai"];
const SIGN_IN_COMMANDS: Partial<Record<ProviderId, string>> = {
  anthropic: "claude auth login",
  openai: "codex login",
  copilot: "copilot login",
  gemini: "gemini",
};
const order = (id: ProviderId) => {
  const local = LOCAL_ORDER.indexOf(id);
  if (local >= 0) return local;
  const hosted = HOSTED_ORDER.indexOf(id);
  return hosted >= 0 ? LOCAL_ORDER.length + hosted : 99;
};

export function isOpenAdmin8B(model: string | undefined): boolean {
  return Boolean(model && /(^|\/)openadmin-8b(:|$)/.test(model));
}

/** "OpenAdmin 8B" for the OpenAdmin model, the model name otherwise. */
export function modelDisplayName(model: string | undefined): string | undefined {
  if (!model) return undefined;
  if (model === "windows-language-model") return "Windows language model";
  return isOpenAdmin8B(model) ? "OpenAdmin 8B" : model;
}

export function toolName(id: ProviderId, fallback: string): string {
  return fallback === OLLAMA_CLOUD_NAME ? fallback : PROVIDER_TOOL_NAMES[id] ?? fallback;
}

function signedOutOption(providerId: ProviderId, name: string): ChoiceOption {
  const signInCommand = SIGN_IN_COMMANDS[providerId];
  return {
    providerId,
    name,
    where: "hosted",
    whereLine: [promptsGoTo({ id: providerId, name }) + ".", !signInCommand && MODEL_CHOICE_COPY.signInInTerminal(name)].filter(Boolean).join(" "),
    state: PROVIDER_STATUS_LABELS["signed-out"],
    action: "sign-in",
    unavailable: true,
    ...(signInCommand ? { signInCommand } : {}),
    ...(providerId === "gemini" ? { noRetry: true as const } : {}),
  };
}

/** The scan's found rows as choices. Not-found rows and refused off-device endpoints are not choices. */
export function optionsFromProbes(
  probes: readonly ModelScanProbe[],
  outcome: ModelScanOutcome | undefined,
): ChoiceOption[] {
  const chosenModel = outcome && "model" in outcome ? outcome.model : undefined;
  const options: ChoiceOption[] = [];
  for (const probe of probes) {
    if (probe.state === "checking" || probe.state === "not-found" || probe.notContacted) continue;
    const name = toolName(probe.providerId, probe.name);
    if (probe.state === "could-not-check" || probe.state === "unavailable") {
      const unavailable = probe.state === "unavailable";
      options.push({
        providerId: probe.providerId,
        name,
        where: probe.where,
        whereLine: [probe.facts[0] ?? (unavailable ? MODEL_CHOICE_COPY.unavailableLine(name) : MODEL_CHOICE_COPY.couldNotCheckLine(name)), probe.where === "hosted" && promptsGoTo({ id: probe.providerId, name }) + "."].filter(Boolean).join(" "),
        state: probe.summary,
        action: probe.where === "local" ? "start" : "use",
        unavailable: true,
        ...(unavailable ? { noRetry: true as const } : {}),
      });
      continue;
    }
    if (probe.where === "local") {
      const model = outcome && "providerId" in outcome && outcome.providerId === probe.providerId && chosenModel ? chosenModel : probe.models.find(isOpenAdmin8B) ?? probe.models[0];
      if (probe.ready) {
        const whereLine = probe.providerId === "machines"
          ? [model ? providerModelLabel(probe, model) : undefined, probe.facts[0]].filter(Boolean).join(" · ")
          : MODEL_CHOICE_COPY.localReady(modelDisplayName(model));
        options.push({ providerId: probe.providerId, name, where: "local", whereLine, state: probe.summary, action: "open", ...(model ? { model } : {}) });
      } else if (probe.summary === PROVIDER_STATUS_LABELS["not-running"] && probe.providerId === "lemonade") {
        // The scan names the command for this OS.
        options.push({ providerId: "lemonade", name, where: "local", whereLine: MODEL_CHOICE_COPY.localStartLemonade(probe.facts[0]), state: probe.summary, action: "rescan" });
      } else if (probe.summary === PROVIDER_STATUS_LABELS["not-running"]) {
        options.push({ providerId: probe.providerId, name, where: "local", whereLine: MODEL_CHOICE_COPY.localStart(probe.providerId), state: probe.summary, action: "start" });
      } else {
        // Running without a model it can answer with.
        options.push({
          providerId: probe.providerId,
          name,
          where: "local",
          whereLine:
            probe.providerId === "ollama"
              ? MODEL_CHOICE_COPY.localGetModel
              : probe.providerId === "lemonade"
                ? MODEL_CHOICE_COPY.localDownloadLemonadeModel
                : MODEL_CHOICE_COPY.localLoadModel,
          state: probe.summary,
          action: probe.providerId === "ollama" ? "get-model" : "rescan",
        });
      }
      continue;
    }
    if (probe.summary === PROVIDER_STATUS_LABELS["signed-out"]) {
      options.push(signedOutOption(probe.providerId, name));
      continue;
    }
    options.push({
      providerId: probe.providerId,
      name,
      where: "hosted",
      whereLine: promptsGoTo({ id: probe.providerId, name }),
      state: probe.summary,
      action: "use",
    });
  }
  return options.sort((a, b) => order(a.providerId) - order(b.providerId));
}

/**
 * The same choices from the provider list, for Chat's model choice. A
 * runtime that is not installed is offered as OpenAdmin 8B on Ollama; a
 * provider whose check failed is a could not check row with Retry.
 */
export function optionsFromProviders(
  providers: readonly ProviderSummary[],
  activeModelByProviderId?: Partial<Record<ProviderId, string>>,
): ChoiceOption[] {
  const options: ChoiceOption[] = [];
  for (const endpoint of providers) {
    const provider = activeModelProvider(endpoint, activeModelByProviderId);
    const name = toolName(provider.id, provider.name);
    // The same readiness the send path uses: a runtime without a model it can answer with is not ready.
    const status = providerDisplayStatus(provider);
    const ready = status === "ready";
    const label = PROVIDER_STATUS_LABELS[status];
    // An endpoint the scan refused to contact stays not contacted: Retry would contact it.
    if (!ready && provider.notContacted) {
      options.push({
        providerId: provider.id,
        name,
        where: "hosted",
        whereLine: provider.detail ?? MODEL_CHOICE_COPY.notCheckedLine(name),
        state: label,
        action: "use",
        unavailable: true,
        notContacted: true,
      });
      continue;
    }
    // A check that failed is could not check with its reason, for every provider, as in the scan.
    if (status === "could-not-check") {
      const reason = provider.detail ?? MODEL_CHOICE_COPY.couldNotCheckLine(name);
      options.push({
        providerId: provider.id,
        name,
        where: provider.isLocal ? "local" : "hosted",
        // Retry reads Gemini's install again; an earlier failed request (the CLI started and
        // lists its model) stays until a Test. A CLI that did not start lists none: Retry fixes that.
        whereLine: [reason, provider.id === "gemini" && provider.models.length > 0 && MODEL_CHOICE_COPY.geminiTestHint, !provider.isLocal && promptsGoTo({ id: provider.id, name }) + "."].filter(Boolean).join(" "),
        state: label,
        action: provider.isLocal ? "start" : "use",
        unavailable: true,
      });
      continue;
    }
    if (provider.isLocal) {
      if (ready) {
        const model = resolveProviderDefaultModel(provider, activeModelByProviderId).model;
        const whereLine = provider.id === "machines" ? machineTrustLabel(providerForModel(provider, model)) : MODEL_CHOICE_COPY.localReady(modelDisplayName(model));
        options.push({ providerId: provider.id, name, where: "local", whereLine, state: label, action: "open", ...(model ? { model } : {}) });
      } else if (provider.id === "windows-ai" && provider.windowsAiSetup) {
        options.push({ providerId: provider.id, name, where: "local", whereLine: provider.detail ?? "Set up Windows AI in Settings → Providers.", state: label, action: "rescan", unavailable: true, noRetry: true });
      } else if (provider.status === "connected" && provider.id === "lm-studio") {
        // Running without a loaded model: the scan's recovery.
        options.push({ providerId: "lm-studio", name, where: "local", whereLine: MODEL_CHOICE_COPY.localLoadModel, state: label, action: "rescan" });
      } else if (provider.status === "connected" && provider.id === "lemonade") {
        options.push({ providerId: "lemonade", name, where: "local", whereLine: MODEL_CHOICE_COPY.localDownloadLemonadeModel, state: label, action: "rescan" });
      } else if (provider.installed && provider.id === "lemonade") {
        // The provider check names the command for this OS.
        options.push({ providerId: "lemonade", name, where: "local", whereLine: MODEL_CHOICE_COPY.localStartLemonade(provider.detail), state: label, action: "rescan" });
      } else if (provider.status === "connected" && provider.id === "ollama") {
        options.push({ providerId: "ollama", name, where: "local", whereLine: MODEL_CHOICE_COPY.localGetModel, state: label, action: "get-model" });
      } else if (provider.installed && (provider.id === "ollama" || provider.id === "lm-studio")) {
        options.push({ providerId: provider.id, name, where: "local", whereLine: MODEL_CHOICE_COPY.localStart(provider.id), state: label, action: "start" });
      } else if (provider.id === "ollama") {
        options.push({ providerId: "ollama", name, where: "local", whereLine: MODEL_CHOICE_COPY.localGetModel, state: label, action: "get-model" });
      }
      continue;
    }
    if (status === "signed-out") {
      options.push(signedOutOption(provider.id, name));
      continue;
    }
    const signedIn = provider.status === "connected" || provider.cli?.state === "ready";
    if (!signedIn && !(provider.id === "azure-openai" && ready)) continue;
    // Signed in, but a finished check says it cannot answer, such as a model IT set that this
    // account cannot use. The send path refuses it, so the row says why instead of offering it.
    if (!ready && provider.status === "error") {
      options.push({
        providerId: provider.id,
        name,
        where: "hosted",
        whereLine: `${provider.detail ?? MODEL_CHOICE_COPY.unavailableLine(name)} ${promptsGoTo({ id: provider.id, name })}.`,
        state: label,
        action: "use",
        unavailable: true,
        noRetry: true,
      });
      continue;
    }
    options.push({
      providerId: provider.id,
      name,
      where: "hosted",
      whereLine: promptsGoTo({ id: provider.id, name }),
      state: label,
      action: "use",
    });
  }
  return options.sort((a, b) => order(a.providerId) - order(b.providerId));
}

/**
 * The row selected when the choice opens: the first model on this device
 * that can answer or be started, then one that needs a model. A hosted
 * tool is never preselected; it takes one explicit choice.
 */
export function preselect(options: readonly ChoiceOption[]): ProviderId | null {
  const local = options.filter((option) => option.where === "local" && !option.unavailable);
  return (
    local.find((option) => option.action === "open" || option.action === "start") ??
    local[0]
  )?.providerId ?? null;
}

/** The primary button's label follows the chosen row. */
export function actionLabel(option: ChoiceOption | undefined, activeProviderId?: ProviderId, place: "scan" | "first-run" | "chat" = "scan"): string {
  if (!option || option.action === "sign-in") return MODEL_CHOICE_COPY.chooseModel;
  switch (option.action) {
    case "open":
      if (option.providerId === activeProviderId && place !== "chat") {
        return place === "first-run" ? MODEL_CHOICE_COPY.continue : MODEL_CHOICE_COPY.openChat;
      }
      return MODEL_CHOICE_COPY.use(modelDisplayName(option.model) ?? option.name);
    case "start":
      if (place === "first-run") return MODEL_CHOICE_COPY.startAndContinue(option.name);
      return place === "chat" ? MODEL_CHOICE_COPY.start(option.name) : MODEL_CHOICE_COPY.startAndOpen(option.name);
    case "get-model":
      return MODEL_CHOICE_COPY.getOpenAdmin;
    case "rescan":
      return MODEL_CHOICE_COPY.scanAgain;
    default:
      return MODEL_CHOICE_COPY.use(option.name);
  }
}

/** The 12 px note under the primary button. */
export function actionNote(option: ChoiceOption | undefined): string | undefined {
  if (!option) return undefined;
  if (option.action === "start") return MODEL_CHOICE_COPY.keepsRunning(option.name);
  if (option.action === "use") return option.providerId === "azure-openai" ? MODEL_CHOICE_COPY.usesAzure : MODEL_CHOICE_COPY.usesSignIn(option.name);
  if (option.action === "get-model") return MODEL_CHOICE_COPY.getOpenAdminNote;
  return undefined;
}
