import type { DeviceCheck, DeviceCheckRequest, DeviceCheckReview } from "./device-check.js";
import type { RehearsalAction, RehearsalState } from "./network-rehearsal.js";
export * from "./device-check.js";
export * from "./network-rehearsal.js";
import type { LocalModelRuntime } from "./model-catalog.js";
import type { LocalModelSnapshot } from "./local-model-management.js";
import type { DeviceControlPermission, DeviceControlPermissionNotice, DeviceControlCaptureConsent, DeviceControlActionConfirmation, ActiveDeviceControlSession, DeviceControlApproval, DeviceControlClickConfirmation } from "./device-control.js";
export * from "./device-control.js";
import type { RedactionDisclosure, RedactionSettingChange, RedactionSettings } from "./redaction.js";
import type { NotGrantedService, ServiceId } from "./services.js";
import type { MachinesBridge } from "./machines.js";
import type { ManagedPolicyStatus } from "./managed-policy.js";

export * from "./services.js";
export * from "./organizations.js";
export * from "./managed-policy.js";
export * from "./machines.js";
export * from "./redaction.js";
export * from "./splashtop.js";
export * from "./sophos.js";

export type ProviderId =
  | "ollama"
  | "apple-foundation"
  | "windows-ai"
  | "lm-studio"
  | "lemonade"
  | "machines"
  | "anthropic"
  | "openai"
  | "azure-openai"
  | "copilot"
  | "gemini";

/** `not-checked`: not detected yet, while the first-launch model scan is pending. */
export type ProviderStatus = "connected" | "available" | "not-installed" | "error" | "not-checked";

export interface ProviderSummary {
  id: ProviderId;
  name: string;
  description: string;
  isLocal: boolean;
  status: ProviderStatus;
  /** Separate explicit approvals for the signed helper and the optional OS model. */
  windowsAiSetup?: "install" | "prepare";
  detail?: string;
  /** Ollama can answer, but a capability check for another model was refused. */
  capabilityWarning?: string;
  /**
   * The check itself failed (an HTTP error, an unreachable or refused
   * endpoint, a CLI that errored), as opposed to completing with a
   * negative result. The model scan shows it as could not check.
   */
  checkFailed?: boolean;
  /**
   * The endpoint is set outside this device, so this check did not contact
   * it (the model scan only checks this device). Set with `checkFailed`.
   */
  notContacted?: true;
  /**
   * Ollama and LM Studio: installed on this device (from local files) while
   * its server does not answer. Settings and the model scan both read it.
   */
  installed?: boolean;
  models: string[];
  defaultModel?: string;
  /** Display names for model ids the admin does not know them by, such as Copilot Fusion tiers. */
  modelLabels?: Record<string, string>;
  /** Models the provider offers that this account cannot use. Shown greyed out with the reason; never in `models`. */
  unavailableModels?: UnavailableModel[];
  /**
   * Ollama: listed models whose prompts the server sends to another host
   * (`remote_host` or `remote_model` in /api/tags), such as Ollama Cloud
   * models and remote-backed aliases. Model fit never offers them as a
   * model on this device.
   */
  remoteModels?: string[];
  /** Paired machines that process prompts or derived activations under the local trust boundary. */
  remoteMachines?: string[];
  remoteMachinesByModel?: Record<string, string[]>;
  machinePoolSelected?: boolean;
  /**
   * The provider reported no models and its one model comes from the managed
   * policy (the CLI picks its model, so the policy model is passed to it).
   * Model fit does not treat it as a model the provider reported.
   */
  modelsFromPolicy?: true;
  cli?: {
    binaryPath?: string;
    version?: string;
    state: "ready" | "check-required" | "not-installed" | "signed-out" | "access-denied" | "unsupported-version" | "request-failed";
  };
}

export interface UnavailableModel {
  id: string;
  /** One plain sentence, for example "Not included in your Copilot plan." */
  reason: string;
}

/** What a model is called on screen: its label when the provider gives one, otherwise its id. */
export function providerModelLabel(provider: Pick<ProviderSummary, "modelLabels"> | undefined, model: string): string {
  return provider?.modelLabels?.[model] ?? model;
}

/** One provider check in the first-launch scan, as it resolves. */
export type ModelScanProbeState = "checking" | "found" | "not-found" | "could-not-check" | "unavailable";

export interface ModelScanProbe {
  modelLabels?: Record<string, string>;
  providerId: ProviderId;
  /** What the admin knows it as: Ollama, LM Studio, Claude Code, Codex. */
  name: string;
  /** Local runtimes keep prompts on the device; hosted CLIs send them to their provider. */
  where: "local" | "hosted";
  /** What the check touches on this device: a loopback address, a CLI command or a local file. */
  target: string;
  state: ModelScanProbeState;
  /** One plain line, for example "Running, 3 models". */
  summary: string;
  /** Further plain lines: models, versions, what to do next. */
  facts: string[];
  /** A partial check failure on an otherwise ready provider. */
  warning?: string;
  /** It can answer now: running with a model, or signed in. */
  ready: boolean;
  models: string[];
  /** Ollama only: OpenAdmin 8B is pulled on this device. */
  hasOpenAdmin8B?: boolean;
  /** The check touched nothing: its endpoint is set outside this device, so the scan refused it. */
  notContacted?: true;
  durationMs?: number;
}

/**
 * What the scan leads to, under the provider rules: a ready local model is
 * selected automatically, a hosted provider is only offered.
 */
export type ModelScanOutcome =
  | { kind: "local-selected"; providerId: ProviderId; model?: string }
  | { kind: "local-ready"; providerId: ProviderId; model?: string }
  /**
   * A ready local model was found while the admin's own choice, another
   * provider, stays selected. Nothing local is promised until they switch.
   */
  | { kind: "local-available"; providerId: ProviderId; model?: string; selectedProviderId: ProviderId }
  | { kind: "hosted-detected"; providerIds: ProviderId[] }
  | { kind: "nothing" };

export interface ModelScanResult {
  probes: ModelScanProbe[];
  outcome: ModelScanOutcome;
  startedAt: string;
  finishedAt: string;
  /**
   * Increases with every scan, Retry and Start rescan the host completes.
   * A window applies a result only when it is newer than the last one it
   * applied, so responses that arrive out of order never overwrite it.
   */
  generation?: number;
}

export interface ProviderTestResult {
  providerId: ProviderId;
  ok: boolean;
  message: string;
  model?: string;
  durationMs?: number;
}

export const DEFAULT_AZURE_OPENAI_API_VERSION = "2024-10-21";

export interface AzureOpenAIProviderConfig {
  endpoint: string;
  deployment: string;
  apiVersion: string;
  hasKey: boolean;
}

export interface SetAzureOpenAIProviderConfigInput {
  endpoint: string;
  deployment: string;
  apiVersion: string;
  /**
   * Write-only. Undefined keeps the existing stored key, a string replaces it,
   * and null clears it.
   */
  apiKey?: string | null;
}

export type AgentMode = "read" | "write";

export * from "./write-limits.js";
export * from "./graph-access.js";
export * from "./context-fit.js";
import type { WriteLimits } from "./write-limits.js";
import type { GraphAccessDenial } from "./graph-access.js";
import type { RunFailureReason } from "./context-fit.js";
import type {
  ConnectSplashtopInput,
  PrepareSplashtopChangeInput,
  RotateSplashtopTokenInput,
  SplashtopChangeTarget,
  SplashtopChangeKind,
  SplashtopChatToolName,
  SplashtopConnectionRecord,
  SplashtopConnectionSummary,
  SplashtopRegion,
} from "./splashtop.js";
import type {
  ConnectSophosInput,
  PrepareSophosChangeInput,
  SophosChangeKind,
  SophosConnectionRecord,
  SophosConnectionSummary,
  SophosReadTool,
  SophosTarget,
} from "./sophos.js";

export type AgentCategory =
  | "devices"
  | "apps"
  | "policies"
  | "compliance"
  | "updates";

/**
 * Distribution tier — separates true agents (multi-source reasoning,
 * judgment, write actions) from dashboards (single-source LLM-narrated
 * reports). Default is `agent`; only set `dashboard` when the manifest
 * is honestly a report and not something a PowerShell script can't do.
 */
export type AgentTier = "agent" | "dashboard";

/**
 * Minimum Entra ID licensing tier required for the agent's Graph calls
 * to return useful data. `free` agents work on any tenant. `p1` agents
 * need Entra ID P1 (Azure AD Premium P1) — most commonly because they
 * read `/auditLogs/signIns`, `/auditLogs/directoryAudits`,
 * `/identity/conditionalAccess/policies`, or rely on `signInActivity`
 * being populated on user objects. `p2` agents additionally need P2
 * (Identity Protection sign-in risk, etc.).
 *
 * The runtime preflights `startRun` against the active tenant's
 * detected tier and refuses to start runs that won't return useful
 * data. `unknown` is the tier the host stamps before the detection
 * probe completes — treated as "informational only" (badges shown,
 * runs not blocked).
 */
export type RequiredEntraTier = "free" | "p1" | "p2";
export type DetectedEntraTier = RequiredEntraTier | "unknown";

export interface AgentAuthor {
  name: string;
  handle?: string;
  url?: string;
  verified?: boolean;
}

export type GraphHttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export interface GraphOperation {
  method: GraphHttpMethod;
  path: string;
  select?: string[];
  notes?: string;
  optionalScopes?: string[];
}

export interface AgentContract {
  id: string;
  slug: string;
  name: string;
  description: string;
  mode: AgentMode;
  category: AgentCategory;
  tier: AgentTier;
  /**
   * Minimum Entra ID tier the agent needs to return useful data.
   * Defaults to `free` when omitted at the manifest layer; tagged
   * explicitly on every bundled agent so Agent Hub can badge them
   * upfront and the preflight check can refuse mismatched runs.
   */
  requiresEntraTier: RequiredEntraTier;
  scopes: string[];
  /**
   * Services the agent reads or changes. Every declared scope must belong
   * to one of them. Empty for an agent whose only scopes are the baseline
   * sign-in scopes. Absent on agents installed before services existed;
   * derive it with `servicesForScopes(scopes)`.
   */
  services?: ServiceId[];
  author: AgentAuthor;
  version: string;
  preferredModel?: string;
  /**
   * Optional execution override for preview code-backed agents. Omitted means
   * the host uses the normal declarative Agent Template interpreter.
   */
  execution?: AgentExecution;
  graphOperations?: GraphOperation[];
  writeLimits?: WriteLimits;
  /**
   * Egress dependencies declared by this agent. Validated against the
   * host's registered connectors at manifest load; required connectors
   * that are unknown or unsatisfiable fail the run before queue. See
   * `Connector abstraction` in docs/SPEC.md §2.
   */
  connectors?: AgentConnectorRequirement[];
}

export interface AgentSummary extends AgentContract {
  installedAt: string;
  registryId?: string;
  registryPath?: string;
  minAppVersion?: string;
  lastRunAt?: string;
  communitySubmission?: AgentCommunitySubmissionState;
  provenance?: AgentManifestProvenance;
  compatibility?: AgentCompatibility;
  /**
   * Per-install overrides for the agent's `definition.settings[]` block.
   * Values are validated against the manifest's declared types at write
   * time and merged on top of YAML defaults at run time. Undefined or
   * missing keys fall back to the manifest default.
   */
  settings?: Record<string, unknown>;
  /**
   * Per-install run schedule. When `enabled`, the host fires the agent
   * at an interval or a local calendar time. The desktop host may also
   * register a per-user OS scheduler after tenant sign-in so due runs
   * continue while the UI is closed. Absent / disabled = manual-only.
  */
  schedule?: AgentSchedule;
  /**
   * Per-install delivery routes for run results. These are user-owned
   * routing preferences, separate from connector steps declared by an
   * agent manifest. Saved delivery routes may post terminal run reports
   * after the agent finishes.
   */
  delivery?: AgentDeliverySettings;
  /**
   * Set by the host when the public registry advertises a version newer
   * than the one currently installed for this agent. Derived from the
   * registry cache on every `getAppState()` read — not persisted.
   * Undefined means the installed version matches (or exceeds) the
   * registry version, or no registry entry was found.
   */
  updateAvailable?: AgentUpdateInfo;
  /**
   * Set by the host when this agent's manifest on disk fails validation.
   * Derived on every `getAppState()` read, not persisted. The agent
   * cannot run or be scheduled until the manifest is fixed.
   */
  manifestError?: string;
}

/** Why a tenant's license check did not finish. */
export type TenantTierProbeFailureReason =
  /** Graph answered `/subscribedSkus` with an HTTP error; `status` says which. */
  | "http"
  /** Graph could not be reached. */
  | "network"
  /** Graph or the check did not finish in time. */
  | "timeout"
  /** Graph answered without a list of subscriptions. */
  | "malformed"
  /** The Microsoft sign-in for the check was cancelled. */
  | "cancelled"
  /** Another account or directory signed in. */
  | "account-mismatch"
  /** No token could be acquired for Organization.Read.All. */
  | "sign-in";

/**
 * A license check that did not finish. The stored Entra tier and licenses
 * stay as they were; only a check that gets an answer replaces them and
 * clears this warning.
 */
export interface TenantTierProbeWarning {
  /** The failure, such as the TenantAccountMismatchError recovery text. */
  message: string;
  reason: TenantTierProbeFailureReason;
  /** The HTTP status when `reason` is `http`. */
  status?: number;
  /** True when another account or directory signed in. */
  accountMismatch: boolean;
  /** ISO timestamp of the failed probe. */
  at: string;
}

/**
 * A permissions or license check running in the host for a tenant. Derived
 * on every `getAppState()` read, not persisted.
 */
export interface TenantCheckProgress {
  tenantId: string;
  /** Check again, a license check (Retry license check or after connect), or Add access. */
  kind: "permissions" | "license" | "access";
  /**
   * `sign-in` while a Microsoft sign-in window is open for the check,
   * `licenses` while the license check runs.
   */
  phase: "checking" | "sign-in" | "licenses";
}

/**
 * A bundled or local agent manifest that failed validation. Registry
 * enumeration lists it here instead of throwing, so one bad manifest
 * never blocks the other agents, tenants or history from loading.
 */
export interface InvalidAgentManifest {
  /** `descriptor.id` when the manifest names one, otherwise the folder name. */
  id: string;
  /** Folder name under the agents root. */
  folder: string;
  /** Same form as `RegistryAgentSummary.registryPath`, to match installed agents. */
  registryPath: string;
  /** Absolute path of the manifest file. */
  manifestPath: string;
  /** The validation error. */
  reason: string;
  /** Where the manifest came from: the app, the user, or an agent update. */
  source: "bundled" | "user" | "update";
  /** Manifest text of a user-authored agent, so it can be edited in place. */
  sourceText?: string;
}

/** Why an installed agent with an invalid manifest cannot start. */
export function invalidAgentManifestCopy(agentName: string, reason: string): string {
  return `${agentName} cannot run or be scheduled because its manifest is invalid. Fix the manifest or uninstall the agent. Reason: ${reason}`;
}

export interface AgentCommunitySubmissionState {
  status: "submitted";
  issueUrl: string;
  issueNumber?: number;
  submittedAt: string;
}

export interface AgentUpdateInfo {
  changes?: string;
  /** Semver string from `agents/index.json` at the registry root. */
  version: string;
  /** Raw GitHub URL of the new manifest.yaml. */
  manifestUrl: string;
  /** SHA-256 digest committed into the verified registry index. */
  manifestSha256: string;
  /** Minimum OpenAdminOS version required by the registry entry. */
  minAppVersion?: string;
  /** Whether this app version meets `minAppVersion`, computed by the host. */
  supported?: boolean;
}

export interface AgentCompatibility {
  supported: boolean;
  appVersion: string;
  minAppVersion: string;
  reason?: string;
}

export interface AgentManifestProvenance {
  /** All reviewed files in a bundled portable skill, independent of registry YAML. */
  skillSha256?: string;
  source: "registry" | "bundled" | "user";
  manifestUrl?: string;
  registryPath?: string;
  manifestSha256?: string;
  installedVersion: string;
  installedAt: string;
  updatedAt?: string;
  registryRef?: string;
  minAppVersion?: string;
}

export type AgentUpdateTrustSeverity = "info" | "warn" | "danger";

export interface AgentUpdateTrustChange {
  id: string;
  label: string;
  severity: AgentUpdateTrustSeverity;
  detail: string;
  before?: string;
  after?: string;
}

export interface AgentUpdateReview {
  slug: string;
  fromVersion: string;
  toVersion: string;
  manifestUrl: string;
  manifestSha256: string;
  requiresConfirmation: boolean;
  changes: AgentUpdateTrustChange[];
}

/** A local, explicitly scoped assignment. The description is an admin-facing label;
 * execution is defined by the ordered, installed agent workflows. */
export interface OfficePersonaInput {
  id?: string;
  name: string;
  responsibility: string;
  avatar: "robot" | "cat" | "fox" | "owl";
  color: "amber" | "sage" | "blue" | "lilac";
  tenantId: string;
  providerId: ProviderId;
  model?: string;
  agentSlugs: string[];
  intervalMinutes: number | null;
  maxMinutes: number;
  enabled: boolean;
  confirmHosted?: boolean;
  approvalMinutes?: number;
  instructions?: string;
  planning?: "ordered" | "on-change" | "model";
  watch?: { personaId: string; event: "new" | "changed" | "threshold"; threshold?: number; cooldownMinutes: number };
  assessment?: { metricPath: string; threshold: number };
  calendar?: { time: string; timeZone: string; weekdays: number[] };
  quietHours?: { start: number; end: number; timeZone: string };
}

export interface OfficePersona extends Omit<OfficePersonaInput, "id" | "confirmHosted"> {
  id: string;
  createdAt: string;
  updatedAt: string;
  nextRunAt?: string;
  lastError?: string;
  lastMissedAt?: string;
  retryAttempt?: number;
}

export interface OfficeMission {
  id: string;
  personaId: string;
  personaName: string;
  tenantId: string;
  providerId: ProviderId;
  model?: string;
  agentSlugs: string[];
  runIds: string[];
  status: "queued" | "executing" | "awaiting-review" | "running" | "completed" | "failed" | "cancelled";
  executionMs?: number;
  executionBudgetMs?: number;
  accountedAt?: string;
  approvalSince?: string;
  approvalExpiresAt?: string;
  trigger: "manual" | "schedule";
  startedAt: string;
  finishedAt?: string;
  deadlineAt: string;
  error?: string;
  assessedAt?: string;
  handoffId?: string;
  planningReason?: string;
  skippedAgentSlugs?: string[];
}

export interface OfficeFinding {
  id: string; tenantId: string; personaId: string; assessmentKey: string; agentSlug: string;
  title: string; summary: string; severity: "info" | "warning";
  state: "open" | "acknowledged" | "snoozed" | "resolved";
  firstSeen: string; lastSeen: string; changedAt: string; revision: number;
  runIds: string[]; entityIds: string[]; fingerprint: string;
  previousMetric?: number; metric?: number;
  snoozedUntil?: string; coverage: string;
}
export interface OfficeHandoff {
  id: string; tenantId: string; sourcePersonaId: string; targetPersonaId: string;
  findingId: string; revision: number; sourceRunIds: string[]; question: string;
  createdAt: string; missionId?: string; reason: string;
}
export interface OfficeMessage {
  id: string; personaId: string; tenantId: string; role: "user" | "assistant";
  content: string; createdAt: string; runIds: string[]; providerId: ProviderId;
}
export interface OfficeTaskContext {
  assessmentKey?: string;
  conversation?: {role: "user" | "assistant"; content: string}[];
  tenantId: string; question: string; instructions?: string;
  evidence: { runId: string; agentSlug: string; finishedAt?: string; summary: string; result?: unknown }[];
}

export interface OfficeState {
  error?: string;
  personas: OfficePersona[];
  missions: OfficeMission[];
  findings?: OfficeFinding[];
  handoffs?: OfficeHandoff[];
  messages?: OfficeMessage[];
}

export interface ScheduleModelDestination {
  providerId: ProviderId;
  model?: string | undefined;
  ollamaCloud?: boolean | undefined;
  endpointFingerprint?: string | undefined;
}

export type AgentScheduleInput = AgentSchedule & { reviewModelDestination?: boolean };

/** Local HH:mm in an IANA zone. Sunday is 0. A date is YYYY-MM-DD. */
export type AgentCalendar =
  | { time: string; timeZone: string; weekdays: number[]; date?: never }
  | { time: string; timeZone: string; date: string; weekdays?: never };

export type AgentScheduleTiming =
  | { intervalSeconds: number; calendar?: never }
  | { calendar: AgentCalendar; intervalSeconds?: never };

export type AgentSchedule = AgentScheduleTiming & {
  enabled: boolean;
  /** Host-owned UTC instant for an enabled calendar schedule. */
  nextRunAt?: string;
  /** The overdue calendar slot coalesced into the last attempt. */
  lastMissedRunAt?: string;
  notifyOnSuccess?: boolean;
  notifyOnFailure?: boolean;
  notifyOnChangeOnly?: boolean;
  /** When the scheduler last fired this agent. Updated by the host. */
  lastScheduledRunAt?: string;
  /** Host-owned model settings reviewed for this schedule. */
  modelDestination?: ScheduleModelDestination;
  /** A destination change pauses automatic sends until this schedule is reviewed. */
  lastSkipReason?: string;
  /**
   * The organization this schedule runs in. A schedule never runs while
   * another organization is active. Absent means unassigned: the schedule
   * waits until the admin assigns it, and is never assigned to the sample
   * organization. Set by the host; the renderer assigns with
   * `assignAgentSchedule`.
   */
  organizationId?: string;
}

export interface AgentDeliverySettings {
  teams?: AgentTeamsDelivery;
  whatsappWeb?: AgentWhatsAppWebDelivery;
  outlook?: AgentOutlookDelivery;
  slack?: AgentSlackDelivery;
  discord?: AgentDiscordDelivery;
  signal?: AgentSignalDelivery;
}

export interface AgentNotificationDeliveryBase {
  enabled: boolean;
  includeManualRuns?: boolean;
  includeScheduledRuns?: boolean;
  notifyOnSuccess?: boolean;
  notifyOnFailure?: boolean;
  notifyOnChangeOnly?: boolean;
}

export interface AgentTeamsDelivery extends AgentNotificationDeliveryBase {
  /**
   * When true, the connector's global default channel is used. When
   * false, `teamId` and `channelId` identify this agent's target.
   */
  useDefaultTarget?: boolean;
  teamId?: string;
  channelId?: string;
  teamName?: string;
  channelName?: string;
}

export interface AgentWhatsAppWebDelivery extends AgentNotificationDeliveryBase {
  /**
   * When true, the connector's global default target is used. When
   * false, `recipient` identifies this agent's notification target.
   */
  useDefaultRecipient?: boolean;
  recipientType?: WhatsAppWebRecipientType;
  recipient?: string;
  recipientLabel?: string;
}

export interface AgentOutlookDelivery extends AgentNotificationDeliveryBase {
  /**
   * When true, the connector's global default recipients are used. When
   * false, `recipients` identifies this agent's email target list.
   */
  useDefaultRecipients?: boolean;
  recipients?: string[];
  recipientLabel?: string;
}

export interface AgentSlackDelivery extends AgentNotificationDeliveryBase {
  /**
   * When true, the connector's global default channel is used. When
   * false, `channel` identifies this agent's Slack target.
   */
  useDefaultChannel?: boolean;
  channel?: string;
  channelLabel?: string;
}

export interface AgentDiscordDelivery extends AgentNotificationDeliveryBase {
  /**
   * When true, the connector's global default webhook is used. When
   * false, this agent may override only thread/label metadata; webhook
   * secrets remain connector-level.
   */
  useDefaultWebhook?: boolean;
  threadId?: string;
  targetLabel?: string;
}

export interface AgentSignalDelivery extends AgentNotificationDeliveryBase {
  /**
   * When true, the connector's global default recipient is used. When
   * false, `recipient` identifies this agent's Signal target.
   */
  useDefaultRecipient?: boolean;
  recipient?: string;
  recipientLabel?: string;
}

export type WhatsAppWebConnectionState =
  | "not-linked"
  | "connecting"
  | "qr"
  | "connected"
  | "reconnecting"
  | "logged-out"
  | "error";

export interface WhatsAppWebStatus {
  state: WhatsAppWebConnectionState;
  message: string;
  qrDataUrl?: string;
  qrIssuedAt?: string;
  qrRefreshesAt?: string;
  lastConnectedAt?: string;
  lastError?: string;
}

export interface WhatsAppWebSendResult {
  messageId: string;
}

export type WhatsAppWebRecipientType = "self" | "group" | "manual";

export interface WhatsAppWebGroupRef {
  id: string;
  subject: string;
  participantCount?: number;
  announce?: boolean;
}

export interface RegistryAgentSummary extends AgentContract {
  changes?: string;
  registryId: string;
  registryPath?: string;
  installs?: number;
  minAppVersion?: string;
  compatibility?: AgentCompatibility;
  /**
   * Raw GitHub URL to this agent's `manifest.yaml`. Populated for entries
   * sourced from the remote registry index; absent for filesystem-scanned
   * (bundled or user-authored) entries that don't have a published URL.
   * Used by the per-agent OTA update flow.
   */
  manifestUrl?: string;
  /** SHA-256 digest of the exact manifest bytes advertised by the registry. */
  manifestSha256?: string;
}

export type RunStatus =
  | "queued"
  | "running"
  | "awaiting-confirmation"
  | "completed"
  | "planned"
  | "failed"
  | "rejected"
  | "cancelled";

export const PORTABLE_SKILL_SLUGS = ["device-health-sample", "intune-device-health"] as const;
export const DEVICE_HEALTH_QUESTIONS = {
  stale: "Which devices have not synced in 30 days?",
  compliance: "How many devices are in each compliance state?",
  both: "Which devices have not synced in 30 days? Include a compliance breakdown.",
} as const;
export type PortableSkillSlug = typeof PORTABLE_SKILL_SLUGS[number];
export function isPortableSkill(slug: string): slug is PortableSkillSlug {
  return PORTABLE_SKILL_SLUGS.some(id => id === slug);
}

export interface DeviceHealthResult {
  kind: "intune-device-health";
  sample: boolean;
  asOf: string;
  total: number;
  tools: ("stale-sync" | "compliance")[];
  staleSync?: {
    days: number;
    stale: number;
    unknown: number;
    devices: { id: string; deviceName: string; lastSyncDateTime: string }[];
  };
  compliance?: Record<string, number>;
  interpretation: string;
}

export interface PortableSkillStatus {
  ready: boolean;
  detail: string;
  setupCommand?: string;
  files: { name: string; content: string }[];
}

/** Host-validated, local navigation only. No model context or write authority. */
export interface ChatRunLink {
  conversationId: string;
  receiptId: string;
  messageId?: string;
  tenantId: string;
  runId: string;
  agentSlug: string;
  missingReceipt?: boolean;
}

