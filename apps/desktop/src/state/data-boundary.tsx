import { REDACTION_CATEGORIES, activeOrganizationOf, isSophosRegionHost, machineTrustDetail, providerForModel } from "@openadminos/agent-sdk";
import {
  createContext,
  useContext,
  useMemo,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";

import { LOCAL_PROMPTS_COPY, deriveToolHostsCopy, modelTrustNote, deriveTrustCopy, promptsGoTo, providerDataLocation, providerDataLocationDetail } from "../copy";

/** Voice runs on OpenAI's own service, not Codex; the same line as PR #175. */
const VOICE_LOCATION_DETAIL = "Processing follows your OpenAI workspace's data residency setting.";
import { providerModelLabel, resolveProviderDefaultModel, tenantsNamedByOrganization, type AppState } from "../shared/openAdminOS";
import { PROVIDER_STATUS_LABELS, providerDisplayStatus } from "../shared/provider-status";
import { useAppState } from "./AppStateContext";

export type DataBoundary =
  | {
      kind: "none";
      label: string;
      model?: undefined;
      tooltip: string;
      isVoiceHosted: false;
    }
  | {
      kind: "local";
      label: string;
      model?: string;
      /** Status strip segment naming the MCP hosts that receive tool queries. */
      toolHosts?: string;
      /** Composer sentence naming every MCP host. */
      toolHostsNote?: string;
      /** Status strip segment for a local model with no reference enabled. */
      note?: string;
      tooltip: string;
      isVoiceHosted: false;
    }
  | {
      kind: "hosted";
      label: string;
      model?: string;
      /** Who sees the prompt with this model, for a Copilot Fusion tier. */
      modelNote?: string;
      redactionNote?: string;
      toolHosts?: string;
      toolHostsNote?: string;
      tooltip: string;
      isVoiceHosted: boolean;
      /** The provider that receives hosted voice audio, when voice is on. */
      voiceProvider?: string;
      /** Where hosted voice sends audio, from the shared location function. */
      voiceLocation?: string;
    };

interface DataBoundaryContextValue {
  boundary: DataBoundary;
  setVoiceHosted: Dispatch<SetStateAction<boolean>>;
}

/**
 * Hosts of the installed, enabled MCP servers that Chat queries can reach.
 * None when the model is too small for tool use: it is never offered the
 * tools, so it never sends a query to them.
 */
export function chatToolHosts(state: Pick<AppState, "mcpServers" | "chatToolUse">): string[] {
  if (state.chatToolUse?.available === false) return [];
  // A server missing one of its offered tools is skipped by Chat, so it receives nothing.
  // Two servers on one host are one destination.
  return [
    ...new Set(
      (state.mcpServers ?? [])
        .filter((server) => server.installed && server.enabled && !server.missingTools?.length)
        .flatMap((server) => server.kind === "local" || (server.auth === "microsoft-sign-in" &&
          (!server.organization?.connected || !server.tools.some(tool => !tool.unavailable))) ? [] : [server.host]),
    ),
  ];
}

export function sophosToolHost(state: Pick<AppState, "tenants" | "organizations" | "activeTenantId" | "sophosConnections">): string | undefined {
  const organization = activeOrganizationOf(state);
  const connection = state.sophosConnections?.find((entry) => entry.organizationId === organization?.id);
  return isSophosRegionHost(connection?.host) ? connection.host : undefined;
}

function toolHostsForBoundary(state: AppState) {
  const references = deriveToolHostsCopy(chatToolHosts(state));
  const host = state.chatToolUse?.available === false ? undefined : sophosToolHost(state);
  if (!host) return references;
  const hosts = deriveToolHostsCopy([host, ...chatToolHosts(state)])!;
  const detail = `Sophos Central tool requests send tenant identifiers and endpoint or query parameters to ${host}.`;
  return {
    strip: hosts.strip,
    detail: references ? `${detail} ${references.detail}` : detail,
    composer: references ? `${detail} ${references.composer}` : detail,
  };
}

/**
 * The status strip's boundary for an app state: the one place that decides
 * what the strip says about the model and where prompts go. The reach map
 * on Connections is tested against it.
 */
export function deriveDataBoundary(state: AppState, voiceHosted = false): DataBoundary {
  // Named by its organization, as the switcher and Chat name it.
  const activeTenant = state.activeTenantId
    ? tenantsNamedByOrganization(state).find((tenant) => tenant.id === state.activeTenantId)
    : undefined;
  const endpoint = state.providers.find((entry) => entry.id === state.activeProviderId);
  const resolved = resolveProviderDefaultModel(
    endpoint,
    state.activeModelByProviderId,
  ).model;
  const provider = providerForModel(endpoint, resolved);
  // Shown as admins know it ("Copilot Fusion High"), not as its id.
  const model = resolved ? providerModelLabel(provider, resolved) : undefined;
  const modelNote = provider && resolved ? modelTrustNote(provider.id, resolved) : undefined;

  if (voiceHosted) {
    // Hosted voice names its own destination, says whether tenant data is
    // in scope, and keeps a local chat model honest.
    // A hosted chat model and references stay named alongside voice.
    const chatLocal = provider?.isLocal === true;
    const chatHosted = Boolean(provider && !provider.isLocal && providerDisplayStatus(provider) === "ready");
    const hosts = toolHostsForBoundary(state);
    const chatSentence = chatHosted && provider ? ` ${promptsGoTo(provider, Boolean(activeTenant))}.` : "";
    return {
      kind: "hosted",
      label: chatHosted && provider ? `Voice · OpenAI and ${provider.name}` : "Voice · OpenAI",
      model: "GPT-Live-1",
      voiceProvider: "OpenAI",
      voiceLocation: "OpenAI",
      ...(hosts ? { toolHosts: hosts.strip, toolHostsNote: hosts.composer } : {}),
      tooltip: `${novaVoiceSentence(Boolean(activeTenant), chatLocal && provider?.id !== "machines" ? provider?.name : undefined)}${chatSentence} Nova voice audio and shared context are active.${provider?.id === "machines" ? ` ${machineTrustDetail(provider)}` : ""}${hosts ? ` ${hosts.detail}` : ""}`,
      isVoiceHosted: true,
    };
  }

  if (!provider || providerDisplayStatus(provider) !== "ready") {
    const trust = deriveTrustCopy({
      scope: { tenantNames: activeTenant ? [activeTenant.displayName] : [] },
    });
    return {
      kind: "none",
      label: provider ? PROVIDER_STATUS_LABELS[providerDisplayStatus(provider)] : "No model",
      tooltip: provider && !provider.isLocal ? `${trust.confirmBody} ${promptsGoTo(provider)}.` : trust.confirmBody,
      isVoiceHosted: false,
    };
  }

  const hosts = toolHostsForBoundary(state);
  const trust = deriveTrustCopy({
    provider,
    ...(model ? { model } : {}),
    scope: { tenantNames: activeTenant ? [activeTenant.displayName] : [] },
    noTenant: !activeTenant,
    toolHosts: [...chatToolHosts(state), ...(state.chatToolUse?.available === false ? [] : [sophosToolHost(state) ?? ""].filter(Boolean))],
  });
  const toolHosts = hosts ? { toolHosts: hosts.strip, toolHostsNote: hosts.composer } : {};
  const toolDetail = hosts ? ` ${hosts.detail}` : "";
  if (provider.isLocal) {
    const paired = provider.id === "machines";
    return {
      kind: "local",
      label: paired ? trust.strip : `Local · ${provider.name}`,
      ...(model ? { model } : {}),
      ...toolHosts,
      ...(hosts || paired ? {} : { note: LOCAL_PROMPTS_COPY }),
      tooltip: `${paired ? `${trust.boundary} ` : `${provider.name}${model ? ` using ${model}` : ""}. `}${trust.storage}${toolDetail}`,
      isVoiceHosted: false,
    };
  }
  const redaction = state.redaction;
  const redactionNote = !redaction ? undefined : !redaction.enabled ? "Identifier redaction off"
    : REDACTION_CATEGORIES.some(category => category !== "posture" && redaction.categories[category])
      ? "Selected identifiers replaced before sending"
      : "Identifier categories off";
  return {
    kind: "hosted",
    ...(redactionNote ? { redactionNote } : {}),
    label: `Hosted · ${providerDataLocation(provider)}`,
    ...(model ? { model } : {}),
    ...(modelNote ? { modelNote } : {}),
    ...toolHosts,
    // The tooltip adds what the location depends on (the account, the workspace, the deployment type).
    tooltip: `${trust.boundary ?? trust.strip}${providerDataLocationDetail(provider) ? ` ${providerDataLocationDetail(provider)}` : ""}${modelNote ? ` ${modelNote}.` : ""}${redactionNote ? ` ${redactionNote}.` : ""}${toolDetail}`,
    isVoiceHosted: false,
  };
}

const DataBoundaryContext = createContext<DataBoundaryContextValue | undefined>(undefined);

export function DataBoundaryProvider({ children }: { children: ReactNode }) {
  const { state } = useAppState();
  const [voiceHosted, setVoiceHosted] = useState(false);

  const boundary = useMemo<DataBoundary>(() => deriveDataBoundary(state, voiceHosted), [state, voiceHosted]);

  const value = useMemo(
    () => ({ boundary, setVoiceHosted }),
    [boundary],
  );
  return <DataBoundaryContext.Provider value={value}>{children}</DataBoundaryContext.Provider>;
}

export function useDataBoundary(): DataBoundaryContextValue {
  const value = useContext(DataBoundaryContext);
  if (!value) throw new Error("useDataBoundary must be used within DataBoundaryProvider.");
  return value;
}

export function useDataBoundaryOptional(): DataBoundaryContextValue | undefined {
  return useContext(DataBoundaryContext);
}

/**
 * What hosted Nova voice sends, as the strip tooltip, the composer and the
 * reach map say it: voice audio and prompts, tenant data only with an
 * organization, its web searches, and a local chat model that stays on
 * this device. Voice goes to OpenAI's own service, never through Codex.
 */
export function novaVoiceSentence(hasOrganization: boolean, localChatModel?: string): string {
  const base = hasOrganization
    ? "Voice audio, prompts and tenant data go to OpenAI."
    : "Voice audio and prompts go to OpenAI. No organization is active, so no tenant data is sent.";
  const local = localChatModel ? ` The chat model, ${localChatModel}, stays on this device.` : "";
  return `${base} ${VOICE_LOCATION_DETAIL} Nova's web searches also go to OpenAI.${local}`;
}
