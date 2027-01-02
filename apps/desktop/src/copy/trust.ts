import { machineTrustDetail, machineTrustLabel, OLLAMA_CLOUD_LOCATION, OLLAMA_CLOUD_NAME, type ProviderSummary } from "@openadminos/agent-sdk";

export function pairedInferenceCopy(provider?: Pick<ProviderSummary, "remoteMachines" | "machinePoolSelected">): string {
  return provider?.remoteMachines?.length
    ? machineTrustDetail(provider)
    : "Inference uses your paired machines over an encrypted link.";
}

export interface TrustScope {
  tenantNames: string[];
}

export interface TrustAttachments {
  workspaceTitle?: string;
  evidenceCount?: number;
  noteCount?: number;
  includesInstructions?: boolean;
}

export interface TrustCopyInput {
  provider?: Pick<ProviderSummary, "name" | "isLocal"> & Partial<Pick<ProviderSummary, "id" | "remoteMachines" | "machinePoolSelected">>;
  /** No organization is active: no tenant context exists to send. */
  noTenant?: boolean;
  model?: string;
  scope?: TrustScope;
  attachments?: TrustAttachments;
  /** Hosts of enabled MCP servers that receive tool queries written from the admin's current question. */
  toolHosts?: readonly string[];
}

export interface ToolHostsCopy {
  /** Short status strip segment, for example "tool queries to learn.microsoft.com +2". */
  strip: string;
  /** Tooltip sentences naming every host. */
  detail: string;
  /** Composer line naming every host. */
  composer: string;
}

/** The local composer line. With MCP tools on, only the model and the tenant data stay local: words from the question can leave. */
export const LOCAL_BOUNDARY_COPY = {
  plain: "Local model. Tenant data and prompts stay on this device.",
  withTools: "Local model. Graph and cache data stay on this device.",
  /** Local model, nothing connected and no reference added. */
  noTenant: "Local model. No organization. Questions and answers stay on this device.",
} as const;

/** The status strip segment for a local model with no reference enabled. */
export const LOCAL_PROMPTS_COPY = "tenant data and prompts stay here";

/**
 * Where a hosted provider sends prompts, as the status strip, the composer
 * and the hosted confirmation name it, with a detail line for tooltips.
 */
// Decided by the maintainer on 2026-11-09 (second decision, refined): where
// prompts are processed depends on the admin's own account, workspace or
// deployment, so the label says who sets it and the detail says what the
// options are. For a CLI the CLI decides the channel: Claude Code can use
// Anthropic, Amazon Bedrock or Google Vertex, and Codex the endpoint its
// configuration selects. PR #174 uses the same values.
const HOSTED_DATA_LOCATIONS: Readonly<Record<string, { label: string; detail?: string; through?: true }>> = {
  anthropic: {
    label: "Claude Code · location set by your account",
    detail:
      "Claude Code sends prompts to Anthropic, or to Amazon Bedrock or Google Vertex if its settings select them. On Anthropic's API, inference can run in any region by default and data at rest stays in the US; a workspace can restrict inference to the US.",
    through: true,
  },
  openai: {
    label: "Codex · location set by your account",
    detail: "Codex sends prompts to OpenAI, or to the endpoint its configuration selects. Processing follows your workspace's data residency setting.",
    through: true,
  },
  "azure-openai": {
    label: "Azure OpenAI · location set by your deployment type",
    detail:
      "Global deployments can process in any Azure region, Data Zone deployments within the US, EU or Asia Pacific, Standard deployments within your resource's geography.",
  },
  // Labels name the tool, not the vendor API; a CLI is the way prompts leave.
  copilot: { label: "GitHub Copilot CLI · location not stated", through: true },
  gemini: { label: "Gemini CLI · location not stated", through: true },
};

/** The short label: the status strip, the composer model chip and the confirmation's "Goes to". */
export function providerDataLocation(provider: Pick<ProviderSummary, "name"> & Partial<Pick<ProviderSummary, "id">>): string {
  if (provider.id === "ollama" && provider.name === OLLAMA_CLOUD_NAME) return OLLAMA_CLOUD_LOCATION;
  return (provider.id && HOSTED_DATA_LOCATIONS[provider.id]?.label) || `${provider.name} · location not stated`;
}

/**
 * The sentence that says where prompts go, for the scan rows, the composer
 * and the boundary line. A CLI is named as the way prompts leave this device
 * ("Prompts leave this device through Claude Code; location set by your
 * account"); an API is named as the place ("Prompts go to Azure OpenAI ·
 * location set by your deployment type").
 */