export interface StartRunOptions {
  /** Reviewed question for this one manual device health investigation. */
  skillQuestion?: string;
  /** Source of the reviewed server-role recommendation. No audit payload is forwarded. */
  rbacAuditRunId?: string;
  /** Stable for one review, including a retry after the reply was lost. */
  chatRequestId?: string;
  /** For an ordinary rerun, only the host resolves its conversation. */
  chatParentRunId?: string;
  /** Fresh review in Runs after deletion of the original Chat conversation. */
  undoReviewId?: string;
  undoRunId?: string;
  /** Plan a write agent without permitting any apply or external mutation. */
  dryRun?: boolean;
  /** Start fresh from a completed dry run using its host-owned input snapshot. */
  runForRealOfRunId?: string;
  /** Host reloads a prior read-only Team task; renderer never supplies its evidence. */
  retryOfRunId?: string;
  /** Host-owned Office correlation, never accepted by the generic renderer run IPC. */
  office?: { missionId: string; personaId: string; step: number };
  officeContext?: OfficeTaskContext;
  /**
   * Pin the run to a specific tenant id at queue time. Omit to default to
   * whichever tenant is active when the run is queued. The run will fail
   * preflight if no tenant resolves — runs cannot proceed without a
   * connected tenant.
   */
  tenantId?: string;
  /**
   * The admin reviewed this run with no organization active: refuse it if
   * one became active before admission, instead of running there. Not
   * combined with `tenantId`.
   */
  expectNoTenant?: boolean;
  /**
   * A model fit rerun on a model on this device: the host checks again that
   * the model runs here before admitting the run, and refuses it otherwise.
   */
  requireOnDeviceModel?: boolean;
  /**
   * A model fit rerun: the run is bound to where its provider is reached at
   * admission (Ollama or LM Studio address, Azure OpenAI resource and
   * deployment), so a settings change while its diff is open cannot send a
   * later phase elsewhere.
   */
  bindProviderEndpoint?: boolean;
  /** `getProviderDestination` as the run review saw it; with `bindProviderEndpoint`, a changed destination refuses the start. */
  expectedProviderDestination?: string;
  /** The reviewed Ollama model destination. Refuse admission if it changes. */
  expectedOllamaCloud?: boolean;
  /**
   * Pin the run to a specific LLM provider id, overriding the globally
   * active provider for this run only. The provider must be known and
   * implemented; unknown / unimplemented ids throw at queue time. Omit
   * to default to the active provider.
   */
  providerId?: ProviderId;
  /**
   * Pin the run to a specific model name within the chosen provider,
   * overriding the agent's preferredModel and the user's globally-
   * pinned active model. The model must be installed for the provider;
   * unknown names throw at queue time. Omit to use the resolved
   * default per the agent's manifest and provider settings.
   */
  model?: string;
  /**
   * Internal queue source. Manual runs are user-clicked; schedule runs
   * are fired by the app/OS scheduler and should still notify even if
   * the app window is open.
   */
  trigger?: "manual" | "schedule";
  /**
   * Optional source metadata for runs started from another product surface.
   * The runtime still treats these as normal manual runs; this only lets the
   * host keep a local audit link back to the originating chat.
   */
  source?: {
    type: "intune-chat";
    conversationId: string;
    messageId?: string;
  };
}

/**
 * One Microsoft Graph permission scope the host will request, surfaced
 * to the renderer so the pre-consent scope preview can list exactly
 * what MSAL is about to ask for, with a plain-English rationale.
 *
 * Rows come from the service registry: the scopes of the parts an admin
 * can choose. Sign-in itself requests only the baseline scopes. Write
 * scopes are never requested at connect.
 */
export interface RequestedScope {
  service: ServiceId;
  /** The service part that requests this scope, for example `intune.devices`. */
  partId: string;
  name: string;
  mode: "read" | "write";
  rationale: string;
}

export interface TenantRecord {
  id: string;
  displayName: string;
  username: string;
  homeAccountId: string;
  addedAt: string;
  lastUsedAt?: string;
  /**
   * Detected Entra ID licensing tier for this tenant, derived from
   * `/subscribedSkus` at connection time and refreshed on a 24h
   * cadence. `unknown` means the probe hasn't run or failed (e.g.
   * `Organization.Read.All` not yet consented); treated as
   * informational — agents are badged but runs are not blocked.
   */
  entraTier?: DetectedEntraTier;
  /** ISO timestamp of the last successful entraTier probe. */
  entraTierDetectedAt?: string;
  /**
   * Why the last Entra tier and license probe did not finish, for example
   * another account signing in or a cancel. The stored tier and licenses
   * are kept. Cleared by the next probe that finishes or a new sign-in.
   */
  tierProbeWarning?: TenantTierProbeWarning;
  /**
   * Changes on every connect and reconnect. A check or license probe that
   * started on another connection saves nothing. Absent on tenants
   * connected before it was recorded.
   */
  connectionId?: string;
  /** Active Intune service plan, from the existing subscribed-SKU inventory. */
  intuneLicensed?: boolean | undefined;
  /**
   * Admin-relevant subscribed SKUs detected from the same
   * `/subscribedSkus` probe that produces `entraTier`. Filtered to
   * the SKUs an admin would actually think about — Microsoft 365
   * Business / Enterprise tiers, EMS, standalone Azure AD Premium.
   * Surfaced in Connections. Absent when the probe has not
   * run yet or returned no relevant SKUs.
   */
  relevantLicenses?: TenantLicense[];
  /**
   * Which Entra app registration this tenant was connected with. Token
   * refresh must reuse the same client id that issued the tokens, so
   * this is pinned per tenant at connect time. Absent on tenants
   * connected before app-identity choice existed; those fall back to
   * the app default.
   */
  appRegistration?: TenantAppRegistration;
  /**
   * Delegated scopes the tenant's tokens carry, qualified with their
   * audience, for example `graph:User.Read.All`. Only scopes a token
   * returned are recorded, never `.default` or the OIDC scopes. Absent
   * means every requestable part scope, for tenants connected before
   * grants were recorded; the next sign-in replaces it. The sample tenant
   * always exposes every service. Read it with `grantedScopeSet`.
   */
  grantedScopes?: string[];
}

/**
 * The Entra application identity used to sign in to a tenant.
 *
 * `kind: "openadminos"` is the published, publisher-verified
 * OpenAdminOS multi-tenant app. `kind: "custom"` is an admin's own
 * registration, for organizations that do not permit third-party
 * multi-tenant service principals.
 *
 * Public clients only: OpenAdminOS uses Authorization Code + PKCE with
 * a loopback redirect, so there is never a client secret. A secret
 * cannot be protected inside a distributed desktop binary.
 */
export interface TenantAppRegistration {
  kind: "openadminos" | "custom";
  clientId: string;
  /**
   * Full MSAL authority. Single-tenant custom registrations need their
   * directory id here; multi-tenant apps use the common authority.
   */
  authority?: string;
  /** Admin-supplied name for a custom registration. Display only. */
  label?: string;
}

/**
 * The company an admin manages: the shell scope. It holds at most one
 * Microsoft 365 tenant, kept as a `TenantRecord`, and later one instance
 * per other vendor service, each as its own key in `connections`. It is
 * created by its first connection and named after it, and it is removed
 * when its last connection is removed. Runs, conversations, cache and
 * drift stay keyed by the tenant id, so they belong to the organization
 * that holds the tenant.
 */
export interface OrganizationRecord {
  /** `org-<tenantId>` for an organization created by a Microsoft 365 connection. */
  id: string;
  /** Admin-visible name. Defaults to the tenant display name; renamable. */
  name: string;
  createdAt: string;
  connections: OrganizationConnections;
}

/**
 * One connection per service vendor. Microsoft 365 is the only one today;
 * a vendor service such as Jamf Pro adds its own optional key.
 */
export interface OrganizationConnections {
  microsoft365?: { tenantId: string };
  /** The Splashtop Open API connection. The token is never part of state. */
  splashtop?: SplashtopConnectionRecord;
  sophos?: SophosConnectionRecord;
  /**
   * Connections of services this version does not know, kept as they were
   * so a connection made by a newer version survives a downgrade.
   */
  [vendorService: string]: unknown;
}

/**
 * What the move to organizations did with existing schedules, shown once
 * on the schedules surfaces until the admin dismisses it.
 */
export interface OrganizationMigrationNotice {
  /** Schedules moved to the organization of the real tenant that was active. */
  assignedCount: number;
  assignedOrganizationId?: string;
  /** Schedules left unassigned and paused because no real tenant was active. */
  unassignedCount: number;
  /** Why schedules were left unassigned. */
  unassignedReason?: "no-active-tenant";
}

/**
 * Application (client) ID of the published OpenAdminOS multi-tenant app
 * registration. A client id is a public identifier, not a secret: it is
 * part of every authorization URL the browser sees.
 */
export const OPENADMINOS_APP_CLIENT_ID = "d1de0a94-f67a-421d-8804-a235955ffd69";

/** Most custom registrations remembered on this device. */
export const SAVED_APP_REGISTRATION_LIMIT = 20;

/**
 * A custom app registration remembered after a successful connect so the
 * connect dialog can offer it again. Public identifiers only; there is
 * never a secret to remember.
 */
export interface SavedAppRegistration {
  clientId: string;
  directoryTenantId?: string;
  label?: string;
  lastUsedAt: string;
  /** Pre-seeded by the IT policy file. A locked one cannot be removed, and sign-in uses only it. */
  managed?: boolean;
}

export interface ConnectTenantOptions {
  /**
   * Custom registration to sign in with. Omit to use the OpenAdminOS
   * app. `directoryTenantId` is required only for single-tenant apps.
   */
  appRegistration?: { clientId: string; directoryTenantId?: string; label?: string };
  /**
   * Service parts selected in the pre-consent review. Required with the
   * OpenAdminOS app; at least one part must be chosen.
   */
  partIds?: string[];
}

/** A subscribed SKU surfaced in the Connections license panel. */
export interface TenantLicense {
  /** Microsoft SKU part number, e.g. `SPE_E5`, `SPB`, `EMSPREMIUM`. */
  skuPartNumber: string;
  /** Human-readable name resolved from the SKU lookup table. */
  displayName: string;
  /** Total seats prepaid for this SKU on the tenant. */
  enabledUnits: number;
  /** Seats assigned to users. May exceed enabledUnits during grace periods. */
  consumedUnits: number;
}

export type RunStepStatus =
  | "pending"
  | "running"
  | "completed"
  | "failed"
  | "skipped"
  | "cancelled";

export interface RunStepThinking {
  text: string;
  model: string;
  streaming: boolean;
}

export interface RunStepRecord {
  id: string;
  runId: string;
  label: string;
  status: RunStepStatus;
  /** A local report needs attention independently of the agent's result. */
  deliveryIssue?: "unconfirmed" | "changed" | "unbound";
  detail?: string;
  startedAt?: string;
  finishedAt?: string;
  thinking?: RunStepThinking;
}

export type RunLogLevel = "debug" | "info" | "warn" | "error";

export interface RunLogRecord {
  id: string;
  runId: string;
  timestamp: string;
  level: RunLogLevel;
  message: string;
  stepId?: string;
  metadata?: Record<string, unknown>;
}

export interface ServerRoleExpectation {
  objectId: string;
  displayName: string;
  allowedResourceActions: string[];
  roleScopeTagIds: string[];
}

export interface ServerRoleReadBack {
  status: "matched" | "different" | "unknown" | "pending";
  checkedAt: string;
  detail: string;
  observed?: ServerRoleExpectation & { assignmentCount: number };
}

export interface ServerAccessSnapshot {
  capturedAt: string;
  action: "wipe";
  scopes: string[];
  settings: Record<string, string>;
  serverIds: string[];
  defenderOnlyIds: string[];
  targetScopes: { targetId: string; scopeTagIds: string[] }[];
  /** Opaque path IDs include source assignments and group memberships, never display labels. */
  paths: { principalId: string; targetId: string; pathId: string; sourceIds: string[]; kind: string; assignmentMode: string; approval: string }[];
  gaps: string[];
}

export interface RbacVerification extends ServerRoleReadBack {
  actionId: string;
  attemptId: string;
  requestId?: string;
  /** Full role IDs from the final read-only preflight. Existing IDs cannot establish creation. */
  inventory?: { capturedAt: string; roleIds: string[]; matchingNameIds: string[] };
  expected?: ServerRoleExpectation;
  /** Latest replacement sign-in used only for a GET check. The run's write binding is immutable. */
  readRebind?: { at: string; connectionId: string };
  closedAt?: string;
  closedByAccountId?: string;
  before?: ServerAccessSnapshot;
  after?: ServerAccessSnapshot;
  access?: {
    status: "incomplete" | "unchanged" | "changed" | "reduced";
    detail: string;
  };
}

/** Observed Entra account state after a reviewed guest cleanup. The apply result remains separate. */
export interface GuestVerification {
  status: "matched" | "different" | "unknown";
  checkedAt: string;
  detail: string;
  checks: Array<{
    actionId: string;
    status: "matched" | "different" | "unknown";
    detail: string;
  }>;
}

export interface RunRecord {
  /** Desktop admission scope for local briefing, incident history and read-back. */
  briefSource?: { homeAccountId: string; connectionId?: string; clientId?: string; mode: "read" | "write" };
  rbacAuditRunId?: string;
  /** Host-observed prompts and unresolved writes, independent of model text. */
  waitingForSignIn?: boolean;
  uncertainWrite?: boolean;
  /** Local acknowledgement of an unresolved outcome. This never changes the result. */
  writeReview?: { reviewedAt: string; homeAccountId: string; username: string };
  /** Local read-back evidence, separate from the apply outcome and agent output. */
  rbacVerification?: RbacVerification;
  guestVerification?: GuestVerification;
  /** Pinned when the hardener queues, rechecked before a write or verification. */
  rbacConnection?: { connectionId?: string; homeAccountId: string; clientId?: string };
  /** Recorded with admission. Only a validated link can be used to navigate or attach evidence. */
  chatSource?: {
    conversationId: string;
    messageId?: string;
    accountId: string;
    connectionId?: string;
    requestId: string;
    fingerprint: string;
    parentRunId?: string;
  };
  /** Idempotency for an undo reviewed in Runs without a surviving Chat link. */
  undoReview?: { requestId: string; fingerprint: string };
  undoOfRunId?: string;
  dryRun?: boolean;
  /** Input settings saved at queue time for a fresh run after a dry run. */
  inputSettings?: Record<string, unknown>;
  runForRealOfRunId?: string;
  retryOfRunId?: string;
  assessmentKey?: string;
  office?: { missionId: string; personaId: string; step: number };
  officeContext?: OfficeTaskContext;
  id: string;
  agentSlug: string;
  /**
   * Set for host-generated system runs. These carry a host-validated
   * plan, are not backed by an installed agent, and apply their
   * graph-write actions in the host after the same typed confirmation
   * gate as agent write plans. "baseline-rollback" plans are built
   * deterministically from drift; "external-proposal" plans arrive
   * through the MCP gateway and can never self-apply.
   */
  origin?: "baseline-rollback" | "external-proposal" | "splashtop-change" | "sophos-change" | "device-control";
  deviceControl?: { sessionId: string; mcpId: "windows" | "macos"; portal: string; clientId?: string; clientName?: string };
  rollback?: {
    baselineId: string;
    requiredScopes: string[];
    /** Drift changes that need manual review and are not in the plan. */
    manualCount: number;
  };
  external?: {
    /** The paired gateway client record; absent on proposals from before per-client pairing. */
    clientId?: string;
    /** The name the admin gave the client at pairing, never one the client sent. */
    clientName: string;
    requiredScopes: string[];
  };
  /**
   * Set for "splashtop-change" runs: a host-built Splashtop plan. It
   * applies through the Splashtop connection of this organization only,
   * after the same typed confirmation gate.
   */
  sophos?: { organizationId: string; connectionId: string; host: string; kind: SophosChangeKind; comment?: string };
  splashtop?: {
    organizationId: string;
    kind: SplashtopChangeKind;
    region: SplashtopRegion;
    /**
     * `connectedAt` of the connection the plan was read through. A plan
     * applies only through that same connection; one prepared before this
     * was recorded is refused.
     */
    connectedAt?: string;
  };
  status: RunStatus;
  queuedAt: string;
  startedAt?: string;
  finishedAt?: string;
  confirmedAt?: string;
  rejectedAt?: string;
  providerId?: ProviderId;
  /** Ollama Cloud or on-device Ollama, recorded at admission to preserve the model destination. */
  ollamaCloud?: boolean;
  /** A reviewed Ollama server outside this device, separate from Ollama Cloud. */
  ollamaOffDevice?: true;
  model?: string;
  trigger?: "manual" | "schedule";
  /**
   * Who started the run. Records written before it existed have none;
   * read them through `runInitiator`.
   */
  initiator?: RunInitiator;
  changeState?: "new" | "changed" | "unchanged";
  /**
   * Best-effort live LLM report text while a run is still executing.
   * Cleared when the terminal summary is written. Providers that only
   * expose final messages may update this once near the end.
   */
  liveSummary?: string;
  summary?: string;
  result?: unknown;
  error?: string;
  errorField?: string;
  steps: RunStepRecord[];
  accessDenial?: GraphAccessDenial;
  /** Model fit rerun on a model on this device: every phase checks again that it runs here before building the model. */
  requireOnDeviceModel?: true;
  /**
   * The run failed because the model on this device could not do it, as the
   * host classified the failure and confirmed, when it failed, that the model
   * ran on this device. Older reasoning-only failures may also show an offer
   * based on the recorded cause or Ollama error message.
   */
  modelFit?: ModelFitIssue;
  /** Model fit rerun: where the provider was reached at admission; every phase is built only for it. */
  providerEndpointBinding?: { endpoint: string | undefined; scope?: "model-fit" | "schedule" };
  /** Machine readable reason for a failed run, such as `context-too-small`. */
  failureReason?: RunFailureReason;
  /**
   * True on a failure classified from its typed error, with or without a
   * Graph denial. Its message is then never read for Graph advice; only
   * records without it, stored by earlier versions, are read from their text.
   */
  graphDenialChecked?: boolean;
  /**
   * A failure classified from its typed error and kept through the app's
   * wrappers (a failed check of the reviewed plan, a sandboxed script's
   * exit), so the failure panel does not read it from the message.
   * "reasoning-without-answer": the model reasoned and wrote no answer.
   */
  failureCause?: "reasoning-without-answer";
  logs: RunLogRecord[];
  plan?: WritePlan;
  /** Host-produced assessment, retained with the reviewed plan in run history. */
  riskAssessment?: WritePlanRiskAssessment;
  tenantId?: string;
  /**
   * Accumulated LLM token usage for this run (summed across all LLM
   * calls). Absent when no LLM step has run yet, or when the provider
   * doesn't report token telemetry.
   */
  tokens?: LlmTokenUsage;
  /** Per-call totals for local forecasts; missing metrics stay unknown. Older runs have null usage. */
  usage?: RunModelUsage | null;
  /** Desktop inference destination at admission, without provider settings or credentials. */
  modelLocation?: Pick<ProviderSummary, "name" | "isLocal" | "remoteMachines" | "machinePoolSelected">;
  /** Where the run executed. Absent means this desktop. */
  executedOn?: RunExecutedOn;
  /**
   * Set by the desktop on a sandbox run it imported, only when the
   * sandbox's audit rows it verified hold the run's finished event.
   * Absent on a sandbox run means it was reported, not verified.
   */
  attestedBy?: RunAttestation;
}

/**
 * How the desktop verified a sandbox run: against the audit chain of the
 * sandbox it paired with, up to a checkpoint signed with that sandbox's
 * device key. It shows what the customer's sandbox attested, not more.
 */
export interface RunAttestation {
  sandboxId: string;
  /** SHA-256 of the sandbox's device key, 52 Crockford base32 characters. */
  pairingKeyFingerprint: string;
  /** The signed checkpoint that covers the run's finished event. */
  checkpointSeq: number;
  /** When the desktop accepted that checkpoint, ISO 8601. */
  verifiedAt: string;
}

/**
 * Where a run executed: this desktop, or a sandbox the customer runs on
 * their own infrastructure with a local model there.
 */
export type RunExecutedOn =
  | { kind: "desktop" }
  | {
      kind: "sandbox";
      sandboxId: string;
      name: string;
      /** The organization the sandbox is configured for; opaque to the runtime. */
      organizationId: string;
      /** Model name as the local model server reports it. */
      model: string;
      /** Model digest, when the local model server reports one. */
      modelDigest?: string;
      /**
       * Set by the desktop when it imports the run: the fingerprint of the
       * device key of the sandbox it paired with. A later import replaces
       * the run only for the same sandbox, organization, tenant and key.
       */
      pairingKeyFingerprint?: string;
    };

/**
 * Who started a run: a person in the app, a schedule, an Agent Team
 * assignment, a write-gateway client, or a baseline rollback.
 */
export type RunInitiator = "person" | "schedule" | "office" | "gateway" | "rollback" | "device-control";

/**
 * The initiator of a run. A record written before runs carried one is
 * read from what it does carry: an Agent Team assignment, a gateway
 * proposal or a rollback by its origin, otherwise by its trigger
 * (manual means a person, schedule means a schedule).
 */
export function runInitiator(
  run: Pick<RunRecord, "initiator" | "trigger" | "origin" | "office">,
): RunInitiator {
  if (run.initiator) return run.initiator;
  if (run.office) return "office";
  if (run.origin === "external-proposal") return "gateway";
  if (run.origin === "device-control") return "device-control";
  if (run.origin === "baseline-rollback") return "rollback";
  return run.trigger === "schedule" ? "schedule" : "person";
}

export interface RunModelUsage extends LlmTokenUsage {
  providerId: ProviderId;
  model?: string;
  calls: number;
  mixedModels: boolean;
}

export const DEFAULT_RUN_HISTORY_RETENTION_KEEP_LAST_RUNS = 500;
export const DEFAULT_RUN_HISTORY_RETENTION_KEEP_DAYS = 180;

export interface RunHistoryRetentionSettings {
  /**
   * When true, run history pruning is disabled completely. The host still
   * returns this setting through IPC so Settings can explain why no records
   * are being removed.
   */
  neverPrune: boolean;
  /**
   * Keep at least this many newest runs. Undefined disables the count rule.
   */
  keepLastRuns?: number;
  /**
   * Keep runs queued within this many days. Undefined disables the age rule.
   */
  keepDays?: number;
  updatedAt?: string;
}

export const DEFAULT_RUN_HISTORY_RETENTION_SETTINGS: RunHistoryRetentionSettings = {
  neverPrune: false,
  keepLastRuns: DEFAULT_RUN_HISTORY_RETENTION_KEEP_LAST_RUNS,
  keepDays: DEFAULT_RUN_HISTORY_RETENTION_KEEP_DAYS,
};

export interface SetRunHistoryRetentionSettingsInput {
  neverPrune: boolean;
  keepLastRuns?: number | null;
  keepDays?: number | null;
}

export type RunHistoryPruneTrigger = "startup" | "scheduler" | "manual";

export interface RunHistoryPruneResult {
  prunedAt: string;
  trigger: RunHistoryPruneTrigger;
  policy: RunHistoryRetentionSettings;
  beforeCount: number;
  afterCount: number;
  eligibleCount: number;
  prunedCount: number;
  protectedCount: number;
  protectedWorkspaceCount: number;
  protectedActiveCount: number;
  protectedAwaitingConfirmationCount: number;
  reason: string;
  oldestPrunedQueuedAt?: string;
  newestPrunedQueuedAt?: string;
}

export const DEFAULT_DRIFT_RETENTION_DAYS = 180;

export interface DriftRetentionSettings {
  /**
   * When true, drift history pruning is disabled completely. Current object
   * state is kept regardless of this flag; this only controls historical
   * snapshot/version rows.
   */
  neverPrune: boolean;
  /**
   * Keep drift snapshot/version history captured within this many days.
   * Undefined is valid only when neverPrune is true.
   */
  keepDays?: number;
  updatedAt?: string;
}

export const DEFAULT_DRIFT_RETENTION_SETTINGS: DriftRetentionSettings = {
  neverPrune: false,
  keepDays: DEFAULT_DRIFT_RETENTION_DAYS,
};

export interface SetDriftRetentionSettingsInput {
  neverPrune: boolean;
  keepDays?: number | null;
}

export type DriftPruneTrigger = "startup" | "scheduler" | "manual";

export interface DriftHistoryPruneResult {
  prunedAt: string;
  trigger: DriftPruneTrigger;
  policy: DriftRetentionSettings;
  snapshotsDeleted: number;
  versionsDeleted: number;
  reason: string;
}

export type AuditLogExportFormat = "json" | "csv";

export interface ExportAuditLogInput {
  /** Save through the native dialog in the main process; omit content from the response. */
  saveToFile?: boolean;
  format: AuditLogExportFormat;
  /** Inclusive ISO timestamp lower bound. */
  from?: string;
  /** Inclusive ISO timestamp upper bound. */
  to?: string;
  /**
   * Only events of runs no person started (schedule, Agent Team, write
   * gateway, rollback). Events that belong to no run are left out.
   */
  notStartedByPerson?: boolean;
}

export interface AuditLogHashChainSummary {
  algorithm: "sha256";
  startHash: string;
  finalHash: string;
}

export interface AuditLogExportResult {
  savedFile?: SaveTextFileResult;
  format: AuditLogExportFormat;
  suggestedName: string;
  mimeType: "application/json" | "text/csv";
  content: string;
  generatedAt: string;
  eventCount: number;
  hashChain: AuditLogHashChainSummary;
  from?: string;
  to?: string;
}

/** Whether the audit log on this device is recording. */
export interface AuditLogStatus {
  /**
   * The last append that failed. It clears only when the audit log next
   * records the app state in full, which the next change to settings or
   * runs does. A Graph write recorded in between does not clear it,
   * because it also marks that run and configuration events may be
   * missing from the log.
   */
  lastFailure?: { failedAt: string; message: string };
  /**
   * Results of Graph writes that were sent but not recorded yet. They are
   * kept on the device and cleared only when an append records them.
   * `unreadableFile` names a file of kept results that cannot be read.
   * `inMemoryOnly` says some of them could not be saved to disk either,
   * so they are lost if the app quits before they are recorded.
   */
  unrecordedResults?: { count: number; unreadableFile?: string; inMemoryOnly?: true };
}

export interface TrustState {
  label: string;
  detail: string;
  isLocal: boolean;
  tenantDisplayName?: string;
}

export type ProviderModelSource =
  | "explicit"
  | "agent-preferred"
  | "user-default"
  | "provider-default"
  | "unavailable";

export interface ResolvedProviderModel {
  model?: string;
  source: ProviderModelSource;
}

/** A disconnect whose cleanup is pending. */
export interface TenantCleanupSummary {
  tenantId: string;
  displayName: string;
  removedAt: string;
  /** Why the last cleanup attempt did not finish. */
  error?: string;
}

export type FirstRunCheckpoint =
  | { step: "model" | "microsoft" }
  | { step: "agent"; organizationId: string; agentId?: string }
  | { step: "review"; organizationId: string; agentId: string }
  | { step: "result"; organizationId: string; agentId: string; runId: string };

/** Human-authored notes stay in local storage and out of run and model payloads. */
export interface IncidentNote {
  runId: string;
  agentSlug: string;
  outcome: string;
  note: string;
  updatedAt: string;
  revision: string;
}

