import type { MicrosoftAdminContext } from "./mcp/microsoft-admin.js";
import { isDeviceCheck, type DeviceCheckReview } from "@openadminos/agent-sdk";
import { compileDeviceCheck, DEVICE_CHECK_SCOPE, deviceCheckBinding, digest, repeatedChecks } from "./intune-chat/device-check.js";
import { afterScheduledAttempt, savedTiming, sameTiming, scheduleDueAtMs, validateAgentSchedule } from "../src/shared/agent-schedule.js";
import { isPortableSkill, PORTABLE_SKILL_SLUGS, lmStudioSpeedKey, ollamaSpeedKey, type LocalModelRuntime, type LocalModelSpeedMeasurement } from "@openadminos/agent-sdk";
import type { ConfirmationAudit } from "./device-control/confirmation-window.js";
import { gatewayAudit, originFields, originKey, otherDeviceControlSession } from "./device-control/origin.js";
import type { GatewayDeviceTool } from "./gateway/device-control.js";
import type { GatewayRedactionContext } from "./gateway/redaction.js";
import type { GatewayClientIdentity } from "./gateway/server.js";
import { checkWindowsAi, refreshWindowsAiPackage, requireWindowsAiHelper, setupWindowsAi, WINDOWS_AI_RETRY_MS, type ConfirmWindowsAi } from "./windows-ai.js";
import { directFetch } from "./retrieval/direct-fetch.js";
import { DesktopControlSession } from "./device-control/desktop/session.js";
import { desktopHelperPath, DesktopMcpHelperClient, type HelperOptions } from "./device-control/desktop/helper-client.js";
import { permitsDesktopCapture } from "./device-control/desktop-policy.js";
import { desktopToolDefinitions, desktopTools, isDesktopCaptureTool, type DesktopTool } from "./device-control/desktop/tools.js";
import { createDeviceControl } from "./device-control/index.js";
import type { DeviceControlInteraction } from "./device-control/interaction.js";
import { DeviceControlRefusal } from "./device-control/refusal.js";
import { PORTAL_NAMES } from "./device-control/portals.js";
import { z } from "zod";
import type { ActiveDeviceControlSession, DeviceControlApproval, DeviceControlOrigin, LlmImage } from "@openadminos/agent-sdk";
import { isOllamaCloudModel, isRemoteBackedModel, REDACTION_CATEGORIES, type LlmOptions, type RedactionCategories, type RedactionSettingChange, type RedactionSettings } from "@openadminos/agent-sdk";
import { collectRedactionValues, HostedRedactionSession, withHostedRedaction, type RedactionEntry, type RedactionValue } from "@openadminos/runtime";
import { readRedactionPreferences, resolveRedactionSettings, type RedactionPreferences, type RedactionScope } from "./hosted-redaction.js";
import { redactSupportSecrets } from "./support-issue-format.js";
import type { ChatDateTimeLocale } from "../src/shared/chat-date-time.js";
import { activeModelProvider, isOnDeviceModel, providerForModel } from "@openadminos/agent-sdk";
import { OfficeService } from "./office.js";
import { ranOnThisDesktop, sandboxRunBinding, storedSandboxRun, storedSandboxRunDigest } from "./sandbox-runs.js";
import { incidentScope } from "../src/shared/incidents.js";
import { mfaNameAccess, mfaReportScope } from "../src/shared/mfa-gap.js";
import { mfaGapIds, readMfaAccountNames } from "./mfa-gap.js";
import type { SchedulePlacement } from "./schedule-placements.js";
import type { SandboxRunAttestation, SandboxRunWrite, SandboxRunAttestResult } from "./sandboxes/service.js";
import { describeNetworkFailure, timeoutWhenAborted, type ProxyResolver } from "./network-failure.js";
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { syncDirectory, writeFileDurably } from "./durable-file.js";
import { atomicRename } from "./atomic-rename.js";
import {
  appendConfigurationAudit,
  diffConfigurationAudit,
  sanitizeConfigurationAudit,
  CONFIGURATION_AUDIT_MAX_EVENTS,
  type ConfigurationAuditEvent,
  type ManagedPolicyRecord,
} from "./configuration-audit.js";
import { completeWithPromiseNudge, eachAttemptWithin } from "./intune-chat/unkept-promise.js";
import {
  applyNovaProfilePatch,
  effectiveNovaProfile,
  migrateNovaProfile,
  novaProfileView,
  novaProfileWithoutOrganizations,
  revertNovaInstructions,
  sanitizeNovaProfile,
} from "./nova-profile.js";
import {
  ManagedPolicyError,
  modelLockedMessage,
  providerLockedMessage,
  providerNotAllowedMessage,
  publicReferenceNotAllowedMessage,
  registrationLockedMessage,
} from "./managed-policy.js";
import {
  applyManagedPolicy,
  applyManagedPolicyToProviders,
  managedPolicyForRenderer,
  markManagedRegistrations,
  policyRegistrationKey,
  registrationKey,
  sanitizeManagedPolicyRecord,
} from "./managed-policy-state.js";
import { dirname, join, sep } from "node:path";
import {
  acquireTokenSilent,
  auditGraphWritesFetch,
  appVersionSatisfies,
  compareSemver,
  createGraphAdapter,
  type GraphWriteAuditSink,
  createClaudeCodeLlm,
  createAzureOpenAiLlm,
  createCodexLlm,
  createCopilotLlm,
  createGeminiLlm,
  createAppleFoundationLlm,
  createWindowsAiLlm,
  createLmStudioLlm,
  createLemonadeLlm,
  createMachinesLlm,
  classifyLemonadeEndpoint,
  resolveLemonadeEndpoint,
  DEFAULT_AUTHORITY,
  GRAPH_CLI_CLIENT_ID,
  GRAPH_DEFAULT_SCOPE,
  scopesFromAuthenticationResult,
  authorityForDirectory,
  createMsalClient,
  defaultClientId,
  createOllamaLlm,
  createRegistryInstallCountPayload,
  createTenantSession,
  awaitWithSignal,
  probeSubscribedSkus,
  SubscribedSkusProbeError,
  findConnectorFactory,
  fenceTenantData,
  withTenantDataInstructions,
  withTenantDataOutputFilter,
  wrapConnector,
  findRegistryAgentById,
  bundledDeviceHealthSkill,
  portableAgent,
  effectiveAgentManifestIssue,
  listAllRegistryAgentsWithIssues,
  listRegisteredConnectors,
  loadAgentManifestPreview,
  loadAgentModule,
  lookupDirectory,
  noSecrets,
  noopLlm,
  parseAgentTemplate,
  probeAzureOpenAi,
  ollamaEndpointOverride,
  removeAccount,
  runInteractiveFlow,
  assertSignedInAccount,
  TenantAccountMismatchError,
  setAgentUpdatesDir,
  toInstalledAgent,
  type TokenCacheStorage,
  classifyLmStudioEndpoint,
  classifyOllamaEndpoint,
  cliSpawn,
  resolveLmStudioEndpoint,
  resolveOllamaEndpoint,
  isRefusedRedirect,
  modelServerRedirect,
  redirectRefusedDetail,
} from "@openadminos/runtime";
import type {
  AgentDraft,
  AgentCommunitySubmissionMetadata,
  AgentCommunitySubmissionReview,
  AgentCommunitySubmissionResult,
  AgentDraftPreflightResult,
  AuditLogExportResult,
  AuditLogStatus,
  ConnectorAuditEntry,
  ExportAgentBundleResult,
  ExportAuditLogInput,
  AgentManifestPreview,
  AgentUpdateReview,
  ChatInvestigationMode,
  ChatInvestigationSettings,
  ConnectorSummary,
  DriftHistoryPruneResult,
  DriftPruneTrigger,
  DriftRetentionSettings,
  RequestedScope,
  RunGraphApi,
  RunLlmApi,
  RunLogLevel,
  RunHistoryPruneResult,
  RunHistoryPruneTrigger,
  RunHistoryRetentionSettings,
  ProviderTestResult,
  StartRunOptions,
  SavedAppRegistration,
  TenantAppRegistration,
  ConnectTenantOptions,
  OrganizationMigrationNotice,
  OrganizationRecord,
  TenantRecord,
  TenantSession,
  AzureOpenAIProviderConfig,
  GraphCacheRefreshResult,
  GraphCacheRefreshScheduleSettings,
  GraphCacheStatus,
  CreateDriftBaselineInput,
  DriftBaseline,
  DriftBaselineDriftInput,
  DriftBaselineDriftResult,
  DriftEntryDetail,
  DriftEntryDetailInput,
  DriftObjectHistoryInput,
  DriftObjectHistoryResult,
  DriftStatus,
  DriftTenantCompareInput,
  DriftTenantCompareResult,
  DriftTimeCompareInput,
  DriftTimeCompareResult,
  DriftTimelineInput,
  DriftTimelineResult,
  DriftBaselineExportBundle,
  DriftBundleCompareInput,
  DriftBundleCompareResult,
  FleetDriftStatusInput,
  FleetDriftStatusResult,
  ListDriftBaselinesInput,
  StartBaselineRollbackInput,
  RenameDriftBaselineInput,
  RetireDriftBaselineInput,
  ImportMultiTenantResultToWorkspacesInput,
  ImportMultiTenantResultToWorkspacesResult,
  CreateWorkspaceInput,
  IntuneChatConversation,
  IntuneChatMessage,
  IntuneChatStreamEvent,
  LocalDataSummary,
  MultiTenantAgentBatch,
  MultiTenantChatJob,
  MultiTenantChatRunResult,
  MultiTenantChatStreamEvent,
  PinWorkspaceEvidenceInput,
  PreflightMultiTenantChatInput,
  QueueMultiTenantAgentBatchInput,
  QueueMultiTenantAgentBatchResult,
  RefreshGraphCacheOptions,
  ResetSelfTrainingInput,
  RunMultiTenantChatInput,
  SavedMultiTenantQuery,
  SetAzureOpenAIProviderConfigInput,
  SetDriftRetentionSettingsInput,
  SetGraphCacheRefreshScheduleInput,
  SetRunHistoryRetentionSettingsInput,
  SelfTrainingSettings,
  SelfTrainingSuggestion,
  SelfTrainingSuggestionStatus,
  SendIntuneChatMessageInput,
  SendIntuneChatMessageResult,
  SecretAccessor,
  TenantGroup,
  TenantScopePreflight,
  UpdateWorkspaceInput,
  WorkspaceDetail,
  WorkspaceEvidence,
  WorkspaceLink,
  WorkspaceNote,
  WorkspaceSummary,
} from "@openadminos/agent-sdk";
import {
  deriveTrustState,
  agentServiceIds,
  missingServicesForAgent,
  agentSettingError,
  hardenerReadScopes,
  DIRECTORY_PICKER_SCOPES,
  type AgentSettingsPrecheck,
  type AgentSettingsSuggestions,
  type DirectoryLookup,
  type MfaAccountNames,
  DEFAULT_AZURE_OPENAI_API_VERSION,
  DEFAULT_DRIFT_RETENTION_SETTINGS,
  DEFAULT_RUN_HISTORY_RETENTION_SETTINGS,
  grantedScopeSet,
  grantedParts,
  grantsFromTokenScopes,
  invalidAgentManifestCopy,
  mergeGrantedScopes,
  missingServiceCopy,
  normalizeOrganizationName,
  ORGANIZATION_NAME_MAX_LENGTH,
  organizationNameLength,
  organizationForTenant,
  reconcileOrganizations,
  qualifyScope,
  normalizeGraphScopeName,
  providerCatalog,
  resolveProviderDefaultModel,
  runInitiator,
  graphAccessDenialFromError,
  requestedScopes,
  SERVICE_PARTS,
  servicePartById,
  toResourceScopes,
  isSplashtopChangeKind,
  SPLASHTOP_SERVICE,
  splashtopPartOn,
  type ConnectSplashtopInput,
  type PrepareSplashtopChangeInput,
  type RotateSplashtopTokenInput,
  type SplashtopChangeKind,
  type SplashtopChangeTarget,
  type SplashtopConnectionSummary,
  type AgentDiscordDelivery,
  type AgentOutlookDelivery,
  type AgentSchedule,
  type AgentScheduleInput,
  type ScheduleModelDestination,
  type AgentSignalDelivery,
  type AgentSlackDelivery,
  type AgentSummary,
  type AgentTeamsDelivery,
  type AgentWhatsAppWebDelivery,
  type AppState,
  type FirstRunCheckpoint,
  isManagedSettingLocked,
  managedLockedModel,
  managedNovaMemoryOff,
  managedProviderAllowed,
  managedPublicReferenceAllowed,
  type ManagedPolicyStatus,
  type ManagedPolicyValues,
  type EffectiveNovaProfile,
  type NovaProfile,
  type NovaProfileView,
  type NovaRecordsView,
  type McpServerSummary,
  type ProviderId,
  type ModelScanOutcome,
  type ModelScanProbe,
  type ModelScanResult,
  type ProviderSummary,
  type StartMachinePoolInput,
  type InvalidAgentManifest,
  type RegistryAgentSummary,
  type TenantTierProbeWarning,
  type TenantCheckProgress,
  type RunRecord,
  type UpdateChannel,
  type WhatsAppWebGroupRef,
  type WhatsAppWebSendResult,
  type WhatsAppWebStatus,
} from "@openadminos/agent-sdk";
import {
  InteractionRequiredAuthError,
  type AuthenticationResult,
  type PublicClientApplication,
} from "@azure/msal-node";
import {
  WHATSAPP_WEB_CONNECTOR_ID,
  getWhatsAppWebClient,
  resumeWhatsAppWebClients,
  stopAllWhatsAppWebClients,
  type WhatsAppWebClient,
} from "@openadminos/connector-whatsapp-web";

import { SafeStorageTokenCacheStore } from "./secret-store.js";
import { csvCell } from "../src/shared/csv.js";
import { defaultUpdateChannel } from "../src/shared/update-channel.js";
import { SafeStorageConnectorSecretStore } from "./connector-secret-store.js";
import { SafeStorageProviderSecretStore } from "./provider-secret-store.js";
import { searchEndpoints } from "./graph-catalog.js";
import { isProviderReady, pickLocalProviderToAutoSelect } from "../src/shared/provider-detection.js";
import {
  MODEL_SCAN_RETRY_TIMEOUT_MS,
  MODEL_SCAN_TIMEOUT_MS,
  buildModelScanChecks,
  scanProviderCheck,
  runModelScan,
  lmStudioAppInstalled,
  runtimeLaunch,
  runtimeReadyUrl,
  startLocalRuntime,
  runScanCheck,
  scanOutcome,
  type ModelScanCheck,
} from "./model-scan.js";

import {
  DEFAULT_REGISTRY_SOURCE,
  readCachedRegistry,
  refreshRegistry,
  validateRegistrySource,
} from "./registry-client.js";
import { IntelligenceSqliteStore, type HostedProviderConsentAuditRecord } from "./intune-chat/sqlite-store.js";
import { NOVA_NOTES_OFF_BY_POLICY, NOVA_RECORDS_UNAVAILABLE, NovaMemory, NovaMemoryError, openNovaDatabase } from "./nova-memory.js";
import { NOVA_FOLLOW_UP_PROVIDER_MOVED, NOVA_FOLLOW_UP_PROVIDER_NOT_ALLOWED, NOVA_FOLLOW_UP_RUN_MS, NOVA_FOLLOW_UP_TIMED_OUT, novaFollowUpFireDecision, NovaFollowUpError, NovaFollowUps } from "./nova-followups.js";
import { NOVA_FOLLOW_UP_CONSENT_NOT_KEPT, NOVA_FOLLOW_UP_PROVIDER_CHANGED, NOVA_ORGANIZATION_CHANGED, NOVA_VOICE_CONSENT_NOT_KEPT } from "./nova-actions.js";
import {
  AUDIT_CHAIN_START_HASH,
  AUDIT_LOG_RETENTION_DAYS,
  AuditLogBehindError,
  AuditLogIntegrityError,
  AuditLogStore,
  canonicalJson,
  chainHash,
  graphWriteAuditSink,
  trackedAuditSink,
  type AuditLogActor,
  type AuditLogChainSummary,
  type AuditLogEvent,
  type AuditLogEventSeed,
  type AuditLogEventSource,
} from "./audit-log.js";
import { ChatAttempts, chatAuthority } from "./intune-chat/attempts.js";
import { sameChatAccount } from "./intune-chat/run-links.js";
import { IntuneChatService, chatToolUseStatus, type IntuneChatStreamOptions } from "./intune-chat/service.js";
import { mcpChatServerOf, mcpChatToolName, mcpPrivateTermsForTenant, type McpChatContext, type McpChatServer, type McpChatTool } from "./intune-chat/tools.js";
import { TenantValueIndex } from "./intune-chat/tenant-values.js";
import { desktopPlatform, MACOS_DESKTOP_MINIMUM_REASON, macosDesktopSupported, effectiveDesktopMode, effectivePortalMode, effectivePortals, eligibleDesktopMode, eligiblePortalMode, VERIFIED_DESKTOP_CONTROL_PLATFORMS, VERIFIED_DEVICE_CONTROL_PLATFORMS } from "./device-control/policy.js";
import { portalToolDefinitions } from "./device-control/tools.js";
import { LOCAL_MCP_CATALOG, MCP_CATALOG, MICROSOFT_ADMIN_ID, MICROSOFT_ADMIN_URL, mcpHost, type LocalMcpCatalogEntry, type McpCatalogEntry } from "./mcp/catalog.js";
import type { ConnectSophosInput, PrepareSophosChangeInput } from "@openadminos/agent-sdk";
import { listSophosTargets, prepareSophosPlan, recheckSophosTarget, verifySophosAcceptance } from "./sophos/plans.js";
import { isSophosId, isSophosRegionHost } from "@openadminos/agent-sdk";
import { readSophos } from "./sophos/reads.js";
import { SophosService } from "./sophos/service.js";
import { SplashtopApiError, type SplashtopFetch } from "./splashtop/api.js";
import { buildSplashtopChangePlan, isPlannedSplashtopRequest, validateSplashtopChangeRequest } from "./splashtop/plans.js";
import { runSplashtopRead } from "./splashtop/reads.js";
import { SplashtopService } from "./splashtop/service.js";
import { listSplashtopChangeTargets } from "./splashtop/targets.js";
import { MemorySplashtopTokenStore, SafeStorageSplashtopTokenStore, type SplashtopTokenStore } from "./splashtop/token-store.js";
import type { DesktopChatContext, PortalChatContext, SplashtopChatContext, SophosChatContext } from "./intune-chat/tools.js";
import { isAllowedTool, McpHost, McpHostError, type McpEndpoint, type McpToolInfo } from "./mcp/host.js";
import { definitionForResource } from "./intune-chat/planner.js";
import { DriftService } from "./intune-chat/drift/service.js";
import { GatewayService, type GatewayConfig, type GatewayConfigContext } from "./gateway/service.js";
import { machineIdentityStorage, loadMachineIdentity } from "./machines/identity.js";
import { LlamaWorker } from "./machines/llama-process.js";
import { LLAMA_BUILD, LlamaRelease } from "./machines/llama-release.js";
import { MachinePool } from "./machines/pool.js";
import { localHardware, localHello } from "./machines/protocol.js";
import { MachinesProvider } from "./machines/provider.js";
import { sanitizeMachinesConfig } from "./machines/config.js";
import { MachinesService, type MachinesConfig } from "./machines/service.js";
import {
  fetchLoopback,
  RetrievalIndex,
  ollamaEmbedQuery,
  DEFAULT_INDEX_EMBEDDING_MODEL,
  type RetrievalStatus,
} from "./retrieval/retrieval.js";
import {
  EmbeddingPullStalledError,
  embeddingEndpoint,
  embeddingModelState,
  pullEmbeddingModel,
} from "./retrieval/embedding-model.js";
import {
  DEFAULT_INDEX_BASE_URL,
  downloadIndex,
  fetchIndexManifest,
  installIndexFromDirectory,
} from "./retrieval/install.js";
import { DataFolderSealedError, dataFolderSealed, sealDataFolder, unsealDataFolder } from "./data-folder-seal.js";
import { LOCAL_RESET_MARKER_FILES } from "./local-reset.js";
import { LocalResetInProgressError, OrganizationBoundaryError, ScheduleUnavailableError, RunService, assessmentBinding, gatewayRejectionCoolingDown, scheduleModelDestination, type RunGraphExecution, type SplashtopRunClient } from "./runs.js";
import { RunDeliveryService } from "./run-delivery.js";
import { holdDelivery, stageRunDeliveries } from "./run-delivery-intent.js";
import {
  OUTLOOK_CONNECTOR_ID,
  SLACK_CONNECTOR_ID,
  DISCORD_CONNECTOR_ID,
  SIGNAL_CONNECTOR_ID,
  whatsappWebStatusToConnectorStatus,
  type RunDeliveryQueueItem,
} from "./run-delivery-format.js";
import {
  assertAgentCompatible,
  assertValidAgentSlug,
  buildAgentBundleMetadata,
  buildAgentCommunitySubmissionReview,
  buildAgentProvenance,
  buildAgentReadme,
  buildAgentUpdateReview,
  buildNl2AgentRepairPrompt,
  buildNl2AgentSystemPrompt,
  collectManifestScopes,
  preflightConnectorRequirements,
  promptLooksWritey,
  safeUserAgentDirectory,
  sanitizeSettingsAgainstSchema,
  sha256,
  stripCodeFences,
  validateAgentDraftSource,
  withAgentCompatibility,
} from "./agent-draft-helpers.js";
import {
  checkAppleFoundation,
  checkAzureOpenAI,
  checkClaudeCode,
  checkCodex,
  checkAdditionalCli,
  checkLemonade,
  checkLmStudio,
  checkOllama,
  isProviderId,
  ollamaModelIsOnDevice,
  readLocalOllamaModelCloud,
} from "./provider-detail.js";
import {
  DEFAULT_STATS_API_URL,
  canonicalClientId,
  connectedAccountOf,
  createLocalOnlyTenantSession,
  entryToRegistrySummary,
  forgetAppRegistration,
  humanizeMsalError,
  humanizeScheduledRunError,
  withoutMisclassifiedGraphDenial,
  isNodeError,
  signInTargetFor,
  normalizeWorkspaceInstructions,
  normalizeWorkspaceTitle,
  rememberAppRegistration,
  sanitizeSavedAppRegistrations,
  SAVED_APP_REGISTRATION_LABEL_MAX_LENGTH,
  tenantNamesById,
  tokenCacheForPartition,
  tokenCachePartition,
} from "./state-helpers.js";
import { lookupEndpoint } from "./graph-catalog.js";
import { TenantClosedError, TenantLifecycle } from "./tenant-lifecycle.js";
import { filterClosedTenantChanges, sanitizeTenantRemovals, tenantCleanupPendingMessage, tenantRemovalFor, type TenantRemovalRecord } from "./tenant-removal.js";
export { __agentDraftTestUtils } from "./agent-draft-helpers.js";


function parseFirstRunCheckpoint(value: unknown): FirstRunCheckpoint | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { step, organizationId, agentId, runId } = value as Record<string, unknown>;
  if (step === "model" || step === "microsoft") return { step };
  if (typeof organizationId !== "string" || organizationId.length > 128 || !organizationId.trim()) return undefined;
  if (step === "agent" && agentId === undefined) return { step, organizationId };
  if (typeof agentId !== "string" || !/^[a-z0-9][a-z0-9-]{0,127}$/.test(agentId)) return undefined;
  if (step === "agent" || step === "review") return { step, organizationId, agentId };
  if (step === "result" && typeof runId === "string" && runId.length > 0 && runId.length <= 128) {
    return { step, organizationId, agentId, runId };
  }
  return undefined;
}

interface PersistedState {
  localModelSpeeds?: Partial<Record<LocalModelRuntime, Record<string, LocalModelSpeedMeasurement>>>;
  redaction?: RedactionPreferences;
  activeProviderId: ProviderId;
  /**
   * Whether the user ever picked a provider. Only `false` lets the host
   * select a ready local provider automatically. Fresh state files are
   * written with `false`. State files from earlier versions do not have the
   * field, and their `activeProviderId` cannot tell an explicit Ollama pick
   * from the old default, so `read()` treats a missing field as chosen:
   * existing installs are never switched.
   */
  providerChosenByUser?: boolean;
  /**
   * Set only when this state file was created by this launch: a fresh
   * install runs the first-launch model scan once, then clears it.
   */
  firstRunScan?: "pending";
  /** The first launch went to provider setup before Connect Microsoft 365; it shows later, once. */
  firstRunMicrosoftStep?: "pending";
  firstRunCheckpoint?: FirstRunCheckpoint;
  /** The one-time removal of pilot mode's sample tenant happened; a one-line notice says so once. */
  sampleDataRemovedNotice?: true;
  /**
   * The local provider the host selected automatically, and whether the
   * one-time Chat notice about it was dismissed. Cleared by an explicit
   * provider choice.
   */
  providerAutoSelection?: { providerId: ProviderId; noticeDismissed: boolean };
  /**
   * User-picked model override per provider. When the provider exposes
   * multiple installed models, the user can pick which one is "active"
   * for that provider. Absent → fall back to the provider's first
   * reported model. Stamped onto each new run at queue time.
   */
  activeModelByProviderId?: Partial<Record<ProviderId, string>>;
  installedAgents: AgentSummary[];
  runs: RunRecord[];
  tenants: TenantRecord[];
  activeTenantId?: string;
  /**
   * Organizations above the tenants, reconciled on every read (see
   * `organizations.ts`). Absent only in state files written before
   * organizations; reading one migrates it, and the next write saves it.
   */
  organizations?: OrganizationRecord[];
  /** What the move to organizations did with schedules, until dismissed. */
  organizationMigration?: OrganizationMigrationNotice;
  /**
   * Custom app registrations used for a successful connect, most recent
   * first. Public identifiers only, never secrets. Bounded and validated
   * on read.
   */
  savedAppRegistrations?: SavedAppRegistration[];
  automaticNetworkRequestsEnabled?: boolean;
  /**
   * Whether packaged builds report aggregate public registry install counts.
   * Defaults to true; users can disable it from Settings -> Privacy.
   */
  registryInstallCountsEnabled?: boolean;
  /** Latest UTC year for which this device attempted each public install count. */
  registryInstallCountYears?: Record<string, number>;
  /**
   * Automatic documentation-index install. On by default: grounding
   * measurably improves answers, so every admin should get it without
   * having to find a setting. Admins on restricted or metered networks
   * can turn it off, and it never runs while it is off.
   */
  retrievalAutoInstall?: boolean;
  /** Last automatic attempt, so a failure does not retry every launch. */
  retrievalAutoInstallAttemptedAt?: string;
  /** Last background attempt to pull the embedding model via Ollama. */
  embeddingModelPullAttemptedAt?: string;
  /** Why the last background pull failed, shown in Settings until a pull succeeds. */
  embeddingModelPullError?: string;
  /**
   * MCP write-gateway configuration. Each paired client keeps only the
   * SHA-256 hash of its own token; the token is shown once at pairing
   * and stored nowhere. Off by default.
   */
  gateway?: GatewayConfig;
  machines?: MachinesConfig;
  deviceControlIntroSeen?: boolean;
  /**
   * Enables experimental MXC-backed code execution for preview script
   * agents. Undefined means "no saved preference yet" so the host may
   * honor a launch-time developer env override.
   */
  sandboxedCodeEnabled?: boolean;
  /**
   * Desktop update channel the admin picked. Undefined means no choice
   * yet, so the updater follows the installed build: a nightly build
   * follows nightlies, a stable build follows stable releases.
   */
  updateChannel?: UpdateChannel;
  /**
   * Per-connector persisted state. Keyed by connector id. Stores the
   * user-supplied config (validated against the connector's
   * `configSchema`) plus the last health-check outcome so the
   * Connectors page can render status without re-testing on every load.
   */
  novaConnectorAudit?: Array<{ tenantId: string; timestamp: string; entry: ConnectorAuditEntry }>;
  /**
   * Connection, organization, provider, model, public reference and
   * schedule assignment changes, recorded by `write()`. Kept apart from
   * run history, so run retention never prunes them. Identifiers and
   * names only, never tokens, secrets, prompts or tenant content.
   */
  configurationAudit?: ConfigurationAuditEvent[];
  /** The IT policy file as last applied, so its changes are recorded once (see managed-policy.ts). */
  managedPolicy?: ManagedPolicyRecord;
  /** Nova's settings (see nova-profile.ts). Changes are configuration audit events. */
  novaProfile?: NovaProfile;
  /**
   * Disconnects whose cleanup has not finished (see tenant-removal.ts). The
   * tenant is gone from `tenants` and refused everywhere; cleanup resumes
   * at the next launch, before any background work starts.
   */
  tenantRemovals?: TenantRemovalRecord[];
  connectors?: Record<
    string,
    {
      config: Record<string, unknown>;
      /** Rotated before replacing a connector account or secret. Never a token. */
      deliveryIdentity?: string;
      status?: ConnectorSummary["status"];
      lastTestedAt?: string;
      lastTestMessage?: string;
    }
  >;
  /**
   * Per-provider persisted configuration. Secret values are never stored here;
   * Azure OpenAI's API key lives in provider safeStorage under userData.
   */
  providerConfigs?: {
    azureOpenAI?: {
      endpoint: string;
      deployment: string;
      apiVersion: string;
    };
  };
  /**
   * Durable, local queue for post-run connector delivery. Items are
   * enqueued when a run first reaches a terminal state and retried on
   * app startup / scheduler ticks if the previous process exited or a
   * transient connector failure occurred.
   */
  runDeliveryQueue?: RunDeliveryQueueItem[];
  /**
   * Local run-history retention. Defaults are intentionally generous:
   * keep the newest 500 runs and anything queued in the last 180 days.
   */
  runHistoryRetention?: RunHistoryRetentionSettings;
  /**
   * Last persisted prune result. Scheduler/startup only write this when
   * records were actually deleted; manual "Prune now" writes even when
   * the result is zero so the admin gets an honest result.
   */
  lastRunHistoryPrune?: RunHistoryPruneResult;
  /**
   * Local tenant drift retention. Defaults to 180 days; current object
   * versions are preserved by the SQLite drift pruner.
   */
  driftRetentionDays?: DriftRetentionSettings;
  /**
   * Last persisted drift prune result. Follows the same startup/scheduler
   * vs. manual persistence rule as run-history pruning.
   */
  lastDriftHistoryPrune?: DriftHistoryPruneResult;
  /** User-overridable registry source URL. */
  registrySource?: string;
  /**
   * Installed catalog MCP servers, keyed by catalog id. Tools are the
   * last live listing; Chat calls them only through the main-process
   * MCP host, which checks each name against the server again.
   */
  mcpServers?: Record<string, PersistedMcpServer>;
}

interface PersistedMcpServer {
  tenantIds?: string[];
  enabled: boolean;
  installedAt: string;
  lastConnectedAt?: string;
  tools: McpToolInfo[];
}

type WhatsAppWebClientLike = Pick<
  WhatsAppWebClient,
  | "getStatus"
  | "restoreSession"
  | "startLogin"
  | "disconnect"
  | "listGroups"
  | "sendMessage"
  | "dispose"
>;

/** Allowlisted tools of a catalog server that its last listing did not include. */
function missingMcpTools(entry: McpCatalogEntry, tools: readonly McpToolInfo[]): string[] {
  return (entry.tools ?? []).filter((name) => !tools.some((tool) => tool.name === name));
}

/** Keeps only catalog servers with a well-formed tool list. */
function sanitizeMcpServers(
  value: unknown,
  catalog: readonly { id: string }[],
): Record<string, PersistedMcpServer> | undefined {
  if (!isPlainRecordValue(value)) return undefined;
  const sanitized: Record<string, PersistedMcpServer> = {};
  for (const [id, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!catalog.some((entry) => entry.id === id) || !isPlainRecordValue(raw)) continue;
    const record = raw as Record<string, unknown>;
    if (typeof record.installedAt !== "string" || !Array.isArray(record.tools)) continue;
    const tools = record.tools.filter((tool): tool is McpToolInfo =>
      isPlainRecordValue(tool) &&
      typeof (tool as Record<string, unknown>).name === "string" &&
      typeof (tool as Record<string, unknown>).description === "string" &&
      isPlainRecordValue((tool as Record<string, unknown>).inputSchema),
    );
    sanitized[id] = {
      ...(Array.isArray(record.tenantIds) ? { tenantIds: record.tenantIds.filter((id): id is string => typeof id === "string") } : {}),
      enabled: record.enabled === true,
      installedAt: record.installedAt,
      ...(typeof record.lastConnectedAt === "string" ? { lastConnectedAt: record.lastConnectedAt } : {}),
      tools,
    };
  }
  return Object.keys(sanitized).length > 0 ? sanitized : undefined;
}

function isPublicRegistryManifest(agent: RegistryAgentSummary): boolean {
  return agent.manifestUrl === `${DEFAULT_REGISTRY_SOURCE}/${agent.slug}/manifest.yaml`;
}

const defaultState: PersistedState = {
  activeProviderId: "ollama",
  providerChosenByUser: false,
  installedAgents: [],
  runs: [],
  tenants: [],
  organizations: [],
};

function sanitizeRunHistoryRetentionInteger(
  value: unknown,
  min: number,
  max: number,
): number | undefined {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > max
  ) {
    return undefined;
  }
  return Math.round(value);
}

function nullableRetentionInteger(
  value: number | null | undefined,
  label: string,
  min: number,
  max: number,
): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > max
  ) {
    throw new Error(`${label} must be between ${min} and ${max}.`);
  }
  return Math.round(value);
}

function sanitizeDriftRetentionDays(value: unknown): number | undefined {
  return sanitizeRunHistoryRetentionInteger(value, 30, 730);
}

function nullableDriftRetentionDays(
  value: number | null | undefined,
): number | undefined {
  return nullableRetentionInteger(value, "Change history retention", 30, 730);
}

function isStateRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sanitizeNonNegativeInteger(value: unknown): number | undefined {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0
  ) {
    return undefined;
  }
  return Math.round(value);
}

function normalizedRegistryPath(path: string): string {
  return path.replace(/\\/g, "/");
}

/**
 * The invalid manifests to list. Installed agents are checked against the
 * manifest the runtime would load, so a listing entry for the same folder
 * is replaced by that result: an invalid agent update shows, and a valid
 * update over an invalid bundled copy does not.
 */
function mergeInvalidManifests(
  installedAgents: readonly AgentSummary[],
  installedIssues: readonly InvalidAgentManifest[],
  listed: readonly InvalidAgentManifest[],
): InvalidAgentManifest[] {
  const installedPaths = new Set(
    installedAgents.flatMap((agent) =>
      agent.registryPath ? [normalizedRegistryPath(agent.registryPath)] : [],
    ),
  );
  return [
    ...installedIssues,
    ...listed.filter((entry) => !installedPaths.has(normalizedRegistryPath(entry.registryPath))),
  ];
}

function runHistorySortMs(run: RunRecord): number {
  const parsed = Date.parse(run.queuedAt || run.startedAt || run.finishedAt || "");
  return Number.isFinite(parsed) ? parsed : 0;
}

function runHistoryPruneReason(
  count: number,
  policy: RunHistoryRetentionSettings,
): string {
  const noun = count === 1 ? "run" : "runs";
  if (policy.keepLastRuns !== undefined && policy.keepDays !== undefined) {
    return `Pruned ${count.toLocaleString()} ${noun} outside the newest ${policy.keepLastRuns.toLocaleString()} runs and older than ${policy.keepDays.toLocaleString()} days.`;
  }
  if (policy.keepLastRuns !== undefined) {
    return `Pruned ${count.toLocaleString()} ${noun} beyond the newest ${policy.keepLastRuns.toLocaleString()} runs.`;
  }
  if (policy.keepDays !== undefined) {
    return `Pruned ${count.toLocaleString()} ${noun} older than ${policy.keepDays.toLocaleString()} days.`;
  }
  return `Pruned ${count.toLocaleString()} ${noun}.`;
}

function driftPruneReason(
  result: { snapshotsDeleted: number; versionsDeleted: number },
  policy: DriftRetentionSettings,
): string {
  const snapshots =
    result.snapshotsDeleted === 1 ? "1 snapshot" : `${result.snapshotsDeleted.toLocaleString()} snapshots`;
  const versions =
    result.versionsDeleted === 1 ? "1 object version" : `${result.versionsDeleted.toLocaleString()} object versions`;
  const days = policy.keepDays ?? DEFAULT_DRIFT_RETENTION_SETTINGS.keepDays ?? 180;
  return `Pruned ${snapshots} and ${versions} older than ${days.toLocaleString()} days. Current object state was kept.`;
}

/** OpenID Connect scopes MSAL adds to every sign-in; never admin-consent permissions. */
const OIDC_SCOPES = new Set(["openid", "profile", "offline_access", "email"]);

/** Said when no organization with a Microsoft 365 tenant is active, including No organization. */
export const NO_MICROSOFT_365_ORGANIZATION = (action: string) =>
  `No organization with Microsoft 365 is active. Choose one in the organization switcher, or connect a Microsoft 365 tenant in Connections, before ${action}.`;

/** The tenant id pilot mode used for its sample tenant, before pilot mode was removed. */
export const LEGACY_SAMPLE_TENANT_ID = "openadminos-sample-tenant";

/** The saved gateway config, or the default when none was saved: off, port 8092, no clients. */
function gatewayConfigOf(persisted: Pick<PersistedState, "gateway">): GatewayConfig {
  return persisted.gateway ?? { enabled: false, port: 8092, clients: [] };
}

/**
 * A gateway change for a removed tenant: a gateway bound to it is turned
 * off and every paired client revoked, as Disable does, so connecting the
 * same tenant again never brings its old clients back. A gateway bound to
 * another tenant is left as it is.
 */
function gatewayUnboundFrom(tenantId: string): (config: GatewayConfig) => GatewayConfig {
  return (config) => {
    if (config.boundTenantId !== tenantId) return config;
    const { boundTenantId: _removed, ...unbound } = config;
    return { ...unbound, enabled: false, clients: [] };
  };
}

/** A sample tenant written by an earlier version: marked "sample", or the pilot tenant's id. */
function isLegacySampleTenant(tenant: TenantRecord): boolean {
  return (tenant as { kind?: unknown }).kind === "sample" || tenant.id === LEGACY_SAMPLE_TENANT_ID;
}

const AUDIT_LOG_SCHEMA_VERSION = 1;

interface AuditLogContext {
  tenantById: Map<string, TenantRecord>;
  agentBySlug: Map<string, AgentSummary>;
}

function auditLogContext(state: Pick<PersistedState, "tenants" | "installedAgents">): AuditLogContext {
  return {
    tenantById: new Map(state.tenants.map((tenant) => [tenant.id, tenant])),
    agentBySlug: new Map(state.installedAgents.map((agent) => [agent.slug || agent.id, agent])),
  };
}

/**
 * The audit events a run record shows so far. Each id is fixed by the
 * run and the event, so recording a run again adds only what is new.
 */
function runAuditEvents(run: RunRecord, context: AuditLogContext): AuditLogEventSeed[] {
  const tenant = run.tenantId ? context.tenantById.get(run.tenantId) : undefined;
  const agent = context.agentBySlug.get(run.agentSlug);
  const runDetails = runAuditDetails(run, agent, tenant);
  const base = {
    runId: run.id,
    ...(run.tenantId ? { tenantId: run.tenantId } : {}),
    agentSlug: run.agentSlug,
    initiator: runInitiator(run),
  };
  const events: AuditLogEventSeed[] = [];
  events.push({
    ...base,
    id: `run:${run.id}:queued`,
    timestamp: run.queuedAt,
    type: "run.queued",
    source: "run-history",
    details: runDetails,
  });
  if (run.startedAt) {
    events.push({
      ...base,
      id: `run:${run.id}:started`,
      timestamp: run.startedAt,
      type: "run.started",
      source: "run-history",
      details: runDetails,
    });
  }
  const confirmationRequestedAt = findConfirmationRequestedAt(run);
  if (run.plan && run.plan.actions.length > 0 && confirmationRequestedAt) {
    events.push({
      ...base,
      id: `run:${run.id}:write-confirmation-requested`,
      timestamp: confirmationRequestedAt,
      type: "write.confirmation.requested",
      source: "run-history",
      details: writeConfirmationDetails(run, "requested"),
    });
  }
  if (run.confirmedAt) {
    events.push({
      ...base,
      id: `run:${run.id}:write-confirmation-accepted`,
      timestamp: run.confirmedAt,
      type: "write.confirmation.accepted",
      source: "run-history",
      actor: actorForRun(run, tenant),
      details: writeConfirmationDetails(run, "accepted"),
    });
  }
  if (run.rejectedAt) {
    events.push({
      ...base,
      id: `run:${run.id}:write-confirmation-rejected`,
      timestamp: run.rejectedAt,
      type: "write.confirmation.rejected",
      source: "run-history",
      actor: actorForRun(run, tenant),
      details: writeConfirmationDetails(run, "rejected"),
    });
  }
  if (run.writeReview) {
    const { reviewedAt, username, homeAccountId } = run.writeReview;
    events.push({
      ...base,
      id: `run:${run.id}:write-reviewed`,
      timestamp: reviewedAt,
      type: "run.write.reviewed",
      source: "run-history",
      actor: { kind: "connected-admin", tenantId: run.tenantId, username, homeAccountId },
      details: { status: run.status, uncertainWrite: Boolean(run.uncertainWrite), localOnly: true },
    });
  }
  if (run.finishedAt) {
    events.push({
      ...base,
      id: `run:${run.id}:finished`,
      timestamp: run.finishedAt,
      type: `run.${run.status}`,
      source: "run-history",
      details: {
        ...runDetails,
        status: run.status,
        durationMs: runDurationMs(run),
        ...(run.error ? { error: run.error } : {}),
        resultPresent: run.result !== undefined,
        ...(run.result !== undefined
          ? { resultDigest: digestUnknown(run.result) }
          : {}),
      },
    });
  }
  const check = run.rbacVerification;
  if (check?.readRebind) {
    events.push({
      ...base, id: `run:${run.id}:role-read:${check.readRebind.at}`,
      timestamp: check.readRebind.at, type: "role.verification.rebound", source: "run-history",
      actor: { kind: "connected-admin", tenantId: run.tenantId, homeAccountId: run.rbacConnection?.homeAccountId },
      details: { actionId: check.actionId, attemptId: check.attemptId, readOnly: true, connectionId: check.readRebind.connectionId },
    });
  }
  if (check?.closedAt) {
    events.push({
      ...base, id: `run:${run.id}:role-closed:${check.attemptId}`,
      timestamp: check.closedAt, type: "role.verification.closed", source: "run-history",
      actor: check.closedByAccountId
        ? { kind: "connected-admin", tenantId: run.tenantId, homeAccountId: check.closedByAccountId }
        : { kind: "local-admin", tenantId: run.tenantId },
      details: { actionId: check.actionId, attemptId: check.attemptId, status: check.status, decision: "closed-unverified" },
    });
  }
  for (const log of run.logs) {
    const connectorAudit = readConnectorAuditEntry(log.metadata?.connectorAudit);
    if (!connectorAudit) continue;
    events.push({
      ...base,
      id: `connector:${run.id}:${log.id}`,
      timestamp: log.timestamp,
      type: "connector.delivery",
      source: "connector-audit",
      details: {
        logId: log.id,
        logLevel: log.level,
        logMessage: log.message,
        ...connectorAudit,
      },
    });
  }
  const { clientId, clientName } = run.deviceControl ?? {};
  if (clientId && clientName) {
    return events.map(event => gatewayAudit(event, { kind: "gateway", clientId, clientName }));
  }
  return events;
}

/**
 * What decides which audit events a run shows; an unchanged fingerprint
 * adds no event. A plain log line changes nothing, so a live run's log
 * does not start an audit transaction; only connector delivery lines do.
 */
function runAuditFingerprint(run: RunRecord): string {
  let connectorLogs = 0;
  let lastConnectorLogId = "";
  for (const log of run.logs) {
    if (log.metadata?.connectorAudit === undefined) continue;
    connectorLogs += 1;
    lastConnectorLogId = log.id;
  }
  return [
    run.status,
    run.startedAt ?? "",
    run.confirmedAt ?? "",
    run.rejectedAt ?? "",
    run.writeReview?.reviewedAt ?? "",
    run.finishedAt ?? "",
    run.rbacVerification?.readRebind?.at ?? "",
    run.rbacVerification?.closedAt ?? "",
    run.plan?.actions.length ?? "",
    connectorLogs,
    lastConnectorLogId,
  ].join("|");
}

/** The ids of every audit event a state shows, to see what a write would remove. */
function auditSourceEventIds(state: PersistedState): Set<string> {
  const context = auditLogContext(state);
  const ids = new Set<string>();
  for (const run of state.runs) {
    for (const event of runAuditEvents(run, context)) ids.add(event.id);
  }
  for (const change of state.configurationAudit ?? []) ids.add(configurationAuditEvent(change).id);
  for (const delivery of state.novaConnectorAudit ?? []) ids.add(novaConnectorAuditEvent(delivery, context).id);
  return ids;
}

function novaConnectorAuditEvent(
  delivery: NonNullable<PersistedState["novaConnectorAudit"]>[number],
  context: AuditLogContext,
): AuditLogEventSeed {
  return { id: `nova-connector:${delivery.entry.idempotencyKey}`, timestamp: delivery.timestamp,
    type: "connector.delivery", source: "connector-audit", tenantId: delivery.tenantId,
    actor: actorForTenant(context.tenantById.get(delivery.tenantId)), details: { source: "nova", ...delivery.entry } };
}

function hostedProviderConsentAuditEvent(
  consent: HostedProviderConsentAuditRecord,
  context: AuditLogContext,
): AuditLogEventSeed {
  return {
    id: `hosted-provider-consent:${consent.id}`,
    timestamp: consent.createdAt,
    type: "hosted-provider.consent",
    source: "hosted-provider-consent",
    ...(consent.tenantId ? { tenantId: consent.tenantId } : {}),
    actor: actorForTenant(consent.tenantId ? context.tenantById.get(consent.tenantId) : undefined),
    details: {
      source: consent.source,
      ...consent.payload,
    },
  };
}

function configurationAuditEvent(change: ConfigurationAuditEvent): AuditLogEventSeed {
  return {
    id: `configuration:${change.id}`,
    timestamp: change.timestamp,
    type: change.type,
    source: "configuration-change",
    ...(change.tenantId ? { tenantId: change.tenantId } : {}),
    details: {
      ...(change.organizationId ? { organizationId: change.organizationId } : {}),
      ...(change.organizationName ? { organizationName: change.organizationName } : {}),
      ...change.details,
    },
  };
}

function runAuditDetails(
  run: RunRecord,
  agent: AgentSummary | undefined,
  tenant: TenantRecord | undefined,
): Record<string, unknown> {
  return {
    statusAtRecord: run.status,
    agentSlug: run.agentSlug,
    ...(agent?.name ? { agentName: agent.name } : {}),
    ...(agent?.mode ? { agentMode: agent.mode } : {}),
    ...(run.tenantId ? { tenantId: run.tenantId } : {}),
    ...(tenant?.displayName ? { tenantName: tenant.displayName } : {}),
    ...(run.providerId ? { providerId: run.providerId } : {}),
    ...(run.model ? { model: run.model } : {}),
    ...(run.trigger ? { trigger: run.trigger } : {}),
    ...(run.sophos ? { service: "sophos", serviceHost: run.sophos.host, changeKind: run.sophos.kind } : {}),
    ...(run.changeState ? { changeState: run.changeState } : {}),
    stepCount: run.steps.length,
    logCount: run.logs.length,
    resultPresent: run.result !== undefined,
    errorPresent: run.error !== undefined,
    ...(run.summary ? { summaryDigest: digestText(run.summary) } : {}),
    ...(run.tokens ? { tokens: run.tokens } : {}),
  };
}

function writeConfirmationDetails(
  run: RunRecord,
  outcome: "requested" | "accepted" | "rejected",
): Record<string, unknown> {
  const actions = run.plan?.actions ?? [];
  return {
    outcome,
    actionCount: actions.length,
    actionKinds: [...new Set(actions.map((action) => action.kind))].sort(),
    severityCounts: actions.reduce<Record<string, number>>((counts, action) => {
      const severity = action.severity ?? "unknown";
      counts[severity] = (counts[severity] ?? 0) + 1;
      return counts;
    }, {}),
    expectedPhraseStoredInRunPlan: typeof run.plan?.confirmationPhrase === "string",
    expectedPhraseExported: false,
    typedPhraseContentStored: false,
    typedPhraseContentExported: false,
  };
}

function findConfirmationRequestedAt(run: RunRecord): string | undefined {
  const log = run.logs.find((entry) =>
    /awaiting typed confirmation/i.test(entry.message),
  );
  return log?.timestamp ?? run.startedAt ?? run.queuedAt;
}

function actorForRun(
  run: RunRecord,
  tenant: TenantRecord | undefined,
): AuditLogActor {
  return actorForTenant(tenant, run.tenantId);
}

function actorForTenant(
  tenant: TenantRecord | undefined,
  fallbackTenantId?: string,
): AuditLogActor {
  if (!tenant) {
    return {
      kind: "local-admin",
      ...(fallbackTenantId ? { tenantId: fallbackTenantId } : {}),
    };
  }
  return {
    kind: "connected-admin",
    tenantId: tenant.id,
    tenantName: tenant.displayName,
    username: tenant.username,
    homeAccountId: tenant.homeAccountId,
  };
}

function runDurationMs(run: RunRecord): number | undefined {
  if (!run.startedAt || !run.finishedAt) return undefined;
  const started = Date.parse(run.startedAt);
  const finished = Date.parse(run.finishedAt);
  if (!Number.isFinite(started) || !Number.isFinite(finished)) return undefined;
  return Math.max(0, finished - started);
}

function readConnectorAuditEntry(value: unknown): ConnectorAuditEntry | undefined {
  if (!isStateRecord(value)) return undefined;
  const requiredStrings = [
    "runId",
    "stepId",
    "connector",
    "capability",
    "kind",
    "idempotencyKey",
    "egressTarget",
    "argsDigest",
    "status",
  ];
  if (requiredStrings.some((key) => typeof value[key] !== "string")) {
    return undefined;
  }
  if (typeof value.durationMs !== "number" || !Number.isFinite(value.durationMs)) {
    return undefined;
  }
  return {
    runId: value.runId as string,
    stepId: value.stepId as string,
    connector: value.connector as string,
    capability: value.capability as string,
    kind: value.kind as ConnectorAuditEntry["kind"],
    idempotencyKey: value.idempotencyKey as string,
    egressTarget: value.egressTarget as string,
    argsDigest: value.argsDigest as string,
    status: value.status as ConnectorAuditEntry["status"],
    durationMs: Math.max(0, Math.round(value.durationMs)),
    ...(typeof value.externalId === "string" ? { externalId: value.externalId } : {}),
    ...(typeof value.externalUrl === "string" ? { externalUrl: value.externalUrl } : {}),
    ...(typeof value.errorClass === "string" ? { errorClass: value.errorClass } : {}),
    ...(typeof value.errorMessage === "string" ? { errorMessage: value.errorMessage } : {}),
  };
}

function compareAuditEvents(left: AuditLogEventSeed, right: AuditLogEventSeed): number {
  const leftMs = Date.parse(left.timestamp);
  const rightMs = Date.parse(right.timestamp);
  const timeDiff =
    (Number.isFinite(leftMs) ? leftMs : 0) -
    (Number.isFinite(rightMs) ? rightMs : 0);
  if (timeDiff !== 0) return timeDiff;
  const sourceOrder: Record<AuditLogEventSource, number> = {
    "run-history": 0,
    "connector-audit": 1,
    "hosted-provider-consent": 2,
    "configuration-change": 3,
    "graph-write": 4,
    gateway: 5,
    nova: 6,
    "device-control": 7,
    sandbox: 8,
    "sandbox-link": 9,
  };
  const sourceDiff = sourceOrder[left.source] - sourceOrder[right.source];
  if (sourceDiff !== 0) return sourceDiff;
  // Configuration changes recorded together keep the order they were
  // recorded in; the sort is stable.
  if (left.source === "configuration-change") return 0;
  return left.id.localeCompare(right.id);
}

function applyAuditHashChain(events: AuditLogEventSeed[]): {
  events: AuditLogEvent[];
  finalHash: string;
} {
  let previousHash = AUDIT_CHAIN_START_HASH;
  const hashed = events.map((event) => {
    const sha256 = chainHash(previousHash, canonicalJson(event));
    previousHash = sha256;
    return { ...event, sha256 };
  });
  return { events: hashed, finalHash: previousHash };
}

function digestText(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function digestUnknown(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

function auditEventWithinRange(
  event: AuditLogEventSeed,
  fromMs: number | undefined,
  toMs: number | undefined,
): boolean {
  const timestampMs = Date.parse(event.timestamp);
  if (!Number.isFinite(timestampMs)) return false;
  if (fromMs !== undefined && timestampMs < fromMs) return false;
  if (toMs !== undefined && timestampMs > toMs) return false;
  return true;
}

function requireClientId(value: string): string {
  const trimmed = value.trim();
  if (
    !/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(
      trimmed,
    )
  ) {
    throw new Error(
      "Application (client) ID must be a GUID from your Entra app registration.",
    );
  }
  return canonicalClientId(trimmed);
}

/** Own registrations sign in with every permission the app was granted. */
const CUSTOM_REGISTRATION_SCOPES = [GRAPH_DEFAULT_SCOPE, "offline_access"];

/** Check again found the same permissions as before. */
export class TenantGrantsUnchangedError extends Error {
  constructor() {
    super("Microsoft returned no new permissions. Admin consent can take a minute to appear.");
    this.name = "TenantGrantsUnchangedError";
  }
}

/**
 * Longest a tenant check or license probe may take, Microsoft sign-in
 * included.
 */
export const TENANT_CHECK_DEADLINE_MS = 5 * 60_000;

type TenantCheckKind = TenantCheckProgress["kind"];

/** Why a tenant operation's signal aborted. */
type TenantCheckAbort = "cancelled" | "timeout" | "superseded";

/** The admin cancelled a running tenant check. The message says what was kept. */
export class TenantCheckCancelledError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TenantCheckCancelledError";
  }
}

/** A tenant check reached its deadline. The message says what was kept. */
export class TenantCheckTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TenantCheckTimeoutError";
  }
}

/** How a tenant's connection was replaced while a check ran. */
type TenantSuperseded = "reconnected" | "disconnected";

/** The tenant was reconnected or disconnected while a check ran. */
export class TenantCheckSupersededError extends Error {
  constructor(how: TenantSuperseded) {
    super(
      how === "reconnected"
        ? "This tenant was reconnected while the check ran. Run the check again."
        : "This tenant was disconnected while the check ran, so its result was not saved.",
    );
    this.name = "TenantCheckSupersededError";
  }
}

/** Another check is already running for the tenant. */
export class TenantCheckBusyError extends Error {
  constructor() {
    super("A permissions or license check is already running for this tenant. Wait for it to finish or cancel it.");
    this.name = "TenantCheckBusyError";
  }
}

function deadlineText(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  return minutes >= 1
    ? `${minutes} minute${minutes === 1 ? "" : "s"}`
    : `${Math.max(1, Math.round(ms / 1000))} second${Math.round(ms / 1000) > 1 ? "s" : ""}`;
}

/**
 * A check or license probe running for one tenant connection. Every
 * check, foreground or background, runs as one, at most one per tenant.
 */
interface TenantOperation {
  readonly tenantId: string;
  /** The tenant's connection when the operation started. Saves need the same one. */
  readonly connectionId: string | undefined;
  /** Start order. A license result older than the last one saved is dropped. */
  readonly seq: number;
  /** Aborts on cancel, at the deadline, or when the tenant is reconnected or disconnected. */
  readonly signal: AbortSignal;
  readonly phase: TenantCheckProgress["phase"];
  setPhase(phase: TenantCheckProgress["phase"]): void;
  /**
   * What a verified token did to the grants. Set before they are saved,
   * and never rolled back by a cancel.
   */
  grants?: "added" | "updated" | "unchanged";
  /** The license check is part of this operation. */
  probing: boolean;
  /**
   * The license result passed its commit point and is being written. From
   * here a cancel or the deadline no longer stops the operation, so it
   * reports what it saved.
   */
  committed: boolean;
}

/** What a license check found, or why it did not read anything. */
type TierProbeOutcome =
  /** Organization.Read.All is not granted, so the check is not run. */
  | { kind: "not-granted" }
  /** The last check finished within a day. */
  | { kind: "recent" }
  | {
      kind: "found";
      fields: Pick<
        TenantRecord,
        "entraTier" | "entraTierDetectedAt" | "relevantLicenses" | "intuneLicensed"
      >;
    }
  | { kind: "failed"; warning: TenantTierProbeWarning }
  /** Cancelled: records the warning only when none is stored. */
  | { kind: "cancelled"; warning: TenantTierProbeWarning };

/**
 * The tenant with a license check outcome applied. Only an answer replaces
 * the tier and licenses; a failure or cancel keeps them and records why.
 */
function withTierProbeOutcome<T extends TenantRecord>(tenant: T, outcome: TierProbeOutcome): T {
  if (outcome.kind === "recent") return tenant;
  if (outcome.kind === "failed") return { ...tenant, tierProbeWarning: outcome.warning };
  if (outcome.kind === "cancelled") {
    return tenant.tierProbeWarning ? tenant : { ...tenant, tierProbeWarning: outcome.warning };
  }
  const { tierProbeWarning: _cleared, ...rest } = tenant;
  return (outcome.kind === "found" ? { ...rest, ...outcome.fields } : rest) as T;
}

/** True when the license check would run for the tenant. */
function needsTierProbe(tenant: TenantRecord): boolean {
  return grantedScopeSet(tenant).has("Organization.Read.All");
}

/** The warning saved when a license check is cancelled or reaches the deadline. */
function abortedTierProbe(abort: "cancelled" | "timeout", within: string): TierProbeOutcome {
  const at = new Date().toISOString();
  return abort === "cancelled"
    ? {
        kind: "cancelled",
        warning: { message: "The license check was cancelled.", reason: "cancelled", accountMismatch: false, at },
      }
    : {
        kind: "failed",
        warning: {
          message: `The license check did not finish within ${within}.`,
          reason: "timeout",
          accountMismatch: false,
          at,
        },
      };
}

/** What a cancelled or expired check kept, in the admin's words. */
function abortedCheckMessage(
  kind: TenantCheckKind,
  operation: TenantOperation,
  abort: "cancelled" | "timeout",
  within: string,
): string {
  const kept = "the Entra tier and licenses are as they were. Retry license check to update them.";
  const license =
    abort === "cancelled"
      ? `The license check was cancelled; ${kept}`
      : `The license check did not finish within ${within}; ${kept}`;
  if (kind === "license") return license;
  const grants =
    operation.grants === "added"
      ? "Access was added."
      : operation.grants === "updated"
        ? "Permissions were updated."
        : operation.grants === "unchanged"
          ? "Permissions are unchanged."
          : undefined;
  if (grants) return operation.probing ? `${grants} ${license}` : grants;
  if (abort === "cancelled") {
    return kind === "access"
      ? "Sign-in was cancelled. OpenAdminOS saved nothing."
      : "Check again was cancelled. OpenAdminOS saved nothing.";
  }
  return kind === "access"
    ? `Add access did not finish within ${within}. OpenAdminOS saved nothing. Try again when Microsoft sign-in is ready.`
    : `Check again did not finish within ${within}. OpenAdminOS saved nothing. Choose Check again to try again.`;
}

/** A specific reason for a license check that did not finish. */
function tierProbeWarningFor(
  error: unknown,
  registration: TenantAppRegistration | undefined,
): TenantTierProbeWarning {
  const at = new Date().toISOString();
  const name = error instanceof Error ? error.name : "";
  const raw = error instanceof Error ? error.message : String(error);
  const base = (
    reason: TenantTierProbeWarning["reason"],
    message: string,
    extra: { status?: number } = {},
  ): TenantTierProbeWarning => ({
    message,
    reason,
    ...extra,
    accountMismatch: reason === "account-mismatch",
    at,
  });
  if (error instanceof TenantAccountMismatchError) return base("account-mismatch", raw);
  if (error instanceof SubscribedSkusProbeError) {
    return base(error.reason, raw, error.status === undefined ? {} : { status: error.status });
  }
  if (name === "TenantConnectTimeoutError") {
    return base("timeout", "The Microsoft sign-in for the license check timed out.");
  }
  if (
    name === "TenantConnectCancelledError" ||
    raw.toLowerCase().includes("user_cancelled") ||
    raw.toLowerCase().includes("cancelled by user")
  ) {
    return base("cancelled", "The Microsoft sign-in for the license check was cancelled.");
  }
  return base(
    "sign-in",
    `No token for Organization.Read.All. ${humanizeMsalError(error, registration)}`,
  );
}

function isInteractionRequired(error: unknown): boolean {
  if (error instanceof InteractionRequiredAuthError) return true;
  // acquireTokenSilent rewrites these into plain errors with recovery text.
  return (
    error instanceof Error &&
    (error.message.includes("is no longer valid") || error.message.includes("No cached account"))
  );
}

function qualifyStoredGrants(entries: readonly unknown[]): string[] {
  return [
    ...new Set(
      entries.filter((entry): entry is string => typeof entry === "string").map(qualifyScope),
    ),
  ];
}

function isPlainRecordValue(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseAuditExportBoundary(value: string | undefined, label: string): number | undefined {
  if (value === undefined) return undefined;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) {
    throw new Error(`${label} must be an ISO timestamp.`);
  }
  return timestamp;
}

function auditLogSuggestedName(format: ExportAuditLogInput["format"], generatedAt: string): string {
  const stamp = generatedAt.replace(/[:.]/g, "-");
  return `openadminos-audit-log-${stamp}.${format}`;
}

interface AuditLogSerializeInput {
  generatedAt: string;
  from?: string;
  to?: string;
  notStartedByPerson?: boolean;
  retentionPolicy: RunHistoryRetentionSettings;
  lastPruneResult?: RunHistoryPruneResult;
  events: AuditLogEvent[];
  finalHash: string;
  storedChain: AuditLogChainSummary;
}

function serializeAuditLogJson(input: AuditLogSerializeInput): string {
  // TODO(ugur): Add signed timestamp/counter-signature support for compliance exports.
  return `${JSON.stringify(
    {
      schemaVersion: AUDIT_LOG_SCHEMA_VERSION,
      generatedAt: input.generatedAt,
      filters: {
        ...(input.from ? { from: input.from } : {}),
        ...(input.to ? { to: input.to } : {}),
        ...(input.notStartedByPerson ? { notStartedByPerson: true } : {}),
      },
      retention: {
        policy: input.retentionPolicy,
        ...(input.lastPruneResult ? { lastPruneResult: input.lastPruneResult } : {}),
        note: AUDIT_RETENTION_NOTE,
      },
      hashChain: {
        algorithm: "sha256",
        startHash: AUDIT_CHAIN_START_HASH,
        finalHash: input.finalHash,
        entryHashInput:
          "previous entry sha256 hex + canonical JSON event without sha256",
        signedTimestamps: "not implemented",
        // The chain stored on this device, verified before this export.
        // Without filters, and with no row past retention deleted, the
        // export chain is the stored chain.
        stored: {
          verified: true,
          rowCount: input.storedChain.rowCount,
          startHash: input.storedChain.startHash,
          finalHash: input.storedChain.finalHash,
          retentionDays: AUDIT_LOG_RETENTION_DAYS,
        },
      },
      eventCount: input.events.length,
      events: input.events,
    },
    null,
    2,
  )}\n`;
}

function serializeAuditLogCsv(input: AuditLogSerializeInput): string {
  const columns = [
    "schemaVersion",
    "generatedAt",
    "filterFrom",
    "filterTo",
    "retentionPolicyJson",
    "lastPruneResultJson",
    "chainAlgorithm",
    "chainStartHash",
    "chainFinalHash",
    "retentionNote",
    "id",
    "sha256",
    "timestamp",
    "type",
    "source",
    "runId",
    "tenantId",
    "agentSlug",
    "initiator",
    "actorJson",
    "detailsJson",
  ];
  const rows = input.events.map((event) =>
    [
      AUDIT_LOG_SCHEMA_VERSION,
      input.generatedAt,
      input.from ?? "",
      input.to ?? "",
      canonicalJson(input.retentionPolicy),
      input.lastPruneResult ? canonicalJson(input.lastPruneResult) : "",
      "sha256",
      AUDIT_CHAIN_START_HASH,
      input.finalHash,
      // The same note as the JSON export, so a CSV recipient knows what may be missing.
      AUDIT_RETENTION_NOTE,
      // The id is part of each hashed event, so the chain can be verified from the CSV.
      event.id,
      event.sha256,
      event.timestamp,
      event.type,
      event.source,
      event.runId ?? "",
      event.tenantId ?? "",
      event.agentSlug ?? "",
      event.initiator ?? "",
      event.actor ? canonicalJson(event.actor) : "",
      canonicalJson(event.details),
    ].map(csvCell).join(","),
  );
  return `${columns.join(",")}\n${rows.join("\n")}${rows.length > 0 ? "\n" : ""}`;
}

const AUDIT_RETENTION_NOTE = `Audit events are recorded when they happen and listed in the order they were recorded, not sorted by timestamp: events imported from an earlier version at upgrade may follow newer ones. They are kept for ${AUDIT_LOG_RETENTION_DAYS.toLocaleString("en-US")} days, independent of run-history retention and of disconnecting an organization. Events of runs that retention removed before the audit log existed are not in it, nor configuration changes older than the newest ${CONFIGURATION_AUDIT_MAX_EVENTS.toLocaleString("en-US")} kept until then. In CSV, a cell that starts with =, +, - or @, also after spaces, or with a tab or carriage return, gets a leading apostrophe so a spreadsheet does not run it as a formula.`;

export interface AppStateStoreOptions {
  chatDateTimeLocale?: ChatDateTimeLocale;
  filePath: string;
  tokenStore: TokenCacheStorage;
  openBrowser?(url: string): Promise<void>;
  /**
   * Writable directory where user-authored agents (NL2Agent output)
   * live. Each child is `<slug>/manifest.yaml`.
   * When omitted, only bundled agents are visible to the registry.
   */
  userAgentsDir?: string;
  /**
   * Fired when a run transitions from a non-terminal status to a
   * terminal one (`completed`, `failed`, `cancelled`, `rejected`).
   * The host hooks this to surface an OS notification.
   */
  onRunFinished?(run: RunRecord): void;
  /**
   * Fired after host-side state changes that happen outside a direct
   * renderer request/response cycle, such as asynchronous connector
   * delivery activity appended after a terminal run snapshot.
   */
  onStateChanged?(info: { reason: string; runId?: string }): void;
  /**
   * Base URL for the install-stats aggregator. Pass `""` to disable
   * the POST entirely (the recommended setting for dev builds so we
   * don't pollute production counters). Defaults to the official
   * deployment URL.
   */
  statsApiUrl?: string;
  /**
   * Reads the device's system proxy for a URL (Electron's
   * `session.resolveProxy`), so a network failure can say whether one is
   * set. OpenAdminOS's own requests do not go through it.
   */
  resolveProxy?: ProxyResolver;
  /**
   * Factory for a per-client-id token cache when a tenant is connected
   * with a bring-your-own app registration. Custom registrations must
   * not share the default identity's cache. Receives the canonical
   * (lower case) client ID from `tokenCachePartition`. Omit in tests.
   */
  tokenStoreFor?(partition: string): TokenCacheStorage;
  /**
   * Token cache files for a partition that were named with a differently
   * cased client ID before client IDs were stored in one case, and that
   * still exist next to the canonical file. Their accounts stay readable
   * and are removed together with the canonical file's, so disconnect
   * never leaves a refresh token behind. The files are never deleted.
   */
  legacyTokenStoresFor?(partition: string): TokenCacheStorage[];
  /** Version string POSTed alongside install events, e.g. `0.1.5`. */
  appVersion?: string;
  /** Initial MXC setting used when state.json has no saved preference. */
  sandboxedCodeDefault?: boolean;
  /** Writable userData directory used for the registry cache. */
  userDataPath?: string;
  /**
   * Test hook: how long one follow-up may take, or a bound per follow-up so a
   * test can cut only the call that hangs. Production uses 5 minutes.
   */
  novaFollowUpRunMs?: number | ((followUp: import("@openadminos/agent-sdk").NovaFollowUp) => number);
  /** Test hook: opens openadminos.db for Nova's notes and follow-ups. */
  openNovaDatabase?: (path: string) => import("node:sqlite").DatabaseSync;
  /**
   * Test hook for host-level chat/cache smoke tests. Production code
   * leaves this unset so Graph always flows through MSAL + Graph adapter.
   */
  graphFactory?(input: {
    tenantId: string;
    scopes: string[];
    signal?: AbortSignal;
    log: (
      level: RunLogLevel,
      message: string,
      metadata?: Record<string, unknown>,
    ) => void;
    /** The audit sink a factory that sends writes must record them in. */
    writeAudit?: GraphWriteAuditSink;
  }): RunGraphApi;
  /**
   * Test hook for deterministic provider detection in host-level smoke tests.
   * Production leaves this unset so provider readiness always comes from the
   * real local and hosted provider adapters.
   */
  providerListFactory?(): Promise<ProviderSummary[]> | ProviderSummary[];
  /**
   * Test hook for host-level chat/cache smoke tests. Production code
   * leaves this unset so provider availability and trust messaging still
   * come from the configured provider adapters.
   */
  llmFactory?(
    providerId: ProviderId,
    model: string | undefined,
  ): Promise<RunLlmApi> | RunLlmApi;
  /**
   * Test hook for WhatsApp delivery/session tests. Production leaves
   * this unset so all WhatsApp Web calls use the Baileys client.
   */
  whatsAppWebClientFactory?(input: { authDir: string }): WhatsAppWebClientLike;
  /**
   * Test hook for external connector secrets. Production stores these
   * under Electron safeStorage, outside persisted JSON state.
   */
  connectorSecretsFor?(connectorId: string): SecretAccessor;
  /**
   * Test hook for hosted provider secrets. Production stores these
   * under Electron safeStorage, outside persisted JSON state.
   */
  providerSecretsFor?(providerId: ProviderId): SecretAccessor;
  /**
   * Allows localhost/private registry sources for tests and explicit
   * development workflows. Packaged builds must leave this false.
   */
  allowDevRegistrySource?: boolean;
  /** Test hook for the clock. Production uses the system clock. */
  clock?: () => Date;
  /**
   * Test hook for the interactive Microsoft sign-in used by connectTenant.
   * Production leaves this unset so sign-in always runs through MSAL.
   */
  interactiveSignIn?: typeof runInteractiveFlow;
  /** Test hook for the tenant check deadline. Defaults to five minutes. */
  tenantCheckDeadlineMs?: number;
  /** Test hook: how long Disconnect waits for an organization's work to stop. Defaults to 15 seconds. */
  tenantDrainMs?: number;
  /** Test hook: MCP servers to offer instead of the built-in catalog. */
  mcpCatalog?: readonly McpCatalogEntry[];
  deviceControlPlatform?: NodeJS.Platform;
  macosVersion?: string;
  deviceControlInteraction?: DeviceControlInteraction;
  deviceControlCapture?: boolean;
  desktopControlEnvironment?: Pick<HelperOptions, "isPackaged" | "appPath"> & {
    isAppFocused(): boolean;
    readPolicy?(): Promise<ManagedPolicyValues | undefined>;
  };
  /** The IT policy file read at launch (managed-policy.ts). Enforced here, whatever the renderer shows. */
  managedPolicy?: ManagedPolicyStatus;
  /** Test hook: fixture transport for the Sophos Central API. */
  sophosFetch?: typeof fetch;
  /** Test hook: where Splashtop tokens are kept. Defaults to safeStorage under the user data folder. */
  splashtopTokens?: SplashtopTokenStore;
  /** Test hook: the fetch Splashtop Open API calls use. */
  splashtopFetch?: SplashtopFetch;
}

/**
 * What listing serves after a scan: each provider as its check found it.
 * A check that timed out or was refused has no summary (a stopped check's
 * summary can land after the scan is done), so it is served as a failed
 * check with the reason its scan row showed, never as "not checked".
 */
/** "127.0.0.1:11434" from a runtime endpoint. */
function endpointHost(endpoint: string): string {
  try {
    return new URL(endpoint).host;
  } catch {
    return endpoint;
  }
}

function scanResultsFor(found: ReadonlyMap<ProviderId, ProviderSummary>, probes: readonly ModelScanProbe[]): Map<ProviderId, ProviderSummary> {
  const results = new Map(found);
  for (const probe of probes) {
    if (probe.state !== "could-not-check" || results.has(probe.providerId)) continue;
    const entry = providerCatalog.find((provider) => provider.id === probe.providerId);
    if (!entry) continue;
    results.set(probe.providerId, {
      ...entry,
      // An endpoint outside this device that the scan refused stays off the device, and not contacted.
      ...(probe.notContacted
        ? {
            isLocal: false,
            notContacted: true as const,
            description: `Use an ${probe.name}-compatible endpoint outside this device. Tenant prompts leave this device when active.`,
          }
        : {}),
      status: "error",
      checkFailed: true,
      detail: probe.facts[0] ?? `${probe.name} could not be checked. Retry or refresh providers.`,
      models: [],
    });
  }
  return results;
}

/** How long Disconnect waits for an organization's work to stop before cleanup goes on. */
const TENANT_DRAIN_MS = 15_000;
/** A documentation index download stops after this long, so a stalled one ends. */
const INDEX_DOWNLOAD_TIMEOUT_MS = 30 * 60 * 1000;

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

/** What a model build is bound to: where a provider is reached, as novaProviderEndpoint reads it. */
export interface ProviderEndpointBinding {
  endpoint: string | undefined;
  /** A model fit binding also covers Lemonade's address (modelFitProviderEndpoint); a Nova binding keeps its own scope. */
  scope?: "model-fit" | "schedule";
}

/** A bound model build found its provider configured for another endpoint; nothing was sent. */
export class ProviderEndpointChangedError extends Error {
  constructor() {
    super(NOVA_FOLLOW_UP_PROVIDER_MOVED);
    this.name = "ProviderEndpointChangedError";
  }
}

/** The state change reason sent when Disconnect closes a tenant, before its data is removed. */
export const TENANT_CLOSING_REASON = "tenant-closing";

/**
 * Where a provider is reached, for Nova follow-ups and voice sessions:
 * Ollama and LM Studio can be pointed off this device, and Azure OpenAI at
 * another resource or deployment, all under the same provider id.
 */
function novaProviderEndpoint(providerId: ProviderId, persisted?: Pick<PersistedState, "providerConfigs">): string | undefined {
  if (providerId === "ollama") return resolveOllamaEndpoint().replace(/\/$/, "");
  if (providerId === "lm-studio") return resolveLmStudioEndpoint().replace(/\/$/, "");
  if (providerId === "azure-openai") {
    const azure = persisted?.providerConfigs?.azureOpenAI;
    // No saved resource is its own value, so saving one later is a change.
    return azure ? `${azure.endpoint.trim().replace(/\/$/, "")}#${azure.deployment.trim()}` : "azure-openai:unset";
  }
  return undefined;
}

/** Why a placement stops a schedule change here, and the step for it. */
function placementBlocksCopy(agentName: string, place: SchedulePlacement, action: string): string {
  // With team features off nothing can bring it back through a place: the step is Run it here.
  if (place.teamFeaturesOff) {
    return `The schedule of ${agentName} was last known to run on ${place.label}, and team features are off. Choose Run it here on the schedule card first, then ${action}.`;
  }
  switch (place.reason) {
    case "configuration":
      return `${place.label} also runs ${agentName} from its own configuration. Remove it there first, then ${action}.`;
    case "uncertain":
      return `It is not certain whether ${place.label} runs ${agentName}. Sync that sandbox, or wait until team features know where it runs, then ${action}.`;
    default:
      return `The schedule of ${agentName} runs on ${place.label}, which is paired for its organization. Bring it back here first, then ${action}.`;
  }
}

/** A schedule cannot be deleted while a team features module moves it. */
export class ScheduleMoveInProgressError extends Error {
  constructor(agentName: string) {
    super(`The schedule of ${agentName} is moving to another place right now. Wait for the move to finish, then try again.`);
    this.name = "ScheduleMoveInProgressError";
  }
}

/**
 * Where a provider is reached, for a model fit binding: Nova's endpoint plus
 * Lemonade's address, which can be set outside this device and so makes it a
 * hosted choice. Nova follow-ups keep novaProviderEndpoint, so their saved
 * bindings do not change meaning.
 */
function modelFitProviderEndpoint(providerId: ProviderId, persisted?: Pick<PersistedState, "providerConfigs">): string | undefined {
  if (providerId === "lemonade") return resolveLemonadeEndpoint().replace(/\/$/, "");
  return novaProviderEndpoint(providerId, persisted);
}

/**
 * A model fit retry on a model on this device is sent only after a fresh
 * check that it runs here. Ollama can list remote-backed models next to local
 * ones, so it is read again; LM Studio serves loaded model files, Lemonade
 * reads its list on every request and refuses cloud models, and Apple
 * Foundation runs only on this Mac.
 */
// LM Studio and Lemonade are checked on the address they are reached at now,
// so a change to one outside this device stops the next call too.
async function verifyOnDeviceModel(providerId: ProviderId, model: string | undefined, direct = false): Promise<boolean> {
  if (providerId === "ollama") return model ? ollamaModelIsOnDevice(model, resolveOllamaEndpoint(), direct) : false;
  if (providerId === "lm-studio") return classifyLmStudioEndpoint(resolveLmStudioEndpoint()).isLocal;
  if (providerId === "lemonade") return classifyLemonadeEndpoint(resolveLemonadeEndpoint()).isLocal;
  return providerId === "apple-foundation" || providerId === "windows-ai";
}

export class AppStateStore {
  /**
   * The lifecycle of each tenant (open, closing, removed) and the one place
   * that decides whether its work may start, reach the network or persist.
   */
  private readonly tenantLifecycle = new TenantLifecycle();
  /** Writes run one after another; see write(). */
  private writeTail: Promise<void> = Promise.resolve();
  /** The move to organizations, recorded on the first write after it. */
  private pendingMigrationAudit: Record<string, string | number | string[]> | undefined;
  /**
   * The move to organizations was handed to a write (in flight) or is on
   * disk (recorded). A read that saw the file from before that write must
   * not queue it again.
   */
  private migrationAuditInFlight: Record<string, string | number | string[]> | undefined;
  private migrationAuditRecorded = false;
  /** The organization of the module place running an agent's schedule, when one does. */
  private scheduleRunsElsewhere: ((agentId: string) => SchedulePlacement | undefined) | undefined;
  /** Agents whose schedule a team features module is moving right now, counted. */
  private readonly movingSchedules = new Map<string, number>();
  private writeChain: Promise<unknown> = Promise.resolve();
  private readonly filePath: string;
  private readonly tokenStore: TokenCacheStorage;
  private readonly openBrowser: (url: string) => Promise<void>;
  private readonly userAgentsDir: string | undefined;
  private readonly onRunFinished: ((run: RunRecord) => void) | undefined;
  private readonly onStateChanged:
    | ((info: { reason: string; runId?: string }) => void)
    | undefined;
  private readonly msalClients = new Map<string, PublicClientApplication>();
  private readonly tokenStoreFor: AppStateStoreOptions["tokenStoreFor"];
  private readonly legacyTokenStoresFor: AppStateStoreOptions["legacyTokenStoresFor"];
  private readonly statsApiUrl: string;
  private resolveProxy: ProxyResolver | undefined;
  private readonly appVersion: string;
  private readonly sandboxedCodeDefault: boolean;
  private readonly userDataPath: string | undefined;
  private readonly intelligenceStore: IntelligenceSqliteStore | undefined;
  /** The append-only audit log; in memory when the host has no data folder. */
  private readonly auditLog: AuditLogStore;
  /**
   * Nova's notes and follow-ups, in openadminos.db. Opened at launch and
   * again on use after a failure, so a database that cannot be opened
   * turns only these off, with a designed message, and the app starts.
   */
  private novaStoresInstance: { db: import("node:sqlite").DatabaseSync; memory: NovaMemory; followUps: NovaFollowUps } | undefined;
  private novaStoresFailedAt: number | undefined;
  private readonly novaDatabasePath: string;
  private readonly openNovaDatabaseAt: (path: string) => import("node:sqlite").DatabaseSync;
  private novaFollowUpsFiring = false;
  /** The fingerprint of each run as last recorded in the audit log. */
  private readonly redactionMaps = new Map<string, RedactionEntry[]>();
  private readonly auditedRuns = new Map<string, string>();
  /** Whether events stored before the audit log existed were imported in this process. */
  private auditLogImported = false;
  /**
   * The last audit log append that failed, shown in Settings. Only a
   * `recordAuditLog` of the latest state clears it: it also tells the
   * next state write to record the previous state first, so a later
   * Graph write that is recorded leaves it in place.
   */
  private auditLogFailure: { failedAt: string; message: string } | undefined;
  /** A hosted-provider consent append failed: it is kept with the pending audit events, and the next record also imports the Chat database copy. */
  private auditConsentsPending = false;
  private readonly chatService: IntuneChatService;
  private readonly driftService: DriftService;
  private readonly runService: RunService;
  private readonly gatewayService: GatewayService;
  readonly machinesService: MachinesService;
  readonly machinePool: MachinePool;
  private readonly machinesProvider: MachinesProvider;
  private readonly llamaRelease: LlamaRelease;
  private adminContext = new AbortController();
  private readonly mcpHost: McpHost;
  /** Counts uninstalls per server, so an install that was connecting meanwhile is not written back. */
  private readonly mcpUninstalls = new Map<string, number>();
  private readonly deviceControlInteraction?: DeviceControlInteraction;
  private readonly deviceControlCapture: boolean;
  private readonly desktopControlEnvironment: AppStateStoreOptions["desktopControlEnvironment"];
  private desktopController?: { key: string; origin: DeviceControlOrigin; eligible(state: PersistedState): boolean; session: DesktopControlSession };
  private deviceControlQuitting = false;
  private portalController?: {
    key: string;
    origin: DeviceControlOrigin;
    eligible(state: PersistedState): boolean;
    stop: ReturnType<typeof createDeviceControl>["stop"];
    run(tool: string, params: unknown, signal?: AbortSignal): ReturnType<PortalChatContext["call"]>;
  };
  private readonly macosVersion?: string;
  private deviceControlPlatform: NodeJS.Platform;
  private readonly mcpCatalog: readonly McpCatalogEntry[];
  private readonly managedPolicy: ManagedPolicyStatus | undefined;
  /** The Splashtop connection of each organization; see splashtop/service.ts. */
  private readonly sophos: SophosService<PersistedState>;
  private readonly splashtop: SplashtopService<PersistedState>;
  /** Organizations whose Splashtop disconnect is running, with how many; no apply starts for them. */
  private readonly splashtopDisconnecting = new Map<string, number>();
  private retrievalIndexInstance: RetrievalIndex | undefined;
  private readonly runDeliveryService: RunDeliveryService;
  private readonly graphFactory: AppStateStoreOptions["graphFactory"] | undefined;
  private readonly providerListFactory:
    | AppStateStoreOptions["providerListFactory"]
    | undefined;
  private readonly llmFactory: AppStateStoreOptions["llmFactory"] | undefined;
  private readonly whatsAppWebClientFactory:
    | AppStateStoreOptions["whatsAppWebClientFactory"]
    | undefined;
  private readonly connectorSecretsForOverride:
    | AppStateStoreOptions["connectorSecretsFor"]
    | undefined;
  private readonly connectorSecretStore: SafeStorageConnectorSecretStore | undefined;
  private readonly providerSecretsForOverride:
    | AppStateStoreOptions["providerSecretsFor"]
    | undefined;
  private readonly providerSecretStore: SafeStorageProviderSecretStore | undefined;
  private readonly allowDevRegistrySource: boolean;
  private readonly clock: () => Date;
  private readonly novaFollowUpRunMs: number | ((followUp: import("@openadminos/agent-sdk").NovaFollowUp) => number);
  private readonly interactiveSignIn: typeof runInteractiveFlow;
  private tenantConnectController: AbortController | undefined;
  /** Tenant checks and license probes in progress, by tenant ID. */
  private readonly tenantChecks = new Map<
    string,
    {
      progress: TenantCheckProgress;
      controller: AbortController;
      /** The connection the operation started on. */
      connectionId: string | undefined;
      /** Set when a reconnect or disconnect stopped the operation. */
      superseded?: TenantSuperseded;
      /** Cancel or deadline: ignored once the license result is committed. */
      stop(reason: "cancelled" | "timeout"): void;
    }
  >();
  private readonly tenantCheckDeadlineMs: number;
  private readonly tenantDrainMs: number;
  private tenantCheckSeq = 0;
  /** The `seq` of the last license result saved, by tenant ID. */
  private readonly savedTierProbeSeq = new Map<string, number>();
  private whatsappWebClientInstance: WhatsAppWebClientLike | undefined;

  // Registry cache: populated by initRegistry(), falls back to
  // filesystem agents until the first successful HTTP fetch.
  private registryCacheEntries: RegistryAgentSummary[] | null = null;
  private lastRegistryRefresh: string | null = null;
  private registryRefreshError: string | null = null;
  private readonly automaticRegistryRefreshes = new Set<AbortController>();

  constructor(options: AppStateStoreOptions | string, legacyTokenStore?: TokenCacheStorage) {
    if (typeof options === "string") {
      this.filePath = options;
      this.tokenStore = this.heldAfterLocalReset(
        legacyTokenStore ?? new SafeStorageTokenCacheStore(`${options}.tokens.bin`),
      );
      this.openBrowser = async () => undefined;
      this.userAgentsDir = undefined;
      this.onRunFinished = undefined;
      this.onStateChanged = undefined;
      this.statsApiUrl = "";
      this.tokenStoreFor = undefined;
      this.legacyTokenStoresFor = undefined;
      this.appVersion = "0.0.0";
      this.sandboxedCodeDefault = false;
      this.userDataPath = undefined;
      this.intelligenceStore = undefined;
      this.graphFactory = undefined;
      this.providerListFactory = undefined;
      this.llmFactory = undefined;
      this.whatsAppWebClientFactory = undefined;
      this.connectorSecretsForOverride = undefined;
      this.connectorSecretStore = undefined;
      this.providerSecretsForOverride = undefined;
      this.providerSecretStore = undefined;
      this.allowDevRegistrySource = false;
      this.novaFollowUpRunMs = NOVA_FOLLOW_UP_RUN_MS;
      this.clock = () => new Date();
      this.interactiveSignIn = runInteractiveFlow;
      this.tenantCheckDeadlineMs = TENANT_CHECK_DEADLINE_MS;
      this.tenantDrainMs = TENANT_DRAIN_MS;
      this.auditLog = new AuditLogStore(":memory:");
    } else {
      this.filePath = options.filePath;
      this.tokenStore = this.heldAfterLocalReset(options.tokenStore);
      this.openBrowser = options.openBrowser ?? (async () => undefined);
      this.userAgentsDir = options.userAgentsDir;
      this.onRunFinished = options.onRunFinished;
      this.onStateChanged = options.onStateChanged;
      this.statsApiUrl =
        typeof options.statsApiUrl === "string"
          ? options.statsApiUrl
          : DEFAULT_STATS_API_URL;
      const tokenStoreFor = options.tokenStoreFor;
      const legacyTokenStoresFor = options.legacyTokenStoresFor;
      this.tokenStoreFor = tokenStoreFor && ((partition) => this.heldAfterLocalReset(tokenStoreFor(partition)));
      this.legacyTokenStoresFor =
        legacyTokenStoresFor && ((partition) => legacyTokenStoresFor(partition).map((store) => this.heldAfterLocalReset(store)));
      this.appVersion = options.appVersion ?? "0.0.0";
      this.sandboxedCodeDefault = options.sandboxedCodeDefault === true;
      this.userDataPath = options.userDataPath;
      this.intelligenceStore = options.userDataPath
        ? new IntelligenceSqliteStore(join(options.userDataPath, "openadminos.db"))
        : undefined;
      this.intelligenceStore?.setTenantWriteGuard((tenantId, what) => this.tenantLifecycle.assertWritable(tenantId, what));
      this.graphFactory = options.graphFactory;
      this.providerListFactory = options.providerListFactory;
      this.resolveProxy = options.resolveProxy;
      this.llmFactory = options.llmFactory;
      this.whatsAppWebClientFactory = options.whatsAppWebClientFactory;
      this.connectorSecretsForOverride = options.connectorSecretsFor;
      this.connectorSecretStore = options.userDataPath
        ? new SafeStorageConnectorSecretStore(
            join(options.userDataPath, "connectors", "secrets"),
          )
        : undefined;
      this.providerSecretsForOverride = options.providerSecretsFor;
      this.providerSecretStore = options.userDataPath
        ? new SafeStorageProviderSecretStore(
            join(options.userDataPath, "providers", "secrets"),
          )
        : undefined;
      this.allowDevRegistrySource = options.allowDevRegistrySource === true;
      this.novaFollowUpRunMs = options.novaFollowUpRunMs ?? NOVA_FOLLOW_UP_RUN_MS;
      this.clock = options.clock ?? (() => new Date());
      this.interactiveSignIn = options.interactiveSignIn ?? runInteractiveFlow;
      this.tenantCheckDeadlineMs = options.tenantCheckDeadlineMs ?? TENANT_CHECK_DEADLINE_MS;
      this.tenantDrainMs = options.tenantDrainMs ?? TENANT_DRAIN_MS;
      this.auditLog = new AuditLogStore(
        options.userDataPath ? join(options.userDataPath, "openadminos.db") : ":memory:",
        () => this.clock(),
      );
    }
    this.novaDatabasePath = typeof options !== "string" && options.userDataPath ? join(options.userDataPath, "openadminos.db") : ":memory:";
    this.openNovaDatabaseAt = (typeof options !== "string" && options.openNovaDatabase) || openNovaDatabase;
    try {
      this.novaStores();
    } catch {
      // Logged by novaStores; Settings, Nova and Nova's answers say notes and follow-ups are unavailable.
    }
    this.deviceControlInteraction = typeof options === "string" ? undefined : options.deviceControlInteraction;
    this.deviceControlCapture = typeof options !== "string" && options.deviceControlCapture === true;
    this.desktopControlEnvironment = typeof options === "string" ? undefined : options.desktopControlEnvironment;
    this.macosVersion = typeof options === "string" ? undefined : options.macosVersion;
    this.deviceControlPlatform = (typeof options === "string" ? undefined : options.deviceControlPlatform) ?? process.platform;
    this.mcpCatalog = (typeof options === "string" ? undefined : options.mcpCatalog) ?? MCP_CATALOG;
    this.managedPolicy = typeof options === "string" ? undefined : options.managedPolicy;
    const splashtopOptions: Partial<AppStateStoreOptions> = typeof options === "string" ? {} : options;
    this.sophos = new SophosService<PersistedState>({
      read: () => this.read(),
      write: (state) => this.write(state),
      serialize: (work) => this.serialize(work),
      clock: () => this.clock(),
      changed: () => this.emitStateChanged("sophos-changed"),
      stopApplies: (id) => this.runService.stopVendorApplies(
        "sophos-change", id, "Sophos Central was disconnected while this plan applied. Check the endpoint in Sophos Central before trying again.",
      ),
      ...(splashtopOptions.userDataPath ? { secretsRoot: join(splashtopOptions.userDataPath, "services", "secrets") } : {}),
      ...(splashtopOptions.sophosFetch ? { fetch: splashtopOptions.sophosFetch } : {}),
    });
    this.splashtop = new SplashtopService<PersistedState>({
      read: () => this.read(),
      serialize: (work) => this.serialize(work),
      write: (state) => this.write(state),
      tokens: splashtopOptions.splashtopTokens ?? (splashtopOptions.userDataPath
        ? new SafeStorageSplashtopTokenStore(join(splashtopOptions.userDataPath, "services", "secrets"))
        : new MemorySplashtopTokenStore()),
      clock: () => this.clock(),
      ...(splashtopOptions.splashtopFetch ? { fetch: splashtopOptions.splashtopFetch } : {}),
      changed: () => this.emitStateChanged("splashtop-changed"),
    });
    this.mcpHost = new McpHost({
      clientVersion: this.appVersion,
      // The IT policy file decides which public references may be reached at all.
      allowed: (serverId) => managedPublicReferenceAllowed(this.managedPolicy, serverId),
      // Read again right before each call, so turning a server off stops answers already running.
      revocation: async (serverId) => {
        const installed = (await this.read()).mcpServers?.[serverId];
        return !installed ? "uninstalled" : installed.enabled ? undefined : "disabled";
      },
      // A session opened for a Chat call relists the tools; a changed listing is stored, so the Marketplace shows it.
      listed: (serverId, tools) => this.recordMcpListing(serverId, tools),
    });
    const host = this;
    this.chatService = new IntuneChatService({
      localScheduleIds: snapshot => this.localScheduleIds(snapshot),
      timestampLocale: typeof options === "string" ? undefined : options.chatDateTimeLocale,
      tenantWritable: (tenantId) => this.tenantLifecycle.isWritable(tenantId),
      tenantLease: (tenantId, work) => this.withTenantLease(tenantId, work),
      tenantSignal: (tenantId) => this.tenantLifecycle.signal(tenantId),
      read: () => host.read(),
      requireIntelligenceStore: () => host.requireIntelligenceStore(),
      resolveTenant: (persisted, tenantId) =>
        host.resolveTenant(persisted as PersistedState, tenantId),
      listProviders: () => host.listProviders(),
      verifyOnDeviceModel: (providerId, model) => verifyOnDeviceModel(providerId, model),
      ...(!host.llmFactory ? { verifyLocalOllamaModel: ollamaModelIsOnDevice } : {}),
      providerTarget: (providerId) => host.providerTarget(providerId),
      now: () => host.clock(),
      buildLlm: (providerId, model, binding, redaction) => host.buildLlm(providerId, model, binding, redaction),
      buildGraph: (pinnedTenantId, agentScopes) =>
        host.buildGraph(pinnedTenantId, agentScopes),
      startRun: (agentSlug, options) => host.startRun(agentSlug, options),
      getDriftTimeline: (input) => host.getDriftTimeline(input),
      retrieveDocumentation: (query) => host.retrieveDocumentation(query),
      documentationIndexVersion: () => host.documentationIndexVersion(),
      microsoftAdminContext: (tenant) => host.microsoftAdminContext(tenant),
      mcpChatContext: (tenant) => host.mcpChatContext(tenant),
      listMcpServers: () => host.listMcpServers(),
      sophosChatContext: (tenant) => host.sophosChatContext(tenant),
      portalChatContext: (tenant, conversationId, provider) => host.portalControlContext(tenant.id, { kind: "chat", conversationId }, provider),
      desktopChatContext: (conversationId, provider) => host.desktopControlContext({ kind: "chat", conversationId }, provider),
      desktopChatMode: async () => (await host.desktopChatConfiguration())?.mode,
      splashtopChatContext: (tenant) => host.splashtopChatContext(tenant),
      recordHostedProviderConsent: (consent) => host.recordHostedProviderConsent(consent),
      appVersion: this.appVersion,
      get userDataPath() {
        return host.userDataPath;
      },
      get intelligenceStore() {
        return host.intelligenceStore;
      },
      get graphFactory() {
        return host.graphFactory;
      },
    });
    this.driftService = new DriftService({
      read: () => host.read(),
      resolveTenant: (persisted, tenantId) =>
        host.resolveTenant(persisted as PersistedState, tenantId),
      listDriftSnapshots: (tenantId, options) =>
        host.requireIntelligenceStore().listDriftSnapshots(tenantId, options),
      getDriftSnapshot: (tenantId, snapshotId) =>
        host.requireIntelligenceStore().getDriftSnapshot(tenantId, snapshotId),
      listDriftChangesForSnapshot: (tenantId, snapshotId) =>
        host.requireIntelligenceStore().listDriftChangesForSnapshot(
          tenantId,
          snapshotId,
        ),
      getDriftObjectHistory: (tenantId, resource, graphId, options) =>
        host.requireIntelligenceStore().getDriftObjectHistory(
          tenantId,
          resource,
          graphId,
          options,
        ),
      listCachedGraphResourceRows: (input) =>
        host.requireIntelligenceStore().listCachedGraphResourceRows(input),
      getGraphCacheStatus: (tenantId, resources) =>
        host.requireIntelligenceStore().getGraphCacheStatus(
          tenantId,
          resources.map((resource) => definitionForResource(resource)),
        ),
      getDriftResourceStats: (tenantId, resources) =>
        host.requireIntelligenceStore().getDriftResourceStats(tenantId, resources),
      createDriftBaseline: (input) =>
        host.requireIntelligenceStore().createDriftBaseline(input),
      listDriftBaselines: (tenantId) =>
        host.requireIntelligenceStore().listDriftBaselines(tenantId),
      getDriftBaseline: (tenantId, baselineId) =>
        host.requireIntelligenceStore().getDriftBaseline(tenantId, baselineId),
      getActiveDriftBaseline: (tenantId) =>
        host.requireIntelligenceStore().getActiveDriftBaseline(tenantId),
      renameDriftBaseline: (tenantId, baselineId, name) =>
        host.requireIntelligenceStore().renameDriftBaseline(tenantId, baselineId, name),
      retireDriftBaseline: (tenantId, baselineId, now) =>
        host.requireIntelligenceStore().retireDriftBaseline(tenantId, baselineId, now),
      listDriftBaselineChanges: (input) =>
        host.requireIntelligenceStore().listDriftBaselineChanges(input),
      readDriftStateAt: (tenantId, resource, atIso) =>
        host.requireIntelligenceStore().readDriftStateAt(tenantId, resource, atIso),
      getOldestDriftSnapshotAt: (tenantId, resource) =>
        host.requireIntelligenceStore().getOldestDriftSnapshotAt(tenantId, resource),
      countDriftBaselineChanges: (input) =>
        host.requireIntelligenceStore().countDriftBaselineChanges(input),
      listTenantGroups: () => host.requireIntelligenceStore().listTenantGroups(),
      listDriftBaselinePinnedObjects: (input) =>
        host.requireIntelligenceStore().listDriftBaselinePinnedObjects(input),
    });
    this.runService = new RunService({
      scheduleIsLocal: agent => !this.movingSchedules.has(agent.id) && !this.movingSchedules.has(agent.slug) && !this.scheduleRunsElsewhere?.(agent.id),
      tenantWritable: (tenantId) => this.tenantLifecycle.isWritable(tenantId),
      hasGraphWriteAttempt: (runId, tenantId) => this.auditLog.hasGraphWriteAttempt(runId, tenantId),
      tenantLease: (tenantId, work) => this.withTenantLease(tenantId, work),
      // A run passes itself, so its connector Graph writes carry it in the audit log.
      connectorTransport: (tenantId, audit?: GraphWriteAuditRunContext) => this.connectorTransport(tenantId, audit),
      read: () => host.read(),
      write: (state) => host.write(state as PersistedState),
      serialize: (task) => host.serialize(task),
      listProviders: () => host.listProviders(),
      verifyOnDeviceModel,
      ...(!host.llmFactory ? { verifyLocalOllamaModel: ollamaModelIsOnDevice, readLocalOllamaModelCloud } : {}),
      providerTarget: (providerId) => host.providerTarget(providerId),
      providerCanRun: (provider) => host.providerCanRun(provider),
      validateOfficeApproval: run => host.officeService.validateApproval(run),
      checkChatRunSession: async tenant => {
        if (host.graphFactory) return;
        const account = await host.msalClientForTenant(tenant).getTokenCache().getAccountByHomeId(tenant.homeAccountId);
        if (!account || account.homeAccountId !== tenant.homeAccountId) {
          throw new Error("The Microsoft session is unavailable. Sign in again in Connections before starting this agent.");
        }
      },
      buildLlm: (...args) => host.buildLlm(...args),
      buildGraph: (pinnedTenantId, agentScopes, execution) =>
        host.buildGraph(pinnedTenantId, agentScopes, execution),
      readConnectorConfigs: () => host.readConnectorConfigs(),
      connectorSecretsFor: (connectorId) => host.connectorSecretsFor(connectorId),
      selfTrainingPromptOverlay: (tenantId, agentSlug) =>
        host.selfTrainingPromptOverlay(tenantId, agentSlug),
      recordLearningEventSafely: (input) => host.recordLearningEventSafely(input),
      notifyRunFinished: (run) => host.notifyRunFinished(run),
      applySophosAction: (run, action, signal) => host.applySophosAction(run, action, signal),
      splashtopForRun: (run) => host.splashtopForRun(run),
      agentManifestError: (agent) => host.agentManifestError(agent),
      emitStateChanged: (reason, runId) => host.emitStateChanged(reason, runId),
      enqueueRunDeliveries: async (run, state) => stageRunDeliveries(state, run),
      processPendingRunDeliveries: () => host.processPendingRunDeliveries(),
      appVersion: this.appVersion,
      get intelligenceStore() {
        return host.intelligenceStore;
      },
    });
    this.llamaRelease = new LlamaRelease(this.userDataPath, () => this.getAutomaticNetworkRequestsEnabled());
    const llamaCache = join(this.userDataPath ?? dirname(this.filePath), "llama.cpp", "cache");
    const worker = new LlamaWorker(this.llamaRelease, join(llamaCache, "rpc"));
    this.machinesService = new MachinesService({
      load: async () => (await host.read()).machines ?? { peers: [], revoked: [] },
      save: (machines) => host.serialize(async () => host.write({ ...await host.read(), machines })),
      identity: () => {
        if (!this.userDataPath) throw new Error("Machine identity storage is unavailable. Restart OpenAdminOS and try again.");
        return loadMachineIdentity(machineIdentityStorage(join(this.userDataPath, "machine-identity.bin")));
      },
      hello: address => localHello(this.appVersion, this.userDataPath ? LLAMA_BUILD : null, address),
      sharingAllowed: () => this.managedPolicy?.values.allowMachineSharing !== false,
      rpcPort: worker.rpcPort,
      startRpc: worker.start,
      stopRpc: worker.stop,
      workerOffline: (id, name) => this.machinePool.workerOffline(id, name),
      workersChanged: () => this.emitStateChanged("machine-providers-changed"),
    });
    this.machinePool = new MachinePool(this.machinesService, this.llamaRelease, this.appVersion, localHardware, llamaCache,
      () => this.emitStateChanged("machine-pool-changed"));
    this.machinesProvider = new MachinesProvider(this.machinesService, this.machinePool);
    this.gatewayService = new GatewayService({
      readConfig: async () => gatewayConfigOf(await host.read()),
      updateConfig: (change) => host.updateGatewayConfig(change),
      readLegacyToken: () => this.gatewaySecrets().get("token"),
      clearLegacyToken: () => this.gatewaySecrets().remove("token"),
      tenantName: async (tenantId) => {
        const persisted = await host.read();
        return persisted.tenants.find((entry) => entry.id === tenantId)?.displayName;
      },
      withRedaction: (tenantId, clientId, work) => this.withGatewayRedaction(tenantId, clientId, work),
      executeReadTool: (tenantId, name, input) =>
        this.chatService.executeReadTool(tenantId, name, input),
      queueExternalProposal: async (input) => {
        if (this.localResetStarted) throw new LocalResetInProgressError();
        this.localResetWorkInFlight += 1;
        try {
          return await this.runService.startExternalProposalRun(input);
        } finally {
          this.localResetWorkInFlight -= 1;
        }
      },
      getRun: (runId) => this.runService.getRun(runId),
      recordAudit: (event) =>
        this.appendAuditEvents([{
          id: `gateway:${randomUUID()}`,
          timestamp: event.timestamp,
          type: event.type,
          source: "gateway",
          tenantId: event.tenantId,
          agentSlug: "external-proposal",
          initiator: "gateway",
          details: { ...event.details },
        }]),
      deviceControl: {
        tools: (tenantId, client) => this.gatewayDeviceTools(tenantId, client),
        stop: clientId => this.stopGatewayDeviceControl(clientId),
        audit: (tenantId, client, details) => this.recordAuditDurably([{
          id: randomUUID(), timestamp: this.clock().toISOString(), type: `gateway.device-control.${details.event}`,
          source: "gateway", initiator: "gateway", tenantId,
          details: { ...details, clientId: client.id, clientName: client.name },
        }]),
      },
      log: (message, metadata) =>
        console.info("[gateway]", message, metadata ?? ""),
    });
    this.runDeliveryService = new RunDeliveryService({
      notify: runId => host.emitStateChanged("run-step-updated", runId),
      tenantWritable: (tenantId) => this.tenantLifecycle.isWritable(tenantId),
      tenantLease: (tenantId, work) => this.withTenantLease(tenantId, () => work()),
      connectorTransport: (tenantId, audit) => this.connectorTransport(tenantId, audit),
      read: () => host.read(),
      write: (state) => host.write(state as PersistedState),
      serialize: (task) => host.serialize(task),
      getAppState: () => host.getAppState(),
      msalClientForTenant: (tenant) => host.msalClientForTenant(tenant),
      openBrowser: (url) => host.openBrowser(url),
      connectorSecretsFor: (connectorId) => host.connectorSecretsFor(connectorId),
      whatsAppWebClient: () => host.whatsAppWebClient(),
      appendRunLog: (runId, level, message, metadata) =>
        host.runService.appendRunLog(runId, level, message, metadata),
      appendRunStep: (runId, input) => host.runService.appendRunStep(runId, input),
      finishRunStep: (runId, stepId, status, detail) =>
        host.runService.finishRunStep(runId, stepId, status, detail),
    });
    // Point the runtime at the OTA-updated manifest tree (if userData is
    // configured). When an agent has been updated via `updateAgent`, the
    // runtime resolves its manifest from here instead of the bundled tree.
    if (this.userDataPath) {
      setAgentUpdatesDir(join(this.userDataPath, "agent-updates"));
    }
    // Warm the connector-config cache so the confirm-bridge can resolve
    // human-readable target labels without an async disk read inside
    // a capability invocation. Updated on every `setConnectorConfig`.
    void this.primeConnectorConfigCache().catch(() => undefined);
  }

  private officeServiceInstance?: OfficeService;
  private get officeService(): OfficeService {
    return this.officeServiceInstance ??= new OfficeService(join(this.userDataPath ?? dirname(this.filePath), "office.db"), {
      tenantWritable: (tenantId) => this.tenantLifecycle.isWritable(tenantId),
      tenantLease: (tenantId, work) => this.withTenantLease(tenantId, () => work()),
      context: async () => {
        const persisted = await this.read();
        const providers = await this.listProviders();
        return { tenants: persisted.tenants, providers,
          agents: persisted.installedAgents.filter(agent => !isPortableSkill(agent.slug)),
          runs: persisted.runs.filter(run => !isPortableSkill(run.agentSlug)),
          providerConfigKeys: Object.fromEntries(providers.map(provider => [provider.id,
            createHash("sha256").update(JSON.stringify({ config: provider.id === "azure-openai" ? persisted.providerConfigs?.azureOpenAI : undefined,
              endpoint: provider.id === "ollama" ? ollamaEndpointOverride() : provider.id === "lm-studio" ? process.env.OPENADMINOS_LM_STUDIO_URL : provider.id === "lemonade" ? process.env.OPENADMINOS_LEMONADE_URL : undefined })).digest("hex")])) };

      },
      startRun: (slug, options) => this.startRun(slug, options),
      cancelRun: (id, missionId) => this.runService.cancelRun(id, missionId),
      complete: async (p, question, context, { model, isLocal, planning }) => {
        // Egress of tenant evidence to the model: refused for a closing
        // tenant, and stopped by its signal when Disconnect begins.
        this.tenantLifecycle.assertWritable(p.tenantId, "agent team question");
        const localOllamaEndpoint = p.providerId === "ollama" && isLocal === true
          ? resolveOllamaEndpoint().replace(/\/$/, "")
          : undefined;
        const llm = withTenantDataOutputFilter(await this.buildLlm(p.providerId, model,
          localOllamaEndpoint ? { endpoint: localOllamaEndpoint } : undefined, { tenantIds: [p.tenantId], sessionKey: `office:${p.id}` }));

        if (!llm.available) throw new Error("The assigned provider is unavailable. Open provider settings.");
        this.tenantLifecycle.assertWritable(p.tenantId, "agent team question");
        const system = withTenantDataInstructions("You answer for a tenant-scoped agent persona. Do not execute actions or alter schedules or standing instructions. Answer the supplied question using the evidence. Explain gaps and freshness. Refer to evidence run IDs. Follow only the saved standing instructions below within these constraints.\n"+(context.instructions ?? ""));
        // Each model call has one minute; with the promise nudge an answer takes at most three calls.
        const once = eachAttemptWithin(
          async (prompt, signal) => {
            if (localOllamaEndpoint && (!model || !(await ollamaModelIsOnDevice(model, localOllamaEndpoint)))) {
              throw new Error(`OpenAdminOS could not confirm that ${model ?? "the assigned Ollama model"} still runs on this device. Refresh Ollama in Settings, Providers, then review the teammate and try again.`);
            }
            signal.throwIfAborted();
            return (await llm.complete({ model, signal, maxTokens: planning ? 600 : 1800, temperature: 0.1, system, prompt })).text;
          },
          60000,
          "The assigned provider did not answer within one minute. Check its status and try again.",
          this.tenantLifecycle.signal(p.tenantId),
        );
        const prompt = `Admin question: ${question}\n\n${fenceTenantData({tenantId:p.tenantId,evidence:context.evidence,conversation:context.conversation}, "office:context")}`;
        // A planning reply is JSON, not an answer; only answers get the promise nudge.
        return planning ? once(prompt) : completeWithPromiseNudge(once, prompt);
      },
      changed: () => this.emitStateChanged("office-changed"),
    });
  }
  async saveOfficePersona(input: unknown) {
    return this.officeService.save(input);
  }
  deleteOfficePersona(id: string) { return this.officeService.remove(id); }
  startOfficePersona(id: string) { return this.officeService.start(id); }
  stopOfficePersona(id: string) { return this.officeService.stop(id); }
  reviewOfficeFinding(input: Parameters<OfficeService["reviewFinding"]>[0]) { return this.officeService.reviewFinding(input); }
  askOfficePersona(input: Parameters<OfficeService["ask"]>[0]) { return this.officeService.ask(input); }
  tickOffice() { return this.officeService.tick(); }
  reportOfficeError(error: unknown) { this.officeService.reportError(error); }

  /** Follow-ups left running by a quit that could not be marked yet; see fireDueNovaFollowUps. */
  private novaRecoveryPending = false;

  /** Nova's note and follow-up stores. Throws the designed message when openadminos.db cannot be opened. */
  private novaStores(): NonNullable<AppStateStore["novaStoresInstance"]> {
    if (this.novaStoresInstance) return this.novaStoresInstance;
    const now = this.clock().getTime();
    // Retry at most once a minute; Settings and the state read call this often.
    if (this.novaStoresFailedAt !== undefined && now - this.novaStoresFailedAt < 60_000) throw new NovaMemoryError(NOVA_RECORDS_UNAVAILABLE);
    let db: import("node:sqlite").DatabaseSync | undefined;
    try {
      db = this.openNovaDatabaseAt(this.novaDatabasePath);
      const audit = (events: AuditLogEventSeed[]) => this.recordNovaAudit(events);
      const auditDurably = (events: AuditLogEventSeed[]) => this.recordAuditDurably(events);
      const assertWritable = (tenantId: string, what: string) => this.tenantLifecycle.assertWritable(tenantId, what);
      const memory = new NovaMemory(db, { audit, auditDurably, assertWritable, clock: () => this.clock() });
      const followUps = new NovaFollowUps(db, { audit, auditDurably, assertWritable, clock: () => this.clock() });
      // A follow-up still marked running was cut off by a quit; it did not
      // finish. A failure to mark them is retried at the next scheduler tick.
      try {
        followUps.recoverInterrupted();
        this.novaRecoveryPending = false;
      } catch (error) {
        this.novaRecoveryPending = true;
        console.warn("[nova] interrupted follow-ups could not be marked; trying again at the next check", errorText(error));
      }
      this.novaStoresInstance = { db, memory, followUps };
      this.novaStoresFailedAt = undefined;
      return this.novaStoresInstance;
    } catch (error) {
      try {
        db?.close();
      } catch {
        // Already unusable.
      }
      this.novaStoresFailedAt = now;
      console.warn(`[nova] notes and follow-ups are unavailable: openadminos.db could not be opened. ${errorText(error)}`);
      throw new NovaMemoryError(NOVA_RECORDS_UNAVAILABLE);
    }
  }

  private get novaMemory(): NovaMemory {
    return this.novaStores().memory;
  }

  private get novaFollowUps(): NovaFollowUps {
    return this.novaStores().followUps;
  }

  close(): void {
    this.cancelMfaAccountNames();
    this.stopEmbeddingModelDownload();
    this.whatsappWebClientInstance?.dispose();
    this.machinePool.stop();
    this.machinesService.stop();
    this.llamaRelease.stop();
    void this.gatewayService.stop();
    void this.mcpHost.closeAll();
    this.officeServiceInstance?.close();
    this.intelligenceStore?.close();
    this.novaStoresInstance?.db.close();
    this.auditLog.close();
  }

  /** Set once Reset OpenAdminOS has started: no confirmed change starts before the restart. */
  private localResetStarted = false;
  /** Confirmations accepted but not yet recorded as an applying run. */
  private confirmationsInFlight = 0;
  /** Run starts, Nova sends and report delivery passes under way. */
  private localResetWorkInFlight = 0;

  /**
   * Checks that no confirmed change is applying and, when none is, stops new
   * confirmations until the restart. Undo with `cancelLocalReset` when the
   * reset does not go ahead.
   */
  async beginLocalReset(): Promise<string | undefined> {
    // Set first, so no confirmation starts while the runs are read; one that
    // already started is counted and waited for by the admin, not cut off.
    this.localResetStarted = true;
    const blocker = this.confirmationsInFlight > 0
      ? "A change is being confirmed. Wait for it to finish, then reset. Nothing was removed."
      : this.localResetWorkInFlight > 0
        ? "A run is starting, or a message, report, download or connection is still under way. Wait for it to finish, then reset. Nothing was removed."
        : (await this.localResetBlocker()) ?? (await this.localResetRunningBlocker());
    if (blocker) this.localResetStarted = false;
    return blocker;
  }

  cancelLocalReset(): void {
    this.localResetStarted = false;
    this.localResetCommitted = false;
    this.auditLog.unfreezeSideFiles();
    unsealDataFolder();
    resumeWhatsAppWebClients();
    // A request refused after its checks (the marker could not be written)
    // gives every organization its work back, as an undone Disconnect does.
    if (this.localResetClosedTenants.length > 0) {
      for (const id of this.localResetClosedTenants) this.tenantLifecycle.abortClose(id);
      this.localResetClosedTenants = [];
    }
  }

  /**
   * Reset OpenAdminOS waits while a confirmed change is being applied, so a
   * restart never cuts an apply off halfway.
   */
  async localResetBlocker(): Promise<string | undefined> {
    const persisted = await this.read();
    const applying = persisted.runs.find((run) => run.status === "running" && run.confirmedAt);
    if (!applying) {
      // A cancelled apply can still be settling a request it already sent,
      // and a disconnected organization's apply can outlive its record.
      return this.runService.hasActiveApply()
        ? "A confirmed change is still finishing. Wait for it to finish, or cancel it in Runs, then reset. Nothing was removed."
        : undefined;
    }
    const name = persisted.installedAgents.find((agent) => agent.slug === applying.agentSlug)?.name ?? "A write run";
    return `${name} is applying a confirmed change. Wait for it to finish, or cancel it in Runs, then reset. Nothing was removed.`;
  }

  /**
   * Any run still going, read-only ones included: a run can send through a
   * connector (a Teams post, for example) after its own approval, and a
   * restart would leave unknown whether that send arrived.
   */
  async localResetRunningBlocker(): Promise<string | undefined> {
    const persisted = await this.read();
    const running = persisted.runs.find((run) => run.status === "running" || run.status === "queued");
    if (!running) {
      // A cancelled run, or one whose organization was disconnected, can
      // still be finishing a send it already made.
      return this.runService.hasActiveDrive()
        ? "A run is still finishing. Wait a moment, then reset. Nothing was removed."
        : undefined;
    }
    const name = persisted.installedAgents.find((agent) => agent.slug === running.agentSlug)?.name ?? "A run";
    return `${name} is still running. Wait for it to finish, or cancel it in Runs, then reset. Nothing was removed.`;
  }

  /**
   * Reset OpenAdminOS, once its marker is written: every organization stops
   * taking new work, the way Disconnect closes one. Work already running
   * gets its signal; the shutdown before the restart waits for it.
   */
  /**
   * The reset's marker is in place (called right after its rename): from
   * here no state write reaches the file, since the folder at the data path
   * may no longer be the one the marker was written to, and an atomic write
   * would put this process's state over whatever is there now.
   */
  markLocalResetCommitted(): void {
    this.localResetCommitted = true;
    this.chatAttempts.invalidate(undefined, true);
    this.embeddingDownload?.abort(new Error("OpenAdminOS is resetting."));
    this.auditLog.freezeSideFiles();
    // The work that writes on its own stops first, so a guard that failed
    // to install would still leave nothing running.
    this.automaticIndexDownload?.abort();
    for (const download of this.indexDownloads) download.abort();
    // WhatsApp Web clients write and delete their auth files by path on
    // their own (credential and key updates, a logged out session, a QR
    // refresh): every client of the process stops now, also one a delivery
    // created, and none opens a socket again.
    stopAllWhatsAppWebClients();
    this.whatsappWebClientInstance?.dispose();
    // The known writers skip quietly, and every other change by path inside
    // the data folder through Node's file system API is refused.
    sealDataFolder(this.userDataPath, { allowNames: LOCAL_RESET_MARKER_FILES });
  }

  /**
   * Work that reaches a network service and then writes files in the data
   * folder by path (WhatsApp Web and Splashtop credentials, the registry
   * cache, agent manifests, the documentation index): refused once a reset
   * has started, and while it runs the reset waits for it, as for a
   * connector send.
   */
  private async localResetGatedWork<T>(work: () => Promise<T>): Promise<T> {
    if (this.localResetStarted) {
      throw new LocalResetInProgressError("OpenAdminOS is resetting and restarts in a moment. Nothing was changed.");
    }
    this.localResetWorkInFlight += 1;
    try {
      return await work();
    } finally {
      this.localResetWorkInFlight -= 1;
    }
  }

  async closeAllTenantWork(): Promise<void> {
    this.markLocalResetCommitted();
    for (const tenantId of this.localResetTenantIds()) {
      if (this.tenantLifecycle.phase(tenantId) !== "open") continue;
      this.tenantLifecycle.close(tenantId);
      this.localResetClosedTenants.push(tenantId);
    }
  }

  /**
   * The organizations a reset closes and drains, from the state this process
   * last read or wrote, never from the file, so closing them does not touch
   * the data folder. The checks before the marker read the state, so the
   * snapshot holds them all.
   */
  private localResetTenantIds(): string[] {
    return (this.lastReadSnapshot?.tenants ?? []).map((tenant) => tenant.id);
  }

  /**
   * A token cache that, once the reset is committed, is neither written nor
   * cleared nor read from disk: the files are written and deleted by path,
   * and the folder at that path may no longer be the one being reset. A
   * Microsoft sign-in refresh that was waiting on the network when the
   * reset started therefore never writes or deletes a cache afterwards (a
   * read that cannot decrypt would otherwise delete the file).
   */
  private heldAfterLocalReset(store: TokenCacheStorage): TokenCacheStorage {
    return {
      read: async () => (this.localResetCommitted ? "" : store.read()),
      write: async (serialized) => {
        if (this.localResetCommitted) {
          throw new LocalResetInProgressError("OpenAdminOS is resetting and restarts in a moment. Nothing was saved.");
        }
        return store.write(serialized);
      },
      ...(store.clear
        ? {
            clear: async () => {
              if (!this.localResetCommitted) await store.clear!();
            },
          }
        : {}),
    };
  }

  /** Set once the reset's marker is written; every state write is refused from then on. */
  private localResetCommitted = false;

  /** Organizations a reset request closed, so a refused request can reopen them. */
  private localResetClosedTenants: string[] = [];

  /**
   * Stops background services and closes the databases before a restart,
   * waiting at most `boundMs` for leased work, the gateway and MCP servers,
   * so the next launch can delete the files.
   */
  async shutdown(boundMs: number): Promise<void> {
    this.machinePool.stop();
    this.machinesService.stop();
    this.llamaRelease.stop();
    this.whatsappWebClientInstance?.dispose();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const tenantIds = this.localResetTenantIds();
      await Promise.race([
        Promise.allSettled([
          this.gatewayService.stop(),
          this.mcpHost.closeAll(),
          // Leased work of every organization (sends, deliveries, runs) settles first.
          ...tenantIds.map((id) => this.tenantLifecycle.drain(id, boundMs)),
        ]),
        new Promise<void>((resolve) => { timer = setTimeout(resolve, boundMs); }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
    // The SQLite databases are not closed: closing checkpoints the
    // write-ahead log and deletes it by path, which could reach a profile
    // restored at the data path meanwhile. The process exits next, which
    // releases the handles without touching any file, and the launch that
    // finishes the reset removes the databases and their side files.
  }

  private agentUpdatesRoot(): string | undefined {
    return this.userDataPath ? join(this.userDataPath, "agent-updates") : undefined;
  }

  private whatsAppWebAuthDir(): string {
    return join(
      this.userDataPath ?? dirname(this.filePath),
      "connectors",
      WHATSAPP_WEB_CONNECTOR_ID,
      "auth",
    );
  }

  private whatsAppWebClient(): WhatsAppWebClientLike {
    if (!this.whatsappWebClientInstance) {
      const authDir = this.whatsAppWebAuthDir();
      this.whatsappWebClientInstance = this.whatsAppWebClientFactory
        ? this.whatsAppWebClientFactory({ authDir })
        : getWhatsAppWebClient({ authDir });
    }
    return this.whatsappWebClientInstance;
  }

  private connectorRuntimeConfig(
    connectorId: string,
    config: Record<string, unknown>,
  ): Record<string, unknown> {
    if (connectorId !== WHATSAPP_WEB_CONNECTOR_ID) return config;
    return {
      ...config,
      authDir: this.whatsAppWebAuthDir(),
    };
  }

  private connectorSecretsFor(connectorId: string): SecretAccessor {
    return (
      this.connectorSecretsForOverride?.(connectorId) ??
      this.connectorSecretStore?.forConnector(connectorId) ??
      noSecrets
    );
  }

  private providerSecretsFor(providerId: ProviderId): SecretAccessor {
    return (
      this.providerSecretsForOverride?.(providerId) ??
      this.providerSecretStore?.forProvider(providerId) ??
      noSecrets
    );
  }

  // The shared pairing token of earlier versions lived in the provider
  // safeStorage vault under a reserved id. It is read once, to keep its
  // hash for the "pair again" refusal, and then removed.
  private gatewaySecrets(): SecretAccessor {
    return (
      this.providerSecretsForOverride?.("__gateway__" as ProviderId) ??
      this.providerSecretStore?.forProvider("__gateway__") ??
      noSecrets
    );
  }

  async getGatewayStatus() {
    return this.gatewayService.getStatus();
  }

  async enableGateway(input: { boundTenantId: string; port?: number }) {
    return this.gatewayService.enable(input);
  }

  async disableGateway() {
    return this.gatewayService.disable();
  }

  async pairGatewayClient(input: { name: string }) {
    return this.gatewayService.pairClient(input);
  }

  async revokeGatewayClient(clientId: string) {
    return this.gatewayService.revokeClient(clientId);
  }

  async setGatewayClientDeviceControl(clientId: string, enabled: boolean) {
    return this.gatewayService.setClientDeviceControl(clientId, enabled);
  }

  private gatewayDeviceControlAllowed(state: PersistedState, origin: DeviceControlOrigin, gatewayTenantId?: string): boolean {
    if (origin.kind === "chat") return true;
    const gateway = gatewayConfigOf(state);
    return gateway.enabled && gatewayTenantId !== undefined && gateway.boundTenantId === gatewayTenantId &&
      gateway.clients.some(client => client.id === origin.clientId && client.tokenHash && client.deviceControl);
  }

  private async stopGatewayDeviceControl(clientId?: string): Promise<void> {
    const matches = (origin: DeviceControlOrigin) => origin.kind === "gateway" && (!clientId || origin.clientId === clientId);
    for (const notice of this.deviceControlInteraction?.permissionNotices() ?? []) {
      if (matches(notice.origin)) this.deviceControlInteraction?.clearPermissionNotice(notice.origin);
    }
    const desktop = this.desktopController;
    if (desktop && matches(desktop.origin)) await desktop.session.stop("gateway-access-changed");
    const portal = this.portalController;
    if (portal && matches(portal.origin)) await portal.stop("organization-changed");
  }

  private async gatewayDeviceTools(tenantId: string, client: GatewayClientIdentity): Promise<GatewayDeviceTool[]> {
    const origin = { kind: "gateway", clientId: client.id, clientName: client.name } as const;
    const provider = { name: client.name, kind: "hosted", destination: `${client.name} (paired client)` } as const;
    const [portal, desktop] = await Promise.all([
      this.portalControlContext(tenantId, origin, provider),
      this.desktopControlContext(origin, provider, tenantId),
    ]);
    const result: GatewayDeviceTool[] = [];
    if (portal) {
      for (const definition of portalToolDefinitions(portal.mode)) {
        const tool = portal.tools.find(candidate => candidate.name.endsWith(`__${definition.name}`));
        if (!tool) continue;
        result.push({
          name: definition.name, description: tool.description, schema: definition.inputSchema,
          call: async (input, signal) => {
            const output = await portal.call(tool.name, input, signal);
            return { content: [
              { type: "text", text: output.content },
              ...(output.awaitingRunIds?.length ? [{
                type: "text" as const, text: JSON.stringify({ awaitingRunIds: output.awaitingRunIds }),
              }] : []),
            ] };
          },
        });
      }
    }
    if (desktop) {
      const tools = desktop.captureTool ? [...desktop.tools, desktop.captureTool] : desktop.tools;
      for (const tool of tools) {
        const name = tool.name.split("__").at(-1) as DesktopTool;
        result.push({
          name, description: tool.description, schema: desktopTools[name],
          call: async (input, signal) => {
            let image: LlmImage | undefined;
            const output = await desktop.call(tool.name, input, signal, undefined, captured => { image = captured; });
            return { content: [
              { type: "text", text: fenceTenantData(output, "third-party:desktop-control") },
              ...(image ? [{ type: "image" as const, data: image.base64, mimeType: image.mimeType }] : []),
            ] };
          },
        });
      }
    }
    return result;
  }

  private requireDeviceControlOrigin(origin: DeviceControlOrigin): void {
    const other = [this.portalController?.origin, this.desktopController?.origin].some(owner => owner &&
      (origin.kind === "gateway" || owner.kind === "gateway") && originKey(origin) !== originKey(owner));
    if (other) throw otherDeviceControlSession();
  }

  async startGatewayIfEnabled(): Promise<void> {
    await this.serialize(async () => this.pruneGatewayRedactionMaps(gatewayConfigOf(await this.read())));
    await this.gatewayService.startIfEnabled();
  }

  private requireMcpCatalogEntry(serverId: string): McpCatalogEntry {
    const entry = this.mcpCatalog.find((candidate) => candidate.id === serverId);
    if (!entry) throw new Error(`MCP server ${serverId} is not in the Marketplace catalog.`);
    return entry;
  }

  /** Refuses a public reference the IT policy file does not allow, before anything is sent. */
  private requireMcpServerAllowed(entry: McpCatalogEntry): void {
    if (!managedPublicReferenceAllowed(this.managedPolicy, entry.id)) {
      throw new ManagedPolicyError(publicReferenceNotAllowedMessage(entry.name));
    }
  }

  /** The catalog, without public references the IT policy file does not allow. */
  private mcpServerSummaries(persisted: PersistedState): McpServerSummary[] {
    const remote: McpServerSummary[] = this.mcpCatalog.filter((entry) => managedPublicReferenceAllowed(this.managedPolicy, entry.id)).map((entry) => {
      const installed = persisted.mcpServers?.[entry.id];
      const missingTools = installed ? missingMcpTools(entry, installed.tools) : [];
      return {
        id: entry.id,
        name: entry.name,
        publisher: entry.publisher,
        url: entry.url,
        host: mcpHost(entry.url),
        description: entry.description,
        pitch: entry.pitch,
        useFor: entry.useFor,
        auth: entry.auth,
        ...(entry.auth === "microsoft-sign-in" && this.adminTenant(persisted) ? { organization: {
          name: organizationForTenant(persisted.organizations ?? [], persisted.activeTenantId)!.name,
          connected: Boolean(installed?.tenantIds?.includes(persisted.activeTenantId!)),
        } } : {}),
        readOnly: entry.readOnly,
        ...(entry.builtin ? { builtIn: true as const } : {}),
        installed: Boolean(installed),
        enabled: installed?.enabled === true,
        ...(installed ? { installedAt: installed.installedAt } : {}),
        ...(installed?.lastConnectedAt ? { lastConnectedAt: installed.lastConnectedAt } : {}),
        tools: (installed?.tools ?? []).filter((tool) => isAllowedTool(entry, tool.name)).map((tool) => ({
          name: tool.name,
          description: tool.description,
          ...(tool.unavailable ? { unavailable: tool.unavailable } : {}),
        })),
        ...(entry.tools ? { offeredTools: [...entry.tools] } : {}),
        ...(entry.operator ? { operator: entry.operator } : {}),
        ...(entry.policy ? { policy: { ...entry.policy } } : {}),
        ...(entry.notes?.length ? { notes: [...entry.notes] } : {}),
        ...(entry.logo ? { logo: entry.logo } : {}),
        ...(missingTools.length > 0 ? { missingTools } : {}),
      };
    });
    const local = LOCAL_MCP_CATALOG.map((entry): McpServerSummary => {
      const mode = effectivePortalMode(entry.id, this.managedPolicy?.values);
      const desktopMode = effectiveDesktopMode(entry.id, this.managedPolicy?.values);
      const matchesDevice = entry.platform === this.deviceControlPlatform;
      const desktopSurface: "available" | "not in this build" = matchesDevice ||
        (entry.id === "windows" && this.deviceControlPlatform !== "darwin") ? "available" : "not in this build";
      const tooOld = matchesDevice && entry.id === "macos" && !this.deviceControlCapture && !macosDesktopSupported(this.macosVersion);
      const desktopUnavailableReason = tooOld ? MACOS_DESKTOP_MINIMUM_REASON
        : !this.deviceControlCapture && !VERIFIED_DESKTOP_CONTROL_PLATFORMS.includes(entry.id)
          ? "Chat desktop control is pending platform verification. Check for an OpenAdminOS update."
          : undefined;
      const allowedPortals = effectivePortals(entry.id, this.managedPolicy?.values);
      const installed = persisted.mcpServers?.[entry.id];
      return {
        ...entry,
        installed: installed !== undefined,
        enabled: installed?.enabled === true,
        installedAt: installed?.installedAt,
        availableOnThisDevice: matchesDevice,
        surfaces: {
          ...entry.surfaces,
          desktop: desktopSurface,
        },
        blockedByIt: mode === "off" && desktopMode === "off",
        ...(desktopSurface === "available" ? {
          desktopMode, ...(desktopUnavailableReason ? { desktopUnavailableReason } : {}),
        } : {}),
        ...(!this.deviceControlCapture && !VERIFIED_DEVICE_CONTROL_PLATFORMS.includes(entry.id)
          ? { portalUnavailableReason: "Chat portal control is pending platform verification. Check for an OpenAdminOS update." } : {}),
        portals: entry.portals.filter((portal) => allowedPortals.some((allowed) => allowed === portal.id)),
        tools: installed && mode !== "off" ? portalToolDefinitions(mode).map(({ name, description }) => ({ name, description })) : [],
      };
    });
    return [...remote, ...local];
  }

  async desktopMcpSetupHelper(): Promise<{ helperPath: string } | { unavailableReason: string }> {
    const platform = desktopPlatform(this.deviceControlPlatform);
    const environment = this.desktopControlEnvironment;
    if (!platform || !environment) {
      return { unavailableReason: "Desktop MCP setup is available on Windows and macOS." };
    }
    if (platform === "macos" && !macosDesktopSupported(this.macosVersion)) {
      return { unavailableReason: MACOS_DESKTOP_MINIMUM_REASON };
    }
    let policy: ManagedPolicyValues | undefined;
    try {
      policy = environment.readPolicy ? await environment.readPolicy() : this.managedPolicy?.values;
    } catch {
      return { unavailableReason: "IT policy could not be checked. Reopen Settings and try again." };
    }
    const devicePolicy = platform === "windows" ? policy?.windowsMcp : policy?.macosMcp;
    if (effectiveDesktopMode(platform, policy) === "off" || devicePolicy?.blockedApps?.length) {
      return { unavailableReason: "IT policy restricts standalone desktop MCP setup on this device." };
    }
    const helperPath = desktopHelperPath({ ...environment, platform: this.deviceControlPlatform });
    if (platform === "macos" && helperPath.split(sep).includes("AppTranslocation")) {
      return { unavailableReason: "Move OpenAdminOS to Applications, then reopen it and try again." };
    }
    if (!existsSync(helperPath)) {
      return { unavailableReason: "The bundled desktop helper is missing. Install an OpenAdminOS build that includes it." };
    }
    return { helperPath };
  }

  private permittedDesktop(persisted: PersistedState, policy = this.managedPolicy?.values) {
    if (this.deviceControlQuitting) return undefined;
    const platform = desktopPlatform(this.deviceControlPlatform);
    if (!platform) return;
    const install = persisted.mcpServers?.[platform];
    const environment = this.desktopControlEnvironment;
    const activeTenant = persisted.tenants.find(tenant => tenant.id === persisted.activeTenantId);
    return eligibleDesktopMode({
      platform: this.deviceControlPlatform, installed: install !== undefined, enabled: install?.enabled === true,
      macosVersion: this.deviceControlCapture ? "14.0" : this.macosVersion,
      helperExists: !!environment && existsSync(desktopHelperPath({ ...environment, platform: this.deviceControlPlatform })),
      pilot: Boolean(activeTenant && isLegacySampleTenant(activeTenant)), policy,
      capture: this.deviceControlCapture,
    });
  }

  private async desktopChatConfiguration() {
    const interaction = this.deviceControlInteraction;
    const environment = this.desktopControlEnvironment;
    const appDataDir = this.userDataPath;
    if (!interaction || !environment || !appDataDir || this.deviceControlCapture) return;
    const state = await this.read();
    if (!this.permittedDesktop(state)) return;
    const platform = desktopPlatform(this.deviceControlPlatform);
    if (!platform) return;
    const readPolicy = async () => environment.readPolicy ? await environment.readPolicy() : this.managedPolicy?.values;
    const policy = await readPolicy().catch((): ManagedPolicyValues => ({
      windowsMcp: { desktop: "off" }, macosMcp: { desktop: "off" },
    }));
    const mode = this.permittedDesktop(state, policy ?? {});
    if (mode) return { state, interaction, environment, appDataDir, readPolicy, policy, mode, platform };
  }

  private async desktopControlContext(
    origin: DeviceControlOrigin, provider: DeviceControlApproval["provider"], gatewayTenantId?: string,
  ): Promise<DesktopChatContext | undefined> {
    const configuration = await this.desktopChatConfiguration();
    if (!configuration) return;
    const { state, interaction, environment, appDataDir, readPolicy, policy, mode, platform } = configuration;
    if (!this.gatewayDeviceControlAllowed(state, origin, gatewayTenantId)) return;
    const blocked = (values: ManagedPolicyValues | undefined) =>
      (platform === "macos" ? values?.macosMcp : values?.windowsMcp)?.blockedApps ?? [];
    const blockedApps = blocked(policy);
    const policyKey = (values: ManagedPolicyValues | undefined) =>
      JSON.stringify([effectiveDesktopMode(platform, values), blocked(values), permitsDesktopCapture(provider, values, platform)]);
    const expectedPolicy = policyKey(policy);
    const tenantId = state.activeTenantId;
    const key = JSON.stringify([tenantId, originKey(origin), provider, expectedPolicy]);
    const definitions = desktopToolDefinitions(mode, permitsDesktopCapture(provider, policy, platform), platform,
      provider.kind === "local" && origin.kind === "chat");
    const tools = definitions.filter(tool => !isDesktopCaptureTool(tool.name));
    const captureTool = definitions.find(tool => isDesktopCaptureTool(tool.name));
    const eligible = (latest = this.lastReadSnapshot) =>
      latest?.activeTenantId === tenantId && latest !== undefined && this.gatewayDeviceControlAllowed(latest, origin, gatewayTenantId) && this.permittedDesktop(latest, policy ?? {}) === mode;
    const prefix = `mcp__${platform}__`;
    return {
      mode, tools, captureTool, platform,
      call: async (tool, params, signal, waiting, attach) => {
        if (!tool.startsWith(prefix)) throw new DeviceControlRefusal("unknown-tool", "Choose a desktop tool listed in Chat.");
        signal?.throwIfAborted();
        if (!eligible(await this.read())) throw new DeviceControlRefusal("policy-changed", "Desktop control access changed. Check the Marketplace install and IT policy before trying again.");
        while (this.portalController || (this.desktopController && this.desktopController.key !== key)) {
          this.requireDeviceControlOrigin(origin);
          if (this.portalController) await this.portalController.stop();
          else await this.desktopController?.session.stop("replaced");
          signal?.throwIfAborted();
        }
        if (!eligible()) throw new DeviceControlRefusal("policy-changed", "Desktop control access changed. Check the Marketplace install and IT policy before trying again.");
        let session = this.desktopController?.session;
        if (!session) {
          const created = new DesktopControlSession({
            mode, platform, interaction, appDataDir, provider, origin, eligible, captureAllowed: Boolean(captureTool),
            isAppFocused: environment.isAppFocused,
            verifyPolicy: async () => policyKey(await readPolicy()) === expectedPolicy,
            startHelper: () => DesktopMcpHelperClient.start({
              ...environment, platform: this.deviceControlPlatform, blockedApps,
            }),
            audit: event => this.recordAuditDurably([gatewayAudit(event, origin, gatewayTenantId)]),
            onStopped: () => { if (this.desktopController?.session === created) this.desktopController = undefined; },
          });
          session = created;
          this.desktopController = { key, origin, eligible, session };
        }
        const ownedSession = session;
        const abort = () => { void ownedSession.stop(origin.kind === "chat" ? "chat-cancelled" : "gateway-cancelled").catch(error => console.error("[device-control] Desktop stop failed", error)); };
        signal?.addEventListener("abort", abort, { once: true });
        try {
          return await session.call(tool.slice(prefix.length), params, waiting, attach);
        } finally {
          signal?.removeEventListener("abort", abort);
        }
      },
    };
  }

  setDeviceControlCapturePlatform(platform: "win32" | "darwin"): void {
    if (!this.deviceControlCapture) throw new Error("The capture platform can only be set in screenshot mode.");
    this.deviceControlPlatform = platform;
  }

  seedDeviceControlCaptureConversation(content: string, tenantId: string): string {
    if (!this.deviceControlCapture) throw new Error("Chat fixtures can only be seeded in screenshot mode.");
    const store = this.requireIntelligenceStore();
    const id = `chat_${randomUUID()}`;
    const now = this.clock().toISOString();
    store.createConversation({ id, title: content, tenantId, now });
    store.insertMessage({
      id: `msg_${randomUUID()}`, conversationId: id, role: "user", content, status: "completed", createdAt: now,
    });
    return id;
  }

  recordDeviceControlConfirmation(entry: ConfirmationAudit): void {
    const event: AuditLogEventSeed = {
      id: randomUUID(), timestamp: this.clock().toISOString(), source: "device-control",
      type: entry.outcome === "refused" ? "device-control.decision-refused" : "device-control.decision",
      details: entry.outcome === "refused"
        ? { outcome: entry.outcome, reason: entry.reason }
        : { outcome: entry.outcome, requestId: entry.requestId, kind: entry.kind, decisionSource: entry.decisionSource },
    };
    this.recordAuditDurably([entry.outcome === "refused" ? event : gatewayAudit(event, entry.origin)]);
  }

  async recheckDeviceControlPermissions(id: string): Promise<void> {
    const interaction = this.deviceControlInteraction;
    if (!interaction) throw new Error("Open Chat in the main window to check device control permissions.");
    await interaction.recheckPermissions(id, async () => {
      const configuration = await this.desktopChatConfiguration();
      if (configuration?.platform !== "macos") {
        throw new DeviceControlRefusal("desktop-unavailable", "macOS MCP desktop control is unavailable. Check the Marketplace install and IT policy, then try again.");
      }
      const helper = await DesktopMcpHelperClient.start({
        ...configuration.environment, platform: "darwin", blockedApps: configuration.policy?.macosMcp?.blockedApps ?? [],
      });
      try {
        return await helper.recheckPermissions();
      } finally {
        await helper.stop();
      }
    }, result => {
      try {
        const { origin, ...details } = result;
        this.recordAuditDurably([gatewayAudit({
          id: randomUUID(), timestamp: this.clock().toISOString(), source: "device-control",
          type: "device-control.permission-recheck",
          details: { mcpId: "macos", scope: "This device", surface: "desktop", ...details },
        }, origin)]);
      } catch {
        throw new DeviceControlRefusal("audit", "The permission check could not be saved to the audit log. Check app data folder permissions and free space, then try again.");
      }
    });
  }

  stopDeviceControlForQuit(): Promise<void> | undefined {
    this.deviceControlQuitting = true;
    return this.desktopController?.session.stop("app-quit") ?? this.portalController?.stop("app-quit");
  }

  private permittedPortal(persisted: PersistedState, tenantId?: string) {
    if (this.deviceControlQuitting) return;
    const entry = LOCAL_MCP_CATALOG.find((local) => local.platform === this.deviceControlPlatform);
    if (!entry || !tenantId || persisted.activeTenantId !== tenantId) return;
    const tenant = persisted.tenants.find((candidate) => candidate.id === tenantId);
    const organization = organizationForTenant(persisted.organizations ?? [], tenantId);
    if (!tenant || organization?.connections.microsoft365?.tenantId !== tenantId) return;
    const install = persisted.mcpServers?.[entry.id];
    const mode = eligiblePortalMode({
      installed: install !== undefined, enabled: install?.enabled === true,
      organizationConnected: this.tenantLifecycle.isWritable(tenantId), pilot: isLegacySampleTenant(tenant),
      platform: entry.id, policy: this.managedPolicy?.values,
    });
    if (mode) return { entry, organization, mode };
  }

  private async portalControlContext(
    tenantId: string, origin: DeviceControlOrigin, provider: DeviceControlApproval["provider"],
  ): Promise<PortalChatContext | undefined> {
    const interaction = this.deviceControlInteraction;
    if (!interaction || !this.userDataPath || this.deviceControlCapture) return;
    const appDataDir = this.userDataPath;
    const state = await this.read();
    if (!this.gatewayDeviceControlAllowed(state, origin, tenantId)) return;
    const eligibility = this.permittedPortal(state, tenantId);
    if (!eligibility || !VERIFIED_DEVICE_CONTROL_PLATFORMS.includes(eligibility.entry.id)) return;
    const { entry, organization, mode } = eligibility;
    const mcp = { id: entry.id, name: entry.name };
    const tools = portalToolDefinitions(mode).map(({ name, description, inputSchema }) => ({
      name: mcpChatToolName(entry.id, name), description, inputSchema: z.toJSONSchema(inputSchema, { io: "input" }),
    }));
    const key = JSON.stringify([organization.id, originKey(origin), provider]);
    let owner: typeof this.portalController;
    let core: ReturnType<typeof createDeviceControl> | undefined;
    let requestId: string | undefined;
    let stopping: Promise<void> | undefined;
    let active: Extract<ActiveDeviceControlSession, { surface: "portal" }> | undefined;
    const pendingRegistrations = new Set<Promise<unknown>>();
    const eligible = (latest: PersistedState) => {
      const current = this.permittedPortal(latest, tenantId);
      return current?.organization.id === organization.id && current.mode === mode &&
        this.gatewayDeviceControlAllowed(latest, origin, tenantId);
    };
    const stillEligible = () => !stopping && this.portalController === owner &&
      this.lastReadSnapshot !== undefined && eligible(this.lastReadSnapshot);
    const stop: NonNullable<typeof owner>["stop"] = (reason) => {
      stopping ??= Promise.resolve().then(async () => {
        if (requestId) interaction.clearSession(requestId);
        await core?.stop(reason);
      }).finally(() => {
        if (this.portalController === owner) this.portalController = undefined;
      });
      return stopping;
    };
    const controller = () => createDeviceControl({
      platform: entry.id, appDataDir, confirmAllInput: origin.kind === "gateway", policy: this.managedPolicy?.values,
      activeOrganization: () => stillEligible() ? { id: organization.id, tenantId, verifiedDomains: [] } : undefined,
      audit: (event) => this.recordAuditDurably([gatewayAudit(event, origin, tenantId)]),
      runs: {
        park: async (proposal, signal) => {
          const registration = this.runService.portalRuns.park(origin.kind === "gateway"
            ? { ...proposal, initiator: "gateway", clientId: origin.clientId, clientName: origin.clientName }
            : proposal, signal);
          pendingRegistrations.add(registration);
          try {
            return await registration;
          } finally {
            pendingRegistrations.delete(registration);
          }
        },
      },
      approveSession: async (request) => {
        requestId = request.sessionId;
        if (!stillEligible()) return false;
        return interaction.approve({
          sessionId: request.sessionId, mcp, surface: "portal",
          target: { kind: "portal", id: request.portal, name: PORTAL_NAMES[request.portal] },
          portal: { id: request.portal, name: PORTAL_NAMES[request.portal] },
          mode, organization: { id: organization.id, name: organization.name }, provider, ...originFields(origin),
        });
      },
      confirmClick: ({ sessionId: _sessionId, portal, ...preview }) => {
        if (!active || !stillEligible()) return false;
        return interaction.confirm({ ...preview, session: active, ...originFields(origin), portal: { id: portal, name: PORTAL_NAMES[portal] } });
      },
      onSessionChanged: (session) => {
        if (session.hasStopped) {
          interaction.clearSession(session.id);
          active = undefined;
          if (this.portalController === owner && origin.kind === "gateway") {
            void stop().catch(error => console.error("[device-control] Portal stop failed", error));
          }
          return;
        }
        active = {
          id: session.id, mcp, mode, surface: "portal",
          target: { kind: "portal", id: session.portal, name: PORTAL_NAMES[session.portal] }, organization: { id: organization.id, name: organization.name }, ...originFields(origin),
          portal: { id: session.portal, name: PORTAL_NAMES[session.portal] }, startedAt: session.startedAt,
        };
        interaction.setSession(active, reason => stop(reason ?? "stopped-by-admin"), session.windowBounds);
      },
    });
    const run = async (tool: string, params: unknown, signal?: AbortSignal): ReturnType<PortalChatContext["call"]> => {
      signal?.throwIfAborted();
      this.requireDeviceControlOrigin(origin);
      while (this.desktopController || (this.portalController && this.portalController !== owner)) {
        this.requireDeviceControlOrigin(origin);
        if (this.portalController?.key === key) return this.portalController.run(tool, params, signal);
        if (tool !== "portal_open") throw new DeviceControlRefusal("no-session", "Open and allow a portal in this Chat first.");
        if (this.desktopController) await this.desktopController.session.stop("replaced");
        else await this.portalController?.stop();
        signal?.throwIfAborted();
      }
      if (stopping || this.deviceControlQuitting) {
        throw new DeviceControlRefusal("session-ended", "The portal session ended. Ask Chat to open the portal again.");
      }
      const opening = !core || this.portalController !== owner;
      if (opening) {
        core = controller();
        owner = { key, origin, eligible, stop, run };
        this.portalController = owner;
      }
      signal?.throwIfAborted();
      const abort = () => { void stop().catch((error: unknown) => console.error("[device-control] Portal stop failed", error)); };
      signal?.addEventListener("abort", abort, { once: true });
      try {
        const content = await core!.callTool(tool, params);
        await Promise.allSettled([...pendingRegistrations]);
        const snapshot = await this.read();
        if (stopping && origin.kind === "gateway") {
          throw new DeviceControlRefusal("session-ended", "The portal session ended. Ask the client to try again.");
        }
        if (!stillEligible()) throw new DeviceControlRefusal("organization", "Portal access changed. Re-open the portal from the active organization.");
        const awaitingRunIds = active ? snapshot.runs.filter((candidate) =>
          candidate.deviceControl?.sessionId === active?.id && candidate.status === "awaiting-confirmation").map(({ id }) => id) : [];
        return { content, ...(awaitingRunIds.length ? { awaitingRunIds } : {}) };
      } catch (error) {
        if (opening && !active && origin.kind === "gateway") await stop();
        throw error;
      } finally {
        signal?.removeEventListener("abort", abort);
      }
    };
    return {
      mode, tools,
      call: (tool, params, signal) => run(tool.slice(`mcp__${entry.id}__`.length), params, signal),
    };
  }

  async getDeviceControlIntroSeen(): Promise<boolean> {
    return (await this.read()).deviceControlIntroSeen === true;
  }

  async setDeviceControlIntroSeen(): Promise<void> {
    await this.serialize(async () => {
      const current = await this.read();
      if (!current.deviceControlIntroSeen) await this.write({ ...current, deviceControlIntroSeen: true });
    });
  }

  private requireLocalMcpAllowed(entry: LocalMcpCatalogEntry): void {
    if (entry.platform !== this.deviceControlPlatform) {
      const os = entry.platform === "win32" ? "Windows" : "macOS";
      throw new Error(`${entry.name} runs on ${os}. Install it from the Marketplace on a ${os} device.`);
    }
    if (effectivePortalMode(entry.id, this.managedPolicy?.values) === "off" &&
        effectiveDesktopMode(entry.id, this.managedPolicy?.values) === "off") {
      throw new ManagedPolicyError(`${entry.name} portal control is blocked by IT. Ask IT to enable it.`);
    }
  }

  private async connectLocalMcp(entry: LocalMcpCatalogEntry, requireInstalled: boolean, acknowledged: boolean): Promise<McpServerSummary[]> {
    this.requireLocalMcpAllowed(entry);
    await this.serialize(async () => {
      const current = await this.read();
      if (current.mcpServers?.[entry.id]) return;
      if (requireInstalled) throw new Error(`${entry.name} is not installed. Install it from the Marketplace first.`);
      if (!acknowledged) throw new Error("Review and acknowledge portal control in the Marketplace, then install again.");
      await this.write({
        ...current,
        mcpServers: {
          ...current.mcpServers,
          [entry.id]: { enabled: true, installedAt: this.clock().toISOString(), tools: [] },
        },
      });
    });
    this.emitStateChanged("mcp-servers-changed");
    return this.listMcpServers();
  }

  async listMcpServers(): Promise<McpServerSummary[]> {
    return this.mcpServerSummaries(await this.read());
  }

  /**
   * Connects, lists tools live and records the install. A failed connect
   * throws the host's designed message and records nothing.
   */
  async installMcpServer(serverId: string, acknowledged = false): Promise<McpServerSummary[]> {
    const local = LOCAL_MCP_CATALOG.find((entry) => entry.id === serverId);
    return local ? this.connectLocalMcp(local, false, acknowledged) : this.connectMcpServer(serverId, false);
  }

  /** Reconnects an installed server and refreshes its tool list. */
  private async recordMcpListing(serverId: string, tools: McpToolInfo[]): Promise<void> {
    const changed = await this.serialize(async () => {
      const current = await this.read();
      const existing = current.mcpServers?.[serverId];
      // Only an installed server is refreshed; a listing never installs one.
      if (!existing || JSON.stringify(existing.tools) === JSON.stringify(tools)) return false;
      await this.write({
        ...current,
        mcpServers: { ...(current.mcpServers ?? {}), [serverId]: { ...existing, lastConnectedAt: this.clock().toISOString(), tools } },
      });
      return true;
    });
    if (changed) this.emitStateChanged("mcp-servers-changed");
  }

  async checkMcpServer(serverId: string): Promise<McpServerSummary[]> {
    const local = LOCAL_MCP_CATALOG.find((entry) => entry.id === serverId);
    return local ? this.connectLocalMcp(local, true, false) : this.connectMcpServer(serverId, true);
  }

  private async connectMcpServer(serverId: string, requireInstalled: boolean): Promise<McpServerSummary[]> {
    const entry = this.requireMcpCatalogEntry(serverId);
    this.requireMcpServerAllowed(entry);
    // Captured before the installed check: an uninstall between that read and here would otherwise go unnoticed.
    const uninstalls = this.mcpUninstalls.get(serverId) ?? 0;
    const initial = await this.read();
    if (requireInstalled && !initial.mcpServers?.[serverId]) {
      throw new Error(`${entry.name} is not installed. Install it from the Marketplace first.`);
    }
    const tenant = entry.auth === "microsoft-sign-in" ? this.adminTenant(initial) : undefined;
    if (entry.auth === "microsoft-sign-in" && !tenant) {
      throw new Error("Connect a Microsoft 365 tenant for the active organization in Connections, then try again.");
    }
    const endpoint = tenant ? this.adminEndpoint(entry, tenant) : undefined;
    if (tenant && endpoint) {
      // Only a Marketplace action can prompt. Even a reused transport always acquires silently.
      try {
        await this.createTenantSessionForRecord(tenant, endpoint.signal).acquireTokenForScopes(this.adminScopes());
      } catch (error) {
        endpoint.assertActive();
        throw await this.signInFailure(error, tenant.appRegistration);
      }
      endpoint.assertActive();
    }
    const connected = await this.mcpHost.connect(endpoint ?? entry);
    const now = this.clock().toISOString();
    const written = await this.serialize(async () => {
      // An uninstall while this connected wins: writing now would install the server again.
      if ((this.mcpUninstalls.get(serverId) ?? 0) !== uninstalls) return false;
      const current = await this.read();
      const existing = current.mcpServers?.[serverId];
      endpoint?.assertActive();
      // A check refreshes an installed server and never installs one that is gone.
      if (requireInstalled && !existing) return false;
      await this.write({
        ...current,
        mcpServers: {
          ...(current.mcpServers ?? {}),
          [serverId]: {
            enabled: existing ? existing.enabled : true,
            installedAt: existing?.installedAt ?? now,
            lastConnectedAt: now,
            tools: connected.tools,
            ...(tenant ? { tenantIds: [...new Set([...(existing?.tenantIds ?? []), tenant.id])] } : {}),
          },
        },
      });
      return true;
    });
    if (!written) {
      await this.mcpHost.disconnect(serverId);
      throw new Error(requireInstalled
        ? `${entry.name} was uninstalled while its connection was checked. Its tool list was not saved.`
        : `${entry.name} was uninstalled while it connected. Nothing was installed.`);
    }
    this.emitStateChanged("mcp-servers-changed");
    return this.listMcpServers();
  }

  async uninstallMcpServer(serverId: string): Promise<McpServerSummary[]> {
    const local = LOCAL_MCP_CATALOG.find((entry) => entry.id === serverId);
    if (!local) this.requireMcpCatalogEntry(serverId);
    await this.serialize(async () => {
      this.mcpUninstalls.set(serverId, (this.mcpUninstalls.get(serverId) ?? 0) + 1);
      const current = await this.read();
      if (current.mcpServers?.[serverId]) {
        const { [serverId]: _removed, ...rest } = current.mcpServers;
        const next: PersistedState = { ...current, mcpServers: rest };
        if (Object.keys(rest).length === 0) delete next.mcpServers;
        await this.write(next);
      }
      // Answers already running lose the server's tools before anything else can call them.
      if (!local) await this.mcpHost.revoke(serverId, "uninstalled");
    });
    this.emitStateChanged("mcp-servers-changed");
    return this.listMcpServers();
  }

  async setMcpServerEnabled(serverId: string, enabled: boolean): Promise<McpServerSummary[]> {
    const local = LOCAL_MCP_CATALOG.find((entry) => entry.id === serverId);
    const remote = local ? undefined : this.requireMcpCatalogEntry(serverId);
    if (enabled && local) this.requireLocalMcpAllowed(local);
    if (enabled && remote) this.requireMcpServerAllowed(remote);
    const name = local?.name ?? remote?.name;
    await this.serialize(async () => {
      const current = await this.read();
      const existing = current.mcpServers?.[serverId];
      if (!existing) throw new Error(`${name} is not installed. Install it from the Marketplace first.`);
      await this.write({ ...current, mcpServers: { ...current.mcpServers, [serverId]: { ...existing, enabled } } });
      if (!enabled && !local) await this.mcpHost.revoke(serverId, "disabled");
    });
    this.emitStateChanged("mcp-servers-changed");
    return this.listMcpServers();
  }

  /**
   * Splashtop changes and connections are made in the active organization
   * only, as plans are confirmed there; another organization's connection
   * is never touched from a view of this one.
   */
  private requireActiveOrganization(persisted: PersistedState, organizationId: string): void {
    const active = organizationForTenant(persisted.organizations ?? [], persisted.activeTenantId);
    if (!active || active.id !== organizationId) {
      throw new OrganizationBoundaryError("This works only in the active organization. Switch to it, then try again.");
    }
  }

  listSophosTargets(organizationId: string, search: string) {
    return this.localResetGatedWork(async () => {
      const state = await this.read();
      const record = organizationForTenant(state.organizations ?? [], state.activeTenantId)?.connections.sophos;
      if (!record) throw new Error("Connect Sophos Central for this organization in Connections.");
      this.sophos.requireBinding(state, organizationId, record.connectionId);
      return this.sophos.check(organizationId, record.connectionId, async () => {
        const { api } = await this.sophos.binding(state, organizationId);
        return listSophosTargets(api, record, search);
      });
    });
  }

  prepareSophosChange(input: PrepareSophosChangeInput) {
    return this.localResetGatedWork(async () => {
      const state = await this.read();
      const tenantId = state.activeTenantId;
      if (!tenantId) throw new OrganizationBoundaryError("Select the organization before preparing a Sophos Central change.");
      const record = organizationForTenant(state.organizations ?? [], tenantId)?.connections.sophos;
      if (!record) throw new Error("Connect Sophos Central for this organization in Connections.");
      this.sophos.requireBinding(state, input.organizationId, record.connectionId);
      const plan = await this.sophos.check(input.organizationId, record.connectionId, async () => {
        const { api } = await this.sophos.binding(state, input.organizationId);
        return prepareSophosPlan(api, record, input);
      });
      return this.runService.startSophosChangeRun(tenantId, {
        organizationId: input.organizationId,
        connectionId: record.connectionId,
        host: record.host,
        kind: input.kind,
        ...(input.kind !== "scan" && typeof input.comment === "string" ? { comment: input.comment.trim() } : {}),
      }, plan, (current) => this.sophos.requireBinding(current, input.organizationId, record.connectionId));
    });
  }

  private applySophosAction(run: RunRecord, action: import("@openadminos/agent-sdk").WriteAction, signal: AbortSignal) {
    return this.localResetGatedWork(async () => {
      signal.throwIfAborted();
      const plan = run.sophos;
      const state = await this.read();
      if (!plan || run.tenantId !== state.activeTenantId || action.kind !== "sophos-write" || !isSophosId(action.id)) {
        throw new Error("Open the plan in its organization and prepare the Sophos Central change again.");
      }
      if (plan.kind !== "isolate" && plan.kind !== "release" && plan.kind !== "scan") {
        throw new Error("Prepare a new Sophos Central plan in Connections.");
      }
      const { api, record } = await this.sophos.binding(state, plan.organizationId);
      if (record.connectionId !== plan.connectionId || record.host !== plan.host) {
        throw new Error("The Sophos Central connection changed. Prepare the plan again in Connections.");
      }
      const before = action.metadata?.before as { isolation?: unknown } | undefined;
      await this.sophos.check(plan.organizationId, record.connectionId, async () => {
        await recheckSophosTarget(api, record, plan.kind, action.id, before?.isolation, signal);
        await this.serialize(async () => this.sophos.requireBinding(await this.read(), plan.organizationId, record.connectionId));
        signal.throwIfAborted();
        const result = await api.change(record, plan.kind, [action.id], plan.comment, signal);
        verifySophosAcceptance(result, plan.kind, action.id);
      }, false);
    });
  }

  connectSophos(input: ConnectSophosInput) {
    return this.localResetGatedWork(() => this.sophos.connect(input));
  }

  testSophos(organizationId: string) {
    return this.localResetGatedWork(() => this.sophos.test(organizationId));
  }

  disconnectSophos(organizationId: string) {
    return this.localResetGatedWork(() => this.sophos.disconnect(organizationId));
  }

  async connectSplashtop(input: ConnectSplashtopInput): Promise<SplashtopConnectionSummary> {
    return this.localResetGatedWork(async () => {
      this.requireActiveOrganization(await this.read(), input.organizationId);
      return this.splashtop.connect(input);
    });
  }

  async testSplashtop(organizationId: string): Promise<SplashtopConnectionSummary> {
    return this.localResetGatedWork(() => this.splashtop.test(organizationId));
  }

  async rotateSplashtopToken(input: RotateSplashtopTokenInput): Promise<SplashtopConnectionSummary> {
    return this.localResetGatedWork(async () => {
      this.requireActiveOrganization(await this.read(), input.organizationId);
      return this.splashtop.rotate(input);
    });
  }

  /**
   * Disconnect stops the organization's Splashtop changes that are
   * applying, and waits for them, before the token is deleted. While it
   * runs, no new apply can pick up the token.
   */
  async disconnectSplashtop(organizationId: string): Promise<void> {
    return this.localResetGatedWork(() => this.disconnectSplashtopNow(organizationId));
  }

  private async disconnectSplashtopNow(organizationId: string): Promise<void> {
    this.splashtopDisconnecting.set(organizationId, (this.splashtopDisconnecting.get(organizationId) ?? 0) + 1);
    try {
      await this.runService.stopVendorApplies(
        "splashtop-change",
        organizationId,
        "Splashtop was disconnected while this plan applied. Nothing more was sent.",
      );
      await this.splashtop.disconnect(organizationId);
    } finally {
      const left = (this.splashtopDisconnecting.get(organizationId) ?? 1) - 1;
      if (left > 0) this.splashtopDisconnecting.set(organizationId, left);
      else this.splashtopDisconnecting.delete(organizationId);
    }
  }

  async listSplashtopChangeTargets(organizationId: string, kind: SplashtopChangeKind): Promise<SplashtopChangeTarget[]> {
    const persisted = await this.read();
    this.requireActiveOrganization(persisted, organizationId);
    if (!isSplashtopChangeKind(kind)) throw new Error("Choose a change: reboot, delete or rename computers, disable users, or end sessions.");
    const binding = await this.splashtop.binding(persisted, organizationId);
    return listSplashtopChangeTargets({ api: binding.api, teamId: binding.record.teamId }, kind);
  }

  /**
   * Builds a Splashtop change plan from targets read again now and parks
   * it at the typed confirmation gate. Nothing is applied here.
   */
  async prepareSplashtopChange(input: PrepareSplashtopChangeInput): Promise<RunRecord> {
    // Before any Splashtop read, and again before the plan is saved.
    if (this.localResetStarted) throw new LocalResetInProgressError();
    const persisted = await this.read();
    this.requireActiveOrganization(persisted, input.organizationId);
    const request = validateSplashtopChangeRequest(input);
    const binding = await this.splashtop.binding(persisted, input.organizationId);
    const tenantId = binding.organization.connections.microsoft365?.tenantId;
    if (!tenantId) throw new OrganizationBoundaryError("This organization has no Microsoft 365 connection, so its runs cannot be recorded yet.");
    const plan = await buildSplashtopChangePlan(
      { api: binding.api, teamId: binding.record.teamId, teamLabel: SplashtopService.teamLabel(binding) },
      request,
    );
    if (this.localResetStarted) throw new LocalResetInProgressError();
    return this.runService.startSplashtopChangeRun({
      tenantId,
      organizationId: binding.organization.id,
      kind: request.kind,
      region: binding.record.region,
      connectedAt: binding.record.connectedAt,
      plan,
    });
  }

  /**
   * The connection a confirmed Splashtop run applies through: its own
   * organization, which must still hold the run's tenant, the same team
   * and the same region. Every action is checked against the requests the
   * host plans before it is sent.
   */
  private async splashtopForRun(run: RunRecord): Promise<SplashtopRunClient> {
    if (run.origin !== "splashtop-change" || !run.splashtop || !run.tenantId) {
      throw new Error("This run is not a Splashtop change. Nothing was sent.");
    }
    if (this.splashtopDisconnecting.has(run.splashtop.organizationId)) {
      throw new Error("Splashtop is being disconnected for this organization. Nothing was sent.");
    }
    const persisted = await this.read();
    const binding = await this.splashtop.binding(persisted, run.splashtop.organizationId);
    if (binding.organization.connections.microsoft365?.tenantId !== run.tenantId) {
      throw new OrganizationBoundaryError("This plan belongs to another organization than the Splashtop connection. Nothing was sent.");
    }
    if (binding.record.region !== run.splashtop.region) {
      throw new Error("Splashtop was connected again in another region after this plan was prepared. Nothing was sent; prepare the change again.");
    }
    // Binds every action, also end-session ones whose path names no team,
    // to the connection the plan was read through. A reconnect, to the
    // same team or another one in the same region, is refused.
    if (!run.splashtop.connectedAt || binding.record.connectedAt !== run.splashtop.connectedAt) {
      throw new Error("Splashtop was connected again after this plan was prepared. Nothing was sent; prepare the change again.");
    }
    const teamId = binding.record.teamId;
    return {
      teamId,
      apply: async (action, signal) => {
        if (!isPlannedSplashtopRequest(action, teamId)) {
          throw new SplashtopApiError("refused", "This action is not a Splashtop change OpenAdminOS plans for this team. Nothing was sent.", { sent: false });
        }
        const request = action.request!;
        await binding.api.request({
          method: request.method,
          path: request.path,
          ...(request.body !== undefined ? { body: request.body } : {}),
          signal,
        });
      },
    };
  }

  /**
   * The Splashtop read tools for one Chat answer, for the organization
   * that holds this tenant. Every call checks again that the connection
   * and its token are the ones the answer started with.
   */
  private async sophosChatContext(tenant: TenantRecord): Promise<SophosChatContext | undefined> {
    const state = await this.read();
    const organization = organizationForTenant(state.organizations ?? [], tenant.id);
    const started = organization?.connections.sophos;
    if (!organization || !started || !isSophosRegionHost(started.host) || state.activeTenantId !== tenant.id) return undefined;
    return {
      host: started.host,
      read: async (tool, params, signal) => this.localResetGatedWork(async () => {
        const currentState = await this.read();
        this.sophos.requireBinding(currentState, organization.id, started.connectionId);
        return this.sophos.check(organization.id, started.connectionId, async () => {
          const current = await this.sophos.binding(currentState, organization.id);
          signal?.throwIfAborted();
          return readSophos(current.api, current.record, tool, params, signal);
        });
      }),
    };
  }

  private async splashtopChatContext(tenant: TenantRecord): Promise<SplashtopChatContext | undefined> {
    const started = await this.splashtop.bindingForTenant(await this.read(), tenant.id);
    if (!started) return undefined;
    const tools = SPLASHTOP_SERVICE.parts
      .filter((part) => splashtopPartOn(part, started.record.tokenScopes))
      .flatMap((part) => part.tools);
    return {
      organizationName: started.organization.name,
      host: started.api.host,
      tools,
      read: async (tool, params, signal) => {
        const current = await this.splashtop.bindingForTenant(await this.read(), tenant.id).catch(() => undefined);
        if (!current || current.organization.id !== started.organization.id || current.record.tokenSetAt !== started.record.tokenSetAt) {
          throw new SplashtopApiError("refused", "Splashtop was disconnected, or its token changed, during this answer. Nothing was sent.", { sent: false });
        }
        return runSplashtopRead({ api: current.api, teamId: current.record.teamId, ...(signal ? { signal } : {}), now: () => this.clock() }, tool, params);
      },
    };
  }

  private adminTenant(state: PersistedState): TenantRecord | undefined {
    const tenant = state.tenants.find(t => t.id === state.activeTenantId);
    if (!tenant?.homeAccountId || isLegacySampleTenant(tenant) || !this.tenantLifecycle.isWritable(tenant.id)) return;
    if (organizationForTenant(state.organizations ?? [], tenant.id)?.connections.microsoft365?.tenantId === tenant.id) return tenant;
  }

  private adminScopes(): string[] {
    return ["MCP.Server.Access", "User.Read"].map(scope => `${MICROSOFT_ADMIN_URL}/${scope}`);
  }

  private adminEndpoint(entry: McpCatalogEntry, tenant: TenantRecord) {
    const signal = AbortSignal.any([this.adminContext.signal, this.tenantLifecycle.signal(tenant.id)]);
    const assertActive = () => {
      const current = this.lastReadSnapshot && this.adminTenant(this.lastReadSnapshot);
      if (signal.aborted || current?.id !== tenant.id || current.homeAccountId !== tenant.homeAccountId || current.connectionId !== tenant.connectionId) {
        throw new McpHostError("revoked", "The Microsoft connection changed. Check the active organization and try again.", false);
      }
    };
    return {
      ...entry, partition: tenant.id, signal, assertActive,
      token: async () => {
        assertActive();
        try {
          const result = await acquireTokenSilent({
            client: this.msalClientForTenant(tenant), account: connectedAccountOf(tenant),
            authority: tenant.appRegistration?.authority, scopes: this.adminScopes(), signal,
          });
          return result.accessToken;
        } catch (error) {
          assertActive();
          if (!isInteractionRequired(error)) {
            const failure = await this.signInFailure(error, tenant.appRegistration);
            throw new McpHostError("server-error", failure.message, false);
          }
          throw new McpHostError("server-error", "Microsoft sign-in or consent is required. Open Marketplace > Check connection for Microsoft MCP Server for IT Admins.", false);
        }
      },
    } satisfies McpEndpoint;
  }

  private async microsoftAdminContext(tenant: TenantRecord): Promise<MicrosoftAdminContext | undefined> {
    const state = await this.read();
    const active = this.adminTenant(state);
    const entry = this.mcpCatalog.find(e => e.id === MICROSOFT_ADMIN_ID);
    const install = state.mcpServers?.[MICROSOFT_ADMIN_ID];
    if (!active || active.id !== tenant.id || active.homeAccountId !== tenant.homeAccountId || active.connectionId !== tenant.connectionId ||
        !entry || !install?.enabled || !install.tenantIds?.includes(active.id) ||
        !managedPublicReferenceAllowed(this.managedPolicy, entry.id) || missingMcpTools(entry, install.tools).length) return;
    const endpoint = this.adminEndpoint(entry, active);
    const generation = this.mcpHost.generation(entry.id);
    return {
      tools: install.tools.filter(t => !t.unavailable && isAllowedTool(entry, t.name)).map(t => t.name),
      call: async (name, args, signal, onSend) => {
        endpoint.assertActive();
        const result = await this.mcpHost.callTool(endpoint, name, args, signal, generation, onSend);
        endpoint.assertActive();
        return result;
      },
    };
  }

  /** Public reference tools for one Chat answer. */
  private async mcpChatContext(tenant: TenantRecord): Promise<McpChatContext | undefined> {
    const persisted = await this.read();
    const tools: McpChatTool[] = [];
    const servers: McpChatServer[] = [];
    // The authorization each server had when its tools were listed; turning it off later refuses its calls.
    const generations = new Map<string, number>();
    for (const entry of this.mcpCatalog) {
      if (entry.auth !== "none") continue;
      const installed = persisted.mcpServers?.[entry.id];
      if (!installed?.enabled) continue;
      if (!managedPublicReferenceAllowed(this.managedPolicy, entry.id)) continue;
      // A server without one of its allowlisted tools is skipped until a check finds it again.
      if (missingMcpTools(entry, installed.tools).length > 0) continue;
      generations.set(entry.id, this.mcpHost.generation(entry.id));
      servers.push(mcpChatServerOf(entry));
      for (const tool of installed.tools) {
        if (tool.unavailable || !isAllowedTool(entry, tool.name)) continue;
        tools.push({
          name: mcpChatToolName(entry.id, tool.name),
          serverId: entry.id,
          serverName: entry.name,
          host: mcpHost(entry.url),
          tool: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
          ...(entry.results ? { resultFormat: entry.results } : {}),
          ...(entry.itemIds?.[tool.name] ? { itemIds: entry.itemIds[tool.name] } : {}),
          ...(entry.communityText ? { communityText: true } : {}),
          ...(entry.queryHints?.[tool.name] ? { queryHint: entry.queryHints[tool.name] } : {}),
        });
      }
    }
    if (tools.length === 0) return undefined;
    return {
      tools,
      servers: servers.filter((server) => tools.some((tool) => tool.serverId === server.id)),
      privateTerms: mcpPrivateTermsForTenant(tenant),
      tenantValues: new TenantValueIndex(),
      cachedTenantValues: () => this.requireIntelligenceStore().tenantIdentityValues(tenant.id),
      call: (tool, args, signal) => {
        const entry = this.requireMcpCatalogEntry(tool.serverId);
        if (entry.auth !== "none") throw new Error("Signed-in tools cannot be used as public references.");
        return this.mcpHost.callTool(entry, tool.tool, args, signal, generations.get(tool.serverId) ?? -1);
      },
    };
  }

  private retrievalIndex(): RetrievalIndex | undefined {
    if (!this.userDataPath) return undefined;
    if (!this.retrievalIndexInstance) {
      this.retrievalIndexInstance = new RetrievalIndex(
        join(this.userDataPath, "retrieval-index"),
      );
    }
    return this.retrievalIndexInstance;
  }

  /** Index status plus the embedding model's state: what Settings shows, so no reply drops a warning. */
  async getRetrievalStatusWithEmbedding(): Promise<RetrievalStatus> {
    const status = await this.getRetrievalStatus();
    const embedding = await embeddingModelState().catch((error: unknown) => ({
      ollamaReachable: undefined,
      installed: false,
      error: `Could not check the embedding endpoint (${error instanceof Error ? error.message : String(error)}). Check the local Ollama address, then refresh.`,
    }));
    const pullError = (await this.read()).embeddingModelPullError;
    const error = embedding.error ?? (embedding.ollamaReachable && !embedding.installed ? pullError : undefined);
    return {
      ...status,
      ...(embedding.ollamaReachable === undefined ? {} : { ollamaReachable: embedding.ollamaReachable }),
      embeddingModelInstalled: embedding.installed,
      ...(error ? { embeddingModelError: error } : {}),
    };
  }

  /** Status plus, when known, a newer published index version. */
  async getRetrievalStatusWithUpdates(): Promise<RetrievalStatus> {
    const status = await this.getRetrievalStatusWithEmbedding();
    if (!status.available || !await this.mayAutoInstallRetrieval()) return status;
    const manifest = await fetchIndexManifest({ signal: AbortSignal.timeout(10_000) });
    return manifest && manifest.version !== status.version
      ? { ...status, updateAvailable: manifest.version }
      : status;
  }

  async getRetrievalStatus(): Promise<RetrievalStatus> {
    const index = this.retrievalIndex();
    if (!index) {
      return {
        available: false,
        reason:
          "The documentation index is not installed. Answers are not documentation-grounded yet.",
      };
    }
    return index.status();
  }

  /** The installed docs index version, such as "2026-08-26", when one is usable. */
  documentationIndexVersion(): string | undefined {
    const status = this.retrievalIndex()?.status();
    return status?.available ? status.version : undefined;
  }

  /**
   * Top documentation passages for a question. Empty when no index is
   * installed, so chat simply answers from tenant data instead.
   */
  async retrieveDocumentation(
    query: string,
  ): Promise<Array<{ file: string; title?: string; text: string; score: number }>> {
    const index = this.retrievalIndex();
    if (!index || !index.status().available) return [];
    // The same endpoint Settings checks, so its state and Chat's searches agree.
    return index.retrieve(query, ollamaEmbedQuery(embeddingEndpoint()), { k: 12 });
  }

  /** Install an index from a local folder or a URL, then reload it. */
  async installRetrievalIndex(input: {
    sourceDir?: string;
    baseUrl?: string;
  }, cancellation?: AbortSignal): Promise<RetrievalStatus> {
    // Refused once a reset has started, but not counted: a download of a few
    // hundred megabytes must not hold a reset back. The commit aborts it, and
    // the sealed data folder refuses whatever it would still write.
    if (this.localResetStarted) {
      throw new LocalResetInProgressError("OpenAdminOS is resetting and restarts in a moment. Nothing was changed.");
    }
    if (!cancellation) this.automaticIndexDownload?.abort(new Error("A manual index installation was requested."));
    const controller = new AbortController();
    this.indexDownloads.add(controller);
    const signals = [controller.signal, AbortSignal.timeout(INDEX_DOWNLOAD_TIMEOUT_MS)];
    if (cancellation) signals.push(cancellation);
    const signal = AbortSignal.any(signals);
    // All installations share the same staging directory.
    const install = this.indexInstallTail.then(() => {
      signal.throwIfAborted();
      return this.installRetrievalIndexNow(input, signal);
    });
    this.indexInstallTail = install.then(() => undefined, () => undefined);
    try {
      return await install;
    } finally {
      this.indexDownloads.delete(controller);
    }
  }

  /** Documentation index downloads under way, so the reset commit can stop them. */
  private readonly indexDownloads = new Set<AbortController>();
  private indexInstallTail = Promise.resolve();

  private async installRetrievalIndexNow(
    input: {
      sourceDir?: string;
      baseUrl?: string;
    },
    signal: AbortSignal,
  ): Promise<RetrievalStatus> {
    if (!this.userDataPath) {
      throw new Error("Installing a documentation index needs a configured userData directory.");
    }
    const targetDir = join(this.userDataPath, "retrieval-index");
    if (input.sourceDir) {
      await installIndexFromDirectory({ sourceDir: input.sourceDir, targetDir });
    } else {
      // Default to the published release asset; callers can override the
      // URL for a private mirror.
      await downloadIndex({
        baseUrl: input.baseUrl ?? DEFAULT_INDEX_BASE_URL,
        targetDir,
        signal,
      });
    }
    this.retrievalIndexInstance?.reset();
    this.retrievalIndexInstance = undefined;
    return this.getRetrievalStatus();
  }

  async getRetrievalAutoInstallEnabled(): Promise<boolean> {
    const persisted = await this.read();
    return persisted.retrievalAutoInstall !== false;
  }

  async setRetrievalAutoInstallEnabled(enabled: boolean): Promise<RetrievalStatus> {
    await this.serialize(async () => {
      const current = await this.read();
      await this.write({ ...current, retrievalAutoInstall: enabled });
      if (!enabled) this.cancelAutomaticRetrievalDownloads();
    });
    if (enabled) {
      void this.autoInstallRetrievalIndex();
      void this.autoInstallEmbeddingModel();
    }
    return this.getRetrievalStatus();
  }

  private async mayAutoInstallRetrieval(persisted?: PersistedState): Promise<boolean> {
    const current = persisted ?? await this.read();
    return current.retrievalAutoInstall !== false &&
      this.privacySettingEnabled("automaticNetworkRequests", current.automaticNetworkRequestsEnabled);
  }

  private automaticIndexDownload?: AbortController;

  private cancelAutomaticRetrievalDownloads(): void {
    const reason = new Error("Automatic documentation installation was turned off.");
    this.automaticIndexDownload?.abort(reason);
    this.embeddingDownload?.abort(reason);
  }

  /**
   * Fetch the documentation index in the background on launch.
   *
   * Grounding is worth having for every admin, so this does not wait to
   * be discovered in Settings. It is still bounded: it never runs when
   * the admin turned it off, never runs when an index is already
   * installed, retries at most once a day after a failure so a blocked
   * network is not hammered, and never blocks startup or surfaces an
   * error dialog. Settings shows the resulting state either way.
   */
  async autoInstallRetrievalIndex(): Promise<void> {
    if (!this.userDataPath || this.automaticIndexDownload || this.localResetStarted) return;
    const controller = new AbortController();
    this.automaticIndexDownload = controller;
    const { signal } = controller;
    try {
      const persisted = await this.read();
      if (!await this.mayAutoInstallRetrieval(persisted)) return;
      signal.throwIfAborted();

      // Grounding cannot work without the local Ollama to embed
      // questions, so a machine without it would download 264 MB it can
      // never use. Skip quietly; a later launch after Ollama appears
      // fetches the index and the model together. Not counted as an
      // attempt, so no daily backoff applies to this case.
      const embedding = await embeddingModelState(undefined, undefined, undefined, signal);
      signal.throwIfAborted();
      if (!embedding.ollamaReachable || embedding.error) {
        console.info(
          "[retrieval] automatic index install skipped:",
          embedding.error ?? "Ollama is not reachable, so grounding could not use the index yet.",
        );
        return;
      }

      // Follow the published pointer so a rebuilt index reaches existing
      // installs too, not just fresh ones. No manifest (offline, blocked,
      // not yet published) means fall back to installing the pinned
      // release when nothing is installed at all.
      const status = await this.getRetrievalStatus();
      signal.throwIfAborted();
      const manifest = await fetchIndexManifest({
        signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
      });
      signal.throwIfAborted();
      if (status.available) {
        if (!manifest || manifest.version === status.version) return;
      }

      const lastAttempt = persisted.retrievalAutoInstallAttemptedAt;
      if (lastAttempt) {
        const age = Date.now() - new Date(lastAttempt).getTime();
        if (Number.isFinite(age) && age < 24 * 60 * 60 * 1000) return;
      }
      const attemptedAt = new Date().toISOString();
      try {
        await this.installRetrievalIndex(manifest ? { baseUrl: manifest.baseUrl } : {}, signal);
      } finally {
        if (!signal.aborted) {
          await this.serialize(async () => {
            const current = await this.read();
            if (!signal.aborted) {
              await this.write({ ...current, retrievalAutoInstallAttemptedAt: attemptedAt });
            }
          });
        }
      }
      this.emitStateChanged("retrieval-index-installed");
    } catch (error) {
      // Never user-facing: a missing release, an offline machine or a
      // proxy that blocks the download all simply leave answers
      // ungrounded, which the Settings panel states plainly.
      console.info(
        "[retrieval] automatic index install skipped:",
        error instanceof Error ? error.message : error,
      );
    } finally {
      this.automaticIndexDownload = undefined;
    }
  }

  private embeddingDownload?: AbortController;
  private embeddingDownloadsStopped = false;

  /** Stops the app's embedding model pull and prevents new ones before exit. */
  stopEmbeddingModelDownload(): void {
    this.embeddingDownloadsStopped = true;
    this.embeddingDownload?.abort(new Error("OpenAdminOS is closing."));
  }

  /**
   * Pull the embedding model in the background when Ollama is running
   * and the model is missing. Same contract as the index install: never
   * blocks, never dialogs, honours the same auto-install switch, and a
   * failed pull is retried at most once a day. An unreachable or stalled Ollama is
   * not counted as an attempt, so starting Ollama later gets the model
   * on the next launch rather than a day later.
   */
  async autoInstallEmbeddingModel(): Promise<void> {
    const skipped = (reason: string) => console.info("[retrieval] automatic embedding model pull skipped:", reason);
    if (this.embeddingDownloadsStopped) return skipped("OpenAdminOS is closing.");
    if (this.localResetStarted) return skipped("OpenAdminOS is resetting.");
    if (this.embeddingDownload) return skipped("An embedding model check or download is already running.");
    const controller = new AbortController();
    this.embeddingDownload = controller;
    const { signal } = controller;
    try {
      const persisted = await this.read();
      signal.throwIfAborted();
      if (!await this.mayAutoInstallRetrieval(persisted)) return skipped("Automatic installation is off.");
      signal.throwIfAborted();
      const endpoint = embeddingEndpoint();
      const state = await embeddingModelState(endpoint, undefined, undefined, signal);
      signal.throwIfAborted();
      if (state.error) throw new Error(state.error);
      if (!state.ollamaReachable) return skipped("Ollama is not reachable.");
      if (state.installed) return skipped("The embedding model is already installed.");

      const lastAttempt = persisted.embeddingModelPullAttemptedAt;
      if (lastAttempt) {
        const age = Date.now() - new Date(lastAttempt).getTime();
        if (Number.isFinite(age) && age < 24 * 60 * 60 * 1000) return skipped("A download was attempted in the last 24 hours.");
      }
      // Record only settled attempts so quitting during a pull doesn't delay the next launch.
      const attemptedAt = new Date().toISOString();
      try {
        await pullEmbeddingModel(endpoint, undefined, undefined, signal);
      } catch (error) {
        signal.throwIfAborted();
        // Not silent: Settings shows why, naming the registry and the proxy Ollama uses.
        // A stall of the local Ollama is not a registry failure; its own message names the recovery.
        const message = error instanceof EmbeddingPullStalledError ? error.message :
          (await describeNetworkFailure({ what: "The local index model download", url: "https://registry.ollama.ai/", error, path: "ollama" })) ??
          (error instanceof Error ? error.message : String(error));
        // Like an unreachable Ollama, a stalled one is not the day's attempt, so the next launch tries again.
        const stalled = error instanceof EmbeddingPullStalledError;
        await this.serialize(async () => {
          const { embeddingModelPullAttemptedAt: _previous, ...current } = await this.read();
          signal.throwIfAborted();
          await this.write({ ...current, ...(stalled ? {} : { embeddingModelPullAttemptedAt: attemptedAt }), embeddingModelPullError: message });
        });
        signal.throwIfAborted();
        this.emitStateChanged("retrieval-embedding-failed");
        throw error;
      }
      await this.serialize(async () => {
        const { embeddingModelPullError: _cleared, ...rest } = await this.read();
        signal.throwIfAborted();
        await this.write({ ...rest, embeddingModelPullAttemptedAt: attemptedAt });
      });
      signal.throwIfAborted();
      this.emitStateChanged("retrieval-embedding-installed");
    } catch (error) {
      skipped(error instanceof Error ? error.message : String(error));
    } finally {
      this.embeddingDownload = undefined;
    }
  }

  async refreshRetrievalIndex(): Promise<RetrievalStatus> {
    // Rebuilding/downloading the index is host infrastructure; here we
    // drop the cache so a freshly installed index is picked up.
    this.retrievalIndexInstance?.reset();
    return this.getRetrievalStatusWithEmbedding();
  }

  private emptyAzureOpenAIConfig(): AzureOpenAIProviderConfig {
    return {
      endpoint: "",
      deployment: "",
      apiVersion: DEFAULT_AZURE_OPENAI_API_VERSION,
      hasKey: false,
    };
  }

  private azureOpenAIConfigFromState(
    persisted: PersistedState,
  ): Omit<AzureOpenAIProviderConfig, "hasKey"> {
    const config = persisted.providerConfigs?.azureOpenAI;
    return {
      endpoint: config?.endpoint ?? "",
      deployment: config?.deployment ?? "",
      apiVersion: config?.apiVersion ?? DEFAULT_AZURE_OPENAI_API_VERSION,
    };
  }

  private providerCanRun(
    provider: ProviderSummary | undefined,
  ): provider is ProviderSummary & { status: "connected" | "available" } {
    return (
      provider?.status === "connected" ||
      (provider?.id === "azure-openai" && provider.status === "available")
    );
  }

  private createTenantSessionForRecord(tenant: TenantRecord, signal?: AbortSignal): TenantSession {
    const client = this.msalClientForTenant(tenant);
    const openBrowser = this.openBrowser;
    return this.guardTenantSession(tenant.id, createTenantSession({
      client, signal,
      tenantId: tenant.id,
      username: tenant.username,
      homeAccountId: tenant.homeAccountId,
      authority: tenant.appRegistration?.authority,
      acquireInteractive: async (scopes) => {
        const result = await this.interactiveSignIn({
          client, signal,
          scopes,
          openBrowser,
          ...signInTargetFor(tenant),
        });
        assertSignedInAccount(result, connectedAccountOf(tenant));
        return result;
      },
    }));
  }

  /**
   * Fetches the registry index from the configured source, updates the
   * in-memory cache and persisted last-refresh timestamp.
   *
   * Source priority (first available wins):
   *   1. Live HTTP fetch from `registrySource/index.json`
   *   2. On-disk cache from a previous successful fetch
   *   3. Filesystem scan of the bundled `agents/` directory (Electron
   *      extraResources in packaged builds, repo root in dev)
   *
   * (3) is only reached when both (1) and (2) failed. In that case
   * we leave `registryCacheEntries` null so `listRegistryAgents()`
   * walks the filesystem. The bundled agents are the same set the
     * remote registry serves in public preview; this dual-source
     * approach keeps the app usable when the network registry is
     * temporarily unavailable.
   *
   * Safe to call multiple times (e.g., on manual refresh).
   */
  async initRegistry(trigger: "manual" | "automatic" = "manual"): Promise<{ error: string | null; fromCache: boolean; cachedAt: string | null }> {
    return this.localResetGatedWork(async () => {
      if (trigger === "manual") return this.initRegistryNow();
      const controller = new AbortController();
      this.automaticRegistryRefreshes.add(controller);
      try {
        return await this.initRegistryNow(controller.signal);
      } finally {
        this.automaticRegistryRefreshes.delete(controller);
      }
    });
  }

  private async initRegistryNow(signal?: AbortSignal): Promise<{ error: string | null; fromCache: boolean; cachedAt: string | null }> {
    if (!this.userDataPath) {
      // No userData path, fall back to filesystem only (tests / legacy ctor).
      return { error: null, fromCache: false, cachedAt: null };
    }
    const persisted = await this.read();
    const registrySource = persisted.registrySource ?? DEFAULT_REGISTRY_SOURCE;
    if (signal && (signal.aborted ||
        !this.privacySettingEnabled("automaticNetworkRequests", persisted.automaticNetworkRequestsEnabled))) {
      if (!this.registryCacheEntries) {
        const cached = readCachedRegistry(this.userDataPath, registrySource);
        if (cached.fromCache) {
          this.registryCacheEntries = cached.entries.map((entry) => entryToRegistrySummary(entry, this.appVersion));
        }
      }
      return { error: null, fromCache: true, cachedAt: null };
    }
    const result = await refreshRegistry(this.userDataPath, registrySource, {
      allowDevSource: this.allowDevRegistrySource,
      ...(signal ? { signal } : {}),
      ...(this.resolveProxy ? { resolveProxy: this.resolveProxy } : {}),
    });
    if (signal?.aborted) return { error: null, fromCache: true, cachedAt: null };

    const bothSourcesFailed = result.error !== null && !result.fromCache;
    if (bothSourcesFailed) {
      // Keep `registryCacheEntries` null so listRegistryAgents() walks
      // the bundled filesystem fallback. Surface the error to the UI
      // so the user knows why the remote source isn't being used.
      this.registryCacheEntries = null;
    } else {
      this.registryCacheEntries = result.entries.map((entry) =>
        entryToRegistrySummary(entry, this.appVersion),
      );
    }
    this.lastRegistryRefresh = result.fromCache || bothSourcesFailed ? null : (result.cachedAt ?? null);
    this.registryRefreshError = result.error;
    return { error: result.error, fromCache: result.fromCache, cachedAt: result.cachedAt };
  }

  async setRegistrySource(
    url: string,
    options: { confirmExternalSource?: boolean } = {},
  ): Promise<{ error: string | null; fromCache: boolean; cachedAt: string | null }> {
    const validation = validateRegistrySource(url, {
      allowDevSource: this.allowDevRegistrySource,
    });
    if (validation.requiresTrustReview && options.confirmExternalSource !== true) {
      throw new Error(
        "Changing registry source away from the official OpenAdminOS registry requires trust review confirmation.",
      );
    }
    await this.serialize(async () => {
      const current = await this.read();
      const next = { ...current, registrySource: validation.sourceUrl };
      await this.write(next);
    });
    // Trigger an immediate refresh against the new source so the
    // renderer doesn't show stale cached agents from the old URL.
    return this.initRegistry();
  }

  private privacySettingEnabled(
    key: "automaticNetworkRequests" | "registryInstallCounts",
    preference: boolean | undefined,
  ): boolean {
    const value = this.managedPolicy?.values[key];
    if (this.managedPolicy?.locked.includes(key)) return value !== "off";
    return preference ?? (value !== "off");
  }

  private assertPrivacySettingUnlocked(key: "automaticNetworkRequests" | "registryInstallCounts", label: string): void {
    if (this.managedPolicy?.locked.includes(key)) {
      throw new ManagedPolicyError(`${label} is set by your IT department.`);
    }
  }

  async getAutomaticNetworkRequestsEnabled(): Promise<boolean> {
    return this.privacySettingEnabled("automaticNetworkRequests", (await this.read()).automaticNetworkRequestsEnabled);
  }

  async setAutomaticNetworkRequestsEnabled(enabled: boolean): Promise<void> {
    await this.serialize(async () => {
      this.assertPrivacySettingUnlocked("automaticNetworkRequests", "Automatic network requests");
      const current = await this.read();
      await this.write({ ...current, automaticNetworkRequestsEnabled: enabled });
      if (!enabled) {
        this.cancelAutomaticRetrievalDownloads();
        for (const controller of this.automaticRegistryRefreshes) controller.abort();
      }
    });
    if (enabled) {
      void this.autoInstallRetrievalIndex();
      void this.autoInstallEmbeddingModel();
    }
  }

  async setRegistryInstallCountsEnabled(enabled: boolean): Promise<AppState> {
    await this.serialize(async () => {
      this.assertPrivacySettingUnlocked("registryInstallCounts", "Registry install counts");
      const current = await this.read();
      await this.write({ ...current, registryInstallCountsEnabled: enabled });
    });
    return this.getAppState();
  }

  async getSandboxedCodeEnabled(): Promise<boolean> {
    const persisted = await this.read();
    return persisted.sandboxedCodeEnabled ?? this.sandboxedCodeDefault;
  }

  async getUpdateChannel(): Promise<UpdateChannel> {
    const persisted = await this.read();
    return persisted.updateChannel ?? defaultUpdateChannel(this.appVersion);
  }

  async setUpdateChannel(channel: UpdateChannel): Promise<UpdateChannel> {
    await this.serialize(async () => {
      const current = await this.read();
      await this.write({ ...current, updateChannel: channel });
    });
    return channel;
  }

  async setSandboxedCodeEnabled(enabled: boolean): Promise<boolean> {
    await this.serialize(async () => {
      const current = await this.read();
      await this.write({
        ...current,
        sandboxedCodeEnabled: enabled,
      });
    });
    return enabled;
  }

  /**
   * MSAL clients are cached per (token cache partition, authority). Tokens
   * are bound to the client id that issued them, so silent refresh for a
   * tenant must reuse the exact registration it was connected with. The
   * partition is the canonical (lower case) client ID, so differently
   * cased IDs share one client and one cache. Custom registrations get
   * their own token cache file; the default identity keeps the original
   * `tokens.bin` so existing installs are untouched.
   */
  private msalClientFor(
    registration: TenantAppRegistration | undefined,
  ): PublicClientApplication {
    const partition = tokenCachePartition(registration);
    const authority = registration?.authority ?? DEFAULT_AUTHORITY;
    const key = `${partition}|${authority}`;
    const cached = this.msalClients.get(key);
    if (cached) return cached;

    const store =
      partition === tokenCachePartition(undefined) || !this.tokenStoreFor
        ? this.tokenStore
        : this.tokenStoreFor(partition);
    const legacyStores = this.legacyTokenStoresFor?.(partition) ?? [];
    const cacheStorage: TokenCacheStorage = {
      read: async () =>
        tokenCacheForPartition(
          await store.read(),
          await Promise.all(legacyStores.map((legacy) => legacy.read().catch(() => ""))),
          partition,
        ),
      write: (serialized) => store.write(serialized),
    };
    const client = createMsalClient({ storage: cacheStorage, clientId: partition, authority });
    this.msalClients.set(key, client);
    return client;
  }

  /**
   * Remove one account from a registration's token cache, and from any
   * legacy cache file of the same partition first, because the partition's
   * client reads those too and would otherwise bring the account back.
   * Only that account's entries change; other accounts in the same files
   * are untouched, and no file is deleted.
   */
  private async removeCachedAccount(
    registration: TenantAppRegistration | undefined,
    homeAccountId: string,
  ): Promise<void> {
    const partition = tokenCachePartition(registration);
    for (const legacy of this.legacyTokenStoresFor?.(partition) ?? []) {
      await removeAccount({
        client: createMsalClient({
          storage: {
            read: async () => tokenCacheForPartition(await legacy.read(), [], partition),
            write: (serialized) => legacy.write(serialized),
          },
          clientId: partition,
        }),
        homeAccountId,
      });
    }
    await removeAccount({ client: this.msalClientFor(registration), homeAccountId });
  }

  /**
   * Reconnecting a tenant with a different app registration leaves the
   * previous client's refresh token on disk. Remove that account unless
   * another connected tenant still signs in with the same account from the
   * same token cache. Token caches are partitioned by canonical client ID
   * only, not by authority (see `msalClientFor`), so an authority or letter
   * case change alone never removes anything. Failure leaves an unused
   * cached account behind, never a broken connection, so it is logged
   * rather than surfaced.
   */
  private async forgetReplacedSignIn(previous: TenantRecord, current: TenantRecord): Promise<void> {
    const previousPartition = tokenCachePartition(previous.appRegistration);
    if (previousPartition === tokenCachePartition(current.appRegistration)) return;
    const stillUsed = (await this.read()).tenants.some(
      (tenant) =>
        tenant.homeAccountId === previous.homeAccountId &&
        tokenCachePartition(tenant.appRegistration) === previousPartition,
    );
    if (stillUsed) return;
    try {
      await this.removeCachedAccount(previous.appRegistration, previous.homeAccountId);
    } catch (cause) {
      console.warn(
        `[tenants] the previous sign-in for ${previous.id} could not be removed from its token cache: ${cause instanceof Error ? cause.message : String(cause)}`,
      );
    }
  }

  /**
   * The MSAL client that issued this tenant's tokens, behind the token
   * choke point: every acquisition is refused once the tenant is closing,
   * and a token that arrives after closing began is withheld.
   */
  private msalClientForTenant(tenant: TenantRecord): PublicClientApplication {
    const client = this.msalClientFor(tenant.appRegistration);
    const lifecycle = this.tenantLifecycle;
    const guarded = new Set<PropertyKey>(["acquireTokenSilent", "acquireTokenInteractive", "acquireTokenByCode", "acquireTokenByDeviceCode", "acquireTokenByRefreshToken"]);
    return new Proxy(client, {
      get(target, property) {
        const value = Reflect.get(target, property, target) as unknown;
        if (typeof value !== "function") return value;
        const method = value as (...args: unknown[]) => unknown;
        if (!guarded.has(property)) return method.bind(target);
        return (...args: unknown[]) => lifecycle.guardToken(tenant.id, async () => method.apply(target, args));
      },
    });
  }

  /** A tenant session whose every token acquisition goes through the token choke point. */
  private guardTenantSession(tenantId: string, session: TenantSession): TenantSession {
    const lifecycle = this.tenantLifecycle;
    const withScopes = session.acquireTokenWithScopes?.bind(session);
    return {
      tenantId: session.tenantId,
      username: session.username,
      acquireTokenForScopes: (scopes) => lifecycle.guardToken(tenantId, () => session.acquireTokenForScopes(scopes)),
      ...(withScopes ? { acquireTokenWithScopes: (scopes: string[]) => lifecycle.guardToken(tenantId, () => withScopes(scopes)) } : {}),
    };
  }

  /**
   * The connector transport for a tenant: a fetch that refuses every
   * request and retry once the tenant is closing, and the check a
   * connector runs right before a send that does not use fetch.
   */
  private connectorTransport(
    tenantId: string,
    audit?: GraphWriteAuditRunContext,
  ): { fetch: typeof fetch; assertEgress: () => void } {
    const tenant = this.lastReadSnapshot?.tenants.find((entry) => entry.id === tenantId);
    // Connectors with their own Graph client, such as Outlook and Teams,
    // record each Graph write in the audit log before it is sent, as the
    // Graph adapter does. The lifecycle guard runs first, so a closing
    // tenant is refused before anything is recorded or sent.
    const audited = auditGraphWritesFetch(
      (input, init) => fetch(input, init),
      this.graphWriteAudit(tenantId, tenant, audit),
      { log: (message) => this.warnGraphWriteAudit(message, audit?.runId) },
    );
    return {
      fetch: this.tenantLifecycle.guardedFetch(tenantId, audited),
      assertEgress: () => this.tenantLifecycle.assertWritable(tenantId, "connector send"),
    };
  }

  /**
   * A result a connector send could not record goes to the run log of the
   * run that sent it, like the warning of the Graph adapter, and to the
   * console when no run sent it. Not awaited: the send may hold the lock.
   */
  private warnGraphWriteAudit(message: string, runId: string | undefined): void {
    if (!runId) {
      console.warn(`[graph] ${message}`);
      return;
    }
    void this.runService.appendRunLog(runId, "warn", message).catch((error: unknown) => {
      console.warn(`[graph] ${message} The run log could not record this warning. ${errorText(error)}`);
    });
  }

  /**
   * The audit sink for a tenant's Graph writes. A failed attempt refuses
   * the write. A failed result is kept until an append records it, and
   * Settings counts it until then. Every failure, also of an async sink,
   * is kept for the warning in Settings.
   */
  private graphWriteAudit(
    tenantId: string,
    tenant: TenantRecord | undefined,
    audit?: GraphWriteAuditRunContext,
  ): GraphWriteAuditSink {
    const sink = graphWriteAuditSink(this.auditLog, {
      tenantId,
      actor: actorForTenant(tenant, tenantId),
      ...audit,
    }, () => this.clock());
    return trackedAuditSink(sink, (error) => this.noteAuditLogFailure(error));
  }

  /** The tenant's lifecycle phase: open, closing (Disconnect or its cleanup pending) or removed. */
  tenantPhase(id: string): import("./tenant-lifecycle.js").TenantPhase {
    return this.tenantLifecycle.phase(id);
  }

  /**
   * Run tenant work under its lease (see tenant-lifecycle.ts). Every entry
   * point that starts work for a tenant goes through here.
   */
  withTenantLease<T>(tenantId: string, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    return this.tenantLifecycle.withTenantLease(tenantId, (lease) => work(lease.signal));
  }

  private requireIntelligenceStore(): IntelligenceSqliteStore {
    if (!this.intelligenceStore) {
      throw new Error("Chat requires a configured userData directory.");
    }
    return this.intelligenceStore;
  }

  private resolveTenant(
    persisted: PersistedState,
    tenantId?: string,
  ): TenantRecord {
    const resolvedId = tenantId ?? persisted.activeTenantId;
    const tenant = resolvedId
      ? persisted.tenants.find((entry) => entry.id === resolvedId)
      : undefined;
    if (!tenant) {
      throw new Error(
        "No tenant connected. Connect a Microsoft 365 tenant before using Chat.",
      );
    }
    return tenant;
  }

  private selfTrainingPromptOverlay(tenantId: string, agentSlug: string) {
    return this.chatService.selfTrainingPromptOverlay(tenantId, agentSlug);
  }

  private recordLearningEventSafely(input: {
    tenantId?: string;
    agentSlug?: string;
    eventType: string;
    source: string;
    payload: unknown;
  }): void {
    this.chatService.recordLearningEventSafely(input);
  }

  /**
   * Reads the gateway config, applies `change` and writes the result in
   * one serialize, so a gateway change made from a config read earlier
   * can never write back what another change, such as a tenant removal,
   * replaced. `change` runs inside the lock and must not call serialize.
   * When it throws, nothing is written.
   */
  private async updateGatewayConfig(
    change: (config: GatewayConfig, context: GatewayConfigContext) => GatewayConfig,
  ): Promise<GatewayConfig> {
    const written = await this.serialize(async () => {
      const persisted = await this.read();
      const gateway = change(gatewayConfigOf(persisted), {
        tenantConnected: (tenantId) =>
          persisted.tenants.some((tenant) => tenant.id === tenantId) &&
          this.tenantLifecycle.phase(tenantId) === "open",
      });
      await this.write({ ...persisted, gateway });
      this.pruneGatewayRedactionMaps(gateway);
      return gateway;
    });
    this.emitStateChanged("gateway-config-changed");
    return written;
  }

  private serialize<T>(task: () => Promise<T>): Promise<T> {
    const next = this.writeChain.then(task, task);
    this.writeChain = next.catch(() => undefined);
    return next;
  }

  private withRunHistorySummary(
    summary: LocalDataSummary,
    persisted: PersistedState,
  ): LocalDataSummary {
    return {
      ...summary,
      runHistoryCount: persisted.runs.length,
      runHistoryRetention: this.normalizeRunHistoryRetentionSettings(
        persisted.runHistoryRetention,
      ),
      ...(persisted.lastRunHistoryPrune
        ? { lastRunHistoryPrune: persisted.lastRunHistoryPrune }
        : {}),
      driftRetention: this.normalizeDriftRetentionSettings(
        persisted.driftRetentionDays,
      ),
      ...(persisted.lastDriftHistoryPrune
        ? { lastDriftHistoryPrune: persisted.lastDriftHistoryPrune }
        : {}),
    };
  }

  private normalizeRunHistoryRetentionSettings(
    settings?: RunHistoryRetentionSettings,
  ): RunHistoryRetentionSettings {
    if (!settings) {
      return { ...DEFAULT_RUN_HISTORY_RETENTION_SETTINGS };
    }
    const next: RunHistoryRetentionSettings = {
      neverPrune: settings.neverPrune === true,
    };
    const keepLastRuns = sanitizeRunHistoryRetentionInteger(
      settings.keepLastRuns,
      1,
      100_000,
    );
    if (keepLastRuns !== undefined) {
      next.keepLastRuns = keepLastRuns;
    }
    const keepDays = sanitizeRunHistoryRetentionInteger(
      settings.keepDays,
      1,
      3_650,
    );
    if (keepDays !== undefined) {
      next.keepDays = keepDays;
    }
    if (typeof settings.updatedAt === "string" && settings.updatedAt.trim()) {
      next.updatedAt = settings.updatedAt;
    }
    if (
      !next.neverPrune &&
      next.keepLastRuns === undefined &&
      next.keepDays === undefined
    ) {
      return { ...DEFAULT_RUN_HISTORY_RETENTION_SETTINGS };
    }
    return next;
  }

  private normalizeRunHistoryRetentionInput(
    input: SetRunHistoryRetentionSettingsInput,
    updatedAt: string,
  ): RunHistoryRetentionSettings {
    const neverPrune = input.neverPrune === true;
    const next: RunHistoryRetentionSettings = { neverPrune, updatedAt };
    const keepLastRuns = nullableRetentionInteger(
      input.keepLastRuns,
      "Run count retention",
      1,
      100_000,
    );
    if (keepLastRuns !== undefined) {
      next.keepLastRuns = keepLastRuns;
    }
    const keepDays = nullableRetentionInteger(
      input.keepDays,
      "Run age retention",
      1,
      3_650,
    );
    if (keepDays !== undefined) {
      next.keepDays = keepDays;
    }
    if (
      !neverPrune &&
      next.keepLastRuns === undefined &&
      next.keepDays === undefined
    ) {
      throw new Error("Enable at least one run-history retention rule, or choose never prune.");
    }
    return next;
  }

  private normalizeDriftRetentionSettings(
    settings?: DriftRetentionSettings | number | "never",
  ): DriftRetentionSettings {
    if (settings === "never") {
      return { neverPrune: true };
    }
    if (typeof settings === "number") {
      const keepDays = sanitizeDriftRetentionDays(settings);
      return keepDays !== undefined
        ? { neverPrune: false, keepDays }
        : { ...DEFAULT_DRIFT_RETENTION_SETTINGS };
    }
    if (!settings) {
      return { ...DEFAULT_DRIFT_RETENTION_SETTINGS };
    }
    const next: DriftRetentionSettings = {
      neverPrune: settings.neverPrune === true,
    };
    const keepDays = sanitizeDriftRetentionDays(settings.keepDays);
    if (keepDays !== undefined) {
      next.keepDays = keepDays;
    }
    if (typeof settings.updatedAt === "string" && settings.updatedAt.trim()) {
      next.updatedAt = settings.updatedAt;
    }
    if (!next.neverPrune && next.keepDays === undefined) {
      return { ...DEFAULT_DRIFT_RETENTION_SETTINGS };
    }
    return next;
  }

  private normalizeDriftRetentionInput(
    input: SetDriftRetentionSettingsInput,
    updatedAt: string,
  ): DriftRetentionSettings {
    const neverPrune = input.neverPrune === true;
    const next: DriftRetentionSettings = { neverPrune, updatedAt };
    const keepDays = nullableDriftRetentionDays(input.keepDays);
    if (keepDays !== undefined) {
      next.keepDays = keepDays;
    }
    if (!neverPrune && next.keepDays === undefined) {
      throw new Error("Set change-history retention days, or choose never prune.");
    }
    return next;
  }

  private getRunHistoryPruneProtectedRunIds(runs: RunRecord[]): {
    all: Set<string>;
    workspace: Set<string>;
    active: Set<string>;
    awaitingConfirmation: Set<string>;
  } {
    const knownRunIds = new Set(runs.map((run) => run.id));
    const workspace = new Set(
      (this.intelligenceStore?.listWorkspaceReferencedRunIds() ?? []).filter(
        (runId) => knownRunIds.has(runId),
      ),
    );
    for (const id of this.officeService.protectedRunIds()) if (knownRunIds.has(id)) workspace.add(id);
    const officeMissionIds = new Set(this.officeService.state().missions.filter(m => ["queued", "running", "executing", "awaiting-review"].includes(m.status)).map(m => m.id));
    const active = new Set<string>();
    const awaitingConfirmation = new Set<string>();

    for (const run of runs) {
      // Exclusion: queued/running runs are live runtime state and may still
      // receive progress snapshots, logs, connector audit entries, or results.
      if (run.status === "queued" || run.status === "running" || (run.office && officeMissionIds.has(run.office.missionId)) ||
        (run.guestVerification && run.guestVerification.status !== "matched" && !run.writeReview) ||
        (run.rbacVerification && run.rbacVerification.status !== "matched" && !run.rbacVerification.closedAt)) {
        active.add(run.id);
        if (run.retryOfRunId && knownRunIds.has(run.retryOfRunId)) active.add(run.retryOfRunId);
        for (const source of run.officeContext?.evidence ?? []) if (knownRunIds.has(source.runId)) active.add(source.runId);
      }
      // Exclusion: awaiting-confirmation runs are the human-in-the-loop write
      // safety gate. Pruning must never erase a pending approval decision.
      if (run.status === "awaiting-confirmation") {
        awaitingConfirmation.add(run.id);
      }
      if (run.rbacAuditRunId && (active.has(run.id) || awaitingConfirmation.has(run.id)) && knownRunIds.has(run.rbacAuditRunId)) {
        active.add(run.rbacAuditRunId);
      }
      if (run.undoOfRunId && (active.has(run.id) || awaitingConfirmation.has(run.id)) && knownRunIds.has(run.undoOfRunId)) {
        active.add(run.undoOfRunId);
      }
    }

    const all = new Set<string>();
    for (const runId of workspace) {
      // Exclusion: workspace-linked or workspace-pinned runs are investigation
      // evidence. Workspace deletion intentionally leaves underlying run
      // history intact; retention follows the same boundary.
      all.add(runId);
    }
    for (const runId of active) all.add(runId);
    for (const runId of awaitingConfirmation) all.add(runId);
    return { all, workspace, active, awaitingConfirmation };
  }

  private snapshotRevision = 0;

  private localScheduleIds(state: Pick<PersistedState, "activeTenantId" | "organizations" | "installedAgents">) {
    const org = state.activeTenantId && organizationForTenant(state.organizations ?? [], state.activeTenantId);
    if (!org) return [];
    return state.installedAgents.filter(a => a.schedule?.enabled && a.schedule.organizationId === org.id &&
      !this.movingSchedules.has(a.id) && !this.movingSchedules.has(a.slug) && !this.scheduleRunsElsewhere?.(a.id)).map(a => a.id);
  }

  async getAppState(): Promise<AppState> {
    const snapshotRevision = ++this.snapshotRevision;
    // While the first-launch scan is pending, app state loads without
    // provider detection: the scan does that, bounded and local only, and
    // the first screen does not wait for every provider check.
    const pendingScan = (await this.read()).firstRunScan === "pending";
    // listProviders serves the scan's results or "not checked" while pending.
    const providers = await this.listProviders();
    const selected = pendingScan ? await this.read() : await this.autoSelectLocalProvider(await this.read(), providers);
    const persisted = selected.installedAgents.some((agent) => agent.schedule && !agent.schedule.modelDestination)
      ? await this.migrateScheduleDestinations(providers)
      : selected;
    const activeProvider =
      providers.find((provider) => provider.id === persisted.activeProviderId) ??
      providers[0];
    const activeTenant = persisted.activeTenantId
      ? persisted.tenants.find((tenant) => tenant.id === persisted.activeTenantId)
      : undefined;
    const activeModel = resolveProviderDefaultModel(
      activeProvider,
      persisted.activeModelByProviderId,
    ).model;

    const { agents: registryAgents, invalid: listedInvalid } = this.listRegistryWithIssues();
    const installedIssues: InvalidAgentManifest[] = [];
    const installedAgents = this.decorateInstalledWithUpdateInfo(
      persisted.installedAgents,
      registryAgents,
    ).map((agent) => {
      // Checked whatever the registry index holds, because this is the
      // manifest a run or schedule would load.
      const issue = effectiveAgentManifestIssue(agent);
      if (!issue) return agent;
      installedIssues.push(issue);
      return { ...agent, manifestError: issue.reason };
    });
    const invalidAgents = mergeInvalidManifests(
      persisted.installedAgents,
      installedIssues,
      listedInvalid,
    );

    const automaticNetworkRequestsEnabled = this.privacySettingEnabled(
      "automaticNetworkRequests", persisted.automaticNetworkRequestsEnabled,
    );
    const state: AppState = {
      snapshotRevision,
      localScheduleIds: this.localScheduleIds(persisted),
      scheduleSuggestionRunIds: this.scheduleSuggestions(persisted, installedAgents).map(item => item.runId),
      incidentSubjects: activeTenant && this.tenantLifecycle.isWritable(activeTenant.id)
        ? this.intelligenceStore?.incidentSubjects(activeTenant) ?? [] : [],
      chatRunLinks: activeTenant && this.tenantLifecycle.isWritable(activeTenant.id)
        ? this.intelligenceStore?.listChatRunLinks(activeTenant, persisted.runs) ?? []
        : [],
      activeProviderId: activeProvider?.id ?? "ollama",
      redaction: this.redactionSettings(persisted, [persisted.activeTenantId]),
      appVersion: this.appVersion,
      providers,
      registryAgents,
      invalidAgents,
      installedAgents,
      runs: persisted.runs.map(run => {
        // History links survive a reconnect. Only expose the evidence action
        // for the original connection, which the host checks again on use.
        if (!run.chatSource || (activeTenant && run.tenantId === activeTenant.id && sameChatAccount(run.chatSource, activeTenant))) return run;
        const { chatSource: _source, ...publicRun } = run;
        return publicRun;
      }),
      trust: deriveTrustState({
        provider: activeProvider,
        activeTenant,
        model: activeModel,
      }),
      tenants: persisted.tenants,
      organizations: persisted.organizations ?? [],
      savedAppRegistrations: markManagedRegistrations(persisted.savedAppRegistrations ?? [], this.managedPolicy),
      lastRegistryRefresh: this.lastRegistryRefresh,
      registryRefreshError: this.registryRefreshError,
      registrySource: persisted.registrySource ?? DEFAULT_REGISTRY_SOURCE,
      automaticNetworkRequestsEnabled,
      registryInstallCountsEnabled: this.privacySettingEnabled("registryInstallCounts", persisted.registryInstallCountsEnabled),
      schedulerStatus: this.deriveSchedulerStatus(persisted),
      office: this.officeService.state(),
      mcpServers: this.mcpServerSummaries(persisted),
      sophosConnections: this.sophos.summaries(persisted),
      splashtopConnections: this.splashtop.summaries(persisted),
      chatToolUse: chatToolUseStatus({
        mode: this.intelligenceStore?.getChatInvestigationSettings().mode ?? "auto",
        provider: activeProvider,
        providerId: activeProvider?.id ?? persisted.activeProviderId,
        ...(activeModel ? { model: activeModel } : {}),
      }),
    };
    const portal = this.permittedPortal(persisted, persisted.activeTenantId);
    state.deviceControlToolsOffered = Boolean(state.chatToolUse?.available &&
      (this.permittedDesktop(persisted) ||
        (portal && (this.deviceControlCapture || VERIFIED_DEVICE_CONTROL_PLATFORMS.includes(portal.entry.id)))));
    if (persisted.activeModelByProviderId) {
      state.activeModelByProviderId = persisted.activeModelByProviderId;
    }
    const managedPolicy = managedPolicyForRenderer(this.managedPolicy, persisted.managedPolicy);
    if (managedPolicy) state.managedPolicy = managedPolicy;
    if (persisted.activeTenantId) {
      state.activeTenantId = persisted.activeTenantId;
      const activeOrganization = organizationForTenant(persisted.organizations ?? [], persisted.activeTenantId);
      if (activeOrganization) state.activeOrganizationId = activeOrganization.id;
    }
    state.novaProfile = effectiveNovaProfile(persisted.novaProfile, this.managedPolicy, state.activeOrganizationId);
    try {
      // The badge belongs to the organization it is shown under.
      const pending = persisted.activeTenantId ? this.novaFollowUps.pendingCount(persisted.activeTenantId) : 0;
      if (pending > 0) state.novaFollowUpsPending = pending;
    } catch (error) {
      if (error instanceof NovaMemoryError) state.novaRecordsUnavailable = error.message;
      else console.warn("[nova] pending follow-ups could not be counted", errorText(error));
    }
    if (persisted.organizationMigration) {
      state.organizationMigration = persisted.organizationMigration;
    }
    if (persisted.tenantRemovals?.length) {
      state.tenantCleanups = persisted.tenantRemovals.map(({ tenantId, displayName, removedAt, error }) => ({
        tenantId, displayName, removedAt, ...(error ? { error } : {}),
      }));
    }
    if (this.tenantChecks.size > 0) {
      state.tenantChecks = [...this.tenantChecks.values()].map((entry) => entry.progress);
    }
    if (persisted.firstRunScan === "pending") state.firstRunScanPending = true;
    if (persisted.firstRunMicrosoftStep === "pending") state.firstRunMicrosoftStepPending = true;
    if (persisted.firstRunCheckpoint) state.firstRunCheckpoint = persisted.firstRunCheckpoint;
    if (persisted.sampleDataRemovedNotice === true) state.sampleDataRemoved = true;
    const autoSelection = persisted.providerAutoSelection;
    if (
      autoSelection &&
      !autoSelection.noticeDismissed &&
      persisted.providerChosenByUser === false &&
      activeProvider?.id === autoSelection.providerId
    ) {
      state.providerAutoSelectNotice = {
        providerId: activeProvider.id,
        providerName: activeProvider.name,
      };
    }
    // A provider can disappear or resolve a different default model without
    // a settings write. Ignore late scans just as the renderer does.
    const call = this.activeNovaCall;
    if (call && snapshotRevision > call.revision) {
      call.revision = snapshotRevision;
      if (this.novaCallSelection(state)?.key !== call.key) call.stop();
    }
    return state;
  }

  listRegistryAgents(): RegistryAgentSummary[] {
    return this.listRegistryWithIssues().agents;
  }

  /**
   * Registry agents plus the local manifests that failed validation. An
   * invalid manifest is listed, never thrown, so it cannot stop tenants,
   * installed agents and history from loading.
   */
  private listRegistryWithIssues(): {
    agents: RegistryAgentSummary[];
    invalid: InvalidAgentManifest[];
  } {
    const allowed = (agent: RegistryAgentSummary) =>
      !isPortableSkill(agent.id) && !isPortableSkill(agent.slug) && !isPortableSkill(agent.registryId);
    if (!this.registryCacheEntries) {
      // Before first HTTP fetch: fall back to filesystem scan (dev + cold start).
      const listing = listAllRegistryAgentsWithIssues(this.userAgentsDir);
      return {
        agents: listing.agents.filter(allowed).map((agent) => withAgentCompatibility(agent, this.appVersion)),
        invalid: listing.invalid,
      };
    }
    // HTTP cache populated: use it as base and overlay user-authored agents.
    const dir = this.userAgentsDir;
    const listing = listAllRegistryAgentsWithIssues(dir);
    const userAgents = dir
      ? listing.agents.filter((a) => a.registryPath?.startsWith(dir))
      : [];
    const bundledCounts = new Map(listing.agents.map((agent) => [agent.slug, agent.installs]));
    const bySlug = new Map<string, RegistryAgentSummary>();
    for (const agent of this.registryCacheEntries) {
      const installs = bundledCounts.get(agent.slug);
      bySlug.set(agent.slug, installs !== undefined && isPublicRegistryManifest(agent)
        ? { ...agent, installs }
        : agent);
    }
    for (const agent of userAgents) bySlug.set(agent.slug, withAgentCompatibility(agent, this.appVersion));
    return {
      agents: [...bySlug.values()].filter(allowed).sort((l, r) => l.name.localeCompare(r.name)),
      invalid: listing.invalid.filter((entry) => entry.source === "user"),
    };
  }

  /**
   * The validation error of the manifest the runtime would load for an
   * installed agent: an agent update, a local folder or the bundled copy.
   */
  private agentManifestError(agent: AgentSummary): string | undefined {
    return effectiveAgentManifestIssue(agent)?.reason;
  }

  async getAgentManifest(slug: string): Promise<AgentManifestPreview | undefined> {
    if (isPortableSkill(slug)) return undefined;
    // Prefer the on-disk metadata from the registry (it has the correct
    // registryPath) so the preview can label the source location.
    const registryAgent = this.listRegistryAgents().find(
      (agent) => agent.slug === slug || agent.id === slug,
    );
    if (registryAgent) {
      const preview = loadAgentManifestPreview(registryAgent);
      if (!preview) return undefined;
      return {
        ...preview,
        isUserAuthored: this.isUserAuthoredRegistryPath(preview.registryPath),
        settingsPrecheck: await this.hasSettingsPrecheck(registryAgent, preview),
      };
    }
    // Fall back to an installed agent for the rare case where it's no
    // longer in the registry but still in user state.
    const persisted = await this.read();
    const installed = persisted.installedAgents.find(
      (agent) => agent.slug === slug || agent.id === slug,
    );
    if (!installed) return undefined;
    const preview = loadAgentManifestPreview(installed);
    if (!preview) return undefined;
    return {
      ...preview,
      isUserAuthored: this.isUserAuthoredRegistryPath(preview.registryPath),
      settingsPrecheck: await this.hasSettingsPrecheck(installed, preview),
    };
  }

  private async hasSettingsPrecheck(agent: AgentSummary | RegistryAgentSummary, preview: AgentManifestPreview) {
    if (preview.manifest.execution?.kind !== "script" || preview.manifest.descriptor.mode !== "write") return false;
    const module = await loadAgentModule(agent).catch(() => undefined);
    return module?.mode === "write" && !!module.precheckSettings;
  }

  async listAgents(): Promise<AgentSummary[]> {
    const persisted = await this.read();
    return persisted.installedAgents;
  }

  async getAzureOpenAIConfig(): Promise<AzureOpenAIProviderConfig> {
    const persisted = await this.read();
    const config = this.azureOpenAIConfigFromState(persisted);
    const apiKey = await this.providerSecretsFor("azure-openai").get("api-key");
    return {
      ...config,
      hasKey: Boolean(apiKey),
    };
  }

  async setAzureOpenAIConfig(
    input: SetAzureOpenAIProviderConfigInput,
  ): Promise<AzureOpenAIProviderConfig> {
    const endpoint = input.endpoint.trim();
    const deployment = input.deployment.trim();
    const apiVersion =
      input.apiVersion.trim() || DEFAULT_AZURE_OPENAI_API_VERSION;
    const hasApiKeyInput = Object.prototype.hasOwnProperty.call(input, "apiKey");

    // The key change and the settings write happen together under the lock,
    // and the audit event for the key travels with this write only.
    // A folder sync failure after the rename rejects this call although the
    // settings and the key were saved: the admin sees an error for a change
    // that took effect, and the next successful write flushes it.
    await this.serialize(async () => {
      let azureOpenAIKey: "set" | "removed" | undefined;
      if (hasApiKeyInput) {
        const normalized =
          typeof input.apiKey === "string" ? input.apiKey.trim() : null;
        const accessor = this.providerSecretsFor("azure-openai");
        if (normalized && normalized.length > 0) {
          await accessor.set("api-key", normalized);
        } else {
          await accessor.remove("api-key");
        }
        azureOpenAIKey = normalized ? "set" : "removed";
      }
      const current = await this.read();
      await this.writeWithAudit({
        ...current,
        providerConfigs: {
          ...(current.providerConfigs ?? {}),
          azureOpenAI: {
            endpoint,
            deployment,
            apiVersion,
          },
        },
      }, azureOpenAIKey ? { azureOpenAIKey } : {});
    });
    // Saving the settings is an explicit action on Azure OpenAI: it is checked again.
    if (this.scanResultsServed) await this.detectProvider("azure-openai");
    return this.getAzureOpenAIConfig();
  }

  /** The providers the IT policy file allows, as every caller sees them. */
  async listProviders(): Promise<ProviderSummary[]> {
    return applyManagedPolicyToProviders(await this.detectProviders(), this.managedPolicy);
  }

  startMachinePool(input: StartMachinePoolInput) {
    this.requireProviderAllowed("machines");
    return this.machinePool.start(input);
  }

  private async detectProviders(): Promise<ProviderSummary[]> {
    // While the first-launch scan is pending, nothing detects providers
    // except the scan itself, which is bounded and local only. Every caller
    // (app state, Office, the menu bar, schedulers, validators, the Chat
    // preview) gets the scan's own results, or "not checked".
    // After first run, listing serves the scan results until an explicit
    // refresh. Paired machines are checked live because workers and pools
    // can go offline independently of an app action.
    const persisted = await this.read();
    if (this.scanResultsServed || persisted.firstRunScan === "pending") {
      return Promise.all(providerCatalog.map(async (provider) => {
        if (provider.id === "machines" && !this.providerListFactory && persisted.firstRunScan !== "pending" &&
            managedProviderAllowed(this.managedPolicy, "machines")) {
          return this.checkProviderEntry(provider, undefined, undefined);
        }
        return this.modelScanProviders.get(provider.id) ?? {
          ...provider,
          status: "not-checked",
          detail: "Not checked yet. The first-launch scan checks it.",
          models: [],
        };
      }));
    }
    if (this.providerListFactory) {
      return this.providerListFactory();
    }

    let azureOpenAIConfig: AzureOpenAIProviderConfig | undefined;
    let azureOpenAIConfigError: string | undefined;
    try {
      azureOpenAIConfig = await this.getAzureOpenAIConfig();
    } catch (error) {
      azureOpenAIConfigError = error instanceof Error ? error.message : String(error);
    }

    return Promise.all(
      providerCatalog.map(async (provider) => this.checkProviderEntry(provider, azureOpenAIConfig, azureOpenAIConfigError)),
    );
  }

  /**
   * A Microsoft sign-in failure as the admin reads it: a network failure
   * names login.microsoftonline.com, whether a system proxy is set and the
   * fix; anything else keeps the MSAL mapping.
   */
  private async signInFailure(error: unknown, registration: Parameters<typeof humanizeMsalError>[1]): Promise<Error> {
    const network = await describeNetworkFailure({ what: "Microsoft sign-in", url: "https://login.microsoftonline.com/", error, ...(this.resolveProxy ? { resolveProxy: this.resolveProxy } : {}) });
    return new Error(network ?? humanizeMsalError(error, registration));
  }

  /**
   * Checks one provider again because the admin asked from its row (Retry
   * and Scan again in Chat's model choice), the same full check selecting
   * it runs. The other providers' results are kept, the active provider is
   * not changed, and an endpoint outside this device that the scan did not
   * contact is refused rather than contacted.
   */
  async recheckProvider(providerId: ProviderId): Promise<void> {
    if (!isProviderId(providerId)) throw new Error(`Unknown provider: ${String(providerId)}`);
    this.requireProviderAllowed(providerId);
    if ((await this.read()).firstRunScan === "pending") {
      throw new Error("The first-launch scan is still checking this device. Finish or skip it, then try again.");
    }
    const served = this.scanResultsServed ? this.modelScanProviders.get(providerId) : undefined;
    if (served?.notContacted) {
      throw new Error(served.detail ?? "This provider is set to an endpoint outside this device, so it is not checked here. Check it in Settings, Providers.");
    }
    if (providerId === "windows-ai") refreshWindowsAiPackage();
    // Without served results every app state read checks all providers in
    // full already, so the read that follows is the check; nothing runs twice.
    if (!this.scanResultsServed) return;
    // While scan results are served, a local runtime is checked like the scan
    // checks it: an endpoint now set outside this device is served as not
    // contacted instead of being contacted.
    await this.detectProvider(providerId, { localOnly: true });
  }

  /** Set when a scan, Retry or Start is asked for and when the first-run scan completes; cleared by `refreshProviders`. */
  private scanResultsServed = false;

  /**
   * Checks one provider in full because the admin acted on it. After the
   * first run, while the scan results are served, the result replaces that
   * provider's entry and no other provider is checked.
   */
  private async detectProvider(id: ProviderId, options: { localOnly?: boolean } = {}): Promise<ProviderSummary | undefined> {
    // While the scan is pending nothing but the scan detects, and without
    // served results listing already checks every provider in full.
    if (!this.scanResultsServed) {
      return (await this.listProviders()).find((entry) => entry.id === id);
    }
    let summary: ProviderSummary | undefined;
    if (this.providerListFactory) {
      summary = (await this.providerListFactory()).find((entry) => entry.id === id);
    } else {
      const entry = providerCatalog.find((provider) => provider.id === id)!;
      let config: AzureOpenAIProviderConfig | undefined;
      let configError: string | undefined;
      if (id === "azure-openai") {
        try {
          config = await this.getAzureOpenAIConfig();
        } catch (error) {
          configError = error instanceof Error ? error.message : String(error);
        }
      }
      summary = await this.checkProviderEntry(entry, config, configError, options);
    }
    if (summary) this.modelScanProviders.set(id, summary);
    // The same policy view every listing gets: a provider it does not allow is not found.
    return summary ? applyManagedPolicyToProviders([summary], this.managedPolicy)[0] : undefined;
  }

  /**
   * The admin asked to refresh providers: listing checks every provider in
   * full again from the next read. While the first-run scan is pending it
   * changes nothing.
   */
  async refreshProviders(): Promise<void> {
    refreshWindowsAiPackage();
    this.scanResultsServed = false;
  }

  private settingUpWindowsAi = false;
  async setupWindowsAi(confirm: ConfirmWindowsAi): Promise<void> {
    this.requireProviderAllowed("windows-ai");
    if (process.platform !== "win32") throw new Error("Windows AI requires Windows 11.");
    if ((await this.read()).firstRunScan === "pending") throw new Error("Finish the model scan before setting up Windows AI.");
    if (this.settingUpWindowsAi) throw new Error("Windows AI setup is already running. Check Windows Update, then refresh providers.");
    this.settingUpWindowsAi = true;
    try {
      const provider = providerCatalog.find(entry => entry.id === "windows-ai")!;
      const checked = await setupWindowsAi(provider, confirm);
      if (this.scanResultsServed) this.modelScanProviders.set(provider.id, checked);
    } finally {
      this.settingUpWindowsAi = false;
    }
  }

  /** One provider's existing check, the same one `listProviders` runs. */
  private async checkProviderEntry(
    provider: ProviderSummary,
    azureOpenAIConfig: AzureOpenAIProviderConfig | undefined,
    azureOpenAIConfigError: string | undefined,
    options: { localOnly?: boolean } = {},
  ): Promise<ProviderSummary> {
    // `localOnly`: a local runtime set to an endpoint outside this device is not contacted.
    const local = options.localOnly ? { localOnly: true } : {};
    try {
      if (provider.id === "ollama") return await checkOllama(provider, local);
      if (provider.id === "windows-ai" && managedProviderAllowed(this.managedPolicy, provider.id)) return await checkWindowsAi(provider);
      if (provider.id === "apple-foundation") return await checkAppleFoundation(provider);
      if (provider.id === "lm-studio") return await checkLmStudio(provider, local);
      if (provider.id === "lemonade") return await checkLemonade(provider, local);
      if (provider.id === "machines") return managedProviderAllowed(this.managedPolicy, "machines")
        ? await this.machinesProvider.check() : provider;
      if (provider.id === "anthropic") return await checkClaudeCode(provider);
      if (provider.id === "openai") return await checkCodex(provider);
      if (provider.id === "copilot" || provider.id === "gemini") return await checkAdditionalCli(provider);
      if (provider.id === "azure-openai") {
        if (azureOpenAIConfigError) {
          return {
            ...provider,
            status: "error",
            checkFailed: true,
            detail: azureOpenAIConfigError,
            models: [],
          };
        }
        return await checkAzureOpenAI(
          provider,
          azureOpenAIConfig ?? this.emptyAzureOpenAIConfig(),
        );
      }
      return provider;
    } catch (error) {
      // A single provider check must never abort the whole app state.
      // Tenant connection reads app state, so a probing failure here used
      // to surface as a failed sign-in (e.g. a Windows spawn EINVAL).
      return {
        ...provider,
        status: "error",
        checkFailed: true,
        detail:
          error instanceof Error
            ? error.message
            : `${provider.name} could not be checked. Refresh providers to retry.`,
        models: [],
      };
    }
  }

  /** The first-launch scan's checks, built on `checkProviderEntry`. */
  private async modelScanChecks(found: Map<ProviderId, ProviderSummary>): Promise<ModelScanCheck[]> {
    const offer = (summary: ProviderSummary): ProviderSummary => {
      // Keep the raw check for provider listing. Apply policy before offering a signed-in CLI.
      // Copilot's installation-only result cannot establish whether its model is allowed by the account.
      if (summary.isLocal || summary.cli?.state !== "ready") return summary;
      return applyManagedPolicyToProviders([summary], this.managedPolicy)[0] ?? summary;
    };
    return buildModelScanChecks({
      // The scan checks and offers only providers the IT policy file allows.
      catalog: providerCatalog.filter((provider) => managedProviderAllowed(this.managedPolicy, provider.id)),
      check: async (providerId, signal, timeoutMs) => {
        // Tests and smoke runs inject the provider list, as for listProviders.
        if (this.providerListFactory) {
          const listed = (await this.providerListFactory()).find((provider) => provider.id === providerId);
          if (!listed) throw new Error(`${providerId} is not listed.`);
          found.set(providerId, listed);
          return offer(listed);
        }
        const entry = providerCatalog.find((provider) => provider.id === providerId)!;
        // Azure OpenAI's check reads the saved configuration and its key from
        // the OS keychain, inside its own bounded check: a stalled keychain
        // read times out as could not check and holds up no other check.
        const summary = await scanProviderCheck(entry, {
          signal,
          timeoutMs,
          azure: async () => checkAzureOpenAI(entry, await this.getAzureOpenAIConfig()),
          machines: async () => this.machinesProvider.check(signal),
        });
        found.set(providerId, summary);
        return offer(summary);
      },
    });
  }

  /**
   * Scans this device for models and AI tools (SPEC.md 4a, first launch),
   * reporting each check as it resolves, then applies the provider rules:
   * a ready local provider is selected for an admin who never chose one;
   * hosted providers are only offered.
   */
  async scanModels(onProbe?: (probe: ModelScanProbe) => void): Promise<ModelScanResult> {
    // From the moment a scan is asked for, listing serves scan results: a
    // read that overlaps the scan (app state, a background tick) runs no
    // detection of its own and contacts nothing the scan leaves alone.
    this.scanResultsServed = true;
    // One scan at a time: a second request while one is queued or running
    // shares it. Each subscriber gets every progress event, including the
    // ones sent before it joined, so a second window or Scan again misses
    // nothing.
    const shared = this.sharedModelScan;
    if (shared) {
      if (onProbe) {
        for (const probe of shared.emitted) onProbe(probe);
        shared.subscribers.add(onProbe);
      }
      return shared.promise;
    }
    const next: { subscribers: Set<(probe: ModelScanProbe) => void>; emitted: ModelScanProbe[]; promise: Promise<ModelScanResult> } = {
      subscribers: new Set(onProbe ? [onProbe] : []),
      emitted: [],
      promise: Promise.resolve(undefined as never),
    };
    next.promise = this.exclusiveModelScan(() =>
      this.runModelScanOnce((probe) => {
        next.emitted.push(probe);
        for (const subscriber of next.subscribers) subscriber(probe);
      }),
    ).finally(() => {
      if (this.sharedModelScan === next) this.sharedModelScan = undefined;
    });
    this.sharedModelScan = next;
    return next.promise;
  }

  private sharedModelScan:
    | { subscribers: Set<(probe: ModelScanProbe) => void>; emitted: ModelScanProbe[]; promise: Promise<ModelScanResult> }
    | undefined;
  private modelScanQueue: Promise<unknown> = Promise.resolve();
  private modelScanGeneration = 0;

  /** Scan, Retry and Start rescans run one at a time, in the order they were asked for. */
  private exclusiveModelScan<T>(task: () => Promise<T>): Promise<T> {
    const run = this.modelScanQueue.catch(() => undefined).then(task);
    this.modelScanQueue = run.catch(() => undefined);
    return run;
  }
  /** What the latest scan found, served by `listProviders` while the first-run scan is pending. */
  private modelScanProviders = new Map<ProviderId, ProviderSummary>();

  private async runModelScanOnce(onProbe?: (probe: ModelScanProbe) => void): Promise<ModelScanResult> {
    const startedAt = this.clock().toISOString();
    const found = new Map<ProviderId, ProviderSummary>();
    const probes = await runModelScan({ checks: await this.modelScanChecks(found), ...(onProbe ? { onProbe } : {}) });
    this.modelScanProviders = scanResultsFor(found, probes);
    // Every scan, a manual one after a restart included, leaves listing on
    // its bounded results until the admin refreshes providers.
    this.scanResultsServed = true;
    const outcome = await this.applyModelScanOutcome([...found.values()]);
    return { probes, outcome, startedAt, finishedAt: this.clock().toISOString(), generation: ++this.modelScanGeneration };
  }

  /**
   * Runs one check again with a longer timeout, and the others with the
   * scan timeout, then applies the outcome: a check that now succeeds can
   * change what the scan leads with.
   */
  async retryModelScanProbe(providerId: ProviderId): Promise<ModelScanResult> {
    if (!isProviderId(providerId)) throw new Error(`Unknown provider: ${String(providerId)}`);
    this.scanResultsServed = true;
    return this.exclusiveModelScan(() => this.retryModelScanProbeNow(providerId));
  }

  private async retryModelScanProbeNow(providerId: ProviderId): Promise<ModelScanResult> {
    const startedAt = this.clock().toISOString();
    const found = new Map<ProviderId, ProviderSummary>();
    const checks = await this.modelScanChecks(found);
    if (!checks.some((entry) => entry.providerId === providerId)) throw new Error(`${providerId} is not checked on this device.`);
    if (providerId === "windows-ai") refreshWindowsAiPackage();
    const retryMs = providerId === "windows-ai" ? WINDOWS_AI_RETRY_MS : MODEL_SCAN_RETRY_TIMEOUT_MS;
    const probes = await Promise.all(
      checks.map((check) => runScanCheck(check, check.providerId === providerId ? retryMs : MODEL_SCAN_TIMEOUT_MS)),
    );
    this.modelScanProviders = scanResultsFor(found, probes);
    this.scanResultsServed = true;
    const outcome = await this.applyModelScanOutcome([...found.values()]);
    return { probes, outcome, startedAt, finishedAt: this.clock().toISOString(), generation: ++this.modelScanGeneration };
  }

  private async applyModelScanOutcome(providers: ProviderSummary[]): Promise<ModelScanOutcome> {
    return this.serialize(async () => {
      const current = await this.read();
      const outcome = scanOutcome(applyManagedPolicyToProviders(providers, this.managedPolicy), {
        activeProviderId: current.activeProviderId,
        // The policy's provider stays selected: another ready one is only offered.
        providerChosenByUser: current.providerChosenByUser !== false || Boolean(this.managedPolicy?.values.defaultProvider),
        ...(current.activeModelByProviderId ? { activeModelByProviderId: current.activeModelByProviderId } : {}),
      });
      const select = outcome.kind === "local-selected";
      // OpenAdmin 8B is preferred when it is pulled and the admin never chose a provider or model.
      const setModel =
        (outcome.kind === "local-selected" || outcome.kind === "local-ready") &&
        current.providerChosenByUser === false &&
        Boolean(outcome.model) &&
        !current.activeModelByProviderId?.[outcome.providerId];
      if (!select && !setModel) return outcome;
      const providerId = (outcome as { providerId: ProviderId }).providerId;
      const updated: PersistedState = {
        ...current,
        ...(select ? { activeProviderId: providerId, providerAutoSelection: { providerId, noticeDismissed: false } } : {}),
        ...(setModel ? { activeModelByProviderId: { ...current.activeModelByProviderId, [providerId]: (outcome as { model: string }).model } } : {}),
      };
      await this.write(updated);
      console.info(`[providers] model scan selected local provider ${providerId}`);
      return outcome;
    });
  }

  /**
   * Starts Ollama or LM Studio for the admin from the scan, waits for its
   * loopback endpoint, then scans again so the outcome follows the
   * provider rules. An endpoint off this device is never started or called.
   */
  async startLocalRuntime(providerId: ProviderId): Promise<{ started: boolean; message?: string; scan?: ModelScanResult }> {
    if (providerId !== "ollama" && providerId !== "lm-studio") {
      throw new Error("Only Ollama and LM Studio can be started from the scan.");
    }
    // All of Start runs in the scan queue: two windows never spawn the same
    // runtime twice, and the scan after it is a fresh one that starts once
    // the runtime answers, never a scan already running from before.
    this.scanResultsServed = true;
    return this.exclusiveModelScan(() => this.startLocalRuntimeNow(providerId));
  }

  private async startLocalRuntimeNow(providerId: "ollama" | "lm-studio"): Promise<{ started: boolean; message?: string; scan?: ModelScanResult }> {
    const endpoint = (providerId === "ollama" ? resolveOllamaEndpoint() : resolveLmStudioEndpoint()).replace(/\/$/, "");
    const local = (providerId === "ollama" ? classifyOllamaEndpoint(endpoint) : classifyLmStudioEndpoint(endpoint)).isLocal;
    const name = providerId === "ollama" ? "Ollama" : "LM Studio";
    const manualCommand = providerId === "ollama" ? "ollama serve" : "lms server start";
    if (!local) {
      return { started: false, message: `${name} is set to ${endpoint}, outside this device. The scan only starts runtimes on this device.` };
    }
    const readyUrl = runtimeReadyUrl(providerId, endpoint);
    // A redirect from the runtime's address is never followed, so it is never proof the runtime is up.
    let redirected = false;
    const isUp = async () => {
      try {
        const response = await fetch(readyUrl, { signal: AbortSignal.timeout(1_000), redirect: modelServerRedirect(readyUrl) });
        if (isRefusedRedirect(response, readyUrl)) {
          redirected = true;
          return false;
        }
        return response.ok;
      } catch {
        return false;
      }
    };
    // Already answering, for example started by an earlier Start from another window: nothing is spawned.
    if (!(await isUp())) {
      // Something already answers there, with a redirect: nothing is started, and the reason is shown.
      if (redirected) return { started: false, message: redirectRefusedDetail(name, readyUrl) };
      const launch = await runtimeLaunch(providerId);
      const result = await startLocalRuntime({
        name,
        manualCommand,
        launch,
        appWithoutCommand: !launch && providerId === "lm-studio" && (await lmStudioAppInstalled()),
        host: endpointHost(endpoint),
        // The shared CLI launcher hides the console window on Windows and refuses a batch launcher it cannot resolve, with a reason.
        spawn: (launch) =>
          new Promise<void>((resolve, reject) => {
            const { child, error } = cliSpawn(launch.command, launch.args, { detached: true, stdio: "ignore", windowsHide: true });
            if (!child) {
              reject(error);
              return;
            }
            child.once("error", reject);
            child.once("spawn", () => {
              child.unref();
              resolve();
            });
          }),
        isUp,
      });
      // A failed start returns its failure as it is; only a started runtime is scanned again.
      if (!result.started) return { started: false, message: redirected ? redirectRefusedDetail(name, readyUrl) : result.message };
    }
    return { started: true, scan: await this.runModelScanOnce() };
  }


  /**
   * The first-launch scan was finished or skipped; it does not show again.
   * `microsoftStepPending` keeps Connect Microsoft 365 for later, when the
   * scan left for provider setup instead of Chat.
   */
  async completeFirstRunScan(options: { microsoftStepPending?: boolean } = {}): Promise<AppState> {
    await this.serialize(async () => {
      const current = await this.read();
      if (current.firstRunScan !== "pending") return;
      const { firstRunScan: _done, ...rest } = current;
      await this.write(options.microsoftStepPending === true ? { ...rest, firstRunMicrosoftStep: "pending" } : rest);
      // Leaving the scan (Continue, Preview, Open chat) runs no discovery:
      // the scan results stay what listing serves this session.
      this.scanResultsServed = true;
    });
    this.emitStateChanged("first-run-scan-completed");
    return this.getAppState();
  }

  /** The deferred Connect Microsoft 365 step was shown and left; it does not show again on its own. */
  /**
   * One-time upgrade: pilot mode and its sample data were removed
   * (maintainer decision, 2026-11-09). A sample tenant left by an earlier
   * version goes through the same removal as Disconnect, which deletes its
   * runs, conversations, cache and organization, and the app says so once.
   * Idempotent: with no sample tenant left it does nothing.
   */
  async removeLegacySampleData(): Promise<boolean> {
    const sample = (await this.read()).tenants.find(isLegacySampleTenant);
    if (!sample) return false;
    await this.disconnectTenant(sample.id);
    await this.serialize(async () => {
      const persisted = await this.read();
      await this.write({ ...persisted, sampleDataRemovedNotice: true });
    });
    this.emitStateChanged("sample-data-removed");
    return true;
  }

  /** The notice about removed sample data was shown. */
  async dismissSampleDataRemovedNotice(): Promise<AppState> {
    await this.serialize(async () => {
      const current = await this.read();
      if (current.sampleDataRemovedNotice !== true) return;
      const { sampleDataRemovedNotice: _shown, ...rest } = current;
      await this.write(rest);
    });
    return this.getAppState();
  }

  async completeFirstRunMicrosoftStep(): Promise<AppState> {
    await this.serialize(async () => {
      const current = await this.read();
      if (current.firstRunMicrosoftStep !== "pending") return;
      const { firstRunMicrosoftStep: _done, ...rest } = current;
      await this.write(rest);
    });
    this.emitStateChanged("first-run-microsoft-step-completed");
    return this.getAppState();
  }

  async saveFirstRunCheckpoint(value: unknown): Promise<AppState> {
    const checkpoint = parseFirstRunCheckpoint(value);
    if (value !== null && !checkpoint) throw new Error("The first run checkpoint is invalid.");
    await this.serialize(async () => {
      const current = await this.read();
      const next = { ...current };
      delete next.firstRunCheckpoint;
      if (checkpoint) {
        next.firstRunCheckpoint = checkpoint;
        if (next.firstRunScan === "pending") this.scanResultsServed = true;
        delete next.firstRunScan;
        delete next.firstRunMicrosoftStep;
      }
      await this.write(next);
    });
    this.emitStateChanged("first-run-checkpoint-changed");
    return this.getAppState();
  }

  async testProvider(
    providerId: ProviderId,
    model?: string,
  ): Promise<ProviderTestResult> {
    if (!isProviderId(providerId)) {
      throw new Error(`Unknown provider: ${String(providerId)}`);
    }
    this.requireProviderAllowed(providerId);
    // While the first-launch scan is pending nothing but the scan touches a
    // provider, so no test prompt is sent from a second window or over IPC.
    if ((await this.read()).firstRunScan === "pending") {
      return { providerId, ok: false, message: "The first-launch scan is still checking this device. Finish or skip it, then test again." };
    }
    // Testing is an explicit action on this provider: it is checked in full.
    const provider = await this.detectProvider(providerId);
    if (!provider) {
      throw new Error(`Provider not found: ${providerId}`);
    }
    // A test prompt needs a real ready status; a provider that was not
    // checked, is missing or failed its check is not tested. Azure OpenAI is
    // "available" once configured. Gemini CLI's sign-in is only known after
    // a request, so an installed CLI is tested, also after a failed request
    // (that is how a fixed sign-in is confirmed); the installed CLI reports
    // its model, a failed or missing one reports none.
    const providerReady =
      provider.status === "connected" ||
      (provider.id === "azure-openai" && provider.status === "available") ||
      (provider.id === "gemini" &&
        (provider.status === "available" || provider.status === "error") &&
        provider.models.length > 0 &&
        provider.cli?.state !== "unsupported-version");
    if (!providerReady) {
      return {
        providerId,
        ok: false,
        message: provider.detail ?? `${provider.name} is not connected.`,
      };
    }
    const selectedModel = model ?? provider.defaultModel ?? provider.models[0];
    if (selectedModel && provider.models.length > 0 && !provider.models.includes(selectedModel)) {
      throw new Error(
        `Model "${selectedModel}" is not available for ${provider.name}.`,
      );
    }

    const startedAt = Date.now();
    if (providerId === "azure-openai") {
      try {
        const probe = await probeAzureOpenAi(
          await this.azureOpenAIRuntimeOptions(selectedModel),
        );
        return {
          providerId,
          ok: probe.ready,
          model: probe.model,
          durationMs: probe.durationMs,
          message: probe.ready
            ? `${provider.name} returned a minimal chat completion.`
            : probe.detail,
        };
      } catch (error) {
        return {
          providerId,
          ok: false,
          durationMs: Date.now() - startedAt,
          message: error instanceof Error ? error.message : String(error),
        };
      }
    }

    const llm = providerId === "gemini" ? createGeminiLlm({ defaultModel: selectedModel }) : await this.buildLlm(providerId, selectedModel);
    if (!llm.available) {
      return {
        providerId,
        ok: false,
        message: `${provider.name} is not available to the runtime.`,
      };
    }
    try {
      const completion = await llm.complete({
        ...(selectedModel ? { model: selectedModel } : {}),
        system:
          "Connectivity smoke test. Reply with exactly: OPENADMINOS_PROVIDER_OK",
        prompt: "Reply with exactly: OPENADMINOS_PROVIDER_OK",
        // Room for models that always reason first (gpt-oss at low effort
        // uses about 20 tokens here) to also write the reply.
        maxTokens: 64,
      });
      const normalized = completion.text.trim();
      const ok = normalized.includes("OPENADMINOS_PROVIDER_OK");
      return {
        providerId,
        ok,
        model: completion.model,
        durationMs: Date.now() - startedAt,
        message: ok
          ? `${provider.name} returned a valid smoke-test response.`
          : `${provider.name} responded, but not with the expected smoke-test text.`,
      };
    } catch (error) {
      return {
        providerId,
        ok: false,
        durationMs: Date.now() - startedAt,
        message: error instanceof Error ? error.message : String(error),
      };
    } finally {
      // Gemini's sign-in is only known from a request, and the request just
      // ran: while listing serves cached results, check Gemini again so
      // Settings shows what the Test found, success or failure.
      if (providerId === "gemini" && this.scanResultsServed) await this.detectProvider("gemini").catch(() => undefined);
    }
  }

  async listIntuneChatConversations(): Promise<IntuneChatConversation[]> {
    return this.chatService.listIntuneChatConversations();
  }

  async searchIntuneChatConversations(query: string): Promise<IntuneChatConversation[]> {
    return this.chatService.searchIntuneChatConversations(query);
  }

  async renameIntuneChatConversation(
    conversationId: string,
    title: string,
  ): Promise<IntuneChatConversation> {
    return this.chatService.renameIntuneChatConversation(conversationId, title);
  }

  async setIntuneChatConversationPinned(
    conversationId: string,
    pinned: boolean,
  ): Promise<IntuneChatConversation> {
    return this.chatService.setIntuneChatConversationPinned(conversationId, pinned);
  }

  async deleteIntuneChatConversation(conversationId: string): Promise<void> {
    await this.chatService.deleteIntuneChatConversation(conversationId);
    this.chatAttempts.invalidate(conversationId);
    this.emitStateChanged("chat-history-changed");
  }

  async getIntuneChatMessages(conversationId: string): Promise<IntuneChatMessage[]> {
    return this.chatService.getIntuneChatMessages(conversationId);
  }

  async listTenantGroups(): Promise<TenantGroup[]> {
    return this.chatService.listTenantGroups();
  }

  async saveTenantGroup(input: {
    id?: string;
    name: string;
    tenantIds: string[];
  }): Promise<TenantGroup> {
    return this.chatService.saveTenantGroup(input);
  }

  async deleteTenantGroup(id: string): Promise<void> {
    return this.chatService.deleteTenantGroup(id);
  }

  async listSavedMultiTenantQueries(): Promise<SavedMultiTenantQuery[]> {
    return this.chatService.listSavedMultiTenantQueries();
  }

  async preflightMultiTenantIntuneChat(
    input: PreflightMultiTenantChatInput,
  ): Promise<TenantScopePreflight> {
    return this.chatService.preflightMultiTenantIntuneChat(input);
  }

  async runMultiTenantIntuneChat(
    input: RunMultiTenantChatInput,
    onEvent?: (event: MultiTenantChatStreamEvent) => void,
    options: { signal?: AbortSignal } = {},
  ): Promise<MultiTenantChatRunResult> {
    return this.chatService.runMultiTenantIntuneChat(input, onEvent, options);
  }

  async streamMultiTenantIntuneChat(
    input: RunMultiTenantChatInput,
    onEvent: (event: MultiTenantChatStreamEvent) => void,
    options: { signal?: AbortSignal } = {},
  ): Promise<MultiTenantChatRunResult> {
    return this.chatService.streamMultiTenantIntuneChat(input, onEvent, options);
  }

  async listMultiTenantChatJobs(): Promise<MultiTenantChatJob[]> {
    return this.chatService.listMultiTenantChatJobs();
  }

  async getMultiTenantChatJob(id: string): Promise<MultiTenantChatJob | undefined> {
    return this.chatService.getMultiTenantChatJob(id);
  }

  async queueMultiTenantAgentBatch(
    input: QueueMultiTenantAgentBatchInput,
  ): Promise<QueueMultiTenantAgentBatchResult> {
    return this.chatService.queueMultiTenantAgentBatch(input);
  }

  async listMultiTenantAgentBatches(): Promise<MultiTenantAgentBatch[]> {
    return this.chatService.listMultiTenantAgentBatches();
  }

  async getMultiTenantAgentBatch(
    id: string,
  ): Promise<MultiTenantAgentBatch | undefined> {
    return this.chatService.getMultiTenantAgentBatch(id);
  }

  async browseGraphCache(input: import("@openadminos/agent-sdk").GraphCachePageRequest) {
    return this.serialize(async () => {
      await this.assertCacheBrowserTenant(input.tenantId);
      return this.requireIntelligenceStore().browseGraphCache(input);
    });
  }

  async readGraphCacheRow(input: import("@openadminos/agent-sdk").GraphCacheDetailRequest) {
    return this.serialize(async () => {
      await this.assertCacheBrowserTenant(input.tenantId);
      return this.requireIntelligenceStore().readGraphCacheRow(input);
    });
  }

  private async assertCacheBrowserTenant(tenantId: string) {
    const persisted = await this.read();
    if (persisted.activeTenantId !== tenantId || !persisted.tenants.some((tenant) => tenant.id === tenantId)) {
      throw new Error("Select the connected organization before browsing its cache.");
    }
    if (!this.tenantLifecycle.isWritable(tenantId)) {
      throw new Error("The organization is disconnecting or is not ready.");
    }
    // Rows stay browsable after a service disconnect, with a note, until the cache is cleared (decided 2026-11-24).
  }

  async getGraphCacheStatus(tenantId?: string): Promise<GraphCacheStatus> {
    return this.chatService.getGraphCacheStatus(tenantId);
  }

  async getDriftTimeline(input: DriftTimelineInput): Promise<DriftTimelineResult> {
    return this.driftService.getDriftTimeline(input);
  }

  async getDriftEntryDetail(
    input: DriftEntryDetailInput,
  ): Promise<DriftEntryDetail> {
    return this.driftService.getDriftEntryDetail(input);
  }

  async getDriftObjectHistory(
    input: DriftObjectHistoryInput,
  ): Promise<DriftObjectHistoryResult> {
    return this.driftService.getDriftObjectHistory(input);
  }

  async getDriftStatus(tenantId: string): Promise<DriftStatus> {
    return this.driftService.getDriftStatus(tenantId);
  }

  async listDriftBaselines(input: ListDriftBaselinesInput): Promise<DriftBaseline[]> {
    return this.driftService.listBaselines(input);
  }

  async createDriftBaseline(input: CreateDriftBaselineInput): Promise<DriftBaseline> {
    return this.driftService.createBaseline(input);
  }

  async renameDriftBaseline(input: RenameDriftBaselineInput): Promise<DriftBaseline> {
    return this.driftService.renameBaseline(input);
  }

  async retireDriftBaseline(input: RetireDriftBaselineInput): Promise<DriftBaseline> {
    return this.driftService.retireBaseline(input);
  }

  async getDriftBaselineDrift(
    input: DriftBaselineDriftInput,
  ): Promise<DriftBaselineDriftResult> {
    return this.driftService.getBaselineDrift(input);
  }

  async getDriftTimeCompare(
    input: DriftTimeCompareInput,
  ): Promise<DriftTimeCompareResult> {
    return this.driftService.getTimeCompare(input);
  }

  async getDriftTenantCompare(
    input: DriftTenantCompareInput,
  ): Promise<DriftTenantCompareResult> {
    return this.driftService.getTenantCompare(input);
  }

  async buildDriftBaselineExport(input: {
    tenantId: string;
    baselineId?: string;
  }): Promise<DriftBaselineExportBundle> {
    return this.driftService.buildBaselineExport(input);
  }

  async getDriftBundleCompare(
    input: DriftBundleCompareInput,
  ): Promise<DriftBundleCompareResult> {
    return this.driftService.compareTenantToBundle(input);
  }

  async getFleetDriftStatus(
    input: FleetDriftStatusInput,
  ): Promise<FleetDriftStatusResult> {
    return this.driftService.getFleetDriftStatus(input);
  }

  async startBaselineRollback(input: StartBaselineRollbackInput): Promise<RunRecord> {
    if (this.localResetStarted) throw new LocalResetInProgressError();
    const built = await this.driftService.buildBaselineRollbackPlan(input);
    // A reset may have started while the plan was built.
    if (this.localResetStarted) throw new LocalResetInProgressError();
    return this.runService.startRollbackRun({
      tenantId: built.tenantId,
      baselineId: built.baselineId,
      plan: {
        summary: built.draft.summary,
        confirmationPhrase: built.draft.confirmationPhrase,
        actions: built.draft.actions,
      },
      requiredScopes: built.draft.requiredScopes,
      manualCount: built.draft.manual.length,
    });
  }

  async getGraphCacheRefreshSchedule(
    tenantId?: string,
  ): Promise<GraphCacheRefreshScheduleSettings> {
    return this.chatService.getGraphCacheRefreshSchedule(tenantId);
  }

  async setGraphCacheRefreshSchedule(
    input: SetGraphCacheRefreshScheduleInput,
  ): Promise<GraphCacheRefreshScheduleSettings> {
    const persisted = await this.read();
    this.resolveTenant(persisted, input.tenantId);
    return this.chatService.setGraphCacheRefreshSchedule(input);
  }

  async getLocalDataSummary(tenantId?: string): Promise<LocalDataSummary> {
    const [summary, persisted] = await Promise.all([
      this.chatService.getLocalDataSummary(tenantId),
      this.read(),
    ]);
    return this.withRunHistorySummary(summary, persisted);
  }

  async clearIntuneChatHistory(): Promise<LocalDataSummary> {
    const summary = await this.chatService.clearIntuneChatHistory();
    this.chatAttempts.invalidate(undefined, true);
    this.emitStateChanged("chat-history-changed");
    const persisted = await this.read();
    return this.withRunHistorySummary(summary, persisted);
  }

  async clearGraphCache(tenantId?: string): Promise<LocalDataSummary> {
    const summary = await this.chatService.clearGraphCache(tenantId);
    const persisted = await this.read();
    return this.withRunHistorySummary(summary, persisted);
  }

  async getRunHistoryRetentionSettings(): Promise<RunHistoryRetentionSettings> {
    const persisted = await this.read();
    return this.normalizeRunHistoryRetentionSettings(persisted.runHistoryRetention);
  }

  async setRunHistoryRetentionSettings(
    input: SetRunHistoryRetentionSettingsInput,
  ): Promise<RunHistoryRetentionSettings> {
    const settings = this.normalizeRunHistoryRetentionInput(input, new Date().toISOString());
    await this.serialize(async () => {
      const persisted = await this.read();
      await this.write({
        ...persisted,
        runHistoryRetention: settings,
      });
    });
    return settings;
  }

  async pruneRunHistoryNow(): Promise<RunHistoryPruneResult> {
    return this.pruneRunHistory("manual");
  }

  async getDriftRetentionSettings(): Promise<DriftRetentionSettings> {
    const persisted = await this.read();
    return this.normalizeDriftRetentionSettings(persisted.driftRetentionDays);
  }

  async setDriftRetentionSettings(
    input: SetDriftRetentionSettingsInput,
  ): Promise<DriftRetentionSettings> {
    const settings = this.normalizeDriftRetentionInput(input, new Date().toISOString());
    await this.serialize(async () => {
      const persisted = await this.read();
      await this.write({
        ...persisted,
        driftRetentionDays: settings,
      });
    });
    return settings;
  }

  async pruneDriftHistoryNow(): Promise<DriftHistoryPruneResult> {
    return this.pruneDriftHistory("manual");
  }

  async exportAuditLog(input: ExportAuditLogInput): Promise<AuditLogExportResult> {
    if (input.format !== "json" && input.format !== "csv") {
      throw new Error("Audit log export format must be json or csv.");
    }
    const fromMs = parseAuditExportBoundary(input.from, "from");
    const toMs = parseAuditExportBoundary(input.to, "to");
    if (fromMs !== undefined && toMs !== undefined && fromMs > toMs) {
      throw new Error("Audit log export from date must be before the to date.");
    }

    // Records what a state written by an earlier version still shows;
    // after that, every event was recorded when it happened. Under the
    // state lock, so no write lands between the read and the record: the
    // export records the latest state, never an older one over a newer
    // failure. A failed integrity check keeps its own message; any other
    // failure says that nothing was exported and what to do.
    const { persisted, stored } = await this.serialize(async () => {
      const persisted = await this.read();
      try {
        this.recordAuditLog(persisted);
        return { persisted, stored: this.auditLog.readVerified() };
      } catch (error) {
        if (error instanceof AuditLogIntegrityError) throw error;
        throw new Error(
          `The audit log could not be read or brought up to date, so nothing was exported. ${errorText(error)} Check free disk space and permissions of the OpenAdminOS data folder, then export again.`,
          { cause: error },
        );
      }
    });
    const retentionPolicy = this.normalizeRunHistoryRetentionSettings(
      persisted.runHistoryRetention,
    );
    const generatedAt = new Date().toISOString();
    // Only events of a run: classified by who started it, recorded on the
    // event or, for an event recorded without one, taken from the run.
    // Events of no run, such as a refused gateway request, are left out.
    const initiatorByRun = new Map(persisted.runs.map((run) => [run.id, runInitiator(run)]));
    const filteredEvents = stored.events.filter((event) => {
      if (!auditEventWithinRange(event, fromMs, toMs)) return false;
      if (!input.notStartedByPerson) return true;
      if (!event.runId) return false;
      const initiator = event.initiator ?? initiatorByRun.get(event.runId);
      return initiator !== undefined && initiator !== "person";
    }).map(({ sha256: _stored, ...event }) => event);
    const { events, finalHash } = applyAuditHashChain(filteredEvents);
    const common = {
      generatedAt,
      ...(input.from ? { from: input.from } : {}),
      ...(input.to ? { to: input.to } : {}),
      ...(input.notStartedByPerson ? { notStartedByPerson: true } : {}),
      retentionPolicy,
      ...(persisted.lastRunHistoryPrune
        ? { lastPruneResult: persisted.lastRunHistoryPrune }
        : {}),
      events,
      finalHash,
      storedChain: stored.chain,
    };
    const content =
      input.format === "json"
        ? serializeAuditLogJson(common)
        : serializeAuditLogCsv(common);
    return {
      format: input.format,
      suggestedName: auditLogSuggestedName(input.format, generatedAt),
      mimeType: input.format === "json" ? "application/json" : "text/csv",
      content,
      generatedAt,
      eventCount: events.length,
      hashChain: {
        algorithm: "sha256",
        startHash: AUDIT_CHAIN_START_HASH,
        finalHash,
      },
      ...(input.from ? { from: input.from } : {}),
      ...(input.to ? { to: input.to } : {}),
    };
  }

  async pruneRunHistory(
    trigger: RunHistoryPruneTrigger,
  ): Promise<RunHistoryPruneResult> {
    // Audit rows have their own retention window, pruned with run history
    // at startup, on the scheduler tick and when pruned by hand.
    this.pruneExpiredAuditLog();
    return this.serialize(async () => {
      const persisted = await this.read();
      const policy = this.normalizeRunHistoryRetentionSettings(
        persisted.runHistoryRetention,
      );
      const protectedSets = this.getRunHistoryPruneProtectedRunIds(persisted.runs);
      const prunedAt = new Date().toISOString();
      const base = {
        prunedAt,
        trigger,
        policy,
        beforeCount: persisted.runs.length,
        eligibleCount: Math.max(0, persisted.runs.length - protectedSets.all.size),
        protectedCount: protectedSets.all.size,
        protectedWorkspaceCount: protectedSets.workspace.size,
        protectedActiveCount: protectedSets.active.size,
        protectedAwaitingConfirmationCount: protectedSets.awaitingConfirmation.size,
      };

      if (policy.neverPrune) {
        const result: RunHistoryPruneResult = {
          ...base,
          afterCount: persisted.runs.length,
          prunedCount: 0,
          reason: "Never prune is enabled.",
        };
        if (trigger === "manual") {
          await this.write({ ...persisted, lastRunHistoryPrune: result });
        }
        return result;
      }

      const newestKeptIds =
        policy.keepLastRuns !== undefined
          ? new Set(
              [...persisted.runs]
                .sort((a, b) => runHistorySortMs(b) - runHistorySortMs(a))
                .slice(0, policy.keepLastRuns)
                .map((run) => run.id),
            )
          : undefined;
      const cutoffMs =
        policy.keepDays !== undefined
          ? Date.now() - policy.keepDays * 24 * 60 * 60 * 1000
          : undefined;

      const pruneNowMs = Date.now();
      const pruneCandidates = persisted.runs
        .filter((run) => {
          if (protectedSets.all.has(run.id)) return false;
          if (gatewayRejectionCoolingDown(run, pruneNowMs)) return false;
          const keptByCount = newestKeptIds?.has(run.id) === true;
          const keptByAge =
            cutoffMs !== undefined && runHistorySortMs(run) >= cutoffMs;
          return !keptByCount && !keptByAge;
        })
        .sort((a, b) => runHistorySortMs(a) - runHistorySortMs(b));
      const prunedIds = new Set(pruneCandidates.map((run) => run.id));
      const nextRuns =
        prunedIds.size > 0
          ? persisted.runs.filter((run) => !prunedIds.has(run.id))
          : persisted.runs;
      const result: RunHistoryPruneResult = {
        ...base,
        afterCount: nextRuns.length,
        prunedCount: pruneCandidates.length,
        reason:
          pruneCandidates.length > 0
            ? runHistoryPruneReason(pruneCandidates.length, policy)
            : "No eligible runs exceeded the retention policy.",
        ...(pruneCandidates[0]?.queuedAt
          ? { oldestPrunedQueuedAt: pruneCandidates[0].queuedAt }
          : {}),
        ...(pruneCandidates.at(-1)?.queuedAt
          ? { newestPrunedQueuedAt: pruneCandidates.at(-1)!.queuedAt }
          : {}),
      };

      if (pruneCandidates.length > 0 || trigger === "manual") {
        await this.write({
          ...persisted,
          runs: nextRuns,
          lastRunHistoryPrune: result,
        });
        if (pruneCandidates.length > 0) {
          this.emitStateChanged("run-history-pruned");
        }
      }
      return result;
    });
  }

  async pruneDriftHistory(
    trigger: DriftPruneTrigger,
  ): Promise<DriftHistoryPruneResult> {
    return this.serialize(async () => {
      const persisted = await this.read();
      const policy = this.normalizeDriftRetentionSettings(persisted.driftRetentionDays);
      const prunedAt = new Date().toISOString();
      if (policy.neverPrune) {
        const result: DriftHistoryPruneResult = {
          prunedAt,
          trigger,
          policy,
          snapshotsDeleted: 0,
          versionsDeleted: 0,
          reason: "Never prune is enabled.",
        };
        if (trigger === "manual") {
          await this.write({ ...persisted, lastDriftHistoryPrune: result });
        }
        return result;
      }

      const keepDays = policy.keepDays ?? DEFAULT_DRIFT_RETENTION_SETTINGS.keepDays;
      if (keepDays === undefined) {
        throw new Error("Change-history retention days are not configured.");
      }
      const pruned = this.requireIntelligenceStore().pruneDriftHistory(null, keepDays);
      const deleted = pruned.snapshotsDeleted + pruned.versionsDeleted;
      const result: DriftHistoryPruneResult = {
        prunedAt,
        trigger,
        policy,
        snapshotsDeleted: pruned.snapshotsDeleted,
        versionsDeleted: pruned.versionsDeleted,
        reason:
          deleted > 0
            ? driftPruneReason(pruned, policy)
            : "No change history exceeded the retention policy.",
      };
      if (deleted > 0 || trigger === "manual") {
        await this.write({
          ...persisted,
          lastDriftHistoryPrune: result,
        });
      }
      return result;
    });
  }

  async startGraphCachePreload(options?: import("@openadminos/agent-sdk").RefreshGraphCacheOptions): Promise<void> {
    return this.chatService.startGraphCachePreload(options);
  }
  async cancelGraphCachePreload(tenantId: string): Promise<void> {
    return this.chatService.cancelGraphCachePreload(tenantId);
  }

  async refreshGraphCache(
    options: RefreshGraphCacheOptions = {},
  ): Promise<GraphCacheRefreshResult> {
    return this.chatService.refreshGraphCache(options);
  }

  async prepareRunEvidenceConsent(conversationId: string, content: string, selection: NonNullable<SendIntuneChatMessageInput["runEvidence"]>) {
    return this.chatService.prepareRunEvidenceConsent(conversationId, content, selection);
  }

  async openRunConversation(runId: string) {
    return this.chatService.openRunConversation(runId);
  }

  async previewRunEvidence(conversationId: string, runId: string) {
    return this.chatService.previewRunEvidence(conversationId, runId);
  }

  async previewIntuneChatSend(input: { content: string }): Promise<{ reachesModel: boolean }> {
    return this.chatService.previewIntuneChatSend(input);
  }

  async sendIntuneChatMessage(
    input: SendIntuneChatMessageInput,
  ): Promise<SendIntuneChatMessageResult> {
    return this.chatService.sendIntuneChatMessage(input);
  }

  readonly chatAttempts = new ChatAttempts();

  /** Reserve the stream synchronously, before provider discovery can yield to Stop. */
  startWindowChat(
    owner: number, streamId: string, input: SendIntuneChatMessageInput,
    emit: (event: IntuneChatStreamEvent) => void, changed: (revision: number) => void,
  ): Promise<SendIntuneChatMessageResult> {
    const initial = this.lastReadSnapshot;
    if (!initial || this.localResetStarted) throw new Error("Chat is not ready. Reopen the app before sending.");
    const provider = input.modelOverride?.providerId ?? initial.activeProviderId;
    const authority = chatAuthority(initial, provider, modelFitProviderEndpoint(provider, initial));
    const organizationId = this.activeOrganizationIdOf(initial);
    const current = () => {
      const state = this.lastReadSnapshot;
      return Boolean(state && !this.localResetCommitted &&
        (!state.activeTenantId || this.tenantLifecycle.isWritable(state.activeTenantId)) &&
        this.activeOrganizationIdOf(state) === organizationId &&
        authority.current(state, modelFitProviderEndpoint(provider, state)));
    };
    return this.chatAttempts.start(owner, streamId, input, {
      authority, provider, current, emit, changed,
      run: (onEvent, options) => this.streamIntuneChatMessage(input, onEvent, options),
    });
  }

  recoverInterruptedChat(): void {
    this.intelligenceStore?.interruptChatAttempts(undefined, (id) => this.tenantLifecycle.isWritable(id));
  }

  async streamIntuneChatMessage(
    input: SendIntuneChatMessageInput,
    onEvent: (event: IntuneChatStreamEvent) => void,
    options: IntuneChatStreamOptions = {},
  ): Promise<SendIntuneChatMessageResult> {
    return this.chatService.streamIntuneChatMessage(input, onEvent, options);
  }

  async getSelfTrainingSettings(): Promise<SelfTrainingSettings> {
    return this.chatService.getSelfTrainingSettings();
  }

  async getChatInvestigationSettings(): Promise<ChatInvestigationSettings> {
    return this.chatService.getChatInvestigationSettings();
  }

  async setChatInvestigationMode(
    mode: ChatInvestigationMode,
  ): Promise<ChatInvestigationSettings> {
    return this.chatService.setChatInvestigationMode(mode);
  }

  async setSelfTrainingEnabled(enabled: boolean): Promise<SelfTrainingSettings> {
    return this.chatService.setSelfTrainingEnabled(enabled);
  }

  async listSelfTrainingSuggestions(
    status?: SelfTrainingSuggestionStatus,
  ): Promise<SelfTrainingSuggestion[]> {
    return this.chatService.listSelfTrainingSuggestions(status);
  }

  async approveSelfTrainingSuggestion(id: string): Promise<SelfTrainingSuggestion> {
    return this.localResetGatedWork(() => this.chatService.approveSelfTrainingSuggestion(id));
  }

  async rejectSelfTrainingSuggestion(id: string): Promise<SelfTrainingSuggestion> {
    return this.localResetGatedWork(() => this.chatService.rejectSelfTrainingSuggestion(id));
  }

  async resetSelfTrainingSuggestions(
    input: ResetSelfTrainingInput,
  ): Promise<SelfTrainingSuggestion[]> {
    return this.localResetGatedWork(() => this.chatService.resetSelfTrainingSuggestions(input));
  }

  async listWorkspaces(tenantId?: string): Promise<WorkspaceSummary[]> {
    const persisted = await this.read();
    const resolvedTenant = tenantId ? this.resolveTenant(persisted, tenantId) : undefined;
    return this.requireIntelligenceStore().listWorkspaces(
      tenantNamesById(persisted.tenants),
      resolvedTenant?.id,
    );
  }

  async getWorkspace(id: string): Promise<WorkspaceDetail | undefined> {
    if (!id.trim()) throw new Error("Workspace id is required.");
    const persisted = await this.read();
    return this.requireIntelligenceStore().getWorkspace(
      id,
      tenantNamesById(persisted.tenants),
    );
  }

  async createWorkspace(input: CreateWorkspaceInput): Promise<WorkspaceDetail> {
    const persisted = await this.read();
    const tenant = this.resolveTenant(persisted, input.tenantId);
    return this.requireIntelligenceStore().createWorkspace({
      id: `wksp_${randomUUID()}`,
      tenantId: tenant.id,
      tenantName: tenant.displayName,
      title: normalizeWorkspaceTitle(input.title),
      ...(input.instructions ? { instructions: normalizeWorkspaceInstructions(input.instructions) } : {}),
      now: new Date().toISOString(),
      ...(input.conversationId ? { conversationId: input.conversationId } : {}),
    });
  }

  async updateWorkspace(
    id: string,
    input: UpdateWorkspaceInput,
  ): Promise<WorkspaceDetail> {
    if (!id.trim()) throw new Error("Workspace id is required.");
    const persisted = await this.read();
    return this.requireIntelligenceStore().updateWorkspace({
      id,
      ...(input.title !== undefined ? { title: normalizeWorkspaceTitle(input.title) } : {}),
      ...(input.instructions !== undefined
        ? { instructions: normalizeWorkspaceInstructions(input.instructions) }
        : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      now: new Date().toISOString(),
      tenantNames: tenantNamesById(persisted.tenants),
    });
  }

  async archiveWorkspace(id: string): Promise<WorkspaceSummary> {
    if (!id.trim()) throw new Error("Workspace id is required.");
    const persisted = await this.read();
    return this.requireIntelligenceStore().archiveWorkspace(
      id,
      new Date().toISOString(),
      tenantNamesById(persisted.tenants),
    );
  }

  async deleteWorkspace(id: string): Promise<void> {
    if (!id.trim()) throw new Error("Workspace id is required.");
    this.requireIntelligenceStore().deleteWorkspace(id);
  }

  async addWorkspaceNote(workspaceId: string, content: string): Promise<WorkspaceNote> {
    if (!workspaceId.trim()) throw new Error("Workspace id is required.");
    const trimmed = content.trim();
    if (!trimmed) throw new Error("Workspace note content is required.");
    return this.requireIntelligenceStore().addWorkspaceNote({
      id: `wnote_${randomUUID()}`,
      workspaceId,
      content: trimmed,
      now: new Date().toISOString(),
    });
  }

  async updateWorkspaceNote(noteId: string, content: string): Promise<WorkspaceNote> {
    if (!noteId.trim()) throw new Error("Workspace note id is required.");
    const trimmed = content.trim();
    if (!trimmed) throw new Error("Workspace note content is required.");
    return this.requireIntelligenceStore().updateWorkspaceNote(
      noteId,
      trimmed,
      new Date().toISOString(),
    );
  }

  async pinWorkspaceEvidence(
    input: PinWorkspaceEvidenceInput,
  ): Promise<WorkspaceEvidence> {
    const persisted = await this.read();
    const tenant = this.resolveTenant(persisted, input.tenantId);
    return this.requireIntelligenceStore().pinWorkspaceEvidence({
      id: `wev_${randomUUID()}`,
      workspaceId: input.workspaceId,
      tenantId: tenant.id,
      title: normalizeWorkspaceTitle(input.title),
      sourceType: input.sourceType,
      ...(input.sourceRef ? { sourceRef: input.sourceRef } : {}),
      content: input.content,
      ...(input.freshness ? { freshness: input.freshness } : {}),
      now: new Date().toISOString(),
    });
  }

  async linkWorkspaceConversation(
    workspaceId: string,
    conversationId: string,
  ): Promise<WorkspaceLink> {
    const persisted = await this.read();
    const store = this.requireIntelligenceStore();
    const workspace = store.getWorkspace(workspaceId, tenantNamesById(persisted.tenants));
    if (!workspace) throw new Error(`Workspace not found: ${workspaceId}`);
    return store.linkWorkspaceConversation({
      id: `wlink_${randomUUID()}`,
      workspaceId,
      tenantId: workspace.tenantId,
      conversationId,
      now: new Date().toISOString(),
    });
  }

  async linkWorkspaceRun(workspaceId: string, runId: string): Promise<WorkspaceLink> {
    const persisted = await this.read();
    const store = this.requireIntelligenceStore();
    const workspace = store.getWorkspace(workspaceId, tenantNamesById(persisted.tenants));
    if (!workspace) throw new Error(`Workspace not found: ${workspaceId}`);
    const run = persisted.runs.find((entry) => entry.id === runId);
    if (!run) throw new Error(`Run not found: ${runId}`);
    if (run.tenantId !== workspace.tenantId) {
      throw new Error(
        run.tenantId
          ? "Run tenant does not match the workspace tenant."
          : "This run had no organization, so it cannot be linked to a workspace. Link a run from the workspace's organization.",
      );
    }
    return store.linkWorkspaceRun({
      id: `wlink_${randomUUID()}`,
      workspaceId,
      tenantId: workspace.tenantId,
      runId,
      title: run.summary ?? run.agentSlug,
      now: new Date().toISOString(),
    });
  }

  async importMultiTenantResultToWorkspaces(
    input: ImportMultiTenantResultToWorkspacesInput,
  ): Promise<ImportMultiTenantResultToWorkspacesResult> {
    const persisted = await this.read();
    const store = this.requireIntelligenceStore();
    const job = store.getMultiTenantJob(input.jobId);
    if (!job) throw new Error(`Multi-tenant job not found: ${input.jobId}`);
    const resolvedTenantIds = new Set(job.resolvedTenantIds);
    for (const mapping of input.tenantMappings) {
      if (!resolvedTenantIds.has(mapping.tenantId)) {
        throw new Error(`Tenant ${mapping.tenantId} is not part of this multi-tenant result.`);
      }
      this.resolveTenant(persisted, mapping.tenantId);
      if (mapping.workspaceId) {
        const workspace = store.getWorkspace(
          mapping.workspaceId,
          tenantNamesById(persisted.tenants),
        );
        if (!workspace) throw new Error(`Workspace not found: ${mapping.workspaceId}`);
        if (workspace.tenantId !== mapping.tenantId) {
          throw new Error("Target workspace tenant does not match the imported tenant.");
        }
      }
    }
    return store.importMultiTenantResultToWorkspaces({
      job,
      tenantNames: tenantNamesById(persisted.tenants),
      mappings: input.tenantMappings,
      createWorkspaceId: () => `wksp_${randomUUID()}`,
      createEvidenceId: () => `wev_${randomUUID()}`,
      now: new Date().toISOString(),
    });
  }

  async exportWorkspaceDossier(id: string): Promise<string> {
    if (!id.trim()) throw new Error("Workspace id is required.");
    const persisted = await this.read();
    return this.requireIntelligenceStore().exportWorkspaceDossier(
      id,
      tenantNamesById(persisted.tenants),
    );
  }

  async listConnectors(): Promise<ConnectorSummary[]> {
    const persisted = await this.read();
    const stored = persisted.connectors ?? {};
    return listRegisteredConnectors().map((descriptor) => {
      const entry = stored[descriptor.id];
      const summary: ConnectorSummary = {
        descriptor,
        config: entry?.config ?? {},
        status: entry?.status ?? "unknown",
      };
      if (entry?.lastTestedAt) summary.lastTestedAt = entry.lastTestedAt;
      if (entry?.lastTestMessage) summary.lastTestMessage = entry.lastTestMessage;
      if (descriptor.id === WHATSAPP_WEB_CONNECTOR_ID) {
        const live = this.whatsAppWebClient().getStatus();
        summary.status = whatsappWebStatusToConnectorStatus(live);
        summary.lastTestMessage = live.message;
      }
      return summary;
    });
  }

  /**
   * Builds the connector with the active tenant session and calls
   * `healthCheck`. Persists the outcome so the Connectors page can
   * surface the last status without re-running the test on every
   * render.
   */
  async testConnector(connectorId: string): Promise<ConnectorSummary> {
    const factory = findConnectorFactory(connectorId);
    if (!factory) {
      throw new Error(`Unknown connector '${connectorId}'.`);
    }
    const persisted = await this.read();
    const activeTenantId = persisted.activeTenantId;
    const tenant = activeTenantId
      ? persisted.tenants.find((t) => t.id === activeTenantId)
      : undefined;
    if (!tenant && factory.descriptor.authSource !== "external") {
      throw new Error(
        NO_MICROSOFT_365_ORGANIZATION("testing this connector"),
      );
    }
    const tenantSession = tenant
      ? this.createTenantSessionForRecord(tenant)
      : createLocalOnlyTenantSession();

    const storedConfig =
      persisted.connectors?.[connectorId]?.config ?? {};
    const runtimeConfig = this.connectorRuntimeConfig(connectorId, storedConfig);

    const buildContext = {
      tenant: tenantSession,
      config: runtimeConfig,
      secrets: this.connectorSecretsFor(connectorId),
      ...(tenant ? this.connectorTransport(tenant.id) : {}),
      log: () => undefined,
      idempotencyKeyFor: (stepId: string, iteration: number) =>
        `test:${connectorId}:${stepId}:${iteration}`,
    };

    let status: ConnectorSummary["status"] = "error";
    let message: string | undefined;
    try {
      const instance = await factory.build(buildContext);
      try {
        const health = await instance.healthCheck();
        status = health.healthy
          ? "connected"
          : connectorId === WHATSAPP_WEB_CONNECTOR_ID
            ? "needs-setup"
            : "error";
        message = health.message;
      } finally {
        await instance.dispose().catch(() => undefined);
      }
    } catch (error) {
      status = "error";
      message = error instanceof Error ? error.message : String(error);
    }

    const lastTestedAt = new Date().toISOString();
    await this.serialize(async () => {
      const current = await this.read();
      const next: PersistedState = {
        ...current,
        connectors: {
          ...(current.connectors ?? {}),
          [connectorId]: {
            config: current.connectors?.[connectorId]?.config ?? storedConfig,
            deliveryIdentity: current.connectors?.[connectorId]?.deliveryIdentity,
            status,
            lastTestedAt,
            ...(message !== undefined ? { lastTestMessage: message } : {}),
          },
        },
      };
      await this.write(next);
    });

    const summary: ConnectorSummary = {
      descriptor: factory.descriptor,
      config: storedConfig,
      status,
      lastTestedAt,
    };
    if (message !== undefined) summary.lastTestMessage = message;
    return summary;
  }

  /**
   * Synchronous accessor for the most-recently-persisted connector
   * config snapshot. Used by the confirm-bridge when it needs to
   * decorate a confirmation request with human-readable names. The
   * bridge fires in-process during a run and can't afford the
   * file-read latency of `readConnectorConfigs`. Stays in sync via
   * `setConnectorConfig` (which updates the cache after every save).
   */
  getConnectorConfigCached(connectorId: string): Record<string, unknown> {
    return this.connectorConfigCache.get(connectorId) ?? {};
  }

  private connectorConfigCache = new Map<string, Record<string, unknown>>();

  private async primeConnectorConfigCache(): Promise<void> {
    const persisted = await this.read();
    this.connectorConfigCache.clear();
    for (const [id, entry] of Object.entries(persisted.connectors ?? {})) {
      this.connectorConfigCache.set(id, entry.config ?? {});
    }
  }

  /**
   * Build the `connectorConfigs` map the runtime passes to
   * `ExecuteRunInput`. Reads from `PersistedState.connectors[id].config`
   * for every registered connector so a run picks up the latest
   * defaults the user saved in Settings > Connectors. No agent
   * reinstall required when a connector default changes.
   */
  private async readConnectorConfigs(): Promise<
    Record<string, Record<string, unknown>>
  > {
    const persisted = await this.read();
    const stored = persisted.connectors ?? {};
    const map: Record<string, Record<string, unknown>> = {};
    for (const [id, entry] of Object.entries(stored)) {
      map[id] = this.connectorRuntimeConfig(id, entry.config ?? {});
    }
    if (!map[WHATSAPP_WEB_CONNECTOR_ID]) {
      map[WHATSAPP_WEB_CONNECTOR_ID] = this.connectorRuntimeConfig(
        WHATSAPP_WEB_CONNECTOR_ID,
        {},
      );
    }
    return map;
  }

  async setConnectorConfig(
    connectorId: string,
    config: Record<string, unknown>,
  ): Promise<ConnectorSummary> {
    const factory = findConnectorFactory(connectorId);
    if (!factory) {
      throw new Error(`Unknown connector '${connectorId}'.`);
    }
    if (!config || typeof config !== "object" || Array.isArray(config)) {
      throw new Error("setConnectorConfig: config must be a plain object.");
    }
    const sanitized: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(config)) {
      if (typeof value === "string" && value.length > 0) {
        sanitized[key] = value;
      }
    }
    await this.serialize(async () => {
      const current = await this.read();
      const existing = current.connectors?.[connectorId];
      const merged: PersistedState["connectors"] = {
        ...(current.connectors ?? {}),
        [connectorId]: {
          ...existing,
          config: sanitized,
        },
      };
      await this.write({ ...current, connectors: merged });
    });
    this.connectorConfigCache.set(connectorId, sanitized);
    const persisted = await this.read();
    const entry = persisted.connectors?.[connectorId];
    const summary: ConnectorSummary = {
      descriptor: factory.descriptor,
      config: entry?.config ?? {},
      status: entry?.status ?? "unknown",
    };
    if (entry?.lastTestedAt) summary.lastTestedAt = entry.lastTestedAt;
    if (entry?.lastTestMessage) summary.lastTestMessage = entry.lastTestMessage;
    return summary;
  }

  async setConnectorSecret(
    connectorId: string,
    key: string,
    value: string | null,
  ): Promise<ConnectorSummary> {
    const factory = findConnectorFactory(connectorId);
    if (!factory) {
      throw new Error(`Unknown connector '${connectorId}'.`);
    }
    if (!/^[a-zA-Z0-9._-]{1,128}$/.test(key)) {
      throw new Error("setConnectorSecret: key contains unsupported characters.");
    }
    const accessor = this.connectorSecretsFor(connectorId);
    const normalized = typeof value === "string" ? value.trim() : null;
    await this.serialize(async () => {
      const current = await this.read();
      const existing = current.connectors?.[connectorId];
      const nextEntry: NonNullable<PersistedState["connectors"]>[string] = {
        config: existing?.config ?? {},
        deliveryIdentity: randomUUID(),
        status: "unknown",
      };
      const nextConnectors = {
        ...(current.connectors ?? {}),
        [connectorId]: nextEntry,
      };
      await this.write({ ...current, connectors: nextConnectors });
      // Invalidate queued deliveries *before* changing the separate secret store.
      // New intents cannot be committed until the replacement finishes.
      if (normalized) await accessor.set(key, normalized);
      else await accessor.remove(key);
    });
    const persisted = await this.read();
    const entry = persisted.connectors?.[connectorId];
    return {
      descriptor: factory.descriptor,
      config: entry?.config ?? {},
      status: entry?.status ?? "unknown",
    };
  }

  /**
   * Build the named connector in a one-shot read mode, invoke the
   * supplied read-kind capability, dispose, and return the result.
   * Shared by `listConnectorTeams` and `listConnectorChannels` :
   * neither needs the run-time confirmation wrapper because both
   * are `kind: read`.
   */
  private async invokeConnectorRead<T>(
    connectorId: string,
    invoke: (capabilities: unknown) => Promise<T>,
  ): Promise<T> {
    const factory = findConnectorFactory(connectorId);
    if (!factory) throw new Error(`Unknown connector '${connectorId}'.`);
    const persisted = await this.read();
    const activeTenantId = persisted.activeTenantId;
    const tenant = activeTenantId
      ? persisted.tenants.find((t) => t.id === activeTenantId)
      : undefined;
    if (!tenant && factory.descriptor.authSource !== "external") {
      throw new Error(
        NO_MICROSOFT_365_ORGANIZATION("invoking connectors"),
      );
    }
    const tenantSession = tenant
      ? this.createTenantSessionForRecord(tenant)
      : createLocalOnlyTenantSession();
    const config = this.connectorRuntimeConfig(
      connectorId,
      persisted.connectors?.[connectorId]?.config ?? {},
    );
    const instance = await factory.build({
      tenant: tenantSession,
      config,
      secrets: this.connectorSecretsFor(connectorId),
      ...(tenant ? this.connectorTransport(tenant.id) : {}),
      log: () => undefined,
      idempotencyKeyFor: (stepId, iteration) =>
        `picker:${connectorId}:${stepId}:${iteration}`,
    });
    try {
      return await invoke(instance.capabilities);
    } finally {
      await instance.dispose().catch(() => undefined);
    }
  }

  private activeNovaCall?: { key: string; revision: number; stop: () => void };

  private novaCallSelection(state: AppState) {
    const provider = state.providers.find(candidate => candidate.id === state.activeProviderId);
    const model = resolveProviderDefaultModel(provider, state.activeModelByProviderId).model;
    if (provider?.status !== "connected" || !model || !isOnDeviceModel(provider, model)) return;
    const endpoint = modelFitProviderEndpoint(provider.id);
    const key = JSON.stringify([state.activeOrganizationId, state.activeTenantId, provider.id, model, endpoint]);
    return { key, provider, model, endpoint };
  }

  async novaCallContext(): Promise<import("./nova-call-capture/session.js").CallContext | undefined> {
    const state = await this.getAppState();
    const selection = this.novaCallSelection(state);
    if (!selection) return;
    const { key, provider, model, endpoint } = selection;
    if (!await verifyOnDeviceModel(provider.id, model, true)) return;
    const revision = state.snapshotRevision ?? 0;
    return {
      key,
      watch: (signal, stop) => {
        const call = this.activeNovaCall = { key, revision, stop };
        signal.addEventListener("abort", () => {
          if (this.activeNovaCall === call) this.activeNovaCall = undefined;
        }, { once: true });
      },
      model: async () => {
        // Call transcripts must go directly to the reviewed local endpoint,
        // even when a proxy or a custom global dispatcher is configured.
        const llm = await this.buildLlm(provider.id, model, { endpoint, scope: "model-fit" }, undefined, true);
        return {
          complete: async input => {
            if (provider.id === "ollama" && !await ollamaModelIsOnDevice(model, endpoint, true)) {
              throw new Error("Select an on-device model before using call assist.");
            }
            input.signal?.throwIfAborted();
            return llm.complete(input);
          },
        };
      },
    };
  }

  async retrieveNovaCallDocumentation(query: string, signal: AbortSignal) {
    const index = this.retrievalIndex();
    if (!index?.status().available) return [];
    const endpoint = embeddingEndpoint();
    const model = DEFAULT_INDEX_EMBEDDING_MODEL + ":latest";
    // The loopback embedding route must serve an installed, non-cloud model.
    if (!await ollamaModelIsOnDevice(model, endpoint, true)) return [];
    signal.throwIfAborted();
    return index.retrieve(query, ollamaEmbedQuery(endpoint, model, signal), { k: 4 });
  }

  /** Public voice reasoning uses only the session's model and endpoint. */
  async novaPublicModel(providerId: ProviderId, model: string | undefined, endpoint: string | undefined, isLocal: boolean, sessionId?: string): Promise<RunLlmApi> {
    const llm = await this.buildLlm(providerId, model, { endpoint }, sessionId
      ? { tenantIds: [], sessionKey: `nova:${sessionId}` }
      : undefined);
    if (!isLocal || providerId !== "ollama" || this.llmFactory) return llm;
    return {
      ...llm,
      complete: async (input) => {
        if (!model || !(await ollamaModelIsOnDevice(model, endpoint))) {
          throw new Error("Nova could not confirm the Ollama model runs on this device.");
        }
        input.signal?.throwIfAborted();
        return llm.complete(input);
      },
    };
  }

  /** Interpret a request with the session-pinned provider, without tools or tenant records. */
  async classifyNovaCommand(text: string, context: import("../src/shared/nova-command.js").NovaCommandContext, options: Pick<import("./nova.js").NovaChatOptions, "scope" | "signal">): Promise<string> {
    const check = async () => {
      options.signal.throwIfAborted();
      const state = await this.getAppState();
      const provider = state.providers.find(p => p.id === state.activeProviderId);
      if (state.activeTenantId !== options.scope.tenantId || state.activeProviderId !== options.scope.providerId ||
          resolveProviderDefaultModel(provider, state.activeModelByProviderId).model !== options.scope.model || providerForModel(provider, options.scope.model)?.isLocal !== options.scope.isLocal)
        throw new Error("Nova's tenant or provider changed. Start a new conversation.");
    };
    await check();
    const { novaCommandInstructions } = await import("../src/shared/nova-command.js");
    const budget = options.scope.providerId === "apple-foundation" || options.scope.providerId === "windows-ai" ? 3000 : 12000;
    const agents = context.agents.slice();
    const encode = () => JSON.stringify({ currentRequest: text, ...(context.previousRequest ? { previousRequest: context.previousRequest } : {}), agents });
    let prompt = encode();
    while (agents.length && Buffer.byteLength(novaCommandInstructions + prompt, "utf8") > budget) { agents.pop(); prompt = encode(); }
    if (Buffer.byteLength(novaCommandInstructions + prompt, "utf8") > budget)
      throw new Error("This command exceeds the reasoning model's input budget. Repeat it as one shorter request.");
    const llm = await this.buildLlm(options.scope.providerId, options.scope.model, undefined, {
      tenantIds: options.scope.tenantId ? [options.scope.tenantId] : [],
      ...(options.scope.sessionId ? { sessionKey: `nova:${options.scope.sessionId}` } : {}),
    });
    await check();
    const result = await llm.complete({ system: novaCommandInstructions, prompt,
      maxTokens: 400, temperature: 0, signal: options.signal });
    await check();
    return result.text;
  }

  /** Called only after Nova consumes a one-use, session-scoped visual approval. */
  async sendNovaConnector(input: Parameters<import("./nova-actions.js").NovaActionHost["send"]>[0]): Promise<unknown> {
    // Once Reset OpenAdminOS has started nothing more is sent; a send under
    // way holds the reset until it has its answer.
    if (this.localResetStarted) throw new Error("OpenAdminOS is resetting. Nothing more was sent.");
    this.localResetWorkInFlight += 1;
    try {
      return await this.sendNovaConnectorNow(input);
    } finally {
      this.localResetWorkInFlight -= 1;
    }
  }

  private async sendNovaConnectorNow(input: Parameters<import("./nova-actions.js").NovaActionHost["send"]>[0]): Promise<unknown> {
    const persisted = await this.read();
    input.signal.throwIfAborted();
    if (persisted.activeTenantId !== input.tenantId) throw new Error("Tenant changed. Prepare the message again.");
    const tenant = persisted.tenants.find(t => t.id === input.tenantId);
    const factory = findConnectorFactory(input.connectorId);
    if (!tenant || !factory) throw new Error("Tenant or connector is unavailable.");
    const config = persisted.connectors?.[input.connectorId]?.config ?? {};
    if (JSON.stringify(config) !== JSON.stringify(input.config)) throw new Error("Connector settings changed. Review a new preview before sending.");
    // The connector transport refuses every request once the organization
    // is being disconnected, so a part released after closure never posts.
    const instance = await factory.build({ tenant: this.createTenantSessionForRecord(tenant),
      config: this.connectorRuntimeConfig(input.connectorId, config), secrets: this.connectorSecretsFor(input.connectorId),
      ...this.connectorTransport(tenant.id),
      log: () => undefined, idempotencyKeyFor: () => input.actionId });
    const entries: ConnectorAuditEntry[] = [];
    try {
      const wrapped = wrapConnector(input.connectorId, instance, { signal: input.signal, runId: input.actionId,
        currentStepId: () => "nova-send", nextIteration: () => 0,
        confirmInvocation: async () => {
          input.signal.throwIfAborted();
          const current = await this.read();
          return current.activeTenantId === input.tenantId && JSON.stringify(current.connectors?.[input.connectorId]?.config ?? {}) === JSON.stringify(input.config)
            ? { approved: true } : { approved: false, reason: "Tenant or connector settings changed." };
        }, onAuditEntry: entry => entries.push(entry) });
      const capabilities = wrapped.capabilities as Record<string, (args: unknown) => Promise<unknown>>;
      const allowed = ["sendMessage", "sendMail", "postChannelMessage", "postChatMessage"];
      if (!allowed.includes(input.method) || typeof capabilities[input.method] !== "function") throw new Error("Unsupported message capability.");
      return await capabilities[input.method]!(input.args);
    } finally {
      await instance.dispose().catch(() => undefined);
      if (entries.length) await this.serialize(async () => {
        const current = await this.read();
        await this.write({ ...current, novaConnectorAudit: [...(current.novaConnectorAudit ?? []), ...entries.map(entry => ({ tenantId: input.tenantId, timestamp: new Date().toISOString(), entry }))].slice(-200) });
      });
    }
  }

  async listConnectorTeams(connectorId: string): Promise<unknown[]> {
    return this.invokeConnectorRead(connectorId, async (capabilities) => {
      const caps = capabilities as { listTeams?: () => Promise<unknown[]> };
      if (typeof caps.listTeams !== "function") {
        throw new Error(
          `Connector '${connectorId}' does not expose a listTeams capability.`,
        );
      }
      return caps.listTeams();
    });
  }

  async listConnectorChannels(
    connectorId: string,
    teamId: string,
  ): Promise<unknown[]> {
    if (!teamId || typeof teamId !== "string") {
      throw new Error("listConnectorChannels requires a non-empty teamId.");
    }
    return this.invokeConnectorRead(connectorId, async (capabilities) => {
      const caps = capabilities as {
        listChannels?: (teamId: string) => Promise<unknown[]>;
      };
      if (typeof caps.listChannels !== "function") {
        throw new Error(
          `Connector '${connectorId}' does not expose a listChannels capability.`,
        );
      }
      return caps.listChannels(teamId);
    });
  }

  async getWhatsAppWebStatus(): Promise<WhatsAppWebStatus> {
    return this.localResetGatedWork(() => this.whatsAppWebClient().restoreSession(1_500));
  }

  async startWhatsAppWebLogin(): Promise<WhatsAppWebStatus> {
    return this.localResetGatedWork(async () => {
      await this.serialize(async () => {
        const current = await this.read();
        const existing = current.connectors?.[WHATSAPP_WEB_CONNECTOR_ID] ?? { config: {} };
        await this.write({ ...current, connectors: {
          ...current.connectors,
          [WHATSAPP_WEB_CONNECTOR_ID]: { ...existing, deliveryIdentity: randomUUID() },
        } });
      });
      const status = await this.whatsAppWebClient().startLogin();
      await this.persistConnectorTestStatus(
        WHATSAPP_WEB_CONNECTOR_ID,
        whatsappWebStatusToConnectorStatus(status),
        status.message,
      );
      return status;
    });
  }

  async disconnectWhatsAppWeb(): Promise<WhatsAppWebStatus> {
    return this.localResetGatedWork(async () => {
      const status = await this.whatsAppWebClient().disconnect();
      await this.persistConnectorTestStatus(
        WHATSAPP_WEB_CONNECTOR_ID,
        whatsappWebStatusToConnectorStatus(status),
        status.message,
      );
      await this.clearWhatsAppTargetsAfterDisconnect();
      return status;
    });
  }

  async listWhatsAppWebGroups(): Promise<WhatsAppWebGroupRef[]> {
    return this.localResetGatedWork(() => this.whatsAppWebClient().listGroups());
  }

  async sendWhatsAppWebTestMessage(to: string): Promise<WhatsAppWebSendResult> {
    // Like every connector send: refused once a reset has started, and a
    // send under way holds the reset until it has its answer.
    if (this.localResetStarted) throw new Error("OpenAdminOS is resetting. Nothing was sent.");
    this.localResetWorkInFlight += 1;
    try {
      return await this.sendWhatsAppWebTestMessageNow(to);
    } finally {
      this.localResetWorkInFlight -= 1;
    }
  }

  private async sendWhatsAppWebTestMessageNow(to: string): Promise<WhatsAppWebSendResult> {
    const result = await this.whatsAppWebClient().sendMessage({
      to,
      text: `OpenAdminOS test notification\n\nSent ${new Date().toISOString()}.`,
    });
    await this.persistConnectorTestStatus(
      WHATSAPP_WEB_CONNECTOR_ID,
      "connected",
      "Test WhatsApp message sent.",
    );
    return { messageId: result.messageId };
  }

  private async persistConnectorTestStatus(
    connectorId: string,
    status: ConnectorSummary["status"],
    message?: string,
  ): Promise<void> {
    const lastTestedAt = new Date().toISOString();
    await this.serialize(async () => {
      const current = await this.read();
      const existing = current.connectors?.[connectorId];
      await this.write({
        ...current,
        connectors: {
          ...(current.connectors ?? {}),
          [connectorId]: {
            config: existing?.config ?? {},
            deliveryIdentity: existing?.deliveryIdentity,
            status,
            lastTestedAt,
            ...(message !== undefined ? { lastTestMessage: message } : {}),
          },
        },
      });
    });
  }

  private async clearWhatsAppTargetsAfterDisconnect(): Promise<void> {
    const defaultConfig = {
      defaultRecipientType: "self",
      defaultRecipient: "self",
      defaultRecipientLabel: "My WhatsApp",
    };
    await this.serialize(async () => {
      const current = await this.read();
      const existing = current.connectors?.[WHATSAPP_WEB_CONNECTOR_ID];
      const nextAgents = current.installedAgents.map((agent) => {
        const delivery = agent.delivery?.whatsappWeb;
        if (!delivery || delivery.useDefaultRecipient !== false) return agent;
        const restDelivery: AgentWhatsAppWebDelivery = { ...delivery };
        delete restDelivery.recipientType;
        delete restDelivery.recipient;
        delete restDelivery.recipientLabel;
        return {
          ...agent,
          delivery: {
            ...agent.delivery,
            whatsappWeb: {
              ...restDelivery,
              useDefaultRecipient: true,
            },
          },
        };
      });
      const nextState: PersistedState = {
        ...current,
        installedAgents: nextAgents,
        connectors: {
          ...(current.connectors ?? {}),
          [WHATSAPP_WEB_CONNECTOR_ID]: {
            ...existing,
            config: defaultConfig,
            deliveryIdentity: randomUUID(),
          },
        },
      };
      for (const item of current.runDeliveryQueue ?? []) {
        if (item.connectorId === WHATSAPP_WEB_CONNECTOR_ID) {
          holdDelivery(nextState, item, item.phase === "sending" || item.phase === "review", true);
        }
      }
      await this.write(nextState);
    });
    this.connectorConfigCache.set(WHATSAPP_WEB_CONNECTOR_ID, defaultConfig);
  }

  private async activeSettingsTenant(tenantId: string | null) {
    const persisted = await this.read();
    const tenant = tenantId && persisted.activeTenantId === tenantId
      ? persisted.tenants.find(record => record.id === tenantId) : undefined;
    if (!tenant) throw new Error("Connect or select an organization in Connections, then try again.");
    return tenant;
  }

  private async settingsReadGraph(tenant: TenantRecord, allowedScopes: string[]): Promise<RunGraphApi> {
    const { createGraph } = await this.buildGraph(tenant.id, allowedScopes);
    const graph = createGraph(() => {});
    return {
      ...graph,
      listManagedDevices: async () => { throw new Error("Use a declared read for settings checks."); },
      retireManagedDevice: async () => { throw new Error("Settings checks cannot change devices."); },
      request: async input => {
        await this.activeSettingsTenant(tenant.id);
        const scopes = input.optionalScopes ?? allowedScopes;
        if (input.method !== "GET" || !scopes.length || scopes.some(scope => !allowedScopes.includes(scope))) {
          throw new Error("This read is outside the agent's settings permissions.");
        }
        const value = await graph.request({ ...input, optionalScopes: scopes });
        await this.activeSettingsTenant(tenant.id);
        return value;
      },
    };
  }

  private async installedSettingsAgent(slug: string) {
    const agent = (await this.read()).installedAgents.find(entry => entry.slug === slug);
    if (!agent) throw new Error("Install the agent before configuring its settings.");
    return agent;
  }

  private async directorySetting(slug: string, field: string) {
    const agent = await this.installedSettingsAgent(slug);
    const preview = loadAgentManifestPreview(agent);
    const kind = preview?.manifest.definition.settings?.find(setting => setting.id === field)?.picker;
    const scope = kind && DIRECTORY_PICKER_SCOPES[kind];
    if (!kind || !scope || !agent.scopes.includes(scope)) {
      throw new Error("This agent does not declare directory read access for this setting.");
    }
    return { kind, scope };
  }

  async searchDirectory(slug: string, field: string, tenantId: string | null, query: string, ids: string[]): Promise<DirectoryLookup> {
    if (!tenantId) return { status: "no-tenant", message: "Connect an organization to search the directory, or paste an ID." };
    try {
      const tenant = await this.activeSettingsTenant(tenantId);
      const { kind, scope } = await this.directorySetting(slug, field);
      if (!grantedScopeSet(tenant).has(scope)) {
        return { status: "consent", message: "Grant read access to search the directory, or paste an ID." };
      }
      const graph = await this.settingsReadGraph(tenant, [scope]);
      return { status: "ok", items: await lookupDirectory(graph, kind, query, ids) };
    } catch (error) {
      if (/\b403\b/.test(agentSettingError(error).message)) {
        return { status: "consent", message: "Directory access was refused. Grant read access or ask your administrator to review your permissions." };
      }
      return { status: "error", message: "The directory search did not finish. Retry, check the sign-in in Connections, or paste an ID." };
    }
  }

  async grantDirectoryAccess(slug: string, field: string, tenantId: string): Promise<AppState> {
    const tenant = await this.activeSettingsTenant(tenantId);
    const { scope } = await this.directorySetting(slug, field);
    if (tenant.appRegistration?.kind === "custom") {
      throw new Error(`Add ${scope} to your app registration, then choose Check again in Connections.`);
    }
    return this.runTenantCheck(tenant, "access", async operation => {
      try {
        const result = await this.tenantCheckSignIn(operation, tenant, toResourceScopes([scope]));
        assertSignedInAccount(result, connectedAccountOf(tenant));
        const grants = grantsFromTokenScopes(result.scopes);
        await this.saveCheckGrants(operation, entry => mergeGrantedScopes(entry, grants));
        operation.grants = "added";
        return this.getAppState();
      } catch (error) {
        throw await this.signInFailure(error, tenant.appRegistration);
      }
    });
  }

  async precheckAgent(slug: string, tenantId: string | null, settings: Record<string, unknown> | null): Promise<AgentSettingsPrecheck | null> {
    try {
      const agent = await this.installedSettingsAgent(slug);
      const module = await loadAgentModule(agent);
      if (module.mode !== "write" || !module.precheckSettings) return null;
      const tenant = await this.activeSettingsTenant(tenantId);
      const services = missingServicesForAgent(tenant, agentServiceIds(agent));
      if (services.length) {
        return { ok: false, error: { message: `Connect ${services.map(service => service.title).join(" and ")} in Connections, then retry.` } };
      }
      const readScopes = this.settingsReadScopes(agent);
      const missing = readScopes.filter(scope => !grantedScopeSet(tenant).has(scope));
      if (missing.length) {
        return { ok: false, error: { message: `Grant these read permissions in Connections, then retry: ${missing.join(", ")}.` } };
      }
      return module.precheckSettings(await this.settingsReadGraph(tenant, readScopes), settings ?? agent.settings ?? {});
    } catch (error) {
      return { ok: false, error: agentSettingError(error) };
    }
  }

  async suggestAgentSettings(slug: string, tenantId: string, settings: Record<string, unknown>): Promise<AgentSettingsSuggestions> {
    const agent = await this.installedSettingsAgent(slug);
    const module = await loadAgentModule(agent);
    if (module.mode !== "write" || !module.suggestSettings) return {};
    const tenant = await this.activeSettingsTenant(tenantId);
    const scopes = this.settingsReadScopes(agent);
    if (missingServicesForAgent(tenant, agentServiceIds(agent)).length ||
        scopes.some(scope => !grantedScopeSet(tenant).has(scope))) return {};
    const auditor = (await this.read()).installedAgents.find(entry => entry.slug === "intune-rbac-auditor");
    return module.suggestSettings(await this.settingsReadGraph(tenant, scopes), settings, auditor?.settings ?? {});
  }

  private settingsReadScopes(agent: AgentSummary) {
    const manifest = loadAgentManifestPreview(agent)?.manifest;
    if (agent.slug === "intune-rbac-hardener") return hardenerReadScopes(manifest);
    const skills = manifest?.skills ?? [];
    return [...new Set(skills.flatMap(skill => skill.format === "graph" && skill.settings.method === "GET"
      ? (skill.settings.scopes ?? []).filter(scope => !/write|privilegedoperations/i.test(scope)) : []))];
  }

  /**
   * Persist per-install overrides for an agent's `definition.settings[]`.
   * The manifest is the source of truth for the legal key set and type
   * for each value: unknown keys are silently dropped, ill-typed values
   * throw before any persist.
   */
  async updateAgentSettings(
    slug: string,
    values: Record<string, unknown>,
  ): Promise<AppState> {
    if (!values || typeof values !== "object" || Array.isArray(values)) {
      throw new Error(`updateAgentSettings: values must be an object.`);
    }

    // Manifest read, validation, and persist all live inside the same
    // serialize() slot so a concurrent install or re-install of the same
    // agent can't slip a different manifest version between the read and
    // the write. The cost is one extra ipc-bound read inside the chain;
    // the prize is atomicity.
    await this.serialize(async () => {
      const preview = await this.getAgentManifest(slug);
      if (!preview) {
        throw new Error(`updateAgentSettings: unknown agent "${slug}".`);
      }

      const declared = preview.manifest.definition.settings ?? [];
      const sanitized = sanitizeSettingsAgainstSchema(declared, values, slug);

      const persisted = await this.read();
      const idx = persisted.installedAgents.findIndex(
        (agent) => agent.slug === slug || agent.id === slug,
      );
      if (idx < 0) {
        throw new Error(`updateAgentSettings: agent "${slug}" is not installed.`);
      }
      const next = [...persisted.installedAgents];
      next[idx] = { ...next[idx], settings: sanitized };
      await this.write({
        ...persisted,
        installedAgents: next,
      });
      this.recordLearningEventSafely({
        tenantId: persisted.activeTenantId,
        agentSlug: next[idx]?.slug ?? slug,
        eventType: "agent.settings-updated",
        source: "settings",
        payload: { settings: sanitized },
      });
    });

    return this.getAppState();
  }

  private async captureScheduleModel(
    state: PersistedState,
    agent: AgentSummary,
    providers: readonly ProviderSummary[],
  ): Promise<ScheduleModelDestination> {
    const destination = scheduleModelDestination(state, agent, providers);
    return { ...destination, endpointFingerprint: await this.providerDestination(destination.providerId) };
  }

  private async migrateScheduleDestinations(providers?: readonly ProviderSummary[]): Promise<PersistedState> {
    const persisted = await this.read();
    const unpinned = (agent: AgentSummary) => agent.schedule && !agent.schedule.modelDestination;
    if (!persisted.installedAgents.some(unpinned)) return persisted;

    return this.serialize(async () => {
      const current = await this.read();
      if (!current.installedAgents.some(unpinned)) return current;
      const listed = providers ?? await this.listProviders();
      const installedAgents = await Promise.all(current.installedAgents.map(async (agent) => {
        if (!agent.schedule || agent.schedule.modelDestination) return agent;
        const modelDestination = await this.captureScheduleModel(current, agent, listed);
        const provider = listed.find((entry) => entry.id === modelDestination.providerId);
        const needsReview = !provider || !isOnDeviceModel(provider, modelDestination.model);
        const lastSkipReason = agent.schedule.lastSkipReason ?? (needsReview
          ? modelDestination.ollamaCloud
            ? "Skipped: This schedule uses Ollama Cloud on ollama.com. Review the schedule to continue."
            : "Skipped: Review the schedule to continue with the current model destination."
          : undefined);
        return {
          ...agent,
          schedule: { ...agent.schedule, modelDestination, ...(lastSkipReason ? { lastSkipReason } : {}) },
        };
      }));
      const next = { ...current, installedAgents };
      await this.write(next);
      return next;
    });
  }

  async updateAgentSchedule(
    slug: string,
    schedule: AgentScheduleInput | null,
  ): Promise<AppState> {
    schedule = validateAgentSchedule(schedule);
    if (schedule !== null) {
      if (schedule.enabled && schedule.reviewModelDestination !== true) await this.migrateScheduleDestinations();
    }

    await this.serialize(async () => {
      const persisted = await this.read();
      const activeTenant = persisted.activeTenantId
        ? persisted.tenants.find((tenant) => tenant.id === persisted.activeTenantId)
        : undefined;
      const idx = persisted.installedAgents.findIndex(
        (agent) => agent.slug === slug || agent.id === slug,
      );
      if (idx < 0) {
        throw new Error(`updateAgentSchedule: agent "${slug}" is not installed.`);
      }
      const next = [...persisted.installedAgents];
      const existing = next[idx];
      if (this.movingSchedules.has(existing.id) || this.movingSchedules.has(existing.slug))
        throw new ScheduleMoveInProgressError(existing.name);
      if (schedule && isPortableSkill(existing.slug))
        throw new Error("PowerShell skills run manually. Open the skill in Agents to review a question.");
      if (schedule?.calendar && schedule.enabled) {
        if (existing.mode !== "read") throw new Error("Calendar schedules require a read-only agent. Prepare changes manually.");
        if (this.scheduleRunsElsewhere?.(existing.id)) throw new Error("Calendar schedules run on this computer. Bring the schedule back here first.");
      }
      const manifestError = schedule?.enabled ? this.agentManifestError(existing) : undefined;
      if (manifestError) throw new Error(invalidAgentManifestCopy(existing.name, manifestError));
      if (schedule === null) {
        const { schedule: _, ...rest } = existing;
        next[idx] = rest;
      } else {
        const reviewModel = schedule.enabled && (existing.schedule?.enabled !== true || schedule.reviewModelDestination === true);
        const modelDestination = reviewModel || !existing.schedule?.modelDestination
          ? await this.captureScheduleModel(persisted, existing, await this.listProviders())
          : existing.schedule.modelDestination;
        if (reviewModel && schedule.reviewModelDestination && modelDestination.ollamaCloud === false && modelDestination.model) {
          const liveCloud = await readLocalOllamaModelCloud(modelDestination.model);
          if (liveCloud !== false) {
            throw new Error(`OpenAdminOS could not confirm that ${modelDestination.model} still runs on this device. Refresh Ollama in Settings, Providers, then review the schedule again.`);
          }
        }
        const lastSkipReason = reviewModel ? undefined : existing.schedule?.lastSkipReason;
        // Ownership is decided once, when the schedule is created: it
        // belongs to the active organization, or waits unassigned with
        // none active. An edit keeps it, including unassigned, so changing
        // an interval never activates a paused schedule. Only Assign
        // (`assignAgentSchedule`) assigns. The renderer never sets it here.
        const organizationId = existing.schedule
          ? existing.schedule.organizationId
          : activeTenant
            ? organizationForTenant(persisted.organizations ?? [], activeTenant.id)?.id
            : undefined;
        // A new schedule here for an agent a module place runs belongs to that place's organization, or it is not made.
        const place = existing.schedule ? undefined : this.scheduleRunsElsewhere?.(existing.id);
        if (place && place.organizationId !== organizationId) {
          throw new Error(placementBlocksCopy(existing.name, place, "schedule it here under another organization"));
        }
        next[idx] = {
          ...existing,
          schedule: {
            ...(organizationId ? { organizationId } : {}),
            enabled: schedule.enabled,
            ...savedTiming(schedule, existing.schedule, Date.now()),
            modelDestination,
            ...(lastSkipReason ? { lastSkipReason } : {}),
            notifyOnSuccess: schedule.notifyOnSuccess ?? existing.schedule?.notifyOnSuccess ?? true,
            notifyOnFailure: schedule.notifyOnFailure ?? existing.schedule?.notifyOnFailure ?? true,
            notifyOnChangeOnly:
              schedule.notifyOnChangeOnly ?? existing.schedule?.notifyOnChangeOnly ?? false,
          },
        };
      }
      await this.write({ ...persisted, installedAgents: next });
    });

    return this.getAppState();
  }

  /**
   * Turns an agent's schedule on this computer off or back on, in place:
   * its organization, interval and notification settings stay. Used when a
   * team features module moved the schedule to another place and back. An
   * agent without a schedule here has nothing to change.
   */
  async setAgentScheduleEnabled(agentId: string, enabled: boolean): Promise<boolean> {
    // Read and written in one turn of the write lock, so no edit lands between.
    const outcome = await this.serialize(async () => {
      const persisted = await this.read();
      const index = persisted.installedAgents.findIndex((entry) => entry.id === agentId || entry.slug === agentId);
      const existing = index < 0 ? undefined : persisted.installedAgents[index];
      if (!existing?.schedule) return "none" as const;
      if (existing.schedule.enabled === enabled) return "same" as const;
      if (existing.schedule.calendar) throw new Error("Calendar schedules run on this computer. Edit the schedule in Agents.");
      if (enabled) {
        const manifestError = this.agentManifestError(existing);
        if (manifestError) throw new Error(invalidAgentManifestCopy(existing.name, manifestError));
      }
      const next = [...persisted.installedAgents];
      next[index] = {
        ...existing,
        schedule: {
          ...existing.schedule,
          enabled,
          // Turned on again, it starts one full interval from now, as the switch does.
          ...(enabled ? { lastScheduledRunAt: new Date().toISOString() } : {}),
        },
      };
      await this.write({ ...persisted, installedAgents: next });
      return "changed" as const;
    });
    // The window shows the real switch state at once.
    if (outcome === "changed") this.emitStateChanged("agent-schedule-changed");
    return outcome !== "none";
  }

  /** The organization an agent's schedule on this computer belongs to, if it has one. */
  async agentScheduleOrganization(agentId: string): Promise<string | undefined> {
    const persisted = await this.read();
    return persisted.installedAgents.find((entry) => entry.id === agentId || entry.slug === agentId)?.schedule?.organizationId;
  }

  /** The interval used for a move must be the one saved here, even if the schedule is disabled. */
  async agentScheduleInterval(agentId: string): Promise<number | "calendar" | undefined> {
    return this.serialize(async () => {
      const persisted = await this.read();
      const schedule = persisted.installedAgents.find(entry => entry.id === agentId || entry.slug === agentId)?.schedule;
      return schedule?.calendar ? "calendar" : schedule?.intervalSeconds;
    });
  }

  /**
   * Whether a team features module reports an agent's schedule as running
   * in another place. The scheduler does not run such an agent here, so a
   * schedule never runs in two places, until the admin resolves it.
   */
  /** The installed agent ids as last read or written; undefined before the state was first read. */
  installedAgentIdsNow(): ReadonlySet<string> | undefined {
    const snapshot = this.lastReadSnapshot;
    return snapshot ? new Set(snapshot.installedAgents.map((agent) => agent.id)) : undefined;
  }

  setScheduleRunsElsewhere(check: ((agentId: string) => SchedulePlacement | undefined) | undefined): void {
    this.scheduleRunsElsewhere = check;
  }

  /** A team features module is moving this agent's schedule; deleting it here is refused until it ends. */
  beginScheduleMove(agentId: string): void {
    this.movingSchedules.set(agentId, (this.movingSchedules.get(agentId) ?? 0) + 1);
  }

  endScheduleMove(agentId: string): void {
    const count = (this.movingSchedules.get(agentId) ?? 1) - 1;
    if (count > 0) this.movingSchedules.set(agentId, count);
    else this.movingSchedules.delete(agentId);
  }

  async updateAgentTeamsDelivery(
    slug: string,
    delivery: AgentTeamsDelivery | null,
  ): Promise<AppState> {
    return this.runDeliveryService.updateAgentTeamsDelivery(slug, delivery);
  }

  async updateAgentWhatsAppWebDelivery(
    slug: string,
    delivery: AgentWhatsAppWebDelivery | null,
  ): Promise<AppState> {
    return this.runDeliveryService.updateAgentWhatsAppWebDelivery(slug, delivery);
  }

  async updateAgentOutlookDelivery(
    slug: string,
    delivery: AgentOutlookDelivery | null,
  ): Promise<AppState> {
    return this.runDeliveryService.updateAgentOutlookDelivery(slug, delivery);
  }

  async updateAgentSlackDelivery(
    slug: string,
    delivery: AgentSlackDelivery | null,
  ): Promise<AppState> {
    return this.runDeliveryService.updateAgentSlackDelivery(slug, delivery);
  }

  async updateAgentDiscordDelivery(
    slug: string,
    delivery: AgentDiscordDelivery | null,
  ): Promise<AppState> {
    return this.runDeliveryService.updateAgentDiscordDelivery(slug, delivery);
  }

  async updateAgentSignalDelivery(
    slug: string,
    delivery: AgentSignalDelivery | null,
  ): Promise<AppState> {
    return this.runDeliveryService.updateAgentSignalDelivery(slug, delivery);
  }

  /**
   * Walk all installed agents and fire any whose schedule is enabled +
   * due. Runs against the agent's active-tenant default; in-flight runs
   * for the same agent are skipped to avoid stampedes. Visible app
   * sessions call this on a timer; OS scheduler registrations launch the
   * same app entrypoint in hidden mode while the user is signed in.
   */
  async fireDueSchedules(): Promise<void> {
    const persisted = await this.migrateScheduleDestinations();
    const nowMs = Date.now();
    const activeTenant = persisted.activeTenantId
      ? persisted.tenants.find((tenant) => tenant.id === persisted.activeTenantId)
      : undefined;
    // Schedules run against the active tenant. They wait without an
    // active tenant, where every due schedule would only
    // record a "No tenant connected" failure. The schedules surfaces say so.
    const pausedReason = !activeTenant ? "no tenant is connected" : undefined;
    if (pausedReason) {
      const dueCount = persisted.installedAgents.filter(
        (agent) => agent.schedule?.enabled && nowMs >= scheduleDueAtMs(agent),
      ).length;
      if (dueCount > 0) {
        console.info(
          `[scheduler] skipped ${dueCount} due schedule${dueCount === 1 ? "" : "s"} because ${pausedReason}`,
        );
      }
      return;
    }
    // Each schedule belongs to one organization and never runs while
    // another one is active. Unassigned schedules wait for the admin.
    const activeOrganization = organizationForTenant(persisted.organizations ?? [], activeTenant!.id);
    let waiting = 0;

    for (const agent of persisted.installedAgents) {
      const schedule = agent.schedule;
      if (!schedule?.enabled || schedule.lastSkipReason) continue;
      if (nowMs < scheduleDueAtMs(agent) || this.movingSchedules.has(agent.id) || this.movingSchedules.has(agent.slug)) continue;
      if (schedule.calendar && agent.mode !== "read") continue;
      // A placement the module reported, or the last one kept when the module
      // has not reported in this session or team features are off: the card
      // then says where it was last known to run and offers Run it here.
      const place = this.scheduleRunsElsewhere?.(agent.id);
      if (place) {
        console.info(`[scheduler] skipped "${agent.slug}" because its schedule ${place.reason === "runs" ? "runs" : place.reason === "configuration" ? "is configured" : "may run"} on ${place.label}`);
        continue;
      }
      if (!activeOrganization || schedule.organizationId !== activeOrganization.id) {
        waiting += 1;
        continue;
      }
      // The Agents page shows an invalid manifest as unavailable; its
      // schedule waits until the manifest is fixed.
      if (this.agentManifestError(agent)) {
        console.info(`[scheduler] skipped "${agent.slug}" because its manifest is invalid`);
        continue;
      }

      // Skip if there's already an in-flight run for this agent because we
      // don't want a long-running agent to queue more copies of itself.
      const inFlight = persisted.runs.some(
        (run) =>
          run.agentSlug === agent.slug &&
          (run.status === "queued" ||
            run.status === "running" ||
            run.status === "awaiting-confirmation"),
      );
      if (inFlight) continue;

      try {
        await this.startRun(agent.slug, { trigger: "schedule" }, { dueSchedule: schedule });
      } catch (error) {
        if (error instanceof ScheduleUnavailableError) continue;
        // The organization changed after this tick read the state, or the
        // schedule lost its assignment: it waits for its organization. No
        // failure is recorded and the due slot is kept.
        if (error instanceof OrganizationBoundaryError) {
          waiting += 1;
          continue;
        }
        await this.persistScheduledRunFailure(agent, schedule, error, nowMs, activeTenant!);
        console.error(
          `[scheduler] agent "${agent.slug}" failed to start:`,
          error,
        );
      }
    }
    if (waiting > 0) {
      console.info(
        `[scheduler] ${waiting} due schedule${waiting === 1 ? " waits" : "s wait"} for another organization or an assignment`,
      );
    }
  }

  async refreshDueGraphCaches(): Promise<void> {
    return this.chatService.refreshDueGraphCaches();
  }

  private async persistScheduledRunFailure(
    agent: AgentSummary,
    schedule: AgentSchedule,
    error: unknown,
    nowMs: number,
    initial: TenantRecord,
  ): Promise<void> {
    const now = new Date(nowMs).toISOString();
    // A failed preflight must never appear under a newly active account.
    const current = await this.read();
    const active = current.tenants.find(t => t.id === current.activeTenantId);
    // A calendar slot waits when its original connection is gone. Preserve
    // the existing interval accounting even after tenant removal.
    const tenantId = active && incidentScope(active) === incidentScope(initial) &&
      organizationForTenant(current.organizations ?? [], active.id)?.id === schedule.organizationId &&
      this.tenantLifecycle.isWritable(active.id) ? active.id : undefined;
    const message = error instanceof Error ? error.message : String(error);
    const accessDenial = graphAccessDenialFromError(error);
    const summary = humanizeScheduledRunError(message, accessDenial, true);
    const runId = `run_${nowMs.toString(36)}_${randomUUID().slice(0, 8)}`;
    const failedRun: RunRecord = {
      ...assessmentBinding(agent, active),
      id: runId,
      agentSlug: agent.slug,
      status: "failed",
      queuedAt: now,
      startedAt: now,
      finishedAt: now,
      // Removing this tenant also removes this record.
      tenantId,
      trigger: "schedule",
      initiator: "schedule",
      summary,
      error: message,
      ...(accessDenial ? { accessDenial } : {}),
      graphDenialChecked: true,
      steps: [],
      logs: [
        {
          id: randomUUID(),
          runId,
          timestamp: now,
          level: "error",
          message,
        },
      ],
    };
    if (failedRun.tenantId) return this.runService.persistRunSnapshot(failedRun, schedule);
    if (schedule.calendar) return;
    await this.serialize(async () => {
      const latest = await this.read();
      const installedAgents = latest.installedAgents.map((entry) =>
        entry.slug === agent.slug && entry.schedule?.enabled && !entry.schedule.lastSkipReason &&
          sameTiming(entry.schedule, schedule) && entry.schedule.nextRunAt === schedule.nextRunAt &&
          entry.schedule.lastScheduledRunAt === schedule.lastScheduledRunAt &&
          (entry.schedule.organizationId === schedule.organizationId || !entry.schedule.organizationId) &&
          JSON.stringify(entry.schedule.modelDestination) === JSON.stringify(schedule.modelDestination)
          ? { ...entry, schedule: afterScheduledAttempt(entry.schedule, now) }
          : entry);
      if (installedAgents.some((entry, index) => entry !== latest.installedAgents[index])) {
        await this.write({ ...latest, installedAgents });
      }
    });
  }

  /**
   * NL2Agent: draft a `manifest.yaml` from a plain-English description.
   *
   * Builds a structured prompt that includes the canonical JSON Schema
   * inline, calls the active LLM provider for a one-shot completion,
   * strips any ``` fences, parses the YAML, and validates it against
   * the schema. Returns both the raw YAML (so the renderer can show
   * the user exactly what came back) and the parsed manifest when
   * valid, or a list of structured validation errors when not.
   *
   * Throws when no LLM provider is connected. The renderer surfaces
   * the message and points the user at the provider settings.
   */
  async draftAgentManifest(prompt: string): Promise<AgentDraft> {
    const trimmed = typeof prompt === "string" ? prompt.trim() : "";
    if (trimmed.length === 0) {
      throw new Error("draftAgentManifest: prompt must be a non-empty string.");
    }

    const persisted = await this.read();
    const llm = await this.buildLlm(persisted.activeProviderId, undefined);
    if (!llm.available) {
      throw new Error(
        "No LLM provider is available. Start Ollama (or your configured provider) and try again.",
      );
    }

    // Pull a shortlist of real Graph endpoints relevant to the user's
    // prompt and inject them into the system prompt. Keeps the model
    // grounded in real paths instead of inventing them, and gives it
    // the matching delegated scope to declare. For prompts that look
    // write-y, also surface POST/PATCH/PUT/DELETE candidates so the
    // model can wire up a `graph-write` step.
    const readCandidates = searchEndpoints(trimmed, { limit: 10, method: "GET" });
    const writeCandidates = promptLooksWritey(trimmed)
      ? [
          ...searchEndpoints(trimmed, { limit: 3, method: "POST" }),
          ...searchEndpoints(trimmed, { limit: 3, method: "PATCH" }),
          ...searchEndpoints(trimmed, { limit: 2, method: "DELETE" }),
        ]
      : [];
    const reservedSlugs = this.getReservedAgentSlugs();
    const system = buildNl2AgentSystemPrompt(
      readCandidates,
      writeCandidates,
      reservedSlugs,
    );
    const userTurn = `Draft a manifest.yaml for the following OpenAdminOS agent description.

Description from the user:
"""
${trimmed}
"""

Return ONLY the YAML manifest. Do not include any commentary, headings, or markdown fences.`;

    const completion = await llm.complete({
      system,
      prompt: userTurn,
      temperature: 0.2,
      maxTokens: 1400,
    });

    let draft = validateAgentDraftSource(
      stripCodeFences(completion.text).trim(),
      reservedSlugs,
    );

    // Repair once with the exact host validation errors. This keeps the
    // builder useful when the first pass is close but misses a schema
    // detail or Graph catalogue requirement.
    if (draft.validationErrors.length > 0) {
      const repaired = await llm.complete({
        system,
        prompt: buildNl2AgentRepairPrompt(trimmed, draft),
        temperature: 0.1,
        maxTokens: 1600,
      });
      draft = validateAgentDraftSource(
        stripCodeFences(repaired.text).trim(),
        reservedSlugs,
      );
    }

    return draft;
  }

  /**
   * Validate an edited `manifest.yaml` without saving it. This mirrors
   * `saveAgentDraft`'s hard gates but returns structured errors so the
   * renderer can keep the user in the review pane.
   */
  async validateAgentDraft(
    yamlSource: string,
    allowedSlug?: string,
  ): Promise<AgentDraft> {
    return validateAgentDraftSource(
      yamlSource,
      this.getReservedAgentSlugs(allowedSlug),
    );
  }

  async preflightAgentDraft(
    yamlSource: string,
    allowedSlug?: string,
  ): Promise<AgentDraftPreflightResult> {
    const checks: AgentDraftPreflightResult["checks"] = [];
    const persisted = await this.read();
    const activeTenant = persisted.activeTenantId
      ? persisted.tenants.find((tenant) => tenant.id === persisted.activeTenantId)
      : undefined;

    checks.push(
      activeTenant
        ? {
            id: "tenant",
            label: "Tenant",
            status: "pass",
            detail: `Will run against ${activeTenant.displayName}.`,
          }
        : {
            id: "tenant",
            label: "Tenant",
            status: "fail",
            detail: "Connect or select a Microsoft 365 tenant before installing.",
          },
    );

    const endpoint = (await this.listProviders()).find(
      (candidate) => candidate.id === persisted.activeProviderId,
    );
    const provider = activeModelProvider(endpoint, persisted.activeModelByProviderId);
    checks.push(
      this.providerCanRun(provider)
        ? {
            id: "provider",
            label: "LLM provider",
            status: "pass",
            detail: `${provider.name} is connected (${provider.isLocal ? "local" : "hosted"}).`,
          }
        : {
            id: "provider",
            label: "LLM provider",
            status: "fail",
            detail: "Connect a local or hosted LLM provider before installing.",
          },
    );

    const draft = validateAgentDraftSource(
      yamlSource,
      this.getReservedAgentSlugs(allowedSlug),
    );
    if (!draft.manifest) {
      checks.push({
        id: "manifest",
        label: "Manifest",
        status: "fail",
        detail: draft.validationErrors.join("; "),
      });
      return { ok: false, checks };
    }

    const manifest = draft.manifest;
    checks.push({
      id: "manifest",
      label: "Manifest",
      status: "pass",
      detail: "Schema, Graph catalogue, LLM-step, slug, and connector declarations pass.",
    });

    const scopes = collectManifestScopes(manifest);
    checks.push({
      id: "scopes",
      label: "Graph scopes",
      status: manifest.descriptor.mode === "write" ? "warn" : "pass",
      detail:
        manifest.descriptor.mode === "write"
          ? `${scopes.length} scope(s) declared. Microsoft may prompt for incremental consent.`
          : `${scopes.length} scope(s) declared.`,
    });

    checks.push(...preflightConnectorRequirements(manifest));

    const writeSteps = manifest.skills.filter((skill) => skill.format === "write");
    checks.push({
      id: "writes",
      label: "Write gate",
      status: writeSteps.length > 0 ? "warn" : "pass",
      detail:
        writeSteps.length > 0
          ? `${writeSteps.length} write step(s) will pause for typed confirmation. This preflight does not apply Graph changes.`
          : "No write steps declared.",
    });

    return {
      ok: !checks.some((check) => check.status === "fail"),
      checks,
    };
  }

  private scheduleSuggestions(state: PersistedState, agents = state.installedAgents) {
    const tenant = state.tenants.find(t => t.id === state.activeTenantId);
    if (!tenant || !this.intelligenceStore || !this.tenantLifecycle.isWritable(tenant.id) ||
        !organizationForTenant(state.organizations ?? [], tenant.id)) return [];
    const dismissed = this.intelligenceStore.dismissedSchedules(tenant.id);
    return repeatedChecks(state.runs, agents, tenant, agent => assessmentBinding(agent, tenant).assessmentKey)
      .filter(({ key }) => !dismissed.has(key));
  }

  async dismissScheduleSuggestion(runId: string): Promise<void> {
    return this.serialize(async () => {
      const state = await this.read();
      const suggestion = this.scheduleSuggestions(state).find(item => item.runId === runId);
      if (!suggestion) throw new Error("This schedule suggestion has changed. Reopen the latest report.");
      this.requireIntelligenceStore().dismissSchedule(this.resolveTenant(state).id, suggestion.key);
    });
  }

  private prepareDeviceCheck(state: PersistedState, request: unknown): { review: DeviceCheckReview; source: string } {
    const parsed = z.object({
      conversationId: z.string().min(1).max(256), messageId: z.string().min(1).max(256), excludeKioskCategory: z.boolean(),
    }).strict().safeParse(request);
    if (!parsed.success) throw new Error("Open a completed Chat answer and review its device filters again.");
    const { conversationId, messageId, excludeKioskCategory } = parsed.data;
    const tenant = this.resolveTenant(state);
    const organization = organizationForTenant(state.organizations ?? [], tenant.id);
    const stored = this.requireIntelligenceStore().deviceCheckSource(tenant.id, conversationId, messageId);
    if (!organization || !tenant.homeAccountId || !this.tenantLifecycle.isWritable(tenant.id) ||
        stored?.binding !== deviceCheckBinding(tenant) || !isDeviceCheck(stored.check) || stored.check.excludeKioskCategory) {
      throw new Error("This answer is no longer available for the active account. Ask the device question again.");
    }
    if (!grantedParts(tenant).some(part => part.id === "intune.devices") || !grantedScopeSet(tenant).has(DEVICE_CHECK_SCOPE)) {
      throw new Error("Review Intune managed device read access in Connections before saving.");
    }
    const check = { ...stored.check, excludeKioskCategory };
    const { source, ...details } = compileDeviceCheck(check);
    const validated = validateAgentDraftSource(source);
    if (validated.manifest?.descriptor.mode !== "read" || validated.validationErrors.length) {
      throw new Error("This filter cannot be saved as a read-only agent. Ask a new device inventory question.");
    }
    const existing = this.listRegistryAgents().find(agent => agent.slug === details.slug);
    const installed = state.installedAgents.find(agent => agent.slug === details.slug);
    const candidate = installed ?? existing;
    if (candidate && (candidate.mode !== "read" || loadAgentManifestPreview(candidate)?.sourceText.trim() !== source ||
        (existing && loadAgentManifestPreview(existing)?.sourceText.trim() !== source))) {
      throw new Error("An edited agent already uses this name. Review it in Agents before saving another copy.");
    }
    const related = check.sync?.operator === "lt" ? "find-inactive-devices"
      : check.compliance || check.breakdown.includes("complianceState") ? "compliance-overview" : undefined;
    const similar = state.installedAgents.find(agent => agent.slug === related && agent.mode === "read" && !agent.manifestError);
    const match = candidate ?? similar;
    return { source, review: {
      ...details, organization: organization.name,
      fingerprint: digest([stored.binding, organization.id, organization.name, conversationId, messageId, source]),
      ...(match ? { match: { slug: match.slug, name: match.name, exact: !!candidate, installed: !!installed || !candidate } } : {}),
    } };
  }

  async reviewDeviceCheck(request: unknown): Promise<DeviceCheckReview> {
    return this.prepareDeviceCheck(await this.read(), request).review;
  }

  async saveDeviceCheck(request: unknown, fingerprint: unknown): Promise<void> {
    return this.localResetGatedWork(() => this.serialize(async () => {
      const { source, review } = this.prepareDeviceCheck(await this.read(), request);
      if (review.fingerprint !== fingerprint || review.match?.exact) {
        throw new Error("This review is out of date. Reopen the check before saving.");
      }
      // Never use renderer-supplied manifest content or probe a provider here.
      await this.writeNewAgentDraft(source);
    }));
  }

  /**
   * Persist a user-authored agent under `userAgentsDir/<slug>/`. The
   * slug comes from the manifest's `descriptor.id`. Writes the
   * `manifest.yaml`, the only file an agent needs to exist.
   *
   * Refuses to overwrite an existing user agent or to shadow a bundled
   * agent (the user gets a clear error and can rename their draft).
   */
  async saveAgentDraft(yamlSource: string): Promise<AppState> {
    return this.localResetGatedWork(async () => {
      await this.writeNewAgentDraft(yamlSource);
      return this.getAppState();
    });
  }

  private async writeNewAgentDraft(yamlSource: string): Promise<void> {
    if (typeof yamlSource !== "string" || yamlSource.trim().length === 0) {
      throw new Error("saveAgentDraft: yamlSource must be a non-empty string.");
    }
    if (!this.userAgentsDir) {
      throw new Error("saveAgentDraft: user-agents directory is not configured.");
    }

    const draft = validateAgentDraftSource(yamlSource, this.getReservedAgentSlugs());
    if (!draft.manifest || draft.validationErrors.length > 0) {
      throw new Error(
        `saveAgentDraft: manifest failed validation: ${draft.validationErrors.join("; ")}`,
      );
    }

    const manifest = draft.manifest;
    const slug = manifest.descriptor.id;
    const agentDir = safeUserAgentDirectory(this.userAgentsDir, slug);
    if (existsSync(agentDir)) {
      throw new Error(
        `saveAgentDraft: an agent named "${slug}" already exists in your user-agents directory.`,
      );
    }

    await mkdir(this.userAgentsDir, { recursive: true });
    await mkdir(agentDir);
    await writeFile(join(agentDir, "manifest.yaml"), `${draft.yamlSource.trimEnd()}\n`, { encoding: "utf8", flag: "wx" });
  }

  async updateUserAgentDraft(slug: string, yamlSource: string): Promise<AppState> {
    return this.localResetGatedWork(() => this.updateUserAgentDraftNow(slug, yamlSource));
  }

  private async updateUserAgentDraftNow(slug: string, yamlSource: string): Promise<AppState> {
    if (!this.userAgentsDir) {
      throw new Error("updateUserAgentDraft: user-agents directory is not configured.");
    }
    const agentDir = safeUserAgentDirectory(this.userAgentsDir, slug);
    if (!existsSync(agentDir)) {
      throw new Error(`updateUserAgentDraft: "${slug}" is not a user-authored agent.`);
    }

    const draft = validateAgentDraftSource(yamlSource, this.getReservedAgentSlugs(slug));
    if (!draft.manifest || draft.validationErrors.length > 0) {
      throw new Error(
        `updateUserAgentDraft: manifest failed validation: ${draft.validationErrors.join("; ")}`,
      );
    }
    if (draft.manifest.descriptor.id !== slug) {
      throw new Error(
        `updateUserAgentDraft: descriptor.id must stay "${slug}". Use export if you want a new agent slug.`,
      );
    }

    await writeFile(join(agentDir, "manifest.yaml"), `${draft.yamlSource.trimEnd()}\n`, "utf8");

    const registryAgent = findRegistryAgentById(slug, this.userAgentsDir);
    if (registryAgent) {
      await this.serialize(async () => {
        const persisted = await this.read();
        await this.write({
          ...persisted,
          installedAgents: persisted.installedAgents.map((agent) => {
            if (agent.slug !== slug && agent.id !== slug) return agent;
            return {
              ...toInstalledAgent(registryAgent, agent.installedAt),
              settings: agent.settings,
              schedule: agent.schedule,
              delivery: agent.delivery,
              lastRunAt: agent.lastRunAt,
              communitySubmission: agent.communitySubmission,
              provenance: buildAgentProvenance({
                agent: registryAgent,
                installedAt: agent.installedAt,
                updatedAt: new Date().toISOString(),
                manifestText: draft.yamlSource,
                source: "user",
              }),
            };
          }),
        });
      });
    }

    return this.getAppState();
  }

  async exportAgentDraftBundle(
    yamlSource: string,
    parentDirectory: string,
  ): Promise<ExportAgentBundleResult> {
    const draft = validateAgentDraftSource(yamlSource, []);
    if (!draft.manifest || draft.validationErrors.length > 0) {
      throw new Error(
        `exportAgentDraftBundle: manifest failed validation: ${draft.validationErrors.join("; ")}`,
      );
    }

    const manifest = draft.manifest;
    assertValidAgentSlug(manifest.descriptor.id);
    const outputDir = join(parentDirectory, manifest.descriptor.id);
    if (existsSync(outputDir)) {
      throw new Error(`Export folder already exists: ${outputDir}`);
    }

    await mkdir(outputDir, { recursive: true });
    await writeFile(join(outputDir, "manifest.yaml"), `${draft.yamlSource.trimEnd()}\n`, "utf8");
    await writeFile(join(outputDir, "README.md"), buildAgentReadme(manifest), "utf8");
    await writeFile(
      join(outputDir, "metadata.json"),
      `${JSON.stringify(buildAgentBundleMetadata(manifest), null, 2)}\n`,
      "utf8",
    );

    return { canceled: false, directoryPath: outputDir };
  }

  async prepareAgentCommunitySubmission(
    yamlSource: string,
    metadata: AgentCommunitySubmissionMetadata,
    allowedSlug?: string,
  ): Promise<AgentCommunitySubmissionReview> {
    const draft = validateAgentDraftSource(
      yamlSource,
      this.getReservedAgentSlugs(allowedSlug),
    );
    return buildAgentCommunitySubmissionReview(yamlSource, metadata, draft);
  }

  async submitAgentCommunitySubmission(
    yamlSource: string,
    metadata: AgentCommunitySubmissionMetadata,
    allowedSlug?: string,
  ): Promise<AgentCommunitySubmissionResult> {
    const review = await this.prepareAgentCommunitySubmission(
      yamlSource,
      metadata,
      allowedSlug,
    );
    if (!review.ok) {
      throw new Error("Community submission is blocked until QA failures are fixed.");
    }
    if (this.statsApiUrl.length === 0) {
      throw new Error(
        "Community submission endpoint is not configured in this build.",
      );
    }

    const response = await fetch(
      `${this.statsApiUrl.replace(/\/$/, "")}/api/agent-submissions`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          metadata,
          issueTitle: review.issueTitle,
          issueBody: review.issueBody,
          package: review.package,
        }),
        signal: AbortSignal.timeout(15_000),
      },
    );

    let parsed: unknown = null;
    try {
      parsed = await response.json();
    } catch {
      parsed = null;
    }

    if (!response.ok) {
      const message =
        parsed &&
        typeof parsed === "object" &&
        "error" in parsed &&
        typeof parsed.error === "string"
          ? parsed.error
          : `Community submission failed with HTTP ${response.status}.`;
      throw new Error(message);
    }

    if (
      !parsed ||
      typeof parsed !== "object" ||
      !("issueUrl" in parsed) ||
      typeof parsed.issueUrl !== "string"
    ) {
      throw new Error("Community submission endpoint returned an invalid response.");
    }

    const result = {
      issueUrl: parsed.issueUrl,
      ...("issueNumber" in parsed && typeof parsed.issueNumber === "number"
        ? { issueNumber: parsed.issueNumber }
        : {}),
    };

    const submittedSlug =
      allowedSlug ??
      review.package.manifestYaml.match(/^\s*id:\s*([a-z0-9]+(?:-[a-z0-9]+)*)\s*$/m)?.[1];
    if (submittedSlug) {
      await this.serialize(async () => {
        const persisted = await this.read();
        await this.write({
          ...persisted,
          installedAgents: persisted.installedAgents.map((agent) =>
            agent.slug === submittedSlug || agent.id === submittedSlug
              ? {
                  ...agent,
                  communitySubmission: {
                    status: "submitted",
                    issueUrl: result.issueUrl,
                    ...("issueNumber" in result ? { issueNumber: result.issueNumber } : {}),
                    submittedAt: new Date().toISOString(),
                  },
                }
              : agent,
          ),
        });
      });
    }

    return result;
  }

  private getReservedAgentSlugs(allowedSlug?: string): string[] {
    const slugs = new Set<string>();
    for (const agent of this.listRegistryAgents()) {
      slugs.add(agent.slug);
      slugs.add(agent.id);
    }
    if (allowedSlug) {
      slugs.delete(allowedSlug);
    }
    for (const slug of PORTABLE_SKILL_SLUGS) slugs.add(slug);
    return [...slugs].filter(Boolean).sort();
  }

  private isUserAuthoredRegistryPath(registryPath?: string): boolean {
    if (!registryPath || !this.userAgentsDir) return false;
    return registryPath
      .replace(/\\/g, "/")
      .startsWith(this.userAgentsDir.replace(/\\/g, "/"));
  }

  async uninstallAgent(slug: string): Promise<AppState> {
    return this.localResetGatedWork(() => this.uninstallAgentNow(slug));
  }

  private async uninstallAgentNow(slug: string): Promise<AppState> {
    let userAuthoredDir: string | undefined;
    let downloadedManifestDir: string | undefined;

    await this.serialize(async () => {
      const persisted = await this.read();
      const target = persisted.installedAgents.find(
        (agent) => agent.slug === slug || agent.id === slug,
      );
      if (!target) {
        throw new Error(`Agent is not installed: ${slug}`);
      }

      // If the installed agent is sourced from the writable user-agents
      // directory, delete those files too. Bundled / monorepo agents
      // stay on disk and remain available in the registry.
      if (this.userAgentsDir && target.registryPath) {
        const normalized = target.registryPath.replace(/\\/g, "/");
        const root = this.userAgentsDir.replace(/\\/g, "/");
        if (normalized.startsWith(`${root}/`) || normalized === root) {
          userAuthoredDir = target.registryPath;
        }
      }
      const updatesRoot = this.agentUpdatesRoot();
      if (updatesRoot) {
        downloadedManifestDir = join(updatesRoot, target.slug);
      }

      await this.write({
        ...persisted,
        installedAgents: persisted.installedAgents.filter(
          (agent) => agent.slug !== target.slug && agent.id !== target.id,
        ),
      });
    });

    if (userAuthoredDir && !dataFolderSealed()) {
      try {
        await rm(userAuthoredDir, { recursive: true, force: true });
      } catch (error) {
        console.error("[uninstall] failed to remove user-authored dir", error);
      }
    }
    if (downloadedManifestDir && !dataFolderSealed()) {
      try {
        await rm(downloadedManifestDir, { recursive: true, force: true });
      } catch (error) {
        console.error("[uninstall] failed to remove downloaded manifest", error);
      }
    }

    return this.getAppState();
  }

  async recoverInterruptedRuns(): Promise<void> {
    await this.runService.recoverInterruptedRuns();
  }

  repairChatReceiptsOnReload(): void {
    if (!this.localResetStarted && this.lastReadSnapshot) this.runService.repairChatReceipts(this.lastReadSnapshot);
  }

  async cancelRun(runId: string): Promise<RunRecord> {
    return this.runService.cancelRun(runId);
  }

  async installAgent(agentId: string): Promise<AppState> {
    return this.localResetGatedWork(() => this.installAgentNow(agentId));
  }

  private async installAgentNow(agentId: string): Promise<AppState> {
    // PowerShell tools ship with this app and never come from the remote registry.
    const skill = isPortableSkill(agentId) ? bundledDeviceHealthSkill() : undefined;
    const initialCandidate = isPortableSkill(agentId) ? portableAgent(agentId) : this.listRegistryAgents().find(
      (agent) =>
        agent.id === agentId ||
        agent.slug === agentId ||
        agent.registryId === agentId,
    );
    if (!initialCandidate) {
      throw new Error(`Unknown registry agent: ${agentId}`);
    }
    const downloaded = initialCandidate.manifestUrl
      ? await this.fetchAgentUpdateManifest(agentId, "installAgent")
      : undefined;

    await this.serialize(async () => {
      const persisted = await this.read();
      const existing = persisted.installedAgents.find(
        (agent) =>
          agent.id === agentId ||
          agent.slug === agentId ||
          agent.registryId === agentId,
      );

      if (existing) {
        return;
      }

      const registryAgent = downloaded?.target ?? initialCandidate;
      const compatibleRegistryAgent = withAgentCompatibility(
        registryAgent,
        this.appVersion,
      );
      assertAgentCompatible(compatibleRegistryAgent, "install");

      const installedAt = this.clock();
      const countedYear = installedAt.getUTCFullYear();
      const slug = compatibleRegistryAgent.slug;
      const storedYear = persisted.registryInstallCountYears?.[slug];
      const reportInstall = !skill && this.statsApiUrl.length > 0 &&
        this.privacySettingEnabled("automaticNetworkRequests", persisted.automaticNetworkRequestsEnabled) &&
        this.privacySettingEnabled("registryInstallCounts", persisted.registryInstallCountsEnabled) &&
        !this.isUserAuthoredSlug(slug) &&
        (!downloaded || isPublicRegistryManifest(downloaded.target)) &&
        (typeof storedYear !== "number" || storedYear < countedYear);
      const installed = toInstalledAgent(compatibleRegistryAgent, installedAt);
      installed.provenance = buildAgentProvenance({
        agent: compatibleRegistryAgent,
        installedAt: installed.installedAt,
        ...(downloaded
          ? {
              manifestText: downloaded.manifestText,
              manifestSha256: downloaded.manifestSha256,
            }
          : {}),
      });

      if (skill) {
        installed.services = compatibleRegistryAgent.services;
        installed.provenance.skillSha256 = skill.digest;
      }
      const commitState = () =>
        this.write({
          ...persisted,
          ...(reportInstall ? {
            registryInstallCountYears: { ...persisted.registryInstallCountYears, [slug]: countedYear },
          } : {}),
          installedAgents: [...persisted.installedAgents, installed],
        });
      if (downloaded) {
        await this.commitDownloadedAgentManifest(
          installed.slug,
          downloaded.manifestText,
          commitState,
        );
      } else {
        await commitState();
      }

      // Reserve the attempt in the install commit so a restart or lost response
      // cannot send another request for this slug in the same year.
      if (reportInstall) this.reportInstall(slug);
    });

    return this.getAppState();
  }

  /**
   * Attach `updateAvailable` to any installed agent whose registry version
   * is newer than what the user has. Pure function over the registry cache
   * with no I/O or persistence, recomputed on every `getAppState()`. When
   * no match is found (e.g. an agent that was removed from the registry,
   * or a user-authored agent) the field is simply omitted.
   */
  private decorateInstalledWithUpdateInfo(
    installed: AgentSummary[],
    registry: RegistryAgentSummary[],
  ): AgentSummary[] {
    const bySlug = new Map<string, RegistryAgentSummary>();
    for (const entry of registry) {
      bySlug.set(entry.slug, entry);
      if (entry.id !== entry.slug) bySlug.set(entry.id, entry);
    }
    return installed.map((agent) => {
      if (isPortableSkill(agent.slug)) return agent;
      const candidate = bySlug.get(agent.slug) ?? bySlug.get(agent.id);
      // Whether the installed copy runs depends on the installed manifest.
      // A newer registry entry that needs a newer app only gates its update.
      const compatibleAgent = withAgentCompatibility(
        {
          ...agent,
          minAppVersion:
            agent.minAppVersion ??
            agent.provenance?.minAppVersion ??
            candidate?.minAppVersion,
        },
        this.appVersion,
      );
      if (!candidate || !candidate.manifestUrl || !candidate.manifestSha256) {
        return compatibleAgent;
      }
      if (compareSemver(candidate.version, agent.version) <= 0) return compatibleAgent;
      return {
        ...compatibleAgent,
        updateAvailable: {
          version: candidate.version,
          changes: candidate.changes,
          manifestUrl: candidate.manifestUrl,
          manifestSha256: candidate.manifestSha256,
          minAppVersion: candidate.minAppVersion,
          supported: appVersionSatisfies(this.appVersion, candidate.minAppVersion || "0.1.0"),
        },
      };
    });
  }

  /**
   * Apply an over-the-air update to a single installed agent. Fetches the
   * new manifest from the registry's `manifestUrl`, validates it against
   * the agent-template schema, persists the result to
   * `<userData>/agent-updates/<slug>/manifest.yaml`, and refreshes the
   * `installedAgents` entry with the registry-summary fields (version,
   * scopes, description, name, mode, category). User settings, schedule,
   * and `installedAt` are preserved; settings keys that no longer exist
   * in the new manifest are dropped silently. Failures (network, schema,
   * slug mismatch) throw with an actionable message and leave the
   * previously-installed manifest in place.
   */
  async getAgentUpdateReview(slug: string): Promise<AgentUpdateReview> {
    const { target, manifestText, parsedManifest, manifestSha256 } =
      await this.fetchAgentUpdateManifest(slug, "getAgentUpdateReview");
    const installed = (await this.read()).installedAgents.find(
      (agent) => agent.slug === slug || agent.id === slug,
    );
    if (!installed) {
      throw new Error(`getAgentUpdateReview: "${slug}" is not installed.`);
    }
    return buildAgentUpdateReview({
      previous: installed,
      target,
      parsedManifest,
      manifestText,
      manifestSha256,
    });
  }

  async updateAgent(
    slug: string,
    options?: { confirmTrustChanges?: boolean },
  ): Promise<AppState> {
    return this.localResetGatedWork(() => this.updateAgentNow(slug, options));
  }

  private async updateAgentNow(
    slug: string,
    options?: { confirmTrustChanges?: boolean },
  ): Promise<AppState> {
    if (!this.userDataPath) {
      throw new Error(
        "updateAgent: userDataPath is not configured; cannot persist the updated manifest.",
      );
    }
    const { target, manifestText, parsedManifest, manifestSha256 } =
      await this.fetchAgentUpdateManifest(slug, "updateAgent");

    // Persist the new manifest under the override directory, atomically:
    // write to a tmp file first, then rename. Avoids a half-written file
    // if the process dies mid-write.
    // Reconcile `installedAgents`. Refresh the registry-derived fields
    // from `target`, keep user-controlled fields (settings, schedule,
    // installedAt) intact. Drop any settings keys the new manifest no
    // longer declares so we don't carry forward dead config silently.
    const declared = parsedManifest.definition.settings ?? [];
    const declaredIds = new Set(declared.map((s) => s.id));

    await this.serialize(async () => {
      const persisted = await this.read();
      const idx = persisted.installedAgents.findIndex(
        (agent) => agent.slug === slug || agent.id === slug,
      );
      if (idx < 0) {
        throw new Error(`updateAgent: "${slug}" is not installed.`);
      }
      const previous = persisted.installedAgents[idx];
      const review = buildAgentUpdateReview({
        previous,
        target,
        parsedManifest,
        manifestText,
        manifestSha256,
      });
      if (review.requiresConfirmation && options?.confirmTrustChanges !== true) {
        throw new Error(
          "updateAgent: this update changes agent trust boundaries. Review and confirm the changes before applying it.",
        );
      }

      // Persist the new manifest only after trust-boundary confirmation
      // has passed. Otherwise an unconfirmed update could still shadow the
      // installed manifest through the agent-updates override directory.
      // Prune any settings whose keys the new manifest no longer declares.
      // When the new manifest declares zero settings (or all previous keys
      // were dropped), we explicitly clear `settings` rather than spreading
      // it conditionally because `...previous` would otherwise leave the stale
      // settings object behind. Removing the key entirely keeps the
      // persisted JSON tidy.
      const prunedSettings = previous.settings
        ? Object.fromEntries(
            Object.entries(previous.settings).filter(([key]) => declaredIds.has(key)),
          )
        : {};
      const hasRemainingSettings = Object.keys(prunedSettings).length > 0;

      const { settings: _droppedPreviousSettings, ...previousWithoutSettings } = previous;
      const next: AgentSummary = {
        ...previousWithoutSettings,
        name: target.name,
        description: target.description,
        version: target.version,
        mode: target.mode,
        category: target.category,
        tier: target.tier ?? previous.tier,
        requiresEntraTier: target.requiresEntraTier ?? previous.requiresEntraTier,
        scopes: target.scopes,
        writeLimits: parsedManifest.descriptor.writeLimits,
        author: target.author,
        // The installed manifest decides whether the agent runs here.
        ...(target.minAppVersion ? { minAppVersion: target.minAppVersion } : {}),
        ...(hasRemainingSettings ? { settings: prunedSettings } : {}),
        provenance: buildAgentProvenance({
          agent: target,
          installedAt: previous.installedAt,
          updatedAt: new Date().toISOString(),
          manifestText,
          manifestSha256,
        }),
      };
      // `updateAvailable` is derived state, never persist it.
      delete next.updateAvailable;

      const installedAgents = [...persisted.installedAgents];
      installedAgents[idx] = next;
      await this.commitDownloadedAgentManifest(slug, manifestText, () =>
        this.write({ ...persisted, installedAgents }),
      );
    });

    return this.getAppState();
  }

  private async fetchAgentUpdateManifest(
    slug: string,
    context: "installAgent" | "getAgentUpdateReview" | "updateAgent",
  ): Promise<{
    target: RegistryAgentSummary;
    manifestText: string;
    parsedManifest: ReturnType<typeof parseAgentTemplate>;
    manifestSha256: string;
  }> {
    const registryAgents = this.listRegistryAgents();
    const target =
      registryAgents.find((entry) => entry.slug === slug || entry.id === slug);
    if (!target) {
      throw new Error(`${context}: agent "${slug}" is not in the registry.`);
    }
    if (!target.manifestUrl) {
      throw new Error(
        `${context}: agent "${slug}" has no manifestUrl; nothing to fetch.`,
      );
    }
    if (!target.manifestSha256 || !/^[a-f0-9]{64}$/.test(target.manifestSha256)) {
      throw new Error(
        `${context}: agent "${slug}" has no verified manifest digest; refresh the registry before updating.`,
      );
    }
    assertAgentCompatible(target, context === "updateAgent" ? "update" : "review");

    const FETCH_TIMEOUT_MS = 15_000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    let manifestText: string;
    try {
      const response = await fetch(target.manifestUrl, {
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} from ${target.manifestUrl}`);
      }
      manifestText = await response.text();
    } catch (err) {
      // An unreachable Marketplace names its host, the proxy and the fix.
      const network = await describeNetworkFailure({ what: "The Marketplace", url: target.manifestUrl, error: timeoutWhenAborted(err), ...(this.resolveProxy ? { resolveProxy: this.resolveProxy } : {}) });
      if (network) throw new Error(network);
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(`${context}: failed to fetch manifest: ${reason}`);
    } finally {
      clearTimeout(timer);
    }

    let parsedManifest;
    try {
      parsedManifest = parseAgentTemplate(manifestText);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(
        `${context}: fetched manifest for "${slug}" is invalid: ${reason}`,
      );
    }
    if (parsedManifest.descriptor.id !== target.id) {
      throw new Error(
        `${context}: fetched manifest declares id "${parsedManifest.descriptor.id}" but registry expected "${target.id}".`,
      );
    }
    if (
      parsedManifest.descriptor.version !== target.version ||
      parsedManifest.descriptor.mode !== target.mode ||
      parsedManifest.descriptor.category !== target.category
    ) {
      throw new Error(
        `${context}: fetched manifest metadata does not match the verified registry entry.`,
      );
    }
    const manifestScopes = [...new Set(collectManifestScopes(parsedManifest))].sort();
    const manifestLimits = parsedManifest.descriptor.writeLimits;
    const registryLimits = target.writeLimits;
    if (
      manifestLimits?.maxActions !== registryLimits?.maxActions ||
      JSON.stringify(Object.entries(manifestLimits?.maxActionsPerOperation ?? {}).sort()) !==
        JSON.stringify(Object.entries(registryLimits?.maxActionsPerOperation ?? {}).sort())
    ) {
      throw new Error(`${context}: fetched manifest write limits do not match the verified registry entry.`);
    }
    const registryScopes = [...new Set(target.scopes)].sort();
    if (JSON.stringify(manifestScopes) !== JSON.stringify(registryScopes)) {
      throw new Error(
        `${context}: fetched manifest Graph scopes do not match the verified registry entry.`,
      );
    }
    const manifestConnectorIds = (parsedManifest.descriptor.connectors ?? [])
      .map((connector) => connector.id)
      .sort();
    const registryConnectorIds = (target.connectors ?? [])
      .map((connector) => connector.id)
      .sort();
    if (JSON.stringify(manifestConnectorIds) !== JSON.stringify(registryConnectorIds)) {
      throw new Error(
        `${context}: fetched manifest connector access does not match the verified registry entry.`,
      );
    }

    const manifestSha256 = sha256(manifestText);
    if (manifestSha256 !== target.manifestSha256) {
      throw new Error(
        `${context}: fetched manifest digest did not match the verified registry index. The update was not applied.`,
      );
    }

    return {
      target,
      manifestText,
      parsedManifest,
      manifestSha256,
    };
  }

  private async commitDownloadedAgentManifest(
    slug: string,
    manifestText: string,
    commitState: () => Promise<void>,
  ): Promise<void> {
    const updatesRoot = this.agentUpdatesRoot();
    if (!updatesRoot) {
      throw new Error("Agent manifest storage is unavailable.");
    }
    const agentDir = join(updatesRoot, slug);
    if (dataFolderSealed()) throw new DataFolderSealedError();
    await mkdir(agentDir, { recursive: true, mode: 0o700 });
    const finalPath = join(agentDir, "manifest.yaml");
    const tmpPath = `${finalPath}.${randomUUID()}.tmp`;
    let previousManifest: string | undefined;
    try {
      previousManifest = await readFile(finalPath, "utf8");
    } catch (error) {
      if (!isNodeError(error) || error.code !== "ENOENT") throw error;
    }

    const normalized = manifestText.endsWith("\n")
      ? manifestText
      : `${manifestText}\n`;
    if (dataFolderSealed()) throw new DataFolderSealedError();
    await writeFile(tmpPath, normalized, { encoding: "utf8", mode: 0o600 });
    try {
      await atomicRename(tmpPath, finalPath, {
        beforeAttempt: () => {
          if (dataFolderSealed()) throw new DataFolderSealedError();
        },
      });
      try {
        await commitState();
      } catch (stateError) {
        // A reset sealed the folder meanwhile: nothing more is written there.
        if (dataFolderSealed()) throw stateError;
        if (previousManifest === undefined) {
          await rm(finalPath, { force: true });
        } else {
          const rollbackPath = `${finalPath}.${randomUUID()}.rollback`;
          await writeFile(rollbackPath, previousManifest, {
            encoding: "utf8",
            mode: 0o600,
          });
          await atomicRename(rollbackPath, finalPath);
        }
        throw stateError;
      }
    } finally {
      await rm(tmpPath, { force: true });
    }
  }

  /**
   * Fire-and-forget POST to the stats aggregator. Never blocks the
   * install, never throws, never surfaces UI errors. We don't even
   * log non-2xx responses at info level. The desktop user has zero
   * leverage to act on them, and a 404 / 429 from this endpoint must
   * never feel like the install itself failed.
   *
   * User-authored agents (registry path outside the bundled tree)
   * never report because they don't exist in the public registry, so the
   * aggregator would reject the slug anyway.
   */
  private reportInstall(slug: string): void {
    const url = `${this.statsApiUrl.replace(/\/$/, "")}/api/install`;
    const body = JSON.stringify(createRegistryInstallCountPayload({
      slug,
      version: this.appVersion,
      platform: process.platform,
    }));
    void fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      // Keep the request bounded so a hung server doesn't keep the
      // socket alive forever.
      signal: AbortSignal.timeout(5_000),
    }).catch((error) => {
      // Intentionally swallow. Console-debug for the curious dev only.
      console.debug("[stats] report install failed:", error);
    });
  }

  private isUserAuthoredSlug(slug: string): boolean {
    if (!this.userAgentsDir) return false;
    const candidate = join(this.userAgentsDir, slug);
    return existsSync(candidate);
  }

  private providerName(id: ProviderId): string {
    return providerCatalog.find((entry) => entry.id === id)?.name ?? id;
  }

  /** Refuses a provider the IT policy file does not allow, in the main process. */
  private requireProviderAllowed(id: ProviderId): void {
    if (managedProviderAllowed(this.managedPolicy, id)) return;
    const locked = this.managedPolicy?.values.defaultProvider;
    throw new ManagedPolicyError(
      locked && isManagedSettingLocked(this.managedPolicy, "defaultProvider")
        ? providerLockedMessage(this.providerName(locked))
        : providerNotAllowedMessage(this.providerName(id)),
    );
  }

  /** Remove the former identifier and usage preference from profiles on upgrade. */
  async removeLegacyTelemetryState(): Promise<void> {
    await this.serialize(async () => {
      const persisted = await this.read();
      const raw: unknown = JSON.parse(await readFile(this.filePath, "utf8"));
      if (isPlainRecordValue(raw) && (Object.hasOwn(raw, "installId") || Object.hasOwn(raw, "usageTelemetryEnabled"))) {
        await this.write(persisted);
      }
    });
  }

  /**
   * Applies the IT policy file read at launch: provider, model and app
   * registration, and the record its load, change and problems are audited
   * from. Writes only when something changed.
   */
  async applyManagedPolicy(): Promise<void> {
    // Checked before the write chain: one bounded, local check of the policy's provider.
    const skipScan = await this.policySkipsFirstRunScan();
    await this.serialize(async () => {
      const persisted = await this.read();
      const next = applyManagedPolicy(persisted, this.managedPolicy, this.clock().toISOString());
      // A fresh install whose policy provider is ready skips the model scan
      // and goes to Connect Microsoft 365, which then opens Chat.
      if (skipScan && next.firstRunScan === "pending") {
        delete next.firstRunScan;
        next.firstRunMicrosoftStep = "pending";
      }
      if (JSON.stringify(next) === JSON.stringify(persisted)) return;
      await this.writeWithAudit(next, { policy: true });
    });
  }

  /**
   * Whether the policy asks to skip the first-run scan and its provider is
   * ready, with the scan's own bounded check of that one provider.
   */
  private async policySkipsFirstRunScan(): Promise<boolean> {
    const providerId = this.managedPolicy?.values.defaultProvider;
    if (this.managedPolicy?.values.skipFirstRunScan !== true || !providerId) return false;
    if ((await this.read()).firstRunScan !== "pending") return false;
    let summary: ProviderSummary | undefined;
    try {
      if (this.providerListFactory) {
        summary = (await this.providerListFactory()).find((entry) => entry.id === providerId);
      } else {
        const entry = providerCatalog.find((provider) => provider.id === providerId)!;
        const signal = AbortSignal.timeout(MODEL_SCAN_TIMEOUT_MS);
        summary = await scanProviderCheck(entry, {
          signal,
          timeoutMs: MODEL_SCAN_TIMEOUT_MS,
          azure: async () => checkAzureOpenAI(entry, await this.getAzureOpenAIConfig()),
          machines: async () => this.machinesProvider.check(signal),
        });
      }
    } catch (error) {
      console.warn(`[policy] ${providerId} could not be checked, so the first-run scan runs`, errorText(error));
      return false;
    }
    if (!summary) return false;
    const [allowed] = applyManagedPolicyToProviders([summary], this.managedPolicy);
    if (!allowed || !isProviderReady(allowed)) return false;
    return true;
  }

  /**
   * Nova's settings: read, change, restore a version, or move the values
   * the renderer kept in local storage. The IT policy is applied here; a
   * refused change leaves the profile as it was.
   */
  async handleNovaProfile(request: unknown): Promise<NovaProfileView> {
    return this.changeNovaProfile(request, "settings");
  }

  /** Saves a settings change the admin confirmed on a Nova card, with the same checks as Settings. */
  async applyNovaProfileProposal(patch: unknown, assertUnchanged: (effective: EffectiveNovaProfile) => void): Promise<void> {
    await this.changeNovaProfile({ action: "save", patch }, "nova-proposal", assertUnchanged);
  }

  private async changeNovaProfile(request: unknown, via: "settings" | "nova-proposal", assertUnchanged?: (effective: EffectiveNovaProfile) => void): Promise<NovaProfileView> {
    if (!isStateRecord(request) || typeof request.action !== "string") throw new Error("Nova settings received no request.");
    const action = request.action;
    if (action === "get") {
      const persisted = await this.read();
      return novaProfileView(persisted.novaProfile, this.managedPolicy, this.activeOrganizationIdOf(persisted));
    }
    if (action !== "save" && action !== "revert" && action !== "migrate") throw new Error("Nova settings do not know this request.");
    const view = await this.serialize(async () => {
      const persisted = await this.read();
      assertUnchanged?.(effectiveNovaProfile(persisted.novaProfile, this.managedPolicy, this.activeOrganizationIdOf(persisted)));
      const context = {
        now: this.clock().toISOString(),
        newId: () => randomUUID(),
        organizationIds: (persisted.organizations ?? []).map((organization) => organization.id),
        // Read inside the serialized write: a switch queued before this save is seen here.
        activeOrganizationId: this.activeOrganizationIdOf(persisted),
        via,
      };
      const next =
        action === "save"
          ? applyNovaProfilePatch(persisted.novaProfile, request.patch, this.managedPolicy, context)
          : action === "revert"
            ? revertNovaInstructions(persisted.novaProfile, request.revisionId, this.managedPolicy, context)
            : migrateNovaProfile(persisted.novaProfile, { voiceMode: request.voiceMode, greetingName: request.greetingName }, this.managedPolicy);
      const novaProfile = sanitizeNovaProfile(next);
      if (JSON.stringify(novaProfile) !== JSON.stringify(persisted.novaProfile)) {
        const updated: PersistedState = { ...persisted };
        if (novaProfile) updated.novaProfile = novaProfile;
        else delete updated.novaProfile;
        await this.write(updated);
      }
      return novaProfileView(novaProfile, this.managedPolicy, this.activeOrganizationIdOf(persisted));
    });
    this.emitStateChanged("nova-profile-changed");
    return view;
  }

  /**
   * Nova's settings now, with the IT policy applied, for the active
   * organization, or with `tenantId` for that tenant's organization (a
   * voice session reads its own organization's instructions).
   */
  async novaProfile(tenantId?: string | null): Promise<{ profile: NovaProfile | undefined; effective: EffectiveNovaProfile; policy: ManagedPolicyStatus | undefined }> {
    const persisted = await this.read();
    const organizationId = tenantId === null ? undefined : tenantId === undefined ? this.activeOrganizationIdOf(persisted) : organizationForTenant(persisted.organizations ?? [], tenantId)?.id;
    return {
      profile: persisted.novaProfile,
      effective: effectiveNovaProfile(persisted.novaProfile, this.managedPolicy, organizationId),
      policy: this.managedPolicy,
    };
  }

  /**
   * The consent to send audio and shared context to OpenAI for one Nova
   * voice session, recorded before the session is requested. Kept like
   * every hosted-provider consent: in the Chat database and the audit log,
   * and with the pending audit events when the audit log cannot take it.
   */
  recordNovaVoiceConsent(input: { tenantId?: string; sessionId: string; acknowledgedAt: string; voiceModel: string; reasoningProviderId: ProviderId; reasoningModel?: string; includesProfile: boolean; includesMemory: boolean }): void {
    const consent: HostedProviderConsentAuditRecord = {
      id: `event_${randomUUID()}`,
      tenantId: input.tenantId ?? null,
      source: "nova-voice",
      payload: {
        tenantIds: input.tenantId ? [input.tenantId] : [],
        ...(!input.tenantId ? { organizationScope: "none" } : {}),
        providerId: "openai-voice",
        providerName: "OpenAI",
        model: input.voiceModel,
        sessionId: input.sessionId,
        reasoningProviderId: input.reasoningProviderId,
        ...(input.reasoningModel ? { reasoningModel: input.reasoningModel } : {}),
        // Whether the standing instructions and confirmed notes go to OpenAI in this session.
        includesProfile: input.includesProfile,
        includesMemory: input.includesMemory,
        acknowledgedAt: input.acknowledgedAt,
        remember: false,
      },
      createdAt: input.acknowledgedAt,
    };
    let keptInChat = false;
    try {
      if (this.intelligenceStore) {
        this.intelligenceStore.recordHostedProviderConsentAuditEvent(consent);
        keptInChat = true;
      }
    } catch (error) {
      console.warn("[audit] the Chat database could not keep a Nova voice consent", error);
    }
    const kept = this.recordHostedProviderConsent(consent);
    // Audio, instructions and notes go to OpenAI only with the consent on this device.
    if (!kept && (!input.tenantId || !keptInChat)) throw new Error(NOVA_VOICE_CONSENT_NOT_KEPT);
  }

  recordNovaScreenShare(consent: boolean, details: ReturnType<typeof import("./nova-screen-question.js").screenAudit>): void {
    const timestamp = this.clock().toISOString();
    this.appendAuditEvents([
      ...(consent ? [{
        id: `event_${randomUUID()}`, timestamp, type: "nova.screen-consent",
        source: "nova" as const, details: { destination: details.destination },
      }] : []),
      { id: `event_${randomUUID()}`, timestamp, type: "nova.screen-shared", source: "nova", details },
    ]);
  }

  private activeOrganizationIdOf(persisted: PersistedState): string | undefined {
    return organizationForTenant(persisted.organizations ?? [], persisted.activeTenantId)?.id;
  }

  /**
   * Like `recordNovaAudit`, for events that must be on disk before the data
   * they describe is deleted: throws when the audit log refused them and the
   * pending file could not keep them either.
   */
  private recordAuditDurably(events: AuditLogEventSeed[]): void {
    if (events.length === 0) return;
    try {
      this.auditLog.appendOrKeep(events);
    } catch (error) {
      this.noteAuditLogFailure(error);
      if (!this.auditLog.pendingPersisted()) throw new Error(`The audit log could not record this, and this device could not keep the events either. Nothing was deleted. ${errorText(error)}`);
      console.warn(`[audit] Nova events are kept on this device until the audit log can record them. ${errorText(error)}`);
    }
  }

  /** Nova's audit events go to the audit log, or stay pending on this device when it cannot take them now. */
  private recordNovaAudit(events: AuditLogEventSeed[]): void {
    if (events.length === 0) return;
    try {
      this.auditLog.appendOrKeep(events);
    } catch (error) {
      this.noteAuditLogFailure(error);
      console.warn(`[audit] Nova events are kept on this device until the audit log can record them. ${errorText(error)}`);
    }
  }

  /**
   * Nova's notes and follow-ups of the active organization, for Settings:
   * list them, confirm, edit or forget a note, or cancel a follow-up.
   */
  async handleNovaRecords(request: unknown): Promise<NovaRecordsView> {
    if (!isStateRecord(request) || typeof request.action !== "string") throw new Error("Nova notes received no request.");
    const persisted = await this.read();
    const tenantId = persisted.activeTenantId;
    const organizationId = this.activeOrganizationIdOf(persisted);
    const id = typeof request.id === "string" ? request.id : "";
    const ownNote = () => {
      const note = this.novaMemory.get(id);
      if (!note || note.tenantId !== tenantId) throw new NovaMemoryError("That note belongs to another organization or is gone. Reopen Settings, Nova.");
    };
    switch (request.action) {
      case "list":
        break;
      case "note-confirm":
        ownNote();
        if (managedNovaMemoryOff(this.managedPolicy)) throw new NovaMemoryError(NOVA_NOTES_OFF_BY_POLICY);
        this.novaMemory.confirm(id);
        break;
      case "note-edit":
        ownNote();
        if (managedNovaMemoryOff(this.managedPolicy)) throw new NovaMemoryError(NOVA_NOTES_OFF_BY_POLICY);
        this.novaMemory.edit(id, request.text);
        break;
      case "note-forget":
        ownNote();
        this.novaMemory.forget(id);
        break;
      case "follow-up-cancel": {
        const followUp = this.novaFollowUps.get(id);
        if (!followUp || followUp.tenantId !== tenantId) throw new NovaFollowUpError("That follow-up belongs to another organization or is gone. Reopen Settings, Nova.");
        this.novaFollowUps.cancel(id);
        break;
      }
      default:
        throw new Error("Nova notes do not know this request.");
    }
    if (request.action !== "list") this.emitStateChanged("nova-records-changed");
    return {
      ...(tenantId ? { tenantId } : {}),
      ...(organizationId ? { organizationId } : {}),
      notes: tenantId ? this.novaMemory.list(tenantId) : [],
      followUps: tenantId ? this.novaFollowUps.list(tenantId) : [],
    };
  }

  /** Nova's note store, for its action host. Notes are read and written for the given tenant only. */
  novaNotesHost(): NonNullable<import("./nova-actions.js").NovaActionHost["notes"]> {
    // Every change from a Nova card is announced, so an open Settings page lists it.
    const changed = <T>(value: T): T => {
      this.emitStateChanged("nova-records-changed");
      return value;
    };
    return {
      promptNotes: async (tenantId) => {
        const { effective } = await this.novaProfile();
        return effective.memoryEnabled ? this.novaMemory.promptNotes(tenantId) : [];
      },
      propose: async (input) => {
        const persisted = await this.read();
        if (persisted.activeTenantId !== input.tenantId) throw new Error("The active organization changed. Nothing was stored.");
        const organizationId = organizationForTenant(persisted.organizations ?? [], input.tenantId)?.id;
        return changed(this.novaMemory.propose({ ...input, ...(organizationId ? { organizationId } : {}) }));
      },
      confirm: async (id, tenantId, expectedText) => {
        const { effective } = await this.novaProfile();
        const persisted = await this.read();
        // Checked with no wait before the write: a switch in between refuses the click.
        if (persisted.activeTenantId !== tenantId) throw new Error(NOVA_ORGANIZATION_CHANGED);
        if (!effective.memoryEnabled) throw new NovaMemoryError(managedNovaMemoryOff(this.managedPolicy) ? NOVA_NOTES_OFF_BY_POLICY : "Nova notes are paused. Resume them in Settings, Nova, then confirm again.");
        if (this.novaMemory.get(id)?.tenantId !== tenantId) throw new NovaMemoryError("That note belongs to another organization or is gone. Reopen Settings, Nova.");
        return changed(this.novaMemory.confirm(id, expectedText));
      },
      forget: async (id) => changed(this.novaMemory.forget(id)),
      discardProposed: async (id) => changed(this.novaMemory.discardProposed(id)),
    };
  }

  async localModelManagementEndpoint(runtime: LocalModelRuntime = "ollama"): Promise<string | undefined> {
    this.requireProviderAllowed(runtime);
    return (await this.providerTarget(runtime)).endpoint;
  }

  async getLocalModelSpeeds(runtime: LocalModelRuntime): Promise<Record<string, LocalModelSpeedMeasurement>> {
    return (await this.read()).localModelSpeeds?.[runtime] ?? {};
  }

  async saveLocalModelSpeed(runtime: LocalModelRuntime, name: string, speed: LocalModelSpeedMeasurement): Promise<void> {
    await this.serialize(async () => {
      const state = await this.read();
      const key = (runtime === "ollama" ? ollamaSpeedKey : lmStudioSpeedKey)(name, speed.digest);
      const existing = Object.entries(state.localModelSpeeds?.[runtime] ?? {}).filter(([entry]) => entry !== key).slice(-127);
      const speeds = Object.fromEntries([...existing, [key, speed]]);
      await this.write({ ...state, localModelSpeeds: { ...state.localModelSpeeds, [runtime]: speeds } });
    });
  }

  async recheckLocalModelProvider(runtime: LocalModelRuntime): Promise<void> {
    const entry = providerCatalog.find((provider) => provider.id === runtime);
    if (!entry) return;
    const summary = await this.checkProviderEntry(entry, undefined, undefined, { localOnly: true });
    if (this.scanResultsServed) this.modelScanProviders.set(runtime, summary);
  }

  /** An opaque fingerprint of where a provider is reached now, for a model fit review to compare later. */
  async providerDestination(providerId: ProviderId): Promise<string> {
    return (await this.providerTarget(providerId)).destination;
  }

  /** Where a provider is reached and its fingerprint, from one read, so a check and a binding cannot disagree. */
  async providerTarget(providerId: ProviderId): Promise<{ endpoint: string | undefined; destination: string }> {
    const endpoint = modelFitProviderEndpoint(providerId, providerId === "azure-openai" ? await this.read() : undefined);
    return { endpoint, destination: createHash("sha256").update(`${providerId}\0${endpoint ?? ""}`).digest("hex").slice(0, 32) };
  }

  async novaProviderEndpoint(providerId: ProviderId): Promise<string | undefined> {
    return novaProviderEndpoint(providerId, providerId === "azure-openai" ? await this.read() : undefined);
  }

  /** Nova's follow-up store, for its action host. */
  novaFollowUpsHost(): NonNullable<import("./nova-actions.js").NovaActionHost["followUps"]> {
    return {
      check: async (delayMinutes) => this.novaFollowUps.checkLimits(delayMinutes),
      create: (input) => this.createNovaFollowUp(input),
    };
  }

  /**
   * Sets a follow-up the admin confirmed on a Nova card. The organization,
   * provider and model are the ones active now; a hosted provider's use is
   * recorded as a consent with the follow-up.
   */
  private async createNovaFollowUp(input: { tenantId: string; question: string; providerId: ProviderId; model?: string; delayMinutes: number }) {
    // Every read comes first and the checks on the last one follow with no
    // wait before the follow-up is stored, so a switch during a read is seen.
    const endpoint = await this.novaProviderEndpoint(input.providerId);
    const state = await this.getAppState();
    if (state.activeTenantId !== input.tenantId) throw new Error("The active organization changed after Nova prepared this. Nothing was set.");
    const provider = state.providers.find((entry) => entry.id === state.activeProviderId);
    const model = resolveProviderDefaultModel(provider, state.activeModelByProviderId).model;
    if (state.activeProviderId !== input.providerId || model !== input.model) throw new Error(NOVA_FOLLOW_UP_PROVIDER_CHANGED);
    const organizationId = state.activeOrganizationId;
    const hosted = !providerForModel(provider, model)?.isLocal;
    const acknowledgedAt = this.clock().toISOString();
    // Where the provider runs is part of the follow-up: a local provider
    // moved off this device later does not get the question. A hosted
    // provider's consent is kept before the follow-up is stored; when no
    // store keeps it, nothing is set.
    const followUp = this.novaFollowUps.create({
      ...input,
      ...(organizationId ? { organizationId } : {}),
      providerLocal: !hosted,
      ...(endpoint ? { providerEndpoint: endpoint } : {}),
      ...(hosted ? { consentAcknowledgedAt: acknowledgedAt } : {}),
    }, (planned) => {
      if (!hosted) return;
      const consent: HostedProviderConsentAuditRecord = {
        id: `event_${randomUUID()}`,
        tenantId: input.tenantId,
        source: "nova-followup",
        payload: {
          tenantIds: [input.tenantId],
          providerId: input.providerId,
          providerName: provider?.name ?? input.providerId,
          ...(input.model ? { model: input.model } : {}),
          ...(endpoint ? { endpoint } : {}),
          followUpId: planned.id,
          dueAt: planned.dueAt,
          acknowledgedAt,
          remember: false,
        },
        createdAt: acknowledgedAt,
      };
      let keptInChat = false;
      try {
        if (this.intelligenceStore) {
          this.intelligenceStore.recordHostedProviderConsentAuditEvent(consent);
          keptInChat = true;
        }
      } catch (error) {
        console.warn("[audit] the Chat database could not keep a Nova follow-up consent", error);
      }
      const kept = this.recordHostedProviderConsent(consent);
      if (!keptInChat && !kept) throw new Error(NOVA_FOLLOW_UP_CONSENT_NOT_KEPT);
    });
    this.emitStateChanged("nova-records-changed");
    return followUp;
  }

  /**
   * Runs the follow-ups whose time has come, from the scheduler tick. Each
   * runs only in the organization it was set in, while it is active and
   * connected, with the same provider and model; otherwise it is skipped
   * and says why. The answer goes to a new Chat conversation and is never
   * sent anywhere. Also expires proposed notes past their review window.
   */
  async fireDueNovaFollowUps(): Promise<void> {
    if (this.novaFollowUpsFiring || this.localResetStarted) return;
    this.novaFollowUpsFiring = true;
    this.localResetWorkInFlight += 1;
    try {
      // Follow-ups run only inside these passes, one after another, so at
      // the start of one no follow-up of this session is running: a row
      // still marked running was cut off by a quit.
      if (this.novaRecoveryPending) {
        try {
          if (this.novaFollowUps.recoverInterrupted() > 0) this.emitStateChanged("nova-records-changed");
          this.novaRecoveryPending = false;
        } catch (error) {
          console.warn("[nova] interrupted follow-ups could not be marked; trying again at the next check", errorText(error));
        }
      }
      try {
        if (this.novaMemory.expire() > 0) this.emitStateChanged("nova-records-changed");
      } catch (error) {
        console.warn("[nova] proposed notes could not be expired", errorText(error));
      }
      for (const followUp of this.novaFollowUps.due()) await this.runNovaFollowUp(followUp);
    } catch (error) {
      // An unusable openadminos.db was reported once when it failed to open.
      if (!(error instanceof NovaMemoryError && error.message === NOVA_RECORDS_UNAVAILABLE))
        console.warn("[nova] follow-ups could not be checked", errorText(error));
    } finally {
      this.novaFollowUpsFiring = false;
      this.localResetWorkInFlight -= 1;
    }
  }

  private async runNovaFollowUp(followUp: import("@openadminos/agent-sdk").NovaFollowUp): Promise<void> {
    // Decided on the pending row: a skipped or missed follow-up is never
    // marked running and has no started event.
    let from: "pending" | "running" = "pending";
    const finish = (status: "completed" | "skipped-organization" | "skipped-provider" | "missed" | "failed", detail: { conversationId?: string; reason?: string } = {}) => {
      this.novaFollowUps.finish(followUp.id, status, { ...detail, from });
      this.emitStateChanged("nova-records-changed");
    };
    // The fire decision on the state now, with the reason a skip is shown with.
    const decide = async () => {
      const state = await this.getAppState();
      const provider = state.providers.find((entry) => entry.id === state.activeProviderId);
      const activeModel = resolveProviderDefaultModel(provider, state.activeModelByProviderId).model;
      const activeEndpoint = await this.novaProviderEndpoint(state.activeProviderId);
      const lockedModel = managedLockedModel(this.managedPolicy, followUp.providerId);
      const providerAllowed = managedProviderAllowed(this.managedPolicy, followUp.providerId) && (!lockedModel || lockedModel === followUp.model);
      const decision = novaFollowUpFireDecision(followUp, {
        now: this.clock(),
        ...(state.activeTenantId ? { activeTenantId: state.activeTenantId } : {}),
        ...(state.activeOrganizationId ? { activeOrganizationId: state.activeOrganizationId } : {}),
        tenantConnected: state.tenants.some((tenant) => tenant.id === followUp.tenantId) && this.tenantLifecycle.isWritable(followUp.tenantId),
        activeProviderId: state.activeProviderId,
        ...(activeModel ? { activeModel } : {}),
        activeProviderLocal: providerForModel(provider, activeModel)?.isLocal === true,
        ...(activeEndpoint ? { activeProviderEndpoint: activeEndpoint } : {}),
        providerAllowed,
      });
      let reason: string | undefined;
      if (decision === "skipped-provider" && !providerAllowed) reason = NOVA_FOLLOW_UP_PROVIDER_NOT_ALLOWED;
      else if (decision === "skipped-provider" && state.activeProviderId === followUp.providerId &&
          ((providerForModel(provider, activeModel)?.isLocal === true) !== followUp.providerLocal || (followUp.providerEndpoint ?? undefined) !== activeEndpoint))
        reason = NOVA_FOLLOW_UP_PROVIDER_MOVED;
      return { decision, provider, ...(activeEndpoint ? { endpoint: activeEndpoint } : {}), ...(reason ? { reason } : {}) };
    };
    try {
      const first = await decide();
      if (first.decision !== "run") return finish(first.decision, first.reason ? { reason: first.reason } : {});
      // The lease is taken before the claim: a Disconnect that began after
      // the decision refuses it and the follow-up is skipped, never started.
      // Inside the lease the decision is taken again on the state now, so a
      // provider or organization switched in between is a skip too; the
      // claim and the started event follow it with no wait.
      const runMs = typeof this.novaFollowUpRunMs === "function" ? this.novaFollowUpRunMs(followUp) : this.novaFollowUpRunMs;
      let skipped: Awaited<ReturnType<typeof decide>> | undefined;
      let result: SendIntuneChatMessageResult | undefined;
      try {
        result = await this.withTenantLease(followUp.tenantId, async (signal) => {
          const fresh = await decide();
          if (fresh.decision !== "run") {
            skipped = fresh;
            return undefined;
          }
          const provider = fresh.provider;
          if (!this.novaFollowUps.claim(followUp.id)) return undefined;
          from = "running";
          const controller = new AbortController();
          let timer: ReturnType<typeof setTimeout> | undefined;
          const timedOut = new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              // Settled as timed out first: a call that ignores its signal cannot hold later follow-ups.
              reject(new Error(NOVA_FOLLOW_UP_TIMED_OUT));
              controller.abort(new Error(NOVA_FOLLOW_UP_TIMED_OUT));
            }, runMs);
          });
          try {
            return await Promise.race([
              this.chatService.streamIntuneChatMessage(
                {
                  content: followUp.question,
                  refreshIfStale: true,
                  // The consent is the one given with the click on the card, for this provider where it ran then.
                  ...(followUp.providerLocal === false && followUp.consentAcknowledgedAt
                    ? { hostedProviderConsent: { tenantId: followUp.tenantId, providerId: followUp.providerId, ...(followUp.model ? { model: followUp.model } : {}), acknowledgedAt: followUp.consentAcknowledgedAt } }
                    : {}),
                },
                () => undefined,
                {
                  signal: AbortSignal.any([signal, controller.signal]),
                  scope: { tenantId: followUp.tenantId, providerId: followUp.providerId, ...(followUp.model ? { model: followUp.model } : {}), isLocal: providerForModel(provider, followUp.model)?.isLocal === true },
                  // Checked against the stored follow-up instead of the five-minute window of a typed send.
                  scheduledConsent: (check) => this.novaFollowUpConsentMatches(followUp.id, check, fresh.endpoint),
                  // The model is built for the endpoint the follow-up was set for, not one saved since.
                  providerBinding: { endpoint: followUp.providerEndpoint },
                },
              ),
              timedOut,
            ]);
          } finally {
            clearTimeout(timer);
          }
        });
      } catch (error) {
        if (from === "pending" && error instanceof TenantClosedError) return finish("skipped-organization");
        throw error;
      }
      if (skipped && skipped.decision !== "run") return finish(skipped.decision, skipped.reason ? { reason: skipped.reason } : {});
      if (!result) return;
      const conversationId = result.conversation.id;
      try {
        await this.chatService.renameIntuneChatConversation(conversationId, `Follow-up: ${followUp.question}`.slice(0, 120));
      } catch (error) {
        console.warn("[nova] the follow-up conversation keeps its first title", errorText(error));
      }
      if (result.assistantMessage.status !== "completed")
        return finish("failed", { conversationId, reason: (result.assistantMessage.error || "Chat did not complete the answer.").slice(0, 300) });
      finish("completed", { conversationId });
    } catch (error) {
      finish("failed", { reason: errorText(error).slice(0, 300) });
    }
  }

  /**
   * Whether a hosted Chat call at fire time is the one the admin consented
   * to on the card: the running follow-up, its organization, provider,
   * model, consent time and, for Ollama, LM Studio and Azure OpenAI, the
   * endpoint read inside the lease just before the call.
   */
  private novaFollowUpConsentMatches(id: string, check: { tenantId?: string; providerId: ProviderId; model?: string; acknowledgedAt: string }, endpoint: string | undefined): boolean {
    const current = this.novaFollowUps.get(id);
    return (
      current !== undefined &&
      current.status === "running" &&
      current.providerLocal === false &&
      current.consentAcknowledgedAt !== undefined &&
      check.acknowledgedAt === current.consentAcknowledgedAt &&
      check.tenantId === current.tenantId &&
      check.providerId === current.providerId &&
      check.model === current.model &&
      (current.providerEndpoint ?? undefined) === (endpoint ?? undefined)
    );
  }

  async dismissManagedPolicyNotice(): Promise<AppState> {
    await this.serialize(async () => {
      const persisted = await this.read();
      const record = persisted.managedPolicy;
      if (!record?.issuesFingerprint || record.noticeDismissedFor === record.issuesFingerprint) return;
      await this.write({ ...persisted, managedPolicy: { ...record, noticeDismissedFor: record.issuesFingerprint } });
    });
    return this.getAppState();
  }

  async setActiveProvider(id: ProviderId): Promise<AppState> {
    if (!isProviderId(id)) {
      throw new Error(`Unknown provider: ${String(id)}`);
    }
    this.requireProviderAllowed(id);
    const pairedModel = id === "machines"
      ? (await this.listProviders()).find(provider => provider.id === id)?.models[0]
      : undefined;

    await this.serialize(async () => {
      const persisted = await this.read();
      const { providerAutoSelection: _cleared, ...rest } = persisted;
      await this.write({
        ...rest,
        activeProviderId: id,
        providerChosenByUser: true,
        ...(pairedModel && !persisted.activeModelByProviderId?.[id]
          ? { activeModelByProviderId: { ...persisted.activeModelByProviderId, [id]: pairedModel } } : {}),
      });
    });
    // Selecting a provider is an explicit action on it: it is checked in full.
    await this.detectProvider(id);
    return this.getAppState();
  }

  /**
   * Selects a provider and its model together, validated first and written
   * once, so a failed model never leaves the provider half switched.
   */
  async setActiveProviderAndModel(id: ProviderId, model: string): Promise<AppState> {
    if (!isProviderId(id)) throw new Error(`Unknown provider: ${String(id)}`);
    if (typeof model !== "string" || !model.trim()) throw new Error("A model name is required.");
    const provider = (await this.listProviders()).find((entry) => entry.id === id);
    if (!provider) throw new Error(`Provider not found: ${id}`);
    if ((provider.id === "machines" || provider.id === "windows-ai" || provider.models.length > 0) && !provider.models.includes(model)) {
      throw new Error(`${provider.name} does not list ${model}. Scan again, then choose a model it lists.`);
    }
    await this.serialize(async () => {
      const persisted = await this.read();
      const { providerAutoSelection: _cleared, ...rest } = persisted;
      await this.write({
        ...rest,
        activeProviderId: id,
        providerChosenByUser: true,
        activeModelByProviderId: { ...persisted.activeModelByProviderId, [id]: model },
      });
    });
    return this.getAppState();
  }

  async dismissProviderAutoSelectNotice(): Promise<AppState> {
    await this.serialize(async () => {
      const persisted = await this.read();
      if (!persisted.providerAutoSelection || persisted.providerAutoSelection.noticeDismissed) {
        return;
      }
      await this.write({
        ...persisted,
        providerAutoSelection: { ...persisted.providerAutoSelection, noticeDismissed: true },
      });
    });
    return this.getAppState();
  }

  /**
   * Selects the first ready local provider when the user never chose one and the
   * active one is not ready. Runs whenever provider readiness is listed for
   * app state, so a local runtime started later is picked up too. Hosted
   * providers are never selected here: that would send tenant data off the
   * device without the user deciding it.
   */
  private async autoSelectLocalProvider(
    persisted: PersistedState,
    providers: ProviderSummary[],
  ): Promise<PersistedState> {
    if (persisted.providerChosenByUser !== false) return persisted;
    // The IT policy file's provider stays, ready or not.
    if (this.managedPolicy?.values.defaultProvider) return persisted;
    const candidate = pickLocalProviderToAutoSelect(providers, persisted.activeProviderId);
    if (!candidate) return persisted;
    return this.serialize(async () => {
      // Re-check against the latest state: the user may have picked a
      // provider since the first read.
      const current = await this.read();
      if (current.providerChosenByUser !== false) {
        return current;
      }
      const next = pickLocalProviderToAutoSelect(providers, current.activeProviderId);
      if (!next) return current;
      const updated: PersistedState = {
        ...current,
        activeProviderId: next.id,
        providerAutoSelection: { providerId: next.id, noticeDismissed: false },
      };
      await this.write(updated);
      console.info(`[providers] selected local provider ${next.id} automatically`);
      return updated;
    });
  }

  async setActiveModel(
    providerId: ProviderId,
    model: string | null,
  ): Promise<AppState> {
    if (!isProviderId(providerId)) {
      throw new Error(`Unknown provider: ${String(providerId)}`);
    }
    this.requireProviderAllowed(providerId);
    const lockedModel = managedLockedModel(this.managedPolicy, providerId);
    if (lockedModel && model !== lockedModel) {
      throw new ManagedPolicyError(modelLockedMessage(lockedModel, this.providerName(providerId)));
    }
    if (model !== null) {
      if (typeof model !== "string" || model.trim().length === 0) {
        throw new Error("setActiveModel: model must be a non-empty string or null.");
      }
      // Validate that the model is one the provider actually has.
      const providers = await this.listProviders();
      const provider = providers.find((p) => p.id === providerId);
      if (!provider) {
        throw new Error(`Provider not found: ${providerId}`);
      }
      const known = provider.models ?? [];
      if ((providerId === "windows-ai" || known.length > 0) && !known.includes(model)) {
        throw new Error(
          `Model "${model}" is not installed for ${provider.name}. Available: ${known.join(", ")}.`,
        );
      }
    }

    await this.serialize(async () => {
      const persisted = await this.read();
      const next = { ...(persisted.activeModelByProviderId ?? {}) };
      if (model === null) {
        delete next[providerId];
      } else {
        next[providerId] = model;
      }
      const cleaned = Object.keys(next).length > 0 ? next : undefined;
      const updated: PersistedState = {
        ...persisted,
        ...(cleaned ? { activeModelByProviderId: cleaned } : {}),
      };
      if (!cleaned) {
        delete updated.activeModelByProviderId;
      }
      await this.write(updated);
    });

    return this.getAppState();
  }

  async listTenants(): Promise<TenantRecord[]> {
    const persisted = await this.read();
    return persisted.tenants;
  }

  async hasConnectedTenant(): Promise<boolean> {
    const persisted = await this.read();
    return persisted.tenants.length > 0;
  }

  async hasEnabledSchedule(): Promise<boolean> {
    const persisted = await this.read();
    return persisted.installedAgents.some((agent) => agent.schedule?.enabled === true) || this.officeService.state().personas.some(p => p.enabled && (p.intervalMinutes !== null || Boolean(p.calendar) || Boolean(p.watch)));
  }

  async hasEnabledBackgroundWork(): Promise<boolean> {
    if (this.officeService.state().personas.some(p => p.enabled && (p.intervalMinutes !== null || Boolean(p.calendar) || Boolean(p.watch)))) return true;
    const persisted = await this.read();
    if (persisted.installedAgents.some((agent) => agent.schedule?.enabled === true)) {
      return true;
    }
    if (!this.intelligenceStore) return false;
    return persisted.tenants.some(
      (tenant) =>
        this.intelligenceStore?.getGraphCacheRefreshSchedule(tenant.id).enabled === true,
    );
  }

  async getAgentSchedule(slug: string): Promise<AgentSchedule | undefined> {
    const persisted = await this.read();
    return persisted.installedAgents.find((agent) => agent.slug === slug)?.schedule;
  }

  async getSchedulerStatus() {
    const persisted = await this.read();
    return this.deriveSchedulerStatus(persisted);
  }

  private deriveSchedulerStatus(persisted: PersistedState) {
    const scheduledAgents = persisted.installedAgents.filter(
      (agent) => agent.schedule?.enabled === true,
    );
    const localIds = new Set(this.localScheduleIds(persisted));
    const next = [
      ...scheduledAgents.filter(agent => localIds.has(agent.id))
        .map(agent => ({ agent, dueAt: scheduleDueAtMs(agent) })),
      ...this.officeService.state().personas.filter(p => p.enabled && p.nextRunAt)
        .map(p => ({ agent: { name: p.name }, dueAt: Date.parse(p.nextRunAt!) })),
    ].filter(item => Number.isFinite(item.dueAt)).sort((a, b) => a.dueAt - b.dueAt)[0];
    const scheduledRuns = persisted.runs.filter((run) => run.trigger === "schedule" && ranOnThisDesktop(run));
    const latestWake = scheduledRuns[0];
    const latestSuccess = scheduledRuns.find((run) => run.status === "completed");
    // Destination-review skips were recorded as failed runs without a start time.
    // Their current review notice comes from the schedule, even after a restart.
    const skipMessage = latestWake?.error ?? latestWake?.summary;
    const skippedForReview = !latestWake?.startedAt &&
      skipMessage?.startsWith("Skipped: ") &&
      skipMessage.endsWith("Review the schedule to continue.");
    const latestFailureMessage = latestWake?.status === "failed" && !skippedForReview
      ? humanizeScheduledRunError(latestWake.error ?? latestWake.summary ?? "Scheduled run failed.", latestWake.accessDenial, latestWake.graphDenialChecked === true)
      : undefined;
    return {
      supported: process.platform !== "linux",
      enabled: false,
      requiresTenant: persisted.tenants.length === 0,
      activeScheduleCount: scheduledAgents.length + this.officeService.state().personas.filter(p => p.enabled && (p.intervalMinutes !== null || Boolean(p.calendar) || Boolean(p.watch))).length,
      ...(latestWake ? { lastWakeAt: latestWake.queuedAt } : {}),
      ...(latestSuccess?.finishedAt ? { lastSuccessAt: latestSuccess.finishedAt } : {}),
      ...(latestFailureMessage ? { lastError: latestFailureMessage } : {}),
      ...(next
        ? {
            nextDueAt: new Date(next.dueAt).toISOString(),
            nextDueAgentName: next.agent.name,
          }
        : {}),
    };
  }

  async listRequestedScopes(): Promise<RequestedScope[]> {
    // One row per part scope, with the reason from the service registry.
    // A scope shared by several parts appears once per part. Bare names:
    // MSAL gets the resource form.
    return SERVICE_PARTS.flatMap((part) =>
      part.scopes.map((scope) => ({
        service: part.service,
        partId: part.id,
        name: scope.name,
        mode: "read" as const,
        rationale: scope.reason,
      })),
    );
  }

  async connectTenant(options: ConnectTenantOptions = {}): Promise<AppState> {
    this.requireRegistrationAllowed(options.appRegistration);
    this.tenantConnectController?.abort();
    const controller = new AbortController();
    this.tenantConnectController = controller;
    // Resolve which Entra app identity signs in. A custom registration
    // must be a public client (Authorization Code + PKCE, loopback
    // redirect); there is deliberately no client secret to supply.
    const directoryTenantId = options.appRegistration?.directoryTenantId?.trim();
    const label = options.appRegistration?.label
      ?.trim()
      .slice(0, SAVED_APP_REGISTRATION_LABEL_MAX_LENGTH);
    const registration: TenantAppRegistration = options.appRegistration
      ? {
          kind: "custom",
          clientId: requireClientId(options.appRegistration.clientId),
          authority: authorityForDirectory(directoryTenantId),
          ...(label ? { label } : {}),
        }
      : { kind: "openadminos", clientId: defaultClientId() };
    const client = this.msalClientFor(registration);
    // An own registration signs in with everything the app was granted and
    // its services follow from the token. The OpenAdminOS app asks for the
    // baseline sign-in scopes plus the chosen parts, deduplicated.
    const scopes =
      registration.kind === "custom"
        ? CUSTOM_REGISTRATION_SCOPES
        : toResourceScopes(requestedScopes(options.partIds ?? []));
    let result;
    try {
      result = await this.interactiveSignIn({
        client,
        scopes,
        openBrowser: this.openBrowser,
        signal: controller.signal,
        timeoutMs: 300_000,
      });
    } catch (error) {
      throw await this.signInFailure(error, registration);
    } finally {
      if (this.tenantConnectController === controller) {
        this.tenantConnectController = undefined;
      }
    }

    if (!result.account) {
      throw new Error(
        "Microsoft sign-in did not return an account. Try connecting again from Connections.",
      );
    }
    const account = result.account;
    const homeAccountId = account.homeAccountId;
    const displayName =
      account.tenantId && account.username
        ? account.username.split("@")[1] ?? account.tenantId
        : account.tenantId ?? "tenant";

    const tenantId = account.tenantId ?? homeAccountId;
    const addedAt = new Date().toISOString();
    const tenant: TenantRecord = {
      id: tenantId,
      homeAccountId,
      displayName,
      username: account.username,
      addedAt,
      lastUsedAt: addedAt,
      // Only what the token carries counts as granted.
      grantedScopes: grantsFromTokenScopes(scopesFromAuthenticationResult(result)),
      appRegistration: registration,
      // A check still running for the previous connection saves nothing.
      connectionId: randomUUID(),
    };

    let replaced: TenantRecord | undefined;
    await this.serialize(async () => {
      const persisted = await this.read();
      this.openTenantForConnection(persisted, tenant.id);
      const existingIdx = persisted.tenants.findIndex((t) => t.id === tenant.id);
      const nextTenants = [...persisted.tenants];
      if (existingIdx >= 0) {
        replaced = nextTenants[existingIdx];
        // A new sign-in starts a new probe, so an earlier warning is stale.
        const { tierProbeWarning: _stale, ...previous } = nextTenants[existingIdx]!;
        nextTenants[existingIdx] = { ...previous, ...tenant };
      } else {
        nextTenants.push(tenant);
      }
      await this.write({
        ...persisted,
        tenants: nextTenants,
        activeTenantId: tenant.id,
        ...(registration.kind === "custom"
          ? {
              savedAppRegistrations: rememberAppRegistration(
                persisted.savedAppRegistrations,
                {
                  clientId: registration.clientId,
                  ...(directoryTenantId ? { directoryTenantId } : {}),
                  ...(label ? { label } : {}),
                  lastUsedAt: addedAt,
                },
              ),
            }
          : {}),
      });
    });

    // A check that started on the previous connection stops and saves nothing.
    this.supersedeTenantCheck(tenant.id, "reconnected", tenant.connectionId);
    if (replaced) await this.forgetReplacedSignIn(replaced, tenant);
    // One that registered for the previous connection in the meantime too,
    // so it cannot block this connection's license check.
    this.supersedeTenantCheck(tenant.id, "reconnected", tenant.connectionId);

    // Background probe: detect the tenant's Entra ID tier so Agent Hub
    // can badge incompatible agents. `unknown` is treated as informational
    // (badges shown, runs not blocked). A probe that cannot finish, such as
    // another account signing in, is saved as a tenant warning.
    void this.backgroundTierProbe(tenant);

    return this.getAppState();
  }

  /** A locked registration in the IT policy file is the only one sign-in may use. */
  private requireRegistrationAllowed(registration: ConnectTenantOptions["appRegistration"]): void {
    if (!isManagedSettingLocked(this.managedPolicy, "appRegistration")) return;
    const managed = this.managedPolicy!.values.appRegistration!;
    const requested = registration
      ? registrationKey({ clientId: registration.clientId, directoryTenantId: registration.directoryTenantId })
      : undefined;
    if (requested !== policyRegistrationKey(this.managedPolicy)) {
      throw new ManagedPolicyError(registrationLockedMessage(managed.label ?? managed.clientId));
    }
  }

  /**
   * Forget a remembered custom registration. Connected tenants keep their
   * own pinned registration, so their sign-in is unaffected.
   */
  async removeSavedAppRegistration(
    clientId: string,
    directoryTenantId?: string,
  ): Promise<AppState> {
    if (
      isManagedSettingLocked(this.managedPolicy, "appRegistration") &&
      registrationKey({ clientId, directoryTenantId }) === policyRegistrationKey(this.managedPolicy)
    ) {
      throw new ManagedPolicyError(registrationLockedMessage(this.managedPolicy?.values.appRegistration?.label ?? clientId));
    }
    await this.serialize(async () => {
      const persisted = await this.read();
      const savedAppRegistrations = forgetAppRegistration(
        persisted.savedAppRegistrations,
        { clientId, directoryTenantId },
      );
      await this.write({ ...persisted, savedAppRegistrations });
    });
    return this.getAppState();
  }

  async addTenantAccess(
    tenantId: string,
    partIds: readonly string[],
  ): Promise<AppState> {
    const persisted = await this.read();
    const tenant = persisted.tenants.find((entry) => entry.id === tenantId);
    if (!tenant) {
      throw new Error("Tenant not found. Refresh Settings and try again.");
    }
    if (tenant.appRegistration?.kind === "custom") {
      // Consent for an own registration is granted on the app itself.
      throw new Error(
        "Add these permissions to your app registration, then choose Check again.",
      );
    }
    const parts = partIds.map((id) => servicePartById(id));
    if (parts.length === 0 || parts.some((part) => !part || part.planned)) {
      throw new Error("Choose a service part that can be added.");
    }
    const scopeNames = [
      ...new Set(parts.flatMap((part) => part!.scopes.map((scope) => scope.name))),
    ];
    return this.runTenantCheck(tenant, "access", async (operation) => {
      let result;
      try {
        result = await this.tenantCheckSignIn(operation, tenant, toResourceScopes(scopeNames));
      } catch (error) {
        throw await this.signInFailure(error, tenant.appRegistration);
      }
      // Consent from another account must not change this tenant's grants.
      assertSignedInAccount(result, connectedAccountOf(tenant));
      const granted = grantsFromTokenScopes(result.scopes);
      const updated = { ...tenant, grantedScopes: mergeGrantedScopes(tenant, granted) };
      // From here a cancel keeps the new access; only the license check stops.
      operation.grants = "added";
      operation.probing = needsTierProbe(updated);
      await this.saveCheckGrants(operation, (entry) => mergeGrantedScopes(entry, granted));
      // The new grants can include Organization.Read.All, so the license
      // check runs now instead of waiting for the next sign-in.
      await this.probeTenantTier(operation, updated, { force: true });
      return this.getAppState();
    });
  }

  /**
   * Check again for an own registration: get a fresh `.default` token and
   * replace the stored grants with what it carries. Falls back to an
   * interactive sign-in when the refresh token cannot be used. When the
   * last license check did not finish, it runs again even if the grants
   * are unchanged.
   */
  async refreshTenantGrants(tenantId: string): Promise<AppState> {
    const persisted = await this.read();
    const tenant = persisted.tenants.find((entry) => entry.id === tenantId);
    if (!tenant) {
      throw new Error("Tenant not found. Refresh Settings and try again.");
    }
    if (tenant.appRegistration?.kind !== "custom") {
      throw new Error(
        "Check again applies to your own app registration. Use Add access in Connections for the OpenAdminOS app.",
      );
    }
    return this.runTenantCheck(tenant, "permissions", async (operation) => {
      let result;
      try {
        // Bound to the stored account in the stored directory, and checked
        // against both before the grants are replaced.
        result = await acquireTokenSilent({
          client: this.msalClientForTenant(tenant),
          account: connectedAccountOf(tenant),
          authority: tenant.appRegistration?.authority,
          scopes: CUSTOM_REGISTRATION_SCOPES,
          forceRefresh: true,
          signal: operation.signal,
        });
      } catch (silentError) {
        if (silentError instanceof TenantAccountMismatchError) throw silentError;
        if (!isInteractionRequired(silentError)) {
          throw await this.signInFailure(silentError, tenant.appRegistration);
        }
        try {
          result = await this.tenantCheckSignIn(operation, tenant, CUSTOM_REGISTRATION_SCOPES);
        } catch (error) {
          throw await this.signInFailure(error, tenant.appRegistration);
        }
        // A fresh sign-in could be anyone, so it must match before grants
        // are replaced.
        assertSignedInAccount(result, connectedAccountOf(tenant));
      }
      // A token that answers after a cancel or the deadline is not used.
      operation.signal.throwIfAborted();
      const grants = grantsFromTokenScopes(scopesFromAuthenticationResult(result));
      const previous = new Set((tenant.grantedScopes ?? []).map(qualifyScope));
      const unchanged =
        tenant.grantedScopes !== undefined &&
        grants.length === previous.size &&
        grants.every((grant) => previous.has(grant));
      // Unchanged grants still retry a license check that did not finish.
      if (unchanged && !tenant.tierProbeWarning) throw new TenantGrantsUnchangedError();
      const updated = { ...tenant, grantedScopes: grants };
      operation.grants = unchanged ? "unchanged" : "updated";
      operation.probing = needsTierProbe(updated);
      if (!unchanged) await this.saveCheckGrants(operation, () => grants);
      await this.probeTenantTier(operation, updated, { force: true });
      return this.getAppState();
    });
  }

  /**
   * Retry license check: run only the Entra tier and license probe, with
   * the same cancel and deadline as Check again. Grants are not changed.
   */
  async retryTenantLicenseCheck(tenantId: string): Promise<AppState> {
    const persisted = await this.read();
    const tenant = persisted.tenants.find((entry) => entry.id === tenantId);
    if (!tenant) {
      throw new Error("Tenant not found. Refresh Settings and try again.");
    }
    return this.runTenantCheck(tenant, "license", async (operation) => {
      await this.probeTenantTier(operation, tenant, { force: true });
      return this.getAppState();
    });
  }

  /**
   * Cancel the check or license probe running for a tenant. Its caller
   * rejects with `TenantCheckCancelledError`, whose message says what was
   * kept.
   */
  cancelTenantCheck(tenantId: string): void {
    this.tenantChecks.get(tenantId)?.stop("cancelled");
  }

  /**
   * Stops the operation of a tenant that was reconnected or disconnected.
   * It is released at once, so a new operation can start. An operation
   * already on `keepConnectionId` keeps running.
   */
  private supersedeTenantCheck(
    tenantId: string,
    how: TenantSuperseded,
    keepConnectionId?: string,
  ): void {
    const entry = this.tenantChecks.get(tenantId);
    if (!entry) return;
    if (keepConnectionId !== undefined && entry.connectionId === keepConnectionId) return;
    this.tenantChecks.delete(tenantId);
    entry.superseded = how;
    entry.controller.abort("superseded" satisfies TenantCheckAbort);
  }

  /**
   * Runs one tenant operation: at most one per tenant, with a cancel and
   * an overall deadline. It rejects as soon as its signal aborts, even
   * when a step ignores the signal, so the tenant is always released.
   * A cancelled or expired license check is saved as a warning.
   */
  private async runTenantCheck<T>(
    tenant: TenantRecord,
    kind: TenantCheckKind,
    work: (operation: TenantOperation) => Promise<T>,
  ): Promise<T> {
    if (this.tenantChecks.has(tenant.id)) throw new TenantCheckBusyError();
    const controller = new AbortController();
    const deadlineMs = this.tenantCheckDeadlineMs;
    const entry = {
      progress: { tenantId: tenant.id, kind, phase: "checking" } as TenantCheckProgress,
      controller,
      connectionId: tenant.connectionId,
      superseded: undefined as TenantSuperseded | undefined,
      stop(reason: "cancelled" | "timeout") {
        if (!operation.committed) controller.abort(reason satisfies TenantCheckAbort);
      },
    };
    this.tenantChecks.set(tenant.id, entry);
    this.emitStateChanged("tenant-check");
    const owns = () => this.tenantChecks.get(tenant.id) === entry;
    const host = this;
    const operation: TenantOperation = {
      tenantId: tenant.id,
      connectionId: tenant.connectionId,
      seq: ++this.tenantCheckSeq,
      signal: controller.signal,
      get phase() {
        return entry.progress.phase;
      },
      setPhase(phase) {
        if (entry.progress.phase === phase || !owns()) return;
        entry.progress = { ...entry.progress, phase };
        host.emitStateChanged("tenant-check");
      },
      probing: kind === "license" && needsTierProbe(tenant),
      committed: false,
    };
    // A referenced timer keeps the deadline real in any process; it is cleared
    // in the finally block below whichever way the operation ends.
    const timer = setTimeout(() => entry.stop("timeout"), deadlineMs);
    try {
      return await awaitWithSignal(work(operation), controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) throw error;
      const abort = controller.signal.reason as TenantCheckAbort;
      if (abort === "superseded") throw new TenantCheckSupersededError(entry.superseded ?? "reconnected");
      const within = deadlineText(deadlineMs);
      if (operation.probing) {
        void this.saveTierProbeOutcome(operation, abortedTierProbe(abort, within), { afterAbort: true })
          .catch((writeError) => console.error(`[probeEntraTier] ${tenant.displayName}: could not save the stopped license check`, writeError));
      }
      const message = abortedCheckMessage(kind, operation, abort, within);
      throw abort === "cancelled"
        ? new TenantCheckCancelledError(message)
        : new TenantCheckTimeoutError(message);
    } finally {
      clearTimeout(timer);
      if (owns()) this.tenantChecks.delete(tenant.id);
      this.emitStateChanged("tenant-check");
    }
  }

  /** An interactive sign-in inside a tenant operation, reported as its sign-in phase. */
  private async tenantCheckSignIn(
    operation: TenantOperation,
    tenant: TenantRecord,
    scopes: string[],
  ): Promise<AuthenticationResult> {
    const previous = operation.phase;
    operation.setPhase("sign-in");
    try {
      const result = await this.interactiveSignIn({
        client: this.msalClientForTenant(tenant),
        scopes,
        openBrowser: this.openBrowser,
        signal: operation.signal,
        timeoutMs: 300_000,
        ...signInTargetFor(tenant),
      });
      // A sign-in that answers after a cancel or the deadline is not used.
      operation.signal.throwIfAborted();
      return result;
    } finally {
      operation.setPhase(previous);
    }
  }

  /**
   * Saves grants from a verified token. Their commit point is the token:
   * the caller records `operation.grants` before queuing the save, so a
   * later cancel keeps them and the message says so. Inside the write
   * queue, after the read and right before the write, only the connection
   * is checked again: a reconnect or disconnect drops the save.
   */
  private async saveCheckGrants(
    operation: TenantOperation,
    grantsFor: (entry: TenantRecord) => string[],
  ): Promise<void> {
    let saved = false;
    await this.serialize(async () => {
      const persisted = await this.read();
      this.assertSameConnection(persisted, operation);
      await this.write({
        ...persisted,
        tenants: persisted.tenants.map((entry) =>
          entry.id === operation.tenantId ? { ...entry, grantedScopes: grantsFor(entry) } : entry,
        ),
      });
      saved = true;
    });
    if (saved) this.emitStateChanged("tenant-grants");
  }

  private sameConnection(entry: TenantRecord, operation: TenantOperation): boolean {
    return entry.id === operation.tenantId && entry.connectionId === operation.connectionId;
  }

  /**
   * Throws when the tenant was reconnected or disconnected since the
   * operation started, including in the gap before it registered, which
   * no supersede reaches. The caller then reports it instead of success.
   */
  private assertSameConnection(persisted: PersistedState, operation: TenantOperation): void {
    const current = persisted.tenants.find((entry) => entry.id === operation.tenantId);
    if (current && this.sameConnection(current, operation)) return;
    throw new TenantCheckSupersededError(current ? "reconnected" : "disconnected");
  }

  cancelConnectTenant(): void {
    this.tenantConnectController?.abort();
    this.tenantConnectController = undefined;
  }

  /**
   * Fire a tenant tier probe for every persisted tenant. Do not call
   * this during app startup: MSAL token-cache reads can trigger the
   * macOS Keychain prompt before the user has taken an auth-related
   * action. Keep this behind explicit tenant or run flows.
   */
  async probeAllTenants(): Promise<void> {
    const persisted = await this.read().catch(() => null);
    if (!persisted) return;
    await Promise.all(
      persisted.tenants.map((tenant) => this.backgroundTierProbe(tenant, { force: true })),
    );
  }

  /**
   * A license check nobody waits for, as a tenant operation, so Settings
   * and the tenant switcher show it with a Cancel. Skipped while another
   * check runs for the tenant. A probe that cannot finish keeps the
   * stored tier and licenses and is saved as a warning.
   */
  private async backgroundTierProbe(
    tenant: TenantRecord,
    options: { force?: boolean } = {},
  ): Promise<void> {
    if (this.tenantChecks.has(tenant.id)) return;
    await this.runTenantCheck(tenant, "license", (operation) =>
      this.probeTenantTier(operation, tenant, options),
    ).catch((error) =>
      console.warn(
        `[probeEntraTier] ${tenant.displayName}: ${error instanceof Error ? error.message : String(error)}`,
      ),
    );
  }

  /**
   * Fetch `/subscribedSkus` inside a tenant operation and save the Entra
   * tier and licenses, or the warning that says why the check did not
   * finish. Skipped when Organization.Read.All is not granted, and,
   * without `force`, when the last probe finished within a day.
   */
  private async probeTenantTier(
    operation: TenantOperation,
    tenant: TenantRecord,
    options: { force?: boolean },
  ): Promise<void> {
    let outcome: TierProbeOutcome;
    try {
      outcome = await this.readEntraTier(operation, tenant, options);
    } catch (error) {
      // A stopped operation is reported by runTenantCheck.
      if (operation.signal.aborted) throw error;
      outcome = { kind: "failed", warning: tierProbeWarningFor(error, tenant.appRegistration) };
    }
    await this.saveTierProbeOutcome(operation, outcome);
  }

  /**
   * Saves a license check result. The commit point is inside the write
   * queue, after the read and right before the write: the result is
   * dropped when its operation was stopped (unless this is the stop being
   * recorded), when a newer result is saved, or when the tenant was
   * reconnected or disconnected. Past that point the operation is
   * committed and a cancel no longer stops it.
   */
  private async saveTierProbeOutcome(
    operation: TenantOperation,
    outcome: TierProbeOutcome,
    options: { afterAbort?: boolean } = {},
  ): Promise<void> {
    if (outcome.kind === "recent") return;
    let saved = false;
    await this.serialize(async () => {
      const persisted = await this.read();
      // Commit point.
      if (operation.signal.aborted && !options.afterAbort) return;
      if ((this.savedTierProbeSeq.get(operation.tenantId) ?? 0) > operation.seq) return;
      if (options.afterAbort) {
        if (!persisted.tenants.some((entry) => this.sameConnection(entry, operation))) return;
      } else {
        this.assertSameConnection(persisted, operation);
        operation.committed = true;
      }
      await this.write({
        ...persisted,
        tenants: persisted.tenants.map((entry) =>
          entry.id === operation.tenantId ? withTierProbeOutcome(entry, outcome) : entry,
        ),
      });
      this.savedTierProbeSeq.set(operation.tenantId, operation.seq);
      saved = true;
    });
    if (saved) this.emitStateChanged("tenant-probe");
  }

  /** Reads the tier and licenses without saving them. Throws on any failure. */
  private async readEntraTier(
    operation: TenantOperation,
    tenant: TenantRecord,
    options: { force?: boolean },
  ): Promise<Exclude<TierProbeOutcome, { kind: "failed" | "cancelled" }>> {
    // The probe reads /subscribedSkus. Without Organization.Read.All it
    // would open a consent prompt the admin did not ask for, so the
    // licenses are not checked until a service that includes it is
    // connected. That is a designed state, not a warning.
    if (!needsTierProbe(tenant)) return { kind: "not-granted" };
    const DAY_MS = 24 * 60 * 60 * 1000;
    const recent =
      tenant.entraTier &&
      tenant.entraTier !== "unknown" &&
      tenant.entraTierDetectedAt &&
      Date.now() - new Date(tenant.entraTierDetectedAt).getTime() < DAY_MS;
    // Re-probe even when recent if the licenses panel hasn't been
    // populated yet (migration from pre-license-panel persisted state).
    const licensesMissing = tenant.relevantLicenses === undefined;
    if (recent && !licensesMissing && !options.force) {
      return { kind: "recent" };
    }
    operation.setPhase("licenses");
    const session = createTenantSession({
      client: this.msalClientForTenant(tenant),
      tenantId: tenant.id,
      username: tenant.username,
      homeAccountId: tenant.homeAccountId,
      authority: tenant.appRegistration?.authority,
      signal: operation.signal,
      acquireInteractive: async (scopes) => {
        const signIn = await this.tenantCheckSignIn(operation, tenant, scopes);
        assertSignedInAccount(signIn, connectedAccountOf(tenant));
        return signIn;
      },
    });
    // Any failure throws, including another account signing in, so what
    // is stored is never replaced by a guess.
    const result = await probeSubscribedSkus(
      (scopes) => this.tenantLifecycle.guardToken(tenant.id, () => session.acquireTokenForScopes(scopes)),
      undefined,
      this.tenantLifecycle.guardedFetch(tenant.id),
      { signal: operation.signal },
    );
    // Surface SKUs we recognise but couldn't map to a friendly name.
    // Lands in the dev log so we can grow RELEVANT_SKU_NAMES quickly
    // when Microsoft ships a new tier.
    const surfaced = new Set(result.relevantLicenses.map((l) => l.skuPartNumber));
    const unmatched = result.allSkuPartNumbers.filter((p) => !surfaced.has(p));
    if (unmatched.length > 0) {
      console.log(
        `[probeEntraTier] ${tenant.displayName}: unmatched skuPartNumbers (add to RELEVANT_SKU_NAMES if these should appear in the Licenses panel):`,
        unmatched,
      );
    }
    return {
      kind: "found",
      fields: {
        entraTier: result.tier,
        entraTierDetectedAt: new Date().toISOString(),
        relevantLicenses: result.relevantLicenses,
        intuneLicensed: result.intuneLicensed,
      },
    };
  }

  async setActiveTenant(id: string): Promise<AppState> {
    await this.serialize(async () => {
      const persisted = await this.read();
      if (!persisted.tenants.some((tenant) => tenant.id === id)) {
        throw new Error(`Tenant not found: ${id}`);
      }
      const lastUsedAt = new Date().toISOString();
      await this.write({
        ...persisted,
        tenants: persisted.tenants.map((tenant) =>
          tenant.id === id ? { ...tenant, lastUsedAt } : tenant,
        ),
        activeTenantId: id,
      });
    });
    return this.getAppState();
  }

  /** The active organization's tenant right now, for checks at the moment an action runs. */
  async activeTenantId(): Promise<string | undefined> {
    // A tenant being disconnected is not active for Nova actions.
    const active = (await this.read()).activeTenantId;
    return active && !this.tenantLifecycle.isWritable(active) ? undefined : active;
  }

  async setActiveOrganization(id: string | null): Promise<AppState> {
    await this.serialize(async () => {
      const persisted = await this.read();
      if (id === null) {
        const next = { ...persisted };
        delete next.activeTenantId;
        await this.write(next);
        return;
      }
      const organization = (persisted.organizations ?? []).find((entry) => entry.id === id);
      const tenantId = organization?.connections.microsoft365?.tenantId;
      if (!organization || !tenantId || !persisted.tenants.some((tenant) => tenant.id === tenantId)) {
        throw new Error("That organization is no longer on this device. Choose another one from the organization menu.");
      }
      const lastUsedAt = new Date().toISOString();
      await this.write({
        ...persisted,
        tenants: persisted.tenants.map((tenant) =>
          tenant.id === tenantId ? { ...tenant, lastUsedAt } : tenant,
        ),
        activeTenantId: tenantId,
      });
    });
    return this.getAppState();
  }

  async renameOrganization(id: string, name: string): Promise<AppState> {
    const normalized = normalizeOrganizationName(name);
    if (!normalized) {
      throw new Error("Enter a name for the organization.");
    }
    // A new name over the limit is refused, not cut: the admin sees the name kept.
    const collapsed = name.replace(/\s+/g, " ").trim();
    if (organizationNameLength(collapsed) > ORGANIZATION_NAME_MAX_LENGTH) {
      throw new Error(`Use at most ${ORGANIZATION_NAME_MAX_LENGTH} characters for the organization name.`);
    }
    await this.serialize(async () => {
      const persisted = await this.read();
      const organizations = persisted.organizations ?? [];
      const target = organizations.find((entry) => entry.id === id);
      if (!target) {
        throw new Error("That organization is no longer on this device. Reopen Connections and try again.");
      }
      await this.write({
        ...persisted,
        organizations: organizations.map((entry) => (entry.id === id ? { ...entry, name: normalized } : entry)),
      });
    });
    return this.getAppState();
  }

  async assignAgentSchedule(slug: string, organizationId: string): Promise<AppState> {
    await this.serialize(async () => {
      const persisted = await this.read();
      // A schedule that is moving, or that a module place runs, keeps its organization: that place is paired for it.
      const held = persisted.installedAgents.find((entry) => entry.slug === slug || entry.id === slug);
      if (held && (this.movingSchedules.has(held.id) || this.movingSchedules.has(held.slug))) throw new ScheduleMoveInProgressError(held.name);
      const place = held ? this.scheduleRunsElsewhere?.(held.id) : undefined;
      if (held && place) throw new Error(placementBlocksCopy(held.name, place, "assign it"));
      const organization = (persisted.organizations ?? []).find((entry) => entry.id === organizationId);
      if (!organization) {
        throw new Error("That organization is no longer on this device. Choose another one for this schedule.");
      }
      if (!organization.connections.microsoft365) {
        throw new Error("This version of OpenAdminOS cannot run schedules in that organization. Choose another one, or update OpenAdminOS.");
      }
      const index = persisted.installedAgents.findIndex((agent) => agent.slug === slug || agent.id === slug);
      const agent = index >= 0 ? persisted.installedAgents[index] : undefined;
      if (!agent?.schedule) {
        throw new Error("This agent has no schedule to assign. Add a schedule from the agent page first.");
      }
      const installedAgents = [...persisted.installedAgents];
      installedAgents[index] = { ...agent, schedule: { ...agent.schedule, organizationId } };
      await this.write({ ...persisted, installedAgents });
    });
    return this.getAppState();
  }

  async dismissOrganizationMigrationNotice(): Promise<AppState> {
    await this.serialize(async () => {
      const persisted = await this.read();
      if (!persisted.organizationMigration) return;
      const next = { ...persisted };
      delete next.organizationMigration;
      await this.write(next);
    });
    return this.getAppState();
  }

  /**
   * Disconnect in two phases (SPEC "Disconnecting an organization").
   *
   * Phase 1, under the state lock: the tenant closes (every lease's signal
   * fires and the choke points refuse it) and one write removes the tenant
   * with its runs, report deliveries, active selection and gateway binding,
   * and stores a removal record. From here the organization is gone.
   *
   * Phase 2 (`cleanupTenant`): drain the tenant's leased work with a bounded
   * wait, remove the Microsoft sign-in, delete Agent Team and Chat data,
   * then drop the removal record. If it fails or the app quits, the record
   * stays, the tenant stays closed, and cleanup resumes at the next launch
   * or from Retry cleanup. The returned state lists pending cleanups.
   */
  async disconnectTenant(id: string): Promise<AppState> {
    let gatewayUnbound = false;
    await this.serialize(async () => {
      const persisted = await this.read();
      const current = persisted.tenants.find((tenant) => tenant.id === id);
      if (!current) {
        throw new Error("That Microsoft 365 connection is no longer on this device. Reopen Connections and try again.");
      }
      const removedRunIds = persisted.runs.filter((run) => run.tenantId === id).map((run) => run.id);
      const removed = new Set(removedRunIds);
      const next: PersistedState = {
        ...persisted,
        tenants: persisted.tenants.filter((tenant) => tenant.id !== id),
        runs: persisted.runs.filter((run) => run.tenantId !== id),
        tenantRemovals: [
          ...(persisted.tenantRemovals ?? []).filter((removal) => removal.tenantId !== id),
          tenantRemovalFor(current, new Date().toISOString(), removedRunIds, { legacySample: isLegacySampleTenant(current) }),
        ],
      };
      // On this version an organization is held by its Microsoft 365
      // connection, so its Splashtop connection goes with it (the dialog
      // says so); otherwise the record would outlive its tenant.
      if (persisted.organizations) {
        next.organizations = persisted.organizations.map((organization) => {
          if (organization.connections.microsoft365?.tenantId !== id) return organization;
          const { splashtop: _removed, sophos: _sophos, ...connections } = organization.connections;
          return { ...organization, connections };
        });
      }
      const deliveryQueue = (persisted.runDeliveryQueue ?? []).filter((item) => !removed.has(item.runId));
      if (deliveryQueue.length > 0) next.runDeliveryQueue = deliveryQueue;
      else delete next.runDeliveryQueue;
      const admin = next.mcpServers?.[MICROSOFT_ADMIN_ID];
      if (admin?.tenantIds) {
        next.mcpServers = { ...next.mcpServers, [MICROSOFT_ADMIN_ID]: { ...admin, tenantIds: admin.tenantIds.filter(t => t !== id) } };
      }
      if (persisted.activeTenantId === id) delete next.activeTenantId;
      // Nova's instructions for the organization go with it; its notes and
      // follow-ups are deleted in the cleanup below.
      const novaProfile = novaProfileWithoutOrganizations(
        persisted.novaProfile,
        (persisted.organizations ?? []).filter((organization) => organization.connections.microsoft365?.tenantId === id).map((organization) => organization.id),
      );
      if (novaProfile) next.novaProfile = novaProfile;
      else delete next.novaProfile;
      // A write gateway bound to this tenant is turned off and its clients
      // revoked. This runs under the same lock as updateGatewayConfig,
      // which cannot be called here without waiting on itself.
      if (persisted.gateway) {
        next.gateway = gatewayUnboundFrom(id)(persisted.gateway);
        gatewayUnbound = next.gateway !== persisted.gateway;
      }
      // Close before the write, so no work of the tenant can slip a change
      // in between. If the write fails, nothing was removed: reopen.
      this.tenantLifecycle.close(id);
      // A Nova voice session in this organization ends now, before the write.
      this.emitStateChanged(TENANT_CLOSING_REASON);
      try {
        await this.write(next);
      } catch (cause) {
        this.tenantLifecycle.abortClose(id);
        throw cause;
      }
      if (gatewayUnbound) this.pruneGatewayRedactionMaps(gatewayConfigOf(next));
    });
    // A license check of the removed connection saves nothing.
    this.supersedeTenantCheck(id, "disconnected");
    // The gateway was turned off with the write; its listener stops now.
    // Until it has, every request is refused, because a token is checked
    // against the config as written.
    if (gatewayUnbound) {
      await this.gatewayService.stop().catch((error: unknown) => {
        console.warn("[gateway] the listener of the removed organization's gateway did not stop; it refuses every request and stops when the app quits:", errorText(error));
      });
      this.emitStateChanged("gateway-config-changed");
    }
    // The organization is gone with this write, so its Splashtop token goes
    // now, whatever the rest of the cleanup does; cleanup sweeps again.
    await this.splashtop.sweep(await this.read()).catch((error: unknown) => {
      console.warn("[splashtop] the token of the removed organization is deleted by cleanup:", errorText(error));
    });
    this.emitStateChanged("tenant-removed");
    await this.runTenantCleanup(id);
    return this.getAppState();
  }

  /**
   * A tenant may be connected again only after its earlier disconnect
   * finished cleaning up; connecting opens a new generation, so work of
   * the earlier connection can never write into this one.
   */
  private openTenantForConnection(persisted: PersistedState, tenantId: string): void {
    const pending = persisted.tenantRemovals?.find((removal) => removal.tenantId === tenantId);
    if (pending) throw new Error(tenantCleanupPendingMessage(pending));
    this.tenantLifecycle.open(tenantId);
  }

  /** Cleanups running now, by tenant, so one tenant is never cleaned twice at once. */
  private readonly tenantCleanups = new Map<string, Promise<void>>();

  private runTenantCleanup(id: string): Promise<void> {
    const running = this.tenantCleanups.get(id);
    if (running) return running;
    const cleanup = this.cleanupTenant(id).finally(() => this.tenantCleanups.delete(id));
    this.tenantCleanups.set(id, cleanup);
    return cleanup;
  }

  /**
   * Phase 2 of Disconnect. Every step is idempotent, so a resumed cleanup
   * runs them all again. A failure is recorded on the removal record with
   * the step that failed; the record is dropped only when all succeeded.
   */
  private async cleanupTenant(id: string): Promise<void> {
    const removal = (await this.read()).tenantRemovals?.find((entry) => entry.tenantId === id);
    if (!removal) return;
    this.tenantLifecycle.close(id);
    let failure: string | undefined;
    try {
      // 1. Drain leased work. Past the bound, cleanup goes on: the choke
      //    points refuse anything that work could still send or write.
      const drain = await this.tenantLifecycle.drain(id, this.tenantDrainMs);
      if (!drain.drained) {
        console.warn("[tenant-lifecycle] work was still stopping when cleanup went on", { tenantId: id, pending: drain.pending });
      }
      await this.chatService.stopGraphCachePreload(id).catch(() => undefined);
      // 2. The Microsoft sign-in.
      if (removal.kind !== "sample" && removal.homeAccountId) {
        try {
          await this.removeCachedAccount(removal.appRegistration, removal.homeAccountId);
        } catch (cause) {
          throw new Error(`The Microsoft sign-in could not be removed. ${errorText(cause)}`, { cause });
        }
      }
      // 3. Local data: Agent Team, then Chat, cache, drift and workspaces.
      try {
        await this.officeService.purgeTenant(id);
      } catch (cause) {
        throw new Error(`Its Agent Team data could not be deleted. ${errorText(cause)}`, { cause });
      }
      // Its hosted-provider consents are deleted with the Chat data, so they
      // go to the audit log first when it may not hold them yet.
      if (!this.auditLogImported || this.auditConsentsPending) {
        try {
          this.recordAuditLog(await this.read());
        } catch (cause) {
          throw new Error(`Its Chat data was kept: the audit log could not record its hosted-provider consents first. ${errorText(cause)}`, { cause });
        }
      }
      try {
        this.intelligenceStore?.purgeTenant(id);
      } catch (cause) {
        throw new Error(`Its Chat and cache data could not be deleted. ${errorText(cause)}`, { cause });
      }
      // Nova's notes and follow-ups. Their purge is in the audit log first.
      try {
        this.novaMemory.purgeTenant(id);
        this.novaFollowUps.purgeTenant(id);
      } catch (cause) {
        throw new Error(`Its Nova notes and follow-ups could not be deleted. ${errorText(cause)}`, { cause });
      }
      // 4. Tokens of other services of the removed organization, such as Splashtop.
      try {
        await this.splashtop.sweep(await this.read());
        await this.sophos.sweep();
      } catch (cause) {
        throw new Error(`A vendor service credential could not be deleted. ${errorText(cause)}`, { cause });
      }
    } catch (cause) {
      failure = errorText(cause);
    }
    await this.serialize(async () => {
      const persisted = await this.read();
      const removals = persisted.tenantRemovals ?? [];
      const nextRemovals = failure === undefined
        ? removals.filter((entry) => entry.tenantId !== id)
        : removals.map((entry) => entry.tenantId === id ? { ...entry, error: failure } : entry);
      const next: PersistedState = { ...persisted };
      if (nextRemovals.length > 0) next.tenantRemovals = nextRemovals;
      else delete next.tenantRemovals;
      await this.write(next);
    });
    if (failure === undefined) {
      this.tenantLifecycle.markRemoved(id);
    } else {
      console.warn("[tenant-lifecycle] cleanup is pending", { tenantId: id, error: failure });
    }
    this.emitStateChanged("tenant-cleanup");
  }

  /**
   * Resume every pending cleanup. Called at launch before any scheduler,
   * Agent Team tick, gateway or delivery worker starts.
   */
  async resumeTenantCleanups(): Promise<void> {
    const removals = (await this.read()).tenantRemovals ?? [];
    for (const removal of removals) await this.runTenantCleanup(removal.tenantId);
    // Delete credentials whose organization went away while the app was closed.
    await this.sophos.sweep().catch(() => {
      console.warn("[sophos] A removed organization's credential could not be deleted. Cleanup will retry next launch.");
    });
    await this.splashtop.sweep(await this.read()).catch((error: unknown) => {
      console.warn("[splashtop] could not delete the token of a removed organization:", errorText(error));
    });
  }

  /** Retry cleanup of a disconnected organization (Connections, or the connect flow). */
  async retryTenantCleanup(id: string): Promise<AppState> {
    if (!(await this.read()).tenantRemovals?.some((removal) => removal.tenantId === id)) {
      throw new Error("Cleanup of that organization already finished. Reopen Connections.");
    }
    await this.runTenantCleanup(id);
    return this.getAppState();
  }

  async startRun(
    agentSlug: string,
    options: StartRunOptions = {},
    boundary: { activeOrganizationOnly?: boolean; dueSchedule?: AgentSchedule } = {},
  ): Promise<RunRecord> {
    if (this.localResetStarted) throw new LocalResetInProgressError();
    this.localResetWorkInFlight += 1;
    try {
      if (options.trigger === "schedule" && !options.office) await this.migrateScheduleDestinations();
      return await this.runService.startRun(agentSlug, options, boundary);
    } finally {
      this.localResetWorkInFlight -= 1;
    }
  }

  async confirmRun(
    runId: string,
    phrase: string,
    boundary: { activeOrganizationOnly?: boolean } = {},
  ): Promise<RunRecord> {
    if (this.localResetStarted) {
      throw new Error("OpenAdminOS is resetting and restarts in a moment. Nothing was applied.");
    }
    this.confirmationsInFlight += 1;
    try {
      return await this.runService.confirmRun(runId, phrase, boundary);
    } finally {
      this.confirmationsInFlight -= 1;
    }
  }

  async rejectRun(runId: string, boundary: { activeOrganizationOnly?: boolean } = {}): Promise<RunRecord> {
    return this.runService.rejectRun(runId, boundary);
  }

  private async incidentContext(scope: string) {
    const persisted = await this.read();
    if (this.localResetStarted) throw new LocalResetInProgressError();
    const tenant = persisted.tenants.find(t => t.id === persisted.activeTenantId);
    if (!tenant?.homeAccountId || scope !== incidentScope(tenant) || !this.tenantLifecycle.isWritable(tenant.id)) {
      throw new Error("The organization or account changed. Reopen resolution notes in the original organization.");
    }
    return { tenant, persisted, store: this.requireIntelligenceStore() };
  }

  async listIncidentNotes(scope: string) {
    return this.serialize(async () => {
      const { tenant, store } = await this.incidentContext(scope);
      return store.listIncidentNotes(tenant);
    });
  }

  async saveIncidentNote(scope: string, runId: string, note: string | null, revision?: string) {
    const notes = await this.serialize(async () => {
      const { tenant, persisted, store } = await this.incidentContext(scope);
      const run = persisted.runs.find(entry => entry.id === runId);
      store.saveIncidentNote(tenant, runId, run, note, revision);
      return store.listIncidentNotes(tenant);
    });
    this.emitStateChanged("incident-notes-changed");
    return notes;
  }

  async markRunReviewed(runId: string): Promise<void> {
    if (this.localResetStarted) throw new LocalResetInProgressError();
    return this.runService.markRunReviewed(runId);
  }

  async checkRbacVerification(runId: string, action: "read" | "close"): Promise<void> {
    if (this.localResetStarted) throw new LocalResetInProgressError();
    this.localResetWorkInFlight += 1;
    try {
      await this.runService.checkRbacVerification(runId, action);
    } finally {
      this.localResetWorkInFlight -= 1;
    }
  }

  async getRun(id: string): Promise<RunRecord | undefined> {
    return this.runService.getRun(id);
  }

  // Only the main window's current result can have an outstanding lookup.
  // Never attach the response to state, a run, a Graph cache or a log.
  private mfaLookup?: { runId: string; controller: AbortController };

  cancelMfaAccountNames(): void {
    this.mfaLookup?.controller.abort();
    this.mfaLookup = undefined;
  }

  private invalidateMfaLookup(state: PersistedState): void {
    if (this.mfaLookup && this.mfaContext(state, this.mfaLookup.runId).status !== "ready") {
      this.cancelMfaAccountNames();
    }
  }

  private mfaContext(state: PersistedState, runId: string) {
    const tenant = state.tenants.find(t => t.id === state.activeTenantId);
    const run = state.runs.find(r => r.id === runId);
    if (this.localResetStarted || !run || !tenant || isLegacySampleTenant(tenant) || !this.tenantLifecycle.isWritable(tenant.id)) {
      return { status: "unavailable" } as const;
    }
    const status = mfaNameAccess(run, tenant);
    if (status !== "ready") return { status } as const;
    return { status, tenant, run } as const;
  }

  async resolveMfaAccountNames(runId: string): Promise<MfaAccountNames> {
    this.cancelMfaAccountNames();
    const controller = new AbortController();
    this.mfaLookup = { runId, controller };
    try {
      const context = this.mfaContext(await this.read(), runId);
      if (context.status !== "ready") return context;
      const { tenant, run } = context;
      const ids = mfaGapIds(run);
      if (!ids.size || controller.signal.aborted) return { status: "unavailable" };
      return await this.withTenantLease<MfaAccountNames>(tenant.id, async lease => {
        const signal = AbortSignal.any([controller.signal, lease, AbortSignal.timeout(90_000)]);
        const selection = await this.buildGraph(tenant.id, [mfaReportScope], {
          signal, allowInteractive: false, onAuthRequired: async () => {},
        });
        const accounts = await readMfaAccountNames(selection.createGraph(() => {}), ids, signal);
        const latest = this.mfaContext(await this.read(), runId);
        if (signal.aborted || latest.status !== "ready" || incidentScope(latest.tenant) !== incidentScope(tenant) ||
            latest.run.finishedAt !== run.finishedAt) return { status: "unavailable" };
        const allowed = mfaGapIds(latest.run);
        return { status: "ok", accounts: accounts.filter(account => allowed.has(account.id)) };
      });
    } catch (error) {
      // Graph and MSAL errors can quote account data. Only return fixed statuses.
      if (controller.signal.aborted) return { status: "unavailable" };
      if (graphAccessDenialFromError(error)) return { status: "permission" };
      if (isInteractionRequired(error) || error instanceof TenantAccountMismatchError ||
          (error instanceof Error && error.message.includes("HTTP 401"))) return { status: "sign-in" };
      return { status: "error" };
    } finally {
      if (this.mfaLookup?.controller === controller) this.mfaLookup = undefined;
    }
  }

  /** Organizations whose Microsoft 365 tenant is connected and open: id, name and tenant id only. */
  async listConnectedOrganizations(): Promise<Array<{ id: string; name: string; tenantId: string }>> {
    const persisted = await this.read();
    return (persisted.organizations ?? []).flatMap((organization) => {
      const tenantId = organization.connections.microsoft365?.tenantId;
      if (!tenantId || !persisted.tenants.some((tenant) => tenant.id === tenantId) || this.tenantLifecycle.phase(tenantId) !== "open") return [];
      return [{ id: organization.id, name: organization.name, tenantId }];
    });
  }

  /**
   * Adds runs a paired sandbox reported to run history. A run is replaced
   * only by one with the same binding (sandbox, organization, tenant and
   * sandbox key) that is verified against a newer verified audit event than
   * the stored one; a reread of the same run, or an unverified one, never
   * replaces it. A run of this desktop with the same id is never replaced.
   * Called under the organization's tenant lease: the organization must
   * still be connected and the lease current, or nothing is written.
   * Returns the runs it added or replaced, each with the digest of the
   * record as stored, normalized as a read of state.json normalizes it.
   */
  async importSandboxRuns(input: readonly RunRecord[]): Promise<SandboxRunWrite[]> {
    const runs = input.map((run) => (run.attestedBy ? { ...storedSandboxRun(run), attestedBy: run.attestedBy } : storedSandboxRun(run)));
    const written = await this.serialize(async () => {
      const persisted = await this.read();
      this.assertSandboxImportAllowed(persisted, runs);
      const next = [...persisted.runs];
      const ids: SandboxRunWrite[] = [];
      for (const run of runs) {
        const binding = sandboxRunBinding(run);
        if (!binding) continue;
        const index = next.findIndex((entry) => entry.id === run.id);
        if (index < 0) {
          next.unshift(run);
          ids.push({ id: run.id, storedDigest: storedSandboxRunDigest(run) });
          continue;
        }
        const existing = next[index]!;
        if (sandboxRunBinding(existing) !== binding) continue;
        const newer = run.attestedBy !== undefined && (existing.attestedBy === undefined || run.attestedBy.checkpointSeq > existing.attestedBy.checkpointSeq);
        if (!newer) continue;
        next[index] = run;
        ids.push({ id: run.id, storedDigest: storedSandboxRunDigest(run) });
      }
      if (ids.length > 0) await this.write({ ...persisted, runs: next });
      return ids;
    });
    if (written.length > 0) this.emitStateChanged("sandbox-runs-imported");
    return written;
  }

  /** Sets the attestation of sandbox runs imported unverified, matched on the full binding. */
  /**
   * Sets the attestation of sandbox runs imported unverified. Returns the
   * ids attested, and the ids whose stored record is no longer the one the
   * entry describes (replaced, removed or attested already).
   */
  async attestSandboxRuns(entries: readonly SandboxRunAttestation[]): Promise<SandboxRunAttestResult> {
    const result = await this.serialize(async () => {
      const persisted = await this.read();
      const tenants = [...new Set(entries.map((entry) => entry.tenantId))];
      for (const tenantId of tenants) this.assertSandboxTenantOpen(persisted, tenantId, entries.find((entry) => entry.tenantId === tenantId)!.organizationId);
      const attested: string[] = [];
      const stale: string[] = [];
      const byId = new Map(persisted.runs.map((run, index) => [run.id, index]));
      const next = [...persisted.runs];
      for (const entry of entries) {
        const index = byId.get(entry.runId);
        const run = index === undefined ? undefined : next[index];
        const binding = JSON.stringify([entry.sandboxId, entry.organizationId, entry.tenantId.toLowerCase(), entry.pairingKeyFingerprint]);
        // Only the record imported then: a later or older record in history is not the one the event names.
        if (
          !run ||
          run.attestedBy ||
          sandboxRunBinding(run) !== binding ||
          run.agentSlug !== entry.agentSlug ||
          run.status !== entry.status ||
          storedSandboxRunDigest(run) !== entry.storedDigest
        ) {
          stale.push(entry.runId);
          continue;
        }
        next[index!] = { ...run, attestedBy: entry.attestedBy };
        attested.push(entry.runId);
      }
      if (attested.length > 0) await this.write({ ...persisted, runs: next });
      return { attested, stale };
    });
    if (result.attested.length > 0) this.emitStateChanged("sandbox-runs-imported");
    return result;
  }

  /** Runs sandbox work under the tenant's lease, so Disconnect aborts it and waits for it. */
  withSandboxTenantLease<T>(tenantId: string, work: (lease: { signal: AbortSignal }) => Promise<T>): Promise<T> {
    return this.tenantLifecycle.withTenantLease(tenantId, (lease) => work({ signal: lease.signal }));
  }

  private assertSandboxImportAllowed(persisted: PersistedState, runs: readonly RunRecord[]): void {
    for (const run of runs) {
      if (run.executedOn?.kind !== "sandbox" || !run.tenantId) continue;
      this.assertSandboxTenantOpen(persisted, run.tenantId, run.executedOn.organizationId);
    }
  }

  /** The organization is still connected with this tenant, and the ambient lease, if any, is of the current generation. */
  private assertSandboxTenantOpen(persisted: PersistedState, tenantId: string, organizationId: string): void {
    const organization = (persisted.organizations ?? []).find((entry) => entry.id === organizationId);
    const connected = organization?.connections.microsoft365?.tenantId?.toLowerCase() === tenantId.toLowerCase()
      && persisted.tenants.some((tenant) => tenant.id.toLowerCase() === tenantId.toLowerCase());
    const tenant = organization?.connections.microsoft365?.tenantId ?? tenantId;
    if (!connected || this.tenantLifecycle.phase(tenant) !== "open" || !this.tenantLifecycle.isWritable(tenant)) {
      throw new TenantClosedError(tenant, "sandbox run import");
    }
  }

  /** Records what the desktop did with a paired sandbox in its own audit log; throws when it cannot. */
  recordSandboxAuditEvents(events: readonly AuditLogEventSeed[]): void {
    this.appendAuditEvents(events);
  }

  private withGatewayRedaction<T>(tenantId: string, clientId: string, work: (context: GatewayRedactionContext) => T): Promise<T> {
    return this.serialize(async () => {
      const state = await this.read();
      const gateway = gatewayConfigOf(state);
      if (!gateway.enabled || gateway.boundTenantId !== tenantId ||
          !gateway.clients.some(client => client.id === clientId && client.tokenHash)) {
        throw new Error("The gateway pairing changed. Check Settings > Gateway and pair the client again.");
      }
      const store = this.requireIntelligenceStore();
      return work({
        settings: this.redactionSettings(state, [tenantId]),
        values: () => [...store.redactionValues(tenantId), ...this.redactionIdentityValues(state, [tenantId])],
        load: () => store.readGatewayRedactionMap(tenantId, clientId),
        save: entries => store.saveGatewayRedactionMap(tenantId, clientId, entries),
      });
    });
  }

  private pruneGatewayRedactionMaps(gateway: GatewayConfig): void {
    this.intelligenceStore?.pruneGatewayRedactionMaps(
      gateway.enabled ? gateway.boundTenantId : undefined,
      gateway.enabled ? gateway.clients.filter(client => client.tokenHash).map(client => client.id) : [],
    );
  }

  private redactionIdentityValues(state: PersistedState, tenantIds: readonly string[]): RedactionValue[] {
    const values: RedactionValue[] = [];
    for (const id of tenantIds) {
      const tenant = state.tenants.find(record => record.id === id);
      const organization = organizationForTenant(state.organizations ?? [], id);
      if (tenant) collectRedactionValues({
        tenantDisplayName: tenant.displayName, id: tenant.id, userPrincipalName: tenant.username,
        ...(organization ? { organizationName: organization.name } : {}),
      }, "organization", value => values.push(value));
    }
    return values;
  }

  private redactionSettings(state: PersistedState, tenantIds: readonly (string | undefined)[]): RedactionSettings {
    const organizations = tenantIds.map(id => organizationForTenant(state.organizations ?? [], id)?.id);
    return resolveRedactionSettings(state.redaction, organizations, this.managedPolicy?.values.redaction);
  }

  async setRedaction(input: unknown): Promise<RedactionSettings> {
    if (!input || typeof input !== "object") throw new Error("Choose a redaction setting and try again.");
    const { setting, value, organizationId } = input as Partial<RedactionSettingChange>;
    if (typeof value !== "boolean" || !setting ||
        (setting !== "enabled" && setting !== "localModels" && !REDACTION_CATEGORIES.includes(setting))) {
      throw new Error("Choose a valid redaction setting and try again.");
    }
    return this.serialize(async () => {
      const current = await this.read();
      const organization = organizationForTenant(current.organizations ?? [], current.activeTenantId);
      const effective = this.redactionSettings(current, [current.activeTenantId]);
      const preferences = readRedactionPreferences(current.redaction);
      if (setting === "enabled") {
        if (!organization || organizationId !== organization.id) throw new Error("The organization changed. Reopen Settings and try again.");
        if (effective.locks.enabled) throw new ManagedPolicyError("Redaction is set by your IT department.");
        preferences.disabledOrganizations = { ...preferences.disabledOrganizations, [organization.id]: !value };
      } else if (setting === "localModels") {
        if (effective.locks.localModels) throw new ManagedPolicyError("Redaction for local models is set by your IT department.");
        preferences.localModels = value;
      } else {
        if (effective.locks.categories.includes(setting)) throw new ManagedPolicyError("This redaction category is set by your IT department.");
        preferences.categories = { ...preferences.categories, [setting]: value };
      }
      const updated = { ...current, redaction: preferences };
      await this.write(updated);
      this.emitStateChanged("redaction-changed");
      return this.redactionSettings(updated, [updated.activeTenantId]);
    });
  }

  private async buildLlm(
    providerId: ProviderId,
    model: string | undefined,
    binding?: ProviderEndpointBinding,
    redaction?: RedactionScope,
    localOnly = false,
    onDispatch?: () => void,
  ): Promise<RunLlmApi> {
    // Direct loopback transport bypasses environment proxies, resolves localhost
    // to literal loopback addresses and refuses redirects, including tool prompts.
    const localTransport = localOnly ? {
      fetchImpl: (async (input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        return (await fetchLoopback(url, "", init ?? {})).response;
      }) satisfies typeof fetch,
    } : {};
    // Chat, agents, Office, voice and drafts all build their model here, so the IT policy file is enforced here.
    this.requireProviderAllowed(providerId);
    const lockedModel = managedLockedModel(this.managedPolicy, providerId);
    if (lockedModel && model !== undefined && model !== lockedModel) {
      throw new ManagedPolicyError(modelLockedMessage(lockedModel, this.providerName(providerId)));
    }
    // A model bound to an endpoint (a Nova follow-up, bound to where its
    // consent was given) is built only for that endpoint. The endpoint is
    // compared again on the exact values the adapter is built from below,
    // so a configuration saved in between cannot redirect it.
    const requireBound = (endpoint: string | undefined) => {
      if (binding && (endpoint ?? undefined) !== (binding.endpoint ?? undefined)) throw new ProviderEndpointChangedError();
    };
    if (binding) {
      const persistedForEndpoint = providerId === "azure-openai" ? await this.read() : undefined;
      requireBound(binding.scope === "model-fit" || binding.scope === "schedule" ? modelFitProviderEndpoint(providerId, persistedForEndpoint) : novaProviderEndpoint(providerId, persistedForEndpoint));
      // An Azure OpenAI request goes to the configured deployment, so a model fit request for the
      // deployment the admin reviewed is refused when another one is configured now.
      if (binding.scope === "model-fit" && persistedForEndpoint && model !== undefined && model.trim() !== this.azureOpenAIConfigFromState(persistedForEndpoint).deployment.trim()) {
        throw new ProviderEndpointChangedError();
      }
    }
    const persisted = await this.read();
    const tenantIds = redaction?.tenantIds ?? (persisted.activeTenantId ? [persisted.activeTenantId] : []);
    const settings = this.redactionSettings(persisted, tenantIds);
    const protect = (adapter: RunLlmApi, local: boolean, localOllamaEndpoint?: string, ollamaCloudModel?: string) => {
      // Count prompt handoff only after model-fit, endpoint and redaction
      // checks. Reading metadata or constructing a lazy stream is not use.
      const base: RunLlmApi = onDispatch ? {
        ...adapter,
        async complete(options) {
          options.signal?.throwIfAborted();
          if (adapter.available) onDispatch();
          return adapter.complete(options);
        },
        async *stream(options) {
          options.signal?.throwIfAborted();
          if (adapter.available) onDispatch();
          yield* adapter.stream(options);
        },
      } : adapter;
      if (local && !settings.localModels && !localOllamaEndpoint) return base;
      const intelligence = this.intelligenceStore;
      const conversationId = redaction?.conversationId;
      const mapKey = redaction?.sessionKey ? JSON.stringify([tenantIds, redaction.sessionKey]) : undefined;
      const sessionMap = conversationId && intelligence ? {
        load: () => intelligence.readChatRedactionMap(conversationId),
        save: (entries: RedactionEntry[]) => intelligence.saveChatRedactionMap(conversationId, entries),
      } : mapKey ? {
        load: () => this.redactionMaps.get(mapKey) ?? [],
        save: (entries: RedactionEntry[]) => {
          this.redactionMaps.delete(mapKey);
          this.redactionMaps.set(mapKey, entries);
          if (this.redactionMaps.size > 64) {
            const oldest = this.redactionMaps.keys().next().value;
            if (oldest !== undefined) this.redactionMaps.delete(oldest);
          }
        },
      } : {};
      const identityValues = this.redactionIdentityValues(persisted, tenantIds);
      let sourceValues: readonly (readonly RedactionValue[] | undefined)[] | undefined;
      let combinedValues: readonly RedactionValue[] = identityValues;
      const values = () => {
        const current = tenantIds.map(id => intelligence?.redactionValues(id));
        if (!sourceValues || current.some((cache, index) => cache !== sourceValues?.[index])) {
          sourceValues = current;
          combinedValues = [...current.flatMap(cache => cache ?? []), ...identityValues];
        }
        return combinedValues;
      };
      const wrap = (categories: RedactionCategories, hosted: boolean) => withHostedRedaction(base, new HostedRedactionSession({
        categories, values,
        providerName: hosted && localOllamaEndpoint ? "Ollama Cloud" : this.providerName(providerId),
        redactSecrets: text => redactSupportSecrets(text, false),
        ...(hosted && settings.enabled && redaction?.disclosure ? { disclosure: redaction.disclosure } : {}),
        ...sessionMap,
      }));
      const disabled = Object.fromEntries(REDACTION_CATEGORIES.map(category => [category, false])) as RedactionCategories;
      const hosted = wrap(settings.enabled ? settings.categories : disabled, true);
      const onDevice = settings.localModels ? wrap(settings.categories, false) : base;
      if (!localOllamaEndpoint) return local ? onDevice : hosted;
      const select = async (options: LlmOptions) => {
        const actual = options.model ?? base.defaultModel;
        const cloud = actual ? await readLocalOllamaModelCloud(actual, localOllamaEndpoint, localOnly) : undefined;
        if ((localOnly && cloud !== false) ||
            (options.images?.length && (cloud === undefined || cloud !== (actual === ollamaCloudModel)))) {
          throw new Error("OpenAdminOS could not confirm where this Ollama model runs. Review the selected model and try again.");
        }
        if (!actual || cloud !== false) return { llm: hosted, options };
        return {
          llm: onDevice,
          options: {
            ...options,
            beforeOllamaSend: async () => {
              await options.beforeOllamaSend?.();
              if (await readLocalOllamaModelCloud(actual, localOllamaEndpoint, localOnly) !== false) {
                throw new Error("OpenAdminOS could not confirm that the Ollama model still runs on this device. Review the model and try again.");
              }
            },
          },
        };
      };
      return {
        ...base,
        async complete(options) {
          const selected = await select(options);
          return selected.llm.complete(selected.options);
        },
        async *stream(options) {
          const selected = await select(options);
          yield* selected.llm.stream(selected.options);
        },
      } satisfies RunLlmApi;
    };
    if (this.llmFactory) {
      // Test seam only: it returns before the in-branch endpoint comparison
      // below, so only the check above applies to it. Production adapters
      // must be built in the branches below, not through a factory like this.
      const base = await this.llmFactory(providerId, model);
      const local = providerId === "windows-ai" || providerId === "apple-foundation" || providerId === "machines" ||
        (providerId === "ollama" && classifyOllamaEndpoint(resolveOllamaEndpoint()).isLocal && !isOllamaCloudModel(model ?? base.defaultModel ?? "")) ||
        (providerId === "lm-studio" && classifyLmStudioEndpoint(resolveLmStudioEndpoint()).isLocal) ||
        (providerId === "lemonade" && classifyLemonadeEndpoint(resolveLemonadeEndpoint()).isLocal);
      return protect(base, local);
    }
    const providers = await this.listProviders();
    const provider = providers.find((entry) => entry.id === providerId);
    if (providerId === "machines") {
      const selected = model ?? lockedModel ?? provider?.defaultModel ?? provider?.models[0];
      return protect(createMachinesLlm(selected, async id => {
        if (lockedModel && id !== lockedModel) throw new ManagedPolicyError(modelLockedMessage(lockedModel, "Your machines"));
        return this.machinesProvider.route(id);
      }, directFetch), true);
    }
    const providerReady =
      provider?.status === "connected" ||
      (provider?.id === "azure-openai" && provider.status === "available");
    if (!provider || !providerReady) {
      return noopLlm;
    }

    const defaultModel = model ?? provider.defaultModel ?? provider.models[0];
    if (providerId === "ollama") {
      // The endpoint is resolved once and given to the adapter, so the one compared is the one used.
      const endpoint = resolveOllamaEndpoint();
      requireBound(endpoint.replace(/\/$/, ""));
      // The adapter reads the model's current family from /api/tags before
      // each request, so a model replaced under its name gets its own think value.
      const isLocal = classifyOllamaEndpoint(endpoint).isLocal;
      return protect(createOllamaLlm({
        ...localTransport,
        endpoint,
        ...(defaultModel ? { defaultModel } : {}),
        ...(isLocal ? { imageFetch: directFetch } : {}),
      }), false, isLocal ? endpoint : undefined,
        isRemoteBackedModel(provider, defaultModel) ? defaultModel : undefined);
    }
    if (providerId === "windows-ai") return protect(createWindowsAiLlm(requireWindowsAiHelper, defaultModel), true);
    if (providerId === "apple-foundation") {
      return protect(createAppleFoundationLlm({ defaultModel }), true);
    }
    if (providerId === "lm-studio") {
      const endpoint = resolveLmStudioEndpoint();
      requireBound(endpoint.replace(/\/$/, ""));
      const isLocal = classifyLmStudioEndpoint(endpoint).isLocal;
      return protect(createLmStudioLlm({
        ...localTransport,
        endpoint,
        ...(defaultModel ? { defaultModel } : {}),
        ...(isLocal ? { imageFetch: directFetch } : {}),
      }), isLocal);
    }
    if (providerId === "lemonade") {
      const endpoint = resolveLemonadeEndpoint();
      const local = classifyLemonadeEndpoint(endpoint).isLocal;
      // A model fit binding is checked on the address the adapter is built with.
      if (binding?.scope === "model-fit" || binding?.scope === "schedule") {
        requireBound(endpoint.replace(/\/$/, ""));
      }
      return protect(createLemonadeLlm({
        ...localTransport,
        endpoint,
        ...(defaultModel ? { defaultModel } : {}),
        ...(local ? {
          imageFetch: async (url, init) => {
            const target = url instanceof Request ? url.url : String(url);
            return (await fetchLoopback(target, "", init ?? {})).response;
          },
        } : {}),
      }), local);
    }
    if (providerId === "anthropic") {
      return protect(createClaudeCodeLlm({ defaultModel }), false);
    }
    if (providerId === "openai") {
      return protect(createCodexLlm({ defaultModel }), false);
    }
    if (providerId === "copilot") return protect(createCopilotLlm({ defaultModel }), false);
    if (providerId === "gemini") return protect(createGeminiLlm({ defaultModel }), false);
    if (providerId === "azure-openai") {
      let options: Awaited<ReturnType<AppStateStore["azureOpenAIRuntimeOptions"]>>;
      try {
        options = await this.azureOpenAIRuntimeOptions(defaultModel);
      } catch {
        requireBound("azure-openai:unset");
        return noopLlm;
      }
      requireBound(`${options.endpoint.trim().replace(/\/$/, "")}#${options.deployment.trim()}`);
      if (binding?.scope === "model-fit" && model !== undefined && model.trim() !== options.deployment.trim()) throw new ProviderEndpointChangedError();
      return protect(createAzureOpenAiLlm(options), false);
    }
    return noopLlm;
  }

  private async azureOpenAIRuntimeOptions(defaultModel?: string): Promise<{
    endpoint: string;
    deployment: string;
    apiVersion: string;
    apiKey: string;
    defaultModel?: string;
  }> {
    const persisted = await this.read();
    const config = this.azureOpenAIConfigFromState(persisted);
    const apiKey = await this.providerSecretsFor("azure-openai").get("api-key");
    if (!config.endpoint || !config.deployment || !config.apiVersion || !apiKey) {
      throw new Error(
        "Azure OpenAI is not configured. Add your endpoint, deployment, API version, and key in Settings.",
      );
    }
    const options: {
      endpoint: string;
      deployment: string;
      apiVersion: string;
      apiKey: string;
      defaultModel?: string;
    } = {
      endpoint: config.endpoint,
      deployment: config.deployment,
      apiVersion: config.apiVersion,
      apiKey,
    };
    if (defaultModel) options.defaultModel = defaultModel;
    return options;
  }

  private async buildGraph(
    pinnedTenantId?: string,
    agentScopes?: string[],
    execution?: RunGraphExecution,
  ): Promise<{
    createGraph: (
      log: (
        level: RunLogLevel,
        message: string,
        metadata?: Record<string, unknown>,
      ) => void,
    ) => RunGraphApi;
    tenantId: string;
    tenantSession: TenantSession;
  }> {
    const persisted = await this.read();
    const tenantId = pinnedTenantId ?? persisted.activeTenantId;
    const tenant = tenantId
      ? persisted.tenants.find((t) => t.id === tenantId)
      : undefined;
    if (!tenant) {
      throw new Error(
        NO_MICROSOFT_365_ORGANIZATION("running agents"),
      );
    }
    const scopes = (agentScopes ?? []).filter((scope) => scope.length > 0);
    const client = this.msalClientForTenant(tenant);
    const openBrowser = this.openBrowser;
    const tenantSession = this.guardTenantSession(tenant.id, createTenantSession({
      client,
      tenantId: tenant.id,
      username: tenant.username,
      homeAccountId: tenant.homeAccountId,
      authority: tenant.appRegistration?.authority,
      acquireInteractive: async (requestedScopes: string[]) => {
        if (execution) {
          execution.signal.throwIfAborted();
          if (!execution.allowInteractive) {
            throw new Error("Scheduled run needs Microsoft sign-in or additional permissions. Run the agent manually and complete sign-in, then retry the schedule.");
          }
          await execution.onAuthRequired();
        } else {
          // Chat and cache refresh may re-authenticate an expired session,
          // but never widen consent: only already granted scopes can reach
          // an interactive request from these paths.
          const granted = grantedScopeSet(tenant);
          const ungranted = requestedScopes
            .map(normalizeGraphScopeName)
            .filter((scope) => !OIDC_SCOPES.has(scope) && !granted.has(scope));
          if (ungranted.length > 0) {
            throw new Error(
              missingServiceCopy(tenant, ungranted) ??
                `This needs ${ungranted.join(", ")}, which was not granted for ${tenant.displayName}. Add the access in Connections.`,
            );
          }
        }
        // Re-authentication, or per-capability incremental consent for
        // manually started agents. Subsequent silent acquisitions for the
        // same scope set succeed from cache. Another account must not
        // reach Graph or this tenant's grants, so it fails here before
        // the token is used or recorded.
        const result = await this.interactiveSignIn({
          client,
          scopes: requestedScopes,
          openBrowser,
          signal: execution?.signal,
          ...signInTargetFor(tenant),
        });
        assertSignedInAccount(result, connectedAccountOf(tenant));
        return result;
      },
    }));
    // When the agent declares Graph scopes, route the tokenProvider
    // through `tenantSession.acquireTokenForScopes` so the silent
    // acquisition asks MSAL for those exact scopes and falls through to
    // interactive consent on the first run that requires a new one.
    // Connectors already do this for their declared scopes; agents now
    // get the same treatment.
    // Grants follow what tokens carry, never what an agent declares. Each
    // new set of returned scopes is recorded once per selection.
    const recorded = new Set<string>();
    const recordTokenScopes = <T extends string | { accessToken: string; scopes?: readonly string[] }>(
      acquired: T,
    ): T => {
      if (typeof acquired !== "string") {
        const grants = grantsFromTokenScopes(acquired.scopes).filter((grant) => !recorded.has(grant));
        if (grants.length > 0) {
          for (const grant of grants) recorded.add(grant);
          void this.recordTokenGrants(tenant, grants).catch((error) =>
            console.warn(
              `[tenants] granted scopes for ${tenant.id} could not be recorded: ${error instanceof Error ? error.message : String(error)}`,
            ),
          );
        }
      }
      return acquired;
    };
    const tokenProvider =
      scopes.length > 0
        ? async () => recordTokenScopes(tenantSession.acquireTokenWithScopes
          ? await tenantSession.acquireTokenWithScopes(scopes)
          : await tenantSession.acquireTokenForScopes(scopes))
        : async () => {
            const result = await acquireTokenSilent({
              client,
              account: connectedAccountOf(tenant),
              authority: tenant.appRegistration?.authority,
              scopes: [...grantedScopeSet(tenant)],
            });
            return recordTokenScopes({ accessToken: result.accessToken, scopes: result.scopes });
          };
    return {
      createGraph: (log) => {
        const audit = this.graphWriteAudit(tenant.id, tenant, execution?.audit);
        const writeAudit: GraphWriteAuditSink = execution?.beforeWrite ? {
          ...audit,
          attempted: async attempt => {
            if (attempt.notSent) return audit.attempted(attempt);
            execution.signal.throwIfAborted();
            await execution.beforeWrite!(attempt);
            execution.signal.throwIfAborted();
            await audit.attempted(attempt);
          },
        } : audit;
        const adapter = (requestedScopes: string[], provideToken: typeof tokenProvider) => this.graphFactory
          ? this.graphFactory({ tenantId: tenant.id, scopes: requestedScopes, log, writeAudit, signal: execution?.signal })
          : createGraphAdapter({ tokenProvider: provideToken, log, signal: execution?.signal,
              fetchImpl: this.tenantLifecycle.guardedFetch(tenant.id),
              writeAudit,
              accessContext: (method, path) => ({
                requiredScopes: lookupEndpoint(method, path)?.scopesDelegated,
                entraTier: tenant.entraTier,
                intuneLicensed: tenant.intuneLicensed,
              }),
            });
        const graph = adapter(scopes, tokenProvider);
        return {
          ...graph,
          request: async ({ optionalScopes, ...request }) => {
            if (!optionalScopes?.length) return graph.request(request);
            const granted = grantedScopeSet(tenant);
            if (request.method !== "GET" || optionalScopes.some(scope => !granted.has(scope))) {
              throw new Error("Optional Graph read consent was not granted.");
            }
            const optionalGraph = adapter(optionalScopes, async () => {
              const result = await acquireTokenSilent({
                client,
                account: connectedAccountOf(tenant),
                authority: tenant.appRegistration?.authority,
                scopes: optionalScopes,
                signal: execution?.signal,
              });
              return recordTokenScopes({ accessToken: result.accessToken, scopes: result.scopes });
            });
            return optionalGraph.request(request);
          },
        };
      },
      tenantId: tenant.id,
      tenantSession,
    };
  }

  /**
   * Merge scopes a token returned into the tenant's grants. Tenants whose
   * grants were never recorded keep the all-defaults assumption until
   * their next sign-in replaces it with what Microsoft returned.
   */
  private async recordTokenGrants(
    signedIn: TenantRecord,
    grants: readonly string[],
  ): Promise<void> {
    const tenantId = signedIn.id;
    await this.serialize(async () => {
      const persisted = await this.read();
      const tenant = persisted.tenants.find((entry) => entry.id === tenantId);
      if (!tenant || tenant.grantedScopes === undefined) return;
      // A token from an earlier connection says nothing about this one.
      if (tenant.connectionId !== signedIn.connectionId) return;
      const known = new Set(tenant.grantedScopes.map(qualifyScope));
      if (grants.every((grant) => known.has(qualifyScope(grant)))) return;
      await this.write({
        ...persisted,
        tenants: persisted.tenants.map((entry) =>
          entry.id === tenantId
            ? { ...entry, grantedScopes: mergeGrantedScopes(entry, grants) }
            : entry,
        ),
      });
    });
  }

  async processPendingRunDeliveries(): Promise<void> {
    // No report goes out once Reset OpenAdminOS has started; a delivery pass
    // under way holds the reset until it ends.
    if (this.localResetStarted) return;
    this.localResetWorkInFlight += 1;
    try {
      return await this.runDeliveryService.processPendingRunDeliveries();
    } catch {
      // All entry points run this worker in the background. The next pass
      // reconciles any interrupted send from its saved step before proceeding.
      console.warn("[delivery] Could not update the report queue. Check the data folder and available disk space. The next scheduler tick will resume processing.");
    } finally {
      this.localResetWorkInFlight -= 1;
    }
  }

  async reviewRunDelivery(runId: string, stepId: string): Promise<void> {
    return this.localResetGatedWork(() => this.runDeliveryService.reviewRunDelivery(runId, stepId));
  }

  private notifyRunFinished(run: RunRecord): void {
    if (!this.onRunFinished) return;
    try {
      this.onRunFinished(run);
    } catch (error) {
      console.error("[state] onRunFinished listener failed", error);
    }
  }

  private emitStateChanged(reason: string, runId?: string): void {
    try {
      this.onStateChanged?.({
        reason,
        ...(runId ? { runId } : {}),
      });
    } catch (error) {
      console.error("[state] onStateChanged listener failed", error);
    }
  }

  /**
   * Last successfully-parsed state, used as a safety net when a fresh
   * read fails to parse (e.g. the OS happened to schedule the read in
   * the middle of a partial `writeFile`). Without this cache, a parse
   * error caused `read()` to silently return `defaultState`, whose
   * empty `tenants` array tripped the routing gate in App.tsx and
   * bounced the user to /onboarding. The atomic rename in `write()`
   * makes the race impossible going forward, but the cache keeps us
   * robust against any future read-side surprises.
   */
  private lastReadSnapshot: PersistedState | undefined;
  /**
   * Counts completed writes. A read that started before a write finished
   * does not replace the snapshot that write left, so the snapshot is
   * always the latest state on disk that this process knows.
   */
  private writeGeneration = 0;

  private async read(): Promise<PersistedState> {
    const generation = this.writeGeneration;
    let raw: string;
    try {
      raw = await readFile(this.filePath, "utf8");
    } catch (error) {
      if (isNodeError(error) && error.code === "ENOENT" && this.localResetStarted) {
        // A reset is being checked or is under way: a missing state file is
        // never created, since the folder there now may be one a restore or
        // another process put in place of the profile being reset. The
        // reset's own checks work from the state this process last knew.
        return this.lastReadSnapshot ?? { ...structuredClone(defaultState), firstRunScan: "pending" };
      }
      if (isNodeError(error) && error.code === "ENOENT") {
        // A fresh install: the first-launch model scan runs once. The
        // bootstrap state is written through the same chain as every other
        // write and is never shared with later mutations.
        const fresh: PersistedState = { ...structuredClone(defaultState), firstRunScan: "pending" };
        await this.write(fresh);
        return this.lastReadSnapshot ?? fresh;
      }
      // The file exists but couldn't be read (permission, IO error).
      // Return the last-known-good snapshot rather than fabricating
      // an empty state; if we have nothing cached, surface the error.
      if (this.lastReadSnapshot) {
        return this.lastReadSnapshot;
      }
      throw error;
    }
    let parsed: Partial<PersistedState>;
    try {
      parsed = JSON.parse(raw) as Partial<PersistedState>;
    } catch (error) {
      // Parse error on a non-empty file is almost always a transient
      // race against a writer. Return the last-known-good snapshot
      // (atomic rename in `write()` makes this branch rare but
      // possible during e.g. backups or hand-edits).
      if (this.lastReadSnapshot) {
        return this.lastReadSnapshot;
      }
      throw error;
    }
    {

      // v0.5 migration: tenants connected before the app shipped its own
      // Entra registration were signed in with the Graph CLI client, and
      // MSAL binds refresh tokens to the issuing client id. Pin that
      // client to those records so they keep refreshing silently instead
      // of forcing every existing install to reconnect. New connections
      // use the OpenAdminOS registration.
      //
      // Client IDs are stored in canonical lower case. Records saved before
      // that keep the case the user typed; normalize them so they resolve to
      // the same MSAL client and token cache as a new connection would.
      const tenants = (Array.isArray(parsed.tenants) ? parsed.tenants : []).map(
        (tenant) => {
          if (!isPlainRecordValue(tenant) || tenant.kind === "sample") return tenant;
          const registration = tenant.appRegistration;
          if (registration === undefined) {
            return {
              ...tenant,
              appRegistration: {
                kind: "openadminos" as const,
                clientId: GRAPH_CLI_CLIENT_ID,
              },
            };
          }
          return isPlainRecordValue(registration) &&
            typeof registration.clientId === "string" &&
            registration.clientId !== canonicalClientId(registration.clientId)
            ? {
                ...tenant,
                appRegistration: {
                  ...registration,
                  clientId: canonicalClientId(registration.clientId),
                },
              }
            : tenant;
        },
      )
        // Services migration: grants were stored as bare Graph scope
        // names. They are now qualified with their audience, for example
        // `graph:User.Read.All`. Qualifying is idempotent, and an absent
        // list keeps meaning "every default" until the next sign-in.
        .map((tenant) =>
          isPlainRecordValue(tenant) && Array.isArray(tenant.grantedScopes)
            ? { ...tenant, grantedScopes: qualifyStoredGrants(tenant.grantedScopes) }
            : tenant,
        );
      const activeTenantId =
        typeof parsed.activeTenantId === "string" &&
        tenants.some((tenant) => tenant.id === parsed.activeTenantId)
          ? parsed.activeTenantId
          : undefined;

      const state: PersistedState = {
        ...(parsed.redaction ? { redaction: readRedactionPreferences(parsed.redaction) } : {}),
        activeProviderId: isProviderId(parsed.activeProviderId)
          ? parsed.activeProviderId
          : defaultState.activeProviderId,
        installedAgents: Array.isArray(parsed.installedAgents)
          ? // 0.1.9: force-drop the legacy `retire-inactive-devices` slug.
            // The agent was renamed to `offboarding-agent`; we don't migrate
            // settings. Users reinstall the new one fresh from the registry.
            parsed.installedAgents.filter(
              (agent) =>
                !(
                  agent &&
                  typeof agent === "object" &&
                  (
                    (agent as { slug?: unknown }).slug === "retire-inactive-devices" ||
                    (agent as { id?: unknown }).id === "retire-inactive-devices"
                  )
                ),
            )
          : defaultState.installedAgents,
        runs: Array.isArray(parsed.runs)
          ? parsed.runs
              // Before scheduler failures carried a tenant, a schedule that
              // fired with no tenant connected saved a tenant-less failed
              // run. No tenant removal ever matched it, so it outlived
              // every tenant. Every run start
              // pins a tenant, so a tenant-less scheduled run can only be
              // one of these records.
              .filter((run) => !(run.trigger === "schedule" && !run.tenantId))
              .map((run) => withoutMisclassifiedGraphDenial({ ...run, usage: run.usage ?? null }))
          : defaultState.runs,
        tenants,
      };
      if (activeTenantId) {
        state.activeTenantId = activeTenantId;
      }
      const reconciled = reconcileOrganizations({
        rawOrganizations: (parsed as { organizations?: unknown }).organizations,
        rawNotice: (parsed as { organizationMigration?: unknown }).organizationMigration,
        tenants: state.tenants,
        activeTenantId: state.activeTenantId,
        installedAgents: state.installedAgents,
      });
      state.organizations = reconciled.organizations;
      state.installedAgents = reconciled.installedAgents;
      if (reconciled.notice) state.organizationMigration = reconciled.notice;
      // The move to organizations is recorded once, on the first write
      // after the read that performed it.
      // A read that started before a write finished saw the old file; it
      // must not queue the move again after that write recorded it.
      if (
        reconciled.migrated &&
        !this.pendingMigrationAudit &&
        !this.migrationAuditInFlight &&
        !this.migrationAuditRecorded &&
        generation === this.writeGeneration
      ) {
        this.pendingMigrationAudit = {
          organizationIds: reconciled.organizations.map((organization) => organization.id),
          organizationNames: reconciled.organizations.map((organization) => organization.name),
          schedulesAssigned: reconciled.notice?.assignedCount ?? 0,
          schedulesUnassigned: reconciled.notice?.unassignedCount ?? 0,
          ...(reconciled.notice?.assignedOrganizationId ? { assignedOrganizationId: reconciled.notice.assignedOrganizationId } : {}),
        };
      }
      const savedAppRegistrations = sanitizeSavedAppRegistrations(
        (parsed as { savedAppRegistrations?: unknown }).savedAppRegistrations,
      );
      if (savedAppRegistrations.length > 0) {
        state.savedAppRegistrations = savedAppRegistrations;
      }
      // See PersistedState.providerChosenByUser: a missing field means an
      // install from before provider detection, which is never switched.
      state.providerChosenByUser =
        typeof parsed.providerChosenByUser === "boolean"
          ? parsed.providerChosenByUser
          : true;
      const rawAutoSelection = (parsed as { providerAutoSelection?: unknown }).providerAutoSelection;
      if (
        isPlainRecordValue(rawAutoSelection) &&
        isProviderId((rawAutoSelection as Record<string, unknown>).providerId)
      ) {
        const autoSelection = rawAutoSelection as Record<string, unknown>;
        state.providerAutoSelection = {
          providerId: autoSelection.providerId as ProviderId,
          noticeDismissed: autoSelection.noticeDismissed === true,
        };
      }
      if (typeof parsed.automaticNetworkRequestsEnabled === "boolean") {
        state.automaticNetworkRequestsEnabled = parsed.automaticNetworkRequestsEnabled;
      }
      if (typeof parsed.registryInstallCountsEnabled === "boolean") {
        state.registryInstallCountsEnabled = parsed.registryInstallCountsEnabled;
      }
      if (isPlainRecordValue(parsed.registryInstallCountYears)) {
        const years = Object.entries(parsed.registryInstallCountYears).filter(([slug, year]) =>
          /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && Number.isSafeInteger(year) && year >= 1970,
        );
        state.registryInstallCountYears = Object.fromEntries(years);
      }
      if (typeof parsed.retrievalAutoInstall === "boolean") {
        state.retrievalAutoInstall = parsed.retrievalAutoInstall;
      }
      if (typeof parsed.retrievalAutoInstallAttemptedAt === "string") {
        state.retrievalAutoInstallAttemptedAt = parsed.retrievalAutoInstallAttemptedAt;
      }
      if (typeof parsed.embeddingModelPullAttemptedAt === "string") {
        state.embeddingModelPullAttemptedAt = parsed.embeddingModelPullAttemptedAt;
      }
      if (typeof parsed.embeddingModelPullError === "string") {
        state.embeddingModelPullError = parsed.embeddingModelPullError;
      }
      if (parsed.machines !== undefined) state.machines = sanitizeMachinesConfig(parsed.machines);
      if (isPlainRecordValue(parsed.gateway)) {
        const gateway = parsed.gateway as Record<string, unknown>;
        if (
          typeof gateway.enabled === "boolean" &&
          typeof gateway.port === "number" &&
          Array.isArray(gateway.clients)
        ) {
          state.gateway = {
            enabled: gateway.enabled,
            port: gateway.port,
            ...(typeof gateway.boundTenantId === "string"
              ? { boundTenantId: gateway.boundTenantId }
              : {}),
            ...(typeof gateway.legacyTokenHash === "string"
              ? { legacyTokenHash: gateway.legacyTokenHash }
              : {}),
            clients: gateway.clients.flatMap((client) => {
              if (!isPlainRecordValue(client)) return [];
              const record = client as Record<string, unknown>;
              if (
                typeof record.id !== "string" ||
                typeof record.name !== "string" ||
                typeof record.createdAt !== "string"
              ) {
                return [];
              }
              return [{
                id: record.id,
                name: record.name,
                createdAt: record.createdAt,
                deviceControl: record.deviceControl === true,
                ...(typeof record.tokenHash === "string" ? { tokenHash: record.tokenHash } : {}),
              }];
            }),
          };
        }
      }
      if (typeof parsed.sandboxedCodeEnabled === "boolean") {
        state.sandboxedCodeEnabled = parsed.sandboxedCodeEnabled;
      }
      if (parsed.updateChannel === "stable" || parsed.updateChannel === "nightly") {
        state.updateChannel = parsed.updateChannel;
      }
      if (typeof parsed.registrySource === "string" && parsed.registrySource.length > 0) {
        try {
          state.registrySource = validateRegistrySource(parsed.registrySource, {
            allowDevSource: this.allowDevRegistrySource,
          }).sourceUrl;
        } catch {
          // Ignore invalid legacy state. New writes validate before persistence.
        }
      }
      for (const runtime of ["ollama", "lm-studio"] as const) {
        const rawSpeeds = parsed.localModelSpeeds?.[runtime];
        if (!rawSpeeds || typeof rawSpeeds !== "object" || Array.isArray(rawSpeeds)) continue;
        const speeds = Object.entries(rawSpeeds).slice(-128).filter(([key, speed]) =>
          key.length > 0 && key.length <= 512 && typeof speed?.digest === "string"
          && speed.digest.length > 0 && speed.digest.length <= 128
          && Number.isFinite(speed.decodeTps) && speed.decodeTps > 0
          && (runtime === "lm-studio" || (typeof speed.prefillTps === "number" && Number.isFinite(speed.prefillTps) && speed.prefillTps > 0)));
        state.localModelSpeeds = { ...state.localModelSpeeds, [runtime]: Object.fromEntries(speeds) };
      }
      const rawActiveModels = (parsed as { activeModelByProviderId?: unknown })
        .activeModelByProviderId;
      if (rawActiveModels && typeof rawActiveModels === "object" && !Array.isArray(rawActiveModels)) {
        const sanitized: Partial<Record<ProviderId, string>> = {};
        for (const [key, value] of Object.entries(rawActiveModels)) {
          if (isProviderId(key) && typeof value === "string" && value.length > 0) {
            sanitized[key] = value;
          }
        }
        if (Object.keys(sanitized).length > 0) {
          state.activeModelByProviderId = sanitized;
        }
      }
      const configurationAudit = sanitizeConfigurationAudit(
        (parsed as { configurationAudit?: unknown }).configurationAudit,
      );
      if (configurationAudit) state.configurationAudit = configurationAudit;
      const managedPolicy = sanitizeManagedPolicyRecord((parsed as { managedPolicy?: unknown }).managedPolicy);
      if (managedPolicy) state.managedPolicy = managedPolicy;
      const novaProfile = sanitizeNovaProfile((parsed as { novaProfile?: unknown }).novaProfile);
      if (novaProfile) state.novaProfile = novaProfile;
      const tenantRemovals = sanitizeTenantRemovals((parsed as { tenantRemovals?: unknown }).tenantRemovals);
      if (tenantRemovals) {
        state.tenantRemovals = tenantRemovals;
        // A disconnect whose cleanup is pending keeps its tenant closed,
        // also after a restart, until the cleanup finishes. Only an open
        // tenant is closed here, so a read that raced the write dropping
        // the record never closes a tenant whose cleanup just finished.
        for (const removal of tenantRemovals) {
          if (this.tenantLifecycle.phase(removal.tenantId) === "open") this.tenantLifecycle.close(removal.tenantId);
        }
      }
      if (Array.isArray(parsed.novaConnectorAudit)) {
        state.novaConnectorAudit = parsed.novaConnectorAudit.filter(item => typeof item?.tenantId === "string" && typeof item.timestamp === "string" && readConnectorAuditEntry(item.entry)).slice(-200);
      }
      const mcpServers = sanitizeMcpServers((parsed as { mcpServers?: unknown }).mcpServers, [...this.mcpCatalog, ...LOCAL_MCP_CATALOG]);
      if ((parsed as { deviceControlIntroSeen?: unknown }).deviceControlIntroSeen === true) state.deviceControlIntroSeen = true;
      if (mcpServers) state.mcpServers = mcpServers;
      if ((parsed as { firstRunScan?: unknown }).firstRunScan === "pending") state.firstRunScan = "pending";
      if ((parsed as { firstRunMicrosoftStep?: unknown }).firstRunMicrosoftStep === "pending") state.firstRunMicrosoftStep = "pending";
      const checkpoint = parseFirstRunCheckpoint(parsed.firstRunCheckpoint);
      if (checkpoint) state.firstRunCheckpoint = checkpoint;
      if ((parsed as { sampleDataRemovedNotice?: unknown }).sampleDataRemovedNotice === true) state.sampleDataRemovedNotice = true;
      const rawConnectors = (parsed as { connectors?: unknown }).connectors;
      if (
        rawConnectors &&
        typeof rawConnectors === "object" &&
        !Array.isArray(rawConnectors)
      ) {
        const sanitized: NonNullable<PersistedState["connectors"]> = {};
        for (const [id, entry] of Object.entries(rawConnectors)) {
          if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
          const obj = entry as Record<string, unknown>;
          const config =
            obj.config && typeof obj.config === "object" && !Array.isArray(obj.config)
              ? (obj.config as Record<string, unknown>)
              : {};
          const cleaned: NonNullable<PersistedState["connectors"]>[string] = { config };
          if (typeof obj.deliveryIdentity === "string") cleaned.deliveryIdentity = obj.deliveryIdentity;
          if (
            obj.status === "connected" ||
            obj.status === "needs-setup" ||
            obj.status === "needs-scope" ||
            obj.status === "error" ||
            obj.status === "unknown"
          ) {
            cleaned.status = obj.status;
          }
          if (typeof obj.lastTestedAt === "string") {
            cleaned.lastTestedAt = obj.lastTestedAt;
          }
          if (typeof obj.lastTestMessage === "string") {
            cleaned.lastTestMessage = obj.lastTestMessage;
          }
          sanitized[id] = cleaned;
        }
        if (Object.keys(sanitized).length > 0) {
          state.connectors = sanitized;
        }
      }
      const rawProviderConfigs = (parsed as { providerConfigs?: unknown })
        .providerConfigs;
      if (
        rawProviderConfigs &&
        typeof rawProviderConfigs === "object" &&
        !Array.isArray(rawProviderConfigs)
      ) {
        const rawAzureOpenAI = (rawProviderConfigs as Record<string, unknown>)
          .azureOpenAI;
        if (
          rawAzureOpenAI &&
          typeof rawAzureOpenAI === "object" &&
          !Array.isArray(rawAzureOpenAI)
        ) {
          const obj = rawAzureOpenAI as Record<string, unknown>;
          state.providerConfigs = {
            azureOpenAI: {
              endpoint:
                typeof obj.endpoint === "string" ? obj.endpoint.trim() : "",
              deployment:
                typeof obj.deployment === "string" ? obj.deployment.trim() : "",
              apiVersion:
                typeof obj.apiVersion === "string" && obj.apiVersion.trim()
                  ? obj.apiVersion.trim()
                  : DEFAULT_AZURE_OPENAI_API_VERSION,
            },
          };
        }
      }
      const rawDeliveryQueue = (parsed as { runDeliveryQueue?: unknown })
        .runDeliveryQueue;
      if (Array.isArray(rawDeliveryQueue)) {
        const sanitizedQueue = rawDeliveryQueue
          .map((entry): RunDeliveryQueueItem | undefined => {
            if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
              return undefined;
            }
            const obj = entry as Record<string, unknown>;
            const connectorId =
              obj.connectorId === "teams" ||
              obj.connectorId === WHATSAPP_WEB_CONNECTOR_ID ||
              obj.connectorId === OUTLOOK_CONNECTOR_ID ||
              obj.connectorId === SLACK_CONNECTOR_ID ||
              obj.connectorId === DISCORD_CONNECTOR_ID ||
              obj.connectorId === SIGNAL_CONNECTOR_ID
                ? obj.connectorId
                : undefined;
            if (
              typeof obj.id !== "string" ||
              typeof obj.runId !== "string" ||
              !connectorId ||
              typeof obj.createdAt !== "string" ||
              typeof obj.nextAttemptAt !== "string"
            ) {
              return undefined;
            }
            const attempts =
              typeof obj.attempts === "number" &&
              Number.isFinite(obj.attempts) &&
              obj.attempts >= 0
                ? Math.floor(obj.attempts)
                : 0;
            return {
              id: obj.id,
              runId: obj.runId,
              connectorId,
              attempts,
              createdAt: obj.createdAt,
              nextAttemptAt: obj.nextAttemptAt,
              ...(typeof obj.binding === "string" && /^[a-f0-9]{64}$/.test(obj.binding) &&
                (obj.phase === "pending" || obj.phase === "sending" || obj.phase === "review")
                ? { binding: obj.binding, phase: obj.phase } : {}),
              // Older dispatch markers lack a binding. Reconcile the original step
              // without authorizing another delivery, even on the last attempt.
              ...(typeof obj.sendingStepId === "string" && obj.sendingStepId
                ? { stepId: obj.sendingStepId, phase: "sending" as const, binding: undefined }
                : typeof obj.stepId === "string" && obj.stepId.startsWith("step_delivery_") ? { stepId: obj.stepId } : {}),
              ...(typeof obj.lastAttemptAt === "string"
                ? { lastAttemptAt: obj.lastAttemptAt }
                : {}),
              ...(typeof obj.lastError === "string"
                ? { lastError: obj.lastError }
                : {}),
            };
          })
          .filter((entry): entry is RunDeliveryQueueItem => entry !== undefined);
        if (sanitizedQueue.length > 0) {
          state.runDeliveryQueue = sanitizedQueue;
        }
      }
      const rawRunHistoryRetention = (parsed as { runHistoryRetention?: unknown })
        .runHistoryRetention;
      if (isStateRecord(rawRunHistoryRetention)) {
        state.runHistoryRetention = this.normalizeRunHistoryRetentionSettings(
          rawRunHistoryRetention as unknown as RunHistoryRetentionSettings,
        );
      }
      const rawDriftRetention = (parsed as { driftRetentionDays?: unknown })
        .driftRetentionDays;
      if (
        isStateRecord(rawDriftRetention) ||
        typeof rawDriftRetention === "number" ||
        rawDriftRetention === "never"
      ) {
        state.driftRetentionDays = this.normalizeDriftRetentionSettings(
          rawDriftRetention as DriftRetentionSettings | number | "never",
        );
      }
      const rawLastRunHistoryPrune = (parsed as { lastRunHistoryPrune?: unknown })
        .lastRunHistoryPrune;
      if (isStateRecord(rawLastRunHistoryPrune)) {
        const obj = rawLastRunHistoryPrune;
        const trigger =
          obj.trigger === "startup" ||
          obj.trigger === "scheduler" ||
          obj.trigger === "manual"
            ? obj.trigger
            : undefined;
        const beforeCount = sanitizeNonNegativeInteger(obj.beforeCount);
        const afterCount = sanitizeNonNegativeInteger(obj.afterCount);
        const eligibleCount = sanitizeNonNegativeInteger(obj.eligibleCount);
        const prunedCount = sanitizeNonNegativeInteger(obj.prunedCount);
        const protectedCount = sanitizeNonNegativeInteger(obj.protectedCount);
        const protectedWorkspaceCount = sanitizeNonNegativeInteger(
          obj.protectedWorkspaceCount,
        );
        const protectedActiveCount = sanitizeNonNegativeInteger(
          obj.protectedActiveCount,
        );
        const protectedAwaitingConfirmationCount = sanitizeNonNegativeInteger(
          obj.protectedAwaitingConfirmationCount,
        );
        if (
          typeof obj.prunedAt === "string" &&
          trigger &&
          typeof obj.reason === "string" &&
          beforeCount !== undefined &&
          afterCount !== undefined &&
          eligibleCount !== undefined &&
          prunedCount !== undefined &&
          protectedCount !== undefined &&
          protectedWorkspaceCount !== undefined &&
          protectedActiveCount !== undefined &&
          protectedAwaitingConfirmationCount !== undefined
        ) {
          state.lastRunHistoryPrune = {
            prunedAt: obj.prunedAt,
            trigger,
            policy: isStateRecord(obj.policy)
              ? this.normalizeRunHistoryRetentionSettings(
                  obj.policy as unknown as RunHistoryRetentionSettings,
                )
              : this.normalizeRunHistoryRetentionSettings(
                  state.runHistoryRetention,
                ),
            beforeCount,
            afterCount,
            eligibleCount,
            prunedCount,
            protectedCount,
            protectedWorkspaceCount,
            protectedActiveCount,
            protectedAwaitingConfirmationCount,
            reason: obj.reason,
            ...(typeof obj.oldestPrunedQueuedAt === "string"
              ? { oldestPrunedQueuedAt: obj.oldestPrunedQueuedAt }
              : {}),
            ...(typeof obj.newestPrunedQueuedAt === "string"
              ? { newestPrunedQueuedAt: obj.newestPrunedQueuedAt }
              : {}),
          };
        }
      }
      const rawLastDriftHistoryPrune = (parsed as { lastDriftHistoryPrune?: unknown })
        .lastDriftHistoryPrune;
      if (isStateRecord(rawLastDriftHistoryPrune)) {
        const obj = rawLastDriftHistoryPrune;
        const trigger =
          obj.trigger === "startup" ||
          obj.trigger === "scheduler" ||
          obj.trigger === "manual"
            ? obj.trigger
            : undefined;
        const snapshotsDeleted = sanitizeNonNegativeInteger(obj.snapshotsDeleted);
        const versionsDeleted = sanitizeNonNegativeInteger(obj.versionsDeleted);
        if (
          typeof obj.prunedAt === "string" &&
          trigger &&
          typeof obj.reason === "string" &&
          snapshotsDeleted !== undefined &&
          versionsDeleted !== undefined
        ) {
          state.lastDriftHistoryPrune = {
            prunedAt: obj.prunedAt,
            trigger,
            policy: isStateRecord(obj.policy)
              ? this.normalizeDriftRetentionSettings(
                  obj.policy as unknown as DriftRetentionSettings,
                )
              : this.normalizeDriftRetentionSettings(state.driftRetentionDays),
            snapshotsDeleted,
            versionsDeleted,
            reason: obj.reason,
          };
        }
      }
      if (generation === this.writeGeneration) {
        this.lastReadSnapshot = state;
        this.invalidateMfaLookup(state);
        this.chatAttempts.invalidate();
      }
      return state;
    }
  }

  /**
   * Records what changed against the last state read or written, so every
   * flow is covered without each one recording itself. The stored events
   * come from that state too: only this method changes them, and a writer
   * holding an older copy cannot drop events written since.
   */
  private recordConfigurationChanges(state: PersistedState, audit: WriteAudit = {}): number {
    const previous = this.lastReadSnapshot;
    const existing = previous ? previous.configurationAudit : state.configurationAudit;
    const timestamp = this.clock().toISOString();
    const { azureOpenAIKey, policy } = audit;
    const recorded = previous
      ? diffConfigurationAudit(previous, state, {
          timestamp,
          newId: () => randomUUID(),
          publicReferenceName: (serverId) => this.mcpCatalog.find((entry) => entry.id === serverId)?.name,
          ...(azureOpenAIKey ? { azureOpenAIKey } : {}),
          ...(policy ? { policy } : {}),
        })
      : [];
    if (this.pendingMigrationAudit && (state.organizations?.length ?? 0) > 0) {
      recorded.unshift({ id: randomUUID(), timestamp, type: "organizations.migrated", details: this.pendingMigrationAudit });
      this.migrationAuditInFlight = this.pendingMigrationAudit;
      this.pendingMigrationAudit = undefined;
    }
    const configurationAudit = appendConfigurationAudit(existing, recorded);
    if (configurationAudit) state.configurationAudit = configurationAudit;
    else delete state.configurationAudit;
    return recorded.length;
  }

  /**
   * Appends to the audit log the events a state shows that it does not
   * hold yet: runs whose recorded fingerprint changed, and the newest
   * configuration and Nova connector events. Event ids are fixed, so a
   * missed append is made by the next call. The first call of a process
   * also imports what was stored before the audit log existed.
   */
  private recordAuditLog(state: PersistedState): void {
    const context = auditLogContext(state);
    const events: AuditLogEventSeed[] = [];
    const fingerprints = new Map<string, string>();
    for (const run of state.runs) {
      const fingerprint = runAuditFingerprint(run);
      if (this.auditedRuns.get(run.id) === fingerprint) continue;
      fingerprints.set(run.id, fingerprint);
      events.push(...runAuditEvents(run, context));
    }
    // Both lists only grow at the end, so the events not yet recorded are
    // the ones after the newest recorded one.
    const unrecordedTail = <T>(entries: readonly T[], toEvent: (entry: T) => AuditLogEventSeed) => {
      const tail: AuditLogEventSeed[] = [];
      for (let index = entries.length - 1; index >= 0; index -= 1) {
        const event = toEvent(entries[index] as T);
        if (this.auditLog.has(event.id)) break;
        tail.unshift(event);
      }
      return tail;
    };
    try {
      events.push(...unrecordedTail(state.configurationAudit ?? [], configurationAuditEvent));
      events.push(...unrecordedTail(state.novaConnectorAudit ?? [], (delivery) => novaConnectorAuditEvent(delivery, context)));
      // The Chat database keeps every consent too; ids make a repeat a no-op.
      if (!this.auditLogImported || this.auditConsentsPending) {
        for (const consent of this.intelligenceStore?.listHostedProviderConsentAuditEvents() ?? []) {
          events.push(hostedProviderConsentAuditEvent(consent, context));
        }
      }
      this.auditLog.append(events.sort(compareAuditEvents));
    } catch (error) {
      this.noteAuditLogFailure(error);
      throw error;
    }
    // Consents come from the Chat database, not from the state.
    this.auditConsentsPending = false;
    // The audit log is up to date only when this was the latest state: a
    // state read before a later write may lack what that write's failed
    // append missed, and recording it must not hide that failure.
    if (state === this.lastReadSnapshot) {
      this.auditLogImported = true;
      this.auditLogFailure = undefined;
    }
    for (const [runId, fingerprint] of fingerprints) this.auditedRuns.set(runId, fingerprint);
  }

  /**
   * Hosted-provider consent goes to the audit log when it is given; it is
   * not part of state. The Chat database keeps it too, so a failed append
   * is imported by the next record.
   */
  /**
   * Records a hosted-provider consent in the audit log. Returns whether it
   * is on disk: recorded, or kept in the pending file.
   */
  private recordHostedProviderConsent(consent: HostedProviderConsentAuditRecord): boolean {
    const persisted = this.lastReadSnapshot;
    const context = auditLogContext(persisted ?? { tenants: [], installedAgents: [] });
    try {
      // Kept with the pending audit events when the append fails, so the
      // consent survives even when the Chat database could not keep it either.
      this.auditLog.appendOrKeep([hostedProviderConsentAuditEvent(consent, context)]);
      return true;
    } catch (error) {
      this.auditConsentsPending = true;
      this.noteAuditLogFailure(error);
      console.warn(`[audit] a hosted-provider consent is kept on this device until the audit log can record it. ${errorText(error)}`);
      return this.auditLog.pendingPersisted();
    }
  }

  /**
   * What Settings shows about the audit log: the last append that failed,
   * until the latest state is recorded in full, and the audit events
   * (Graph write results and hosted-provider consents) kept until
   * recorded, with whether some are only in memory.
   */
  async getAuditLogStatus(): Promise<AuditLogStatus> {
    const unrecorded = this.auditLog.unrecordedResults();
    return {
      ...(this.auditLogFailure ? { lastFailure: { ...this.auditLogFailure } } : {}),
      ...(unrecorded ? { unrecordedResults: unrecorded } : {}),
    };
  }

  /**
   * At startup, after the first read: records what the state shows, so
   * events a failed append missed in an earlier session are recorded
   * without waiting for a change.
   */
  async recordAuditLogAtStartup(): Promise<void> {
    // Under the state lock, so it records the latest state.
    await this.serialize(async () => this.recordAuditLogSafely(await this.read()));
  }

  /**
   * Deletes audit rows past the retention window. Runs with every
   * run-history prune, at startup and on the scheduler tick.
   */
  private pruneExpiredAuditLog(): void {
    try {
      this.auditLog.pruneExpired();
    } catch (error) {
      this.noteAuditLogFailure(error);
      console.warn(`[audit] expired audit log rows could not be removed; the next prune tries again. ${errorText(error)}`);
    }
  }

  /**
   * The audit events a write would remove that are not stored. Only
   * asked while the audit log is behind the state it was given.
   */
  private unrecordedRemovals(previous: PersistedState, next: PersistedState): number {
    const kept = auditSourceEventIds(next);
    let count = 0;
    for (const id of auditSourceEventIds(previous)) {
      if (kept.has(id)) continue;
      let stored = false;
      try {
        stored = this.auditLog.has(id);
      } catch {
        stored = false;
      }
      if (!stored) count += 1;
    }
    return count;
  }

  /** Appends events directly; a failure is kept for Settings and thrown. */
  private appendAuditEvents(events: readonly AuditLogEventSeed[]): number {
    try {
      return this.auditLog.append(events);
    } catch (error) {
      this.noteAuditLogFailure(error);
      throw error;
    }
  }

  private noteAuditLogFailure(error: unknown): void {
    this.auditLogFailure = { failedAt: this.clock().toISOString(), message: errorText(error) };
  }

  /** Records a write to state in the audit log; a failure is retried by the next write. */
  private recordAuditLogSafely(state: PersistedState): void {
    try {
      this.recordAuditLog(state);
    } catch (error) {
      console.warn(`[audit] the audit log could not record this change yet; the next change records it. ${errorText(error)}`);
    }
  }

  /**
   * Atomic write: serialize the new state to a unique sibling temp file, then
   * `rename` it over `state.json`. Rename is atomic on every
   * filesystem we target (APFS, ext4, NTFS), so a concurrent reader
   * either sees the previous file content or the new one, never a
   * half-flushed JSON. Plain `writeFile` truncated first and was the
   * root cause of the "redirected to onboarding mid-action" bug.
   */
  private async write(input: PersistedState): Promise<void> {
    return this.writeWithAudit(input, {});
  }

  /** A write that carries audit facts of its own operation, such as a key change. */
  private async writeWithAudit(input: PersistedState, audit: WriteAudit): Promise<void> {
    // One write at a time, in call order, so audit events derived from the
    // last state written are never lost to an interleaved writer.
    const run = this.writeTail.then(() => this.writeNow(input, audit));
    this.writeTail = run.catch(() => undefined);
    return run;
  }

  private async writeNow(unfiltered: PersistedState, audit: WriteAudit): Promise<void> {
    // Checked when the write runs, so one already queued when the reset was
    // committed is refused too, before any audit record is written.
    if (this.localResetCommitted) {
      throw new LocalResetInProgressError("OpenAdminOS is resetting and restarts in a moment. Nothing was saved.");
    }
    // The persistence choke point of the state file: a write may remove
    // anything, but never adds or changes a record of a tenant that is
    // being disconnected, or one written by work of an older generation.
    const { state: input, dropped } = filterClosedTenantChanges(
      unfiltered,
      this.lastReadSnapshot,
      (tenantId) => this.tenantLifecycle.isWritable(tenantId),
    );
    if (dropped.length > 0) console.warn("[tenant-lifecycle] dropped state changes for an organization being disconnected", { dropped });
    // Keep organizations consistent with the tenants being written, so a
    // removed tenant's organization and its schedule assignments never
    // outlive it in the file.
    const reconciled = reconcileOrganizations({
      rawOrganizations: input.organizations ?? [],
      rawNotice: input.organizationMigration,
      tenants: input.tenants,
      activeTenantId: input.activeTenantId,
      installedAgents: input.installedAgents,
    });
    const state: PersistedState = {
      ...input,
      organizations: reconciled.organizations,
      installedAgents: reconciled.installedAgents,
    };
    const checkpoint = state.firstRunCheckpoint;
    if (checkpoint && "organizationId" in checkpoint) {
      const organization = reconciled.organizations.find(entry => entry.id === checkpoint.organizationId);
      if (!organization || (checkpoint.step === "result" && state.runs.some(run =>
        run.id === checkpoint.runId && run.agentSlug === checkpoint.agentId &&
        run.tenantId === organization.connections.microsoft365?.tenantId && run.status === "completed",
      ))) delete state.firstRunCheckpoint;
    }
    if (reconciled.notice) state.organizationMigration = reconciled.notice;
    else delete state.organizationMigration;
    // What the last state showed is recorded before a write, such as a
    // retention prune or Disconnect, can remove it: on the first write of
    // a process (records written before the audit log existed), and after
    // any failed append.
    const previous = this.lastReadSnapshot;
    let behind: unknown;
    if (previous && (!this.auditLogImported || this.auditLogFailure)) {
      try {
        this.recordAuditLog(previous);
      } catch (error) {
        behind = error;
        console.warn(`[audit] the audit log could not record the current state before this change. ${errorText(error)}`);
      }
    }
    this.recordConfigurationChanges(state, audit);
    // Every file that holds audit history is flushed, not only the write
    // that added events: a later unflushed replacement could lose them.
    // Flush dispatch markers and the transaction that removes them.
    const durable = (state.configurationAudit?.length ?? 0) > 0 ||
      Boolean(state.runDeliveryQueue?.length || previous?.runDeliveryQueue?.length);
    await mkdir(dirname(this.filePath), { recursive: true, mode: 0o700 });
    const serialized = `${JSON.stringify(state, null, 2)}\n`;
    const tmpPath = `${this.filePath}.${randomUUID()}.tmp`;
    try {
      // A write that removes what the audit log does not hold yet is refused.
      if (behind !== undefined && previous) {
        const unrecorded = this.unrecordedRemovals(previous, state);
        if (unrecorded > 0) throw new AuditLogBehindError(unrecorded, behind);
      }
      // Flushed through the handle that wrote it: Windows needs write access to flush.
      await writeFileDurably(tmpPath, serialized, { durable, mode: 0o600 });
      // Checked again before the rename and before every Windows retry of
      // it: a write already under way when the reset was committed does not
      // replace the file either.
      await atomicRename(tmpPath, this.filePath, {
        beforeAttempt: () => {
          if (this.localResetCommitted) {
            throw new LocalResetInProgressError("OpenAdminOS is resetting and restarts in a moment. Nothing was saved.");
          }
        },
      });
      this.writeGeneration += 1;
      const priorAccount = previous?.tenants.find(t => t.id === previous.activeTenantId);
      const nextAccount = state.tenants.find(t => t.id === state.activeTenantId);
      if (previous?.activeTenantId !== state.activeTenantId || priorAccount?.homeAccountId !== nextAccount?.homeAccountId ||
          priorAccount?.connectionId !== nextAccount?.connectionId) {
        this.adminContext.abort();
        this.adminContext = new AbortController();
        void this.mcpHost.disconnect(MICROSOFT_ADMIN_ID);
      }
      this.lastReadSnapshot = state;
      this.invalidateMfaLookup(state);
      // Automatic provider selection and model scans bypass the manual
      // switch handlers. Revoke capture as soon as the change is committed.
      if (this.activeNovaCall && previous && (
        previous.activeTenantId !== state.activeTenantId ||
        this.activeOrganizationIdOf(previous) !== this.activeOrganizationIdOf(state) ||
        previous.activeProviderId !== state.activeProviderId ||
        previous.activeModelByProviderId?.[previous.activeProviderId] !== state.activeModelByProviderId?.[state.activeProviderId]
      )) this.activeNovaCall.stop();
      this.chatAttempts.invalidate();
      const controller = this.portalController;
      if (controller && !controller.eligible(state)) {
        void controller.stop("organization-changed").catch((error: unknown) => console.error("[device-control] Portal stop failed", error));
      }
      const desktop = this.desktopController;
      if (desktop && !desktop.eligible(state)) {
        void desktop.session.stop("policy-changed").catch(error => console.error("[device-control] Desktop stop failed", error));
      }
      this.recordAuditLogSafely(state);
      if (this.migrationAuditInFlight) {
        this.migrationAuditInFlight = undefined;
        this.migrationAuditRecorded = true;
      }
      // A no-op on Windows; an unexpected failure is reported, not swallowed.
      if (durable) await syncDirectory(dirname(this.filePath));
    } catch (error) {
      // The write that carried the move to organizations failed before the
      // rename: queue it again for the next write.
      if (this.migrationAuditInFlight && !this.migrationAuditRecorded) {
        this.pendingMigrationAudit = this.migrationAuditInFlight;
        this.migrationAuditInFlight = undefined;
      }
      throw error;
    } finally {
      await rm(tmpPath, { force: true });
    }
  }
}

/** The run a Graph write belongs to, for its audit events. */
type GraphWriteAuditRunContext = NonNullable<RunGraphExecution["audit"]>;

/** Audit facts that belong to one write and are not visible in state, such as a key change. */
interface WriteAudit {
  azureOpenAIKey?: "set" | "removed";
  /** The IT policy file made this write. */
  policy?: boolean;
}