export function promptsGoTo(provider: Pick<ProviderSummary, "name"> & Partial<Pick<ProviderSummary, "id">>, withTenantData = false): string {
  const entry = provider.id ? HOSTED_DATA_LOCATIONS[provider.id] : undefined;
  const what = withTenantData ? "Prompts and tenant data" : "Prompts";
  if (provider.id === "ollama" && provider.name === OLLAMA_CLOUD_NAME) return `${what} are sent to ollama.com for processing by Ollama Cloud`;
  if (entry?.through) {
    const [through, where] = entry.label.split(" · ");
    return `${what} leave this device through ${through}; ${where}`;
  }
  return `${what} go to ${providerDataLocation(provider)}`;
}

/**
 * What a Copilot Fusion entry says about who sees the prompt. GitHub picks
 * the models: Standard uses one per task, High and Max can have one model
 * draft and others review it.
 */
const FUSION_NOTES: Readonly<Record<string, string>> = {
  "fusion-standard": "GitHub picks the model for each prompt",
  "fusion-high": "Several models may see each prompt",
  "fusion-max": "Several models may see each prompt",
};

export function modelTrustNote(providerId: string, model: string): string | undefined {
  return providerId === "copilot" && Object.hasOwn(FUSION_NOTES, model) ? FUSION_NOTES[model] : undefined;
}

/** Settings' Copilot details, under the models, when Fusion is offered. */
export const COPILOT_FUSION_DETAIL =
  "Copilot Fusion chooses the models for each prompt from a pool GitHub can change. Standard uses one model per task. High and Max can have one model draft and others review, so several models can see the prompt. Each model is billed at its own rate.";

/** A CLI that decides its own channel: name the tool, not a company, as where prompts go. */
export function sendsThroughTool(provider: Partial<Pick<ProviderSummary, "id">>): boolean {
  return Boolean(provider.id && HOSTED_DATA_LOCATIONS[provider.id]?.through);
}

/** The detail behind the label: tooltips, the hosted send confirmation and "What ran". */
export function providerDataLocationDetail(provider: Partial<Pick<ProviderSummary, "id">>): string | undefined {
  return provider.id ? HOSTED_DATA_LOCATIONS[provider.id]?.detail : undefined;
}

export interface DerivedTrustCopy {
  strip: string;
  boundary?: string;
  confirmTitle: string;
  confirmBody: string;
  storage: string;
  isLocal: boolean;
  toolHosts?: ToolHostsCopy;
}

function listHosts(hosts: readonly string[]): string {
  if (hosts.length <= 2) return hosts.join(" and ");
  return `${hosts.slice(0, -1).join(", ")} and ${hosts.at(-1)}`;
}

export const MICROSOFT_ADMIN_HOST = "mcp.svc.cloud.microsoft";
export const ADMIN_DISCLOSURE = `Graph paths, filters and search phrases can include tenant names and IDs. They go to Microsoft at ${MICROSOFT_ADMIN_HOST} with your Microsoft sign-in. With a hosted model, results also go to that provider.`;

/**
 * Name the hosts that can receive queries and what leaves the device, even
 * with a local model. Only public references use the separate query writer
 * and best-effort egress filter.
 */
export function deriveToolHostsCopy(hosts: readonly string[] | undefined): ToolHostsCopy | undefined {
  const unique = [...new Set(hosts ?? [])].filter(Boolean);
  if (unique.length === 0) return undefined;
  const publicHosts = unique.filter(host => host !== MICROSOFT_ADMIN_HOST);
  const disclosure = [
    unique.includes(MICROSOFT_ADMIN_HOST) ? ADMIN_DISCLOSURE : "",
    publicHosts.length ? `${publicHosts.length === unique.length ? "MCP" : "Public reference"} queries are written from your current question only, never from Graph or cache data. Words from that question can be sent to ${listHosts(publicHosts)}. A filter blocks known tenant names, IDs, email addresses and IP addresses, but cannot guarantee it catches every private detail.` : "",
  ].filter(Boolean).join(" ");
  return {
    strip: `tool queries to ${unique[0]}${unique.length > 1 ? ` +${unique.length - 1}` : ""}`,
    detail: disclosure,
    composer: disclosure,
  };
}

function scopeLabel(scope?: TrustScope): string {
  const tenants = scope?.tenantNames.filter(Boolean) ?? [];
  if (tenants.length === 0) return "the active tenant";
  if (tenants.length === 1) return tenants[0]!;
  return `${tenants.length} selected tenants`;
}