export interface AppState {
  /** Latest eligible run per repeated manual check in the active organization. */
  scheduleSuggestionRunIds?: string[];
  /** Active scope only. Fetch note text separately when the admin opens it. */
  incidentSubjects?: string[];
  /** Enabled schedules assigned to this organization and known to run here. */
  localScheduleIds?: string[];
  /** The active tenant's structured launch receipts only. Status comes from runs. */
  chatRunLinks?: ChatRunLink[];
  /** Sequence assigned by the desktop host before gathering the snapshot. */
  snapshotRevision?: number;
  redaction?: RedactionSettings;
  appVersion: string;
  activeProviderId: ProviderId;
  /**
   * User-picked model override per provider. Renderer-visible mirror of
   * the host's persisted preference; populated for every provider the
   * user has explicitly chosen a model for.
   */
  activeModelByProviderId?: Partial<Record<ProviderId, string>>;
  providers: ProviderSummary[];
  registryAgents: RegistryAgentSummary[];
  /** Local manifests that failed validation, shown as unavailable agents. */
  invalidAgents?: InvalidAgentManifest[];
  /** Permissions and license checks in progress, one per tenant at most. */
  tenantChecks?: TenantCheckProgress[];
  installedAgents: AgentSummary[];
  runs: RunRecord[];
  trust: TrustState;
  tenants: TenantRecord[];
  activeTenantId?: string;
  /**
   * Organizations, one per connected tenant today. The active organization
   * is the one that holds `activeTenantId`; none means "No organization".
   * The host always sends it; renderer code reads it through
   * `resolveOrganizations`, which also covers tenants without a record.
   */
  organizations?: OrganizationRecord[];
  /** The organization that holds the active tenant, when one is active. */
  activeOrganizationId?: string;
  /** Present until the admin dismisses the schedule migration notice. */
  organizationMigration?: OrganizationMigrationNotice;
  /**
   * Disconnected organizations whose cleanup (sign-in removal, local data)
   * has not finished. Cleanup resumes at the next launch or with
   * `retryTenantCleanup`; the same tenant connects again only after it.
   */
  tenantCleanups?: TenantCleanupSummary[];
  /** Custom app registrations remembered on this device, most recently used first. */
  savedAppRegistrations?: SavedAppRegistration[];
  /** ISO timestamp of the last successful registry index refresh. Null until first fetch. */
  lastRegistryRefresh: string | null;
  /** Human-readable error from the most recent registry fetch attempt. Null when clean. */
  registryRefreshError: string | null;
  /** Registry source URL in use (may differ from default if overridden in Settings). */
  registrySource: string;
  /** Whether optional automatic app network requests are enabled. */
  automaticNetworkRequestsEnabled: boolean;
  /** Registry install count preference. Reporting also requires automatic network requests. */
  registryInstallCountsEnabled: boolean;
  schedulerStatus?: SchedulerStatus;
  office?: OfficeState;
  /**
   * Present once after the host selected a ready local provider for a user
   * who never chose one, until the user dismisses it or picks a provider.
   * Hosted providers are never auto-selected.
   */
  providerAutoSelectNotice?: { providerId: ProviderId; providerName: string };
  /**
   * A fresh install has not run the first-launch model scan yet. The scan
   * screen shows before anything else, once.
   */
  firstRunScanPending?: boolean;
  /**
   * The first launch left the model scan for provider setup in Settings, so
   * Connect Microsoft 365 is still to come: it shows once a model is ready
   * and the admin leaves Settings, or on a later launch.
   */
  firstRunMicrosoftStepPending?: boolean;
  firstRunCheckpoint?: FirstRunCheckpoint;
  /** Pilot mode's sample data was removed at this launch; shown once in a one-line notice. */
  sampleDataRemoved?: boolean;
  /** The MCP catalog with local install state. */
  mcpServers?: McpServerSummary[];
  /** Whether Chat offers tools, including MCP tools, to the selected model. */
  chatToolUse?: ChatToolUseStatus;
  deviceControlToolsOffered?: boolean;
  /** The IT policy file in force, when a policy file exists on this device. */
  managedPolicy?: ManagedPolicyStatus;
  /** Nova's settings with defaults and the IT policy applied. */
  novaProfile?: EffectiveNovaProfile;
  novaRegisteredShortcut?: string | null;
  novaCallAssistAvailable?: boolean;
  novaElementPickerRegisteredShortcut?: string | null;
  /** Nova follow-ups waiting to run, on this device. */
  novaFollowUpsPending?: number;
  /** Why Nova's notes and follow-ups are unavailable on this device, when openadminos.db cannot be opened. */
  novaRecordsUnavailable?: string;
  /** Splashtop connections of the organizations on this device. Never holds a token. */
  sophosConnections?: SophosConnectionSummary[];
  splashtopConnections?: SplashtopConnectionSummary[];
}

export type IntuneChatMessageRole = "user" | "assistant" | "tool";
export type IntuneChatMessageStatus =
  | "streaming"
  | "completed"
  | "failed"
  | "cancelled";

export interface IntuneChatConversation {
  id: string;
  title: string;
  /** Local search result only. Never part of the stored chat or its model history. */
  searchMatch?: {
    messageId: string;
    createdAt: string;
    role: IntuneChatMessage["role"];
    excerpt: string;
  };
  /** List-only marker for a chat whose tenant evidence has no verified owner. */
  unverifiedOwner?: boolean;
  createdAt: string;
  updatedAt: string;
  tenantId?: string;
  pinnedAt?: string;
  scopeKind?: "single-tenant" | "multi-tenant";
  tenantScope?: TenantScope;
  multiTenantJobId?: string;
}

export interface GraphCachePageRequest {
  tenantId: string;
  resource: GraphCacheResourceKind;
  offset: number;
  limit: number;
  search?: string;
}

export type GraphCacheDetailRequest = Pick<GraphCachePageRequest, "tenantId" | "resource"> & { id: string };

export type GraphCacheDetail =
  | { status: "ready"; json: string; truncated: boolean }
  | { status: "unreadable" | "missing" };

export interface GraphCachePage {
  offset: number;
  total: number;
  rows: Array<{ id: string; name: string | null; user: string | null }>;
}

export interface IntuneChatSource {
  resource: GraphCacheResourceKind;
  label: string;
  rows: number;
  pages?: number;
  pageLimitReached?: boolean;
  refreshedAt?: string;
  source: "cache" | "live";
  path?: string;
  select?: string[];
  query?: Record<string, string>;
  error?: string;
}

export interface IntuneChatAgentSuggestion {
  agentSlug: string;
  agentName: string;
  reason: string;
  /** Prompt terms that matched this installed agent's name, slug, description, or category. */
  matchedTerms?: string[];
  /** Human-readable routing evidence, such as write intent or category alignment. */
  matchedConcepts?: string[];
  /** Planned Graph cache resources that made this agent relevant to the prompt. */
  matchedResources?: GraphCacheResourceKind[];
  confidence: number;
  mode: AgentMode;
  scopes: string[];
}

export interface ChatDataTable {
  source?: "live" | "cache";
  partial?: boolean;
  resource: GraphCacheResourceKind;
  filters: string;
  totalCount: number;
  columns: string[];
  rows: string[][];
  refreshedAt: string;
}

export interface IntuneChatMessage {
  deviceCheck?: { binding: string; check: DeviceCheck };
  deviceCheckUnsupported?: true;
  /** One-turn result questions can be retried only from a new preview. Never store selected rows here. */
  resultQuestion?: boolean;
  /** Navigation only. A second question requires a new preview and selection. */
  resultRunId?: string;
  /** Model-free briefings and exact-device checks stay out of subsequent model prompts. */
  localBrief?: boolean;
  redaction?: RedactionDisclosure;
  dataTables?: ChatDataTable[];
  id: string;
  conversationId: string;
  role: IntuneChatMessageRole;
  content: string;
  createdAt: string;
  status: IntuneChatMessageStatus;
  providerId?: ProviderId;
  model?: string;
  /** Runtime explanation shown with source details, separate from answer text. */
  engineNotice?: string;
  sources?: IntuneChatSource[];
  toolTrace?: IntuneChatToolTraceEntry[];
  agentSuggestions?: IntuneChatAgentSuggestion[];
  error?: string;
  /** Streamed failure details. The prefix length refers to content, so only
   * one copy of the partial answer is saved. The cause stays in error. */
  failureParts?: {
    kind: "provider" | "web-verification";
    partialLength: number;
    notices: string[];
  };
  /** How the question was classified, which decides whether the tenant is checked. */
  questionKind?: IntuneChatQuestionKind;
  /** What ran for this answer, in order, as the timeline shows it. */
  steps?: IntuneChatStep[];
  /** Targets of the [n] citations in the answer. */
  documentationSources?: IntuneChatDocumentationSource[];
  /** Read-only follow-up questions, at most two. Never sent automatically. */
  followUps?: string[];
  /** The follow-ups that would use tenant data, so a docs answer can say so on its chip. */
  tenantFollowUps?: string[];
  /**
   * The answer rests on tenant data, such as the cached rows the
   * deterministic path puts in the prompt, even when no tenant tool ran.
   */
  tenantContext?: boolean;
  /**
   * The answering prompt held more than the admin's current question,
   * public documentation and MCP results, and the app's instructions:
   * conversation memory, workspace context, cached or Graph data, or
   * tenant tool results. Its follow-ups are the ones code builds, never
   * the model's.
   */
  privatePrompt?: boolean;
  /**
   * The question needs a service that is not connected, so it was not
   * answered and no Graph call was made. The renderer shows the
   * not-connected card from the service registry.
   */
  notConnected?: IntuneChatNotConnected;
  /**
   * The local model could not do this request (SPEC.md, Model fit). Chat
   * offers the configured alternatives; nothing is sent elsewhere until the
   * admin chooses one and accepts.
   */
  modelFit?: ModelFitIssue;
  /**
   * This answer came from a provider the admin chose for this request only,
   * after the local model could not do it. Names the model it replaced.
   */
  switchedFrom?: {
    providerId: ProviderId;
    model?: string;
    reason: ModelFitReason;
    /** Whether the provider that took the request was on this device when it was sent; the answer is labelled from this, not from later settings. */
    toOnDevice?: boolean;
  };
}

/**
 * The local model can be a poor fit if the prompt exceeds its context window,
 * the investigation fails repeatedly, or it spends its whole answer budget on reasoning.
 * It may also answer without checking tenant data, return an invalid tool request,
 * or describe a lookup without finishing it.
 */
export type ModelFitReason = "context-too-small" | "repeated-failure" | "thinking-only" | "no-evidence" | "malformed" | "unfinished";

export interface ModelFitIssue {
  reason: ModelFitReason;
  /** The local provider and model that could not do the request. */
  providerId: ProviderId;
  model?: string;
  /** Tokens the request needed, when the provider or the fit check said. */
  neededTokens?: number;
  /** Tokens the model could take, when known. */
  limitTokens?: number;
  /** The limit is the most the model supports, not the size it was loaded with. */
  limitIsModelMax?: true;
  /** The limit is the size the server tried and could not load, usually for lack of memory. */
  limitIsMemory?: true;
  /**
   * Host-issued and single use: the one request this issue may be run again
   * for, bound to its conversation, organization, question and the active
   * model. Absent when the request cannot be offered again (Nova, a run).
   */
  offerId?: string;
  /** Host deadline in Unix milliseconds, present only on a live offer. */
  offerExpiresAt?: number;
}

/**
 * One request answered by another provider or model than the active one,
 * after the local model could not do it. Never persisted as a setting: the
 * next send uses the active provider again. A hosted provider also needs a
 * fresh `hostedProviderConsent` for it that is not a remembered one.
 */
export interface ChatModelOverride {
  /** The host's offer from the failed answer (`ModelFitIssue.offerId`); used once. */
  offerId: string;
  providerId: ProviderId;
  model?: string;
  /** `getProviderDestination` as the accept step saw it; the host refuses a hosted send to another destination. */
  destination?: string;
}

/**
 * What a tenant or mixed question needs that is not connected.
 * `no-tenant`: no tenant is connected at all. `service-missing` and
 * `part-missing`: the active tenant has not connected the service, or one
 * of its parts.
 */
export interface IntuneChatNotConnected {
  reason: "no-tenant" | "service-missing" | "part-missing";
  /**
   * The service parts the question needs, in registry order. Empty when
   * the question names no part the registry knows; the card then asks for
   * a tenant without preselecting a service.
   */
  partIds: string[];
  /** The tenant the service is missing in. Absent with `no-tenant`. */
  tenantId?: string;
}

/**
 * Docs questions are answered from documentation sources only and never
 * touch the tenant. Tenant and mixed questions need tenant evidence.
 */
export type IntuneChatQuestionKind = "docs" | "tenant" | "mixed";

/** Where a Chat step ran or where its data went. */
export type IntuneChatStepOrigin = "device" | "graph" | "third-party" | "model";

/** One row of the Chat step timeline, streamed live and stored with the answer. */
export interface IntuneChatStep {
  awaitingRunIds?: string[];
  id: string;
  kind: "plan" | "docs-index" | "mcp" | "graph-refresh" | "tool" | "answer";
  title: string;
  detail?: string;
  status: "active" | "completed" | "failed" | "blocked";
  origin: IntuneChatStepOrigin;
  /** Tag text: "On device", "Microsoft Graph", the third-party host or the model provider. */
  originLabel: string;
  /** The exact text an MCP call sent to its host. Absent when nothing was sent. */
  sent?: string;
  startedAt: string;
  durationMs?: number;
}

/** What an [n] citation in an answer points to. */
export interface IntuneChatDocumentationSource {
  citation: number;
  kind: "mcp" | "docs-index";
  title: string;
  /** MCP results: the article URL, the server and its host. */
  url?: string;
  serverName?: string;
  host?: string;
  /** Local index passages: the source file and the index version date. */
  file?: string;
  indexVersion?: string;
  /** The start of the passage the model read under this number, as plain text. */
  excerpt?: string;
}

export type IntuneChatInvestigationToolName =
  | "list_cached_resources"
  | "query_cache"
  | "count_cached"
  | "find_graph_endpoint"
  | "graph_get"
  | "refresh_resource"
  | "query_drift"
  | "resolve_intune_access"
  | "web_search"
  | MicrosoftAdminTool
  | SophosReadTool
  | SplashtopChatToolName
  | McpChatToolName;

/**
 * Chat-facing name of a tool served by an installed MCP server:
 * `mcp__<serverId>__<toolName>`. The tool list comes from the server at
 * connect time; only names the host listed for an enabled server run.
 */
export type McpChatToolName = `mcp__${string}`;

/** How a catalog MCP server authenticates. */
export type McpServerAuth = "none" | "microsoft-sign-in";
export type MicrosoftAdminTool = "microsoft_graph_suggest_queries" | "microsoft_graph_get" | "microsoft_graph_list_properties";

export interface McpServerToolSummary {
  name: string;
  description: string;
  /** Why Chat does not offer this tool, for example an oversized schema. */
  unavailable?: string;
}

/**
 * A catalog MCP server with its install state. Public reference queries
 * go to the server's host. Local entries describe their portal boundary.
 */
interface McpServerSummaryBase {
  id: string;
  name: string;
  publisher: string;
  description: string;
  pitch: string;
  /** Our own line on what Chat uses this server for, also given to the model. */
  useFor: string;
  /** Built into OpenAdminOS: it calls the public API at `host` from this device, with no MCP server in between. */
  builtIn?: true;
  installed: boolean;
  enabled: boolean;
  installedAt?: string;
  lastConnectedAt?: string;
  /** Tools from the last successful live listing. Empty until installed. */
  tools: McpServerToolSummary[];
  /**
   * The tools OpenAdminOS uses from this server, when the catalog limits
   * them. Other tools the server lists are never shown or offered.
   */
  offeredTools?: string[];
  /**
   * Offered tools the server did not list at its last connection. While
   * any is missing, Chat does not use the server.
   */
  missingTools?: string[];
  /** Who runs the server, in one plain sentence, for the install review. */
  operator?: string;
  /** The operator's terms or privacy page, where one exists. */
  policy?: { label: string; url: string };
  /** Further plain statements for the install review, for example that results are community text. */
  notes?: string[];
  /** The owner's logo shown for the listing, for a vendor whose logo ships with OpenAdminOS. */
  logo?: "splashtop";
}

export type McpServerSummary = McpServerSummaryBase & (
  | { kind?: "remote"; url: string; host: string; readOnly: true; auth: McpServerAuth; organization?: { name: string; connected: boolean } }
  | {
      kind: "local";
      url?: never;
      host?: never;
      readOnly: false;
      auth: "portal-sign-in";
      platform: "win32" | "darwin";
      availableOnThisDevice: boolean;
      blockedByIt: boolean;
      portalUnavailableReason?: string;
      desktopUnavailableReason?: string;
      desktopMode?: "off" | "read" | "write";
      surfaces: { portal: "available"; desktop: "available" | "not in this build" };
      portals: { id: string; name: string }[];
      confirmationRules: string[];
      dataDestination: string;
    }
);

/**
 * Whether Chat runs its tool loop for the selected model. MCP tools are
 * offered only when it does.
 */
export interface ChatToolUseStatus {
  available: boolean;
  notice?: string;
}

export interface IntuneChatToolTraceEntry {
  awaitingRunIds?: string[];
  id: string;
  tool: IntuneChatInvestigationToolName;
  params: unknown;
  resultSummary: string;
  webSources?: Array<{ title: string; url: string }>;
  /** Which MCP server answered, and the host the tool query went to. */
  mcpSource?: {
    serverId: string;
    serverName: string;
    host: string;
    tool: string;
    truncated?: boolean;
    /** The host refused the call before sending it because it held tenant data. */
    blocked?: boolean;
    /** Articles or items found in the result, with their links. */
    results?: Array<{ title: string; url?: string }>;
    /** The query reached the host. False when it was refused or failed before sending. */
    sentToHost?: boolean;
    /** The server answered with nothing: no text, or no record that matches its result format. */
    empty?: boolean;
    /** The server answered with an error result, as opposed to not answering. */
    toolError?: boolean;
    /** How many records the result held, given only when OpenAdminOS listed fewer of them. */
    matched?: number;
    /** The result's own counts say the server has more records than it returned, as hasMore: true does. */
    more?: boolean;
  };
  /**
   * Execution-time provenance for a live `graph_get`, so answer sources
   * describe what was actually read instead of inheriting the cache
   * snapshot's row count and refresh time for the same resource.
   */
  graphSource?: {
    path: string;
    query?: Record<string, string>;
    rows: number;
    pagesFetched?: number;
    truncated?: boolean;
    totalCount?: number;
  };
  /**
   * Snapshot provenance captured when a cache tool ran. A later
   * refresh in the same investigation replaces the stored snapshot,
   * so completion-time cache status cannot describe what an earlier
   * `query_cache` actually read.
   */
  cacheSource?: {
    resource: string;
    rows: number;
    refreshedAt?: string;
    pages?: number;
    pageLimitReached?: boolean;
    fromRefresh?: boolean;
    /** Snapshot warning at read time, for example a failed refresh. */
    error?: string;
  };
  durationMs: number;
  createdAt: string;
  completedAt: string;
  error?: string;
}

export interface IntuneChatToolCall {
  id: string;
  conversationId: string;
  messageId?: string;
  type:
    | "graph-cache-refresh"
    | "agent-suggestion"
    | "agent-run"
    | "self-training-suggestion"
    | IntuneChatInvestigationToolName;
  status: "pending" | "completed" | "failed";
  createdAt: string;
  completedAt?: string;
  input?: unknown;
  output?: unknown;
  error?: string;
}

export const GRAPH_CACHE_RESOURCE_KINDS = [
  "managedDevices",
  "entraDevices",
  "users",
  "groups",
  "deviceCompliancePolicies",
  "deviceConfigurations",
  "configurationPolicies",
  "signIns",
  "directoryAudits",
  "intuneAuditEvents",
  "conditionalAccessPolicies",
  "mobileApps",
  "detectedApps",
  "managedAppPolicies",
  "iosManagedAppProtections",
  "androidManagedAppProtections",
  "mobileAppConfigurations",
  "deviceHealthScripts",
  "deviceManagementScripts",
  "windowsAutopilotDevices",
  "autopilotEvents",
  "windowsAutopilotProfiles",
  "deviceEnrollmentConfigurations",
  "windowsQualityUpdateProfiles",
  "windowsFeatureUpdateProfiles",
  "endpointSecurityIntents",
  "groupPolicyConfigurations",
  "assignmentFilters",
  "roleScopeTags",
  "intuneRoleDefinitions",
  "intuneRoleAssignments",
  "operationApprovalPolicies",
  "rbacPimEligible",
  "rbacPimActive",
  "managedDeviceOverview",
  "managedDeviceEncryptionStates",
  "troubleshootingEvents",
  "namedLocations",
  "authenticationMethodsPolicy",
  "authorizationPolicy",
  "crossTenantAccessPolicy",
  "directoryRoles",
  "administrativeUnits",
  "applications",
  "servicePrincipals",
  "domains",
  "securityAlerts",
  "securityIncidents",
  "secureScores",
  "secureScoreControlProfiles",
] as const;

export type GraphCacheResourceKind = (typeof GRAPH_CACHE_RESOURCE_KINDS)[number];

/**
 * Log resources are collected as a recent window instead of every retained
 * row: the last GRAPH_CACHE_LOG_WINDOW_DAYS days, newest first, at most
 * GRAPH_CACHE_LOG_ROW_LIMIT rows. A large tenant (a school, for example)
 * retains millions of sign-ins, which no refresh can collect within the
 * reporting API throttle (five requests per ten seconds per app and tenant)
 * or the refresh memory budget. A window that reaches the row limit is
 * reported as capped, never as a failure.
 */
export const GRAPH_CACHE_LOG_WINDOW_DAYS = 7;
export const GRAPH_CACHE_LOG_ROW_LIMIT = 10_000;
export const GRAPH_CACHE_LOG_RESOURCES: ReadonlySet<GraphCacheResourceKind> = new Set<GraphCacheResourceKind>([
  "signIns",
  "directoryAudits",
  "intuneAuditEvents",
]);

export function isGraphCacheLogResource(resource: string): boolean {
  return GRAPH_CACHE_LOG_RESOURCES.has(resource as GraphCacheResourceKind);
}

export interface GraphCacheResourceStatus {
  resource: GraphCacheResourceKind;
  label: string;
  rows: number;
  pages?: number;
  pageLimitReached?: boolean;
  refreshedAt?: string;
  scopeSet: string[];
  /** The service part this resource needs that the tenant has not granted. */
  notGrantedService?: NotGrantedService;
  lastError?: string;
  accessDenial?: GraphAccessDenial;
  /**
   * Total this resource holds in the tenant, as reported by Graph via
   * `$count`. Can exceed `rows`, which is capped by the cache page
   * limit, and is what a "how many" question must be answered from.
   */
  tenantTotal?: number;
}

export interface GraphCacheStatus {
  tenantId?: string;
  resources: GraphCacheResourceStatus[];
  schedule?: GraphCacheRefreshScheduleSettings;
  preload?: GraphCachePreloadJob;
}

export type DriftTimelineChangeKind = "added" | "removed" | "modified" | "baseline";

export interface DriftAttribution {
  status: "matched" | "unknown";
  reason?: "audit-cache-stale";
  actor?: {
    userPrincipalName?: string;
    appDisplayName?: string;
    actorType?: string;
  };
  activity?: string;
  activityDateTime?: string;
  source?: "intuneAudit" | "directoryAudit";
  alsoMatched?: number;
}

export interface DriftFieldChange {
  path: string;
  kind: "added" | "removed" | "changed";
  before?: unknown;
  after?: unknown;
}

export interface DriftTimelineInput {
  tenantId: string;
  from?: string;
  to?: string;
  resources?: GraphCacheResourceKind[];
  query?: string;
  limit?: number;
}

export interface DriftTimelineEntry {
  id: string;
  snapshotId: string;
  capturedAt: string;
  resource: GraphCacheResourceKind;
  resourceLabel: string;
  changeKind: DriftTimelineChangeKind;
  fieldChangeCount: number;
  timestampOnly: boolean;
  graphId?: string;
  displayName?: string;
  rowCount?: number;
  attribution?: DriftAttribution;
}

export interface DriftTimelineResult {
  tenantId: string;
  entries: DriftTimelineEntry[];
  hasMore: boolean;
  limit: number;
  historyTruncated?: boolean;
  /** Resources left out because their service part is not granted now. */
  omittedResources?: DriftOmittedResource[];
}

/**
 * A tracked resource that a drift view left out because the service part
 * it needs is not granted now. Its earlier snapshots stay on the device
 * but are historical: they are no longer refreshed, so they are never
 * shown or compared as current configuration.
 */
export interface DriftOmittedResource {
  resource: GraphCacheResourceKind;
  resourceLabel: string;
  notGrantedService: NotGrantedService;
  /** Cross-tenant compare only: the tenant that lacks the grant. */
  tenantId?: string;
}

export interface DriftEntryDetailInput {
  tenantId: string;
  snapshotId: string;
  resource: GraphCacheResourceKind;
  graphId: string;
}

export interface DriftEntryDetail {
  /**
   * Set when the resource's service part is not granted now: the detail
   * comes from historical snapshots that are no longer refreshed.
   */
  notGrantedService?: NotGrantedService;
  changes: DriftFieldChange[];
  summary: string;
  before?: unknown;
  after?: unknown;
  truncated?: boolean;
  attribution?: DriftAttribution;
}

export interface DriftObjectHistoryInput {
  tenantId: string;
  resource: GraphCacheResourceKind;
  graphId: string;
  limit?: number;
}

export interface DriftObjectHistoryEntry {
  version: number;
  snapshotId: string;
  capturedAt: string;
  contentHash: string;
  displayName?: string;
  removedSnapshotId?: string;
  removedAt?: string;
}

export interface DriftObjectHistoryResult {
  tenantId: string;
  resource: GraphCacheResourceKind;
  graphId: string;
  versions: DriftObjectHistoryEntry[];
}

export interface DriftResourceStatus {
  resource: GraphCacheResourceKind;
  resourceLabel: string;
  baselineCaptured: boolean;
  baselineCapturedAt?: string;
  lastSnapshotAt?: string;
  snapshotCount: number;
  totalTrackedVersions: number;
  currentObjectCount: number;
  pageLimitReached?: boolean;
  /** Set when the service part this resource needs is not granted. */
  notGrantedService?: NotGrantedService;
}

export interface DriftStatus {
  tenantId: string;
  resources: DriftResourceStatus[];
}

// ─── Named drift baselines (v0.5) ────────────────────────────────────────
//
// A baseline pins the exact live object versions (per resource, graph id,
// version, and content hash) at creation time. Baseline drift is the set
// difference between those pins and the latest live versions, so it
// survives snapshot retention pruning: pinned versions are never pruned
// while their baseline is active.

export type DriftBaselineStatus = "active" | "retired";

export interface DriftBaseline {
  id: string;
  tenantId: string;
  name: string;
  status: DriftBaselineStatus;
  createdAt: string;
  retiredAt?: string;
  pinnedObjectCount: number;
  resources: GraphCacheResourceKind[];
}

export interface CreateDriftBaselineInput {
  tenantId: string;
  name: string;
}

export interface RenameDriftBaselineInput {
  tenantId: string;
  baselineId: string;
  name: string;
}

export interface RetireDriftBaselineInput {
  tenantId: string;
  baselineId: string;
}

export interface ListDriftBaselinesInput {
  tenantId: string;
}

export interface DriftBaselineResourceDrift {
  resource: GraphCacheResourceKind;
  resourceLabel: string;
  added: number;
  removed: number;
  modified: number;
}

export interface DriftBaselineDriftEntry {
  resource: GraphCacheResourceKind;
  resourceLabel: string;
  graphId: string;
  displayName?: string;
  changeKind: "added" | "removed" | "modified";
  fieldChangeCount: number;
  changes: DriftFieldChange[];
  truncated?: boolean;
}

export interface DriftBaselineDriftInput {
  tenantId: string;
  baselineId?: string;
  resources?: GraphCacheResourceKind[];
  limit?: number;
}

export interface DriftBaselineDriftResult {
  tenantId: string;
  baseline: DriftBaseline;
  evaluatedAt: string;
  resources: DriftBaselineResourceDrift[];
  entries: DriftBaselineDriftEntry[];
  hasMore: boolean;
  limit: number;
  /** Resources left out because their service part is not granted now. */
  omittedResources?: DriftOmittedResource[];
}

// ─── Point-in-time compare (v0.5) ────────────────────────────────────────
//
// Compares the tracked-configuration state at two moments, reconstructed
// from retained drift version intervals. Entries and per-resource counts
// share the baseline-drift shapes.

export type DriftCompareEntry = DriftBaselineDriftEntry;
export type DriftCompareResourceCounts = DriftBaselineResourceDrift;

export interface DriftTimeCompareInput {
  tenantId: string;
  from: string;
  to: string;
  resources?: GraphCacheResourceKind[];
  limit?: number;
}

export interface DriftTimeCompareResult {
  tenantId: string;
  from: string;
  to: string;
  evaluatedAt: string;
  resources: DriftCompareResourceCounts[];
  entries: DriftCompareEntry[];
  hasMore: boolean;
  limit: number;
  /**
   * True when `from` predates the oldest retained drift snapshot for at
   * least one compared resource, so the "before" side may be partial.
   */
  retentionLimited?: boolean;
  /** Resources left out because their service part is not granted now. */
  omittedResources?: DriftOmittedResource[];
}

// ─── Baseline export bundles (v0.5) ──────────────────────────────────────
//
// A baseline export is a portable, local JSON copy of a baseline's pinned
// configuration with tenant-specific fields stripped, so it can be
// compared against another tenant (the MSP golden-tenant workflow). No
// third-party baseline content is ever bundled with the app.

