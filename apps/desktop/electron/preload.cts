const { contextBridge, ipcRenderer } = require("electron") as typeof import("electron");
import type {
  HostPlatform,
  LocalModelSnapshot,
  LocalModelRuntime,
  OpenAdminOSApi,
  AgentCommunitySubmissionMetadata,
  ExportAuditLogInput,
  PendingConnectorConfirmation,
  PendingConnectorDecision,
  ProviderId,
  SaveTextFileArgs,
  SetAzureOpenAIProviderConfigInput,
  SupportBundleInput,
  SupportIssuePreviewInput,
  SupportIssueSubmissionInput,
  StartRunOptions,
  UpdateChannel,
  UpdateState,
  IntuneChatStreamEvent,
  ModelScanProbe,
  MultiTenantChatStreamEvent,
} from "@openadminos/agent-sdk";

const platform: HostPlatform = detectPlatform();
const directChatStreams = new Set<string>();
const activeMultiTenantChatStreamIds = new Set<string>();

// did-finish-load can precede React's first effect. Keep the latest requested
// destination until the router has subscribed, including notification clicks.
const navigationListeners = new Set<(path: string) => void>();
let pendingNavigation: string | undefined;
ipcRenderer.on("openadminos:navigate", (_event, path: string) => {
  if (!navigationListeners.size) pendingNavigation = path;
  else for (const listener of navigationListeners) listener(path);
});

function detectPlatform(): HostPlatform {
  if (process.argv.includes("--openadminos-device-control-capture")) return "windows";
  if (process.argv.includes("--openadminos-mac-device-control-capture")) return "macos";
  const userAgent = navigator.userAgent.toLowerCase();
  if (userAgent.includes("mac os")) return "macos";
  if (userAgent.includes("windows")) return "windows";
  if (userAgent.includes("linux")) return "linux";
  return "unknown";
}

function chatDateTimeArgument(name: string): string | undefined {
  const prefix = `--openadminos-chat-${name}=`;
  return process.argv.find((argument) => argument.startsWith(prefix))?.slice(prefix.length);
}

