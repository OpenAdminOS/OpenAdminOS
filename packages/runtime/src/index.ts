import { existsSync, realpathSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { load as parseYaml } from "js-yaml";
import { fileURLToPath } from "node:url";

import type {
  AgentConnectorRequirement,
  AgentManifestPreview,
  AgentModule,
  AgentRunResult,
  AgentSummary,
  ConnectorAuditEntry,
  InvalidAgentManifest,
  ConnectorAccessor,
  LlmStreamChunk,
  LlmTokenUsage,
  ProviderId,
  ReadAgentModule,
  RegistryAgentSummary,
  RunContext,
  RunGraphApi,
  RunLlmApi,
  RunLogLevel,
  RunLogRecord,
  RunRecord,
  RunStepThinking,
  SecretAccessor,
  TenantSession,
  WriteAgentModule,
  WritePlan,
} from "@openadminos/agent-sdk";
import { assertRunCanApply, dryRunGraph } from "./dry-run.js";
export { assertRunCanApply, dryRunGraph, DRY_RUN_APPLY_ERROR, DRY_RUN_WRITE_ERROR } from "./dry-run.js";
import { confirmationPhraseProblem } from "./confirmation-phrase.js";
import { portableAgentModule } from "./portable-agent.js";
export { bundledDeviceHealthSkill, portableAgent } from "./portable-agent.js";
export { checkPowerShellIsolation } from "./portable-sandbox.js";
import { isPortableSkill, assertWritePlanLimits } from "@openadminos/agent-sdk";
export { assessWritePlan, assessWritePlanSafely, WRITE_PLAN_SIZE_MEDIAN_MULTIPLE } from "./write-plan-risk.js";
import { withTenantDataInstructions, withTenantDataOutputFilter } from "./tenant-data.js";

export { TENANT_DATA_INSTRUCTIONS, fenceTenantData, stripTenantDataFences,
  withTenantDataInstructions, withTenantDataOutputFilter } from "./tenant-data.js";
import { accumulateRunUsage } from "./run-usage.js";
import { contextTooSmallFromError, graphAccessDenialFromError } from "@openadminos/agent-sdk";
import { assertPromptFits, resolveContextWindow } from "./prompt-fit.js";
export {
  assertPromptFits,
  checkPromptFit,
  DEFAULT_ANSWER_RESERVE_TOKENS,
  estimateTokens,
  resolveContextWindow,
  type PromptFit,
  type PromptFitInput,
} from "./prompt-fit.js";
export { parseOllamaLoadedContext, parseOllamaShow, readOllamaContextWindow } from "./ollama-context.js";

import { createOllamaLlm, noopLlm, reasoningWithoutAnswerInChain } from "./llm-ollama.js";
import { createCodexLlm, probeCodexLlm } from "./llm-codex.js";
import { createClaudeCodeLlm, probeClaudeCodeLlm } from "./llm-claude-code.js";
import { createLmStudioLlm, probeLmStudioLlm } from "./llm-lm-studio.js";
import { createAzureOpenAiLlm, probeAzureOpenAi } from "./llm-azure-openai.js";
import {
  createAppleFoundationLlm,
  probeAppleFoundationLlm,
} from "./llm-apple-foundation.js";
import {
  parseAgentTemplate,
  agentTemplateToModule,
  agentTemplateToRegistrySummary,
} from "./agent-template.js";
import { scriptAgentTemplateToModule } from "./script-agent.js";
import { intuneRbacWritePolicy } from "./intune-rbac-hardener.js";
export { readServerRole, sameRbacObjectId } from "./rbac-verification.js";
import {
  disposeBuiltConnectors,
  noSecrets,
  preflightConnectors,
  wrapConnector,
  type BuiltConnector,
  type ConfirmationDecision,
  type ConnectorInvocationInfo,
} from "./connectors.js";

export {
  classifyOllamaEndpoint,
  beginOllamaModelRead,
  createOllamaLlm,
  isRemoteOllamaTag,
  isReasoningWithoutAnswerError,
  noopLlm,
  reasoningWithoutAnswerInChain,
  ollamaEndpointOverride,
  ollamaHostEndpoint,
  recordOllamaModelFamily,
  recordOllamaModelList,
  refreshOllamaModelFamily,
  resolveOllamaEndpoint,
  resolveOllamaModel,
  ollamaModelName,
  type OllamaEndpointTrust,
} from "./llm-ollama.js";
export { createCodexLlm, probeCodexLlm } from "./llm-codex.js";
export { IncompleteModelReplyError, LlmCancelledError, LlmTimeoutError, llmErrorCode } from "./llm-errors.js";
export { CodexCliError } from "./codex-failure.js";
export {
  createClaudeCodeLlm,
  createClaudeCodeProcessEnv,
  probeClaudeCodeLlm,
  type ClaudeCodeProbeResult,
  type ClaudeCodeProviderOptions,
} from "./llm-claude-code.js";
export {
  classifyLmStudioEndpoint,
  createLmStudioLlm,
  fetchLocal,
  isConnectionRefused,
  isRefusedRedirect,
  modelServerRedirect,
  redirectRefusedDetail,
  probeLmStudioLlm,
  readLmStudioLoadedContextWindow,
  resolveLmStudioEndpoint,
  type LmStudioEndpointTrust,
  type LmStudioProbeResult,
  type LmStudioProviderOptions,
} from "./llm-lm-studio.js";
export {
  classifyLemonadeEndpoint,
  createLemonadeLlm,
  lemonadeChatModelIds,
  probeLemonadeLlm,
  readLemonadeContextWindow,
  resolveLemonadeEndpoint,
  type LemonadeEndpointTrust,
  type LemonadeProbeResult,
  type LemonadeProviderOptions,
} from "./llm-lemonade.js";
export {
  createAzureOpenAiLlm,
  probeAzureOpenAi,
  type AzureOpenAiProbeResult,
  type AzureOpenAiProviderOptions,
} from "./llm-azure-openai.js";
export { createWindowsAiLlm, probeWindowsAi, prepareWindowsAi, WINDOWS_AI_MODEL_ID } from "./llm-windows-ai.js";
export {
  createAppleFoundationLlm,
  createAppleFoundationProcessEnv,
  probeAppleFoundationLlm,
  type AppleFoundationProbeResult,
  type AppleFoundationProviderOptions,
} from "./llm-apple-foundation.js";
export {
  createRegistryInstallCountPayload,
  type RegistryInstallCountPayload,
} from "./install-stats.js";
export {
  ManifestValidationError,
  parseAgentTemplate,
  runAgentTemplate,
  runAgentTemplatePlan,
  runAgentTemplateApply,
  agentTemplateToModule,
  agentTemplateToRegistrySummary,
} from "./agent-template.js";
export {
  scriptAgentTemplateToModule,
  type ScriptAgentModuleOptions,
} from "./script-agent.js";
export { renderTemplate, renderDeep } from "./template-engine.js";
export { scopesFromAccessToken, scopesFromAuthenticationResult } from "./token-scopes.js";
export {
  acquireTokenSilent,
  assertSignedInAccount,
  createMsalClient,
  DEFAULT_AUTHORITY,
  DEFAULT_SCOPES,
  GRAPH_CLI_CLIENT_ID,
  GRAPH_DEFAULT_SCOPE,
  OPENADMINOS_CLIENT_ID,
  defaultClientId,
  authorityForDirectory,
  findTenantAccount,
  tenantAuthority,
  TenantConnectCancelledError,
  TenantConnectTimeoutError,
  TenantAccountMismatchError,
  removeAccount,
  runInteractiveFlow,
  type ExpectedTenantAccount,
  type TokenCacheStorage,
} from "./msal.js";
export {
  auditGraphWritesFetch,
  createGraphAdapter,
  GraphWriteAuditError,
  GraphWriteUnauditedError,
  isGraphHost,
  type GraphAdapterLogger,
  type GraphAdapterOptions,
  type GraphWriteAuditAttempt,
  type GraphWriteAuditResult,
  type GraphWriteAuditSink,
  type GraphWriteErrorClass,
  type GraphWriteMethod,
} from "./graph-adapter.js";
export {
  detectEntraTier,
  probeSubscribedSkus,
  SubscribedSkusProbeError,
  SUBSCRIBED_SKUS_TIMEOUT_MS,
  type SubscribedSkusFailureReason,
  type SubscribedSkusProbe,
  classifySkus,
  extractRelevantLicenses,
  tenantSatisfiesRequirement,
} from "./entra-tier.js";
export {
  OPENADMINOS_MXC_FLAG,
  createMxcSandboxRunner,
  isMxcSandboxEnabled,
  probeMxcSandbox,
  type SandboxBrokerEndpoint,
  type SandboxRunInput,
  type SandboxRunResult,
  type SandboxRunner,
} from "./sandbox.js";
export {
  createSandboxBroker,
  type SandboxBroker,
  type SandboxBrokerAgentPolicy,
  type SandboxBrokerInput,
} from "./sandbox-broker.js";
export { createTenantSession } from "./msal.js";
export {
  AUDIT_CHAIN_START_HASH,
  AUDIT_LOG_RETENTION_DAYS,
  AuditLogBehindError,
  AuditLogIntegrityError,
  AuditLogResultKeptError,
  AuditLogStore,
  appendSandboxEvent,
  canonicalJson,
  chainHash,
  graphRequestAuditSink,
  graphWriteAuditSink,
  trackedAuditSink,
  type AuditLogActor,
  type AuditLogChainSummary,
  type AuditLogEvent,
  type AuditLogEventSeed,
  type AuditLogEventSource,
  type AuditLogPosition,
  type AuditLogRangeRow,
  type AuditLogUnrecordedResults,
  type GraphRequestAuditAttempt,
  type GraphRequestAuditResult,
  type GraphRequestAuditSink,
  type SandboxAuditContext,
} from "./audit-log.js";
export {
  AUDIT_CONTINUATION_START,
  verifyAuditContinuation,
  type AuditContinuationFailure,
  type AuditContinuationResult,
} from "./audit-continuation.js";
export {
  APPLICATION_SECRET_BEARING_ROLE_PATTERNS,
  ApplicationTokenError,
  GRAPH_APPLICATION_SCOPE,
  classifyApplicationRoles,
  createApplicationTokenProvider,
  createPemAssertionSigner,
  decodeAccessTokenClaims,
  isSecretBearingRole,
  rolesFromAccessToken,
  type ApplicationRoleClassification,
  type ApplicationToken,
  type ApplicationTokenProvider,
  type ApplicationTokenProviderOptions,
  type AssertionSigner,
} from "./graph-application.js";
export { awaitWithSignal } from "./cancellation.js";
export {
  disposeBuiltConnectors,
  findConnectorFactory,
  listRegisteredConnectors,
  noSecrets,
  preflightConnectors,
  wrapConnector,
  type BuiltConnector,
  type ConfirmationDecision,
  type ConnectorInvocationInfo,
} from "./connectors.js";

const builtInRegistryRoot = "agents";

export function listBuiltInRegistryAgents(): RegistryAgentSummary[] {
  return listBuiltInRegistry().agents;
}

/**
 * Agents found on disk, with every manifest that failed validation listed
 * separately. One invalid manifest never hides the others.
 */
export interface RegistryListing {
  agents: RegistryAgentSummary[];
  invalid: InvalidAgentManifest[];
}

function listBuiltInRegistry(): RegistryListing {
  const agentsRoot = findAgentsRoot();
  const listing = listAgentsInRoot(agentsRoot, { absolutePaths: false });
  const stats = loadAgentStats(dirname(agentsRoot));
  if (!stats) return listing;
  return {
    ...listing,
    agents: listing.agents.map((agent) => {
      const entry = stats[agent.slug];
      return entry && typeof entry.installs === "number"
        ? { ...agent, installs: entry.installs }
        : agent;
    }),
  };
}

interface AgentStatsEntry {
  installs?: number;
  installs7d?: number;
}

/**
 * Read `<root>/stats/agents.json` next to the bundled `agents/`
 * directory. Returns `null` when the file is absent or malformed —
 * stats are non-critical, so we never throw from this path.
 */
function loadAgentStats(root: string): Record<string, AgentStatsEntry> | null {
  const statsPath = join(root, "stats", "agents.json");
  if (!existsSync(statsPath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(statsPath, "utf8")) as {
      agents?: Record<string, AgentStatsEntry>;
    };
    if (parsed && typeof parsed === "object" && parsed.agents && typeof parsed.agents === "object") {
      return parsed.agents;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * List every agent visible to the runtime — both the bundled set under
 * `agents/` (read-only, ships with the app) and any user-authored
 * agents written to `userAgentsRoot` (writable, populated by NL2Agent
 * etc.). When `userAgentsRoot` doesn't exist or has no agent
 * directories, the result is identical to `listBuiltInRegistryAgents()`.
 *
 * Bundled and user agents are merged and de-duplicated by slug — a
 * user-authored agent with the same slug as a bundled one shadows the
 * bundled one. This matches the precedent set by the loader, which
 * prefers the user dir when both define the same slug.
 */
export function listAllRegistryAgents(
  userAgentsRoot?: string,
): RegistryAgentSummary[] {
  return listAllRegistryAgentsWithIssues(userAgentsRoot).agents;
}

/**
 * Same merge as `listAllRegistryAgents`, plus every manifest that failed
 * validation. Callers that show agents use this so an invalid manifest is
 * shown as unavailable instead of failing the whole listing.
 */
export function listAllRegistryAgentsWithIssues(
  userAgentsRoot?: string,
): RegistryListing {
  const builtin = listBuiltInRegistry();
  if (!userAgentsRoot || !existsSync(userAgentsRoot)) {
    return builtin;
  }

  const user = listAgentsInRoot(userAgentsRoot, { absolutePaths: true });
  const bySlug = new Map<string, RegistryAgentSummary>();
  for (const agent of builtin.agents) bySlug.set(agent.slug, agent);
  for (const agent of user.agents) bySlug.set(agent.slug, agent); // user shadows builtin
  return {
    agents: [...bySlug.values()].sort((left, right) =>
      left.name.localeCompare(right.name),
    ),
    invalid: [...builtin.invalid, ...user.invalid],
  };
}

function listAgentsInRoot(
  agentsRoot: string,
  options: { absolutePaths: boolean },
): RegistryListing {
  if (!existsSync(agentsRoot)) return { agents: [], invalid: [] };
  const agents: RegistryAgentSummary[] = [];
  const invalid: InvalidAgentManifest[] = [];
  const agentPaths = readdirSync(agentsRoot)
    .map((entryName) => join(agentsRoot, entryName))
    .filter((entryPath) => {
      try {
        return statSync(entryPath).isDirectory();
      } catch {
        return false;
      }
    })
    .filter((agentPath) => existsSync(join(agentPath, "manifest.yaml")));
  for (const agentPath of agentPaths) {
    try {
      agents.push(
        loadRegistrySummaryFromYaml(agentPath, {
          absoluteRegistryPath: options.absolutePaths,
        }),
      );
    } catch (error) {
      invalid.push(
        invalidManifestEntry(agentPath, error, options.absolutePaths ? "user" : "bundled"),
      );
    }
  }
  return {
    agents: agents.sort((left, right) => left.name.localeCompare(right.name)),
    invalid: invalid.sort((left, right) => left.id.localeCompare(right.id)),
  };
}

function invalidManifestEntry(
  agentPath: string,
  error: unknown,
  source: InvalidAgentManifest["source"],
): InvalidAgentManifest {
  const manifestPath = join(agentPath, "manifest.yaml");
  const folder = basename(agentPath);
  let sourceText: string | undefined;
  try {
    sourceText = readFileSync(manifestPath, "utf8");
  } catch {
    sourceText = undefined;
  }
  return {
    id: declaredAgentId(sourceText) ?? folder,
    folder,
    registryPath: source === "user" ? agentPath : relativeRegistryPath(agentPath),
    manifestPath,
    reason: error instanceof Error ? error.message : String(error),
    source,
    ...(source === "user" && sourceText !== undefined ? { sourceText } : {}),
  };
}

/**
 * Validate the manifest the runtime would load for an installed agent:
 * an agent update override, a user-authored folder or the bundled copy,
 * chosen by the same resolver as `loadAgentModule`. Returns undefined
 * when it passes validation or when no manifest can be found, which
 * `loadAgentModule` reports on its own.
 */
export function effectiveAgentManifestIssue(
  agent: AgentSummary | RegistryAgentSummary,
): InvalidAgentManifest | undefined {
  // The host supplies the skill contract. It has no user-editable YAML.
  if (isPortableSkill(agent.slug)) return undefined;
  let agentDir: string;
  try {
    agentDir = resolveAgentDirectory(agent);
  } catch {
    return undefined;
  }
  const manifestPath = join(agentDir, "manifest.yaml");
  if (!existsSync(manifestPath)) return undefined;
  const source: InvalidAgentManifest["source"] =
    agentUpdatesDir && isInsideDirectory(agentDir, agentUpdatesDir)
      ? "update"
      : agent.registryPath && isAbsolutePath(agent.registryPath)
        ? "user"
        : "bundled";
  let sourceText: string;
  try {
    sourceText = readFileSync(manifestPath, "utf8");
  } catch (error) {
    return effectiveIssueEntry(agent, agentDir, error, source, undefined);
  }
  try {
    parseAgentTemplate(sourceText);
    return undefined;
  } catch (error) {
    return effectiveIssueEntry(agent, agentDir, error, source, sourceText);
  }
}

function effectiveIssueEntry(
  agent: AgentSummary | RegistryAgentSummary,
  agentDir: string,
  error: unknown,
  source: InvalidAgentManifest["source"],
  sourceText: string | undefined,
): InvalidAgentManifest {
  return {
    id: agent.id,
    folder: basename(agentDir),
    // The installed agent's own path, so the host matches it exactly.
    registryPath:
      agent.registryPath ??
      (source === "user" ? agentDir : relativeRegistryPath(agentDir)),
    manifestPath: join(agentDir, "manifest.yaml"),
    reason: error instanceof Error ? error.message : String(error),
    source,
    ...(source === "user" && sourceText !== undefined ? { sourceText } : {}),
  };
}

function isInsideDirectory(path: string, directory: string): boolean {
  const normalizedPath = resolve(path).replace(/\\/g, "/");
  const normalizedDir = resolve(directory).replace(/\\/g, "/").replace(/\/+$/, "");
  return normalizedPath === normalizedDir || normalizedPath.startsWith(`${normalizedDir}/`);
}

/** `descriptor.id` from manifest text that may not pass validation. */
function declaredAgentId(sourceText: string | undefined): string | undefined {
  if (sourceText === undefined) return undefined;
  try {
    const parsed = parseYaml(sourceText) as { descriptor?: { id?: unknown } } | null;
    const id = parsed?.descriptor?.id;
    return typeof id === "string" && id.trim().length > 0 ? id.trim() : undefined;
  } catch {
    return undefined;
  }
}

export function findRegistryAgentById(
  id: string,
  userAgentsRoot?: string,
): RegistryAgentSummary | undefined {
  return listAllRegistryAgents(userAgentsRoot).find(
    (agent) => agent.id === id || agent.registryId === id || agent.slug === id,
  );
}

export function toInstalledAgent(
  agent: RegistryAgentSummary,
  installedAt: Date | string,
): AgentSummary {
  return {
    id: agent.id,
    slug: agent.slug,
    name: agent.name,
    description: agent.description,
    mode: agent.mode,
    category: agent.category,
    tier: agent.tier ?? "agent",
    requiresEntraTier: agent.requiresEntraTier ?? "free",
    scopes: agent.scopes,
    author: agent.author,
    version: agent.version,
    preferredModel: agent.preferredModel,
    execution: agent.execution,
    ...(agent.writeLimits ? { writeLimits: agent.writeLimits } : {}),
    registryId: agent.registryId,
    registryPath: agent.registryPath,
    minAppVersion: agent.minAppVersion,
    compatibility: agent.compatibility,
    graphOperations: agent.graphOperations,
    ...(agent.connectors && agent.connectors.length > 0
      ? { connectors: agent.connectors }
      : {}),
    installedAt: normalizeIsoDate(installedAt, "installedAt"),
  };
}

export function createQueuedRun(input: {
  dryRun?: boolean;
  agent: RegistryAgentSummary | AgentSummary;
  providerId: ProviderId;
  model?: string;
}): RunRecord {
  if (input.dryRun && input.agent.mode !== "write") {
    throw new Error("Dry run is only available for write agents. Run this read agent normally.");
  }
  const now = new Date().toISOString();
  const runId = `run_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

  return {
    id: runId,
    agentSlug: input.agent.slug,
    ...(input.dryRun ? { dryRun: true } : {}),
    status: "queued",
    queuedAt: now,
    providerId: input.providerId,
    model: input.model,
    usage: null,
    summary: `${input.agent.name} is queued.`,
    steps: [],
    logs: [
      buildLog(runId, "info", `Queued ${input.agent.name}.`, now),
    ],
  };
}

/**
 * Factory that builds the run-scoped Graph adapter. The runtime invokes
 * it once per phase, passing its per-step logger so the adapter can
 * emit start/end log entries that attach to whichever step is active
 * when the Graph call fires. Hosts wire this through
 * `(log) => createGraphAdapter({ tokenProvider, log })`.
 */
export type CreateGraphAdapter = (
  log: (
    level: RunLogLevel,
    message: string,
    metadata?: Record<string, unknown>,
  ) => void,
) => RunGraphApi;

export interface ExecuteRunInput {
  signal?: AbortSignal;
  run: RunRecord;
  agent: AgentSummary;
  providerId: ProviderId;
  model?: string;
  llm?: RunLlmApi;
  createGraph: CreateGraphAdapter;
  /**
   * Whether the agent is allowed to call destructive Graph methods
   * during this run. The per-write typed diff confirmation is the
   * user-facing gate. Defaults to `false` so unconfigured callers
   * cannot accidentally perform real writes.
   */
  realWrites?: boolean;
  /**
   * Tenant session for connector use. Required when the agent
   * declares any connectors with `authSource: 'graph-delegated'`.
   * Built via `createTenantSession({ msalClient, ... })`.
   */
  tenant?: TenantSession;
  /**
   * Per-connector configuration overrides (keyed by connector id).
   * Validated against each connector's `configSchema` before
   * `factory.build()` is called.
   */
  connectorConfigs?: Record<string, Record<string, unknown>>;
  /**
   * Optional per-connector secret accessor (only used by connectors
   * with `authSource: 'external'`). When omitted, a no-op accessor
   * is supplied; `external` connectors will fail to initialize.
   */
  connectorSecretsFor?: (connectorId: string) => SecretAccessor;
  /**
   * Host transport for the run's connectors: the desktop host passes one
   * that refuses every request once the organization is being disconnected.
   */
  connectorTransport?: { fetch?: typeof fetch; assertEgress?: () => void };
  /**
   * Called before every `notify`/`mutating`/`destructive` capability
   * invocation. The wrapper aborts the call when this returns
   * `{ approved: false }`. Phase 6 wires this to the preview-and-send
   * modal. Callers that omit it fail closed: every such call is refused
   * as a fatal error, with a failure audit entry and a warn-level log.
   */
  confirmCapability?: (
    info: ConnectorInvocationInfo,
  ) => Promise<ConfirmationDecision>;
  /**
   * Receives a structured audit entry for every capability call
   * (success or failure). The host appends these to the run record
   * for surfacing in the timeline and audit log export.
   */
  onConnectorAudit?: (entry: ConnectorAuditEntry) => void;
  onProgress(run: RunRecord): void | Promise<void>;
}

/** Input of `executeRun`, the read path. */
export interface ExecuteReadRunInput extends ExecuteRunInput {
  /**
   * A module the host already built from manifest text it checked, used
   * instead of loading the manifest from disk again.
   */
  module?: AgentModule;
}

export interface ExecuteApplyInput extends ExecuteRunInput {
  plan: WritePlan;
}

interface PhaseHandle {
  getWorking(): RunRecord;
  setWorking(update: (run: RunRecord) => RunRecord): RunRecord;
  emit(): Promise<void>;
  ctx: RunContext;
  /** Built connectors awaiting disposal at end of phase. */
  builtConnectors: BuiltConnector[];
}

async function createPhaseHandle(
  input: ExecuteRunInput,
  initialOverrides: Partial<RunRecord>,
  startupLog: string,
): Promise<PhaseHandle> {
  input.signal?.throwIfAborted();
  const startedAt = new Date().toISOString();
  let working: RunRecord = {
    ...input.run,
    ...initialOverrides,
    logs: [
      ...input.run.logs,
      buildLog(input.run.id, "info", startupLog, startedAt),
    ],
  };
  await input.onProgress(working);

  let currentStepId: string | null = null;

  const baseLlm = input.llm ?? noopLlm;
  // The skill's model replies are private protocol messages. Only validated
  // tool results and the selected follow-up belong in the report or history.
  const privateReplies = isPortableSkill(input.agent.slug);
  const llm = wrapLlmWithThinking(baseLlm, {
    getCurrentStepId: () => currentStepId,
    updateStepThinking: (stepId, update) => {
      if (privateReplies) return;
      working = {
        ...working,
        steps: working.steps.map((step) =>
          step.id === stepId
            ? { ...step, thinking: update(step.thinking) }
            : step,
        ),
      };
      void input.onProgress(working);
    },
    updateLiveSummary: (text, streaming) => {
      if (privateReplies) return;
      const liveSummary = cleanLiveLlmText(text);
      if (liveSummary.length === 0) return;
      working = {
        ...working,
        liveSummary,
        summary: streaming ? liveSummary : working.summary,
      };
      void input.onProgress(working);
    },
    accumulateTokens: (usage) => {
      working = { ...working, tokens: mergeTokenUsage(working.tokens, usage) };
      void input.onProgress(working);
    },
    recordUsage: (usage, model) => {
      working = {
        ...working,
        usage: accumulateRunUsage(working.usage, input.providerId, model, usage),
      };
      void input.onProgress(working);
    },
  }, input.signal, input.model);

  const logFn = (
    level: RunLogLevel,
    message: string,
    metadata?: Record<string, unknown>,
  ) => {
    working = appendLog(working, level, message, currentStepId, metadata);
    void input.onProgress(working);
  };

  const requirements = (input.agent.connectors ?? []) as readonly AgentConnectorRequirement[];
  let connectorAccessor: ConnectorAccessor | undefined;
  let builtConnectors: BuiltConnector[] = [];
  if (requirements.length > 0) {
    if (!input.tenant) {
      throw new Error(
        `Agent "${input.agent.slug}" declares ${requirements.length} connector(s) but no tenant session was supplied.`,
      );
    }
    const iterationCounters = new Map<string, number>();
    const nextIteration = (stepId: string, capabilityId: string): number => {
      const key = `${stepId}:${capabilityId}`;
      const next = (iterationCounters.get(key) ?? 0) + 1;
      iterationCounters.set(key, next);
      return next - 1;
    };

    const preflight = await preflightConnectors({
      runId: input.run.id,
      requirements,
      tenant: input.tenant,
      configFor: (connectorId) => input.connectorConfigs?.[connectorId] ?? {},
      secretsFor: (connectorId) =>
        input.connectorSecretsFor?.(connectorId) ?? noSecrets,
      ...(input.connectorTransport ? { transport: input.connectorTransport } : {}),
      log: logFn,
    });
    builtConnectors = preflight.built;

    const wrappedAccessor: Record<string, unknown> = {};
    for (const entry of preflight.built) {
      wrappedAccessor[entry.id] = wrapConnector(entry.id, entry.instance, {
        runId: input.run.id,
        signal: input.signal,
        currentStepId: () => currentStepId,
        ...(input.run.dryRun
          ? { confirmInvocation: async () => ({ approved: false, reason: "Dry run policy blocks connector changes and notifications. Run for real to request approval." }) }
          : input.confirmCapability
          ? { confirmInvocation: input.confirmCapability }
          : {}),
        onAuditEntry: (entry: ConnectorAuditEntry) => {
          if (input.onConnectorAudit) input.onConnectorAudit(entry);
          logFn(
            entry.status === "success" ? "info" : "warn",
            `Connector ${entry.connector}.${entry.capability} ${entry.status}` +
              (entry.externalUrl ? ` (${entry.externalUrl})` : ""),
            { connectorAudit: entry as unknown as Record<string, unknown> },
          );
        },
        nextIteration,
      });
    }
    connectorAccessor = wrappedAccessor as ConnectorAccessor;
  }

  const graph = input.createGraph(logFn);

  const ctx: RunContext = {
    signal: input.signal,
    agent: toAgentDefinition(input.agent),
    providerId: input.providerId,
    model: input.model,
    graph: input.run.dryRun ? dryRunGraph(graph) : graph,
    llm,
    dryRun: input.run.dryRun === true,
    realWrites: input.run.dryRun ? false : input.realWrites ?? false,
    settings: input.agent.settings,
    officeTask: input.run.officeContext,
    ...(connectorAccessor !== undefined ? { connectors: connectorAccessor } : {}),
    log: (level, message, metadata) => {
      working = appendLog(working, level, message, currentStepId, metadata);
      void input.onProgress(working);
    },
    step: async (label, detail, fn) => {
      input.signal?.throwIfAborted();
      const stepId = `step_${working.steps.length + 1}_${Math.random()
        .toString(36)
        .slice(2, 8)}`;
      const stepStartedAt = new Date().toISOString();
      const previousStepId = currentStepId;
      currentStepId = stepId;

      working = {
        ...working,
        steps: [
          ...working.steps,
          {
            id: stepId,
            runId: working.id,
            label,
            status: "running",
            detail,
            startedAt: stepStartedAt,
          },
        ],
      };
      await input.onProgress(working);

      try {
        input.signal?.throwIfAborted();
        const value = await fn();
        const stepFinishedAt = new Date().toISOString();
        working = {
          ...working,
          steps: working.steps.map((step) =>
            step.id === stepId
              ? { ...step, status: "completed", finishedAt: stepFinishedAt }
              : step,
          ),
        };
        await input.onProgress(working);
        return value;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const stepFinishedAt = new Date().toISOString();
        working = {
          ...working,
          steps: working.steps.map((step) =>
            step.id === stepId
              ? { ...step, status: "failed", finishedAt: stepFinishedAt, detail: message }
              : step,
          ),
          logs: [
            ...working.logs,
            buildLog(working.id, "error", `Step "${label}" failed: ${message}`, stepFinishedAt, stepId),
          ],
        };
        await input.onProgress(working);
        throw error;
      } finally {
        currentStepId = previousStepId;
      }
    },
  };

  return {
    getWorking: () => working,
    setWorking: (update) => {
      working = update(working);
      return working;
    },
    emit: () => Promise.resolve(input.onProgress(working)).then(() => undefined),
    ctx,
    builtConnectors,
  };
}

interface ThinkingHooks {
  getCurrentStepId(): string | null;
  updateStepThinking(
    stepId: string,
    update: (current: RunStepThinking | undefined) => RunStepThinking | undefined,
  ): void;
  updateLiveSummary(text: string, streaming: boolean): void;
  accumulateTokens(usage: LlmTokenUsage): void;
  recordUsage(usage: LlmTokenUsage | undefined, model: string | undefined): void;
}

export function mergeTokenUsage(
  current: LlmTokenUsage | undefined,
  next: LlmTokenUsage,
): LlmTokenUsage {
  const merged: LlmTokenUsage = { ...(current ?? {}) };
  if (typeof next.promptTokens === "number") {
    merged.promptTokens = (merged.promptTokens ?? 0) + next.promptTokens;
  }
  if (typeof next.completionTokens === "number") {
    merged.completionTokens = (merged.completionTokens ?? 0) + next.completionTokens;
  }
  if (typeof next.totalTokens === "number") {
    merged.totalTokens = (merged.totalTokens ?? 0) + next.totalTokens;
  } else if (
    typeof merged.promptTokens === "number" &&
    typeof merged.completionTokens === "number"
  ) {
    merged.totalTokens = merged.promptTokens + merged.completionTokens;
  }
  return merged;
}

function wrapLlmWithThinking(base: RunLlmApi, hooks: ThinkingHooks, signal?: AbortSignal, runModel?: string): RunLlmApi {
  base = withTenantDataOutputFilter(base);
  const guardAvailable = () => {
    if (!base.available) {
      throw new Error(
        "ctx.llm is not available. Check ctx.llm.available before calling complete()/stream().",
      );
    }
  };

  // One lookup per model and run: map steps call the model many times.
  const windows = new Map<string, Promise<number | undefined>>();
  const contextWindow = (model?: string) => {
    const key = model ?? "";
    let window = windows.get(key);
    if (!window) {
      window = resolveContextWindow(base, model);
      windows.set(key, window);
    }
    return window;
  };

  return {
    available: base.available,
    defaultModel: base.defaultModel,
    contextWindow,
    async complete(options) {
      guardAvailable();
      let last: LlmStreamChunk | undefined;
      for await (const chunk of this.stream(options)) {
        last = chunk;
      }
      if (!last) {
        throw new Error("LLM provider returned no content.");
      }
      return {
        text: last.accumulated,
        model: last.model,
        ...(last.tokenUsage ? { tokenUsage: last.tokenUsage } : {}),
      };
    },
    async *stream(options) {
      guardAvailable();
      signal?.throwIfAborted();
      options = { ...options, system: withTenantDataInstructions(options.system), signal: signal && options.signal ? AbortSignal.any([signal, options.signal]) : signal ?? options.signal };
      // Check the size before anything is sent. A model whose window is
      // unknown (every hosted provider) is never blocked here.
      const model = options.model ?? runModel ?? base.defaultModel;
      const window = await contextWindow(model);
      signal?.throwIfAborted();
      assertPromptFits({
        // An adapter's own suffix (the self-training overlay) is sent too.
        system: [options.system, base.systemSuffix].filter(Boolean).join("\n\n"),
        prompt: options.prompt,
        ...(options.maxTokens !== undefined ? { maxTokens: options.maxTokens } : {}),
        ...(window !== undefined ? { contextWindow: window } : {}),
        ...(model ? { model } : {}),
      });
      // The adapter refuses too if it learns a limit this check could not see.
      options = { ...options, enforceContextWindow: true };
      const stepId = hooks.getCurrentStepId();
      let usageRecorded = false;
      const reset = () => {
        if (stepId) {
          hooks.updateStepThinking(stepId, () => undefined);
        }
      };

      try {
        for await (const chunk of base.stream(options)) {
          signal?.throwIfAborted();
          if (stepId) {
            hooks.updateStepThinking(stepId, () => ({
              text: chunk.accumulated,
              model: chunk.model,
              streaming: !chunk.done,
            }));
          }
          hooks.updateLiveSummary(chunk.accumulated, !chunk.done);
          if (chunk.done && chunk.tokenUsage) {
            hooks.accumulateTokens(chunk.tokenUsage);
          }
          if (chunk.done) {
            hooks.recordUsage(chunk.tokenUsage, options.model ?? runModel ?? base.defaultModel ?? chunk.model);
            usageRecorded = true;
          }
          yield chunk;
        }
        if (stepId) {
          hooks.updateStepThinking(stepId, (current) =>
            current ? { ...current, streaming: false } : current,
          );
        }
      } catch (error) {
        reset();
        throw error;
      } finally {
        if (!usageRecorded) {
          hooks.recordUsage(undefined, options.model ?? runModel ?? base.defaultModel);
        }
      }
    },
  };
}

function cleanLiveLlmText(value: string): string {
  return value
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<\/?think>/gi, "")
    .trim();
}

async function failPhase(
  input: ExecuteRunInput,
  working: RunRecord,
  error: unknown,
): Promise<RunRecord> {
  const finishedAt = new Date().toISOString();
  const message = error instanceof Error ? error.message : String(error);
  const accessDenial = graphAccessDenialFromError(error);
  const failureReason = contextTooSmallFromError(error);
  const failed: RunRecord = {
    ...working,
    status: "failed",
    finishedAt,
    summary: `${input.agent.name} failed: ${message}`,
    error: message,
    ...(error instanceof Error && "field" in error && typeof error.field === "string" ? { errorField: error.field } : {}),
    ...(accessDenial ? { accessDenial } : {}),
    ...(failureReason ? { failureReason } : {}),
    graphDenialChecked: true,
    ...(reasoningWithoutAnswerInChain(error) ? { failureCause: "reasoning-without-answer" as const } : {}),
    logs: [
      ...working.logs,
      buildLog(working.id, "error", `Agent failed: ${message}`, finishedAt),
    ],
  };
  await input.onProgress(failed);
  return failed;
}

export async function executeRun(input: ExecuteReadRunInput): Promise<RunRecord> {
  if (input.run.dryRun) throw new Error("Dry run is only available for write agents. Run this read agent normally.");
  const handle = await createPhaseHandle(
    input,
    {
      status: "running",
      startedAt: new Date().toISOString(),
      summary: `${input.agent.name} is running.`,
    },
    "Started agent.",
  );

  try {
    const module = input.module ?? await loadAgentModule(input.agent);
    if (module.mode !== "read" || typeof (module as ReadAgentModule).run !== "function") {
      throw new Error(
        `Agent "${input.agent.slug}" is not a read agent. Use executePlan/executeApply for write agents.`,
      );
    }
    const outcome: AgentRunResult = await (module as ReadAgentModule).run(handle.ctx);
    const finishedAt = new Date().toISOString();
    const completed = handle.setWorking((working) => ({
      ...working,
      status: "completed",
      finishedAt,
      summary: outcome.summary,
      liveSummary: undefined,
      result: outcome.result,
      logs: [
        ...working.logs,
        buildLog(working.id, "info", "Agent completed.", finishedAt),
      ],
    }));
    await handle.emit();
    return completed;
  } catch (error) {
    return failPhase(input, handle.getWorking(), error);
  } finally {
    if (handle.builtConnectors.length > 0) {
      await disposeBuiltConnectors(handle.builtConnectors, (level, message, metadata) => {
        handle.setWorking((working) => appendLog(working, level, message, null, metadata));
        void handle.emit();
      });
    }
  }
}

export async function executePlan(input: ExecuteRunInput): Promise<RunRecord> {
  const handle = await createPhaseHandle(
    input,
    {
      status: "running",
      startedAt: new Date().toISOString(),
      summary: `${input.agent.name} is planning.`,
    },
    "Started plan phase.",
  );

  try {
    const module = await loadAgentModule(input.agent);
    if (module.mode !== "write" || typeof (module as WriteAgentModule).plan !== "function") {
      throw new Error(
        `Agent "${input.agent.slug}" is not a write agent.`,
      );
    }
    const plan: WritePlan = await (module as WriteAgentModule).plan(handle.ctx);
    validatePlan(plan, input.agent.slug);
    assertWritePlanLimits(plan, module.writeLimits);

    const pausedAt = new Date().toISOString();
    if (input.run.dryRun) {
      const planned = handle.setWorking((working) => ({
        ...working,
        status: "planned",
        finishedAt: pausedAt,
        summary: plan.summary,
        liveSummary: undefined,
        plan,
        logs: [
          ...working.logs,
          buildLog(working.id, "info", `Dry run: ${plan.actions.length} proposed actions. Nothing was applied.`, pausedAt),
        ],
      }));
      await handle.emit();
      return planned;
    }
    if (plan.actions.length === 0) {
      const completed = handle.setWorking((working) => ({
        ...working,
        status: "completed",
        finishedAt: pausedAt,
        summary: plan.summary,
        liveSummary: undefined,
        plan,
        result: {
          mode: input.realWrites ? "real" : "simulated",
          total: 0,
          successCount: 0,
          failureCount: 0,
          skippedReason: "No write actions matched the current tenant inventory.",
        },
        logs: [
          ...working.logs,
          buildLog(
            working.id,
            "info",
            "Plan ready (0 actions). No confirmation required.",
            pausedAt,
          ),
        ],
      }));
      await handle.emit();
      return completed;
    }

    const awaiting = handle.setWorking((working) => ({
      ...working,
      status: "awaiting-confirmation",
      summary: plan.summary,
      liveSummary: undefined,
      plan,
      logs: [
        ...working.logs,
        buildLog(
          working.id,
          "info",
          `Plan ready (${plan.actions.length} actions). Awaiting typed confirmation.`,
          pausedAt,
        ),
      ],
    }));
    await handle.emit();
    return awaiting;
  } catch (error) {
    return failPhase(input, handle.getWorking(), error);
  } finally {
    if (handle.builtConnectors.length > 0) {
      await disposeBuiltConnectors(handle.builtConnectors, (level, message, metadata) => {
        handle.setWorking((working) => appendLog(working, level, message, null, metadata));
        void handle.emit();
      });
    }
  }
}

export async function executeApply(input: ExecuteApplyInput): Promise<RunRecord> {
  assertRunCanApply(input.run);
  const handle = await createPhaseHandle(
    input,
    {
      status: "running",
      summary: `${input.agent.name} is applying.`,
    },
    "Started apply phase.",
  );

  try {
    const module = await loadAgentModule(input.agent);
    if (module.mode !== "write" || typeof (module as WriteAgentModule).apply !== "function") {
      throw new Error(
        `Agent "${input.agent.slug}" is not a write agent.`,
      );
    }
    validatePlan(input.plan, input.agent.slug);
    assertWritePlanLimits(input.plan, module.writeLimits);
    const outcome: AgentRunResult = await (module as WriteAgentModule).apply(
      handle.ctx,
      input.plan,
    );
    const finishedAt = new Date().toISOString();
    const completed = handle.setWorking((working) => ({
      ...working,
      status: "completed",
      finishedAt,
      summary: outcome.summary,
      liveSummary: undefined,
      result: outcome.result,
      logs: [
        ...working.logs,
        buildLog(working.id, "info", "Apply phase completed.", finishedAt),
      ],
    }));
    await handle.emit();
    return completed;
  } catch (error) {
    return failPhase(input, handle.getWorking(), error);
  } finally {
    if (handle.builtConnectors.length > 0) {
      await disposeBuiltConnectors(handle.builtConnectors, (level, message, metadata) => {
        handle.setWorking((working) => appendLog(working, level, message, null, metadata));
        void handle.emit();
      });
    }
  }
}

function validatePlan(plan: WritePlan, agentSlug: string): void {
  if (!plan || typeof plan.summary !== "string" || plan.summary.length === 0) {
    throw new Error(`Agent "${agentSlug}" returned a plan without a summary.`);
  }
  const phraseProblem = confirmationPhraseProblem(plan.confirmationPhrase);
  if (phraseProblem) {
    throw new Error(
      `Agent "${agentSlug}" returned an unsafe confirmation phrase: ${phraseProblem}.`,
    );
  }
  if (!Array.isArray(plan.actions)) {
    throw new Error(`Agent "${agentSlug}" returned a plan without an actions array.`);
  }
  for (const action of plan.actions) {
    if (
      typeof action.id !== "string" ||
      typeof action.kind !== "string" ||
      typeof action.label !== "string"
    ) {
      throw new Error(
        `Agent "${agentSlug}" returned an action missing id/kind/label.`,
      );
    }
  }
}

/**
 * Read-only inspection of an agent's on-disk manifest, exposed to the
 * renderer for the Agent detail "preview" surface. Returns `undefined`
 * when no manifest.yaml can be found.
 */
export function loadAgentManifestPreview(
  agent: AgentSummary | RegistryAgentSummary,
): AgentManifestPreview | undefined {
  // The host supplies the skill contract. It has no user-editable YAML.
  if (isPortableSkill(agent.slug)) return undefined;
  let agentDir: string;
  try {
    agentDir = resolveAgentDirectory(agent);
  } catch {
    return undefined;
  }

  const yamlPath = join(agentDir, "manifest.yaml");
  if (!existsSync(yamlPath)) {
    return undefined;
  }
  const sourceText = readFileSync(yamlPath, "utf8");
  let manifest;
  try {
    manifest = parseAgentTemplate(sourceText);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Agent template at ${yamlPath} is invalid: ${message}`);
  }
  return {
    kind: "agent-template",
    ...(agent.registryPath ? { registryPath: agent.registryPath } : {}),
    manifest,
    sourceText,
  };
}

export async function loadAgentModule(
  agent: AgentSummary | RegistryAgentSummary,
): Promise<AgentModule> {
  if (isPortableSkill(agent.slug)) return portableAgentModule(agent);
  const agentDir = resolveAgentDirectory(agent);
  const yamlPath = join(agentDir, "manifest.yaml");
  if (!existsSync(yamlPath)) {
    throw new Error(
      `Agent "${agent.slug}" has no manifest.yaml at ${agentDir}.`,
    );
  }
  const manifest = parseAgentTemplate(readFileSync(yamlPath, "utf8"));
  if (manifest.execution?.kind === "script") {
    if (agent.slug === "intune-rbac-hardener" && manifest.descriptor.id === agent.slug &&
        (!agent.registryPath || agent.registryPath === "agents/intune-rbac-hardener")) {
      const agentsRoot = findBundledScriptAgentsRoot();
      const bundledDir = join(agentsRoot, agent.slug);
      const auditorDir = join(agentsRoot, "intune-rbac-auditor");
      const files = [join(bundledDir, "manifest.yaml"), join(bundledDir, "agent.mjs"),
        join(bundledDir, "plan.mjs"), ...["access.mjs", "collect.mjs", "broker.mjs"].map(name => join(auditorDir, name))];
      if (agentDir === bundledDir && files.every(file => existsSync(file) && realpathSync(file) === file) &&
          manifest.skills.filter(skill => skill.format === "write").every(skill =>
            skill.settings.scopes?.includes("DeviceManagementRBAC.ReadWrite.All"))) {
        return scriptAgentTemplateToModule(manifest, agentDir, {}, intuneRbacWritePolicy(agentDir, auditorDir));
      }
    }
    return scriptAgentTemplateToModule(manifest, agentDir);
  }
  return agentTemplateToModule(manifest);
}

/**
 * Optional override directory for OTA-updated agent manifests. When set,
 * `resolveAgentDirectory` checks `<dir>/<slug>/manifest.yaml` before the
 * bundled tree, so an over-the-air update applied from the public registry
 * takes precedence for non-script agents. Set once at
 * desktop startup via `setAgentUpdatesDir`. Defaults to undefined (no
 * override) so runtime tests and the CLI continue to read straight from
 * the bundled tree.
 */
let agentUpdatesDir: string | undefined;

export function setAgentUpdatesDir(dir: string | undefined): void {
  agentUpdatesDir = dir;
}

export function getAgentUpdatesDir(): string | undefined {
  return agentUpdatesDir;
}

/**
 * Compare two semver-ish strings of the form `MAJOR.MINOR.PATCH`.
 * Returns 1 if a > b, -1 if a < b, 0 if equal. Missing components default
 * to 0 (so "1.0" compares equal to "1.0.0"). Non-numeric segments are
 * treated as 0 — this is a forgiving comparator suitable for the update
 * detection path, not a full semver parser.
 */
export function compareSemver(a: string, b: string): number {
  const left = a.split(".").map((s) => Number.parseInt(s, 10) || 0);
  const right = b.split(".").map((s) => Number.parseInt(s, 10) || 0);
  const len = Math.max(left.length, right.length, 3);
  for (let i = 0; i < len; i++) {
    const l = left[i] ?? 0;
    const r = right[i] ?? 0;
    if (l > r) return 1;
    if (l < r) return -1;
  }
  return 0;
}

const NIGHTLY_VERSION = /^(\d+\.\d+\.\d+)-nightly\.(\d+)$/;

/**
 * Whether an app version meets an agent's minAppVersion. A plain minimum
 * keeps the compareSemver rule, where a nightly previews its release. A
 * nightly minimum, such as 0.7.3-nightly.20261120040000, names the first
 * nightly with the runtime features the manifest uses: an earlier nightly of
 * that release does not meet it, a later one does, and the stable release
 * always does. Released apps read the same minimum with compareSemver, which
 * also refuses the earlier nightlies.
 */
export function appVersionSatisfies(appVersion: string, minAppVersion: string): boolean {
  const min = NIGHTLY_VERSION.exec(minAppVersion.trim());
  if (!min) return compareSemver(appVersion, minAppVersion) >= 0;
  const app = NIGHTLY_VERSION.exec(appVersion.trim());
  const release = compareSemver(app ? app[1]! : appVersion, min[1]!);
  if (release !== 0) return release > 0;
  if (!app) return true;
  return BigInt(app[2]!) >= BigInt(min[2]!);
}

function resolveAgentDirectory(agent: AgentSummary | RegistryAgentSummary): string {
  // 0. OTA-updated manifest (if any) overrides the bundled copy. User-
  //    authored agents with an absolute registryPath still take precedence
  //    over this — they're locally edited and shouldn't be silently
  //    replaced by an update.
  if (agentUpdatesDir && !(agent.registryPath && isAbsolutePath(agent.registryPath))) {
    const overrideDir = join(agentUpdatesDir, agent.slug);
    if (existsSync(overrideDir) && statSync(overrideDir).isDirectory()) {
      const overrideManifest = join(overrideDir, "manifest.yaml");
      if (existsSync(overrideManifest)) {
        // Only manifests are downloaded. Script code ships with the app.
        try {
          if (parseAgentTemplate(readFileSync(overrideManifest, "utf8")).execution?.kind !== "script") {
            return overrideDir;
          }
        } catch {
          // Keep the override so the caller can report the manifest error.
          return overrideDir;
        }
      }
    }
  }

  // 1. Absolute registryPath wins (user-authored agents stamp their
  //    absolute path on save). This lets the same slug coexist between
  //    the bundled tree and the user dir without collision.
  if (agent.registryPath && isAbsolutePath(agent.registryPath)) {
    if (existsSync(agent.registryPath) && statSync(agent.registryPath).isDirectory()) {
      return agent.registryPath;
    }
  }

  // 2. Built-in tree: <repoRoot>/agents/<slug>.
  const agentsRoot = findAgentsRoot();
  const slugDir = join(agentsRoot, agent.slug);
  if (existsSync(slugDir) && statSync(slugDir).isDirectory()) {
    return slugDir;
  }

  // 3. Legacy relative registryPath ("agents/<slug>").
  if (agent.registryPath) {
    const fragments = agent.registryPath.split(/[\\/]/);
    const tailSegments = fragments[0] === builtInRegistryRoot ? fragments.slice(1) : fragments;
    const candidate = join(agentsRoot, ...tailSegments);
    if (existsSync(candidate) && statSync(candidate).isDirectory()) {
      return candidate;
    }
  }

  throw new Error(`Unable to locate agent directory for "${agent.slug}".`);
}

function isAbsolutePath(value: string): boolean {
  // Cross-platform absolute-path heuristic. Avoids importing path.isAbsolute
  // to keep the module loadable in the renderer test harness.
  return /^[/\\]/.test(value) || /^[A-Za-z]:[/\\]/.test(value);
}

/**
 * Optional fixed folder of the bundled agents. A headless host sets it to
 * the `agents` folder of its own release checkout, so the current
 * directory never decides which agents run. Defaults to undefined: the
 * folder is searched from the current directory and the runtime's
 * location, as before.
 */
let builtInAgentsRoot: string | undefined;

export function setBuiltInAgentsRoot(dir: string | undefined): void {
  builtInAgentsRoot = dir;
}

function findBundledScriptAgentsRoot(): string {
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  return findAgentsRoot(resourcesPath
    ? [resourcesPath, dirname(fileURLToPath(import.meta.url))]
    : [dirname(fileURLToPath(import.meta.url))]);
}

function findAgentsRoot(startPaths = getSearchStartPaths()): string {
  if (builtInAgentsRoot !== undefined) return builtInAgentsRoot;
  for (const startPath of startPaths) {
    let currentPath = resolve(startPath);

    while (true) {
      const candidate = join(currentPath, builtInRegistryRoot);
      if (existsSync(candidate) && statSync(candidate).isDirectory()) {
        return candidate;
      }

      const parentPath = dirname(currentPath);
      if (parentPath === currentPath) {
        break;
      }
      currentPath = parentPath;
    }
  }

  throw new Error("Unable to locate the root agents folder.");
}

function getSearchStartPaths(): string[] {
  const electronProcess = process as NodeJS.Process & {
    resourcesPath?: string;
  };
  const resourcesPath =
    typeof electronProcess.resourcesPath === "string"
      ? electronProcess.resourcesPath
      : undefined;

  return [
    process.cwd(),
    dirname(fileURLToPath(import.meta.url)),
    ...(resourcesPath ? [resourcesPath] : []),
  ];
}

function loadRegistrySummaryFromYaml(
  agentPath: string,
  options: { absoluteRegistryPath?: boolean } = {},
): RegistryAgentSummary {
  // Throws on an invalid manifest; listAgentsInRoot records it per agent.
  const manifest = parseAgentTemplate(readFileSync(join(agentPath, "manifest.yaml"), "utf8"));

  // User-authored agents (NL2Agent) sit outside the bundled `agents/`
  // tree, so a "agents/<slug>" relative path would be ambiguous or
  // outright wrong. For those we stamp the absolute path; the dir
  // resolver checks for it before falling back to the bundled root.
  const registryPath = options.absoluteRegistryPath
    ? agentPath
    : relativeRegistryPath(agentPath);

  return {
    ...agentTemplateToRegistrySummary(manifest),
    registryPath,
  };
}

function normalizeIsoDate(value: Date | string, fieldName: string): string {
  if (value instanceof Date) {
    return value.toISOString();
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid ${fieldName}: ${value}`);
  }

  return parsed.toISOString();
}

function buildLog(
  runId: string,
  level: RunLogLevel,
  message: string,
  timestamp: string,
  stepId?: string,
  metadata?: Record<string, unknown>,
): RunLogRecord {
  const log: RunLogRecord = {
    id: `${runId}_${timestamp}_${Math.random().toString(36).slice(2, 8)}`,
    runId,
    timestamp,
    level,
    message,
  };
  if (stepId) {
    log.stepId = stepId;
  }
  if (metadata) {
    log.metadata = metadata;
  }
  return log;
}

function appendLog(
  run: RunRecord,
  level: RunLogLevel,
  message: string,
  stepId: string | null,
  metadata?: Record<string, unknown>,
): RunRecord {
  const now = new Date().toISOString();
  return {
    ...run,
    logs: [
      ...run.logs,
      buildLog(run.id, level, message, now, stepId ?? undefined, metadata),
    ],
  };
}

function relativeRegistryPath(agentPath: string): string {
  const agentsIndex = agentPath.split(/[\\/]/).lastIndexOf("agents");
  if (agentsIndex < 0) {
    return agentPath;
  }

  return agentPath.split(/[\\/]/).slice(agentsIndex).join("/");
}

function toAgentDefinition(agent: AgentSummary): RunContext["agent"] {
  // graphOperations is intentionally not threaded onto ctx.agent yet — runtime
  // instrumentation that cross-checks declared vs. actual ctx.graph calls is a
  // follow-up slice. Expose it here when that lands so agents can self-inspect.
  return {
    id: agent.id,
    registryId: agent.registryId,
    registryPath: agent.registryPath,
    slug: agent.slug,
    name: agent.name,
    description: agent.description,
    mode: agent.mode,
    category: agent.category,
    tier: agent.tier ?? "agent",
    requiresEntraTier: agent.requiresEntraTier ?? "free",
    scopes: agent.scopes,
    author: agent.author,
    version: agent.version,
    preferredModel: agent.preferredModel,
    execution: agent.execution,
    ...(agent.writeLimits ? { writeLimits: agent.writeLimits } : {}),
  };
}

export { createCopilotLlm, probeCopilotInstallation, probeCopilotLlm } from "./llm-copilot.js";
export { createGeminiLlm, GEMINI_DEFAULT_MODEL, probeGeminiLlm } from "./llm-gemini.js";
export type { CliProbe, CliFailure } from "./cli-provider.js";
export { discoverCli } from "./cli-provider.js";
export { cliSpawn } from "./cli-invocation.js";

export { classifyNetworkFailure, type NetworkFailureKind } from "./network-failure.js";
export { describeModelServerCheckFailure, modelServerHttpFailure } from "./model-server-check-failure.js";

export { lookupDirectory } from "./directory-settings.js";
export * from "./redaction.js";
export * from "./canonical-egress.js";
export * from "./redaction-stopwords.js";
export * from "./machines.js";
export * from "./llm-machines.js";
export * from "./ollama-model-management.js";

export * from "./lm-studio-model-management.js";