export interface DriftBaselineExportObject {
  displayName?: string;
  body: Record<string, unknown>;
}

export interface DriftBaselineExportBundle {
  format: "openadminos-baseline-export";
  version: 1;
  exportedAt: string;
  sourceTenantName: string;
  baselineName: string;
  resources: Array<{
    resource: GraphCacheResourceKind;
    objects: DriftBaselineExportObject[];
  }>;
}

export interface ExportDriftBaselineInput {
  tenantId: string;
  baselineId?: string;
}

export interface ExportDriftBaselineResult {
  canceled: boolean;
  filePath?: string;
  objectCount?: number;
}

export interface DriftBundleCompareInput {
  tenantId: string;
  bundle: DriftBaselineExportBundle;
  resources?: GraphCacheResourceKind[];
  limit?: number;
  includeAssignments?: boolean;
}

export interface DriftBundleCompareResult {
  tenantId: string;
  baselineName: string;
  sourceTenantName: string;
  evaluatedAt: string;
  includeAssignments: boolean;
  tenantHasData: boolean;
  resources: DriftTenantCompareResourceCounts[];
  entries: DriftTenantCompareEntry[];
  hasMore: boolean;
  limit: number;
  /** Resources left out because their service part is not granted now. */
  omittedResources?: DriftOmittedResource[];
}

// ─── Documentation retrieval (v0.5) ──────────────────────────────────────

export interface RetrievalStatus {
  available: boolean;
  /** Installed index version, e.g. "2026-08-26". */
  version?: string;
  /** Newer version available from the published manifest, when known. */
  updateAvailable?: string;
  builtAt?: string;
  chunkCount?: number;
  embeddingModel?: string;
  dim?: number;
  reason?: string;
  /** Whether the local Ollama answered at all. */
  ollamaReachable?: boolean;
  /**
   * Whether the embedding model the index needs is present in Ollama.
   * The index alone cannot ground answers without it.
   */
  embeddingModelInstalled?: boolean;
  /** Why the model check or latest background download failed, with the recovery. */
  embeddingModelError?: string;
}

// ─── MCP write-gateway (v0.5) ────────────────────────────────────────────

export interface GatewayPublicStatus {
  enabled: boolean;
  running: boolean;
  port: number;
  listeningPort?: number;
  boundTenantId?: string;
  clients: GatewayClientSummary[];
}

/**
 * A paired gateway client. Each has its own token, shown once at
 * pairing; the app keeps only its SHA-256 hash.
 */
export interface GatewayClientSummary {
  deviceControl: boolean;
  id: string;
  /** Given or accepted by the admin at pairing. */
  name: string;
  createdAt: string;
  /**
   * Recorded before per-client tokens, from the name the client sent.
   * It has no token of its own and must be paired again.
   */
  needsPairing?: true;
}

// ─── Fleet drift status (v0.5) ───────────────────────────────────────────

export interface FleetTenantDriftStatus {
  tenantId: string;
  tenantName: string;
  /** Absent when the tenant has no active baseline. */
  baseline?: { id: string; name: string; createdAt: string };
  /** Absent when drift could not be evaluated (no baseline or no data). */
  drift?: { added: number; removed: number; modified: number; evaluatedAt: string };
  lastCaptureAt?: string;
  trackedObjectCount: number;
  /** Resources left out of the counts because their service part is not granted now. */
  omittedResources?: DriftOmittedResource[];
}

export interface FleetDriftStatusInput {
  /** Optional tenant group filter; all connected tenants otherwise. */
  groupId?: string;
}

export interface FleetDriftStatusResult {
  tenants: FleetTenantDriftStatus[];
  evaluatedAt: string;
}

export interface StartBaselineRollbackInput {
  tenantId: string;
  baselineId?: string;
  /** Optional subset; when set, only these objects roll back. */
  selections?: Array<{ resource: GraphCacheResourceKind; graphId: string }>;
}

// ─── Cross-tenant compare (v0.5) ─────────────────────────────────────────
//
// Graph object ids are tenant-specific, so objects match across tenants
// by unique display name (or structurally, when a resource has exactly
// one object per tenant, which covers the policy singletons). Names that
// appear more than once inside a tenant are counted as ambiguous and
// never guess-matched. Tenant-specific fields (ids, timestamps, scope
// tags, and by default assignments) are excluded from the equality diff.

export interface DriftTenantCompareInput {
  tenantIdA: string;
  tenantIdB: string;
  resources?: GraphCacheResourceKind[];
  limit?: number;
  includeAssignments?: boolean;
}

export interface DriftTenantCompareResourceCounts {
  resource: GraphCacheResourceKind;
  resourceLabel: string;
  matchedSame: number;
  different: number;
  onlyInA: number;
  onlyInB: number;
  ambiguous: number;
}

export interface DriftTenantCompareEntry {
  resource: GraphCacheResourceKind;
  resourceLabel: string;
  displayName: string;
  bucket: "different" | "only-in-a" | "only-in-b";
  fieldChangeCount: number;
  changes: DriftFieldChange[];
  truncated?: boolean;
}

export interface DriftTenantCompareResult {
  tenantIdA: string;
  tenantIdB: string;
  evaluatedAt: string;
  includeAssignments: boolean;
  tenantAHasData: boolean;
  tenantBHasData: boolean;
  resources: DriftTenantCompareResourceCounts[];
  entries: DriftTenantCompareEntry[];
  hasMore: boolean;
  limit: number;
  /** Resources left out because either tenant lacks their service part now. */
  omittedResources?: DriftOmittedResource[];
}

export interface RefreshGraphCacheOptions {
  resources?: GraphCacheResourceKind[];
  tenantId?: string;
}

export interface NovaActivity {
  kind: "cache" | "graph" | "web" | "reasoning" | "answer" | "action";
  status: "running" | "completed" | "failed";
  message: string;
}

export interface NovaConversationTurn {
  role: "user" | "assistant";
  text: string;
  source?: "screen";
}

/**
 * What a Nova card asks the admin to confirm: a connector send, an agent
 * run, a change to Nova's own settings, a note to remember, or a one-time
 * follow-up question. Nothing happens until the click; voice never
 * confirms.
 */
export type NovaActionKind = "send" | "run" | "profile" | "remember" | "follow-up";

export interface NovaActionPreview {
  id: string; kind: NovaActionKind; title: string; target: string; body: string;
  deliveryNote?: string;
  /** A settings change: the value it replaces, shown beside the new one. */
  previousBody?: string;
}

/** A page Nova points to in its answer, opened only when the admin clicks it. */
export interface NovaAnswerLink {
  label: string;
  route: string;
}

export const NOVA_SCREEN_TEXT_BYTES = 1400;
export const NOVA_SCREEN_QUESTION_BYTES = 600;

export type NovaCallState =
  | "idle" | "starting" | "waiting-audio" | "capturing" | "reconnecting" | "permission"
  | "stopping" | "stop-uncertain"
  | "failed" | "stopped" | "no-speech" | "time-limit" | "context-changed" | "speech-error";

export interface NovaCallView {
  state: NovaCallState;
  canSuggest: boolean;
  suggesting: boolean;
  answer?: string;
  speechSkipped?: boolean;
}

export interface NovaCallUpdate extends NovaCallView { revision: number }

export type NovaCallRequest =
  | { action: "status" | "stop" | "suggest" | "settings" }
  | { action: "start"; confirmed: boolean };

export type NovaScreenRequest =
  | { action: "capture" }
  | { action: "discard"; id: string }
  | { action: "settings" }
  | { action: "send"; id: string; question: string; text: string; consent: boolean };

export type NovaScreenContextSource = "selection" | "accessibility" | "ocr";

export interface NovaScreenElementContext {
  contextSource: NovaScreenContextSource;
  appName: string;
  appIcon?: string;
}

export type NovaScreenResponse =
  | { status: "cancelled" | "permission" }
  | { status: "answered"; text: string }
  | { status: "preview"; id: string; thumbnail: string; text: string; destination: string; consentProvider?: string; emptyOcr?: boolean; element?: NovaScreenElementContext };
export interface NovaLocalVoicePreferences {
  interaction: "hands-free" | "hold-to-talk";
  silenceMs: number;
  idleSeconds: number;
  showTimings: boolean;
}

export interface NovaSpeechStatus {
  preferences?: NovaLocalVoicePreferences;
  source: "builtin" | "servers";
  /** TinyASR ships with the app. Whisper Turbo is an optional download. */
  model: "tinyasr" | "turbo";
  /** A language code of a pack, or "auto" to detect it for each recording. */
  language: string;
  /** Opt in to fetching a missing TinyASR pack for a confidently detected language. */
  autoDownloadLanguages: boolean;
  gpuAccelerated: boolean;
  /** The selected recognizer is part of this build. */
  available: boolean;
  /** Speech recognition can start. Spoken answers do not depend on it. */
  ready: boolean;
  voice: NovaSpeechDownload;
  turbo: NovaSpeechDownload;
  packs: NovaSpeechPack[];
  /** Size of the Whisper Small model that earlier releases downloaded. */
  unusedBytes: number;
  download?: { item: string; receivedBytes: number; totalBytes: number };
  failure?: { item: string; message: string };
}

export interface NovaSpeechDownload {
  installed: boolean;
  bytes: number;
  repairNeeded: boolean;
}

export interface NovaSpeechPack {
  id: string;
  languages: string[];
  bytes: number;
  bundled: boolean;
  installed: boolean;
}

/** Turn a recording into text on this device. Nothing is stored or sent. */
export interface DictationResult {
  text: string;
}

export type NovaRequest =
  | { action: "speech-status" }
  | { action: "speech-preferences"; preferences: NovaLocalVoicePreferences }
  | { action: "vad"; sessionId: string; frames: Float32Array[] }
  | { action: "speech-install"; item: string }
  | { action: "speech-remove"; item: string }
  | { action: "speech-cancel" }
  | { action: "speech-configure"; source: NovaSpeechStatus["source"]; model: NovaSpeechStatus["model"]; language?: string; autoDownloadLanguages?: boolean }
  | { action: "check"; mode: "openai" | "local"; connectivity?: boolean }
  | { action: "status" }
  | { action: "stop" }
  | { action: "interrupt"; sessionId: string }
  | { action: "decide-action"; sessionId: string; actionId: string; approved: boolean }
  | { action: "configure"; apiKey: string | null }
  | {
      action: "start";
      mode: "openai" | "local";
      tenantId?: string | undefined;
      consent: boolean;
      name?: string;
      sdp?: string;
    }
  | { action: "answer"; sessionId: string; text: string; history?: NovaConversationTurn[] }
  | { action: "speak"; sessionId: string; text: string; languageHint?: string }
  | { action: "transcribe"; sessionId: string; audio: number[] };
export interface NovaResponse {
  screenQuestion?: string;
  speech?: NovaSpeechStatus;
  speechProbabilities?: number[];
  /** No voice is downloaded, so the window speaks this English answer itself. */
  systemVoice?: boolean;
  /** Full local result for visual review; never sent to the speech model automatically. */
  displayText?: string;
  pendingAction?: NovaActionPreview;
  /** Pages the answer refers to, offered as links; never opened automatically. */
  links?: NovaAnswerLink[];
  /** A failed answer, with the session still valid for the next question. */
  answerError?: string;
  route?: string;
  hasKey?: boolean;
  sessionId?: string;
  sdp?: string;
  text?: string;
  audio?: number[];
  speechLanguage?: string;
  conversationId?: string;
  /** Something the admin should know about this session, for example that notes could not be read. */
  notice?: string;
}

export type NovaVoiceMode = "local" | "openai";
/** Nova abilities the admin can turn off. Connector sends are set per connector. */
export type NovaCapabilityName = "webSearch" | "startAgents" | "navigation" | "screenQuestions";
/** How a profile change was made; "disconnect" when Disconnect removed an organization's instructions. */
export type NovaProfileChangeVia = "settings" | "nova-proposal" | "revert" | "migration" | "disconnect";

/** A named read-only question Nova runs on request. */
export interface NovaShortcut {
  id: string;
  name: string;
  prompt: string;
  createdAt: string;
  updatedAt?: string;
}

/** One saved version of the standing instructions or of an organization's addendum. */
export interface NovaInstructionRevision {
  id: string;
  at: string;
  scope: "user" | "organization";
  organizationId?: string;
  text: string;
  via: NovaProfileChangeVia;
}

/** Nova's settings on this device, kept in main-process state. Absent fields use the defaults. */
export interface NovaProfile {
  callAssist?: boolean;
  globalShortcut?: string | null;
  elementPickerShortcut?: string | null;
  voiceMode?: NovaVoiceMode;
  greetingName?: string;
  /** Standing instructions, reference data for Nova that cannot override its fixed rules. */
  instructions?: string;
  /** Addendum per organization id. */
  addenda?: Record<string, string>;
  capabilities?: Partial<Record<NovaCapabilityName, boolean>>;
  /** The admin's choice per connector id; a connector not listed may send. */
  connectorSends?: Record<string, boolean>;
  shortcuts?: NovaShortcut[];
  revisions?: NovaInstructionRevision[];
  memoryPaused?: boolean;
  /** The voice mode and greeting name were moved from the renderer's local storage. */
  migratedFromLocalStorage?: boolean;
  /** How the latest change was made, for the configuration audit. */
  lastChange?: { id: string; via: NovaProfileChangeVia };
}

/** The profile with defaults and the IT policy applied, as Nova and Settings use it. */
export interface EffectiveNovaProfile {
  callAssist?: boolean;
  globalShortcut?: string | null;
  elementPickerShortcut?: string | null;
  /** Undefined when the IT policy allows no voice mode. */
  voiceMode?: NovaVoiceMode;
  allowedVoiceModes: NovaVoiceMode[];
  greetingName: string;
  instructions: string;
  instructionsSource: "user" | "policy" | "none";
  /** The active organization, whose addendum is shown. */
  organizationId?: string;
  addendum: string;
  capabilities: Record<NovaCapabilityName, boolean>;
  connectorSends: Record<string, boolean>;
  /**
   * Whether Nova may send through each messaging connector, as an action is
   * checked, with the IT policy applied, and whether the policy sets it.
   */
  connectorSendStates?: Record<string, { allowed: boolean; locked: boolean }>;
  /** What the IT policy sets for connector sends, when it sets anything. */
  connectorSendsPolicy?: boolean | string[];
  memoryEnabled: boolean;
  memoryPaused: boolean;
  shortcuts: NovaShortcut[];
  locked: {
    voiceMode: boolean;
    instructions: boolean;
    capabilities: Record<NovaCapabilityName, boolean>;
    connectorSends: boolean;
    memory: boolean;
  };
}

export interface NovaProfileView {
  effective: EffectiveNovaProfile;
  /** Newest first: the user's instructions and the active organization's addendum. */
  revisions: NovaInstructionRevision[];
  migratedFromLocalStorage: boolean;
}

export interface NovaProfilePatch {
  callAssist?: boolean;
  globalShortcut?: string | null;
  elementPickerShortcut?: string | null;
  voiceMode?: NovaVoiceMode;
  greetingName?: string;
  instructions?: string;
  addendum?: { organizationId: string; text: string };
  capabilities?: Partial<Record<NovaCapabilityName, boolean>>;
  connectorSends?: Record<string, boolean>;
  saveShortcut?: { id?: string; name: string; prompt: string };
  deleteShortcut?: string;
  memoryPaused?: boolean;
}

/** Who put a note into words: the admin, or Nova from the conversation. */
export type NovaNoteSource = "user-said" | "nova-proposed";
/** A proposed note waits for review and never reaches a prompt; confirmed and edited ones do. */
export type NovaNoteReviewState = "proposed" | "confirmed" | "edited";

/** A fact Nova keeps for one organization, kept in openadminos.db on this device. */
export interface NovaNote {
  id: string;
  tenantId: string;
  organizationId?: string;
  text: string;
  reviewState: NovaNoteReviewState;
  source: NovaNoteSource;
  /** Where it came from: the Nova session, its Chat conversation and the turn. */
  sessionId?: string;
  conversationId?: string;
  turnId?: string;
  createdAt: string;
  reviewedAt?: string;
  /** A proposed note expires unless it is confirmed first. */
  expiresAt?: string;
}

export type NovaFollowUpStatus =
  | "pending"
  | "running"
  | "completed"
  | "cancelled"
  | "skipped-organization"
  | "skipped-provider"
  | "missed"
  | "failed";

/** A one-time read-only question Nova asks again later, in the organization it was set in. */
export interface NovaFollowUp {
  id: string;
  tenantId: string;
  organizationId?: string;
  question: string;
  providerId: ProviderId;
  model?: string;
  dueAt: string;
  status: NovaFollowUpStatus;
  createdAt: string;
  finishedAt?: string;
  /** The Chat conversation that holds the answer. */
  conversationId?: string;
  /** Why it did not run or did not finish. */
  reason?: string;
  /** Whether its provider ran on this device when it was set. It runs only where it ran then. */
  providerLocal?: boolean;
  /** The Ollama or LM Studio endpoint when it was set. */
  providerEndpoint?: string;
  /** When the admin consented, with the click, to a hosted provider for it. */
  consentAcknowledgedAt?: string;
}

/** Nova's notes and follow-ups of the active organization, as Settings shows them. */
export interface NovaRecordsView {
  tenantId?: string;
  organizationId?: string;
  notes: NovaNote[];
  followUps: NovaFollowUp[];
}

export type NovaRecordsRequest =
  | { action: "list" }
  | { action: "note-confirm"; id: string }
  | { action: "note-edit"; id: string; text: string }
  | { action: "note-forget"; id: string }
  | { action: "follow-up-cancel"; id: string };

export type NovaProfileRequest =
  | { action: "get" }
  | { action: "save"; patch: NovaProfilePatch }
  | { action: "revert"; revisionId: string }
  | { action: "migrate"; voiceMode?: NovaVoiceMode; greetingName?: string };

export interface GraphCachePreloadJob {
  tenantId: string;
  status: "running" | "complete" | "incomplete" | "cancelled";
  total: number;
  completed: number;
  active: string[];
  results: GraphCacheRefreshResourceResult[];
  error?: string;
}

export interface GraphCacheRefreshResourceResult {
  resource: GraphCacheResourceKind;
  label: string;
  rows: number;
  pages?: number;
  pageLimitReached?: boolean;
  refreshedAt?: string;
  ok: boolean;
  error?: string;
  accessDenial?: GraphAccessDenial;
  /**
   * Set when the refresh did not call Graph because the service this
   * resource belongs to is not connected. A skipped resource is not a
   * failure; `notGrantedService` names what to add.
   */
  skipped?: "not-connected";
  notGrantedService?: NotGrantedService;
}

export interface GraphCacheRefreshResult {
  tenantId: string;
  startedAt: string;
  finishedAt: string;
  resources: GraphCacheRefreshResourceResult[];
}

export interface GraphCacheRefreshScheduleSettings {
  enabled: boolean;
  intervalMinutes: number;
  updatedAt?: string;
  lastRunAt?: string;
  lastSuccessAt?: string;
  lastError?: string;
  nextRunAt?: string;
}

export interface SetGraphCacheRefreshScheduleInput {
  tenantId?: string;
  enabled: boolean;
  intervalMinutes?: number;
}

/** What the Reset OpenAdminOS dialog shows before anything is removed. */
export interface LocalResetInfo {
  /** The data folder the reset empties. */
  dataFolder: string;
  /** Installed builds also remove the Keychain item, caches and the scheduler; development builds do not. */
  packaged: boolean;
  platform: "macos" | "windows" | "linux";
  /** An IT policy file sits in the data folder and stays. */
  policyFilePresent: boolean;
}

/** One item a reset could not remove, with the reason in plain words. */
export interface LocalResetProblem {
  item: string;
  reason: string;
}

/**
 * The outcome of the wipe at launch. `incomplete` means some of the data
 * folder is still there: the app does not open until the reset finishes.
 */
export interface LocalResetReport {
  status: "completed" | "incomplete";
  requestedAt?: string;
  finishedAt: string;
  dataFolder: string;
  /** Data folder entries that are still there. */
  failed: LocalResetProblem[];
  /** Items outside the data folder that could not be removed. Reported once and not retried. */
  warnings: LocalResetProblem[];
}

export interface LocalDataSummary {
  sqliteBytes: number;
  chatConversationCount: number;
  chatMessageCount: number;
  chatToolCallCount: number;
  graphRowCount: number;
  graphCacheStatusCount: number;
  learningEventCount: number;
  selfTrainingSuggestionCount: number;
  activeTenantId?: string;
  activeTenantGraphRowCount?: number;
  activeTenantCacheResources?: GraphCacheResourceStatus[];
  runHistoryCount?: number;
  runHistoryRetention?: RunHistoryRetentionSettings;
  lastRunHistoryPrune?: RunHistoryPruneResult;
  driftRetention?: DriftRetentionSettings;
  lastDriftHistoryPrune?: DriftHistoryPruneResult;
}

/**
 * A fresh acknowledgement for one hosted-provider Chat send. It is bound
 * either to the active tenant (`tenantId`) or to a send with no tenant
 * connected (`noTenant`), and always to the provider and, when named, the
 * model. The host refuses a no-tenant acknowledgement for any send that
 * includes tenant context.
 */
export type HostedOllamaDestination = "ollama-cloud" | "ollama-endpoint";

export type HostedProviderChatConsent =
  | {
      tenantId: string;
      noTenant?: undefined;
      providerId: ProviderId;
      /** Whether Ollama sends through its configured server or uses ollama.com. */
      ollamaDestination?: HostedOllamaDestination;
      /** The model the admin confirmed. When present, the host refuses a send that would use another model. */
      model?: string;
      acknowledgedAt: string;
      remember?: boolean;
      workspaceContext?: HostedProviderWorkspaceContextConsent;
      runEvidence?: RunEvidenceSelection;
      runEvidenceOfferId?: string;
      /** The model fit offer this acknowledgement accepts; an override needs it (ChatModelOverride). */
      modelFitOfferId?: string;
    }
  | {
      tenantId?: undefined;
      /** The question, the conversation and reference results leave the device; no tenant data does. */
      noTenant: true;
      providerId: ProviderId;
      /** Whether Ollama sends through its configured server or uses ollama.com. */
      ollamaDestination?: HostedOllamaDestination;
      /** A no-tenant decision is remembered per provider and model, so the host always checks the model. */
      model?: string;
      acknowledgedAt: string;
      remember?: boolean;
      workspaceContext?: undefined;
      /** The model fit offer this acknowledgement accepts; an override needs it (ChatModelOverride). */
      modelFitOfferId?: string;
    };

export type TenantScope =
  | { kind: "active" }
  | { kind: "selected"; tenantIds: string[]; groupIds?: string[] }
  | { kind: "all"; groupIds?: string[] };

export type TenantReadinessStatus =
  | "ready"
  | "expired"
  | "missing-scopes"
  | "stale"
  | "throttled"
  | "skipped"
  | "failed";