const api: OpenAdminOSApi = {
  platform,
  chatDateTimeLocale: {
    locale: chatDateTimeArgument("locale"),
    timeZone: chatDateTimeArgument("time-zone"),
  },
  setAppearance: (theme) => ipcRenderer.invoke("openadminos:set-appearance", theme),
  getCompanionSnapshot: () =>
    ipcRenderer.invoke("openadminos:get-companion-snapshot"),
  getCompanionLaunchSettings: () =>
    ipcRenderer.invoke("openadminos:get-companion-launch-settings"),
  getAppState: () => ipcRenderer.invoke("openadminos:get-app-state"),
  getSchedulerLaunchSettings: () =>
    ipcRenderer.invoke("openadminos:get-scheduler-launch-settings"),
  getSandboxSettings: () =>
    ipcRenderer.invoke("openadminos:get-sandbox-settings"),
  getEnterpriseStatus: () =>
    ipcRenderer.invoke("openadminos:get-enterprise-status"),
  onEnterpriseStatusChanged: (listener: () => void) => {
    const wrapped = () => listener();
    ipcRenderer.on("openadminos:enterprise-status-changed", wrapped);
    return () => ipcRenderer.off("openadminos:enterprise-status-changed", wrapped);
  },
  invokeEnterprise: (name: string, input?: unknown) => {
    // Only the team features channels; the host checks the name again.
    if (typeof name !== "string" || !/^[a-z][a-z0-9-]{0,47}(?:\.[a-z][a-z0-9-]{0,47}){0,3}$/.test(name)) {
      return Promise.reject(new Error("A team features request needs a lower case name."));
    }
    return ipcRenderer.invoke(`openadminos-enterprise:${name}`, input ?? null);
  },
  getSchedulePlacements: () => ipcRenderer.invoke("openadminos:get-schedule-placements"),
  clearSchedulePlacement: (agentId: string) => ipcRenderer.invoke("openadminos:clear-schedule-placement", agentId),
  invokeEnterpriseUi: (name: string, input?: unknown) => {
    // Only the team features UI action channels; the host checks the input against the UI it gave.
    if (typeof name !== "string" || !/^[a-z][a-z0-9-]{0,47}(?:\.[a-z][a-z0-9-]{0,47}){0,3}$/.test(name)) {
      return Promise.reject(new Error("A team features action needs a lower case name."));
    }
    return ipcRenderer.invoke(`openadminos-enterprise-ui:${name}`, input ?? null);
  },
  getReleaseDiagnostics: () =>
    ipcRenderer.invoke("openadminos:get-release-diagnostics"),
  exportSupportBundle: (input: SupportBundleInput) =>
    ipcRenderer.invoke("openadminos:export-support-bundle", input),
  previewSupportIssue: (input: SupportIssuePreviewInput) =>
    ipcRenderer.invoke("openadminos:preview-support-issue", input),
  submitSupportIssue: (input: SupportIssueSubmissionInput) =>
    ipcRenderer.invoke("openadminos:submit-support-issue", input),
  writeClipboardText: (text: string) =>
    ipcRenderer.invoke("openadminos:write-clipboard-text", text),
  openMainWindow: (route?: string) =>
    ipcRenderer.invoke("openadminos:open-main-window", route),
  openCompanionDraft: (scope, content) =>
    ipcRenderer.invoke("openadminos:open-companion-draft", scope, content),
  takeCompanionDraft: (id, scope) =>
    ipcRenderer.invoke("openadminos:take-companion-draft", id, scope),
  finishCompanionDraft: (id, placed) =>
    ipcRenderer.invoke("openadminos:finish-companion-draft", id, placed),
  runDueReadSchedules: () =>
    ipcRenderer.invoke("openadminos:run-due-read-schedules"),
  setCompanionLaunchEnabled: (enabled: boolean) =>
    ipcRenderer.invoke("openadminos:set-companion-launch-enabled", enabled),
  setSandboxedCodeEnabled: (enabled: boolean) =>
    ipcRenderer.invoke("openadminos:set-sandboxed-code-enabled", enabled),
  setSchedulerLaunchEnabled: (enabled: boolean) =>
    ipcRenderer.invoke("openadminos:set-scheduler-launch-enabled", enabled),
  listAgents: () => ipcRenderer.invoke("openadminos:list-agents"),
  listInstalledAgents: () => ipcRenderer.invoke("openadminos:list-agents"),
  listRegistryAgents: () =>
    ipcRenderer.invoke("openadminos:list-registry-agents"),
  refreshRegistry: () => ipcRenderer.invoke("openadminos:refresh-registry"),
  setRegistrySource: (url: string, options?: { confirmExternalSource?: boolean }) =>
    ipcRenderer.invoke("openadminos:set-registry-source", url, options),
  setAutomaticNetworkRequestsEnabled: (enabled: boolean) =>
    ipcRenderer.invoke("openadminos:set-automatic-network-requests-enabled", enabled),
  setRegistryInstallCountsEnabled: (enabled: boolean) =>
    ipcRenderer.invoke("openadminos:set-registry-install-counts-enabled", enabled),
  listProviders: () => ipcRenderer.invoke("openadminos:list-providers"),
  startModelScan: (scanId?: string) => ipcRenderer.invoke("openadminos:model-scan", scanId),
  retryModelScanProbe: (providerId: ProviderId) => ipcRenderer.invoke("openadminos:model-scan-retry", providerId),
  recheckProvider: (providerId: ProviderId) => ipcRenderer.invoke("openadminos:recheck-provider", providerId),
  setupWindowsAi: () => ipcRenderer.invoke("openadminos:setup-windows-ai"),
  startLocalRuntime: (providerId: ProviderId) => ipcRenderer.invoke("openadminos:start-local-runtime", providerId),
  completeFirstRunScan: (options?: { microsoftStepPending?: boolean }) =>
    ipcRenderer.invoke("openadminos:complete-first-run-scan", options ? { microsoftStepPending: options.microsoftStepPending === true } : undefined),
  completeFirstRunMicrosoftStep: () => ipcRenderer.invoke("openadminos:complete-first-run-microsoft-step"),
  saveFirstRunCheckpoint: (checkpoint: unknown) => ipcRenderer.invoke("openadminos:save-first-run-checkpoint", checkpoint),
  dismissSampleDataRemovedNotice: () => ipcRenderer.invoke("openadminos:dismiss-sample-data-removed-notice"),
  refreshProviders: () => ipcRenderer.invoke("openadminos:refresh-providers"),
  setActiveProviderAndModel: (providerId: ProviderId, model: string) =>
    ipcRenderer.invoke("openadminos:set-active-provider-and-model", providerId, model),
  onModelScanProgress: (listener: (probe: ModelScanProbe, scanId?: string) => void): (() => void) => {
    const handler = (_event: unknown, payload: { scanId?: string; probe: ModelScanProbe }) => listener(payload.probe, payload.scanId);
    ipcRenderer.on("openadminos:model-scan-progress", handler);
    return () => {
      ipcRenderer.removeListener("openadminos:model-scan-progress", handler);
    };
  },
  testProvider: (providerId: ProviderId, model?: string) =>
    ipcRenderer.invoke("openadminos:test-provider", providerId, model),
  getAzureOpenAIConfig: () =>
    ipcRenderer.invoke("openadminos:get-azure-openai-config"),
  setAzureOpenAIConfig: (input: SetAzureOpenAIProviderConfigInput) =>
    ipcRenderer.invoke("openadminos:set-azure-openai-config", input),
  listIntuneChatConversations: () =>
    ipcRenderer.invoke("openadminos:list-intune-chat-conversations"),
  searchIntuneChatConversations: (query: string) =>
    ipcRenderer.invoke("openadminos:search-intune-chat-conversations", query),
  renameIntuneChatConversation: (conversationId: string, title: string) =>
    ipcRenderer.invoke(
      "openadminos:rename-intune-chat-conversation",
      conversationId,
      title,
    ),
  setIntuneChatConversationPinned: (conversationId: string, pinned: boolean) =>
    ipcRenderer.invoke(
      "openadminos:set-intune-chat-conversation-pinned",
      conversationId,
      pinned,
    ),
  deleteIntuneChatConversation: (conversationId: string) =>
    ipcRenderer.invoke("openadminos:delete-intune-chat-conversation", conversationId),
  getIntuneChatMessages: (conversationId: string) =>
    ipcRenderer.invoke("openadminos:get-intune-chat-messages", conversationId),
  sendIntuneChatMessage: (input) =>
    ipcRenderer.invoke("openadminos:send-intune-chat-message", input),
  openRunConversation: (runId: string) => ipcRenderer.invoke("openadminos:open-run-conversation", runId),
  previewRunEvidence: (conversationId: string, runId: string) =>
    ipcRenderer.invoke("openadminos:preview-run-evidence", conversationId, runId),
  prepareRunEvidenceConsent: (conversationId, content, selection) =>
    ipcRenderer.invoke("openadminos:prepare-run-evidence-consent", conversationId, content, selection),
  previewIntuneChatSend: (input: { content: string }) =>
    ipcRenderer.invoke("openadminos:preview-intune-chat-send", input),
  getProviderDestination: (providerId: ProviderId) =>
    ipcRenderer.invoke("openadminos:get-provider-destination", providerId),
  getLocalModelRecommendations: (refreshHardware?: boolean, runtime?: LocalModelRuntime) =>
    ipcRenderer.invoke("openadminos:get-local-model-recommendations", refreshHardware, runtime),
  refreshLocalModelCatalog: () => ipcRenderer.invoke("openadminos:refresh-local-model-catalog"),
  startLocalModelAction: (ref, action, runtime, version) =>
    ipcRenderer.invoke("openadminos:start-local-model-action", ref, action, runtime, version),
  cancelLocalModelAction: (ref: string, runtime?: LocalModelRuntime) =>
    ipcRenderer.invoke("openadminos:cancel-local-model-action", ref, runtime),
  onLocalModelChange: (listener: (snapshot: LocalModelSnapshot) => void) => {
    const handler = (_event: unknown, snapshot: LocalModelSnapshot) => listener(snapshot);
    ipcRenderer.on("openadminos:local-model-change", handler);
    return () => { ipcRenderer.removeListener("openadminos:local-model-change", handler); };
  },
  getModelFitContextWindow: (providerId: ProviderId, model: string) =>
    ipcRenderer.invoke("openadminos:get-model-fit-context-window", providerId, model),
  getChatAttempts: () => ipcRenderer.invoke("openadminos:get-chat-attempts"),
  onChatAttemptsChanged: (listener) => {
    // This frame already receives ordered deltas for its own sends. A new
    // frame starts with an empty set and asks main for the latest snapshot.
    const handler = (_event: unknown, change: { streamId: string; revision: number }) => {
      if (!directChatStreams.has(change.streamId)) listener(change.revision);
    };
    ipcRenderer.on("openadminos:chat-attempts-changed", handler);
    return () => { ipcRenderer.off("openadminos:chat-attempts-changed", handler); };
  },
  streamIntuneChatMessage: async (input, onEvent, options) => {
    const streamId = options?.streamId ?? crypto.randomUUID();
    if (directChatStreams.has(streamId)) throw new Error("This answer is already running. Check its conversation.");
    directChatStreams.add(streamId);
    let finish!: () => void;
    const terminal = new Promise<void>((resolve) => { finish = resolve; });
    const handler = (_event: unknown, payload: { streamId: string; event: IntuneChatStreamEvent }) => {
      if (payload.streamId !== streamId) return;
      if ("result" in payload.event) finish();
      onEvent(payload.event);
    };
    ipcRenderer.on("openadminos:intune-chat-stream-event", handler);
    try {
      const result = await ipcRenderer.invoke("openadminos:stream-intune-chat-message", streamId, input);
      // Electron can deliver the invoke reply before the last progress message.
      await terminal;
      return result;
    } finally {
      directChatStreams.delete(streamId);
      ipcRenderer.removeListener("openadminos:intune-chat-stream-event", handler);
    }
  },
  cancelIntuneChatStream: (streamId) => ipcRenderer.invoke("openadminos:cancel-intune-chat-stream", streamId),
  listTenantGroups: () => ipcRenderer.invoke("openadminos:list-tenant-groups"),
  saveTenantGroup: (input) =>
    ipcRenderer.invoke("openadminos:save-tenant-group", input),
  deleteTenantGroup: (id: string) =>
    ipcRenderer.invoke("openadminos:delete-tenant-group", id),
  listSavedMultiTenantQueries: () =>
    ipcRenderer.invoke("openadminos:list-saved-multi-tenant-queries"),
  preflightMultiTenantIntuneChat: (input) =>
    ipcRenderer.invoke("openadminos:preflight-multi-tenant-intune-chat", input),
  runMultiTenantIntuneChat: (input) =>
    ipcRenderer.invoke("openadminos:run-multi-tenant-intune-chat", input),
  streamMultiTenantIntuneChat: (input, onEvent) => {
    const streamId = crypto.randomUUID();
    let cleanedUp = false;
    let terminalEventSeen = false;
    activeMultiTenantChatStreamIds.add(streamId);
    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      activeMultiTenantChatStreamIds.delete(streamId);
      ipcRenderer.removeListener(
        "openadminos:multi-tenant-chat-stream-event",
        handler,
      );
    };
    const handler = (
      _event: unknown,
      payload: { streamId: string; event: MultiTenantChatStreamEvent },
    ) => {
      if (payload.streamId === streamId) {
        onEvent(payload.event);
        if (
          payload.event.type === "completed" ||
          payload.event.type === "failed" ||
          payload.event.type === "cancelled"
        ) {
          terminalEventSeen = true;
          window.setTimeout(cleanup, 0);
        }
      }
    };
    ipcRenderer.on("openadminos:multi-tenant-chat-stream-event", handler);
    return ipcRenderer
      .invoke("openadminos:stream-multi-tenant-intune-chat", streamId, input)
      .finally(() => {
        if (!terminalEventSeen) {
          window.setTimeout(cleanup, 1000);
        }
      });
  },
  cancelMultiTenantIntuneChatStream: async () => {
    const streamIds = [...activeMultiTenantChatStreamIds];
    await Promise.all(
      streamIds.map((streamId) =>
        ipcRenderer.invoke(
          "openadminos:cancel-multi-tenant-intune-chat-stream",
          streamId,
        ),
      ),
    );
  },
  listMultiTenantChatJobs: () =>
    ipcRenderer.invoke("openadminos:list-multi-tenant-chat-jobs"),
  getMultiTenantChatJob: (id: string) =>
    ipcRenderer.invoke("openadminos:get-multi-tenant-chat-job", id),
  queueMultiTenantAgentBatch: (input) =>
    ipcRenderer.invoke("openadminos:queue-multi-tenant-agent-batch", input),
  listMultiTenantAgentBatches: () =>
    ipcRenderer.invoke("openadminos:list-multi-tenant-agent-batches"),
  getMultiTenantAgentBatch: (id: string) =>
    ipcRenderer.invoke("openadminos:get-multi-tenant-agent-batch", id),
  nova: (input, onActivity, onAudio) => {
    if (input.action === "speak" && onAudio) {
      const streamId = crypto.randomUUID();
      const handler = (_event: unknown, payload: { streamId: string; wav: Uint8Array; remainingText?: string }) => {
        if (payload.streamId === streamId) onAudio(payload.wav, payload.remainingText);
      };
      ipcRenderer.on("openadminos:nova-audio", handler);
      return ipcRenderer.invoke("openadminos:nova", input, streamId)
        .finally(() => ipcRenderer.removeListener("openadminos:nova-audio", handler));
    }
    if (!onActivity || input.action !== "answer") return ipcRenderer.invoke("openadminos:nova", input);
    const streamId = crypto.randomUUID();
    const handler = (_event: unknown, payload: { streamId: string; activity: import("@openadminos/agent-sdk").NovaActivity }) => {
      if (payload.streamId === streamId) onActivity(payload.activity);
    };
    ipcRenderer.on("openadminos:nova-activity", handler);
    return ipcRenderer.invoke("openadminos:nova", input, streamId)
      .finally(() => ipcRenderer.removeListener("openadminos:nova-activity", handler));
  },
  dictate: (audio, onDownload) => {
    const notify = (_event: unknown, language: string) => onDownload?.(language);
    ipcRenderer.on("openadminos:dictation-download", notify);
    return ipcRenderer.invoke("openadminos:dictate", audio)
      .finally(() => ipcRenderer.removeListener("openadminos:dictation-download", notify));
  },
  cancelDictation: () => ipcRenderer.invoke("openadminos:cancel-dictation"),
  novaScreen: request => ipcRenderer.invoke("openadminos:nova-screen", request),
  novaWindow: (action, conversation) => ipcRenderer.invoke("openadminos:nova-window", action, conversation),
  novaProfile: (request) => ipcRenderer.invoke("openadminos:nova-profile", request),
  novaRecords: (request) => ipcRenderer.invoke("openadminos:nova-records", request),
  startGraphCachePreload: (options) => ipcRenderer.invoke("openadminos:start-graph-cache-preload", options),
  cancelGraphCachePreload: (tenantId) => ipcRenderer.invoke("openadminos:cancel-graph-cache-preload", tenantId),
  refreshGraphCache: (options) =>
    ipcRenderer.invoke("openadminos:refresh-graph-cache", options),
  readGraphCacheRow: (input) => ipcRenderer.invoke("openadminos:read-graph-cache-row", input),
  browseGraphCache: (input) => ipcRenderer.invoke("openadminos:browse-graph-cache", input),
  getGraphCacheStatus: (tenantId?: string) =>
    ipcRenderer.invoke("openadminos:get-graph-cache-status", tenantId),
  getDriftTimeline: (input) =>
    ipcRenderer.invoke("openadminos:get-drift-timeline", input),
  getDriftEntryDetail: (input) =>
    ipcRenderer.invoke("openadminos:get-drift-entry-detail", input),
  getDriftObjectHistory: (input) =>
    ipcRenderer.invoke("openadminos:get-drift-object-history", input),
  getDriftStatus: (tenantId: string) =>
    ipcRenderer.invoke("openadminos:get-drift-status", tenantId),
  listDriftBaselines: (input) =>
    ipcRenderer.invoke("openadminos:list-drift-baselines", input),
  createDriftBaseline: (input) =>
    ipcRenderer.invoke("openadminos:create-drift-baseline", input),
  renameDriftBaseline: (input) =>
    ipcRenderer.invoke("openadminos:rename-drift-baseline", input),
  retireDriftBaseline: (input) =>
    ipcRenderer.invoke("openadminos:retire-drift-baseline", input),
  getDriftBaselineDrift: (input) =>
    ipcRenderer.invoke("openadminos:get-drift-baseline-drift", input),
  getDriftTimeCompare: (input) =>
    ipcRenderer.invoke("openadminos:get-drift-time-compare", input),
  getDriftTenantCompare: (input) =>
    ipcRenderer.invoke("openadminos:get-drift-tenant-compare", input),
  startBaselineRollback: (input) =>
    ipcRenderer.invoke("openadminos:start-baseline-rollback", input),
  getFleetDriftStatus: (input) =>
    ipcRenderer.invoke("openadminos:get-fleet-drift-status", input),
  getRetrievalStatus: () =>
    ipcRenderer.invoke("openadminos:get-retrieval-status"),
  refreshRetrievalIndex: () =>
    ipcRenderer.invoke("openadminos:refresh-retrieval-index"),
  installRetrievalIndex: (input) =>
    ipcRenderer.invoke("openadminos:install-retrieval-index", input),
  getRetrievalAutoInstall: () =>
    ipcRenderer.invoke("openadminos:get-retrieval-auto-install"),
  setRetrievalAutoInstall: (enabled: boolean) =>
    ipcRenderer.invoke("openadminos:set-retrieval-auto-install", enabled),
  listMachines: () => ipcRenderer.invoke("openadminos:list-machines"),
  listMachineAddresses: () => ipcRenderer.invoke("openadminos:list-machine-addresses"),
  pickMachinePoolModel: () => ipcRenderer.invoke("openadminos:pick-machine-pool-model"),
  startMachinePool: (input) => ipcRenderer.invoke("openadminos:start-machine-pool", input),
  stopMachinePool: () => ipcRenderer.invoke("openadminos:stop-machine-pool"),
  getMachinePoolStatus: () => ipcRenderer.invoke("openadminos:get-machine-pool-status"),
  getMachinesStatus: () => ipcRenderer.invoke("openadminos:get-machines-status"),
  enableMachineSharing: (input) => ipcRenderer.invoke("openadminos:enable-machine-sharing", input),
  disableMachineSharing: () => ipcRenderer.invoke("openadminos:disable-machine-sharing"),
  createMachinePairingToken: () => ipcRenderer.invoke("openadminos:create-machine-pairing-token"),
  addMachineFromToken: (token) => ipcRenderer.invoke("openadminos:add-machine-from-token", token),
  removeMachine: (id) => ipcRenderer.invoke("openadminos:remove-machine", id),
  getGatewayStatus: () => ipcRenderer.invoke("openadminos:get-gateway-status"),
  getDesktopMcpSetupStatus: () => ipcRenderer.invoke("openadminos:get-desktop-mcp-setup-status"),
  openDesktopMcpClientSetup: (client) => ipcRenderer.invoke("openadminos:open-desktop-mcp-client-setup", client),
  enableGateway: (input) => ipcRenderer.invoke("openadminos:enable-gateway", input),
  disableGateway: () => ipcRenderer.invoke("openadminos:disable-gateway"),
  pairGatewayClient: (input) =>
    ipcRenderer.invoke("openadminos:pair-gateway-client", input),
  setGatewayClientDeviceControl: (clientId, enabled) => ipcRenderer.invoke("openadminos:set-gateway-client-device-control", clientId, enabled),
  revokeGatewayClient: (clientId: string) =>
    ipcRenderer.invoke("openadminos:revoke-gateway-client", clientId),
  installMcpServer: (serverId, acknowledged) =>
    ipcRenderer.invoke("openadminos:install-mcp-server", serverId, acknowledged),
  showDeviceControlConfirmation: () => ipcRenderer.invoke("openadminos:show-device-control-confirmation"),
  listDeviceControlApprovals: () => ipcRenderer.invoke("openadminos:list-device-control-approvals"),
  listDeviceControlClickConfirmations: () => ipcRenderer.invoke("openadminos:list-device-control-click-confirmations"),
  listDeviceControlPermissionNotices: () => ipcRenderer.invoke("openadminos:list-device-control-permission-notices"),
  openDeviceControlPermissionSettings: (permission) => ipcRenderer.invoke("openadminos:open-device-control-permission-settings", permission),
  recheckDeviceControlPermissions: (id) => ipcRenderer.invoke("openadminos:recheck-device-control-permissions", id),
  listDeviceControlCaptureConsents: () => ipcRenderer.invoke("openadminos:list-device-control-capture-consents"),
  listDeviceControlActionConfirmations: () => ipcRenderer.invoke("openadminos:list-device-control-action-confirmations"),
  listDeviceControlSessions: () => ipcRenderer.invoke("openadminos:list-device-control-sessions"),
  stopDeviceControlSession: (id) => ipcRenderer.invoke("openadminos:stop-device-control-session", id),
  getDeviceControlIntroSeen: () => ipcRenderer.invoke("openadminos:get-device-control-intro-seen"),
  setDeviceControlIntroSeen: () => ipcRenderer.invoke("openadminos:set-device-control-intro-seen"),
  onDeviceControlStateChanged: (listener) => {
    const handler = () => listener();
    ipcRenderer.on("openadminos:device-control-state-changed", handler);
    return () => { ipcRenderer.removeListener("openadminos:device-control-state-changed", handler); };
  },
  checkMcpServer: (serverId: string) =>
    ipcRenderer.invoke("openadminos:check-mcp-server", serverId),
  uninstallMcpServer: (serverId: string) =>
    ipcRenderer.invoke("openadminos:uninstall-mcp-server", serverId),
  setMcpServerEnabled: (serverId: string, enabled: boolean) =>
    ipcRenderer.invoke("openadminos:set-mcp-server-enabled", serverId, enabled),
  listSophosTargets: (organizationId: string, search: string) =>
    ipcRenderer.invoke("openadminos:list-sophos-targets", organizationId, search),
  prepareSophosChange: (input: unknown) => ipcRenderer.invoke("openadminos:prepare-sophos-change", input),
  connectSophos: (input: unknown) => ipcRenderer.invoke("openadminos:connect-sophos", input),
  testSophos: (organizationId: string) => ipcRenderer.invoke("openadminos:test-sophos", organizationId),
  disconnectSophos: (organizationId: string) => ipcRenderer.invoke("openadminos:disconnect-sophos", organizationId),
  connectSplashtop: (input: unknown) =>
    ipcRenderer.invoke("openadminos:connect-splashtop", input),
  testSplashtop: (organizationId: string) =>
    ipcRenderer.invoke("openadminos:test-splashtop", organizationId),
  rotateSplashtopToken: (input: unknown) =>
    ipcRenderer.invoke("openadminos:rotate-splashtop-token", input),
  disconnectSplashtop: (organizationId: string) =>
    ipcRenderer.invoke("openadminos:disconnect-splashtop", organizationId),
  listSplashtopChangeTargets: (organizationId: string, kind: string) =>
    ipcRenderer.invoke("openadminos:list-splashtop-change-targets", organizationId, kind),
  prepareSplashtopChange: (input: unknown) =>
    ipcRenderer.invoke("openadminos:prepare-splashtop-change", input),
  exportDriftBaseline: (input) =>
    ipcRenderer.invoke("openadminos:export-drift-baseline", input),
  readDriftBundleFile: () =>
    ipcRenderer.invoke("openadminos:read-drift-bundle-file"),
  getDriftBundleCompare: (input) =>
    ipcRenderer.invoke("openadminos:get-drift-bundle-compare", input),
  getGraphCacheRefreshSchedule: (tenantId?: string) =>
    ipcRenderer.invoke("openadminos:get-graph-cache-refresh-schedule", tenantId),
  setGraphCacheRefreshSchedule: (input) =>
    ipcRenderer.invoke("openadminos:set-graph-cache-refresh-schedule", input),
  getLocalDataSummary: (tenantId?: string) =>
    ipcRenderer.invoke("openadminos:get-local-data-summary", tenantId),
  clearIntuneChatHistory: () =>
    ipcRenderer.invoke("openadminos:clear-intune-chat-history"),
  clearGraphCache: (tenantId?: string) =>
    ipcRenderer.invoke("openadminos:clear-graph-cache", tenantId),
  getLocalResetInfo: () => ipcRenderer.invoke("openadminos:get-local-reset-info"),
  resetOpenAdminOS: (confirmation: string) =>
    ipcRenderer.invoke("openadminos:reset-openadminos", confirmation),
  getLocalResetReport: () => ipcRenderer.invoke("openadminos:get-local-reset-report"),
  dismissLocalResetReport: () => ipcRenderer.invoke("openadminos:dismiss-local-reset-report"),
  retryLocalReset: () => ipcRenderer.invoke("openadminos:retry-local-reset"),
  showLocalResetDataFolder: () => ipcRenderer.invoke("openadminos:show-local-reset-data-folder"),
  quitAfterIncompleteReset: () => ipcRenderer.invoke("openadminos:quit-after-incomplete-reset"),
  getRunHistoryRetentionSettings: () =>
    ipcRenderer.invoke("openadminos:get-run-history-retention-settings"),
  setRunHistoryRetentionSettings: (input) =>
    ipcRenderer.invoke("openadminos:set-run-history-retention-settings", input),
  pruneRunHistoryNow: () =>
    ipcRenderer.invoke("openadminos:prune-run-history-now"),
  getDriftRetentionSettings: () =>
    ipcRenderer.invoke("openadminos:get-drift-retention-settings"),
  setDriftRetentionSettings: (input) =>
    ipcRenderer.invoke("openadminos:set-drift-retention-settings", input),
  pruneDriftHistoryNow: () =>
    ipcRenderer.invoke("openadminos:prune-drift-history-now"),
  exportAuditLog: (input: ExportAuditLogInput) =>
    ipcRenderer.invoke("openadminos:export-audit-log", input),
  getAuditLogStatus: () =>
    ipcRenderer.invoke("openadminos:get-audit-log-status"),
  getChatInvestigationSettings: () =>
    ipcRenderer.invoke("openadminos:get-chat-investigation-settings"),
  setChatInvestigationMode: (mode) =>
    ipcRenderer.invoke("openadminos:set-chat-investigation-mode", mode),
  setRedaction: (input) => ipcRenderer.invoke("openadminos:set-redaction", input),
  getSelfTrainingSettings: () =>
    ipcRenderer.invoke("openadminos:get-self-training-settings"),
  setSelfTrainingEnabled: (enabled: boolean) =>
    ipcRenderer.invoke("openadminos:set-self-training-enabled", enabled),
  listSelfTrainingSuggestions: (status) =>
    ipcRenderer.invoke("openadminos:list-self-training-suggestions", status),
  approveSelfTrainingSuggestion: (id: string) =>
    ipcRenderer.invoke("openadminos:approve-self-training-suggestion", id),
  rejectSelfTrainingSuggestion: (id: string) =>
    ipcRenderer.invoke("openadminos:reject-self-training-suggestion", id),
  resetSelfTrainingSuggestions: (input) =>
    ipcRenderer.invoke("openadminos:reset-self-training-suggestions", input),
  listWorkspaces: (tenantId?: string) =>
    ipcRenderer.invoke("openadminos:list-workspaces", tenantId),
  getWorkspace: (id: string) => ipcRenderer.invoke("openadminos:get-workspace", id),
  createWorkspace: (input) =>
    ipcRenderer.invoke("openadminos:create-workspace", input),
  updateWorkspace: (id, input) =>
    ipcRenderer.invoke("openadminos:update-workspace", id, input),
  archiveWorkspace: (id: string) =>
    ipcRenderer.invoke("openadminos:archive-workspace", id),
  deleteWorkspace: (id: string) =>
    ipcRenderer.invoke("openadminos:delete-workspace", id),
  addWorkspaceNote: (workspaceId: string, content: string) =>
    ipcRenderer.invoke("openadminos:add-workspace-note", workspaceId, content),
  updateWorkspaceNote: (noteId: string, content: string) =>
    ipcRenderer.invoke("openadminos:update-workspace-note", noteId, content),
  pinWorkspaceEvidence: (input) =>
    ipcRenderer.invoke("openadminos:pin-workspace-evidence", input),
  linkWorkspaceConversation: (workspaceId: string, conversationId: string) =>
    ipcRenderer.invoke(
      "openadminos:link-workspace-conversation",
      workspaceId,
      conversationId,
    ),
  linkWorkspaceRun: (workspaceId: string, runId: string) =>
    ipcRenderer.invoke("openadminos:link-workspace-run", workspaceId, runId),
  importMultiTenantResultToWorkspaces: (input) =>
    ipcRenderer.invoke("openadminos:import-multi-tenant-result-to-workspaces", input),
  exportWorkspaceDossier: (id: string) =>
    ipcRenderer.invoke("openadminos:export-workspace-dossier", id),
  listConnectors: () => ipcRenderer.invoke("openadminos:list-connectors"),
  testConnector: (id: string) =>
    ipcRenderer.invoke("openadminos:test-connector", id),
  setConnectorConfig: (id: string, config: Record<string, unknown>) =>
    ipcRenderer.invoke("openadminos:set-connector-config", id, config),
  setConnectorSecret: (id: string, key: string, value: string | null) =>
    ipcRenderer.invoke("openadminos:set-connector-secret", id, key, value),
  listConnectorTeams: (id: string) =>
    ipcRenderer.invoke("openadminos:list-connector-teams", id),
  listConnectorChannels: (id: string, teamId: string) =>
    ipcRenderer.invoke("openadminos:list-connector-channels", id, teamId),
  getWhatsAppWebStatus: () =>
    ipcRenderer.invoke("openadminos:get-whatsapp-web-status"),
  startWhatsAppWebLogin: () =>
    ipcRenderer.invoke("openadminos:start-whatsapp-web-login"),
  disconnectWhatsAppWeb: () =>
    ipcRenderer.invoke("openadminos:disconnect-whatsapp-web"),
  listWhatsAppWebGroups: () =>
    ipcRenderer.invoke("openadminos:list-whatsapp-web-groups"),
  sendWhatsAppWebTestMessage: (to: string) =>
    ipcRenderer.invoke("openadminos:send-whatsapp-web-test-message", to),
  onConnectorConfirmRequest: (
    listener: (request: PendingConnectorConfirmation) => void,
  ): (() => void) => {
    const handler = (_event: unknown, payload: PendingConnectorConfirmation) =>
      listener(payload);
    ipcRenderer.on("openadminos:connector-confirm-request", handler);
    return () => {
      ipcRenderer.removeListener(
        "openadminos:connector-confirm-request",
        handler,
      );
    };
  },
  onRegistryRefreshed: (
    listener: (info: { trigger: "startup" | "interval" | "focus"; cachedAt: string | null }) => void,
  ): (() => void) => {
    const handler = (
      _event: unknown,
      payload: { trigger: "startup" | "interval" | "focus"; cachedAt: string | null },
    ) => listener(payload);
    ipcRenderer.on("openadminos:registry-refreshed", handler);
    return () => {
      ipcRenderer.removeListener("openadminos:registry-refreshed", handler);
    };
  },
  onAppStateChanged: (
    listener: (info: { reason: string; runId?: string }) => void,
  ): (() => void) => {
    const handler = (
      _event: unknown,
      payload: { reason: string; runId?: string },
    ) => listener(payload);
    ipcRenderer.on("openadminos:app-state-changed", handler);
    return () => {
      ipcRenderer.removeListener("openadminos:app-state-changed", handler);
    };
  },
  respondToConnectorConfirm: (
    requestId: string,
    decision: PendingConnectorDecision,
  ) =>
    ipcRenderer.invoke(
      "openadminos:respond-to-connector-confirm",
      requestId,
      decision,
    ),
  getPortableSkillStatus: () => ipcRenderer.invoke("openadminos:portable-skill-status"),
  exportPortableSkill: () => ipcRenderer.invoke("openadminos:export-portable-skill"),
  installAgent: (agentId: string) =>
    ipcRenderer.invoke("openadminos:install-agent", agentId),
  uninstallAgent: (slug: string) =>
    ipcRenderer.invoke("openadminos:uninstall-agent", slug),
  getAgentUpdateReview: (slug: string) =>
    ipcRenderer.invoke("openadminos:get-agent-update-review", slug),
  updateAgent: (slug: string, options?: { confirmTrustChanges?: boolean }) =>
    ipcRenderer.invoke("openadminos:update-agent", slug, options),
  setActiveProvider: (id: ProviderId) =>
    ipcRenderer.invoke("openadminos:set-active-provider", id),
  dismissProviderAutoSelectNotice: () =>
    ipcRenderer.invoke("openadminos:dismiss-provider-auto-select-notice"),
  dismissManagedPolicyNotice: () =>
    ipcRenderer.invoke("openadminos:dismiss-managed-policy-notice"),
  setActiveModel: (providerId: ProviderId, model: string | null) =>
    ipcRenderer.invoke("openadminos:set-active-model", providerId, model),
  reviewOfficeFinding: input => ipcRenderer.invoke("openadminos:office-review", input),
  askOfficePersona: input => ipcRenderer.invoke("openadminos:office-ask", input),
  setOfficeFullscreen: active => ipcRenderer.invoke("openadminos:office-fullscreen", active),
  onOfficeFullscreenChanged: listener => {
    const receive = (_event: Electron.IpcRendererEvent, active: boolean) => listener(active);
    ipcRenderer.on("openadminos:office-fullscreen-changed", receive);
    return () => ipcRenderer.removeListener("openadminos:office-fullscreen-changed", receive);
  },
  saveOfficePersona: input => ipcRenderer.invoke("openadminos:office-save", input),
  deleteOfficePersona: id => ipcRenderer.invoke("openadminos:office-delete", id),
  startOfficePersona: id => ipcRenderer.invoke("openadminos:office-start", id),
  stopOfficePersona: id => ipcRenderer.invoke("openadminos:office-stop", id),
  startRun: (agentSlug: string, options?: StartRunOptions) =>
    ipcRenderer.invoke("openadminos:start-run", agentSlug, options),
  getRun: (id: string) => ipcRenderer.invoke("openadminos:get-run", id),
  resolveMfaAccountNames: runId => ipcRenderer.invoke("openadminos:mfa-account-names", runId),
  cancelMfaAccountNames: () => ipcRenderer.invoke("openadminos:mfa-account-names", null),
  checkRbacVerification: (runId, action) => ipcRenderer.invoke("openadminos:check-rbac-verification", runId, action),
  confirmRun: (runId: string, phrase: string) =>
    ipcRenderer.invoke("openadminos:confirm-run", runId, phrase),
  rejectRun: (runId: string) => ipcRenderer.invoke("openadminos:reject-run", runId),
  markRunReviewed: (runId: string) => ipcRenderer.invoke("openadminos:mark-run-reviewed", runId),
  listIncidentNotes: (scope: string) => ipcRenderer.invoke("openadminos:list-incident-notes", scope),
  saveIncidentNote: (scope: string, runId: string, note: string | null, revision?: string) =>
    ipcRenderer.invoke("openadminos:save-incident-note", scope, runId, note, revision),
  cancelRun: (runId: string) => ipcRenderer.invoke("openadminos:cancel-run", runId),
  listTenants: () => ipcRenderer.invoke("openadminos:list-tenants"),
  getRequestedScopes: () =>
    ipcRenderer.invoke("openadminos:get-requested-scopes"),
  connectTenant: (options?) =>
    ipcRenderer.invoke("openadminos:connect-tenant", options),
  addTenantAccess: (tenantId, partIds) =>
    ipcRenderer.invoke("openadminos:add-tenant-access", tenantId, partIds),
  refreshTenantGrants: (tenantId) =>
    ipcRenderer.invoke("openadminos:refresh-tenant-grants", tenantId),
  retryTenantLicenseCheck: (tenantId) =>
    ipcRenderer.invoke("openadminos:retry-tenant-license-check", tenantId),
  cancelTenantCheck: (tenantId) =>
    ipcRenderer.invoke("openadminos:cancel-tenant-check", tenantId),
  cancelConnectTenant: () => ipcRenderer.invoke("openadminos:cancel-connect-tenant"),
  setActiveTenant: (id: string) =>
    ipcRenderer.invoke("openadminos:set-active-tenant", id),
  setActiveOrganization: (id: string | null) =>
    ipcRenderer.invoke("openadminos:set-active-organization", id),
  renameOrganization: (id: string, name: string) =>
    ipcRenderer.invoke("openadminos:rename-organization", id, name),
  assignAgentSchedule: (slug: string, organizationId: string) =>
    ipcRenderer.invoke("openadminos:assign-agent-schedule", slug, organizationId),
  dismissOrganizationMigrationNotice: () =>
    ipcRenderer.invoke("openadminos:dismiss-organization-migration-notice"),
  disconnectTenant: (id: string) =>
    ipcRenderer.invoke("openadminos:disconnect-tenant", id),
  retryTenantCleanup: (id: string) =>
    ipcRenderer.invoke("openadminos:retry-tenant-cleanup", id),
  removeSavedAppRegistration: (clientId: string, directoryTenantId?: string) =>
    ipcRenderer.invoke("openadminos:remove-saved-app-registration", clientId, directoryTenantId),
  getAgentManifest: (slug: string) =>
    ipcRenderer.invoke("openadminos:get-agent-manifest", slug),
  searchDirectory: (slug, field, tenantId, query, ids) =>
    ipcRenderer.invoke("openadminos:directory-search", slug, field, tenantId, query, ids),
  grantDirectoryAccess: (slug, field, tenantId) =>
    ipcRenderer.invoke("openadminos:directory-consent", slug, field, tenantId),
  precheckAgent: (slug, tenantId, settings) =>
    ipcRenderer.invoke("openadminos:agent-settings-precheck", slug, tenantId, settings),
  suggestAgentSettings: (slug, tenantId, settings) =>
    ipcRenderer.invoke("openadminos:agent-settings-suggest", slug, tenantId, settings),
  updateAgentSettings: (slug: string, values: Record<string, unknown>) =>
    ipcRenderer.invoke("openadminos:update-agent-settings", slug, values),
  updateAgentSchedule: (slug, schedule) =>
    ipcRenderer.invoke("openadminos:update-agent-schedule", slug, schedule),
  reviewRunDelivery: (runId, stepId) =>
    ipcRenderer.invoke("openadminos:review-run-delivery", runId, stepId),
  updateAgentTeamsDelivery: (slug, delivery) =>
    ipcRenderer.invoke("openadminos:update-agent-teams-delivery", slug, delivery),
  updateAgentWhatsAppWebDelivery: (slug, delivery) =>
    ipcRenderer.invoke(
      "openadminos:update-agent-whatsapp-web-delivery",
      slug,
      delivery,
    ),
  updateAgentOutlookDelivery: (slug, delivery) =>
    ipcRenderer.invoke("openadminos:update-agent-outlook-delivery", slug, delivery),
  updateAgentSlackDelivery: (slug, delivery) =>
    ipcRenderer.invoke("openadminos:update-agent-slack-delivery", slug, delivery),
  updateAgentDiscordDelivery: (slug, delivery) =>
    ipcRenderer.invoke("openadminos:update-agent-discord-delivery", slug, delivery),
  updateAgentSignalDelivery: (slug, delivery) =>
    ipcRenderer.invoke("openadminos:update-agent-signal-delivery", slug, delivery),
  draftAgentManifest: (prompt: string) =>
    ipcRenderer.invoke("openadminos:draft-agent-manifest", prompt),
  validateAgentDraft: (yamlSource: string, allowedSlug?: string) =>
    ipcRenderer.invoke("openadminos:validate-agent-draft", yamlSource, allowedSlug),
  preflightAgentDraft: (yamlSource: string, allowedSlug?: string) =>
    ipcRenderer.invoke("openadminos:preflight-agent-draft", yamlSource, allowedSlug),
  ...(process.argv.includes("--openadminos-network-rehearsal") ? {
    rehearseAgentNetwork: (action: import("@openadminos/agent-sdk").RehearsalAction) =>
      ipcRenderer.invoke("openadminos:network-rehearsal", action),
  } : {}),
  reviewDeviceCheck: request => ipcRenderer.invoke("openadminos:review-device-check", request),
  saveDeviceCheck: (request, fingerprint) => ipcRenderer.invoke("openadminos:save-device-check", request, fingerprint),
  dismissScheduleSuggestion: runId => ipcRenderer.invoke("openadminos:dismiss-schedule-suggestion", runId),
  saveAgentDraft: (yamlSource: string) =>
    ipcRenderer.invoke("openadminos:save-agent-draft", yamlSource),
  updateUserAgentDraft: (slug: string, yamlSource: string) =>
    ipcRenderer.invoke("openadminos:update-user-agent-draft", slug, yamlSource),
  exportAgentDraftBundle: (yamlSource: string) =>
    ipcRenderer.invoke("openadminos:export-agent-draft-bundle", yamlSource),
  prepareAgentCommunitySubmission: (
    yamlSource: string,
    metadata: AgentCommunitySubmissionMetadata,
    allowedSlug?: string,
  ) =>
    ipcRenderer.invoke(
      "openadminos:prepare-agent-community-submission",
      yamlSource,
      metadata,
      allowedSlug,
    ),
  submitAgentCommunitySubmission: (
    yamlSource: string,
    metadata: AgentCommunitySubmissionMetadata,
    allowedSlug?: string,
  ) =>
    ipcRenderer.invoke(
      "openadminos:submit-agent-community-submission",
      yamlSource,
      metadata,
      allowedSlug,
    ),
  openExternal: (url: string) =>
    ipcRenderer.invoke("openadminos:open-external", url),
  saveTextFile: (args: SaveTextFileArgs) =>
    ipcRenderer.invoke("openadminos:save-text-file", args),
  getUpdateState: () => ipcRenderer.invoke("openadminos:get-update-state"),
  checkForUpdatesNow: () =>
    ipcRenderer.invoke("openadminos:check-for-updates-now"),
  applyUpdateNow: () => ipcRenderer.invoke("openadminos:apply-update-now"),
  getUpdateChannel: () => ipcRenderer.invoke("openadminos:get-update-channel"),
  setUpdateChannel: (channel: UpdateChannel) =>
    ipcRenderer.invoke("openadminos:set-update-channel", channel),
  onUpdateStateChanged: (listener: (state: UpdateState) => void) => {
    const wrapped = (_event: unknown, state: UpdateState) => listener(state);
    ipcRenderer.on("openadminos:update-state", wrapped);
    return () => ipcRenderer.off("openadminos:update-state", wrapped);
  },
  onFocusRun: (listener: (runId: string) => void) => {
    const wrapped = (_event: unknown, runId: string) => listener(runId);
    ipcRenderer.on("openadminos:focus-run", wrapped);
    return () => ipcRenderer.off("openadminos:focus-run", wrapped);
  },
  onNavigate: (listener: (path: string) => void) => {
    navigationListeners.add(listener);
    if (pendingNavigation !== undefined) {
      const path = pendingNavigation;
      pendingNavigation = undefined;
      listener(path);
    }
    return () => { navigationListeners.delete(listener); };
  },
  onOpenCommandPalette: (listener: () => void) => {
    const wrapped = () => listener();
    ipcRenderer.on("openadminos:open-command-palette", wrapped);
    return () => ipcRenderer.off("openadminos:open-command-palette", wrapped);
  },
};

contextBridge.exposeInMainWorld("openAdminOS", api);