function attachmentLabel(attachments?: TrustAttachments): string | undefined {
  if (!attachments) return undefined;
  const parts: string[] = [];
  if (attachments.workspaceTitle) parts.push(`workspace ${attachments.workspaceTitle}`);
  if (attachments.evidenceCount) {
    parts.push(`${attachments.evidenceCount} evidence item${attachments.evidenceCount === 1 ? "" : "s"}`);
  }
  if (attachments.noteCount) {
    parts.push(`${attachments.noteCount} note${attachments.noteCount === 1 ? "" : "s"}`);
  }
  if (attachments.includesInstructions) parts.push("workspace instructions");
  return parts.length > 0 ? parts.join(", ") : undefined;
}

export function deriveTrustCopy(input: TrustCopyInput): DerivedTrustCopy {
  const providerName = input.provider?.name ?? "No provider";
  const model = input.model?.trim();
  const modelDetail = model ? ` using ${model}` : "";
  const scope = scopeLabel(input.scope);
  const attachments = attachmentLabel(input.attachments);
  const toolHosts = deriveToolHostsCopy(input.toolHosts);

  if (!input.provider) {
    return {
      strip: "Provider not configured",
      confirmTitle: "Select a provider",
      confirmBody: "Choose an LLM provider before sending tenant context.",
      storage: "No tenant context is sent.",
      isLocal: true,
    };
  }

  if (input.provider.id === "machines") {
    const boundary = pairedInferenceCopy(input.provider);
    return {
      strip: machineTrustLabel(input.provider),
      ...(toolHosts ? { toolHosts } : {}),
      boundary,
      confirmTitle: "Process context on your paired machines",
      confirmBody: boundary,
      storage: "Chat history and the Graph cache stay on this device.",
      isLocal: true,
    };
  }
  if (input.provider.isLocal && input.noTenant) {
    return {
      strip: toolHosts ? `local model · ${toolHosts.strip}` : `local-only · ${LOCAL_PROMPTS_COPY}`,
      ...(toolHosts ? { toolHosts } : {}),
      confirmTitle: "Process your question on this device",
      confirmBody: `${providerName}${modelDetail} will answer locally. No organization is active, so no tenant data is used.`,
      storage: toolHosts
        ? "The model and chat history stay on this device."
        : "The model, prompts and chat history stay on this device.",
      isLocal: true,
    };
  }

  if (input.provider.isLocal) {
    return {
      strip: toolHosts ? `local model · ${toolHosts.strip}` : `local-only · ${LOCAL_PROMPTS_COPY}`,
      ...(toolHosts ? { toolHosts } : {}),
      ...(attachments
        ? { boundary: `${attachments} will be included. Processing stays on this device.` }
        : {}),
      confirmTitle: "Process tenant context on this device",
      confirmBody: `${providerName}${modelDetail} will process context from ${scope} locally${attachments ? `, including ${attachments}` : ""}.`,
      storage: input.toolHosts?.includes(MICROSOFT_ADMIN_HOST) ? "The model and chat history stay on this device." : toolHosts
        ? "The model, Graph and cache data, and chat history stay on this device."
        : "Tenant data, prompts, and chat history stay on this device.",
      isLocal: true,
    };
  }

  const location = providerDataLocation(input.provider);
  if (input.noTenant) {
    return {
      strip: `hosted · prompts sent to ${location}${toolHosts ? ` · ${toolHosts.strip}` : ""}`,
      ...(toolHosts ? { toolHosts } : {}),
      boundary: `${promptsGoTo(input.provider)}. No organization is active, so no tenant data is sent.`,
      confirmTitle: "Send your question to a hosted provider",
      confirmBody: `${providerName}${modelDetail} will receive your question, this conversation and results from the references you added. No organization is active, so no tenant data is included.`,
      storage: "Chat history stays on this device.",
      isLocal: false,
    };
  }

  return {
    // Each line names where prompts are processed, not just the provider (hard constraint 1).
    strip: `hosted · tenant context sent to ${location}${toolHosts ? ` · ${toolHosts.strip}` : ""}`,
    ...(toolHosts ? { toolHosts } : {}),
    boundary: `${promptsGoTo(input.provider, true)}${attachments ? `, with ${attachments}` : ""}.`,
    confirmTitle: "Send tenant context to hosted provider",
    confirmBody: `${providerName}${modelDetail} (${location}) will receive the prompt and selected context from ${scope}${attachments ? `, including ${attachments}` : ""}.`,
    storage: "Chat history and the Graph cache stay on this device.",
    isLocal: false,
  };
}