export interface TenantGroup {
  id: string;
  name: string;
  tenantIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface SavedMultiTenantQuery {
  id: string;
  title: string;
  prompt: string;
  resourceHints: GraphCacheResourceKind[];
  defaultScope?: TenantScope;
  order: number;
  createdAt: string;
  updatedAt: string;
}

export interface TenantScopePreflightTenant {
  tenantId: string;
  tenantName: string;
  username?: string;
  status: TenantReadinessStatus;
  selected: boolean;
  cacheFreshness?: string;
  staleResources: GraphCacheResourceKind[];
  missingScopes: string[];
  warnings: string[];
  recovery: string;
  accessDenials?: GraphAccessDenial[];
}

export interface TenantScopePreflight {
  id: string;
  prompt: string;
  tenantScope: TenantScope;
  resolvedTenantIds: string[];
  resolvedGroups: TenantGroup[];
  resources: GraphCacheResourceKind[];
  providerId: ProviderId;
  providerName: string;
  providerIsLocal: boolean;
  model?: string;
  generatedAt: string;
  tenants: TenantScopePreflightTenant[];
  canRun: boolean;
}

export interface HostedProviderBatchConsent {
  tenantIds: string[];
  providerId: ProviderId;
  acknowledgedAt: string;
  remember?: boolean;
}

export interface PreflightMultiTenantChatInput {
  prompt: string;
  tenantScope: TenantScope;
  savedQueryId?: string;
}

export interface RunMultiTenantChatInput extends PreflightMultiTenantChatInput {
  refreshIfStale?: boolean;
  hostedProviderConsent?: HostedProviderBatchConsent;
}

export type MultiTenantProgressStatus =
  | "queued"
  | "refreshing-cache"
  | "reading-cache"
  | "building-result"
  | "ready"
  | "skipped"
  | "failed";

export interface MultiTenantChatTenantProgress {
  tenantId: string;
  tenantName: string;
  status: MultiTenantProgressStatus;
  detail?: string;
  updatedAt: string;
}

export interface MultiTenantDeviceRow {
  tenantId: string;
  tenantName: string;
  deviceId?: string;
  deviceName: string;
  complianceState: string;
  operatingSystem: string;
  osVersion?: string;
  lastSyncDateTime?: string;
  owner?: string;
  sourceRefreshedAt?: string;
  stale: boolean;
}

export interface MultiTenantTenantComparison {
  tenantId: string;
  tenantName: string;
  status: TenantReadinessStatus;
  windowsDevices: number;
  compliant: number;
  nonCompliant: number;
  unknown: number;
  lastRefresh?: string;
  warnings: string[];
}

export interface MultiTenantChatSummary {
  tenantsScanned: number;
  failedTenants: number;
  skippedTenants: number;
  staleTenants: number;
  windowsDevices: number;
  compliant: number;
  nonCompliant: number;
  unknown: number;
}

export interface MultiTenantChatJob {
  id: string;
  conversationId?: string;
  prompt: string;
  savedQueryId?: string;
  tenantScope: TenantScope;
  resolvedTenantIds: string[];
  providerId: ProviderId;
  providerName: string;
  providerIsLocal: boolean;
  model?: string;
  status: "queued" | "running" | "completed" | "partial" | "failed" | "cancelled";
  createdAt: string;
  updatedAt: string;
  preflight: TenantScopePreflight;
  progress: MultiTenantChatTenantProgress[];
  summary: MultiTenantChatSummary;
  comparisons: MultiTenantTenantComparison[];
  deviceRows: MultiTenantDeviceRow[];
  assistantText: string;
  exportDossierMarkdown: string;
  error?: string;
}

export interface MultiTenantChatRunResult {
  job: MultiTenantChatJob;
  conversation: IntuneChatConversation;
  userMessage: IntuneChatMessage;
  assistantMessage: IntuneChatMessage;
}

export type MultiTenantChatStreamEvent =
  | {
      type: "started";
      job: MultiTenantChatJob;
    }
  | {
      type: "progress";
      job: MultiTenantChatJob;
    }
  | {
      type: "completed";
      result: MultiTenantChatRunResult;
    }
  | {
      type: "cancelled";
      job: MultiTenantChatJob;
    }
  | {
      type: "failed";
      job?: MultiTenantChatJob;
      error: string;
    };

export interface MultiTenantAgentBatch {
  id: string;
  agentSlug: string;
  agentName: string;
  agentMode: AgentMode;
  tenantScope: TenantScope;
  resolvedTenantIds: string[];
  status:
    | "queued"
    | "running"
    | "awaiting-confirmation"
    | "completed"
    | "partial"
    | "failed"
    | "cancelled";
  runIds: string[];
  createdAt: string;
  updatedAt: string;
  preflight: TenantScopePreflight;
  error?: string;
}

export interface QueueMultiTenantAgentBatchInput {
  agentSlug: string;
  tenantScope: TenantScope;
  savedQueryId?: string;
  prompt?: string;
}

export interface QueueMultiTenantAgentBatchResult {
  batch: MultiTenantAgentBatch;
  runs: RunRecord[];
}

export type WorkspaceStatus = "active" | "archived";
export type WorkspaceEvidenceSourceType =
  | "multi-tenant-chat-result"
  | "chat-message"
  | "graph-cache-row"
  | "run-result"
  | "manual";

export interface WorkspaceSummary {
  id: string;
  tenantId: string;
  tenantName?: string;
  title: string;
  status: WorkspaceStatus;
  evidenceCount: number;
  conversationCount: number;
  runCount: number;
  noteCount: number;
  freshness?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceEvidence {
  id: string;
  workspaceId: string;
  tenantId: string;
  title: string;
  sourceType: WorkspaceEvidenceSourceType;
  sourceRef?: Record<string, unknown>;
  content: unknown;
  freshness?: {
    resource?: GraphCacheResourceKind;
    refreshedAt?: string;
    rowCount?: number;
    cacheStatus?: "cache" | "live" | "stale" | "unknown";
  };
  createdAt: string;
}

export interface WorkspaceNote {
  id: string;
  workspaceId: string;
  tenantId: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceLink {
  id: string;
  workspaceId: string;
  tenantId: string;
  type: "conversation" | "run";
  refId: string;
  title: string;
  createdAt: string;
}

export interface WorkspaceDetail extends WorkspaceSummary {
  instructions?: string;
  evidence: WorkspaceEvidence[];
  notes: WorkspaceNote[];
  links: WorkspaceLink[];
}

export interface CreateWorkspaceInput {
  tenantId?: string;
  title: string;
  instructions?: string;
  conversationId?: string;
}

export interface UpdateWorkspaceInput {
  title?: string;
  instructions?: string;
  status?: WorkspaceStatus;
}

export interface PinWorkspaceEvidenceInput {
  workspaceId: string;
  tenantId?: string;
  title: string;
  sourceType: WorkspaceEvidenceSourceType;
  sourceRef?: Record<string, unknown>;
  content: unknown;
  freshness?: WorkspaceEvidence["freshness"];
}

export interface ImportMultiTenantResultToWorkspacesInput {
  jobId: string;
  tenantMappings: {
    tenantId: string;
    workspaceId?: string;
    title?: string;
  }[];
}

export interface ImportMultiTenantResultToWorkspacesResult {
  workspaces: WorkspaceSummary[];
  evidence: WorkspaceEvidence[];
}

export interface WorkspacePromptContextInput {
  workspaceId: string;
  evidenceIds?: string[];
  noteIds?: string[];
  includeInstructions?: boolean;
}

export interface WorkspacePromptContextSummary {
  workspaceId: string;
  workspaceTitle: string;
  tenantId: string;
  evidenceCount: number;
  noteCount: number;
  includesInstructions: boolean;
}

export interface HostedProviderWorkspaceContextConsent
  extends WorkspacePromptContextSummary {}

export interface RunEvidenceSelection {
  runId: string;
  digest: string;
  rowIds: string[];
}

export interface RunEvidencePreview {
  /** Count reports expose only host-defined metrics. Device rows remain separate. */
  summary?: { title: string; fields: Array<{ key: string; label: string; value: number }> };
  runId: string;
  conversationId: string;
  tenantId: string;
  digest: string;
  finishedAt: string;
  total: number;
  omitted: number;
  thresholds: string;
  rows: Array<{ key: string; device: string; ownership: string; lastSync: string }>;
}

export interface SendIntuneChatMessageInput {
  /** Explicit one-turn selection. Main rebuilds the preview from the original read run. */
  runEvidence?: RunEvidenceSelection;
  conversationId?: string;
  content: string;
  /**
   * When true, the host refreshes missing/stale resources selected by
   * the context planner before building the answer pack. Default true.
   */
  refreshIfStale?: boolean;
  /**
   * Required by the host when the active provider is hosted. The renderer
   * sends a fresh acknowledgement after the user confirms or after a
   * remembered local decision is applied for the active tenant/provider pair.
   */
  hostedProviderConsent?: HostedProviderChatConsent;
  /**
   * Optional single-tenant workspace evidence/notes/instructions to attach
   * to this prompt. The host validates that the workspace tenant matches the
   * active conversation tenant before adding it to the model prompt.
   */
  workspaceContext?: WorkspacePromptContextInput;
  /**
   * Run this one request with another configured provider or a larger local
   * model, after the local model could not do it. The host checks that the
   * active provider is the local one named, that the chosen provider is
   * listed and ready, and, for a hosted one, that the admin accepted it for
   * this request.
   */
  modelOverride?: ChatModelOverride;
}

export interface SendIntuneChatMessageResult {
  conversation: IntuneChatConversation;
  userMessage: IntuneChatMessage;
  assistantMessage: IntuneChatMessage;
  cacheStatus: GraphCacheStatus;
}

export type IntuneChatProgressStepStatus =
  | "pending"
  | "active"
  | "completed"
  | "failed";

export type IntuneChatStreamStage =
  | "checking-cache"
  | "refreshing-cache"
  | "building-context"
  | "running-tools"
  | "generating-answer"
  | "completed"
  | "failed";

export interface IntuneChatProgressStep {
  id: string;
  label: string;
  status: IntuneChatProgressStepStatus;
  detail?: string;
}

/** In-memory projection for reconnecting the same desktop window after a reload. */
export interface LiveChatAttempt {
  streamId: string;
  tenantId?: string;
  conversationId: string;
  userMessage: IntuneChatMessage;
  assistantMessage: IntuneChatMessage;
  progress?: { message: string; progressPercent: number; steps: IntuneChatProgressStep[] };
}
export interface ChatAttemptSnapshot {
  revision: number;
  attempts: LiveChatAttempt[];
}

export type IntuneChatStreamEvent =
  | {
      type: "started";
      conversation: IntuneChatConversation;
      userMessage: IntuneChatMessage;
      assistantMessage: IntuneChatMessage;
      cacheStatus: GraphCacheStatus;
    }
  | {
      type: "status";
      conversationId: string;
      message: string;
      stage?: IntuneChatStreamStage;
      progressPercent?: number;
      progressSteps?: IntuneChatProgressStep[];
      cacheStatus?: GraphCacheStatus;
    }
  | {
      type: "tool-step-start";
      conversationId: string;
      assistantMessageId: string;
      tool: IntuneChatInvestigationToolName;
      params: unknown;
      message: string;
      startedAt: string;
    }
  | {
      type: "tool-step-finish";
      conversationId: string;
      assistantMessageId: string;
      traceEntry: IntuneChatToolTraceEntry;
      message: string;
    }
  | {
      /** The step timeline after a step started or changed, in display order. */
      type: "steps";
      conversationId: string;
      assistantMessageId: string;
      steps: IntuneChatStep[];
    }
  | {
      type: "delta";
      conversationId: string;
      assistantMessageId: string;
      delta: string;
      content: string;
      providerId?: ProviderId;
      model?: string;
    }
  | {
      type: "completed";
      result: SendIntuneChatMessageResult;
    }
  | {
      type: "failed";
      result: SendIntuneChatMessageResult;
      error: string;
    }
  | {
      type: "cancelled";
      result: SendIntuneChatMessageResult;
    };

export type ChatInvestigationMode = "auto" | "always-agentic" | "always-deterministic";

export interface ChatInvestigationSettings {
  mode: ChatInvestigationMode;
  updatedAt?: string;
}

export interface SelfTrainingSettings {
  enabled: boolean;
  updatedAt?: string;
}

export type SelfTrainingSuggestionStatus =
  | "pending"
  | "accepted"
  | "rejected"
  | "reset";

export interface SelfTrainingSuggestion {
  id: string;
  tenantId: string;
  agentSlug: string;
  status: SelfTrainingSuggestionStatus;
  text: string;
  reason: string;
  source: "chat" | "run" | "settings";
  createdAt: string;
  decidedAt?: string;
  /** Most recent inclusion in a prompt handed to the provider adapter. */
  lastIncludedAt?: string;
}

export interface SelfTrainingInstruction {
  id: string;
  text: string;
  source: SelfTrainingSuggestion["source"];
  createdAt: string;
}

export interface ResetSelfTrainingInput {
  tenantId?: string;
  agentSlug: string;
  /** Omit to reset all approved instructions for this agent. */
  suggestionId?: string;
}

/** The host OS, normalized for renderer use. */
export type HostPlatform = "macos" | "windows" | "linux" | "unknown";
export interface SchedulerLaunchSettings {
  /** Whether this OS/build supports registering OpenAdminOS with the OS scheduler. */
  supported: boolean;
  /** Whether OpenAdminOS is currently registered to run due schedules in the background. */
  enabled: boolean;
  /** True when the OS supports scheduling but no Microsoft tenant is connected yet. */
  requiresTenant?: boolean;
  /** Human-readable caveat for unsupported or degraded platforms. */
  detail?: string;
  /** ISO timestamp of the latest scheduled run queued by this install. */
  lastWakeAt?: string;
  /** ISO timestamp of the latest successful scheduled run. */
  lastSuccessAt?: string;
  /** Human-readable latest scheduled-run failure, if any. */
  lastError?: string;
  /** ISO timestamp of the next due scheduled run, if any. */
  nextDueAt?: string;
  /** Name of the next agent due to run, if any. */
  nextDueAgentName?: string;
  /** Number of enabled schedules in this profile. */
  activeScheduleCount?: number;
}

export type SchedulerStatus = SchedulerLaunchSettings;

export type CompanionLaunchStatus =
  | "not-registered"
  | "enabled"
  | "requires-approval"
  | "not-found";

export interface CompanionLaunchSettings {
  /** The menu bar companion is shipped only on macOS. */
  supported: boolean;
  /** Whether OpenAdminOS is configured to start at login for the menu bar companion. */
  enabled: boolean;
  /** macOS login item status when available. */
  status?: CompanionLaunchStatus;
  /** True when the packaged app contains the nested login item helper bundle. */
  helperBundled?: boolean;
  /** True when this process was opened by the OS login item. */
  startedAtLogin?: boolean;
  /** Human-readable caveat or next step for Settings and diagnostics. */
  detail?: string;
}

export interface CompanionAttentionItem {
  id: string;
  severity: "info" | "warning" | "danger";
  title: string;
  body: string;
  actionRoute?: string;
}

export interface CompanionInFlightItem {
  id: string;
  kind: "run" | "chat" | "cache-refresh";
  label: string;
  status: string;
  route?: string;
}

export type CompanionScheduleItem = AgentScheduleTiming & {
  agentSlug: string;
  agentName: string;
  mode: AgentMode;
  nextRunAt: string;
  lastStatus?: RunStatus;
  changeState?: RunRecord["changeState"];
  route: string;
}

export interface CompanionRecentActivityItem {
  id: string;
  label: string;
  status: RunStatus;
  queuedAt: string;
  summary?: string;
  route: string;
}

export interface CompanionSnapshot {
  activeTenant: {
    id: string;
    displayName: string;
  } | null;
  provider: {
    id: ProviderId;
    label: string;
    isLocal: boolean;
    ollamaDestination?: HostedOllamaDestination;
    trustLabel: string;
    model?: string;
    status: ProviderStatus;
  } | null;
  cache: {
    latestRefreshAt?: string;
    stale: boolean;
    refreshing: boolean;
    lastError?: string;
  };
  scheduler: SchedulerLaunchSettings;
  companion: CompanionLaunchSettings;
  inFlight: CompanionInFlightItem[];
  upcomingSchedules: CompanionScheduleItem[];
  recentActivity: CompanionRecentActivityItem[];
  attention: CompanionAttentionItem[];
}

export interface CompanionRunDueReadSchedulesResult {
  queued: number;
  skippedWrite: number;
  skippedInFlight: number;
  skippedNotDue: number;
  /**
   * Due schedules that belong to another organization or are unassigned.
   * They wait for their organization; they are not errors.
   */
  waitingOtherOrganization: number;
  errors: Array<{
    agentSlug: string;
    message: string;
  }>;
}

export interface ReleaseDiagnostics {
  appVersion: string;
  packaged: boolean;
  signed: boolean;
  platform: HostPlatform;
  notificationSupported: boolean;
  notificationPermission: "granted" | "denied" | "default" | "unknown";
  scheduler: SchedulerLaunchSettings;
  companion: CompanionLaunchSettings;
  sandbox: SandboxDiagnostics;
}

export type SandboxDiagnosticStatus =
  | "disabled"
  | "available"
  | "unavailable"
  | "error";

export type SandboxBackend = "mxc";

export interface SandboxDiagnostics {
  /**
   * Backend selected for the experimental sandbox layer. MXC is the
   * only supported backend in v0.2.3.
   */
  backend: SandboxBackend;
  status: SandboxDiagnosticStatus;
  /**
   * True only when OPENADMINOS_EXPERIMENTAL_MXC=1 is present in the
   * host process environment.
   */
  experimentalEnabled: boolean;
  /** Whether the native MXC probe reports a usable backend on this host. */
  supported: boolean;
  /** Human-readable backend reported by MXC when available. */
  containment?: string;
  /** Concrete MXC backends the SDK reports as available on this host. */
  availableMethods?: string[];
  /** Windows isolation tier reported by `wxc-exec --probe`, when available. */
  isolationTier?: string;
  /** Host-prep or tier-degradation warnings reported by the MXC probe. */
  isolationWarnings?: string[];
  /**
   * Platform UI restriction facts reported by MXC. Currently populated by
   * Windows probe data when the SDK can inspect it.
   */
  uiCapabilities?: Record<string, boolean>;
  /** Short user-facing explanation for Settings and support bundles. */
  detail: string;
  /**
   * Optional next step for admins. This must stay informational: OpenAdminOS
   * does not elevate itself or run MXC host-prep tooling automatically.
   */
  remediation?: string;
  /**
   * MXC is still public preview. This warning is shown whenever the
   * integration is present so it is not treated as the only boundary.
   */
  warning?: string;
}

export interface SandboxSettings {
  /**
   * User preference for experimental code-backed agent execution. Off by
   * default; normal YAML Agent Templates do not depend on this setting.
   */
  enabled: boolean;
  diagnostics: SandboxDiagnostics;
}

/**
 * Whether optional team features are on, from the main process. With no
 * valid licence, or in a build from the public repository, it is always
 * `{ active: false }`. While active, the status strip shows `label`.
 */
export type EnterpriseStatus =
  | {
      readonly active: false;
      /**
       * Why team features are off when that needs the admin's attention:
       * a licence that was refused or could not be read, or a module that
       * is missing, incompatible or failed. Absent when no licence is
       * installed, which is the normal free app.
       */
      readonly problem?: EnterpriseProblem;
    }
  | {
      readonly active: true;
      readonly label: string;
      readonly detail?: string;
      readonly settingsSections: readonly EnterpriseSettingsSectionView[];
      /** Where else an agent's schedule can run; absent unless the module offers places. */
      readonly scheduleTargets?: EnterpriseScheduleTargetsView;
    };

export type EnterpriseProblemReason =
  | "licence-expired"
  | "licence-not-yet-valid"
  | "licence-signature"
  | "licence-malformed"
  | "licence-unreadable"
  | "module-missing"
  | "module-version"
  | "module-load"
  | "module-activate";

export interface EnterpriseProblem {
  readonly reason: EnterpriseProblemReason;
  /** One or two plain sentences: what is wrong and the step that fixes it. */
  readonly message: string;
}

export interface EnterpriseSettingsSectionView {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  /** Checked by the main process; the renderer draws it with its own components. */
  readonly body?: EnterpriseUiBodyView;
  /** Moves on with every body the host stores; the renderer draws the newest. */
  readonly revision?: number;
}

/**
 * Declarative module UI as the renderer receives it: the closed element
 * set of `@openadminos/enterprise`, already checked in the main process.
 */
export type EnterpriseUiToneView = "neutral" | "success" | "warning" | "danger";

export interface EnterpriseUiNoticeView {
  readonly type: "notice";
  readonly tone: EnterpriseUiToneView;
  readonly title: string;
  readonly message: string;
  readonly recovery?: string;
}

export type EnterpriseUiElementView =
  | { readonly type: "status"; readonly label: string; readonly value: string; readonly tone: EnterpriseUiToneView }
  | { readonly type: "text"; readonly text: string }
  | EnterpriseUiNoticeView
  | {
      readonly type: "field";
      readonly id: string;
      readonly label: string;
      readonly kind: "text" | "code";
      readonly placeholder?: string;
      readonly maxLength?: number;
      readonly value?: string;
    }
  | {
      readonly type: "select";
      readonly id: string;
      readonly label: string;
      readonly options: readonly { readonly value: string; readonly label: string }[];
      readonly value?: string;
    }
  | {
      readonly type: "button";
      readonly id: string;
      readonly label: string;
      readonly kind: "primary" | "secondary" | "danger";
      readonly action: string;
      readonly confirm?: { readonly title: string; readonly message: string; readonly typedPhrase?: string };
    }
  | {
      readonly type: "list";
      readonly rows: readonly { readonly label: string; readonly status?: { readonly value: string; readonly tone: EnterpriseUiToneView } }[];
    };

export interface EnterpriseUiBodyView {
  readonly elements: readonly EnterpriseUiElementView[];
}

/** What a module's UI action answers: a new body, a notice, or both. */
export interface EnterpriseUiReplyView {
  readonly body?: EnterpriseUiBodyView;
  readonly notice?: EnterpriseUiNoticeView;
}

export interface EnterpriseScheduleTargetView {
  readonly id: string;
  readonly label: string;
  /** The organization the place is paired for; the card offers it only for schedules of that organization. */
  readonly organizationId: string;
  readonly detail?: string;
  readonly disabledReason?: string;
  readonly agentIds?: readonly string[];
}

/** Where an agent's schedule was last known to run instead of here. */
export interface SchedulePlacementView {
  readonly targetId: string;
  readonly label: string;
  readonly organizationId: string;
  readonly reason: "runs" | "configuration" | "uncertain";
  /** The module no longer offers that place (for example after unpairing). */
  readonly stale?: boolean;
}

export interface SchedulePlacementsView {
  readonly placements: Readonly<Record<string, SchedulePlacementView>>;
  /** Why the kept placements cannot be read, kept in full, or saved. */
  readonly problem?: { readonly kind: "unreadable" | "full" | "unwritable"; readonly message: string };
  /** The kept file could not be read, or held more than the app keeps: every agent not released is held. */
  readonly held?: { readonly released: readonly string[]; readonly reason: "unreadable" | "full" };
}

export interface EnterpriseScheduleTargetsView {
  readonly action: string;
  readonly targets: readonly EnterpriseScheduleTargetView[];
  /** Where each agent's schedule runs now, by agent id; an agent left out runs on this computer. */
  readonly current?: { readonly [agentId: string]: string };
  /** Agents a place also runs from its own configuration, by agent id. */
  readonly alsoRunsOn?: { readonly [agentId: string]: string };
  /** Agents whose place is not certain; the app treats them as running there. */
  readonly uncertain?: { readonly [agentId: string]: { readonly targetId: string; readonly message: string; readonly recovery: string } };
}

export type SupportIssueSource =
  | "sidebar"
  | "run-failure"
  | "settings-about"
  | "native-menu";

export interface SupportBundleInput {
  title: string;
  description: string;
  stepsToReproduce?: string;
  expectedBehavior?: string;
  actualBehavior?: string;
  source?: SupportIssueSource;
  runId?: string;
  agentSlug?: string;
}

export interface SupportBundleExportResult {
  canceled: boolean;
  filePath?: string;
}

export interface SupportIssuePreviewInput extends SupportBundleInput {
  /** Include the sanitized diagnostics summary in the public issue body. */
  includeDiagnostics: boolean;
}

export interface SupportIssuePreview {
  // TODO(ugur): Is previewId the right name for the reviewed report token in the desktop bridge?
  previewId: string;
  title: string;
  body: string;
}

export interface SupportIssueSubmissionInput extends SupportIssuePreviewInput {
  /** Explicit acknowledgement that this creates a public GitHub issue. */
  confirmPublic: true;
  /** Required when including diagnostics. Identifies the reviewed report. */
  previewId?: string;
}

export interface SupportIssueSubmissionResult {
  issueUrl: string;
  issueNumber: number;
}

export type DesktopMcpSetupClient = "cursor" | "vscode";

export interface DesktopMcpSetupStatus {
  unavailableReason?: string;
  permissions?: {
    screenRecording: "granted" | "not-granted";
    accessibility: "granted" | "not-granted";
    holder: string;
  };
}

export interface OpenAdminOSApi extends Partial<MachinesBridge> {
  /**
   * The host operating system, normalized to a small union for
   * renderer-side conditional UI (install instructions, keyboard
   * shortcut hints, etc.). Resolved at preload time; never changes.
   */
  platform: HostPlatform;
  /** Formatting preferences shared with the main process at launch. */
  chatDateTimeLocale?: { locale?: string; timeZone?: string };
  getCompanionSnapshot(): Promise<CompanionSnapshot>;
  getCompanionLaunchSettings(): Promise<CompanionLaunchSettings>;
  getAppState(): Promise<AppState>;
  getSchedulerLaunchSettings(): Promise<SchedulerLaunchSettings>;
  getSandboxSettings(): Promise<SandboxSettings>;
  /** Optional so test bridges and older preloads need not implement it. */
  getEnterpriseStatus?(): Promise<EnterpriseStatus>;
  /** Fires when team features turn on or off or change their status entry. */
  onEnterpriseStatusChanged?(listener: () => void): () => void;
  /**
   * Calls a team features IPC handler, `openadminos-enterprise:<name>`.
   * Rejects when no module registered that name.
   */
  invokeEnterprise?(name: string, input?: unknown): Promise<unknown>;
  /** The last schedule placements a team features module reported, kept across launches, by agent id. */
  getSchedulePlacements?(): Promise<SchedulePlacementsView>;
  /** Forgets one agent's kept placement, after the admin chose Run it here; refused while a module still offers that place. */
  clearSchedulePlacement?(agentId: string): Promise<SchedulePlacementsView>;
  /** Calls a team features UI action, on its own channels apart from `invokeEnterprise`. */
  invokeEnterpriseUi?(name: string, input?: unknown): Promise<unknown>;
  getReleaseDiagnostics(): Promise<ReleaseDiagnostics>;
  /**
   * Export a reviewed, sanitized diagnostics JSON file for manual
   * attachment to a GitHub issue. This never uploads anything.
   */
  exportSupportBundle(input: SupportBundleInput): Promise<SupportBundleExportResult>;
  /** Prepare the public issue title and body on this device without uploading. */
  previewSupportIssue(input: SupportIssuePreviewInput): Promise<SupportIssuePreview>;
  /**
   * Create a public GitHub support issue through the OpenAdminOS web
   * endpoint. GitHub credentials stay server-side.
   */
  submitSupportIssue(input: SupportIssueSubmissionInput): Promise<SupportIssueSubmissionResult>;
  writeClipboardText(text: string): Promise<void>;
  openMainWindow(route?: string): Promise<void>;
  /** One local transfer from the menu bar into an empty Chat composer. Never sends the question. */
  openCompanionDraft(scope: string, content: string): Promise<"placed" | "busy" | "unavailable">;
  takeCompanionDraft(id: string, scope: string): Promise<string | null>;
  finishCompanionDraft(id: string, placed: boolean): Promise<void>;
  runDueReadSchedules(): Promise<CompanionRunDueReadSchedulesResult>;
  setCompanionLaunchEnabled(enabled: boolean): Promise<CompanionLaunchSettings>;
  setSandboxedCodeEnabled(enabled: boolean): Promise<SandboxSettings>;
  setSchedulerLaunchEnabled(enabled: boolean): Promise<SchedulerLaunchSettings>;
  listRegistryAgents(): Promise<RegistryAgentSummary[]>;
  refreshRegistry(): Promise<{ error: string | null; fromCache: boolean; cachedAt: string | null }>;
  /**
   * Persist a new registry source URL and trigger an immediate refresh
   * against it. Custom sources require a trust-review confirmation
   * before the host persists them. Returns the same shape as
   * `refreshRegistry()` so the renderer can react to fetch failures
   * (e.g. typo'd URL).
   */
  setRegistrySource(
    url: string,
    options?: { confirmExternalSource?: boolean },
  ): Promise<{ error: string | null; fromCache: boolean; cachedAt: string | null }>;
  setAutomaticNetworkRequestsEnabled(enabled: boolean): Promise<AppState>;
  setRegistryInstallCountsEnabled(enabled: boolean): Promise<AppState>;
  listInstalledAgents(): Promise<AgentSummary[]>;
  listAgents(): Promise<AgentSummary[]>;
  listProviders(): Promise<ProviderSummary[]>;
  /**
   * Scans this device for models and AI tools, every check in parallel
   * with a short timeout. Each result is also sent to `onModelScanProgress`
   * as it resolves. Local only: loopback ports, local files and processes.
   */
  startModelScan?(scanId?: string): Promise<ModelScanResult>;
  /** Recheck readiness and confirm a single setup step in the main process. */
  setupWindowsAi?(): Promise<void>;
  /**
   * Starts Ollama or LM Studio found installed but not running, waits for
   * its loopback endpoint and scans again. `message` explains a failure.
   */
  startLocalRuntime?(providerId: ProviderId): Promise<{ started: boolean; message?: string; scan?: ModelScanResult }>;
  /** Runs one check of the scan again, with a longer timeout. */
  retryModelScanProbe?(providerId: ProviderId): Promise<ModelScanResult>;
  /**
   * Checks one provider again because the admin asked from its row, the
   * way selecting it does; the other providers' results are kept, and an
   * endpoint the scan did not contact is refused.
   */
  recheckProvider?(providerId: ProviderId): Promise<void>;
  /** `scanId` is the id the window passed to `startModelScan`; results of another run are ignored. */
  onModelScanProgress?(listener: (probe: ModelScanProbe, scanId?: string) => void): () => void;
  /** Selects a provider and its model in one validated write. */
  setActiveProviderAndModel?(providerId: ProviderId, model: string): Promise<AppState>;
  /** Records that the first-launch scan was finished or skipped. */
  completeFirstRunScan?(options?: { microsoftStepPending?: boolean }): Promise<AppState>;
  /** Records that the deferred Connect Microsoft 365 step was shown and left. */
  completeFirstRunMicrosoftStep?(): Promise<AppState>;
  saveFirstRunCheckpoint?(checkpoint: FirstRunCheckpoint | null): Promise<AppState>;
  /** Records that the notice about removed sample data was shown. */
  dismissSampleDataRemovedNotice?(): Promise<AppState>;
  /**
   * After the first-launch scan, provider listing serves the scan results;
   * this asks for every provider to be checked in full from the next read.
   */
  refreshProviders?(): Promise<void>;
  testProvider(providerId: ProviderId, model?: string): Promise<ProviderTestResult>;
  getAzureOpenAIConfig(): Promise<AzureOpenAIProviderConfig>;
  setAzureOpenAIConfig(
    input: SetAzureOpenAIProviderConfigInput,
  ): Promise<AzureOpenAIProviderConfig>;
  listIntuneChatConversations(): Promise<IntuneChatConversation[]>;
  searchIntuneChatConversations(query: string): Promise<IntuneChatConversation[]>;
  renameIntuneChatConversation(
    conversationId: string,
    title: string,
  ): Promise<IntuneChatConversation>;
  setIntuneChatConversationPinned(
    conversationId: string,
    pinned: boolean,
  ): Promise<IntuneChatConversation>;
  deleteIntuneChatConversation(conversationId: string): Promise<void>;
  getIntuneChatMessages(conversationId: string): Promise<IntuneChatMessage[]>;
  sendIntuneChatMessage(
    input: SendIntuneChatMessageInput,
  ): Promise<SendIntuneChatMessageResult>;
  openRunConversation?(runId: string): Promise<{ conversation: IntuneChatConversation; preview: RunEvidencePreview }>;
  previewRunEvidence?(conversationId: string, runId: string): Promise<RunEvidencePreview>;
  prepareRunEvidenceConsent?(conversationId: string, content: string, selection: RunEvidenceSelection): Promise<string>;
  /** Whether a plain desktop Chat question needs the model. Excludes attachments and provider overrides. */
  previewIntuneChatSend?(input: { content: string }): Promise<{ reachesModel: boolean }>;
  /**
   * An opaque fingerprint of where a provider is reached now (its address,
   * or the Azure OpenAI resource and deployment). A model fit review takes it
   * when it opens; the host refuses the send or run if it changed since.
   */
  getProviderDestination?(providerId: ProviderId): Promise<string>;
  getLocalModelRecommendations?(refreshHardware?: boolean, runtime?: LocalModelRuntime): Promise<LocalModelSnapshot | undefined>;
  refreshLocalModelCatalog?(): Promise<void>;
  startLocalModelAction?(ref: string, action: "download" | "measure", runtime?: LocalModelRuntime, version?: number): Promise<void>;
  cancelLocalModelAction?(ref: string, runtime?: LocalModelRuntime): Promise<void>;
  onLocalModelChange?(listener: (snapshot: LocalModelSnapshot) => void): () => void;
  /** Reads metadata for a local model without loading it or sending a prompt. */
  getModelFitContextWindow?(providerId: ProviderId, model: string): Promise<number | undefined>;
  streamIntuneChatMessage(
    input: SendIntuneChatMessageInput,
    onEvent: (event: IntuneChatStreamEvent) => void,
    options?: { streamId?: string },
  ): Promise<SendIntuneChatMessageResult>;
  /** A change invalidates the snapshot. No content is sent with the notification. */
  onChatAttemptsChanged?(listener: (revision: number) => void): () => void;
  getChatAttempts?(): Promise<ChatAttemptSnapshot>;
  cancelIntuneChatStream(streamId: string): Promise<void>;
  listTenantGroups(): Promise<TenantGroup[]>;
  saveTenantGroup(input: { id?: string; name: string; tenantIds: string[] }): Promise<TenantGroup>;
  deleteTenantGroup(id: string): Promise<void>;
  listSavedMultiTenantQueries(): Promise<SavedMultiTenantQuery[]>;
  preflightMultiTenantIntuneChat(
    input: PreflightMultiTenantChatInput,
  ): Promise<TenantScopePreflight>;
  runMultiTenantIntuneChat(
    input: RunMultiTenantChatInput,
  ): Promise<MultiTenantChatRunResult>;
  streamMultiTenantIntuneChat(
    input: RunMultiTenantChatInput,
    onEvent: (event: MultiTenantChatStreamEvent) => void,
  ): Promise<MultiTenantChatRunResult>;
  cancelMultiTenantIntuneChatStream(): Promise<void>;
  listMultiTenantChatJobs(): Promise<MultiTenantChatJob[]>;
  getMultiTenantChatJob(id: string): Promise<MultiTenantChatJob | undefined>;
  queueMultiTenantAgentBatch(
    input: QueueMultiTenantAgentBatchInput,
  ): Promise<QueueMultiTenantAgentBatchResult>;
  listMultiTenantAgentBatches(): Promise<MultiTenantAgentBatch[]>;
  getMultiTenantAgentBatch(id: string): Promise<MultiTenantAgentBatch | undefined>;
  nova(input: NovaRequest, onActivity?: (activity: NovaActivity) => void, onAudio?: (wav: Uint8Array, remainingText?: string) => void): Promise<NovaResponse>;
  novaScreen(request: NovaScreenRequest): Promise<NovaScreenResponse>;
  novaCall?(request: NovaCallRequest): Promise<NovaCallUpdate | undefined>;
  onNovaCallChanged?(listener: (view: NovaCallUpdate) => void): () => void;
  /** Recognize a 16 kHz mono WAV of at most one minute with the bundled model. */
  dictate(audio: Uint8Array, onDownload?: (language: string) => void): Promise<DictationResult>;
  cancelDictation(): Promise<void>;
  novaWindow(
    action: "ready" | "ready-main" | "claim" | "claim-typed" | "hide" | "open-main" | "open-page" | "take-conversation" | "shortcut-error" | "element-picker-shortcut-error" | "microphone-settings" | "draft-screen-question" | "take-screen-question",
    payload?: string,
  ): Promise<string | undefined>;
  novaProfile(request: NovaProfileRequest): Promise<NovaProfileView>;
  novaRecords(request: NovaRecordsRequest): Promise<NovaRecordsView>;
  startGraphCachePreload(options?: RefreshGraphCacheOptions): Promise<void>;
  cancelGraphCachePreload(tenantId: string): Promise<void>;
  refreshGraphCache(options?: RefreshGraphCacheOptions): Promise<GraphCacheRefreshResult>;
  readGraphCacheRow(input: GraphCacheDetailRequest): Promise<GraphCacheDetail>;
  browseGraphCache(input: GraphCachePageRequest): Promise<GraphCachePage>;
  getGraphCacheStatus(tenantId?: string): Promise<GraphCacheStatus>;
  getDriftTimeline?(input: DriftTimelineInput): Promise<DriftTimelineResult>;
  getDriftEntryDetail?(input: DriftEntryDetailInput): Promise<DriftEntryDetail>;
  getDriftObjectHistory?(
    input: DriftObjectHistoryInput,
  ): Promise<DriftObjectHistoryResult>;
  getDriftStatus?(tenantId: string): Promise<DriftStatus>;
  listDriftBaselines?(input: ListDriftBaselinesInput): Promise<DriftBaseline[]>;
  createDriftBaseline?(input: CreateDriftBaselineInput): Promise<DriftBaseline>;
  renameDriftBaseline?(input: RenameDriftBaselineInput): Promise<DriftBaseline>;
  retireDriftBaseline?(input: RetireDriftBaselineInput): Promise<DriftBaseline>;
  getDriftBaselineDrift?(
    input: DriftBaselineDriftInput,
  ): Promise<DriftBaselineDriftResult>;
  getDriftTimeCompare?(
    input: DriftTimeCompareInput,
  ): Promise<DriftTimeCompareResult>;
  getDriftTenantCompare?(
    input: DriftTenantCompareInput,
  ): Promise<DriftTenantCompareResult>;
  startBaselineRollback?(input: StartBaselineRollbackInput): Promise<RunRecord>;
  getFleetDriftStatus?(input: FleetDriftStatusInput): Promise<FleetDriftStatusResult>;
  getGatewayStatus?(): Promise<GatewayPublicStatus>;
  getDesktopMcpSetupStatus?(): Promise<DesktopMcpSetupStatus>;
  openDesktopMcpClientSetup?(client: DesktopMcpSetupClient): Promise<{ unavailableReason?: string }>;
  enableGateway?(input: {
    boundTenantId: string;
    port?: number;
  }): Promise<GatewayPublicStatus>;
  disableGateway?(): Promise<GatewayPublicStatus>;
  /** Pair one client under the given name; its token is returned only here. */
  pairGatewayClient?(input: {
    name: string;
  }): Promise<{ status: GatewayPublicStatus; client: GatewayClientSummary; token: string }>;
  setGatewayClientDeviceControl?(clientId: string, enabled: boolean): Promise<GatewayPublicStatus>;
  revokeGatewayClient?(clientId: string): Promise<GatewayPublicStatus>;
  /** Connect to a catalog MCP server, list its tools and record the install. */
  installMcpServer?(serverId: string, acknowledged?: boolean): Promise<McpServerSummary[]>;
  showDeviceControlConfirmation?(): Promise<void>;
  listDeviceControlApprovals?(): Promise<DeviceControlApproval[]>;
  listDeviceControlClickConfirmations?(): Promise<DeviceControlClickConfirmation[]>;
  listDeviceControlPermissionNotices?(): Promise<DeviceControlPermissionNotice[]>;
  openDeviceControlPermissionSettings?(permission: DeviceControlPermission): Promise<void>;
  recheckDeviceControlPermissions?(id: string): Promise<void>;
  listDeviceControlCaptureConsents?(): Promise<DeviceControlCaptureConsent[]>;
  listDeviceControlActionConfirmations?(): Promise<DeviceControlActionConfirmation[]>;
  listDeviceControlSessions?(): Promise<ActiveDeviceControlSession[]>;
  stopDeviceControlSession?(id: string): Promise<void>;
  getDeviceControlIntroSeen?(): Promise<boolean>;
  setDeviceControlIntroSeen?(): Promise<void>;
  onDeviceControlStateChanged?(listener: () => void): () => void;
  uninstallMcpServer?(serverId: string): Promise<McpServerSummary[]>;
  setMcpServerEnabled?(serverId: string, enabled: boolean): Promise<McpServerSummary[]>;
  /** Reconnect to an installed server and refresh its tool list. */
  checkMcpServer?(serverId: string): Promise<McpServerSummary[]>;
  /** Checks the token with `users/basic_info` and saves the connection only when it works. */
  listSophosTargets?(organizationId: string, search: string): Promise<SophosTarget[]>;
  prepareSophosChange?(input: PrepareSophosChangeInput): Promise<RunRecord>;
  connectSophos?(input: ConnectSophosInput): Promise<SophosConnectionSummary>;
  testSophos?(organizationId: string): Promise<SophosConnectionSummary>;
  disconnectSophos?(organizationId: string): Promise<void>;
  connectSplashtop?(input: ConnectSplashtopInput): Promise<SplashtopConnectionSummary>;
  /** Calls `users/basic_info` with the stored token and records what it may reach. */
  testSplashtop?(organizationId: string): Promise<SplashtopConnectionSummary>;
  rotateSplashtopToken?(input: RotateSplashtopTokenInput): Promise<SplashtopConnectionSummary>;
  /** Deletes the token and the connection. Nothing is sent to Splashtop. */
  disconnectSplashtop?(organizationId: string): Promise<void>;
  /** Lists what a change can target now (computers, users or active sessions), first 200. */
  listSplashtopChangeTargets?(organizationId: string, kind: SplashtopChangeKind): Promise<SplashtopChangeTarget[]>;
  /** Builds a Splashtop change plan and parks it for typed confirmation. Applies nothing. */
  prepareSplashtopChange?(input: PrepareSplashtopChangeInput): Promise<RunRecord>;
  getRetrievalStatus?(): Promise<RetrievalStatus>;
  refreshRetrievalIndex?(): Promise<RetrievalStatus>;
  getRetrievalAutoInstall?(): Promise<boolean>;
  setRetrievalAutoInstall?(enabled: boolean): Promise<RetrievalStatus>;
  installRetrievalIndex?(input: {
    /** "download" fetches the published index; omit to pick a folder. */
    source?: "download";
    baseUrl?: string;
  }): Promise<RetrievalStatus>;
  exportDriftBaseline?(
    input: ExportDriftBaselineInput,
  ): Promise<ExportDriftBaselineResult>;
  readDriftBundleFile?(): Promise<
    { canceled: true } | { canceled: false; bundle: DriftBaselineExportBundle }
  >;
  getDriftBundleCompare?(
    input: DriftBundleCompareInput,
  ): Promise<DriftBundleCompareResult>;
  getGraphCacheRefreshSchedule(tenantId?: string): Promise<GraphCacheRefreshScheduleSettings>;
  setGraphCacheRefreshSchedule(
    input: SetGraphCacheRefreshScheduleInput,
  ): Promise<GraphCacheRefreshScheduleSettings>;
  getLocalDataSummary(tenantId?: string): Promise<LocalDataSummary>;
  clearIntuneChatHistory(): Promise<LocalDataSummary>;
  clearGraphCache(tenantId?: string): Promise<LocalDataSummary>;
  /** Reset OpenAdminOS: what the dialog shows. */
  getLocalResetInfo?(): Promise<LocalResetInfo>;
  /**
   * Reset OpenAdminOS: checks the typed phrase, closes every organization to
   * new work, turns off background work and restarts the app, which empties
   * the data folder, token caches included, before anything else runs. The
   * sign-ins stay in the token caches until that launch. Rejects, with
   * nothing removed, when the reset cannot start.
   */
  resetOpenAdminOS?(confirmation: string): Promise<void>;
  /** The outcome of a reset that ran at this launch, until it is dismissed. */
  getLocalResetReport?(): Promise<LocalResetReport | null>;
  dismissLocalResetReport?(): Promise<void>;
  /** Reset did not finish: restart and try the remaining items again. */
  retryLocalReset?(): Promise<void>;
  /** Reset did not finish: open the data folder in Finder or Explorer. */
  showLocalResetDataFolder?(): Promise<void>;
  /** Reset did not finish: quit without opening the app. */
  quitAfterIncompleteReset?(): Promise<void>;
  getRunHistoryRetentionSettings(): Promise<RunHistoryRetentionSettings>;
  setRunHistoryRetentionSettings(
    input: SetRunHistoryRetentionSettingsInput,
  ): Promise<RunHistoryRetentionSettings>;
  pruneRunHistoryNow(): Promise<RunHistoryPruneResult>;
  getDriftRetentionSettings(): Promise<DriftRetentionSettings>;
  setDriftRetentionSettings(
    input: SetDriftRetentionSettingsInput,
  ): Promise<DriftRetentionSettings>;
  pruneDriftHistoryNow(): Promise<DriftHistoryPruneResult>;
  exportAuditLog(input: ExportAuditLogInput): Promise<AuditLogExportResult>;
  getAuditLogStatus(): Promise<AuditLogStatus>;
  getChatInvestigationSettings(): Promise<ChatInvestigationSettings>;
  setChatInvestigationMode(mode: ChatInvestigationMode): Promise<ChatInvestigationSettings>;
  getSelfTrainingSettings(): Promise<SelfTrainingSettings>;
  setRedaction(input: RedactionSettingChange): Promise<RedactionSettings>;
  setSelfTrainingEnabled(enabled: boolean): Promise<SelfTrainingSettings>;
  listSelfTrainingSuggestions(status?: SelfTrainingSuggestionStatus): Promise<SelfTrainingSuggestion[]>;
  approveSelfTrainingSuggestion(id: string): Promise<SelfTrainingSuggestion>;
  rejectSelfTrainingSuggestion(id: string): Promise<SelfTrainingSuggestion>;
  resetSelfTrainingSuggestions(input: ResetSelfTrainingInput): Promise<SelfTrainingSuggestion[]>;
  listWorkspaces(tenantId?: string): Promise<WorkspaceSummary[]>;
  getWorkspace(id: string): Promise<WorkspaceDetail | undefined>;
  createWorkspace(input: CreateWorkspaceInput): Promise<WorkspaceDetail>;
  updateWorkspace(id: string, input: UpdateWorkspaceInput): Promise<WorkspaceDetail>;
  archiveWorkspace(id: string): Promise<WorkspaceSummary>;
  deleteWorkspace(id: string): Promise<void>;
  addWorkspaceNote(workspaceId: string, content: string): Promise<WorkspaceNote>;
  updateWorkspaceNote(noteId: string, content: string): Promise<WorkspaceNote>;
  pinWorkspaceEvidence(input: PinWorkspaceEvidenceInput): Promise<WorkspaceEvidence>;
  linkWorkspaceConversation(
    workspaceId: string,
    conversationId: string,
  ): Promise<WorkspaceLink>;
  linkWorkspaceRun(workspaceId: string, runId: string): Promise<WorkspaceLink>;
  importMultiTenantResultToWorkspaces(
    input: ImportMultiTenantResultToWorkspacesInput,
  ): Promise<ImportMultiTenantResultToWorkspacesResult>;
  exportWorkspaceDossier(id: string): Promise<string>;
  /**
   * Returns every connector registered in the host, with its
   * persisted config and last health-check outcome.
   */
  listConnectors(): Promise<ConnectorSummary[]>;
  /**
   * Builds the named connector with the active tenant and runs its
   * `healthCheck`. Triggers per-capability incremental consent via
   * MSAL if the connector requests scopes the cache cannot satisfy.
   * Persists the outcome before returning the updated summary.
   */
  testConnector(id: string): Promise<ConnectorSummary>;
  /**
   * Persist per-install configuration for the named connector. The
   * host validates the payload shape (defensively coerced to a plain
   * object) and stores it under `PersistedState.connectors[id].config`.
   * Returns the updated summary so the renderer can refresh in place.
   */
  setConnectorConfig(
    id: string,
    config: Record<string, unknown>,
  ): Promise<ConnectorSummary>;
  /**
   * Persist or clear a connector secret in host-managed secure storage.
   * Secret values are write-only from the renderer's perspective; they
   * are never included in `ConnectorSummary.config`.
   */
  setConnectorSecret(
    id: string,
    key: string,
    value: string | null,
  ): Promise<ConnectorSummary>;
  /**
   * Reads the list of teams the signed-in admin has joined, via the
   * Teams connector's `list-teams` capability. Used by the Connectors
   * page channel picker.
   */
  listConnectorTeams(connectorId: string): Promise<ConnectorTeamRef[]>;
  /**
   * Reads channels for a given team via the connector's
   * `list-channels` capability. Used by the channel picker.
   */
  listConnectorChannels(
    connectorId: string,
    teamId: string,
  ): Promise<ConnectorChannelRef[]>;
  /**
   * Reads the local WhatsApp Web session state without starting a new
   * login. Used by the Connectors page to render linked / QR / error
   * states without background side effects.
   */
  getWhatsAppWebStatus(): Promise<WhatsAppWebStatus>;
  /**
   * Starts or resumes the local WhatsApp Web linking flow and returns
   * the current state. When a QR code is available, `qrDataUrl` is a
   * renderer-safe PNG data URL.
   */
  startWhatsAppWebLogin(): Promise<WhatsAppWebStatus>;
  /**
   * Logs this device out of WhatsApp Web and removes the local Baileys
   * auth state stored under Electron userData.
   */
  disconnectWhatsAppWeb(): Promise<WhatsAppWebStatus>;
  /**
   * Lists WhatsApp groups the linked account participates in. This is
   * local WhatsApp metadata from the paired session and is used only
   * for target selection.
   */
  listWhatsAppWebGroups(): Promise<WhatsAppWebGroupRef[]>;
  /**
   * Sends a plain text test notification through the linked WhatsApp
   * Web session. The call resolves only when WhatsApp returns a
   * message id.
   */
  sendWhatsAppWebTestMessage(to: string): Promise<WhatsAppWebSendResult>;
  /**
   * Subscribe to confirmation requests fired by the runtime when a
   * `notify`/`mutating`/`destructive` connector capability is about
   * to execute. The renderer is expected to show a confirmation
   * modal and call `respondToConnectorConfirm(requestId, decision)`.
   */
  onConnectorConfirmRequest(
    listener: (request: PendingConnectorConfirmation) => void,
  ): () => void;
  /**
   * Subscribe to background registry refresh notifications. The host
   * polls the configured registry source on a 6h cadence (and on
   * window-focus after >1h idle) and fires this event when a fetch
   * succeeds. Renderer should re-pull `getAppState()` and silently
   * swap in the new list — no toast or popup expected.
   */
  onRegistryRefreshed(
    listener: (info: { trigger: "startup" | "interval" | "focus"; cachedAt: string | null }) => void,
  ): () => void;
  /**
   * Subscribe to host-side state mutations that occur after a normal
   * renderer action has already resolved, such as asynchronous
   * connector delivery logs appended after a run reaches a terminal
   * state.
   */
  onAppStateChanged?(
    listener: (info: { reason: string; runId?: string; novaElementPreview?: Extract<NovaScreenResponse, { status: "preview" }> }) => void,
  ): () => void;
  /**
   * Resolves the pending confirmation identified by `requestId` with
   * the supplied decision. Calling with an unknown id is a no-op.
   */
  respondToConnectorConfirm(
    requestId: string,
    decision: PendingConnectorDecision,
  ): Promise<void>;
  getPortableSkillStatus(): Promise<PortableSkillStatus>;
  exportPortableSkill(): Promise<{ canceled: boolean; directoryPath?: string }>;
  installAgent(agentId: string): Promise<AppState>;
  /**
   * Remove an installed agent. Bundled / registry-sourced agents are
   * removed from the user's installed list (the registry copy is
   * untouched). User-authored agents persisted under the user-agents
   * directory are deleted entirely.
   */
  uninstallAgent(slug: string): Promise<AppState>;
  /**
   * Apply an over-the-air update to an installed agent. The host fetches
   * the new manifest from the registry's `manifestUrl`, validates it,
   * persists it to a user-data override location, and updates the
   * `installedAgents[]` entry. User settings/schedule are preserved.
   * Throws on network or schema failures, leaving the installed manifest
   * in place. Surfaced in the UI via `AgentSummary.updateAvailable`.
   */
  getAgentUpdateReview(slug: string): Promise<AgentUpdateReview>;
  updateAgent(
    slug: string,
    options?: { confirmTrustChanges?: boolean },
  ): Promise<AppState>;
  setActiveProvider(id: ProviderId): Promise<AppState>;
  /** Hide the one-time notice about an automatically selected local provider. */
  dismissProviderAutoSelectNotice(): Promise<AppState>;
  /** Hides the one-time notice about problems in the IT policy file until the problems change. */
  dismissManagedPolicyNotice(): Promise<AppState>;
  /**
   * Pin the active model for the given provider. Pass `null` to revert
   * to "whichever model the provider reports first". The host validates
   * the model belongs to the provider's installed list.
   */
  setActiveModel(providerId: ProviderId, model: string | null): Promise<AppState>;
  /** Update native window chrome to match the device-local renderer theme. */
  setAppearance?(
    appearance:
      | {
          preference: "system" | "light" | "dark" | "midnight";
          resolvedTheme: "light" | "dark" | "midnight";
        }
      | "graphite"
      | "midnight"
      | "off-white"
      | "sand"
      | "dark"
      | "light",
  ): Promise<void>;
  setOfficeFullscreen?(active: boolean): Promise<boolean>;
  onOfficeFullscreenChanged?(listener: (active: boolean) => void): () => void;
  saveOfficePersona?(input: OfficePersonaInput): Promise<OfficeState>;
  deleteOfficePersona?(id: string): Promise<OfficeState>;
  startOfficePersona?(id: string): Promise<OfficeState>;
  stopOfficePersona?(id: string): Promise<OfficeState>;
  reviewOfficeFinding?(input: { id: string; state: OfficeFinding["state"]; snoozeMinutes?: number }): Promise<OfficeState>;
  askOfficePersona?(input: { id: string; question: string }): Promise<OfficeState>;
  startRun(agentSlug: string, options?: StartRunOptions): Promise<RunRecord>;
  getRun(id: string): Promise<RunRecord | undefined>;
  /** Display only. The desktop derives the affected IDs from the saved run. */
  resolveMfaAccountNames?(runId: string): Promise<MfaAccountNames>;
  cancelMfaAccountNames?(): Promise<void>;
  confirmRun(runId: string, phrase: string): Promise<RunRecord>;
  checkRbacVerification?(runId: string, action: "read" | "close"): Promise<void>;
  rejectRun(runId: string): Promise<RunRecord>;
  markRunReviewed?(runId: string): Promise<void>;
  listIncidentNotes?(scope: string): Promise<IncidentNote[]>;
  saveIncidentNote?(scope: string, runId: string, note: string | null, revision?: string): Promise<IncidentNote[]>;
  /**
   * Soft-cancel a running or queued run. The run is immediately marked
   * as `cancelled` in state and the UI stops receiving progress
   * updates. In-flight LLM and Graph calls finish in the background
   * (no abort plumbing yet), but their output is discarded.
   */
  cancelRun(runId: string): Promise<RunRecord>;
  listTenants(): Promise<TenantRecord[]>;
  /**
   * Returns the Graph scopes the host will request at initial sign-in,
   * each with a user-facing rationale. The renderer uses this to render
   * the in-app pre-consent screen so the user can review permissions
   * before being handed off to Microsoft's consent UI.
   *
   * Source of truth lives in the main process (the same constant the
   * MSAL interactive flow consumes), so the renderer never drifts from
   * what is actually requested.
   */
  getRequestedScopes(): Promise<RequestedScope[]>;
  connectTenant(options?: ConnectTenantOptions): Promise<AppState>;
  /** Consent to more service parts for a tenant and merge the new grants. */
  addTenantAccess(tenantId: string, partIds: string[]): Promise<AppState>;
  /**
   * Check again for an own app registration: read the permissions a fresh
   * token carries and replace the tenant's grants with them.
   */
  refreshTenantGrants(tenantId: string): Promise<AppState>;
  /**
   * Run only the license check for a tenant, for example after it did not
   * finish. Grants are not read or changed.
   */
  retryTenantLicenseCheck(tenantId: string): Promise<AppState>;
  /**
   * Cancel the Check again, license check or Add access running for a
   * tenant. The call that started it rejects with a message that says
   * what was kept. Grants from a verified token stay saved; the Entra
   * tier and licenses stay as they were.
   */
  cancelTenantCheck(tenantId: string): Promise<void>;
  cancelConnectTenant(): Promise<void>;
  setActiveTenant(id: string): Promise<AppState>;
  /**
   * Make an organization active, or choose "No organization" with null.
   * The organization's Microsoft 365 tenant becomes the active tenant.
   */
  setActiveOrganization(id: string | null): Promise<AppState>;
  /** Rename an organization. */
  renameOrganization(id: string, name: string): Promise<AppState>;
  /** Assign an agent's schedule to an organization. */
  assignAgentSchedule(slug: string, organizationId: string): Promise<AppState>;
  /** Hide the schedule migration notice. */
  dismissOrganizationMigrationNotice(): Promise<AppState>;
  /**
   * Disconnect a tenant. The organization is removed at once; if its
   * cleanup could not finish, the state lists it in `tenantCleanups`.
   */
  disconnectTenant(id: string): Promise<AppState>;
  /** Retry the cleanup of a disconnected organization listed in `tenantCleanups`. */
  retryTenantCleanup(id: string): Promise<AppState>;
  /**
   * Forget a remembered custom app registration. Tenants already
   * connected with it keep working.
   */
  removeSavedAppRegistration(
    clientId: string,
    directoryTenantId?: string,
  ): Promise<AppState>;
  getAgentManifest(slug: string): Promise<AgentManifestPreview | undefined>;
  /**
   * Persist per-install overrides for the named agent's
   * `definition.settings[]` block. Values are validated against the
   * manifest schema (type-coerced where it's a safe widening; rejected
   * with a thrown error otherwise). Unknown setting ids are dropped.
   */
  searchDirectory(slug: string, field: string, tenantId: string | null, query: string, ids: string[]): Promise<DirectoryLookup>;
  grantDirectoryAccess(slug: string, field: string, tenantId: string): Promise<AppState>;
  precheckAgent(slug: string, tenantId: string | null, settings: Record<string, unknown> | null): Promise<AgentSettingsPrecheck | null>;
  suggestAgentSettings(slug: string, tenantId: string, settings: Record<string, unknown>): Promise<AgentSettingsSuggestions>;
  updateAgentSettings(
    slug: string,
    values: Record<string, unknown>,
  ): Promise<AppState>;
  /**
   * Persist a per-install run schedule for the named agent. Pass `null`
   * to remove the schedule (i.e. revert to manual-only). The host's
   * scheduler fires the agent at the selected interval or calendar time; with OS scheduler
   * enabled, OpenAdminOS can run due schedules while the UI is closed.
  */
  updateAgentSchedule(slug: string, schedule: AgentScheduleInput | null): Promise<AppState>;
  /** Opens a fresh target and report preview. Only approval can start a resend. */
  reviewRunDelivery(runId: string, stepId: string): Promise<void>;
  /**
   * Persist per-agent Microsoft Teams delivery. Pass null to remove
   * the route. Delivery posts terminal run reports through the Teams
   * connector using either the connector default channel or the saved
   * per-agent channel.
   */
  updateAgentTeamsDelivery(
    slug: string,
    delivery: AgentTeamsDelivery | null,
  ): Promise<AppState>;
  /**
   * Persist per-agent WhatsApp Web delivery. Pass null to remove the
   * route. Delivery posts terminal run reports through the locally
   * linked WhatsApp Web session.
   */
  updateAgentWhatsAppWebDelivery(
    slug: string,
    delivery: AgentWhatsAppWebDelivery | null,
  ): Promise<AppState>;
  /**
   * Persist per-agent Outlook delivery. Pass null to remove the route.
   * Delivery sends terminal run reports through Microsoft Graph Mail.Send.
   */
  updateAgentOutlookDelivery(
    slug: string,
    delivery: AgentOutlookDelivery | null,
  ): Promise<AppState>;
  /**
   * Persist per-agent Slack delivery. Pass null to remove the route.
   * Delivery posts terminal run reports through the configured bot token.
   */
  updateAgentSlackDelivery(
    slug: string,
    delivery: AgentSlackDelivery | null,
  ): Promise<AppState>;
  /**
   * Persist per-agent Discord delivery. Pass null to remove the route.
   * Delivery posts terminal run reports through the configured webhook.
   */
  updateAgentDiscordDelivery(
    slug: string,
    delivery: AgentDiscordDelivery | null,
  ): Promise<AppState>;
  /**
   * Persist per-agent Signal delivery. Pass null to remove the route.
   * Delivery sends terminal run reports through local signal-cli or its
   * local REST bridge.
   */
  updateAgentSignalDelivery(
    slug: string,
    delivery: AgentSignalDelivery | null,
  ): Promise<AppState>;
  /**
   * Generate a draft `manifest.yaml` from a natural-language description
   * using the active LLM provider. Returns the YAML source as a string
   * — validation against the schema lives in the host but the renderer
   * may surface any validation errors raised. Throws if no LLM provider
   * is configured.
   */
  draftAgentManifest(prompt: string): Promise<AgentDraft>;
  /**
   * Validate edited `manifest.yaml` without saving it. Used by the
   * Build your own Agent review pane so users can correct YAML and
   * re-run the same schema / Graph catalogue checks the host enforces
   * during save.
   */
  validateAgentDraft(yamlSource: string, allowedSlug?: string): Promise<AgentDraft>;
  /**
   * Run host-side checks against an unsaved draft without executing
   * Graph queries or applying writes.
   */
  preflightAgentDraft(
    yamlSource: string,
    allowedSlug?: string,
  ): Promise<AgentDraftPreflightResult>;
  /**
   * Persist a user-authored agent (typically the output of
   * `draftAgentManifest` after the user has reviewed it) to the
   * writable user-agents directory. The agent appears in the registry
   * immediately, ready to install.
   */
  reviewDeviceCheck(request: DeviceCheckRequest): Promise<DeviceCheckReview>;
  saveDeviceCheck(request: DeviceCheckRequest, fingerprint: string): Promise<void>;
  dismissScheduleSuggestion(runId: string): Promise<void>;
  rehearseAgentNetwork?(action: RehearsalAction): Promise<RehearsalState>;
  saveAgentDraft(yamlSource: string): Promise<AppState>;
  /** Replace the manifest for an existing user-authored agent. */
  updateUserAgentDraft(slug: string, yamlSource: string): Promise<AppState>;
  /** Export an upstream-ready local folder for a draft. */
  exportAgentDraftBundle(yamlSource: string): Promise<ExportAgentBundleResult>;
  /**
   * Build the public community-submission payload and run blocking
   * checks. This does not create a GitHub issue.
   */
  prepareAgentCommunitySubmission(
    yamlSource: string,
    metadata: AgentCommunitySubmissionMetadata,
    allowedSlug?: string,
  ): Promise<AgentCommunitySubmissionReview>;
  /**
   * Submit a validated user-authored agent as a public GitHub issue.
   * The desktop app never receives GitHub credentials; the configured
   * OpenAdminOS web endpoint performs server-side issue creation.
   */
  submitAgentCommunitySubmission(
    yamlSource: string,
    metadata: AgentCommunitySubmissionMetadata,
    allowedSlug?: string,
  ): Promise<AgentCommunitySubmissionResult>;
  /**
   * Open an http/https URL in the user's default browser. Other
   * schemes are rejected by the host. Used for "open docs" / "view
   * source" affordances.
   */
  openExternal(url: string): Promise<void>;
  /**
   * Prompt the user for a save location and write the supplied text
   * content to it. Returns the chosen path or a cancelled flag.
   */
  saveTextFile(args: SaveTextFileArgs): Promise<SaveTextFileResult>;
  /**
   * Current auto-updater state. Used by the renderer to surface an
   * "update ready" banner without waiting for the native dialog.
   */
  getUpdateState(): Promise<UpdateState>;
  /** Retry the signed desktop update check immediately. */
  checkForUpdatesNow(): Promise<UpdateState>;
  /**
   * The release channel the desktop updater follows, and why it cannot be
   * changed on this install when it cannot.
   */
  getUpdateChannel(): Promise<UpdateChannelSettings>;
  /**
   * Switch between stable releases and nightly prereleases. Switching
   * discards a downloaded update from the other channel and checks the new
   * channel right away. Leaving nightly may install the current stable
   * release even when it is older than the installed nightly.
   */
  setUpdateChannel(channel: UpdateChannel): Promise<UpdateChannelSettings>;
  /**
   * Subscribe to auto-updater state changes. The supplied callback
   * fires whenever the main-process updater transitions states. The
   * returned function unsubscribes the listener.
   */
  onUpdateStateChanged(listener: (state: UpdateState) => void): () => void;
  /**
   * Subscribe to "focus this run" requests from the main process —
   * fired e.g. when the user clicks an OS-level run-completion
   * notification. The renderer should navigate to the named run.
   */
  onFocusRun(listener: (runId: string) => void): () => void;
  /**
   * Subscribe to navigation requests from the main process — e.g.
   * when the user picks an item from the native application menu.
   */
  onNavigate(listener: (path: string) => void): () => void;
  /** Subscribe to native-menu requests to open the renderer command palette. */
  onOpenCommandPalette(listener: () => void): () => void;
  /**
   * Trigger an immediate quit + install when the updater has a
   * downloaded update on disk. No-op otherwise.
   */
  applyUpdateNow(): Promise<void>;
}

export interface UpdateState {
  status:
    | "idle"
    | "checking"
    | "available"
    | "not-available"
    | "downloading"
    | "ready"
    | "error";
  version?: string;
  message?: string;
  progress?: number;
}

/** Stable releases, or nightly prereleases built from every merge to main. */
export type UpdateChannel = "stable" | "nightly";

/**
 * Why the channel cannot be changed: Linux packages update through the apt
 * repository or a manual download, Microsoft Store builds through the
 * Store, and development runs do not update.
 */
export type UpdateUnavailableReason = "linux" | "windows-store" | "development";

export interface UpdateChannelSettings {
  /**
   * The selected channel. Follows the installed build (a nightly build
   * defaults to nightly) until the admin picks one.
   */
  channel: UpdateChannel;
  unavailableReason?: UpdateUnavailableReason;
}

export interface SaveTextFileArgs {
  suggestedName: string;
  content: string;
  /** OS-level file type filter, e.g. `[{ name: "JSON", extensions: ["json"] }]`. */
  filters?: { name: string; extensions: string[] }[];
}

export interface SaveTextFileResult {
  canceled: boolean;
  filePath?: string;
}

export interface AgentDraftPreflightCheck {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
}

export interface AgentDraftPreflightResult {
  ok: boolean;
  checks: AgentDraftPreflightCheck[];
}

export type AgentCommunitySubmissionCheckStatus = "pass" | "fail" | "warn";

export interface AgentCommunitySubmissionMetadata {
  name: string;
  description: string;
  category: AgentCategory;
  maintainerName: string;
  supportUrl: string;
  licenseConfirmed: boolean;
  privacyNotes: string;
  changelog: string;
}

export interface AgentCommunitySubmissionCheck {
  id: string;
  label: string;
  status: AgentCommunitySubmissionCheckStatus;
  detail: string;
  fix?: string;
}

export interface AgentCommunitySubmissionPackage {
  manifestYaml: string;
  readmeMarkdown: string;
  metadataJson: string;
}

export interface AgentCommunitySubmissionReview {
  ok: boolean;
  checks: AgentCommunitySubmissionCheck[];
  issueTitle: string;
  issueBody: string;
  package: AgentCommunitySubmissionPackage;
}

export interface AgentCommunitySubmissionResult {
  issueUrl: string;
  issueNumber?: number;
}

export interface ExportAgentBundleResult {
  canceled: boolean;
  directoryPath?: string;
}

/**
 * Output of a draft-agent generation pass. The renderer feeds this
 * straight into a Manifest Preview (`kind: "agent-template"`) so the
 * user reviews the same surface they'd see post-install.
 */
export interface AgentDraft {
  /** Raw YAML emitted by the LLM. Always present. */
  yamlSource: string;
  /**
   * Parsed + schema-validated manifest. Only present when the YAML is
   * structurally valid; `validationErrors` populated otherwise.
   */
  manifest?: AgentTemplate;
  /** Empty when valid; one entry per schema violation otherwise. */
  validationErrors: string[];
}

/**
 * Renderer-friendly snapshot of an agent's manifest, used by the Agent
 * detail screen to render a transparency-first preview of what the
 * agent actually does. Every agent ships a declarative YAML pipeline;
 * `manifest` is the parsed structure and `sourceText` is the raw YAML
 * for the "View raw" affordance.
 */
export interface AgentManifestPreview {
  settingsPrecheck?: boolean;
  kind: "agent-template";
  registryPath?: string;
  isUserAuthored?: boolean;
  manifest: AgentTemplate;
  sourceText: string;
}

/** Host and renderer agree on the hardener's GET-only planning consent. */
export function hardenerReadScopes(manifest?: AgentTemplate): string[] {
  const allowed = new Set(["DeviceManagementRBAC.Read.All", "RoleManagement.Read.Directory", "GroupMember.Read.All", "User.Read.All"]);
  return [...new Set((manifest?.skills ?? []).flatMap(skill =>
    skill.format === "graph" && skill.settings.method === "GET"
      ? skill.settings.scopes.filter(scope => allowed.has(scope)) : []))];
}

export type AgentDefinition = AgentContract &
  Partial<Pick<RegistryAgentSummary, "registryId" | "registryPath" | "installs">>;

// ─── Agent Template types ─────────────────────────────────────────────────
//
// An Agent Template is a declarative YAML pipeline of steps (skills). The
// runtime interprets the manifest top-to-bottom; each step's output is
// stored under its `id` and available to later steps via templating
// (`{{ step_id.output }}`). No code execution — the only side effects an
// agent can have are the Graph calls and LLM calls it declares.

export type TemplateStepFormat = "graph" | "transform" | "llm" | "map" | "write" | "connector";

export interface GraphStep {
  id: string;
  format: "graph";
  label: string;
  detail?: string;
  settings: {
    method: GraphHttpMethod;
    path: string;
    select?: string[];
    /** Additional `$`-prefixed OData query params (filter, top, orderby, ...). */
    query?: Record<string, string>;
    /** Optional extra HTTP headers (e.g. `ConsistencyLevel: eventual`). */
    headers?: Record<string, string>;
    scopes: string[];
    /** For script reads only. Uses previously granted consent. */
    optionalScopes?: string[];
  };
}

export interface TransformStep {
  id: string;
  format: "transform";
  label: string;
  detail?: string;
  settings: Record<string, unknown> & { kind: string; source: string };
}

export interface LlmStep {
  id: string;
  format: "llm";
  label: string;
  detail?: string;
  /**
   * Optional gating expression. The interpreter supports the literal string
   * `ctx.llm.available` for v0.1 — when set, the skill is skipped (logged)
   * if no LLM provider is configured for the run.
   */
  when?: "ctx.llm.available";
  inputs?: Record<string, string>;
  settings: {
    system?: string;
    prompt: string;
    temperature?: number;
    maxTokens?: number;
  };
}

/**
 * Iterates over a source array and runs an inner pipeline once per item.
 * Used to express per-item LLM reasoning (e.g. risky sign-in triage,
 * stale-guest cleanup rationale) where the LLM needs to look at each
 * row individually with shared context.
 *
 * The current item is bound to `settings.as` inside each iteration. The
 * final sub-step's output is collected into an array as the map step's
 * own output. Sub-steps may reference outer-pipeline outputs too — the
 * inner context inherits from the outer context.
 */
export interface MapStep {
  id: string;
  format: "map";
  label: string;
  detail?: string;
  settings: {
    /** Liquid expression resolving to an array. */
    source: string;
    /** Variable name the current item is bound to inside `do`. */
    as: string;
    /** Inner pipeline; runs once per item. */
    do: TemplateStep[];
    /** Optional cap on the number of items processed (LLM-cost guard). */
    limit?: number;
  };
}

/**
 * Templated `WriteAction` definition. The runtime renders this template
 * once per `source` item to produce the `actions[]` of a `WritePlan`.
 * `metadata` carries handler-specific fields (e.g. `deviceId` for
 * `retire-managed-device`); the runtime's action-kind handler reads
 * those fields when executing the approved action.
 */
export interface WriteActionTemplate {
  label: string;
  description?: string;
  severity?: WriteActionSeverity;
  metadata?: Record<string, string>;
  /**
   * For `kind: "graph-write"`: the Graph request to send when this
   * action is approved. Path and body are templated per source item.
   * Body is optional (DELETE typically omits it; some POSTs do too).
   */
  request?: {
    method: WriteHttpMethod;
    path: string;
    body?: unknown;
  };
}

export type WriteHttpMethod = "POST" | "PATCH" | "PUT" | "DELETE";

/**
 * Produces a `WritePlan` from a pipeline state. The runtime pauses the
 * run at `awaiting-confirmation` after rendering the plan; on confirm,
 * the runtime iterates `plan.actions` and dispatches each one to the
 * handler registered for `settings.kind`. There is no separate "apply
 * step" in the YAML — the apply phase is implicit and lives in the
 * runtime's action-kind handler registry.
 */
export interface WriteStep {
  id: string;
  format: "write";
  label: string;
  detail?: string;
  settings: {
    /**
     * The action kind the runtime should dispatch each action to.
     * v0.1 supports: "retire-managed-device".
     */
    kind: string;
    /** Liquid expression that resolves to an array of items. */
    source: string;
    /** Per-item template applied to each `source` item. */
    actionTemplate: WriteActionTemplate;
    /**
     * The phrase the user must type verbatim to confirm. Templated
     * — usually parameterised on the action count, e.g.
     * `"RETIRE {{ items | size }} DEVICES"`.
     */
    confirmationPhrase: string;
    /** Optional plan-level summary. Templated. */
    summary?: string;
    /**
     * Graph scopes required to apply actions of this kind. Concatenated
     * with the scopes declared on graph steps when the runtime reports
     * the agent's effective scope set.
     */
    scopes?: string[];
  };
}

/**
 * Invokes a connector capability inside a YAML pipeline. The runtime
 * resolves `connector` against the agent's declared connector
 * requirements (typed `ctx.connectors[id]`) and calls the named
 * `capability` method with the templated `args` payload.
 *
 * Capability `kind` is read from the connector descriptor and gates
 * confirmation: `notify`+ capabilities trigger the preview-and-send
 * modal, `read` capabilities run inline.
 */
export interface ConnectorStep {
  id: string;
  format: "connector";
  label: string;
  detail?: string;
  /**
   * Optional gating expression. The interpreter supports the literal
   * string `ctx.connectors.<id>.available` for v0.1 — when set, the
   * step is skipped (logged) if the named connector was not built at
   * preflight (typically because it's declared as optional and the
   * user has not configured it).
   */
  when?: string;
  settings: {
    /** Connector id, must match an `AgentConnectorRequirement.id`. */
    connector: string;
    /** Capability id within the connector (kebab-case, e.g. 'post-channel-message'). */
    capability: string;
    /** Capability version (defaults to 1 if omitted). */
    version?: number;
    /**
     * Templated args passed to the capability method. Each leaf
     * string is run through the template engine before invocation.
     */
    args: Record<string, unknown>;
  };
}

export type TemplateStep =
  | GraphStep
  | TransformStep
  | LlmStep
  | MapStep
  | WriteStep
  | ConnectorStep;

export type AgentExecution =
  | { kind: "template" }
  | {
      kind: "script";
      sandbox: "mxc";
      entrypoint: string;
      containment?:
        | "process"
        | "vm"
        | "microvm"
        | "processcontainer"
        | "windows_sandbox"
        | "wslc"
        | "lxc"
        | "hyperlight"
        | "seatbelt"
        | "isolation_session"
        | "bubblewrap";
      timeoutMs?: number;
    };

export type TemplateTriggerKind = "manual" | "scheduled";

export interface TemplateTrigger {
  id: string;
  kind: TemplateTriggerKind;
  /** Only consulted when `kind: scheduled`; ignored in v0.1. */
  intervalSeconds?: number;
}

export const DIRECTORY_PICKER_SCOPES = {
  "entra-group": "GroupMember.Read.All",
  "entra-user": "User.Read.All",
  "intune-scope-tag": "DeviceManagementRBAC.Read.All",
} as const;

export type DirectoryPickerKind = keyof typeof DIRECTORY_PICKER_SCOPES;
export interface DirectoryChoice {
  id: string;
  label: string;
  detail?: string;
}
export type DirectoryLookup =
  | { status: "ok"; items: DirectoryChoice[] }
  | { status: "no-tenant" | "consent" | "error"; message: string };

export type MfaAccountNames =
  | { status: "ok"; accounts: { id: string; name: string }[] }
  | { status: "unavailable" | "permission" | "sign-in" | "error" };

export type AgentSettingsPrecheck =
  | { ok: true; summary: string; actionsCount: number; skipped: string[]; approvers?: number }
  | { ok: false; error: { field?: string; message: string } };
export type AgentSettingsSuggestions = Record<string, DirectoryChoice[]>;
export function agentSettingError(error: unknown): { field?: string; message: string } {
  const message = (error instanceof Error ? error.message : String(error))
    .replace(/^(?:Error invoking remote method '[^']+': )?(?:Error: )?updateAgentSettings(?:\([^)]+\))?: /, "");
  const field = error instanceof Error && "field" in error && typeof error.field === "string" ? error.field : undefined;
  return { message, ...(field ? { field } : {}) };
}
export interface SettingCondition {
  setting: string;
  includes: string | string[];
}

export function settingValues(value: unknown): string[] {
  return typeof value === "string" ? value.split(",").map(entry => entry.trim()).filter(Boolean) : [];
}

export function matchesSetting(condition: SettingCondition, values: Record<string, unknown>): boolean {
  const choices = settingValues(values[condition.setting]);
  const accepted = Array.isArray(condition.includes) ? condition.includes : [condition.includes];
  return accepted.some(value => choices.includes(value));
}

export function effectiveAgentSettings(declared: TemplateSetting[], overrides?: Record<string, unknown>) {
  return Object.fromEntries(declared.flatMap(({ id, default: fallback }) => {
    const value = Object.hasOwn(overrides ?? {}, id) ? overrides?.[id] ?? fallback : fallback;
    return value === undefined ? [] : [[id, value]];
  }));
}

export interface TemplateSetting {
  id: string;
  label: string;
  type: "string" | "integer" | "boolean";
  default?: unknown;
  description?: string;
  hint?: string;
  required?: boolean;
  options?: { value: string; label: string; description?: string }[];
  picker?: DirectoryPickerKind;
  multiple?: boolean;
  showWhen?: SettingCondition;
  requiredWhen?: SettingCondition;
}

export function settingSelectionError(setting: TemplateSetting, value: unknown): string | undefined {
  const choices = settingValues(value);
  if (!setting.options && !setting.picker) return;
  if (!setting.multiple && choices.length > 1) return "Choose one value.";
  if (setting.options && choices.some(choice => !setting.options?.some(option => option.value === choice))) {
    return "Choose one of the listed options.";
  }
}

export interface TemplateResult {
  summary: string;
  data?: Record<string, unknown>;
}

export interface AgentTemplate {
  descriptor: {
    id: string;
    name: string;
    description: string;
    version: string;
    /**
     * Minimum OpenAdminOS app version required to install/run this
     * manifest. Public registry agents must declare it so older apps
     * can show an upgrade prompt instead of attempting unsupported DSL.
     */
    minAppVersion?: string;
    changes?: string;
    author: AgentAuthor;
    category: AgentCategory;
    /**
     * Distribution tier. Optional in source manifests; defaults to
     * `agent` at parse time. Set to `dashboard` only for single-source
     * LLM-narrated reports — see {@link AgentTier}.
     */
    tier?: AgentTier;
    /**
     * Minimum Entra ID tier required for this agent's Graph calls to
     * return useful data. Optional in source manifests; defaults to
     * `free` at parse time. See {@link RequiredEntraTier}.
     */
    requiresEntraTier?: RequiredEntraTier;
    /**
     * Services this agent needs, for example `[intune]`. Required for
     * registry agents; the registry QA fails when a declared scope is not
     * covered by these services. `[]` only for an agent that declares no
     * Graph scopes beyond the baseline sign-in scopes. Derived from the
     * scopes when absent.
     */
    services?: ServiceId[];
    mode: AgentMode;
    writeLimits?: WriteLimits;
    preferredModel?: string;
    /**
     * Connector dependencies declared by this agent. Loaded into
     * `AgentContract.connectors` at manifest parse time; the runtime
     * preflights each entry against the host's registered connectors
     * before queuing the run.
     */
    connectors?: AgentConnectorRequirement[];
  };
  execution?: AgentExecution;
  skills: TemplateStep[];
  definition: {
    settings?: TemplateSetting[];
    triggers?: TemplateTrigger[];
    result: TemplateResult;
  };
}

export interface ManagedDeviceRecord {
  id: string;
  deviceName: string;
  userPrincipalName: string;
  operatingSystem: string;
  osVersion?: string;
  lastSyncDateTime: string;
  enrolledDateTime: string;
  complianceState: "compliant" | "noncompliant" | "unknown";
}

export interface RunGraphApi {
  listManagedDevices(): Promise<ManagedDeviceRecord[]>;
  /**
   * Calls `POST /deviceManagement/managedDevices/{managedDevice-id}/retire`.
   * Destructive — only invoke after the user has approved a `WritePlan`
   * via typed diff confirmation. The runtime's policy gating (tenant
   * connected) is surfaced via `RunContext.realWrites`; agents should
   * branch on that flag before calling this method.
   */
  retireManagedDevice(deviceId: string): Promise<void>;
  /**
   * Generic Graph GET. Used by the agent-template interpreter for any
   * path beyond the legacy hardcoded `/deviceManagement/managedDevices`
   * fast path. Returns the parsed JSON response body; callers are
   * expected to unwrap `value` for collection endpoints themselves.
   */
  request(input: GraphRequestInput): Promise<unknown>;
}

export interface GraphRequestInput {
  /** Host-selected, previously consented scopes for an optional read. */
  optionalScopes?: string[];
  method: "GET" | WriteHttpMethod;
  path: string;
  /** Map of `$select`, `$filter`, `$top`, etc. Encoded into the URL. */
  query?: Record<string, string>;
  /** Optional `ConsistencyLevel: eventual` etc. */
  headers?: Record<string, string>;
  /**
   * JSON-serializable body for POST/PATCH/PUT. Ignored for GET/DELETE.
   * Serialized with `JSON.stringify` and sent with
   * `Content-Type: application/json`.
   */
  body?: unknown;
  /**
   * Optional cancellation signal. When it aborts, the in-flight request
   * is abandoned and no retry is attempted, so a user pressing Stop is
   * never mistaken for a transient network fault.
   */
  signal?: AbortSignal;
}

export interface LlmImage {
  mimeType: "image/png";
  base64: string;
}

export interface LlmOptions {
  images?: readonly LlmImage[];
  /** Keep response pseudonyms for queries bound for a public reference. */
  preserveRedactionTokens?: boolean;
  prompt: string;
  system?: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  /**
   * Optional cancellation signal supplied by the host for user-initiated
   * stops. Providers should abort network/process work promptly when set.
   */
  signal?: AbortSignal;
  /**
   * Set by agent runs, which check the size before sending: a provider that
   * learns a context limit the request exceeds (for example a Modelfile pin
   * the run's own lookup missed) refuses with a ContextTooSmallError instead
   * of sending. Chat leaves it unset, so a provider may raise its context.
   */
  enforceContextWindow?: boolean;
  /** Host check of the destination immediately before each Ollama prompt request. */
  beforeOllamaSend?: () => Promise<void>;
  /** Host check before an Ollama adapter resends a request internally. */
  beforeOllamaResend?: () => Promise<void>;
}

export interface LlmTokenUsage {
  /** Tokens consumed parsing the prompt + system message. */
  promptTokens?: number;
  /** Tokens generated in the response. */
  completionTokens?: number;
  /** Sum of prompt + completion when known; some providers report only this. */
  totalTokens?: number;
  /** USD cost reported by the provider, never calculated from a price table. */
  costUsd?: number;
}

export interface LlmCompletion {
  text: string;
  model: string;
  tokenUsage?: LlmTokenUsage;
}

export interface LlmStreamChunk {
  delta: string;
  accumulated: string;
  done: boolean;
  model: string;
  /**
   * Populated by providers that emit token-count telemetry in their
   * final stream chunk (Ollama: `prompt_eval_count` + `eval_count`).
   * Earlier chunks omit this; consumers should only trust the last
   * chunk's value.
   */
  tokenUsage?: LlmTokenUsage;
}

export interface RunLlmApi {
  readonly available: boolean;
  readonly defaultModel?: string;
  /**
   * `stream()` yields text as the model writes it. Without it the adapter
   * yields the reply once at the end (Codex CLI), so callers that stream
   * only for live text use `complete()` instead.
   */
  readonly streamsIncrementally?: boolean;
  /**
   * Caller MUST check `available` first. When `available` is `false` both
   * `complete()` and `stream()` will throw before any I/O is performed.
   */
  complete(options: LlmOptions): Promise<LlmCompletion>;
  stream(options: LlmOptions): AsyncIterable<LlmStreamChunk>;
  /**
   * The context window in tokens that a request to `model` gets, when the
   * provider can report it. `undefined` means unknown, and callers then send
   * the request without a size check. Hosted providers leave this out.
   */
  contextWindow?(model?: string): Promise<number | undefined>;
  acceptsImages?(model?: string): Promise<boolean>;
  /**
   * Text this adapter appends to every system prompt, after a blank line
   * (for example approved self-training instructions). Size checks count it.
   */
  readonly systemSuffix?: string;
}

export type SandboxBrokerRequest =
  | SandboxGraphRequest
  | SandboxLlmRequest
  | SandboxConnectorRequest
  | SandboxWritePlanRequest
  | SandboxLogRequest;

export interface SandboxGraphRequest {
  id: string;
  method: "graph.request";
  params: GraphRequestInput;
}

export interface SandboxLlmRequest {
  id: string;
  method: "llm.complete";
  params: Omit<LlmOptions, "signal">;
}

export interface SandboxConnectorRequest {
  id: string;
  method: "connector.invoke";
  params: {
    connector: string;
    capability: string;
    args: Record<string, unknown>;
  };
}

export interface SandboxWritePlanRequest {
  id: string;
  method: "write.plan";
  params: WritePlan;
}

export interface SandboxLogRequest {
  id: string;
  method: "log";
  params: {
    level: RunLogLevel;
    message: string;
    metadata?: Record<string, unknown>;
  };
}

export type SandboxBrokerResponse =
  | {
      id: string;
      ok: true;
      result?: unknown;
    }
  | {
      id: string;
      ok: false;
      error: {
        message: string;
        code?: string;
        detail?: unknown;
      };
    };

export interface RunContextOptions {
  agent: AgentDefinition;
  providerId: ProviderId;
  model?: string;
}

export interface RunContext {
  /** Host-enforced planning-only execution. */
  dryRun?: boolean;
  officeTask?: OfficeTaskContext;
  /** Host cancellation. Check before starting additional work. */
  signal?: AbortSignal;
  agent: AgentDefinition;
  providerId: ProviderId;
  model?: string;
  graph: RunGraphApi;
  llm: RunLlmApi;
  /**
   * Egress connectors built for this run. Keyed by connector id; only the
   * connectors the agent declared in its manifest are populated. Required
   * connectors are guaranteed defined (preflight rejected the run
   * otherwise); optional connectors may be `undefined` and must be
   * checked before use.
   *
   * Connector packages augment `ConnectorRegistry` via TypeScript
   * declaration merging — `ctx.connectors.teams` is fully typed when
   * `@openadminos/connector-teams` is installed in the workspace.
   *
   * Optional in the type so the v0.1.x runtime (which has no connector
   * support yet) compiles unchanged. The v0.2 runtime always populates
   * this — call sites in agents that declare connectors can rely on it
   * because preflight rejects runs missing required connectors.
   */
  connectors?: ConnectorAccessor;
  /**
   * Resolved install-time settings. The host merges the user's persisted
   * overrides (from `AgentSummary.settings`) on top of the manifest's
   * declared defaults before building the context, so the interpreter
   * always sees a complete, type-coerced settings map.
   *
   * Code-based agents are free to read this map but may also ignore it.
   * The agent template interpreter consults it via `resolveSettings`.
   */
  settings?: Record<string, unknown>;
  /**
   * Whether write actions invoked via `ctx.graph.*` will hit real Graph.
   * True for normal production runs after typed diff confirmation.
   * Dry runs force this to false and block writes in the host; they
   * never execute a simulated apply. Tests may pass false to exercise
   * ordinary apply logic against fixtures without a tenant.
   */
  realWrites: boolean;
  log(level: RunLogLevel, message: string, metadata?: Record<string, unknown>): void;
  step<T>(
    label: string,
    detail: string | undefined,
    fn: () => Promise<T> | T,
  ): Promise<T>;
}

export interface AgentRunResult {
  summary: string;
  result?: unknown;
}

export type WriteActionSeverity = "default" | "destructive";

export interface WriteAction {
  id: string;
  /**
   * The runtime handler that applies this action, from its handler
   * registry ("graph-write", "retire-managed-device"). Apply skips an
   * action whose kind has no registered handler and records it as
   * failed; it is never applied. A handler may read only `request` and
   * `metadata`, never `id`, `label`, `description` or `severity`. The
   * check before apply compares reviewed and fresh plans by those two
   * fields alone, so a new handler that read anything else would let a
   * change slip past it.
   */
  kind: string;
  label: string;
  description?: string;
  severity?: WriteActionSeverity;
  metadata?: Record<string, unknown>;
  /**
   * For `graph-write` actions: the fully-rendered Graph request the
   * runtime will fire when the user approves the plan. Path and body
   * are already resolved against the source item; no further
   * templating happens at apply time.
   */
  request?: {
    method: WriteHttpMethod;
    path: string;
    body?: unknown;
  };
}

export interface WritePlan {
  summary: string;
  confirmationPhrase: string;
  actions: WriteAction[];
  skipped?: Array<{ id: string; label: string; reason: string }>;
}

export interface WritePlanRiskFlag {
  id: string;
  severity: "warn" | "danger";
  title: string;
  explanation: string;
  actionIds: string[];
}

export interface WritePlanRiskContext {
  /** Omit for host-generated plans that have no agent manifest. */
  graphOperations?: readonly GraphOperation[];
  /** Non-empty, confirmed plans for this agent and tenant, excluding this run. */
  historicalConfirmedActionCounts?: readonly number[];
}

export type WritePlanRiskAssessment =
  | { status: "complete"; flags: WritePlanRiskFlag[] }
  | { status: "failed"; reason: string };

export interface ReadAgentModule extends AgentDefinition {
  mode: "read";
  run(ctx: RunContext): Promise<AgentRunResult>;
}

export interface WriteAgentModule extends AgentDefinition {
  precheckSettings?(graph: RunGraphApi, settings: Record<string, unknown>): Promise<AgentSettingsPrecheck>;
  suggestSettings?(graph: RunGraphApi, settings: Record<string, unknown>, related: Record<string, unknown>): Promise<AgentSettingsSuggestions>;
  mode: "write";
  plan(ctx: RunContext): Promise<WritePlan>;
  apply(ctx: RunContext, plan: WritePlan): Promise<AgentRunResult>;
}

export type AgentModule = ReadAgentModule | WriteAgentModule;

// TODO(ugur): Entra ID token auth variant for Azure OpenAI is deferred to v0.4
// (needs app registration + scope design).
export const providerCatalog: readonly ProviderSummary[] = [
  {
    id: "ollama",
    name: "Ollama",
    description:
      "Run open-source models locally. Tenant data and prompts stay on this machine.",
    isLocal: true,
    status: "available",
    detail: "Waiting for connection check",
    models: [],
  },
  {
    id: "windows-ai",
    name: "Windows AI",
    description:
      "Use the Windows language model (Phi Silica on supported Copilot+ PCs). Prompts and answers stay on this device. Text only.",
    isLocal: true,
    status: "not-checked",
    detail: "Waiting for Windows AI availability check",
    models: [],
  },
  {
    id: "apple-foundation",
    name: "Apple Intelligence",
    description:
      "Use Apple's on-device Foundation Models framework on compatible Macs.",
    isLocal: true,
    status: "available",
    detail: "Waiting for Apple Intelligence availability check",
    models: [],
  },
  {
    id: "lm-studio",
    name: "LM Studio",
    description:
      "Use LM Studio's local OpenAI-compatible server. Prompts stay on this device when the endpoint is loopback.",
    isLocal: true,
    status: "available",
    detail: "Waiting for LM Studio server check",
    models: [],
  },
  {
    id: "lemonade",
    name: "Lemonade",
    description:
      "Use Lemonade Server's local OpenAI-compatible API. Prompts stay on this device when the endpoint is loopback.",
    isLocal: true,
    status: "available",
    detail: "Waiting for Lemonade server check",
    models: [],
  },
  {
    id: "machines",
    name: "Your machines",
    description: "Use models on machines you paired. Prompts leave this device only for those machines, over an encrypted link.",
    isLocal: true,
    status: "not-installed",
    models: [],
  },
  {
    id: "anthropic",
    name: "Claude Code",
    description:
      "Use Claude models through the local Claude Code CLI. Tenant prompts are sent to Anthropic's API when active.",
    isLocal: false,
    status: "available",
    detail: "Waiting for Claude Code CLI connection check",
    models: [],
  },
  {
    id: "openai",
    name: "Codex",
    description:
      "Hosted OpenAI models through the local Codex CLI. Tenant prompts leave this device when active.",
    isLocal: false,
    status: "available",
    detail: "Waiting for Codex CLI connection check",
    models: [],
  },
  {
    id: "copilot",
    name: "GitHub Copilot CLI",
    description: "Use models through the GitHub Copilot CLI and your existing account. Tenant prompts leave this device and are processed through GitHub Copilot when active.",
    isLocal: false,
    status: "available",
    detail: "Waiting for Copilot CLI connection check",
    models: [],
  },
  {
    id: "gemini",
    name: "Gemini CLI",
    description: "Use Gemini through the installed Gemini CLI. Tenant prompts are sent to Google's service when active.",
    isLocal: false,
    status: "available",
    detail: "Waiting for Gemini CLI connection check",
    models: [],
  },
  {
    id: "azure-openai",
    name: "Azure OpenAI",
    description:
      "Use your Azure OpenAI deployment. Tenant prompts are sent to your Azure resource's endpoint.",
    isLocal: false,
    status: "available",
    detail: "Waiting for Azure OpenAI configuration",
    models: [],
  },
];

export const OLLAMA_CLOUD_NAME = "Ollama Cloud";
export const OLLAMA_CLOUD_LOCATION = "Ollama Cloud · prompts processed on ollama.com";

/** A cloud tag can be present even if the server omitted remote metadata. */
export function isOllamaCloudModel(model: string | undefined): boolean {
  return Boolean(model && /[:-]cloud$/i.test(model.trim()));
}

export function isRemoteBackedModel(provider: Pick<ProviderSummary, "id" | "remoteModels">, model: string | undefined): boolean {
  return Boolean(model && (provider.remoteModels?.includes(model) || (provider.id === "ollama" && isOllamaCloudModel(model))));
}

export function hostedOllamaDestination(
  provider: Pick<ProviderSummary, "id" | "isLocal" | "remoteModels"> | undefined,
  model?: string,
): HostedOllamaDestination | undefined {
  if (provider?.id !== "ollama") return undefined;
  if (isRemoteBackedModel(provider, model)) return "ollama-cloud";
  return provider.isLocal ? undefined : "ollama-endpoint";
}

export function isOnDeviceModel(provider: Pick<ProviderSummary, "id" | "isLocal" | "remoteModels">, model: string | undefined): boolean {
  return provider.id !== "machines" && provider.isLocal && !isRemoteBackedModel(provider, model);
}

/** The trust identity of a selected model. The original summary describes the server. */
export function providerForModel(provider: ProviderSummary, model?: string): ProviderSummary;
export function providerForModel(provider: ProviderSummary | undefined, model?: string): ProviderSummary | undefined;
export function providerForModel(provider: ProviderSummary | undefined, model?: string): ProviderSummary | undefined {
  if (provider?.id === "ollama" && isRemoteBackedModel(provider, model)) {
    return { ...provider, name: OLLAMA_CLOUD_NAME, isLocal: false };
  }
  if (provider?.id === "machines" && model && provider.remoteMachinesByModel) {
    return { ...provider, remoteMachines: provider.remoteMachinesByModel[model] ?? [], machinePoolSelected: model.startsWith("pool/") };
  }
  return provider;
}

export function machineTrustLabel(provider: Pick<ProviderSummary, "remoteMachines" | "machinePoolSelected">): string {
  const machines = provider.remoteMachines ?? [];
  if (!machines.length) return "Local · Your paired machines";
  if (provider.machinePoolSelected) return `Local · Pooled across ${machines.length + 1} of your machines · Encrypted link`;
  return `Local · Runs on ${machines.join(", ")} · Encrypted link`;
}

export function machineTrustDetail(provider: Pick<ProviderSummary, "remoteMachines" | "machinePoolSelected">): string {
  const machines = provider.remoteMachines ?? [];
  if (!machines.length) return "Choose an available model on a paired machine.";
  return provider.machinePoolSelected
    ? `This device and ${machines.join(", ")} process the prompt. Derived activations travel to those paired machines over an encrypted link.`
    : `Prompts leave this device for ${machines.join(", ")} over an encrypted link.`;
}

export function activeModelProvider(
  provider: ProviderSummary,
  activeModelByProviderId?: Partial<Record<ProviderId, string>>,
): ProviderSummary;
export function activeModelProvider(
  provider: ProviderSummary | undefined,
  activeModelByProviderId?: Partial<Record<ProviderId, string>>,
): ProviderSummary | undefined;
export function activeModelProvider(
  provider: ProviderSummary | undefined,
  activeModelByProviderId?: Partial<Record<ProviderId, string>>,
): ProviderSummary | undefined {
  return providerForModel(provider, resolveProviderDefaultModel(provider, activeModelByProviderId).model);
}

export interface DeriveTrustStateInput {
  provider: ProviderSummary | undefined;
  activeTenant?: TenantRecord | undefined;
  model?: string | undefined;
}

export function resolveProviderDefaultModel(
  provider: ProviderSummary | undefined,
  activeModelByProviderId?: Partial<Record<ProviderId, string>> | undefined,
): ResolvedProviderModel {
  if (!provider) return { source: "unavailable" };
  const reportedModels = provider.models ?? [];
  const userPinned = activeModelByProviderId?.[provider.id];
  // A paired-machine model also identifies the destination. Losing it
  // must not redirect a prompt to a different machine.
  if (userPinned && (provider.id === "machines" || reportedModels.includes(userPinned))) {
    return { model: userPinned, source: "user-default" };
  }
  const providerDefault = provider.defaultModel ?? reportedModels[0];
  if (providerDefault) {
    return { model: providerDefault, source: "provider-default" };
  }
  return { source: "unavailable" };
}

export function resolveRunModel(input: {
  provider: ProviderSummary | undefined;
  activeModelByProviderId?: Partial<Record<ProviderId, string>> | undefined;
  preferredModel?: string | undefined;
  explicitModel?: string | undefined;
}): ResolvedProviderModel {
  const reportedModels = input.provider?.models ?? [];
  const explicitModel = input.explicitModel?.trim();
  if (
    explicitModel &&
    (input.provider?.id === "machines" || reportedModels.length === 0 || reportedModels.includes(explicitModel))
  ) {
    return { model: explicitModel, source: "explicit" };
  }

  const preferredModel = input.preferredModel?.trim();
  if (preferredModel && reportedModels.includes(preferredModel)) {
    return { model: preferredModel, source: "agent-preferred" };
  }

  return resolveProviderDefaultModel(input.provider, input.activeModelByProviderId);
}

export function deriveTrustState(
  providerOrInput: ProviderSummary | undefined | DeriveTrustStateInput,
  legacyTenant?: TenantRecord | undefined,
): TrustState {
  const isInputObject =
    providerOrInput !== undefined &&
    typeof providerOrInput === "object" &&
    "provider" in (providerOrInput as object);
  const endpoint = isInputObject
    ? (providerOrInput as DeriveTrustStateInput).provider
    : (providerOrInput as ProviderSummary | undefined);
  const activeTenant = isInputObject
    ? (providerOrInput as DeriveTrustStateInput).activeTenant
    : legacyTenant;
  const model = isInputObject
    ? (providerOrInput as DeriveTrustStateInput).model
    : undefined;
  const provider = providerForModel(endpoint, model);

  const tenantSegment = activeTenant
    ? `tenant ${activeTenant.displayName}`
    : "no tenant";
  const modelSegment = model ? ` · ${model}` : "";
  const modelDetail = model ? ` (${model})` : "";

  if (!provider) {
    const base: TrustState = {
      label: "Provider not configured",
      detail: "Select a provider before running agents.",
      isLocal: true,
    };
    if (activeTenant) base.tenantDisplayName = activeTenant.displayName;
    return base;
  }

  if (provider.id === "machines") {
    return {
      label: machineTrustLabel(provider),
      detail: machineTrustDetail(provider),
      isLocal: true,
      ...(activeTenant ? { tenantDisplayName: activeTenant.displayName } : {}),
    };
  }
  if (provider.isLocal) {
    const detail = activeTenant
      ? `Tenant data stays on this device. Prompts use ${provider.name}${modelDetail} locally.`
      : `Prompts use ${provider.name}${modelDetail} locally.`;
    const base: TrustState = {
      label: `Local ${provider.name}${modelSegment} · ${tenantSegment}`,
      detail,
      isLocal: true,
    };
    if (activeTenant) base.tenantDisplayName = activeTenant.displayName;
    return base;
  }

  const detail = provider.id === "ollama" && provider.name === OLLAMA_CLOUD_NAME
    ? `${activeTenant ? "Prompts and tenant data are" : "Prompts are"} sent to ollama.com for processing by Ollama Cloud.`
    : activeTenant
    ? `Tenant data is read from Microsoft Graph. Prompts are sent to ${provider.name}${modelDetail}.`
    : `Prompts are sent to ${provider.name}${modelDetail}.`;
  const base: TrustState = {
    label: `Hosted ${provider.name}${modelSegment} · ${tenantSegment}`,
    detail,
    isLocal: false,
  };
  if (activeTenant) base.tenantDisplayName = activeTenant.displayName;
  return base;
}

export function defineAgent<const TAgent extends AgentModule>(
  agent: TAgent,
): TAgent {
  return agent;
}

// ─── Connector abstraction ────────────────────────────────────────────────
//
// See docs/SPEC.md §2 "Connector abstraction" for the full design rationale,
// confirmation tiers, and trust model. The types below are the contract the
// runtime and per-connector packages implement against. No runtime injection
// yet — `RunContext.connectors` is optional and stays undefined in the
// v0.1.x runtime; the v0.2 runtime populates it after preflight.

export type ConnectorAuthSource =
  | "graph-delegated"
  | "graph-application"
  | "external";

export type CapabilityKind = "read" | "notify" | "mutating" | "destructive";

export interface ConnectorTrust {
  /**
   * Short label, e.g. "Microsoft Teams · {tenant}". The literal
   * `{tenant}` token is substituted by the runtime with the active
   * tenant's display name when surfacing this in the status strip.
   */
  label: string;
  /** One sentence on where data actually goes when capabilities are invoked. */
  detail: string;
  /** True for `graph-delegated` / `graph-application`; false for `external`. */
  staysInTenant: boolean;
}

export interface CapabilityDescriptor {
  /** Stable identifier, lowercase kebab-case. */
  id: string;
  /**
   * SemVer major version. Minor and patch increments are non-breaking
   * and do not require a new major. Agents pin a major via
   * `AgentConnectorRequirement.capabilities[].version`; the runtime
   * accepts any minor/patch of the same major.
   */
  version: number;
  kind: CapabilityKind;
  /**
   * Subset of `ConnectorDescriptor.scopes` required to invoke this
   * capability. Used to compute the MSAL consent set when the agent
   * is installed and to fail preflight with a precise missing-scope
   * error when consent is incomplete.
   */
  scopes: string[];
  /**
   * Optional per-capability overrides for the connector-level trust
   * label. Used when one capability has materially different egress
   * (e.g. a connector that both posts to Teams and opens a webhook).
   */
  trust?: Partial<ConnectorTrust>;
}

export interface ConnectorDescriptor {
  id: string;
  name: string;
  /** SemVer of the connector implementation. */
  version: string;
  authSource: ConnectorAuthSource;
  /** Union of every capability's scope set. Used for MSAL consent computation. */
  scopes: string[];
  capabilities: CapabilityDescriptor[];
  /**
   * JSON Schema (draft-07) describing per-install configuration. The
   * Connectors page renders the setup form from this schema — no
   * per-connector UI code is required for routine config like channel
   * pickers or instance URLs.
   */
  configSchema?: object;
  trust: ConnectorTrust;
}

export type ConnectorStatus =
  | "connected"
  | "needs-setup"
  | "needs-scope"
  | "error";

export interface ConnectorInstance<TCapabilities> {
  descriptor: ConnectorDescriptor;
  status: ConnectorStatus;
  capabilities: TCapabilities;
  /**
   * Cheap, side-effect-free reachability probe. Called at preflight; a
   * `healthy: false` result fails the run with the supplied message
   * surfaced as a designed remediation tile. `error` is the probe's own
   * error, kept as the cause of a preflight failure so a typed Graph denial
   * reaches the run record.
   */
  healthCheck(): Promise<{ healthy: boolean; message?: string; error?: unknown }>;
  /** Called once at run finish, success or failure. */
  dispose(): Promise<void>;
}

/**
 * Subset of the tenant session exposed to connectors. Connectors with
 * `authSource: "graph-delegated"` use `acquireTokenForScopes` to mint a
 * scoped Graph token. `external` connectors ignore the token surface
 * and read credentials from `ConnectorBuildContext.secrets` instead.
 */
export interface TenantSession {
  tenantId: string;
  username: string;
  /** Mints a Graph token covering the requested scope set. Implementations cache per scope set. */
  acquireTokenForScopes(scopes: string[]): Promise<string>;
  /** Same acquisition, retaining MSAL's actual granted scopes for error reporting. */
  acquireTokenWithScopes?(scopes: string[]): Promise<{ accessToken: string; scopes: string[] }>;
}

/**
 * Keychain-backed secret accessor. Connectors with
 * `authSource: "external"` read and write here under their own id
 * namespace. The runtime rejects access outside the connector's own
 * namespace; cross-connector secret leakage is structurally impossible.
 */
export interface SecretAccessor {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export interface ConnectorBuildContext {
  tenant: TenantSession;
  /** Validated against `ConnectorDescriptor.configSchema` before `build` is called. */
  config: Record<string, unknown>;
  secrets: SecretAccessor;
  log: (level: RunLogLevel, message: string, metadata?: Record<string, unknown>) => void;
  /**
   * Runtime-supplied idempotency key generator. Stable across retries
   * for the same `(stepId, iteration)`, so connectors that honor remote
   * idempotency (Graph `Idempotency-Key`, ServiceNow correlation IDs)
   * do not duplicate side effects when a step is re-executed after a
   * recoverable failure.
   */
  idempotencyKeyFor(stepId: string, iteration: number): string;
  /**
   * Host transport for every HTTP request the connector makes, including
   * retries. The desktop host passes one that refuses a request once the
   * organization the work runs for is being disconnected. Defaults to the
   * global fetch.
   */
  fetch?: typeof fetch;
  /**
   * Called immediately before a send over a transport that is not
   * `fetch`, such as a local CLI or a socket. Throws to refuse the send.
   */
  assertEgress?: () => void;
}

export interface ConnectorFactory<TCapabilities> {
  descriptor: ConnectorDescriptor;
  build(ctx: ConnectorBuildContext): Promise<ConnectorInstance<TCapabilities>>;
}

/**
 * Empty registry interface, populated by each connector package via
 * TypeScript declaration merging:
 *
 * ```ts
 * declare module '@openadminos/agent-sdk' {
 *   interface ConnectorRegistry {
 *     teams: TeamsConnectorCapabilities;
 *   }
 * }
 * ```
 *
 * `ConnectorAccessor` narrows to the augmented keys, so `ctx.connectors.teams`
 * is fully typed only when `@openadminos/connector-teams` is installed in
 * the workspace. The SDK has no awareness of the known connector list.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-interface
export interface ConnectorRegistry {}

/**
 * Typed accessor for `RunContext.connectors`. Required connectors are
 * guaranteed populated by preflight; optional connectors may be
 * `undefined` at access time and the agent must branch. Keys are
 * narrowed to the augmented `ConnectorRegistry` interface.
 */
export type ConnectorAccessor = {
  readonly [K in keyof ConnectorRegistry]?: ConnectorInstance<ConnectorRegistry[K]>;
};

export interface AgentConnectorRequirement {
  /**
   * Connector id as a plain string. Validated against the host's
   * registered connectors at manifest load — typed narrowing happens
   * at the `ctx.connectors[id]` access point, not here, so YAML
   * manifests can declare ids the consuming workspace doesn't statically
   * know about.
   */
  id: string;
  /**
   * Minimum acceptable connector implementation version (SemVer). The
   * runtime accepts any installed connector version that is `>= minVersion`
   * within the same major.
   */
  minVersion: string;
  capabilities: { id: string; version: number }[];
  /**
   * When `true`, preflight fails the run if the connector is
   * unconfigured or unhealthy. When `false`, `ctx.connectors[id]` may
   * be `undefined` at run time and the agent must branch on its
   * presence.
   */
  required: boolean;
}

// ─── Connector errors ─────────────────────────────────────────────────────
//
// Connector implementations throw these typed errors; the runtime maps
// `recovery` values to designed UI remediations. Generic `Error` throws
// are wrapped by the runtime in `ConnectorRemoteError` with
// `recovery: 'fatal'` so every failure has a designed state.

export { connectorFailedToConnect } from "./connector-transport.js";

export type ConnectorRecovery = "retry" | "reauth" | "reconfigure" | "fatal";

export interface ConnectorErrorArgs {
  connectorId: string;
  capabilityId?: string;
  cause?: unknown;
}

export abstract class ConnectorError extends Error {
  abstract readonly recovery: ConnectorRecovery;
  readonly connectorId: string;
  readonly capabilityId: string | undefined;

  constructor(message: string, args: ConnectorErrorArgs) {
    super(
      message,
      args.cause !== undefined ? { cause: args.cause } : undefined,
    );
    this.name = new.target.name;
    this.connectorId = args.connectorId;
    this.capabilityId = args.capabilityId;
  }
}

export class ConnectorAuthError extends ConnectorError {
  readonly recovery = "reauth" as const;
}

export interface ConnectorScopeErrorArgs extends ConnectorErrorArgs {
  missingScopes: string[];
}

export class ConnectorScopeError extends ConnectorError {
  readonly recovery = "reauth" as const;
  readonly missingScopes: readonly string[];

  constructor(message: string, args: ConnectorScopeErrorArgs) {
    super(message, args);
    this.missingScopes = [...args.missingScopes];
  }
}

export interface ConnectorRateLimitErrorArgs extends ConnectorErrorArgs {
  retryAfterMs: number;
}

export class ConnectorRateLimitError extends ConnectorError {
  readonly recovery = "retry" as const;
  readonly retryAfterMs: number;

  constructor(message: string, args: ConnectorRateLimitErrorArgs) {
    super(message, args);
    this.retryAfterMs = args.retryAfterMs;
  }
}

export class ConnectorNotConfiguredError extends ConnectorError {
  readonly recovery = "reconfigure" as const;
}

export interface ConnectorRemoteErrorArgs extends ConnectorErrorArgs {
  recovery: "retry" | "fatal";
  statusCode?: number;
}

export class ConnectorRemoteError extends ConnectorError {
  readonly recovery: "retry" | "fatal";
  readonly statusCode: number | undefined;

  constructor(message: string, args: ConnectorRemoteErrorArgs) {
    super(message, args);
    this.recovery = args.recovery;
    this.statusCode = args.statusCode;
  }
}

export class ConnectorValidationError extends ConnectorError {
  readonly recovery = "fatal" as const;
}

// ─── Connector audit ──────────────────────────────────────────────────────

export interface ConnectorAuditEntry {
  runId: string;
  stepId: string;
  /** Connector id, e.g. 'teams'. */
  connector: string;
  /** `${capabilityId}@${version}`, e.g. 'post-channel-message@1'. */
  capability: string;
  kind: CapabilityKind;
  idempotencyKey: string;
  /** Human-readable egress location, surfaced in the audit log export. */
  egressTarget: string;
  /** SHA-256 of the redacted args payload; used to detect duplicate sends. */
  argsDigest: string;
  status: "success" | "failure";
  durationMs: number;
  externalId?: string;
  externalUrl?: string;
  /** Subclass name of the thrown `ConnectorError`, when status is 'failure'. */
  errorClass?: string;
  errorMessage?: string;
}

/**
 * Symmetric counterpart to `defineAgent`. Locks the capability type at
 * the call site so connector packages can preserve full type
 * information for the registry augmentation pattern.
 */
export function defineConnector<TCapabilities>(
  factory: ConnectorFactory<TCapabilities>,
): ConnectorFactory<TCapabilities> {
  return factory;
}

/**
 * Wire-serializable payload sent from the main process to the
 * renderer when a `notify`/`mutating`/`destructive` capability is
 * about to fire. Fields mirror `ConnectorInvocationInfo` from the
 * runtime, plus a `requestId` the renderer echoes back in
 * `respondToConnectorConfirm`.
 */
export interface PendingConnectorConfirmation {
  requestId: string;
  reportResend?: boolean;
  runId: string;
  stepId: string;
  connectorId: string;
  connectorName: string;
  capability: CapabilityDescriptor;
  args: unknown;
  egressTarget: string;
  idempotencyKey: string;
  /**
   * Markdown source of the body. The modal renders this into a
   * Teams-equivalent React tree client-side (no innerHTML mount) so
   * the user sees a faithful approximation of how the message will
   * land in the destination.
   */
  bodyPreview?: string;
  /** Best-effort label for the egress target ("Team A · #it-ops"). */
  targetLabel?: string;
}

export type PendingConnectorDecision =
  | { approved: true }
  | { approved: false; reason: string };

/**
 * Renderer-facing summary of a registered connector. Surfaces the
 * descriptor plus any host-tracked state (persisted config, last
 * health-check outcome). The Connectors page consumes this directly.
 */
/** Lightweight team reference returned by `listConnectorTeams`. */
export interface ConnectorTeamRef {
  id: string;
  displayName: string;
}

/** Lightweight channel reference returned by `listConnectorChannels`. */
export interface ConnectorChannelRef {
  id: string;
  displayName: string;
  membershipType?: "standard" | "private" | "shared" | "unknown";
}

export interface ConnectorSummary {
  descriptor: ConnectorDescriptor;
  /**
   * Persisted per-install configuration. Validated against
   * `descriptor.configSchema` by the host before storage.
   */
  config: Record<string, unknown>;
  /**
   * Last known status. `unknown` means no health check has been
   * performed yet — the renderer surfaces this as a neutral pill
   * until the user clicks "Test connection".
   */
  status: ConnectorStatus | "unknown";
  lastTestedAt?: string;
  lastTestMessage?: string;
}

export * from "./hardware-profile.js";
export * from "./model-catalog.js";
export * from "./model-bandwidth.js";
export * from "./local-model-management.js";
