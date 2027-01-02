import { MICROSOFT_ADMIN_HOST } from "../copy";
import { SaveAsSkill } from "../components/ReusableCheck";
import { RunEvidenceAction, RunEvidencePanel } from "../components/RunEvidence";
import { useChatRunEvidence } from "../state/useChatRunEvidence";
import { useCompanionDraft } from "../state/useCompanionDraft";
import { ChatRunCard } from "../components/ChatRunCard";
import { briefTenantRun, morningIntent } from "../shared/daily-brief";
import { runMetrics } from "../shared/run-metrics";
import { UNVERIFIED_CHAT_ERROR, UNVERIFIED_CHAT_TITLE } from "../shared/chat-ownership";
import { ipcErrorMessage } from "../shared/ipc-error";
import { DailyBrief } from "../components/DailyBrief";
import { IncidentNotes } from "../components/IncidentNotes";
import { chatRunStatus } from "../shared/chat-runs";
import { useChatAttention } from "../state/useChatAttention";
import { novaHint } from "../shared/nova-keyboard";
import { formatCacheRefreshTime, formatChatDateTime, formatDeviceSyncDate } from "../shared/chat-date-time";
import { hasRememberedHostedChatConsent, rememberHostedChatConsent } from "../shared/hosted-chat-consent";
import { OLLAMA_CLOUD_NAME, hostedOllamaDestination, type HostedOllamaDestination, isOnDeviceModel, isPortableSkill, machineTrustLabel, providerForModel } from "@openadminos/agent-sdk";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useReducer, useRef, useState, type RefObject } from "react";
import { Select } from "../components/Select";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { Button } from "../components/Button";
import { Modal, ModalHeader } from "../components/Modal";
import { OutputDataTable, OutputFilterSelect, OutputPane, OutputPaneSection, OutputPaneToolbar, OutputSummaryGrid, OutputSummaryTile, type OutputTableColumn } from "../components/OutputPane";
import {
  IconCloud,
  IconCopy,
  IconArrowDown,
  IconArrowUp,
  IconAgentTeam,
  IconChevronDown,
  IconChevronRight,
  IconChat,
  IconCheck,
  IconClose,
  IconDownload,
  IconHardDrive,
  IconLayers,
  IconLock,
  IconMicrophone,
  IconWaveform,
  IconMore,
  IconPencil,
  IconPlus,
  IconRefresh,
  IconSettings,
  IconSlash,
  IconStar,
  IconStop,
  IconWarning,
} from "../components/icons";
import {
  TopBarActions,
  TopBarTitle,
  useAppState,
  useConversations,
  useConversationsOptional,
  ConversationWorkspaceProvider,
  chatToolHosts,
  novaVoiceSentence,
  useDataBoundaryOptional,
  useShellChromeOptional,
  useUpdateStateOptional,
  type DataBoundary,
} from "../state";
import {
  type AgentSummary,
  resolveProviderDefaultModel,
  type GraphCacheResourceKind,
  type ImportMultiTenantResultToWorkspacesResult,
  type IntuneChatAgentSuggestion,
  type IntuneChatConversation,
  type IntuneChatMessage,
  type ChatModelOverride,
  type ModelFitIssue,
  type IntuneChatProgressStep,
  type IntuneChatStep,
  type IntuneChatSource,
  type IntuneChatStreamEvent,
  type IntuneChatToolTraceEntry,
  type MultiTenantChatJob,
  type MultiTenantChatStreamEvent,
  type SavedMultiTenantQuery,
  type TenantRecord,
  type TenantGroup,
  type TenantScope,
  type TenantScopePreflight,
  type RunMultiTenantChatInput,
  type ProviderId,
  type ProviderSummary,
  type RunEvidenceSelection,
  type SendIntuneChatMessageInput,
  type WorkspaceDetail,
  type WorkspacePromptContextInput,
  type WorkspacePromptContextSummary,
  type WorkspaceSummary,
  MANAGED_POLICY_SET_BY,
  isManagedSettingLocked,
  managedLockedModel,
  providerModelLabel,
  tenantsNamedByOrganization,
} from "../shared/openAdminOS";
import { csvCell } from "../shared/csv";
import { copyTextToClipboard } from "../shared/clipboard";
import { CHAT_COPY, FIRST_RUN_CHAT_COPY, HOSTED_CONFIRM_COPY, LOCAL_BOUNDARY_COPY, PROVIDER_COMPANIES, PROVIDER_DETECTION_COPY, PROVIDER_TOOL_NAMES, chatErrorCopy, userFacingFailureReason, deriveTrustCopy, modelTrustNote, pairedInferenceCopy, promptsGoTo, providerDataLocation, providerDataLocationDetail, sendsThroughTool } from "../copy";
import { FirstRunChatActions, ModelChoice, NoTenantChatHome, NotConnectedCard } from "../components/chat/ChatFirstRun";
import { isProviderReady } from "../shared/provider-detection";
import {
  chatSendReducer,
  initialChatSendState,
  shouldSubmitComposerKey,
} from "../shared/chat-send-state";
import { chatDraftSlot, clearChatDraft, readChatDraft, readComposerDraft, writeChatDraft } from "../shared/chat-drafts";
import { appendOnlySteps, currentStepTitle, renumberCitations, tenantNotUsed, usedTenantEvidence } from "../shared/chat-steps";
import { endLiveChatRun, startLiveChatRun, updateLiveChatRun, useLiveChatRuns, type ChatProgressState } from "../state/live-chat-run";
import { OPEN_NEW_CONVERSATION_EVENT } from "../shared/shortcuts";
import { formatAgentDisplayName } from "../shared/agent-display";
import { createPendingIntent, type PendingIntent } from "../setup/pending-intent";
import { ModelFitNotice, modelFitModelName } from "../components/ModelFitNotice";
import { MODEL_FIT_COPY } from "../copy/model-fit";
import { MODEL_FIT_RESEND, modelFitChoices, type ModelFitChoice } from "../shared/model-fit";
import { useModelFitChoices } from "../state/use-model-fit-choices";
import { currentReturnTo, useSetupFlow } from "../setup/SetupFlowContext";
import { Badge, DataTable, IconButton, Menu, SegmentedControl } from "../components/ui";
import { DeviceControlIntro, DeviceControlReviews } from "../components/chat/DeviceControlCards";
import { AnswerBody, FollowUpChip, SourceList, StepSkeleton, StepSummary, StepTimeline } from "../components/chat/ChatSteps";
import { MultiTenantTile, TenantTile } from "../components/TenantTile";
import { openNovaPanel } from "../shared/nova-panel";
import { useDictation } from "../voice/useDictation";
import { CHAT_PROMPT_GROUPS } from "../shared/chat-prompts";
import { connectedStarters } from "../setup/connected-starters";
import Workspaces from "./Workspaces";

const promptGroups = CHAT_PROMPT_GROUPS;

type OptimisticChatDraft = {
  userMessage: IntuneChatMessage;
  assistantMessage: IntuneChatMessage;
};

type FailedChatRequest = {
  content: string;
  conversationId: string | null;
};

type UnifiedAgentSuggestion = {
  slug: string;
  name: string;
  mode: "read" | "write";
  reason: string;
  scopes: string[];
  matchedTerms?: string[];
  matchedConcepts?: string[];
  matchedResources?: GraphCacheResourceKind[];
};

type HostedChatConsentPrompt = {
  content: string;
  conversationId?: string | null;
  /** Absent when nothing is connected: the confirmation is bound to no tenant. */
  tenantId?: string;
  providerId: ProviderId;
  providerName: string;
  ollamaDestination?: HostedOllamaDestination;
  model?: string;
  workspaceContext?: WorkspacePromptContextInput;
  workspaceContextSummary?: WorkspacePromptContextSummary;
  runEvidence?: RunEvidenceSelection;
  runEvidenceOfferId?: string;
  reportTitle?: string;
  /** Hosts of the enabled MCP servers this answer can query. */
  toolHosts?: string[];
};

/** A request the local model could not do, offered again with the configured alternatives (mockup 36). */
type ModelFitOffer = {
  /** Carries the host's single-use `offerId`. */
  issue: ModelFitIssue & { offerId: string };
  /** The answer the offer came with; the live notice speaks for it, so its own reason line is not repeated. */
  assistantMessageId: string;
  content: string;
  conversationId: string;
  tenantId?: string;
  /** The provider and model active when the offer was made; a change withdraws it. */
  activeProviderId: ProviderId;
  activeModel?: string;
  /** Chat answered from cached data already (a fallback), so the offer is to ask again. */
  answered?: boolean;
  /** The workspace selection the request was sent with; the host binds the offer to it. */
  workspaceContext?: WorkspacePromptContextInput;
  workspaceContextSummary?: WorkspacePromptContextSummary;
};

/** The hosted choice waiting for its per-request accept. */
type ModelFitAccept = {
  offer: ModelFitOffer;
  override: ChatModelOverride;
  prompt: HostedChatConsentPrompt;
  /** The composer and attachments when the accept step opened; a change closes it unsent. */
  composerAtOpen: string;
  attachmentsAtOpen: string;
};

type HostedProviderConsentInput = NonNullable<
  SendIntuneChatMessageInput["hostedProviderConsent"]
>;

type MultiTenantScopeMode = "active" | "selected" | "all";

type MultiTenantFilterState = {
  tenantId: string;
  complianceState: string;
  readiness: string;
  os: string;
  staleOnly: boolean;
};

const defaultMultiTenantFilters: MultiTenantFilterState = {
  tenantId: "all",
  complianceState: "all",
  readiness: "all",
  os: "all",
  staleOnly: false,
};

type IntuneChatRouteState = {
  initialQuestion?: unknown;
  screenQuestionDraft?: string;
  resumePendingIntent?: PendingIntent;
};

const missingMessageNotice = "This message is no longer available. Search again.";
const focusRingClass =
  "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]";

export default function IntuneChat() {
  const conversations = useConversationsOptional();
  if (conversations) return <ChatConversation />;
  return (
    <ConversationWorkspaceProvider>
      <ChatConversation />
    </ConversationWorkspaceProvider>
  );
}

type ConversationDraft = {
  scroll?: number;
  workspaceId: string;
  evidenceIds: string[];
  noteIds: string[];
  includeInstructions: boolean;
};

/** Composer, setup, notices and send guards belong to the visible conversation.
 * A newly admitted turn keeps its React identity when the host assigns its ID.
 * Leaving the conversation detaches only the view, never the main-process job. */
function ChatConversation() {
  const { state, loading } = useAppState();
  const { activeConversationId } = useConversations();
  const tenant = state.tenants.find(t => t.id === state.activeTenantId);
  const scope = JSON.stringify([state.activeTenantId, tenant?.connectionId, tenant?.homeAccountId]);
  // The initial fallback state has no tenant. Loading the first snapshot is
  // not a switch and must not remount a composer that already has focus.
  const initialScope = useRef<string | null>(null);
  if (!loading && initialScope.current === null) initialScope.current = scope;
  const scopeKey = !initialScope.current || scope === initialScope.current ? null : scope;
  const drafts = useMemo(() => new Map<string, ConversationDraft>(), [scopeKey]);
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const [next, setNext] = useState(0);
  const [promotion, setPromotion] = useState<{ id: string; key: number }>();
  const key = activeConversationId === null ? next
    : promotion?.id === activeConversationId ? promotion.key : activeConversationId;
  return <IntuneChatContent key={JSON.stringify([scopeKey, key])}
    drafts={drafts} inScope={() => currentScope.current === scope}
    newDraft={() => setNext(n => n + 1)}
    promote={(id) => {
      if (activeConversationId !== null) return;
      setPromotion({ id, key: next });
      setNext(n => n + 1);
    }} />;
}

function IntuneChatContent({ drafts, inScope, newDraft, promote }: {
  drafts: Map<string, ConversationDraft>;
  inScope: () => boolean;
  newDraft: () => void;
  promote: (id: string) => void;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    conversationId: routeConversationId,
    workspaceId: routeWorkspaceId,
  } = useParams<{ conversationId?: string; workspaceId?: string }>();
  const {
    state,
    refresh,
    loading,
    setActiveProvider,
    setActiveModel,
    dismissProviderAutoSelectNotice,
  } = useAppState();
  const { requireTenant, requireTenantAndProvider } = useSetupFlow();
  const shellChrome = useShellChromeOptional();
  const dataBoundaryContext = useDataBoundaryOptional();
  const updateContext = useUpdateStateOptional();
  const {
    conversations,
    activeConversationId,
    activeConversation,
    shellLoaded,
    conversationSearch,
    panelMode,
    workspaceCreateRequest,
    consumeWorkspaceCreateRequest,
    tenantWorkspaces: workspaces,
    cacheStatus,
    setPendingConversation,
    setCacheStatus,
    replaceWorkspaces: setAllWorkspaces,
    openConversation,
    upsertConversation,
    reloadConversations: loadShell,
    requestRename,
    requestDelete,
    togglePinned,
    exportConversation,
    moveToWorkspace,
  } = useConversations();
  const [messages, setMessages] = useState<IntuneChatMessage[]>([]);
  const [input, setInputValue] = useState("");
  const pendingDraftSlot = useRef<string | null>(null);
  const draftVersion = useRef(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [sendState, dispatchSend] = useReducer(chatSendReducer, initialChatSendState);
  const [failedRequest, setFailedRequest] = useState<FailedChatRequest | null>(null);
  const [blockedChatId, setBlockedChatId] = useState<string | null>(null);
  const [errorReloadToken, setErrorReloadToken] = useState(0);
  const handleReloadAfterError = () => {
    setError(null);
    setErrorReloadToken((current) => current + 1);
    void loadShell(activeConversationId ?? undefined).catch((caught) =>
      setError(caught instanceof Error ? caught.message : String(caught)),
    );
  };
  const [error, setError] = useState<string | null>(null);
  const [chatProgress, setChatProgress] = useState<ChatProgressState | null>(null);
  const [progressAssistantMessageId, setProgressAssistantMessageId] = useState<string | null>(null);
  // A run this page did not start, for the conversation it shows: Chat was
  // opened again while the answer streams. Its live steps show here too.
  const liveRuns = useLiveChatRuns();
  const adoptedRun = sending
    ? null
    : liveRuns.find((run) => run.conversationId != null && run.conversationId === activeConversationId && run.tenantId === state.activeTenantId) ?? null;
  const runInProgress = sending || adoptedRun !== null;
  const shownProgress = adoptedRun ? adoptedRun.progress : chatProgress;
  const shownProgressMessageId = adoptedRun ? adoptedRun.assistantMessageId : progressAssistantMessageId;
  const [optimisticDraft, setOptimisticDraft] = useState<OptimisticChatDraft | null>(null);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [hostedConsentPrompt, setHostedConsentPrompt] =
    useState<HostedChatConsentPrompt | null>(null);
  const [rememberHostedConsent, setRememberHostedConsent] = useState(false);
  const [modelFitOffer, setModelFitOffer] = useState<ModelFitOffer | null>(null);
  const [modelFitAccept, setModelFitAccept] = useState<ModelFitAccept | null>(null);
  // The latest provider choice; a destination lookup for an earlier one is dropped.
  const modelFitChoiceRef = useRef(0);
  const modelFitOfferRef = useRef<ModelFitOffer | null>(null);
  modelFitOfferRef.current = modelFitOffer;
  const [tenantGroups, setTenantGroups] = useState<TenantGroup[]>([]);
  const [savedQueries, setSavedQueries] = useState<SavedMultiTenantQuery[]>([]);
  const [scopeMode, setScopeMode] = useState<MultiTenantScopeMode>("active");
  const [selectedTenantIds, setSelectedTenantIds] = useState<string[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [selectedSavedQueryId, setSelectedSavedQueryId] = useState<string>("");
  const [multiTenantPreflight, setMultiTenantPreflight] =
    useState<TenantScopePreflight | null>(null);
  const [runningMultiTenant, setRunningMultiTenant] = useState(false);
  const [activeMultiTenantJob, setActiveMultiTenantJob] =
    useState<MultiTenantChatJob | null>(null);
  const [showBatchConsent, setShowBatchConsent] = useState(false);
  // A local preview or multi-tenant check may still be in flight during an edit.
  // Invalidate it as well as any visible confirmation, even for an edit back
  // to the original text. Starters and retries can differ from the draft.
  const sendReviewVersion = useRef(0);
  const cancelSendReview = useCallback(() => {
    sendReviewVersion.current++;
    setHostedConsentPrompt(null);
    setRememberHostedConsent(false);
    setMultiTenantPreflight(null);
    setShowBatchConsent(false);
  }, []);
  const setInput = useCallback((value: string) => {
    cancelSendReview();
    setInputValue(value);
  }, [cancelSendReview]);
  const [multiTenantJobsByConversationId, setMultiTenantJobsByConversationId] =
    useState<Record<string, MultiTenantChatJob>>({});
  const [multiTenantFilters, setMultiTenantFilters] =
    useState<MultiTenantFilterState>(defaultMultiTenantFilters);
  const [expandedTenantIds, setExpandedTenantIds] = useState<string[]>([]);
  const [splitJob, setSplitJob] = useState<MultiTenantChatJob | null>(null);
  const [splitResult, setSplitResult] =
    useState<ImportMultiTenantResultToWorkspacesResult | null>(null);
  const savedDraft = activeConversationId ? drafts.get(activeConversationId) : undefined;
  const [attachedWorkspaceId, setAttachedWorkspaceId] = useState(savedDraft?.workspaceId ?? "");
  const [attachedWorkspace, setAttachedWorkspace] = useState<WorkspaceDetail | null>(null);
  const [selectedWorkspaceEvidenceIds, setSelectedWorkspaceEvidenceIds] = useState<string[]>(savedDraft?.evidenceIds ?? []);
  const [selectedWorkspaceNoteIds, setSelectedWorkspaceNoteIds] = useState<string[]>(savedDraft?.noteIds ?? []);
  const [includeWorkspaceInstructions, setIncludeWorkspaceInstructions] = useState(savedDraft?.includeInstructions ?? true);
  const [pinTarget, setPinTarget] = useState<IntuneChatMessage | null>(null);
  const [pinWorkspaceId, setPinWorkspaceId] = useState("");
  const [selectedBatchAgentSlug, setSelectedBatchAgentSlug] = useState("");
  const [batchNotice, setBatchNotice] = useState<string | null>(null);
  const [groupName, setGroupName] = useState("");
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const messagesScrollRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  // Editing the batch review can move the composer from the dock back to
  // Chat home. The new textarea would otherwise insert the next key at zero.
  const batchEditCursor = useRef<number | null>(null);
  useLayoutEffect(() => {
    const cursor = batchEditCursor.current;
    batchEditCursor.current = null;
    if (cursor !== null) composerRef.current?.setSelectionRange(cursor, cursor);
  }, [multiTenantPreflight]);
  const [choiceDoneProviderId, setChoiceDoneProviderId] = useState<ProviderId | null>(null);
  const [modelReadyAnnouncement, setModelReadyAnnouncement] = useState<{ providerId: ProviderId; text: string } | null>(null);
  const sendInFlightRef = useRef(false);
  // Model fit offers already shown again after a refused retry.
  const restoredOfferIdsRef = useRef(new Set<string>());
  const activeStreamIdRef = useRef<string | null>(null);
  // A run keeps going after the admin leaves Chat. Its end must not bring them back.
  const mountedRef = useRef(true);
  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const activeTenantIdRef = useRef(state.activeTenantId);
  activeTenantIdRef.current = state.activeTenantId;
  const initialQuestionConsumedRef = useRef(false);
  const resumedIntentRef = useRef<string | null>(null);
  const progressClearTimerRef = useRef<number | null>(null);
  const copiedClearTimerRef = useRef<number | null>(null);
  const draftConversationRef = useRef<string | null | undefined>(undefined);
  const skipDraftWriteRef = useRef(false);
  useLayoutEffect(() => {
    if (!activeConversationId) return;
    const element = messagesScrollRef.current;
    return () => {
      drafts.set(activeConversationId, {
        workspaceId: attachedWorkspaceId, evidenceIds: selectedWorkspaceEvidenceIds,
        noteIds: selectedWorkspaceNoteIds, includeInstructions: includeWorkspaceInstructions,
        scroll: element?.scrollTop,
      });
    };
  }, [activeConversationId, drafts, attachedWorkspaceId, selectedWorkspaceEvidenceIds, selectedWorkspaceNoteIds, includeWorkspaceInstructions]);
  const [dismissedSuggestionMessageIds, setDismissedSuggestionMessageIds] = useState<string[]>([]);
  const [dismissedSuggestion, setDismissedSuggestion] = useState<string | null>(null);
  const [showScrollToLatest, setShowScrollToLatest] = useState(false);
  const followLatestRef = useRef(true);
  const restoreConversationScrollRef = useRef<string | null>(null);
  const targetMessageId = routeConversationId === activeConversationId
    ? new URLSearchParams(location.search).get("message") : null;
  const scrollKey = targetMessageId
    ? JSON.stringify([activeConversationId, targetMessageId, location.key]) : activeConversationId;
  const scrollRevision = useRef(0);

  // Chat names each tenant by its organization, so a rename shows here too.
  const tenants = useMemo(
    () => tenantsNamedByOrganization({ organizations: state.organizations, tenants: state.tenants }),
    [state.organizations, state.tenants],
  );
  const activeTenant = state.activeTenantId
    ? tenants.find((tenant) => tenant.id === state.activeTenantId)
    : undefined;
  const draftKey = (id: string | null) => chatDraftSlot(id, activeTenant);
  const activeDraftSlot = draftKey(activeConversationId);
  const endpoint = state.providers.find((entry) => entry.id === state.activeProviderId);
  const activeModel = resolveProviderDefaultModel(
    endpoint,
    state.activeModelByProviderId,
  ).model;
  const provider = providerForModel(endpoint, activeModel);
  const providerReady = Boolean(
    provider && ["connected", "available"].includes(provider.status),
  );
  // General questions need a model. Fixed tenant checks can run independently.
  const modelReady = isProviderReady(provider);
  const dataBoundary = dataBoundaryContext?.boundary ?? (
    !providerReady
      ? {
          kind: "none" as const,
          label: "No model" as const,
          tooltip: "Choose an LLM provider before sending tenant context.",
          isVoiceHosted: false as const,
        }
      : provider?.isLocal
        ? {
            kind: "local" as const,
            label: provider.id === "machines" ? machineTrustLabel(provider) : `Local · ${provider.name}`,
            ...(activeModel ? { model: activeModel } : {}),
            tooltip: provider.id === "machines" ? pairedInferenceCopy(provider) : "Tenant data stays on this device.",
            isVoiceHosted: false as const,
          }
        : {
            kind: "hosted" as const,
            label: `Hosted · ${provider?.name ?? "provider"}`,
            ...(activeModel ? { model: activeModel } : {}),
            tooltip: `Tenant context will be sent to ${provider?.name ?? "the selected provider"}.`,
            isVoiceHosted: false as const,
          }
  );
  const workspaceContextSummary = useMemo<WorkspacePromptContextSummary | undefined>(() => {
    if (!attachedWorkspace) return undefined;
    const includesInstructions =
      includeWorkspaceInstructions && Boolean(attachedWorkspace.instructions?.trim());
    if (
      !includesInstructions &&
      selectedWorkspaceEvidenceIds.length === 0 &&
      selectedWorkspaceNoteIds.length === 0
    ) {
      return undefined;
    }
    return {
      workspaceId: attachedWorkspace.id,
      workspaceTitle: attachedWorkspace.title,
      tenantId: attachedWorkspace.tenantId,
      evidenceCount: selectedWorkspaceEvidenceIds.length,
      noteCount: selectedWorkspaceNoteIds.length,
      includesInstructions,
    };
  }, [
    attachedWorkspace,
    includeWorkspaceInstructions,
    selectedWorkspaceEvidenceIds.length,
    selectedWorkspaceNoteIds.length,
  ]);

  const buildWorkspaceContextInput = (): WorkspacePromptContextInput | undefined => {
    if (!attachedWorkspace || !workspaceContextSummary) return undefined;
    return {
      workspaceId: attachedWorkspace.id,
      ...(selectedWorkspaceEvidenceIds.length > 0
        ? { evidenceIds: selectedWorkspaceEvidenceIds }
        : {}),
      ...(selectedWorkspaceNoteIds.length > 0
        ? { noteIds: selectedWorkspaceNoteIds }
        : {}),
      ...(workspaceContextSummary.includesInstructions ? { includeInstructions: true } : {}),
    };
  };
  const evidence = useChatRunEvidence(activeDraftSlot, activeConversationId, state.activeTenantId,
    JSON.stringify([state.activeProviderId, activeModel, provider?.isLocal, provider?.remoteMachines]), setError);
  const { ready: reportAttachment, opening: openingResult } = evidence;
  const runEvidence = reportAttachment?.selection;
  const currentAttachmentsKey = JSON.stringify(evidence.selection ?? buildWorkspaceContextInput() ?? null);
  const attachResult = async (id: string, reviewAgain = false) => {
    if (!activeConversationId || openingResult) return;
    setError(null);
    setFailedRequest(null);
    await evidence.open(id, undefined, reviewAgain);
    window.requestAnimationFrame(() => composerRef.current?.focus());
  };
  const reviewHosts = JSON.stringify(chatToolHosts(state));
  const reviewDestination = hostedOllamaDestination(provider, activeModel);
  useLayoutEffect(() => {
    cancelSendReview();
    return () => { sendReviewVersion.current++; };
  }, [cancelSendReview, activeConversationId, state.activeOrganizationId, state.activeTenantId, activeTenant?.connectionId,
    state.activeProviderId, activeModel, provider?.isLocal, modelReady, reviewDestination, reviewHosts,
    scopeMode, selectedTenantIds, selectedGroupIds, selectedSavedQueryId, currentAttachmentsKey, panelMode]);

  useEffect(() => {
    const api = window.openAdminOS;
    if (!api) return;
    void Promise.all([
      api.listTenantGroups(),
      api.listSavedMultiTenantQueries(),
    ])
      .then(([groups, queries]) => {
        setTenantGroups(groups);
        setSavedQueries(queries);
      })
      .catch((caught) =>
        setError(caught instanceof Error ? caught.message : String(caught)),
      );
  }, [errorReloadToken]);

  useEffect(() => {
    setAttachedWorkspaceId((current) =>
      current && workspaces.some((workspace) => workspace.id === current) ? current : "",
    );
  }, [workspaces]);

  useEffect(() => {
    const api = window.openAdminOS;
    if (!api || !attachedWorkspaceId) {
      setAttachedWorkspace(null);
      setSelectedWorkspaceEvidenceIds([]);
      setSelectedWorkspaceNoteIds([]);
      return;
    }
    void api
      .getWorkspace(attachedWorkspaceId)
      .then((workspace) => {
        setAttachedWorkspace(workspace ?? null);
        setSelectedWorkspaceEvidenceIds((current) =>
          current.filter((id) => workspace?.evidence.some((entry) => entry.id === id)),
        );
        setSelectedWorkspaceNoteIds((current) =>
          current.filter((id) => workspace?.notes.some((entry) => entry.id === id)),
        );
      })
      .catch((caught) =>
        setError(caught instanceof Error ? caught.message : String(caught)),
      );
  }, [attachedWorkspaceId, errorReloadToken]);

  useEffect(() => {
    if (scopeMode !== "selected" || selectedTenantIds.length > 0) return;
    if (state.activeTenantId) {
      setSelectedTenantIds([state.activeTenantId]);
    }
  }, [scopeMode, selectedTenantIds.length, state.activeTenantId]);

  // Tenant switches clear the displayed transcript immediately, even
  // mid-stream: the messages effect below is suspended while sending,
  // and the previous tenant's answers must not stay on screen (or keep
  // growing from stream callbacks) under the new tenant.
  const displayedTenantRef = useRef(state.activeTenantId);
  const { decisions, findings: openFindings, links, runs: linkedRuns } = useChatAttention(state);
  const receipts = new Map(links.filter(link => link.conversationId === activeConversationId).map(link => [link.receiptId, link]));
  // Reload the transcript for new or repaired receipt messages only. Progress
  // and approval changes update the cards from the existing host snapshot.
  const receiptIds = [...receipts.values()].filter(link => !link.missingReceipt).map(link => link.receiptId).join(",");
  useEffect(() => {
    if (displayedTenantRef.current === state.activeTenantId) return;
    displayedTenantRef.current = state.activeTenantId;
    setMessages([]);
    setOptimisticDraft(null);
  }, [state.activeTenantId]);

  useEffect(() => {
    const api = window.openAdminOS;
    if (sending || sendInFlightRef.current) {
      return;
    }
    if (!api || !activeConversationId) {
      setMessages([]);
      return;
    }
    // Let the initial tenant's conversation list settle before fetching a
    // transcript. A subsequent list refresh can carry a saved answer.
    if (!shellLoaded) return;
    const historyConversation = conversations.find(conversation => conversation.id === activeConversationId);
    // After a tenant switch the route can still name the previous
    // tenant's conversation. Never keep (or reload) its transcript
    // under the new tenant: clear it and let the not-found state show.
    if (
      historyConversation?.tenantId &&
      state.activeTenantId &&
      historyConversation.tenantId !== state.activeTenantId &&
      historyConversation.scopeKind !== "multi-tenant"
    ) {
      setMessages([]);
      return;
    }
    const shouldRestoreScroll = restoreConversationScrollRef.current !== scrollKey;
    if (shouldRestoreScroll) followLatestRef.current = false;
    let stale = false;
    void api
      .getIntuneChatMessages(activeConversationId)
      .then(async (nextMessages) => {
        if (stale) return;
        setBlockedChatId(null);
        setMessages(nextMessages);
        if (shouldRestoreScroll) {
          restoreConversationScrollRef.current = scrollKey;
          const revision = ++scrollRevision.current;
          window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => {
              if (!mountedRef.current || revision !== scrollRevision.current || followLatestRef.current) return;
              const root = messagesScrollRef.current;
              if (targetMessageId && !nextMessages.some(message => message.id === targetMessageId)) {
                setNotice(missingMessageNotice);
                return;
              }
              setNotice(current => current === missingMessageNotice ? null : current);
              if (root && !targetMessageId && savedDraft?.scroll !== undefined) {
                root.scrollTop = savedDraft.scroll;
                setShowScrollToLatest(root.scrollHeight - root.scrollTop - root.clientHeight >= 56);
                return;
              }
              setShowScrollToLatest(
                scrollLatestUserNearTop(root, nextMessages, targetMessageId),
              );
            });
          });
        }
        if (historyConversation?.multiTenantJobId) {
          const job = await api.getMultiTenantChatJob(historyConversation.multiTenantJobId);
          if (job?.conversationId) {
            setMultiTenantJobsByConversationId((current) => ({
              ...current,
              [job.conversationId!]: job,
            }));
          }
        }
      })
      .catch((caught) => {
        if (stale) return;
        setMessages([]);
        const reason = ipcErrorMessage(caught);
        if (reason === UNVERIFIED_CHAT_ERROR) {
          setBlockedChatId(activeConversationId);
          setError(null);
        } else {
          setError(reason);
        }
      });
    return () => {
      stale = true;
    };
    // An adopted run ending reloads the saved answer.
  }, [activeConversationId, conversations, shellLoaded, sending, errorReloadToken,
    state.activeTenantId, adoptedRun?.streamId, receiptIds, scrollKey, targetMessageId]);

  useEffect(() => {
    if (draftConversationRef.current === activeDraftSlot) return;
    draftConversationRef.current = activeDraftSlot;
    skipDraftWriteRef.current = true;
    setInput(readChatDraft(activeDraftSlot));
  }, [activeDraftSlot]);

  useEffect(() => {
    if (skipDraftWriteRef.current) {
      skipDraftWriteRef.current = false;
      return;
    }
    writeChatDraft(pendingDraftSlot.current ?? activeDraftSlot, input, evidence.selection);
  }, [activeDraftSlot, input, evidence.selection]);

  useEffect(() => {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const scrollRoot = messagesScrollRef.current;
    if (!scrollRoot || !followLatestRef.current) return;
    if (typeof scrollRoot.scrollTo === "function") {
      scrollRoot.scrollTo({
        top: scrollRoot.scrollHeight,
        behavior: reducedMotion ? "auto" : "smooth",
      });
    } else {
      scrollRoot.scrollTop = scrollRoot.scrollHeight;
    }
    setShowScrollToLatest(false);
  }, [messages, sending, shownProgress?.message]);

  useEffect(
    () => () => {
      if (progressClearTimerRef.current !== null) {
        window.clearTimeout(progressClearTimerRef.current);
      }
      if (copiedClearTimerRef.current !== null) {
        window.clearTimeout(copiedClearTimerRef.current);
      }
    },
    [],
  );

  const clearProgressTimer = () => {
    if (progressClearTimerRef.current !== null) {
      window.clearTimeout(progressClearTimerRef.current);
      progressClearTimerRef.current = null;
    }
  };

  const scheduleProgressClear = (delayMs: number) => {
    clearProgressTimer();
    progressClearTimerRef.current = window.setTimeout(() => {
      setChatProgress(null);
      setProgressAssistantMessageId(null);
      progressClearTimerRef.current = null;
    }, delayMs);
  };

  const startNewConversation = (replace = false) => {
    if (!activeConversationId && (sending || runningMultiTenant)) newDraft();
    clearProgressTimer();
    openConversation(null, { replace });
    setMessages([]);
    setInput("");
    setError(null);
    setNotice(null);
    setStopping(false);
    setChatProgress(null);
    setProgressAssistantMessageId(null);
    setOptimisticDraft(null);
    setFailedRequest(null);
    setModelFitOffer(null);
    setModelFitAccept(null);
    clearChatDraft(draftKey(null));
    dispatchSend({ type: "reset" });
    setScopeMode("active");
    setSelectedSavedQueryId("");
    setActiveMultiTenantJob(null);
    setBatchNotice(null);
    restoreConversationScrollRef.current = null;
    followLatestRef.current = true;
    setShowScrollToLatest(false);
  };

  useEffect(() => {
    if (new URLSearchParams(location.search).get("new") !== "1") return;
    startNewConversation(true);
    // The one-shot query is intentionally removed after resetting Chat.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search]);

  useEffect(() => {
    const onNewConversation = () => startNewConversation();
    window.addEventListener(OPEN_NEW_CONVERSATION_EVENT, onNewConversation);
    return () => window.removeEventListener(OPEN_NEW_CONVERSATION_EVENT, onNewConversation);
  });

  useEffect(() => {
    if (!runInProgress && stopping) {
      setStopping(false);
      setChatProgress(null);
      setProgressAssistantMessageId(null);
    }
  }, [runInProgress, stopping]);

  const handleStopGeneration = async () => {
    const api = window.openAdminOS;
    if (!api || !runInProgress || stopping) return;
    const id = activeStreamIdRef.current ?? adoptedRun?.streamId;
    if (!id) {
      setError("Chat could not identify this answer. Reopen the conversation to check its status.");
      return;
    }
    setStopping(true);
    if (sending) dispatchSend({ type: "request-stop" });
    setError(null);
    setChatProgress(createStoppedChatProgress("Stopping response."));
    try {
      await api.cancelIntuneChatStream(id);
    } catch (caught) {
      setStopping(false);
      if (sending) dispatchSend({ type: "stop-failed" });
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  const handleSend = async (
    contentOverride?: string,
    conversationIdOverride?: string | null,
  ) => {
    const content = (contentOverride ?? input).trim();
    const api = window.openAdminOS;
    if (!api || !content || runningMultiTenant) return;
    if (runInProgress) {
      setNotice("An answer is running here. Your draft is saved. Stop the answer or wait before sending.");
      return;
    }
    const targetConversationId =
      conversationIdOverride !== undefined
        ? conversationIdOverride
        : activeConversationId;
    const requestedAgentMatch = matchComposerAgent(content, state.installedAgents);
    if (evidence.selection && !runEvidence) {
      setError("Review or remove the attached run before sending this question.");
      return;
    }
    if (runEvidence && (contentOverride !== undefined || requestedAgentMatch || shouldUseMultiTenantFlow(content, scopeMode) ||
        buildWorkspaceContextInput() || !runEvidence.rowIds.length || targetConversationId !== activeConversationId)) {
      setError("Select at least one item and ask a question in this conversation. Remove other attachments or remove the run to continue normally.");
      return;
    }
    if (openingResult || hostedConsentPrompt) return;
    cancelSendReview();
    const reviewVersion = sendReviewVersion.current;
    const reviewIsCurrent = () => mountedRef.current && inScope() && reviewVersion === sendReviewVersion.current;
    if (requestedAgentMatch?.extraInstructions && !isPortableSkill(requestedAgentMatch.agent.slug)) {
      writeChatDraft(draftKey(targetConversationId), content);
      setInput(content);
      setError(null);
      setNotice(
        `${formatAgentDisplayName(requestedAgentMatch.agent)} runs without extra instructions. Remove the text after the agent name and send again, or send the text as a normal chat message.`,
      );
      return;
    }
    if (requestedAgentMatch) {
      const requestedAgent = requestedAgentMatch.agent;
      const current = conversations.find(item => item.id === targetConversationId);
      if (targetConversationId && (!current || (current.scopeKind !== "multi-tenant" &&
        current.tenantId && current.tenantId !== state.activeTenantId))) {
        setError("Reopen the original conversation in its organization before starting an agent.");
        return;
      }
      clearChatDraft(draftKey(targetConversationId));
      setInput("");
      const question = requestedAgentMatch.extraInstructions;
      const source = current?.tenantId && current.scopeKind !== "multi-tenant" ? current : undefined;
      navigate(`/agents/${encodeURIComponent(requestedAgent.slug)}/confirm`, {
        state: { runChoice: { ...(question ? { skillQuestion: question } : {}), ...(source
          ? { tenantId: source.tenantId, source: { type: "intune-chat", conversationId: source.id } }
          : { fromNewChat: true }) } },
      });
      return;
    }
    // With a tenant the setup flow gates the send as before. With nothing
    // connected, a question needs only a model unless it spans organizations.
    const workspaceContext = buildWorkspaceContextInput();
    const multiTenant = shouldUseMultiTenantFlow(content, scopeMode);
    const plainTenant = activeTenant && !multiTenant && !workspaceContext && !runEvidence;
    let localBrief = !!plainTenant && !!morningIntent(content);
    // Let the host distinguish exact devices from fleet questions. A failed
    // preview keeps the usual setup and consent requirements.
    if (plainTenant && !localBrief && /complian(?:ce|t)\b/i.test(content)) {
      const preview = await api.previewIntuneChatSend?.({ content }).catch(() => undefined);
      if (!reviewIsCurrent()) return;
      localBrief = preview?.reachesModel === false;
    }
    const requireSetup = localBrief ? requireTenant : requireTenantAndProvider;
    const needsTenantSetup = Boolean(activeTenant) || multiTenant;
    if (
      needsTenantSetup &&
      !requireSetup(
        createPendingIntent({
          kind: "chat-send",
          conversationId: targetConversationId,
          tenantId: activeTenant?.id,
          homeAccountId: activeTenant?.homeAccountId,
          connectionId: activeTenant?.connectionId,
          ...(runEvidence ? { withRunEvidence: true } : {}),
          returnTo: currentReturnTo(location.pathname, location.search),
        }),
      )
    ) {
      writeChatDraft(draftKey(targetConversationId), content, runEvidence);
      setInput(content);
      return;
    }
    if (!activeTenant && !modelReady) {
      writeChatDraft(draftKey(targetConversationId), content);
      setInput(content);
      setError(null);
      setNotice(FIRST_RUN_CHAT_COPY.noModelSendNotice);
      return;
    }
    if (multiTenant) {
      await prepareMultiTenantReview(content);
      return;
    }
    if (localBrief) {
      await executeSend(content, { conversationIdOverride, localBrief });
      return;
    }
    const contextSummary = workspaceContext ? workspaceContextSummary : undefined;
    // With no tenant, a question blocked on the device (it gets the
    // not-connected card) sends nothing, so it needs no confirmation.
    const blockedOnDevice =
      !activeTenant &&
      provider &&
      !provider.isLocal &&
      requiresHostedChatConsent(provider, activeTenant, activeModel) &&
      (await window.openAdminOS?.previewIntuneChatSend?.({ content }).then((preview) => !preview.reachesModel).catch(() => false));
    if (!reviewIsCurrent()) return;
    if (
      provider &&
      !provider.isLocal &&
      !blockedOnDevice &&
      (requiresHostedChatConsent(provider, activeTenant, activeModel) || Boolean(workspaceContext || runEvidence))
    ) {
      const ollamaDestination = hostedOllamaDestination(provider, activeModel);
      let runEvidenceOfferId: string | undefined;
      if (runEvidence) {
        try {
          if (targetConversationId) runEvidenceOfferId = await api.prepareRunEvidenceConsent?.(targetConversationId, content, runEvidence);
          if (!runEvidenceOfferId) throw new Error("Cannot confirm this selection. Reopen the result and try again.");
        } catch (caught) {
          if (reviewIsCurrent()) setError(caught instanceof Error ? ipcErrorMessage(caught) : "Reopen the result and try again.");
          return;
        }
        if (!reviewIsCurrent()) return;
      }
      setHostedConsentPrompt({
        content,
        ...(ollamaDestination ? { ollamaDestination } : {}),
        ...(conversationIdOverride !== undefined
          ? { conversationId: conversationIdOverride }
          : {}),
        ...(activeTenant ? { tenantId: activeTenant.id } : {}),
        providerId: provider.id,
        providerName: provider.name,
        ...(activeModel ? { model: activeModel } : {}),
        ...(workspaceContext ? { workspaceContext } : {}),
        ...(contextSummary ? { workspaceContextSummary: contextSummary } : {}),
        ...(runEvidence ? { runEvidence, runEvidenceOfferId, conversationId: targetConversationId,
          reportTitle: reportAttachment?.preview.summary?.title } : { toolHosts: chatToolHosts(state) }),
      });
      setRememberHostedConsent(false);
      return;
    }
    await executeSend(content, {
      hostedProviderConsent: rememberedHostedProviderConsent(provider, activeTenant, activeModel),
      conversationIdOverride,
      workspaceContext,
      resultSelection: runEvidence,
    });
  };

  const buildTenantScope = (content: string): TenantScope => {
    if (scopeMode === "all" || detectsAllTenantPrompt(content)) {
      return {
        kind: "all",
        ...(selectedGroupIds.length > 0 ? { groupIds: selectedGroupIds } : {}),
      };
    }
    if (scopeMode === "selected") {
      return {
        kind: "selected",
        tenantIds: selectedTenantIds,
        ...(selectedGroupIds.length > 0 ? { groupIds: selectedGroupIds } : {}),
      };
    }
    return { kind: "active" };
  };

  const prepareMultiTenantReview = async (content: string) => {
    const api = window.openAdminOS;
    if (!api || runningMultiTenant) return;
    // A batch across organizations replaces the one-request offer, so two sends never run at once.
    setModelFitOffer(null);
    setModelFitAccept(null);
    setError(null);
    setNotice(null);
    const reviewVersion = sendReviewVersion.current;
    try {
      const preflight = await api.preflightMultiTenantIntuneChat({
        prompt: content,
        tenantScope: buildTenantScope(content),
        ...(selectedSavedQueryId ? { savedQueryId: selectedSavedQueryId } : {}),
      });
      if (reviewVersion !== sendReviewVersion.current) return;
      setMultiTenantPreflight(preflight);
      // Reflect the reviewed prompt in the composer without cancelling this review.
      setInputValue(content);
    } catch (caught) {
      if (reviewVersion !== sendReviewVersion.current) return;
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  const runMultiTenantQuery = async (
    consent?: NonNullable<RunMultiTenantChatInput["hostedProviderConsent"]>,
  ) => {
    const api = window.openAdminOS;
    const preflight = multiTenantPreflight;
    const content = preflight?.prompt.trim();
    if (!api || !preflight || !content || runningMultiTenant) return;
    if (!preflight.providerIsLocal && !consent) {
      setShowBatchConsent(true);
      return;
    }
    setRunningMultiTenant(true);
    setError(null);
    setNotice(null);
    setBatchNotice(null);
    setActiveMultiTenantJob(null);
    try {
      const result = await api.streamMultiTenantIntuneChat(
        {
          prompt: content,
          tenantScope: preflight.tenantScope,
          savedQueryId: selectedSavedQueryId || undefined,
          refreshIfStale: true,
          ...(consent ? { hostedProviderConsent: consent } : {}),
        },
        (event: MultiTenantChatStreamEvent) => {
          if (event.type === "started" || event.type === "progress") {
            setActiveMultiTenantJob(event.job);
          }
          if (event.type === "completed") {
            setActiveMultiTenantJob(event.result.job);
          }
          if (event.type === "cancelled") {
            setActiveMultiTenantJob(event.job);
            setNotice("Multi-tenant query stopped.");
          }
          if (event.type === "failed") {
            setError(event.error);
          }
        },
      );
      if (result.job.conversationId) {
        setMultiTenantJobsByConversationId((current) => ({
          ...current,
          [result.job.conversationId!]: result.job,
        }));
        setExpandedTenantIds(result.job.comparisons.slice(0, 1).map((row) => row.tenantId));
      }
      setInput("");
      setMessages([result.userMessage, result.assistantMessage]);
      setPendingConversation(result.conversation);
      upsertConversation(result.conversation);
      if (mountedRef.current && inScope()) {
        clearChatDraft(activeDraftSlot);
        openConversation(result.conversation.id, { replace: true });
      }
      await loadShell();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setRunningMultiTenant(false);
      setActiveMultiTenantJob(null);
    }
  };


  const executeSend = async (content: string, {
    hostedProviderConsent, conversationIdOverride, workspaceContext, modelOverride, workspaceSummary, resultSelection, localBrief,
  }: {
    localBrief?: boolean;
    hostedProviderConsent?: HostedProviderConsentInput;
    conversationIdOverride?: string | null;
    workspaceContext?: WorkspacePromptContextInput;
    /** This request only, on the provider the admin chose after the local model could not do it. */
    modelOverride?: ChatModelOverride;
    /** The summary of `workspaceContext` as the admin saw it; defaults to the composer's. */
    workspaceSummary?: WorkspacePromptContextSummary;
    resultSelection?: RunEvidenceSelection;
  }) => {
    const api = window.openAdminOS;
    // The ref also stops a second click in the same tick, before `sending` updates.
    if (!api || !content || runInProgress || sendInFlightRef.current || !mountedRef.current || !inScope()) return;
    if (evidence.selection && !resultSelection) {
      setError("Review or remove the attached run before sending this question.");
      return;
    }
    const sentAtVersion = draftVersion.current;
    const targetConversationId =
      conversationIdOverride === null
        ? null
        : conversationIdOverride ?? activeConversationId;
    const pendingConversationId = targetConversationId ?? `pending_${window.crypto.randomUUID()}`;
    const pendingUserId = `pending_user_${window.crypto.randomUUID()}`;
    const pendingAssistantId = `pending_assistant_${window.crypto.randomUUID()}`;
    const pendingCreatedAt = new Date().toISOString();
    const initialProgress = createInitialChatProgress();
    const pendingUserMessage: IntuneChatMessage = {
      id: pendingUserId,
      conversationId: pendingConversationId,
      role: "user",
      content,
      status: "completed",
      createdAt: pendingCreatedAt,
      ...(resultSelection ? { resultQuestion: true } : {}),
    };
    const pendingAssistantMessage: IntuneChatMessage = {
      id: pendingAssistantId,
      conversationId: pendingConversationId,
      role: "assistant",
      content: "",
      status: "streaming",
      createdAt: pendingCreatedAt,
      ...(modelOverride
        ? {
            providerId: modelOverride.providerId,
            ...(modelOverride.model ? { model: modelOverride.model } : {}),
            // While it runs, the turn says where the accepted request is going; the host's answer replaces this.
            ...(modelFitOfferRef.current
              ? { switchedFrom: {
                  providerId: modelFitOfferRef.current.activeProviderId,
                  ...(modelFitOfferRef.current.activeModel ? { model: modelFitOfferRef.current.activeModel } : {}),
                  reason: modelFitOfferRef.current.issue.reason,
                  toOnDevice: state.providers.find((entry) => entry.id === modelOverride.providerId)?.isLocal === true,
                } }
              : {}),
          }
        : localBrief
          ? { localBrief: true }
          : { providerId: provider?.id ?? state.activeProviderId, ...(activeModel ? { model: activeModel } : {}) }),
    };

    sendInFlightRef.current = true;
    followLatestRef.current = true;
    setShowScrollToLatest(false);
    dispatchSend({ type: "send" });
    if (resultSelection) evidence.change(null);
    setSending(true);
    setFailedRequest(null);
    // A retry the host refuses before sending anything gets its choices back (below).
    const offerBeforeRetry = modelOverride ? modelFitOfferRef.current : null;
    setModelFitOffer(null);
    setModelFitAccept(null);
    setError(null);
    setNotice(null);
    clearProgressTimer();
    setChatProgress(initialProgress);
    setProgressAssistantMessageId(pendingAssistantId);
    setOptimisticDraft({
      userMessage: pendingUserMessage,
      assistantMessage: pendingAssistantMessage,
    });
    setMessages((current) => [
      ...(targetConversationId ? current : []),
      pendingUserMessage,
      pendingAssistantMessage,
    ]);
    // A model fit retry sends the original question; a different draft the admin typed since stays.
    // An emptied composer counts as an edit too: a later failure does not put the question back.
    const keepDraft = Boolean(modelOverride) && input.trim() !== content.trim();
    if (!keepDraft) {
      setInput("");
      // Keep a selected result and its question together until the host admits
      // them. A refused send must not leave the text behind without its scope.
      if (!resultSelection) clearChatDraft(draftKey(targetConversationId));
    }
    let failed = false;
    let cancelled = false;
    let reachedTerminal = false;
    // The host claims a model fit offer before it reports the stream started.
    let startedSeen = false;
    const streamId = window.crypto.randomUUID();
    // This send may still be in preflight when the admin starts another
    // conversation. Subsequent typing belongs to this stream until admission.
    if (!targetConversationId || resultSelection) pendingDraftSlot.current = draftKey("pending_" + streamId);
    let admittedId = targetConversationId;
    const transferDraft = (id: string) => {
      admittedId = id;
      const slot = pendingDraftSlot.current;
      if (!slot) return;
      if (draftVersion.current !== sentAtVersion) writeChatDraft(draftKey(id), readChatDraft(slot));
      else if (resultSelection) clearChatDraft(draftKey(id));
      clearChatDraft(slot);
      pendingDraftSlot.current = null;
    };
    activeStreamIdRef.current = streamId;
    const sendTenantId = state.activeTenantId;
    const tenantStillActive = () => inScope() && activeTenantIdRef.current === sendTenantId;
    startLiveChatRun({
      streamId,
      ...(sendTenantId ? { tenantId: sendTenantId } : {}),
      conversationId: targetConversationId,
      assistantMessageId: pendingAssistantId,
      messages: [pendingUserMessage, pendingAssistantMessage],
      progress: initialProgress,
    });
    // Each change goes to this page and to the live run, which a Chat page
    // mounted later in the run reads.
    const applyMessages = (update: (current: IntuneChatMessage[]) => IntuneChatMessage[]) => {
      setMessages(update);
      updateLiveChatRun(streamId, (run) => ({ ...run, messages: update(run.messages) }));
    };
    try {
      const result = await api.streamIntuneChatMessage(
        {
          conversationId: targetConversationId ?? undefined,
          content,
          refreshIfStale: true,
          ...(hostedProviderConsent ? { hostedProviderConsent } : {}),
          ...(workspaceContext ? { workspaceContext } : {}),
          ...(modelOverride ? { modelOverride } : {}),
          ...(resultSelection ? { runEvidence: resultSelection } : {}),
        },
        (event) => {
          // After a tenant switch this stream belongs to the previous
          // tenant's scope: let it finish host-side, but stop painting
          // its tenant's data into the new tenant's shell.
          if (!tenantStillActive()) {
            endLiveChatRun(streamId);
            return;
          }
          if (event.type === "started") {
            startedSeen = true;
            dispatchSend({ type: "stream" });
            setOptimisticDraft(null);
            setPendingConversation(event.conversation);
            upsertConversation(event.conversation);
            transferDraft(event.conversation.id);
            if (mountedRef.current && !targetConversationId) {
              promote(event.conversation.id);
              openConversation(event.conversation.id, { replace: true });
            }
            setCacheStatus(event.cacheStatus);
            setProgressAssistantMessageId(event.assistantMessage.id);
            updateLiveChatRun(streamId, (run) => ({ ...run, conversationId: event.conversation.id, assistantMessageId: event.assistantMessage.id }));
            applyMessages((current) => {
              const withoutDraft = current.filter(
                (message) =>
                  message.id !== pendingUserId &&
                  message.id !== pendingAssistantId &&
                  message.id !== event.userMessage.id &&
                  message.id !== event.assistantMessage.id,
              );
              return [...withoutDraft, event.userMessage, event.assistantMessage];
            });
          }
          if (event.type === "steps") {
            applyMessages((current) =>
              upsertMessage(
                current,
                {
                  id: event.assistantMessageId,
                  conversationId: event.conversationId,
                  role: "assistant",
                  content: "",
                  status: "streaming",
                  createdAt: new Date().toISOString(),
                  steps: event.steps,
                },
                (existing) => ({ ...existing, steps: appendOnlySteps(existing.steps, event.steps) }),
              ),
            );
          }
          if (event.type === "status") {
            const progress = progressFromStatusEvent(event);
            setChatProgress(progress);
            updateLiveChatRun(streamId, (run) => ({ ...run, progress }));
            if (event.cacheStatus) {
              setCacheStatus(event.cacheStatus);
            }
          }
          if (event.type === "delta") {
            applyMessages((current) =>
              upsertMessage(
                current,
                {
                  id: event.assistantMessageId,
                  conversationId: event.conversationId,
                  role: "assistant",
                  content: event.content,
                  status: "streaming",
                  createdAt: new Date().toISOString(),
                  ...(event.providerId ? { providerId: event.providerId } : {}),
                  ...(event.model ? { model: event.model } : {}),
                },
                (existing) => ({
                  ...existing,
                  content: event.content,
                  providerId: event.providerId ?? existing.providerId,
                  model: event.model ?? existing.model,
                }),
              ),
            );
          }
          if (
            event.type === "completed" ||
            event.type === "failed" ||
            event.type === "cancelled"
          ) {
            transferDraft(event.result.conversation.id);
            endLiveChatRun(streamId);
            setOptimisticDraft(null);
            setCacheStatus(event.result.cacheStatus);
            setMessages((current) => {
              const withoutPending = current.filter(
                (message) =>
                  message.id !== pendingUserId && message.id !== pendingAssistantId,
              );
              const withUser = upsertMessage(withoutPending, event.result.userMessage);
              return upsertMessage(withUser, event.result.assistantMessage);
            });
            // The local model could not do this request: the notice replaces the
            // generic error and offers what else is configured (mockup 36).
            const modelFit = event.type === "cancelled" ? undefined : event.result.assistantMessage.modelFit;
            const offerId = modelFit?.offerId;
            if (modelFit && offerId) {
              // The question stays the draft of the conversation it failed in, so it is in the
              // composer once that conversation opens, and decline does not need to put it back.
              // A different draft the admin kept stays the stored draft too.
              if (event.type === "failed" && !keepDraft && draftVersion.current === sentAtVersion && mountedRef.current) writeChatDraft(draftKey(event.result.conversation.id), content);
              setModelFitOffer({
                issue: { ...modelFit, offerId },
                assistantMessageId: event.result.assistantMessage.id,
                content,
                conversationId: event.result.conversation.id,
                ...(sendTenantId ? { tenantId: sendTenantId } : {}),
                activeProviderId: provider?.id ?? state.activeProviderId,
                ...(activeModel ? { activeModel } : {}),
                ...(event.type === "completed" ? { answered: true } : {}),
                ...(workspaceContext ? { workspaceContext } : {}),
                ...(workspaceContext && (workspaceSummary ?? workspaceContextSummary) ? { workspaceContextSummary: workspaceSummary ?? workspaceContextSummary } : {}),
              });
            }
            if (event.type === "failed") {
              reachedTerminal = true;
              failed = true;
              dispatchSend({ type: "fail" });
              if (!offerId) setError(event.error);
              setFailedRequest(resultSelection ? null : { content, conversationId: event.result.conversation.id });
              if (!resultSelection && !keepDraft && draftVersion.current === sentAtVersion) setInput(content);
            }
            if (event.type === "completed") {
              reachedTerminal = true;
              dispatchSend({ type: "complete" });
            }
            if (event.type === "cancelled") {
              reachedTerminal = true;
              cancelled = true;
              dispatchSend({ type: "stopped" });
              setChatProgress(createStoppedChatProgress("Response stopped."));
            }
          }
        },
        { streamId },
      );
      if (tenantStillActive()) {
        transferDraft(result.conversation.id);
        setPendingConversation(result.conversation);
        upsertConversation(result.conversation);
        setCacheStatus(result.cacheStatus);
        // An answer finishing in another conversation must never navigate back.
        if (!startedSeen && mountedRef.current && !targetConversationId) {
          promote(result.conversation.id);
          openConversation(result.conversation.id, { replace: true });
        }
        await loadShell();
      }
    } catch (caught) {
      failed = true;
      // A rejection that lands after a tenant switch must not restore
      // the previous tenant prompt, error, or transcript into the new
      // tenant composer. The finally block still resets send state.
      if (!tenantStillActive()) return;
      setOptimisticDraft(null);
      const errorMessage = caught instanceof Error ? caught.message : String(caught);
      if (!reachedTerminal) dispatchSend({ type: "fail" });
      setError(errorMessage);
      // The host refused the retry before it started (and before it used the offer), so the choices
      // it tells the admin to make again are shown again. The withdrawal checks still drop them if
      // the conversation, organization or model changed.
      // Each offer comes back once: if the host had used it before refusing, choosing it again is
      // refused too, and the admin is not looped through the same refusal.
      // A refusal that ends the offer (expired, used, another question, the model changed) tells the
      // admin to send the question again instead, so its choices do not come back.
      const offerEnded = errorMessage.includes(MODEL_FIT_RESEND);
      if (offerBeforeRetry && !offerEnded && !reachedTerminal && !startedSeen && !restoredOfferIdsRef.current.has(offerBeforeRetry.issue.offerId)) {
        restoredOfferIdsRef.current.add(offerBeforeRetry.issue.offerId);
        setModelFitOffer(offerBeforeRetry);
      }
      setFailedRequest(resultSelection ? null : { content, conversationId: admittedId });
      if (!keepDraft && draftVersion.current === sentAtVersion && (!resultSelection || !startedSeen)) {
        if (resultSelection) evidence.change(resultSelection);
        setInput(content);
      }
      setChatProgress({
        message: "Chat answer failed.",
        progressPercent: 100,
        steps: [
          { id: "cache-check", label: "Check cached tenant data", status: "completed" },
          { id: "context-pack", label: "Build answer context", status: "failed" },
          { id: "model-answer", label: "Generate response", status: "pending" },
        ],
      });
      setMessages((current) =>
        upsertMessage(
          current,
          {
            id: pendingAssistantId,
            conversationId: pendingConversationId,
            role: "assistant",
            content: `Chat answer failed. ${errorMessage}`,
            status: "failed",
            createdAt: new Date().toISOString(),
            providerId: provider?.id ?? state.activeProviderId,
            ...(activeModel ? { model: activeModel } : {}),
          },
          // A send the host refused never reached a provider, so the optimistic destination goes.
          ({ switchedFrom: _optimistic, ...existing }) => ({
            ...existing,
            content: existing.content.trim()
              ? existing.content
              : `Chat answer failed. ${errorMessage}`,
            status: "failed",
          }),
        ),
      );
    } finally {
      if (pendingDraftSlot.current) {
        if (mountedRef.current && tenantStillActive() && draftVersion.current !== sentAtVersion) {
          writeChatDraft(activeDraftSlot, readChatDraft(pendingDraftSlot.current));
        }
        clearChatDraft(pendingDraftSlot.current);
        pendingDraftSlot.current = null;
      }
      endLiveChatRun(streamId);
      if (activeStreamIdRef.current === streamId) activeStreamIdRef.current = null;
      sendInFlightRef.current = false;
      setSending(false);
      setStopping(false);
      if (mountedRef.current) scheduleProgressClear(cancelled ? 2200 : failed ? 3200 : 1800);
    }
  };

  const handleRetryFailedSend = async () => {
    const request = failedRequest;
    if (!request || sending) return;
    setError(null);
    await handleSend(request.content, request.conversationId);
  };

  const confirmHostedConsentAndSend = async () => {
    const pending = hostedConsentPrompt;
    if (!pending) return;
    if (pending.runEvidence && (JSON.stringify(runEvidence) !== JSON.stringify(pending.runEvidence) || pending.content !== input.trim())) {
      setHostedConsentPrompt(null);
      setError("The question or selection changed. Review them and send again.");
      return;
    }
    if (rememberHostedConsent && !pending.runEvidence) {
      rememberHostedChatConsent(pending.tenantId, pending.providerId, pending.model, pending.ollamaDestination);
    }
    setHostedConsentPrompt(null);
    await executeSend(pending.content, {
      hostedProviderConsent: { ...createHostedProviderConsent(
        pending.tenantId,
        pending.providerId,
        rememberHostedConsent,
        pending.workspaceContextSummary,
        pending.model,
        undefined,
        pending.ollamaDestination,
      ), ...(pending.runEvidence ? { runEvidence: pending.runEvidence, runEvidenceOfferId: pending.runEvidenceOfferId } : {}) },
      conversationIdOverride: pending.conversationId,
      workspaceContext: pending.workspaceContext,
      resultSelection: pending.runEvidence,
    });
  };

  const expireModelFitOffer = useCallback((offer: ModelFitOffer) => {
    if (modelFitOfferRef.current?.issue.offerId !== offer.issue.offerId) return;
    modelFitChoiceRef.current += 1;
    setModelFitOffer(null);
    setModelFitAccept(null);
    setNotice(`This choice has expired. ${MODEL_FIT_RESEND}`);
    window.requestAnimationFrame(() => composerRef.current?.focus());
  }, []);

  const checkModelFitExpiry = (offer: ModelFitOffer) => {
    if (offer.issue.offerExpiresAt === undefined || Date.now() < offer.issue.offerExpiresAt) return false;
    expireModelFitOffer(offer);
    return true;
  };

  // A model fit choice runs this one request on the chosen provider. A
  // local one starts model processing on this device. A hosted one
  // opens the accept step first and sends only from its Send button.
  const chooseModelFit = async (offer: ModelFitOffer, choice: ModelFitChoice) => {
    if (checkModelFitExpiry(offer)) return;
    const override: ChatModelOverride = {
      offerId: offer.issue.offerId,
      providerId: choice.providerId,
      ...(choice.model ? { model: choice.model } : {}),
    };
    // The request exactly as it failed, with the workspace selection it had.
    const workspaceContext = offer.workspaceContext;
    if (choice.isLocal) {
      modelFitChoiceRef.current += 1;
      void executeSend(offer.content, { conversationIdOverride: offer.conversationId, workspaceContext,
        modelOverride: override, workspaceSummary: offer.workspaceContextSummary });
      return;
    }
    const contextSummary = offer.workspaceContextSummary;
    const choiceId = (modelFitChoiceRef.current += 1);
    // Where the provider is reached as this accept step opens; the host refuses a send that goes elsewhere.
    const destination = await window.openAdminOS?.getProviderDestination?.(choice.providerId).catch(() => undefined);
    // A later choice, or a withdrawn offer, supersedes this lookup.
    if (choiceId !== modelFitChoiceRef.current || modelFitOfferRef.current?.issue.offerId !== offer.issue.offerId || checkModelFitExpiry(offer)) return;
    // Without a destination the host would refuse the send, so the accept step does not open.
    if (window.openAdminOS?.getProviderDestination && !destination) {
      setNotice(MODEL_FIT_COPY.destinationFailedChat(choice.providerName));
      return;
    }
    setModelFitAccept({
      offer,
      override: { ...override, ...(destination ? { destination } : {}) },
      prompt: {
        content: offer.content,
        conversationId: offer.conversationId,
        ...(offer.tenantId ? { tenantId: offer.tenantId } : {}),
        providerId: choice.providerId,
        providerName: choice.providerName,
        ...(choice.model ? { model: choice.model } : {}),
        ...(workspaceContext ? { workspaceContext } : {}),
        ...(contextSummary ? { workspaceContextSummary: contextSummary } : {}),
        toolHosts: chatToolHosts(state),
      },
      composerAtOpen: input,
      attachmentsAtOpen: currentAttachmentsKey,
    });
  };

  const confirmModelFitAndSend = async () => {
    const pending = modelFitAccept;
    if (!pending || checkModelFitExpiry(pending.offer)) return;
    setModelFitAccept(null);
    // Never a remembered acknowledgement: the host refuses one for an override.
    await executeSend(pending.prompt.content, {
      hostedProviderConsent: createHostedProviderConsent(pending.prompt.tenantId, pending.prompt.providerId, false, pending.prompt.workspaceContextSummary, pending.prompt.model, pending.override.offerId),
      conversationIdOverride: pending.prompt.conversationId,
      workspaceContext: pending.prompt.workspaceContext,
      modelOverride: pending.override,
      workspaceSummary: pending.prompt.workspaceContextSummary,
    });
  };

  const closeModelFit = (next: "split" | "keep") => {
    const offer = modelFitOffer;
    setModelFitOffer(null);
    setModelFitAccept(null);
    if (!offer) return;
    if (!offer.answered) {
      // The failed question is the conversation's draft already; whatever the admin made of it,
      // an edit or a cleared draft, stays as it is. Split says the question is back, so an
      // empty composer gets it again.
      if (next === "split" && input.trim() === "") setInput(offer.content);
      setNotice(next === "split" ? MODEL_FIT_COPY.splitNotice : MODEL_FIT_COPY.declined(modelFitReturnModel(offer)));
    }
    window.requestAnimationFrame(() => composerRef.current?.focus());
  };

  // An offer belongs to its conversation, organization and active model. A
  // new chat opens on no conversation until the host names it, so the offer
  // waits for its id there; any other conversation, or a change of model or
  // organization, withdraws it.
  const modelFitOfferShown = modelFitOffer !== null && activeConversationId === modelFitOffer.conversationId;
  const { choices: fitChoices, checkingLocalContext } = useModelFitChoices({
    issue: modelFitOfferShown ? modelFitOffer.issue : undefined,
    providers: state.providers,
    activeModelByProviderId: state.activeModelByProviderId,
    managedPolicy: state.managedPolicy,
  });
  // The choices shorten the transcript. Reveal the recovery details for the
  // current turn instead of restoring the question or scrolling past them to
  // the bottom of an attached table. Leave keyboard focus in the composer.
  useLayoutEffect(() => {
    if (!modelFitOfferShown || runInProgress || modelFitAccept) return;
    const root = messagesScrollRef.current;
    const recovery = root?.querySelector<HTMLElement>("[data-model-fit-recovery]");
    if (!root || !recovery) return;
    restoreConversationScrollRef.current = scrollKey;
    scrollRevision.current++;
    followLatestRef.current = false;
    recovery.scrollIntoView({ block: "center", behavior: "instant" });
    setShowScrollToLatest(root.scrollHeight - root.scrollTop - root.clientHeight >= 56);
  }, [scrollKey, modelFitOfferShown, modelFitOffer?.assistantMessageId, runInProgress, modelFitAccept, checkingLocalContext]);
  useEffect(() => {
    if (!modelFitOfferShown || modelFitOffer?.issue.offerExpiresAt === undefined) return;
    const delay = modelFitOffer.issue.offerExpiresAt - Date.now();
    if (delay <= 0) {
      expireModelFitOffer(modelFitOffer);
      return;
    }
    const timer = window.setTimeout(() => expireModelFitOffer(modelFitOffer), delay);
    return () => window.clearTimeout(timer);
  }, [expireModelFitOffer, modelFitOffer, modelFitOfferShown]);
  // The accept step sends the question it shows. Editing the composer or the
  // attachments while it is open closes it unsent, so nothing changed goes out
  // under an acceptance of something else.
  useEffect(() => {
    if (!modelFitAccept) return;
    if (input !== modelFitAccept.composerAtOpen || currentAttachmentsKey !== modelFitAccept.attachmentsAtOpen) {
      setModelFitAccept(null);
      setNotice(MODEL_FIT_COPY.acceptWithdrawn);
    }
  }, [currentAttachmentsKey, input, modelFitAccept]);
  useEffect(() => {
    if (!modelFitOffer) return;
    const otherConversation = activeConversationId !== null && activeConversationId !== modelFitOffer.conversationId;
    const otherTenant = (state.activeTenantId ?? undefined) !== modelFitOffer.tenantId;
    const otherModel = (provider?.id ?? state.activeProviderId) !== modelFitOffer.activeProviderId || activeModel !== modelFitOffer.activeModel;
    if (otherConversation || otherTenant || otherModel) {
      setModelFitOffer(null);
      // An open accept step says why it closed and gives the keyboard a place to land.
      if (modelFitAccept && !otherConversation) {
        setNotice(MODEL_FIT_COPY.offerWithdrawn);
        window.requestAnimationFrame(() => composerRef.current?.focus());
      }
      setModelFitAccept(null);
    }
  }, [activeConversationId, activeModel, modelFitAccept, modelFitOffer, provider?.id, state.activeProviderId, state.activeTenantId]);
  // The accept step names one provider and model. When that is no longer a choice (a policy refresh,
  // a failed check), it closes unsent and the offer stays, so the admin can choose another option.
  useEffect(() => {
    if (!modelFitAccept) return;
    const current = modelFitChoices({
      issue: modelFitAccept.offer.issue,
      providers: state.providers,
      activeModelByProviderId: state.activeModelByProviderId,
      managedPolicy: state.managedPolicy,
    });
    const still = current.hosted.some((choice) => choice.providerId === modelFitAccept.prompt.providerId && choice.model === modelFitAccept.prompt.model);
    if (!still) {
      setModelFitAccept(null);
      setNotice(MODEL_FIT_COPY.acceptProviderGone(modelFitAccept.prompt.providerName));
    }
  }, [modelFitAccept, state.activeModelByProviderId, state.managedPolicy, state.providers]);

  const confirmHostedBatchConsentAndRun = async () => {
    if (!showBatchConsent || !multiTenantPreflight) return;
    setShowBatchConsent(false);
    await runMultiTenantQuery(
      createHostedBatchProviderConsent(multiTenantPreflight, new Date().toISOString()),
    );
  };

  useEffect(() => {
    const routeState = location.state as IntuneChatRouteState | null;
    if (routeState?.screenQuestionDraft && !loading && activeTenant) {
      navigate(location.pathname, { replace: true, state: null });
      setInput(routeState.screenQuestionDraft);
      return;
    }
    const resumed = routeState?.resumePendingIntent;
    if (
      resumed?.kind === "chat-send" &&
      resumedIntentRef.current !== resumed.createdAt &&
      !loading &&
      activeTenant
    ) {
      resumedIntentRef.current = resumed.createdAt;
      navigate(location.pathname, { replace: true, state: null });
      if (resumed.tenantId !== activeTenant.id || resumed.homeAccountId !== activeTenant.homeAccountId ||
          resumed.connectionId !== activeTenant.connectionId || resumed.conversationId !== activeConversationId) {
        setNotice("The organization or conversation changed during setup. Review your question and send it again.");
        return;
      }
      const saved = readComposerDraft(draftKey(resumed.conversationId));
      if (resumed.withRunEvidence || saved.selection || evidence.selection) {
        setNotice("Review your selection from the attached result before sending your question.");
        return;
      }
      const draft = saved.text.trim();
      if (draft) {
        setInput(draft);
        void handleSend(draft, resumed.conversationId);
      }
      return;
    }
    const initialQuestion =
      typeof routeState?.initialQuestion === "string"
        ? routeState.initialQuestion.trim()
        : "";
    if (
      !initialQuestion ||
      initialQuestionConsumedRef.current ||
      loading ||
      !activeTenant
    ) {
      return;
    }

    initialQuestionConsumedRef.current = true;
    navigate(location.pathname, { replace: true, state: null });
    openConversation(null, { replace: true });
    setMessages([]);
    void handleSend(initialQuestion, null);
  }, [activeTenant, handleSend, loading, location.pathname, location.state, navigate]);

  const applySavedQuery = (query: SavedMultiTenantQuery) => {
    setSelectedSavedQueryId(query.id);
    setInput(query.prompt);
    if (query.defaultScope?.kind === "all") {
      setScopeMode("all");
    } else if (query.defaultScope?.kind === "selected") {
      setScopeMode("selected");
      if (query.defaultScope.tenantIds.length > 0) {
        setSelectedTenantIds(query.defaultScope.tenantIds);
      }
    }
    window.requestAnimationFrame(() => composerRef.current?.focus());
  };

  const toggleTenantSelection = (tenantId: string) => {
    setSelectedTenantIds((current) =>
      current.includes(tenantId)
        ? current.filter((id) => id !== tenantId)
        : [...current, tenantId],
    );
  };

  const toggleGroupSelection = (groupId: string) => {
    setSelectedGroupIds((current) =>
      current.includes(groupId)
        ? current.filter((id) => id !== groupId)
        : [...current, groupId],
    );
  };

  const saveCurrentTenantGroup = async () => {
    const api = window.openAdminOS;
    if (!api || !groupName.trim()) return;
    const tenantIds = multiTenantPreflight?.resolvedTenantIds ?? selectedTenantIds;
    if (tenantIds.length === 0) {
      setError("Select at least one tenant before saving a group.");
      return;
    }
    try {
      const group = await api.saveTenantGroup({
        name: groupName,
        tenantIds,
      });
      setTenantGroups(await api.listTenantGroups());
      setSelectedGroupIds((current) => [...new Set([...current, group.id])]);
      setGroupName("");
      setNotice(`Saved tenant group ${group.name}.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  const queueMultiTenantAgentBatch = async () => {
    const api = window.openAdminOS;
    const preflight = multiTenantPreflight;
    if (!api || !preflight || !selectedBatchAgentSlug || runningMultiTenant) return;
    setError(null);
    setBatchNotice(null);
    try {
      const result = await api.queueMultiTenantAgentBatch({
        agentSlug: selectedBatchAgentSlug,
        tenantScope: preflight.tenantScope,
        savedQueryId: selectedSavedQueryId || undefined,
        prompt: preflight.prompt,
      });
      setBatchNotice(
        `Queued ${result.runs.length} tenant-pinned run${result.runs.length === 1 ? "" : "s"}.`,
      );
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  const exportMultiTenantJob = async (
    job: MultiTenantChatJob,
    format: "md" | "json" | "csv",
  ) => {
    const api = window.openAdminOS;
    if (!api) return;
    const content =
      format === "json"
        ? `${JSON.stringify(job, null, 2)}\n`
        : format === "csv"
          ? buildDeviceCsv(job)
          : job.exportDossierMarkdown;
    const extension = format === "json" ? "json" : format === "csv" ? "csv" : "md";
    const result = await api.saveTextFile({
      suggestedName: `${safeFileName(job.prompt)}.${extension}`,
      content,
      filters: [
        {
          name: format === "json" ? "JSON" : format === "csv" ? "CSV" : "Markdown",
          extensions: [extension],
        },
      ],
    });
    if (!result.canceled) {
      setNotice(result.filePath ? `Exported result to ${result.filePath}.` : "Exported result.");
    }
  };

  const importSplitJob = async () => {
    const api = window.openAdminOS;
    const job = splitJob;
    if (!api || !job) return;
    try {
      const result = await api.importMultiTenantResultToWorkspaces({
        jobId: job.id,
        tenantMappings: job.comparisons
          .filter((tenant) => tenant.windowsDevices > 0 || tenant.status === "stale")
          .map((tenant) => ({
            tenantId: tenant.tenantId,
            title: `${tenant.tenantName} · ${job.prompt.slice(0, 80)}`,
          })),
      });
      setSplitResult(result);
      setNotice(
        `Created ${result.evidence.length} tenant-specific workspace evidence entr${result.evidence.length === 1 ? "y" : "ies"}.`,
      );
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  const handleTogglePinnedConversation = async (conversation: IntuneChatConversation) => {
    if (sending) return;
    setError(null);
    try {
      await togglePinned(conversation);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  const handleRunAgent = (slug: string, message: IntuneChatMessage, dryRun = false) => {
    const question = isPortableSkill(slug) ? previousUserPromptForMessage(displayedMessages, message) : null;
    const { conversationId, id: messageId } = message;
    const current = conversations.find(item => item.id === conversationId);
    if (!current || (current.scopeKind !== "multi-tenant" && current.tenantId && current.tenantId !== state.activeTenantId)) {
      setError("Reopen the original conversation in its organization before starting an agent.");
      return;
    }
    const linked = current.tenantId && current.scopeKind !== "multi-tenant";
    navigate(`/agents/${encodeURIComponent(slug)}/confirm`, {
      state: { runChoice: { dryRun, ...(question ? { skillQuestion: question } : {}), ...(linked
        ? { tenantId: state.activeTenantId, source: { type: "intune-chat", conversationId, messageId } }
        : { fromNewChat: true }) } },
    });
  };

  const handleEditPrompt = (message: IntuneChatMessage) => {
    if (sending || message.role !== "user") return;
    if (message.resultQuestion) {
      setNotice("Choose Ask about this result on the original run to review your selection again.");
      return;
    }
    openConversation(message.conversationId);
    setInput(message.content);
    setError(null);
    setNotice(null);
    window.requestAnimationFrame(() => composerRef.current?.focus());
  };

  const handleRegenerateResponse = async (message: IntuneChatMessage) => {
    if (sending || message.role !== "assistant") return;
    const previousPrompt = previousUserPromptForMessage(messages, message);
    if (!previousPrompt) {
      setError("Cannot regenerate this response because the previous prompt was not found.");
      return;
    }
    openConversation(message.conversationId);
    setError(null);
    setNotice(null);
    await handleSend(previousPrompt, message.conversationId);
  };

  const handleExportConversation = async () => {
    if (!activeConversation) return;
    setError(null);
    setNotice(null);
    try {
      const result = await exportConversation(activeConversation);
      if (result && !result.canceled) {
        setNotice(
          result.filePath
            ? `Exported conversation to ${result.filePath}.`
            : "Exported conversation.",
        );
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  const handleCreateWorkspaceFromConversation = async () => {
    if (!activeConversation || activeConversation.scopeKind === "multi-tenant") return;
    setError(null);
    setNotice(null);
    try {
      await moveToWorkspace(activeConversation);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  const handleCopyMessage = async (message: IntuneChatMessage) => {
    // An answer is copied with the citation numbers it shows.
    const text = (message.role === "assistant" ? renumberCitations(message.content, message.documentationSources ?? []) : message.content).trim();
    if (!text) return;
    try {
      await copyTextToClipboard(text);
      setCopiedMessageId(message.id);
      if (copiedClearTimerRef.current !== null) {
        window.clearTimeout(copiedClearTimerRef.current);
      }
      copiedClearTimerRef.current = window.setTimeout(() => {
        setCopiedMessageId(null);
        copiedClearTimerRef.current = null;
      }, 1600);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  const handlePinMessageToWorkspace = async () => {
    const api = window.openAdminOS;
    const message = pinTarget;
    const workspaceId = pinWorkspaceId || workspaces[0]?.id;
    if (!api || !message || !workspaceId || !activeTenant) return;
    setError(null);
    setNotice(null);
    try {
      const workspace = workspaces.find((entry) => entry.id === workspaceId);
      const evidence = await api.pinWorkspaceEvidence({
        workspaceId,
        tenantId: activeTenant.id,
        title: `Chat answer · ${formatDateTime(message.createdAt)}`,
        sourceType: "chat-message",
        sourceRef: {
          conversationId: message.conversationId,
          messageId: message.id,
        },
        content: {
          role: message.role,
          content: message.content,
          sources: message.sources ?? [],
          ...(message.dataTables?.some(table => table.source === "live") ? { dataTables: message.dataTables } : {}),
          agentSuggestions: message.agentSuggestions ?? [],
        },
        ...(message.sources?.[0]?.refreshedAt
          ? {
              freshness: {
                resource: message.sources[0].resource,
                refreshedAt: message.sources[0].refreshedAt,
                rowCount: message.sources[0].rows,
                cacheStatus: message.sources[0].source,
              },
            }
          : {}),
      });
      setNotice(
        `Pinned evidence to ${workspace?.title ?? "workspace"} as ${evidence.title}.`,
      );
      setPinTarget(null);
      setPinWorkspaceId("");
      const nextWorkspaces = await api.listWorkspaces();
      setAllWorkspaces(nextWorkspaces);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  const workspaceView = panelMode === "workspaces";
  const scopeLabel =
    scopeMode === "all"
      ? "All connected tenants"
      : scopeMode === "selected"
        ? `${selectedTenantIds.length} selected tenant${selectedTenantIds.length === 1 ? "" : "s"}`
        : activeTenant?.displayName ?? "No organization";
  // Oldest, like the per-answer header: the stalest refreshed resource
  // bounds how current the cached picture can be. The epoch stale
  // marker is excluded here so one resource invalidated by a write
  // does not date the whole cache to before that write.
  const refreshedValues =
    cacheStatus?.resources.flatMap((resource) => resource.refreshedAt ?? []) ?? [];
  const hasStaleMarkedResource = refreshedValues.some((value) => Date.parse(value) === 0);
  const latestCacheRefresh = oldestTimestamp(
    refreshedValues.filter((value) => Date.parse(value) !== 0),
  );
  const homeFreshness = latestCacheRefresh
    ? `Graph data from ${formatRelativeAge(latestCacheRefresh)}`
    : hasStaleMarkedResource
      ? "Graph data is stale since the last write"
      : "Graph data has not been cached yet";
  const updateNeedsAttention =
    updateContext?.state.status === "ready" || updateContext?.state.status === "error";
  const needsYouCount =
    decisions.length + openFindings.length + (updateNeedsAttention ? 1 : 0);
  const homeSuggestions = promptGroups.flatMap((group) => group.prompts).slice(0, 3);
  // After a connect, the starters come from what was connected (mockup 32, section B).
  const starterGroups = connectedStarters(activeTenant);
  const ownershipBlocked = Boolean(blockedChatId && blockedChatId === activeConversationId);
  const unavailableTitle = ownershipBlocked ? UNVERIFIED_CHAT_TITLE : "Conversation not found";
  const unavailableConversation = ownershipBlocked || Boolean(
    shellLoaded &&
      routeConversationId &&
      conversationSearch.trim() === "" &&
      !activeConversation,
  );
  useEffect(() => {
    const onRenameShortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key !== "F2" || !activeConversation || workspaceView || sending) return;
      event.preventDefault();
      requestRename(activeConversation);
    };
    window.addEventListener("keydown", onRenameShortcut);
    return () => window.removeEventListener("keydown", onRenameShortcut);
  }, [activeConversation, requestRename, sending, workspaceView]);
  const displayedMessages = mergeOptimisticMessages(
    adoptedRun ? adoptedRun.messages.reduce((list, message) => upsertMessage(list, message), messages) : messages,
    optimisticDraft,
  );
  const latestAssistantMessageId = [...displayedMessages]
    .reverse()
    .find((message) => message.role === "assistant" && !receipts.has(message.id))?.id;
  const progressMessageVisible =
    shownProgressMessageId !== null &&
    displayedMessages.some((message) => message.id === shownProgressMessageId);
  // The first follow-up of the latest answer, offered as ghost text until dismissed.
  const latestAssistant = displayedMessages.find((message) => message.id === latestAssistantMessageId);
  const latestFollowUp = latestAssistant?.status === "completed" && latestAssistant.id !== shownProgressMessageId ? latestAssistant.followUps?.[0] : undefined;
  const composerSuggestion = latestFollowUp && `${latestAssistant!.id}:${latestFollowUp}` !== dismissedSuggestion
    ? { text: latestFollowUp, key: `${latestAssistant!.id}:${latestFollowUp}` }
    : undefined;
  const fillComposer = (value: string) => {
    setInput(value);
    writeChatDraft(draftKey(activeConversationId), value, evidence.selection);
    window.requestAnimationFrame(() => composerRef.current?.focus());
  };

  useCompanionDraft(
    state, !loading && shellLoaded && !activeConversationId && !workspaceView,
    Boolean(input || evidence.selection || attachedWorkspaceId || selectedSavedQueryId || scopeMode !== "active" ||
      runInProgress || runningMultiTenant || hostedConsentPrompt || multiTenantPreflight || modelFitOfferShown),
    fillComposer, setNotice,
  );

  const scrollToLatest = () => {
    const scrollRoot = messagesScrollRef.current;
    if (!scrollRoot) return;
    scrollRevision.current++;
    followLatestRef.current = true;
    setShowScrollToLatest(false);
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth";
    if (typeof scrollRoot.scrollTo === "function") {
      scrollRoot.scrollTo({ top: scrollRoot.scrollHeight, behavior });
    } else {
      scrollRoot.scrollTop = scrollRoot.scrollHeight;
    }
  };

  const handleConversationScroll = () => {
    const scrollRoot = messagesScrollRef.current;
    if (!scrollRoot) return;
    scrollRevision.current++;
    const atBottom =
      scrollRoot.scrollHeight - scrollRoot.scrollTop - scrollRoot.clientHeight < 56;
    followLatestRef.current = atBottom;
    setShowScrollToLatest(!atBottom);
  };

  const handleModelSelect = async (providerId: ProviderId, model: string) => {
    setError(null);
    try {
      // Always persist the pick, even when it names the displayed
      // provider: getAppState masks a missing persisted provider as
      // the first live one, so re-picking the displayed provider is
      // the recovery path that repairs the persisted id.
      await setActiveProvider(providerId);
      await setActiveModel(providerId, model);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  const composerScopeProps = {
    label: scopeLabel,
    scopeMode,
    onScopeModeChange: setScopeMode,
    tenants,
    activeTenantId: state.activeTenantId,
    selectedTenantIds,
    onToggleTenant: toggleTenantSelection,
    tenantGroups,
    selectedGroupIds,
    onToggleGroup: toggleGroupSelection,
    workspaces,
    workspace: attachedWorkspace,
    attachedWorkspaceId,
    onWorkspaceChange: setAttachedWorkspaceId,
    selectedEvidenceIds: selectedWorkspaceEvidenceIds,
    onToggleEvidence: (id: string) =>
      setSelectedWorkspaceEvidenceIds((current) =>
        current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id],
      ),
    selectedNoteIds: selectedWorkspaceNoteIds,
    onToggleNote: (id: string) =>
      setSelectedWorkspaceNoteIds((current) =>
        current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id],
      ),
    includeInstructions: includeWorkspaceInstructions,
    onIncludeInstructionsChange: setIncludeWorkspaceInstructions,
    disabled: unavailableConversation || runInProgress || runningMultiTenant,
  };

  const renderComposer = (placement: "home" | "docked") => (
    <>
    {modelFitAccept && modelFitOfferShown && modelFitAccept.offer.issue.offerId === modelFitOffer?.issue.offerId ? (
      <HostedChatConsentPanel
        prompt={modelFitAccept.prompt}
        tenantName={tenants.find((tenant) => tenant.id === modelFitAccept.prompt.tenantId)?.displayName}
        remember={false}
        onRememberChange={() => undefined}
        modelFit={{ issue: modelFitAccept.offer.issue, returnModel: modelFitReturnModel(modelFitAccept.offer) }}
        onClose={() => {
          setModelFitAccept(null);
          // Back to the notice the admin chose from.
          window.requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-model-fit]")?.focus());
        }}
        onConfirm={() => void confirmModelFitAndSend()}
        onUseLocal={() => setModelFitAccept(null)}
      />
    ) : modelFitOffer && modelFitOfferShown && fitChoices && !runInProgress ? (
      <ModelFitNotice
        issue={modelFitOffer.issue}
        choices={fitChoices}
        checkingLocalContext={checkingLocalContext}
        surface="chat"
        returnModel={modelFitReturnModel(modelFitOffer)}
        answered={modelFitOffer.answered === true}
        onChoose={(choice) => void chooseModelFit(modelFitOffer, choice)}
        onSplit={() => closeModelFit("split")}
        onKeep={() => closeModelFit("keep")}
        onOpenProviders={() => navigate("/settings/providers")}
      />
    ) : null}
    {hostedConsentPrompt ? (
      <HostedChatConsentPanel
        prompt={hostedConsentPrompt}
        // Read at render, so a rename while the panel is open shows here too.
        tenantName={tenants.find((tenant) => tenant.id === hostedConsentPrompt.tenantId)?.displayName}
        remember={rememberHostedConsent}
        onRememberChange={setRememberHostedConsent}
        onClose={() => {
          setHostedConsentPrompt(null);
          window.requestAnimationFrame(() => composerRef.current?.focus());
        }}
        onConfirm={() => void confirmHostedConsentAndSend()}
        onUseLocal={() => {
          setHostedConsentPrompt(null);
          navigate("/settings/providers");
        }}
      />
    ) : null}
    {runEvidence && reportAttachment && <RunEvidencePanel value={reportAttachment}
      organization={activeTenant?.displayName ?? "No organization"} destination={dataBoundary.label}
      onAsk={input.trim() ? undefined : fillComposer}
      locked={!!hostedConsentPrompt || sending} onChange={selection => {
        evidence.change(selection);
        setError(null);
      }} />}
    {evidence.selection && !reportAttachment && <div role="status" className="mb-2 flex flex-wrap items-center gap-2 text-sm text-[var(--color-text-soft)]">
      {openingResult ? "Checking the attached run…" : "The run or destination may have changed. Review the selection before sending."}
      <Button size="sm" variant="secondary" disabled={openingResult} onClick={() => void attachResult(evidence.selection!.runId, true)}>
        Review result again
      </Button>
      <Button size="sm" variant="secondary" onClick={() => { evidence.change(null); setError(null); }}>Remove result</Button>
    </div>}
    <ChatComposer
      placement={placement}
      textareaRef={composerRef}
      value={input}
      onValueChange={(value) => {
        draftVersion.current++;
        if (multiTenantPreflight) batchEditCursor.current = composerRef.current?.selectionStart ?? null;
        setInput(value);
      }}
      onSend={() => void handleSend()}
      onStop={() => void handleStopGeneration()}
      sending={runInProgress}
      stopping={stopping}
      disabled={unavailableConversation || runningMultiTenant}
      activeTenant={activeTenant}
      scopeProps={composerScopeProps}
      installedAgents={state.installedAgents}
      savedQueries={savedQueries}
      onSavedQuery={applySavedQuery}
      providers={state.providers}
      activeProviderId={state.activeProviderId}
      activeModel={activeModel}
      onModelSelect={(providerId, model) => void handleModelSelect(providerId, model)}
      onOpenProviders={() => navigate("/settings/providers")}
      dataBoundary={dataBoundary}
      suggestion={composerSuggestion?.text}
      onDismissSuggestion={() => composerSuggestion && setDismissedSuggestion(composerSuggestion.key)}
    />
    </>
  );

  const homeOpen =
    !workspaceView &&
    activeConversationId === null &&
    !unavailableConversation &&
    !multiTenantPreflight &&
    displayedMessages.length === 0 &&
    !shownProgress;

  // A model that stops being ready, or a switch to another provider, clears the line, so it is never announced again by a later refresh.
  useEffect(() => {
    if (!modelReady || provider?.id !== modelReadyAnnouncement?.providerId) {
      setModelReadyAnnouncement((current) => (current ? null : current));
    }
  }, [modelReady, provider?.id, modelReadyAnnouncement?.providerId]);

  // The model choice can unmount as soon as the provider is ready, after a Retry, Scan again, Start or Use.
  // The Chat home keeps the live region and composer available across that change.
  useEffect(() => {
    if (!choiceDoneProviderId) return;
    setChoiceDoneProviderId(null);
    if (homeOpen && !activeTenant && modelReady && provider?.id === choiceDoneProviderId) {
      setModelReadyAnnouncement({ providerId: provider.id, text: FIRST_RUN_CHAT_COPY.modelReadyAfterChoice(provider.name) });
      // Only when focus went down with the closed choice: an admin who moved on keeps their place.
      const active = document.activeElement;
      if (!active || active === document.body) composerRef.current?.focus();
    }
  }, [choiceDoneProviderId, homeOpen, activeTenant, modelReady, provider]);

  const calmTopBar = shellChrome ? (
    <>
      <TopBarTitle>
        <span className="block max-w-full truncate text-sm font-medium text-[var(--color-text-soft)]">
          {workspaceView
            ? "Workspaces"
            : unavailableConversation
              ? unavailableTitle
              : activeConversation?.title ?? ""}
        </span>
      </TopBarTitle>
      <TopBarActions>
        {activeConversation && !workspaceView && !ownershipBlocked ? (
          <ConversationActionsMenu
            conversation={activeConversation}
            sending={sending}
            messagesAvailable={messages.length > 0}
            onRename={() => requestRename(activeConversation)}
            onTogglePin={() => void handleTogglePinnedConversation(activeConversation)}
            onExport={() => void handleExportConversation()}
            onMove={() => void handleCreateWorkspaceFromConversation()}
            onDelete={() => requestDelete(activeConversation)}
          />
        ) : null}
      </TopBarActions>
    </>
  ) : null;

  const calmModals = (
    <>
      <HostedBatchConsentModal
        preflight={showBatchConsent ? multiTenantPreflight : null}
        onClose={() => setShowBatchConsent(false)}
        onConfirm={() => void confirmHostedBatchConsentAndRun()}
      />
      <SplitToWorkspacesModal
        job={splitJob}
        result={splitResult}
        onClose={() => {
          setSplitJob(null);
          setSplitResult(null);
        }}
        onConfirm={() => void importSplitJob()}
      />
      <PinMessageToWorkspaceModal
        message={pinTarget}
        workspaces={workspaces}
        selectedWorkspaceId={pinWorkspaceId}
        onWorkspaceChange={setPinWorkspaceId}
        onClose={() => {
          setPinTarget(null);
          setPinWorkspaceId("");
        }}
        onConfirm={() => void handlePinMessageToWorkspace()}
      />
    </>
  );
  if (workspaceView) {
    return (
      <div className="relative flex min-h-0 flex-1 overflow-hidden bg-[var(--color-bg)]">
        {calmTopBar}
        <Workspaces
          embedded
          selectedWorkspaceId={routeWorkspaceId ?? null}
          createRequest={workspaceCreateRequest}
          onCreateRequestConsumed={consumeWorkspaceCreateRequest}
          onWorkspaceSelected={(workspaceId) =>
            navigate(
              workspaceId
                ? `/chat/workspaces/${encodeURIComponent(workspaceId)}`
                : "/chat?panel=workspaces",
            )
          }
          onWorkspacesChange={setAllWorkspaces}
        />
        {calmModals}
      </div>
    );
  }

  if (homeOpen) {
    return (
      <div className="relative flex min-h-0 flex-1 overflow-hidden bg-[var(--color-bg)]">
        {calmTopBar}
        <section className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[788px] px-6 pb-12 pt-[9vh]">
            {activeTenant ? (
              <div className="mb-[26px] flex items-center gap-4">
                <TenantTile tenantId={activeTenant.id} displayName={activeTenant.displayName} size="md" />
                <div className="min-w-0">
                  <h1 className="line-clamp-2 font-serif text-display font-medium tracking-[-0.015em] text-[var(--color-text)]">
                    {activeTenant.displayName}
                  </h1>
                  <p className="mt-1.5 text-base text-[var(--color-text-muted)]">{homeFreshness}</p>
                </div>
              </div>
            ) : (
              // Nothing connected: Chat answers from the model and references (SPEC.md 4a, 2026-11-08).
              <div className="mb-6 max-w-[660px]">
                <h1 className="font-serif text-display font-medium tracking-[-0.015em] text-[var(--color-text)]">
                  {FIRST_RUN_CHAT_COPY.homeTitle}
                </h1>
                <p className="mt-2 text-md leading-6 text-[var(--color-text-muted)]">
                  {FIRST_RUN_CHAT_COPY.homeSubtitle}
                </p>
              </div>
            )}
            {!activeTenant && !modelReady ? (
              <div className="mb-6">
                <ModelChoice
                  providers={state.providers}
                  activeProviderId={state.activeProviderId}
                  onSelectProvider={setActiveProvider}
                  onChoiceDone={setChoiceDoneProviderId}
                />
              </div>
            ) : null}
            {state.providerAutoSelectNotice ? (
              <ProviderAutoSelectNotice
                providerName={state.providerAutoSelectNotice.providerName}
                onOpenSettings={() => navigate("/settings/providers")}
                onDismiss={() => void dismissProviderAutoSelectNotice()}
              />
            ) : null}
            <ChatNotices
              error={error}
              notice={notice}
              retryLabel={failedRequest ? chatErrorCopy(error ?? "").action.label : undefined}
              onRetry={failedRequest ? () => void handleRetryFailedSend() : undefined}
              onReload={handleReloadAfterError}
              onOpenSettings={() => navigate("/settings/providers")}
              onDismissError={() => setError(null)}
              onDismissNotice={() => setNotice(null)}
            />
            <p role="status" aria-live="polite" className="sr-only">
              {/* Only for the provider it was about: a switch to another ready provider drops it. */}
              {modelReady && modelReadyAnnouncement && modelReadyAnnouncement.providerId === provider?.id ? modelReadyAnnouncement.text : ""}
            </p>
            {renderComposer("home")}
            {activeTenant && scopeMode === "active" && !attachedWorkspaceId && <>
              <DailyBrief state={state} onAsk={question => {
                if (input.trim()) {
                  setNotice("Send or clear your draft before starting the morning briefing.");
                  return;
                }
                void handleSend(question, null);
              }} />
              <IncidentNotes />
            </>}
            {needsYouCount > 0 ? (
              <section className="mt-[30px]" aria-labelledby="needs-you-heading">
                <div className="flex items-baseline justify-between px-0.5 pb-2 text-sm text-[var(--color-text-muted)]">
                  <h2 id="needs-you-heading">Needs you</h2>
                  <span className="tabular-nums">{needsYouCount}</span>
                </div>
                <div className="overflow-hidden rounded-2xl ring-1 ring-[var(--color-border-soft)]">
                  {decisions.map((run) => {
                    const agent = state.installedAgents.find((entry) => entry.slug === run.agentSlug);
                    return (
                      <TenantBriefingRow
                        key={run.id}
                        icon={<IconWarning size={15} />}
                        warn
                        title={`${agent ? formatAgentDisplayName(agent) : run.agentSlug} ${run.status === "awaiting-confirmation" ? "is ready for review" : "· " + chatRunStatus(run)}`}
                        detail={run.status === "awaiting-confirmation"
                          ? run.plan?.summary ?? run.summary ?? "A write plan is waiting for confirmation."
                          : chatRunStatus(run) === "Sign in"
                            ? "Complete sign-in or open the run to cancel."
                            : "Check the outcome in Runs before making another change."}
                        action={run.status === "awaiting-confirmation" ? "Review" : "Open run"}
                        onClick={() => navigate(`/runs/${encodeURIComponent(run.id)}`)}
                      />
                    );
                  })}
                  {openFindings.map((finding) => (
                    <TenantBriefingRow
                      key={finding.id}
                      icon={<IconAgentTeam size={15} />}
                      title={finding.title}
                      detail={finding.summary}
                      action="Open"
                      onClick={() => navigate("/office")}
                    />
                  ))}
                  {updateContext?.state.status === "ready" ? (
                    <TenantBriefingRow
                      icon={<IconRefresh size={15} />}
                      title={updateContext.state.version ? `Update ${updateContext.state.version} is ready` : "Update ready"}
                      detail="Restart to install, or it installs on the next quit."
                      action="Restart"
                      onClick={() => void updateContext.restart()}
                    />
                  ) : null}
                  {updateContext?.state.status === "error" ? (
                    <TenantBriefingRow
                      icon={<IconWarning size={15} />}
                      warn
                      title="Update check failed"
                      detail={updateContext.state.message ?? "Check the network connection, then try again."}
                      action="Retry"
                      onClick={() => void updateContext.retry()}
                    />
                  ) : null}
                </div>
              </section>
            ) : null}
            {!activeTenant && modelReady ? (
              <NoTenantChatHome state={state} disabled={sending} onAsk={(question) => void handleSend(question, null)} />
            ) : null}
            <FirstRunChatActions />
            {!activeTenant ? null : (
            <div className="mt-5 space-y-1.5">
            {starterGroups.map((group) => (
              <div key={group.service.id} data-starters={group.service.id} className="flex flex-wrap items-center gap-1.5 text-sm text-[var(--color-text-muted)]">
                <span className="mr-0.5">{CHAT_COPY.askAbout(group.service.title)}</span>
                {group.prompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={sending}
                    onClick={() => fillComposer(prompt)}
                    className="h-[30px] max-w-[22rem] truncate rounded-lg bg-[var(--color-hover)] px-2.5 text-[var(--color-text-soft)] transition-colors hover:bg-[var(--color-active)] hover:text-[var(--color-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus)]"
                  >
                    {suggestionLabel(prompt)}
                  </button>
                ))}
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-1.5 text-sm text-[var(--color-text-muted)]">
              {starterGroups.length === 0 ? <span className="mr-0.5">Try</span> : null}
              {(starterGroups.length > 0 ? [] : homeSuggestions).map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={sending}
                  onClick={() => fillComposer(prompt)}
                  className="h-[30px] max-w-[22rem] truncate rounded-lg bg-[var(--color-hover)] px-2.5 text-[var(--color-text-soft)] transition-colors hover:bg-[var(--color-active)] hover:text-[var(--color-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus)]"
                >
                  {suggestionLabel(prompt)}
                </button>
              ))}
              <button
                type="button"
                disabled={sending}
                onClick={() => fillComposer("/")}
                className="h-[30px] rounded-lg bg-[var(--color-hover)] px-2.5 text-[var(--color-text-soft)] transition-colors hover:bg-[var(--color-active)] hover:text-[var(--color-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus)]"
              >
                Run an agent with /
              </button>
            </div>
            </div>
            )}
          </div>
        </section>
        {calmModals}
      </div>
    );
  }

  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden bg-[var(--color-bg)]">
      {calmTopBar}
      <section className="flex min-w-0 flex-1 flex-col">
        <div
          ref={messagesScrollRef}
          onScroll={handleConversationScroll}
          role="log"
          aria-label="Conversation"
          className="min-h-0 flex-1 overflow-y-auto"
        >
          <div className="mx-auto flex min-h-full w-full max-w-[788px] flex-col px-6 pb-14 pt-[18px]">
            {unavailableConversation ? (
              <div className="flex flex-1 items-center justify-center py-16">
                <div role="status" className="w-full max-w-[520px] rounded-2xl bg-[var(--color-surface)] p-6 text-center ring-1 ring-[var(--color-border-soft)]">
                  <h1 className="font-serif text-lg font-medium text-[var(--color-text)]">
                    {unavailableTitle}
                  </h1>
                  <p className="mx-auto mt-2 max-w-[420px] text-base leading-5 text-[var(--color-text-muted)]">
                    {ownershipBlocked
                      ? "Earlier answers used tenant data. OpenAdminOS cannot verify the original organization. The original chat stays on this device."
                      : "It may have been deleted, or this link belongs to another local profile. No tenant data was changed."}
                  </p>
                  <Button className="mt-5" variant="primary" leadingIcon={<IconPlus size={12} />} onClick={() => startNewConversation(true)}>
                    Start a new conversation
                  </Button>
                </div>
              </div>
            ) : multiTenantPreflight ? (
              <div className="flex flex-1 flex-col justify-center gap-6 py-8">
                <ScopeReviewCard
                  preflight={multiTenantPreflight}
                  progressJob={activeMultiTenantJob}
                  groupName={groupName}
                  onGroupNameChange={setGroupName}
                  onSaveGroup={() => void saveCurrentTenantGroup()}
                  onCancel={() => {
                    cancelSendReview();
                    setActiveMultiTenantJob(null);
                    setBatchNotice(null);
                  }}
                  onRun={() => void runMultiTenantQuery()}
                  running={runningMultiTenant}
                  installedAgents={state.installedAgents.filter(agent => !isPortableSkill(agent.slug))}
                  selectedBatchAgentSlug={selectedBatchAgentSlug}
                  onSelectedBatchAgentSlugChange={setSelectedBatchAgentSlug}
                  onQueueBatch={() => void queueMultiTenantAgentBatch()}
                  batchNotice={batchNotice}
                />
              </div>
            ) : displayedMessages.length === 0 && shownProgress ? (
              <div className="flex flex-1 flex-col justify-center py-16">
                <PendingAnswer tenant={activeTenant} {...(stopping ? { stopping: shownProgress.message } : {})} />
              </div>
            ) : (
              <div className="flex flex-1 flex-col">
                {displayedMessages.map((message) => {
                  const target = message.id === targetMessageId;
                  const messageClass = target
                    ? "scroll-mt-[18px] rounded-md outline outline-2 outline-offset-2 outline-[var(--color-accent)]"
                    : "scroll-mt-[18px]";
                  const link = receipts.get(message.id);
                  if (link && message.conversationId === link.conversationId) {
                    const run = linkedRuns.get(link.runId);
                    return (
                      <div key={message.id} data-message-id={message.id} tabIndex={target ? -1 : undefined} className={messageClass}>
                        <ChatRunCard link={link} run={run}>
                          <RunEvidenceAction run={run} disabled={runInProgress || openingResult || !!hostedConsentPrompt || !!evidence.selection}
                            allowSummary={!!run && !!activeTenant && briefTenantRun(run, activeTenant) && !!runMetrics(run)}
                            onSelect={() => void attachResult(link.runId)} />
                        </ChatRunCard>
                      </div>
                    );
                  }
                  const job = multiTenantJobsByConversationId[message.conversationId];
                  const suggestedAgents = mergeSuggestedAgents(
                    message.agentSuggestions,
                  );
                  const knownConversation = conversations.find((entry) => entry.id === message.conversationId);
                  const messageConversation = knownConversation ??
                    (activeConversation?.id === message.conversationId ? activeConversation : undefined);
                  const messageTenant = messageConversation?.tenantId
                    ? tenants.find((tenant) => tenant.id === messageConversation.tenantId)
                    : activeTenant;
                  if (message.role === "assistant" && message.notConnected && message.id !== shownProgressMessageId) {
                    const question = previousUserPromptForMessage(displayedMessages, message);
                    return (
                      <div key={message.id} data-message-id={message.id} tabIndex={target ? -1 : undefined} className={`mt-3 ${messageClass}`}>
                        <NotConnectedCard
                          notConnected={message.notConnected}
                          tenants={tenants}
                          activeTenant={activeTenant}
                          {...(question && !sending ? { onAskAgain: () => void handleSend(question, message.conversationId) } : {})}
                        />
                      </div>
                    );
                  }
                  return (
                    <div key={message.id} data-message-id={message.id} tabIndex={target ? -1 : undefined} className={messageClass}>
                      <ChatMessageBubble
                        message={message}
                        progress={message.id === shownProgressMessageId ? shownProgress : null}
                        stopping={stopping}
                        copied={message.id === copiedMessageId}
                        latestAssistant={message.id === latestAssistantMessageId}
                        tenant={messageTenant}
                        canBrowseCache={Boolean(activeTenant && knownConversation?.tenantId === activeTenant.id)}
                        multiTenant={messageConversation?.scopeKind === "multi-tenant"}
                        liveModelFit={modelFitOfferShown && modelFitOffer?.assistantMessageId === message.id}
                        regenerateDisabled={sending || !previousUserPromptForMessage(displayedMessages, message)}
                        editDisabled={sending}
                        onCopy={() => void handleCopyMessage(message)}
                        onEditPrompt={() => handleEditPrompt(message)}
                        onRegenerate={() => void handleRegenerateResponse(message)}
                        pinDisabled={!activeTenant || activeConversation?.scopeKind === "multi-tenant" || workspaces.length === 0 || message.status !== "completed"}
                        onPin={() => {
                          setPinTarget(message);
                          setPinWorkspaceId(attachedWorkspaceId || workspaces[0]?.id || "");
                        }}
                      />
                      {message.deviceCheckUnsupported && <p className="mb-3 text-xs text-[var(--color-text-muted)]">
                        This filter cannot be saved as a skill. To save a check, ask for one device list or count using platform, compliance or a rolling number of days.
                      </p>}
                      {message.deviceCheck && message.role === "assistant" && message.status === "completed" &&
                        activeTenant && activeConversation?.scopeKind === "single-tenant" &&
                        <SaveAsSkill key={message.id + message.deviceCheck.binding} message={message} />}
                      {message.role === "assistant" && message.resultQuestion && message.resultRunId && (linkedRuns.has(message.resultRunId) ? (
                        <div className="mb-3 flex flex-wrap gap-2">
                          <Button variant="secondary" size="sm" disabled={runInProgress || openingResult || !!hostedConsentPrompt || !!evidence.selection}
                            onClick={() => void attachResult(message.resultRunId!)}>Ask about this result</Button>
                          <Button variant="ghost" size="sm" onClick={() => navigate("/runs/" + encodeURIComponent(message.resultRunId!))}>Open run</Button>
                        </div>
                      ) : <p className="mb-3 text-xs text-[var(--color-text-muted)]">
                        This report is no longer in Runs. Run the check again to ask another question.
                      </p>)}
                      {message.role === "assistant" && message.status === "completed" && message.id !== shownProgressMessageId && message.followUps?.[0] ? (
                        <FollowUpChip
                          followUp={message.followUps[0]}
                          usesTenant={tenantNotUsed(message) && (message.tenantFollowUps ?? []).includes(message.followUps[0])}
                          disabled={sending}
                          onPick={fillComposer}
                        />
                      ) : null}
                      {message.role === "assistant" && suggestedAgents.length > 0 && !dismissedSuggestionMessageIds.includes(message.id) ? (
                        <SuggestedAgentsBlock
                          suggestions={suggestedAgents}
                          showNotes={!!activeTenant && messageConversation?.tenantId === activeTenant.id &&
                            messageConversation.scopeKind !== "multi-tenant"}
                          onRun={(slug, dryRun) => void handleRunAgent(slug, message, dryRun)}
                          onDismiss={() => {
                            setDismissedSuggestionMessageIds((current) => [...new Set([...current, message.id])]);
                          }}
                        />
                      ) : null}
                      {message.role === "assistant" && job ? (
                        <MultiTenantResultArtifact
                          job={job}
                          filters={multiTenantFilters}
                          onFiltersChange={setMultiTenantFilters}
                          expandedTenantIds={expandedTenantIds}
                          onToggleTenant={(tenantId) =>
                            setExpandedTenantIds((current) =>
                              current.includes(tenantId)
                                ? current.filter((id) => id !== tenantId)
                                : [...current, tenantId],
                            )
                          }
                          onExport={(format) => void exportMultiTenantJob(job, format)}
                          onSplit={() => {
                            setSplitJob(job);
                            setSplitResult(null);
                          }}
                        />
                      ) : null}
                    </div>
                  );
                })}
                {[...receipts.values()].filter(link => link.missingReceipt && !displayedMessages.some(message => message.id === link.receiptId)).map(link =>
                  <div key={link.receiptId} data-message-id={link.receiptId}>
                    <ChatRunCard link={link} run={linkedRuns.get(link.runId)} />
                  </div>
                )}
                {runInProgress && shownProgress && !progressMessageVisible ? (
                  <PendingAnswer tenant={activeTenant} {...(stopping ? { stopping: shownProgress.message } : {})} />
                ) : null}
              </div>
            )}
            {activeConversation ? <DeviceControlReviews key={activeConversation.id} conversationId={activeConversation.id} /> : null}
            <div ref={messagesEndRef} />
          </div>
        </div>

        <div className="relative shrink-0 px-6 pb-3.5">
          <div className="pointer-events-none absolute inset-x-0 -top-7 h-7 bg-gradient-to-b from-transparent to-[var(--color-bg)]" />
          <div className="relative mx-auto w-full max-w-[740px]">
            {showScrollToLatest ? (
              // Its own row above the composer, outside the scrolling
              // conversation, so it never covers an answer or a source.
              <div data-testid="scroll-to-latest-row" className="flex justify-center pb-2">
                <IconButton
                  label="Scroll to latest"
                  tooltip="Scroll to latest"
                  icon={<IconArrowDown size={13} />}
                  onClick={scrollToLatest}
                  className="bg-[var(--color-surface)] shadow-[var(--shadow-pop)]"
                />
              </div>
            ) : null}
            {state.providerAutoSelectNotice ? (
              <ProviderAutoSelectNotice
                providerName={state.providerAutoSelectNotice.providerName}
                onOpenSettings={() => navigate("/settings/providers")}
                onDismiss={() => void dismissProviderAutoSelectNotice()}
              />
            ) : null}
            <ChatNotices
              error={error}
              notice={notice}
              retryLabel={failedRequest ? chatErrorCopy(error ?? "").action.label : undefined}
              onRetry={failedRequest ? () => void handleRetryFailedSend() : undefined}
              onReload={handleReloadAfterError}
              onOpenSettings={() => navigate("/settings/providers")}
              onDismissError={() => setError(null)}
              onDismissNotice={() => setNotice(null)}
            />
            {activeConversation && state.deviceControlToolsOffered ? <DeviceControlIntro /> : null}
            {renderComposer("docked")}
          </div>
        </div>
        <div aria-live="polite" aria-atomic="true" className="sr-only">
          {sendState.phase === "failed" && error ? "" : sendState.announcement}
        </div>
      </section>
      {calmModals}
    </div>
  );

}

function ConversationActionsMenu({
  conversation,
  sending,
  messagesAvailable,
  onRename,
  onTogglePin,
  onExport,
  onMove,
  onDelete,
}: {
  conversation: IntuneChatConversation;
  sending: boolean;
  messagesAvailable: boolean;
  onRename: () => void;
  onTogglePin: () => void;
  onExport: () => void;
  onMove: () => void;
  onDelete: () => void;
}) {
  return (
    <Menu
      ariaLabel="Conversation actions"
      trigger={
        <IconButton
          label="Conversation actions"
          tooltip="Conversation actions"
          icon={<IconMore size={14} />}
        />
      }
      items={[
        {
          id: "workspace",
          label: "Workspace",
          icon: <IconHardDrive size={12} />,
          disabled: sending || conversation.scopeKind === "multi-tenant",
          onSelect: onMove,
        },
        {
          id: "export",
          label: "Export",
          icon: <IconDownload size={12} />,
          disabled: sending || !messagesAvailable,
          onSelect: onExport,
        },
        {
          id: "pin",
          label: conversation.pinnedAt ? "Unpin" : "Pin",
          icon: <IconStar size={12} />,
          disabled: sending,
          onSelect: onTogglePin,
        },
        {
          id: "rename",
          label: "Rename",
          icon: <IconChat size={12} />,
          disabled: sending,
          onSelect: onRename,
        },
        { type: "separator", id: "delete-separator" },
        {
          id: "delete",
          label: "Delete",
          danger: true,
          disabled: sending,
          onSelect: onDelete,
        },
      ]}
    />
  );
}

type ComposerScopeProps = Parameters<typeof ComposerScopePopover>[0];

function ChatComposer({
  placement,
  textareaRef,
  value,
  onValueChange,
  onSend,
  onStop,
  sending,
  stopping,
  disabled,
  activeTenant,
  scopeProps,
  installedAgents,
  savedQueries,
  onSavedQuery,
  providers,
  activeProviderId,
  activeModel,
  onModelSelect,
  onOpenProviders,
  dataBoundary,
  suggestion,
  onDismissSuggestion,
}: {
  placement: "home" | "docked";
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onValueChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  sending: boolean;
  stopping: boolean;
  disabled: boolean;
  activeTenant?: TenantRecord;
  scopeProps: ComposerScopeProps;
  installedAgents: AgentSummary[];
  savedQueries: SavedMultiTenantQuery[];
  onSavedQuery: (query: SavedMultiTenantQuery) => void;
  providers: ProviderSummary[];
  activeProviderId: ProviderId;
  activeModel?: string;
  onModelSelect: (providerId: ProviderId, model: string) => void;
  onOpenProviders: () => void;
  dataBoundary: DataBoundary;
  /** A follow-up shown as ghost text while the composer is empty. Tab fills it; nothing is sent. */
  suggestion?: string;
  onDismissSuggestion?: () => void;
}) {
  const novaShortcut = useAppState().state.novaRegisteredShortcut;
  const dictation = useDictation(text => {
    onValueChange(value.trim() ? `${value.trimEnd()} ${text}` : text);
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  });
  const dictating = dictation.phase === "starting" || dictation.phase === "recording";
  const [pickerOpen, setPickerOpen] = useState(false);
  const showSuggestion = Boolean(suggestion) && value === "" && !disabled && !sending;
  const suggestionHintId = `chat-suggestion-${placement}`;
  const [activePickerIndex, setActivePickerIndex] = useState(0);
  const query = value.startsWith("/") ? value.slice(1).trim().toLocaleLowerCase() : "";
  const agentMatch = matchComposerAgent(value, installedAgents);
  const hasAgentToken = Boolean(agentMatch && (agentMatch.extraInstructions || /\s$/u.test(value)));
  const matchingAgents = installedAgents.filter((agent) => {
    const name = formatAgentDisplayName(agent).toLocaleLowerCase();
    return !query || name.includes(query) || agent.slug.toLocaleLowerCase().includes(query);
  });
  const matchingQueries = savedQueries.filter((savedQuery) =>
    !query ||
    savedQuery.title.toLocaleLowerCase().includes(query) ||
    savedQuery.prompt.toLocaleLowerCase().includes(query),
  );
  const pickerEntries: Array<
    | { kind: "agent"; agent: AgentSummary }
    | { kind: "query"; query: SavedMultiTenantQuery }
  > = [
    ...matchingAgents.map((agent) => ({ kind: "agent" as const, agent })),
    ...matchingQueries.map((savedQuery) => ({ kind: "query" as const, query: savedQuery })),
  ];

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    if (value) textarea.style.height = `${Math.min(textarea.scrollHeight, 220)}px`;
  }, [textareaRef, value]);

  useEffect(() => {
    // Reset only when the command changes. Scheduling redundant updates for
    // every keystroke can hit React's update limit during fast input.
    const show = value.startsWith("/") && !hasAgentToken;
    if (pickerOpen !== show) setPickerOpen(show);
    if (activePickerIndex !== 0) setActivePickerIndex(0);
    // Escape and arrow keys change the picker without editing the command.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasAgentToken, value]);

  const pickEntry = (index: number) => {
    const entry = pickerEntries[index];
    if (!entry) return;
    if (entry.kind === "agent") {
      onValueChange(`/${formatAgentDisplayName(entry.agent)} `);
      window.requestAnimationFrame(() => textareaRef.current?.focus());
    } else {
      onSavedQuery(entry.query);
    }
    setPickerOpen(false);
  };

  const placeholder = activeTenant
    ? placement === "home"
      ? activeTenant.displayName.length <= 28
        ? `Ask about ${activeTenant.displayName}, or type / to run an agent`
        : "Ask about this tenant, or type / to run an agent"
      : "Ask a follow-up, or type / to run an agent"
    : dataBoundary.kind === "none"
      ? FIRST_RUN_CHAT_COPY.placeholderNoModel
      : FIRST_RUN_CHAT_COPY.placeholderNoTenant;
  const activeProvider = providerForModel(providers.find((provider) => provider.id === activeProviderId), activeModel);

  return (
    <div
      className="relative"
      onKeyDownCapture={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented || dictation.phase === "idle") return;
        event.preventDefault();
        event.stopPropagation();
        dictation.cancel();
      }}
    >
      {pickerOpen ? (
        <div
          id={`chat-agent-picker-${placement}`}
          role="listbox"
          aria-label="Agents and saved queries"
          className={`absolute inset-x-0 z-[90] max-h-[min(420px,52vh)] overflow-y-auto rounded-[14px] bg-[var(--color-raised)] p-1.5 shadow-[var(--shadow-pop)] ${
            placement === "docked" ? "bottom-[calc(100%+8px)]" : "top-[calc(100%+8px)]"
          }`}
        >
          {pickerEntries.length === 0 ? (
            <div className="px-3 py-3 text-sm text-[var(--color-text-muted)]">
              No matching agents or saved queries.
            </div>
          ) : (
            <>
              {matchingAgents.length > 0 ? (
                <div className="px-2 pb-1 pt-1 text-xs text-[var(--color-text-muted)]">Agents</div>
              ) : null}
              {matchingAgents.map((agent, index) => (
                <button
                  key={agent.slug}
                  id={`chat-picker-${placement}-${index}`}
                  type="button"
                  role="option"
                  aria-selected={activePickerIndex === index}
                  onMouseEnter={() => setActivePickerIndex(index)}
                  onClick={() => pickEntry(index)}
                  className={`flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-focus)] ${
                    activePickerIndex === index ? "bg-[var(--color-hover)]" : "hover:bg-[var(--color-hover)]"
                  }`}
                >
                  <IconLayers size={13} className="shrink-0 text-[var(--color-text-muted)]" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-base font-medium text-[var(--color-text)]">
                      {formatAgentDisplayName(agent)}
                    </span>
                    <span className="block truncate text-sm text-[var(--color-text-muted)]">
                      {agent.description}
                    </span>
                  </span>
                  {agent.mode === "write" ? <Badge tone="warning">Makes changes</Badge> : null}
                </button>
              ))}
              {matchingQueries.length > 0 ? (
                <div className="mt-1 border-t border-[var(--color-border-soft)] px-2 pb-1 pt-2 text-xs text-[var(--color-text-muted)]">
                  Saved queries
                </div>
              ) : null}
              {matchingQueries.map((savedQuery, queryIndex) => {
                const index = matchingAgents.length + queryIndex;
                return (
                  <button
                    key={savedQuery.id}
                    id={`chat-picker-${placement}-${index}`}
                    type="button"
                    role="option"
                    aria-selected={activePickerIndex === index}
                    onMouseEnter={() => setActivePickerIndex(index)}
                    onClick={() => pickEntry(index)}
                    className={`flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-focus)] ${
                      activePickerIndex === index ? "bg-[var(--color-hover)]" : "hover:bg-[var(--color-hover)]"
                    }`}
                  >
                    <IconStar size={13} className="shrink-0 text-[var(--color-text-muted)]" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-base font-medium text-[var(--color-text)]">
                        {savedQuery.title}
                      </span>
                      <span className="block truncate text-sm text-[var(--color-text-muted)]">
                        {savedQuery.prompt}
                      </span>
                    </span>
                  </button>
                );
              })}
            </>
          )}
        </div>
      ) : null}

      <div className="intune-chat-composer relative rounded-2xl bg-[var(--color-surface)] px-2.5 pb-2.5 pl-4 pt-3.5 shadow-[var(--shadow-composer)] transition-shadow duration-150 focus-within:shadow-[var(--shadow-composer-focus)]">
        <label htmlFor={`intune-chat-composer-${placement}`} className="sr-only">
          {CHAT_COPY.composerLabel}
        </label>
        <textarea
          id={`intune-chat-composer-${placement}`}
          name={`intune-chat-composer-${placement}`}
          ref={textareaRef}
          autoFocus
          rows={1}
          disabled={disabled}
          value={value}
          role="combobox"
          aria-controls={pickerOpen ? `chat-agent-picker-${placement}` : undefined}
          aria-expanded={pickerOpen}
          aria-haspopup="listbox"
          aria-activedescendant={
            pickerOpen && pickerEntries.length > 0
              ? `chat-picker-${placement}-${activePickerIndex}`
              : undefined
          }
          aria-autocomplete="list"
          aria-describedby={showSuggestion ? suggestionHintId : undefined}
          autoComplete="off"
          onChange={(event) => {
            // Typing hides the suggestion for good; Tab is the only way to use it.
            if (showSuggestion && event.target.value !== "") onDismissSuggestion?.();
            onValueChange(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.defaultPrevented) return;
            if (pickerOpen && pickerEntries.length > 0) {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                setActivePickerIndex((current) =>
                  (current + (event.key === "ArrowDown" ? 1 : -1) + pickerEntries.length) % pickerEntries.length,
                );
                return;
              }
              if (event.key === "Enter" || event.key === "Tab") {
                event.preventDefault();
                pickEntry(activePickerIndex);
                return;
              }
            }
            if (event.key === "Escape" && pickerOpen) {
              event.preventDefault();
              setPickerOpen(false);
              return;
            }
            if (showSuggestion && suggestion && event.key === "Tab" && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
              event.preventDefault();
              onValueChange(suggestion);
              return;
            }
            if (showSuggestion && event.key === "Escape") {
              event.preventDefault();
              onDismissSuggestion?.();
              return;
            }
            if (shouldSubmitComposerKey(event.nativeEvent)) {
              event.preventDefault();
              // Enter ends a dictation first, so the text can be checked before it is sent.
              if (dictating) void dictation.finish();
              else if (dictation.phase === "idle") onSend();
            }
          }}
          placeholder={showSuggestion ? suggestion : placeholder}
          className={`block min-h-[38px] max-h-[220px] w-full resize-none overflow-y-auto bg-transparent pb-3 pt-0.5 text-md leading-[1.55] text-[var(--color-text)] outline-none placeholder:text-[var(--color-text-placeholder)] focus:outline-none focus-visible:outline-none ${showSuggestion ? "pr-14" : "pr-2"}`}
        />
        {showSuggestion ? (
          <>
            <kbd aria-hidden="true" className="pointer-events-none absolute right-3 top-3.5 rounded-[5px] px-1.5 py-px font-sans text-xs text-[var(--color-text-muted)] ring-1 ring-inset ring-[var(--color-border)]">
              Tab
            </kbd>
            <span id={suggestionHintId} role="status" className="sr-only">
              Suggestion: {suggestion}, press Tab to use it, Escape to dismiss
            </span>
          </>
        ) : null}
        <div className="flex items-center gap-1">
          <ComposerScopePopover {...scopeProps} />
          <IconButton
            size="sm"
            label="Run an agent"
            tooltip="Run an agent"
            shortcut="/"
            icon={<IconSlash size={13} />}
            disabled={disabled || sending}
            onClick={() => {
              onValueChange("/");
              setPickerOpen(true);
              window.requestAnimationFrame(() => textareaRef.current?.focus());
            }}
          />
          <span className="min-w-2 flex-1" />
          <ComposerModelPopover
            providers={providers}
            activeProviderId={activeProviderId}
            activeModel={activeModel}
            onSelect={onModelSelect}
            onManage={onOpenProviders}
            disabled={disabled || sending}
          />
          <IconButton
            size="sm"
            label={dictating ? "Stop dictating" : dictation.phase === "transcribing" ? "Recognizing speech" : "Dictate"}
            tooltip={dictating ? "Stop dictating" : "Dictate · recognized on this device"}
            icon={dictating ? <IconStop size={12} /> : <IconMicrophone size={14} />}
            aria-pressed={dictating}
            // A timer or the microphone can end recording without a click.
            // Keep the control focusable so Escape still reaches the composer.
            disabled={disabled}
            aria-disabled={dictation.phase === "transcribing" || undefined}
            onClick={() => {
              if (dictation.phase === "transcribing") return;
              if (!dictating) return void dictation.start();
              textareaRef.current?.focus();
              void dictation.finish();
            }}
          />
          <IconButton
            size="sm"
            label="Voice"
            tooltip="Voice"
            shortcut={novaHint(novaShortcut)}
            icon={<IconWaveform size={14} />}
            disabled={disabled}
            onClick={openNovaPanel}
          />
          <button
            type="button"
            aria-label={sending ? (stopping ? "Stopping" : "Stop") : "Send"}
            title={sending ? (stopping ? "Stopping" : "Stop") : "Send"}
            disabled={sending ? stopping : disabled || dictation.phase !== "idle" || value.trim().length === 0}
            onClick={sending ? onStop : onSend}
            className="ml-1 inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[10px] bg-[var(--color-accent)] text-[var(--color-on-accent)] transition-colors hover:bg-[var(--color-accent-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus)] disabled:bg-[var(--color-active)] disabled:text-[var(--color-text-muted)]"
          >
            {sending ? <IconStop size={13} /> : <IconArrowUp size={15} />}
          </button>
        </div>
      </div>

      {dictation.phase !== "idle" ? (
        <p role="status" className="mt-2 text-center text-sm text-[var(--color-text-muted)]">
          {dictation.phase === "transcribing" && dictation.download ? <>
            Downloading the {dictation.download} language pack from Hugging Face.{" "}
            <button type="button" className="underline" onClick={dictation.cancel}>Cancel dictation</button>
          </> : dictation.phase === "transcribing" ? "Recognizing speech on this device." : dictation.phase === "starting" ? "Opening the microphone." : "Listening. Press Enter to finish or Escape to cancel."}
        </p>
      ) : dictation.error ? (
        <p role="alert" className="mt-2 text-center text-sm text-[var(--color-warning)]">{dictation.error}</p>
      ) : null}
      {dataBoundary.kind === "none" ? (
        <div className={`mt-2.5 flex items-center gap-2 text-sm text-[var(--color-warning)] ${placement === "home" ? "justify-start pl-1" : "justify-center"}`}>
          <IconSettings size={13} />
          <span>No model selected.</span>
          <button type="button" onClick={onOpenProviders} className="rounded font-medium underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus)]">
            Set up a model
          </button>
        </div>
      ) : (
        <ComposerPrivacy boundary={dataBoundary} provider={activeProvider} hasOrganization={Boolean(activeTenant)} />
      )}
    </div>
  );
}

function ComposerPrivacy({ boundary, provider, hasOrganization }: {
  boundary: Exclude<DataBoundary, { kind: "none" }>;
  provider: ProviderSummary | undefined;
  hasOrganization: boolean;
}) {
  const panelId = useId();
  const { toolHostsNote, ...modelBoundary } = boundary;
  const hosted = modelBoundary.kind === "hosted";
  const paired = provider?.id === "machines";
  const summary = hosted || paired
    ? modelBoundary.label
    : toolHostsNote ? "Local model · Tool queries can leave this device" : "Local model · Processing stays on this device";
  const modelDetail = hosted
    ? hostedComposerSentence(modelBoundary, provider, hasOrganization)
    : paired ? pairedInferenceCopy(provider)
      : toolHostsNote?.includes(MICROSOFT_ADMIN_HOST) ? "The model runs on this device." : toolHostsNote ? LOCAL_BOUNDARY_COPY.withTools : hasOrganization ? LOCAL_BOUNDARY_COPY.plain : LOCAL_BOUNDARY_COPY.noTenant;
  const locationDetail = hosted && provider ? providerDataLocationDetail(provider) : undefined;
  const detailsLabel = hosted && toolHostsNote ? "Tool & privacy details" : "Privacy details";

  return (
    <div className="mt-1.5 flex justify-center text-xs">
      <button
        type="button"
        popoverTarget={panelId}
        aria-label={`${summary}. ${detailsLabel}`}
        title={summary}
        className={`flex min-h-[24px] min-w-0 max-w-full items-center gap-2 rounded-md px-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-hover)] ${focusRingClass}`}
      >
        <span className={`truncate ${hosted ? "text-[var(--color-warning)]" : ""}`}>{summary}</span>
        <span aria-hidden="true">·</span>
        <span className={`shrink-0 whitespace-nowrap underline underline-offset-2 ${toolHostsNote ? "text-[var(--color-warning)]" : ""}`}>
          {detailsLabel}
        </span>
      </button>
      <section
        id={panelId}
        popover="auto"
        aria-labelledby={`${panelId}-title`}
        tabIndex={-1}
        onToggle={(event) => {
          if (event.newState === "open") event.currentTarget.focus({ preventScroll: true });
        }}
        className={`composer-privacy-panel space-y-2 overflow-y-auto rounded-xl bg-[var(--color-raised)] p-4 text-sm leading-5 text-[var(--color-text-soft)] shadow-[var(--shadow-pop)] ring-1 ring-[var(--color-border-soft)] ${focusRingClass}`}
      >
        <h2 id={`${panelId}-title`} className="font-semibold text-[var(--color-text)]">Where data goes</h2>
        <p>{modelDetail}</p>
        {locationDetail ? <p>{modelBoundary.isVoiceHosted ? "Chat model. " : ""}{locationDetail}</p> : null}
        {hosted && modelBoundary.modelNote ? <p>{modelBoundary.modelNote}.</p> : null}
        {toolHostsNote ? <p className="[overflow-wrap:anywhere]">{toolHostsNote}</p> : null}
      </section>
    </div>
  );
}

function ComposerModelPopover({
  providers,
  activeProviderId,
  activeModel,
  onSelect,
  onManage,
  disabled,
}: {
  providers: ProviderSummary[];
  activeProviderId: ProviderId;
  activeModel?: string;
  onSelect: (providerId: ProviderId, model: string) => void;
  onManage: () => void;
  disabled: boolean;
}) {
  const detailsRef = useRef<HTMLDetailsElement | null>(null);
  // The menu opens on the side of the chip with more room and scrolls inside it, so no row is ever cut off.
  const [placement, setPlacement] = useState<{ above: boolean; maxHeight: number }>({ above: true, maxHeight: 480 });
  const placeMenu = (scrollToSelected = true) => {
    const details = detailsRef.current;
    const chip = details?.querySelector("summary")?.getBoundingClientRect();
    if (!details?.open || !chip) return;
    // Measure against the nearest ancestor that clips (the page below the app header), not the whole window.
    let top = 0, bottom = window.innerHeight;
    for (let node = details.parentElement; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.overflowY !== "visible" || style.overflowX !== "visible") {
        const box = node.getBoundingClientRect();
        top = Math.max(top, box.top); bottom = Math.min(bottom, box.bottom);
        break;
      }
    }
    const gap = 16;
    const above = chip.top - top - gap, below = bottom - chip.bottom - gap;
    setPlacement({ above: above >= below, maxHeight: Math.max(160, Math.floor(Math.max(above, below)) - 8) });
    if (!scrollToSelected) return;
    // Scroll only the menu's own list, so the page behind it never moves.
    requestAnimationFrame(() => {
      const list = details.querySelector<HTMLElement>("[data-model-list]");
      const row = list?.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]');
      if (list && row) list.scrollTop = Math.max(0, row.offsetTop - (list.clientHeight - row.offsetHeight) / 2);
    });
  };
  // A provider whose every model is unavailable (all Copilot Fusion tiers outside the plan) stays listed,
  // so the reasons are visible here too; it offers nothing to select.
  const availableProviders = providers.filter(
    (provider) =>
      (["connected", "available"].includes(provider.status) && provider.models.length > 0) ||
      (provider.unavailableModels?.length ?? 0) > 0,
  );
  const activeProvider = providers.find((provider) => provider.id === activeProviderId);
  const activeLabel = activeModel ? providerModelLabel(activeProvider, activeModel) : undefined;
  // The host lists only what the IT policy file allows; this says who decided.
  const { state: appState } = useAppState();
  const setByPolicy =
    isManagedSettingLocked(appState.managedPolicy, "defaultProvider") ||
    managedLockedModel(appState.managedPolicy, activeProviderId) !== undefined;

  useEffect(() => {
    const closeFromOutside = (event: globalThis.MouseEvent) => {
      const details = detailsRef.current;
      if (details?.open && !details.contains(event.target as Node)) details.open = false;
    };
    const closeFromEscape = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const details = detailsRef.current;
      if (event.key !== "Escape" || !details?.open) return;
      event.preventDefault();
      details.open = false;
      details.querySelector<HTMLElement>("summary")?.focus();
    };
    // A window that changes size while the menu is open keeps every row reachable.
    const replace = () => placeMenu(false);
    window.addEventListener("mousedown", closeFromOutside);
    window.addEventListener("keydown", closeFromEscape);
    window.addEventListener("resize", replace);
    return () => {
      window.removeEventListener("mousedown", closeFromOutside);
      window.removeEventListener("keydown", closeFromEscape);
      window.removeEventListener("resize", replace);
    };
  }, []);

  return (
    <details ref={detailsRef} className="group relative min-w-0" onToggle={() => placeMenu()}>
      <summary
        aria-label={`Model: ${activeLabel ?? activeProvider?.name ?? "No model"}`}
        aria-disabled={disabled}
        onClick={(event) => {
          if (disabled) event.preventDefault();
        }}
        className={`flex h-8 max-w-[240px] cursor-pointer list-none max-sm:max-w-[130px] items-center gap-1.5 rounded-[9px] px-2.5 text-sm text-[var(--color-text-soft)] transition-colors hover:bg-[var(--color-hover)] hover:text-[var(--color-text)] [&::-webkit-details-marker]:hidden ${focusRingClass} ${disabled ? "pointer-events-none opacity-50" : ""}`}
      >
        {providerForModel(activeProvider, activeModel)?.isLocal === false ? <IconCloud size={12} /> : <IconLock size={12} />}
        <span className="truncate">{activeLabel ?? activeProvider?.name ?? "Choose model"}</span>
        <IconChevronDown size={11} className="text-[var(--color-text-muted)]" />
      </summary>
      <div
        role="menu"
        aria-label="Models"
        style={{ maxHeight: placement.maxHeight }}
        className={`absolute right-0 z-[90] flex w-[min(360px,calc(100vw-48px))] flex-col overflow-hidden rounded-[14px] bg-[var(--color-raised)] p-1.5 shadow-[var(--shadow-pop)] ${placement.above ? "bottom-[calc(100%+8px)]" : "top-[calc(100%+8px)]"}`}
      >
        <div data-model-list className="relative min-h-0 flex-1 overflow-y-auto">
        {setByPolicy ? (
          <div className="flex items-center gap-1.5 px-2 pb-1 pt-1 text-xs text-[var(--color-text-muted)]">
            <IconLock size={11} />
            {MANAGED_POLICY_SET_BY}
          </div>
        ) : null}
        {(["On this device", "Paired machines", "Hosted"] as const).map((location, groupIndex) => {
          const belongs = (provider: ProviderSummary, model: string) => {
            if (provider.id === "machines") return location === "Paired machines";
            return location === (isOnDeviceModel(provider, model) ? "On this device" : "Hosted");
          };
          const group = availableProviders.map((provider) => ({
            ...provider,
            models: provider.models.filter((model) => belongs(provider, model)),
            unavailableModels: provider.unavailableModels?.filter(({ id }) => belongs(provider, id)),
          })).filter((provider) => provider.models.length > 0 || (provider.unavailableModels?.length ?? 0) > 0);
          if (group.length === 0) return null;
          return (
            <div key={location} className={groupIndex > 0 ? "mt-1 border-t border-[var(--color-border-soft)] pt-1" : ""}>
              <div className="px-2 pb-1 pt-1 text-xs text-[var(--color-text-muted)]">
                {location}
              </div>
              {group.flatMap((provider) => [
                ...provider.models.map((model) => {
                  const selected = provider.id === activeProviderId && model === activeModel;
                  const note = modelTrustNote(provider.id, model);
                  const modelProvider = providerForModel(provider, model);
                  const subtitle = modelProvider.name === OLLAMA_CLOUD_NAME
                    ? providerDataLocation(modelProvider)
                    : modelProvider.id === "machines" ? machineTrustLabel(modelProvider)
                      : note ? `${provider.name} · ${note}` : provider.name;
                  return (
                    <button
                      key={`${provider.id}:${model}`}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      onClick={() => {
                        detailsRef.current?.removeAttribute("open");
                        onSelect(provider.id, model);
                      }}
                      className="flex w-full items-start gap-2.5 rounded-[9px] px-2.5 py-2 text-left hover:bg-[var(--color-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-focus)]"
                    >
                      <span className="mt-[5px] shrink-0">{location !== "Hosted" ? <IconLock size={13} /> : <IconCloud size={13} />}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-base text-[var(--color-text)]">{providerModelLabel(provider, model)}</span>
                        <span className="block text-sm text-[var(--color-text-muted)]">{subtitle}</span>
                      </span>
                      {selected ? <span className="mt-[5px] shrink-0"><IconCheck size={13} /></span> : null}
                    </button>
                  );
                }),
                // Offered by the provider but not to this account: focusable and announced as unavailable
                // with the reason, never selectable. Only the name is dimmed, so the reason stays legible.
                ...(provider.unavailableModels ?? []).map((unavailable) => (
                  <button
                    key={`${provider.id}:${unavailable.id}:unavailable`}
                    type="button"
                    role="menuitemradio"
                    aria-checked={false}
                    aria-disabled="true"
                    onClick={(event) => event.preventDefault()}
                    className="flex w-full cursor-not-allowed items-start gap-2.5 rounded-[9px] px-2.5 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-focus)]"
                  >
                    <span className="mt-[5px] shrink-0 opacity-50">{location !== "Hosted" ? <IconLock size={13} /> : <IconCloud size={13} />}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-base text-[var(--color-text-muted)]">{providerModelLabel(provider, unavailable.id)}</span>
                      <span className="block text-sm text-[var(--color-text-muted)]">{unavailable.reason}</span>
                    </span>
                  </button>
                )),
              ])}
            </div>
          );
        })}
        </div>
        <div className="mt-1 shrink-0 border-t border-[var(--color-border-soft)] pt-1">
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              detailsRef.current?.removeAttribute("open");
              onManage();
            }}
            className="flex w-full items-center gap-2 rounded-[9px] px-2.5 py-2 text-left text-base text-[var(--color-text)] hover:bg-[var(--color-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-focus)]"
          >
            <IconSettings size={13} />
            Manage models
          </button>
        </div>
      </div>
    </details>
  );
}

/** One-time notice after the host selected a ready local provider. */
function ProviderAutoSelectNotice({
  providerName,
  onOpenSettings,
  onDismiss,
}: {
  providerName: string;
  onOpenSettings: () => void;
  onDismiss: () => void;
}) {
  return (
    <div role="status" className="mb-3 flex items-start justify-between gap-4 rounded-[10px] bg-[var(--color-info-soft)] px-3 py-2 text-sm text-[var(--color-text)] ring-1 ring-[var(--color-info)]/25">
      <span className="flex min-w-0 items-start gap-2">
        <IconHardDrive size={13} className="mt-0.5 shrink-0 text-[var(--color-success)]" />
        <span className="min-w-0">{PROVIDER_DETECTION_COPY.autoSelectedNotice(providerName)}</span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        <Button size="sm" variant="ghost" onClick={onOpenSettings}>{PROVIDER_DETECTION_COPY.autoSelectedNoticeSettings}</Button>
        <IconButton size="sm" label={PROVIDER_DETECTION_COPY.autoSelectedNoticeDismiss} tooltip={PROVIDER_DETECTION_COPY.autoSelectedNoticeDismiss} icon={<IconClose size={12} />} onClick={onDismiss} />
      </span>
    </div>
  );
}

function ChatNotices({
  error,
  notice,
  retryLabel,
  onRetry,
  onReload,
  onOpenSettings,
  onDismissError,
  onDismissNotice,
}: {
  error: string | null;
  notice: string | null;
  retryLabel?: string;
  onRetry?: () => void;
  onReload?: () => void;
  onOpenSettings?: () => void;
  onDismissError?: () => void;
  onDismissNotice?: () => void;
}) {
  return (
    <>
      {error ? (
        <div role="alert" className="mb-3 flex items-start justify-between gap-4 rounded-[10px] bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)] ring-1 ring-[var(--color-danger)]/25">
          <div className="min-w-0">
            <div className="font-medium">{onRetry ? chatErrorCopy(error).what : "The requested action could not be completed."}</div>
            <div className="mt-0.5 break-words text-[var(--color-text-soft)]">
              {chatErrorCopy(error).why ?? "Retry the action. If it still fails, review the provider and tenant connection in Settings."}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {onRetry ? (
              <Button size="sm" variant="primary" onClick={onRetry}>{retryLabel ?? "Retry"}</Button>
            ) : (
              <>
                {onReload ? <Button size="sm" variant="secondary" onClick={onReload}>Reload chat</Button> : null}
                {onOpenSettings ? <Button size="sm" variant="ghost" onClick={onOpenSettings}>Open Settings</Button> : null}
              </>
            )}
            {onDismissError ? (
              <IconButton size="sm" label="Dismiss error" tooltip="Dismiss" icon={<IconClose size={12} />} onClick={onDismissError} />
            ) : null}
          </div>
        </div>
      ) : null}
      {notice ? (
        <div role="status" className="mb-3 flex items-start justify-between gap-4 rounded-[10px] bg-[var(--color-success-soft)] px-3 py-2 text-sm text-[var(--color-success)] ring-1 ring-[var(--color-success)]/25">
          <span className="min-w-0">{notice}</span>
          {onDismissNotice ? (
            <IconButton size="sm" label="Dismiss notice" tooltip="Dismiss" icon={<IconClose size={12} />} onClick={onDismissNotice} />
          ) : null}
        </div>
      ) : null}
    </>
  );
}

function TenantBriefingRow({
  icon,
  warn = false,
  title,
  detail,
  action,
  onClick,
}: {
  icon: React.ReactNode;
  warn?: boolean;
  title: string;
  detail: string;
  action: string;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className="grid w-full grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-3.5 border-t border-[var(--color-border-soft)] px-4 py-3 text-left first:border-t-0 hover:bg-[var(--color-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-focus)]">
      <span className={`inline-flex h-8 w-8 items-center justify-center rounded-[9px] ${warn ? "bg-[var(--color-warning-soft)] text-[var(--color-warning)]" : "bg-[var(--color-bubble)] text-[var(--color-text-soft)]"}`}>
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-base font-medium text-[var(--color-text)]">{title}</span>
        <span className="block truncate text-sm text-[var(--color-text-muted)]">{detail}</span>
      </span>
      <span className="inline-flex items-center gap-1 text-sm text-[var(--color-text-soft)]">
        {action}<IconChevronRight size={11} />
      </span>
    </button>
  );
}

function AssistantPendingScopeLine({ tenant, label }: { tenant?: TenantRecord; label: string }) {
  return (
    <div className="mb-8 flex items-center gap-2 text-sm text-[var(--color-text-muted)]">
      {tenant ? <TenantTile tenantId={tenant.id} displayName={tenant.displayName} size="xs" /> : null}
      {tenant?.displayName ? <span>{tenant.displayName}</span> : null}
      <span aria-hidden="true">·</span>
      <span className="chat-scope-shimmer">{label}</span>
    </div>
  );
}

/**
 * The scope line and the live steps, with a first skeleton row until the
 * host sends a step. The scope line names the current step only; results
 * belong in the steps. While stopping it says so instead.
 */
function PendingAnswer({ tenant, steps, stopping }: { tenant?: TenantRecord; steps?: readonly IntuneChatStep[]; stopping?: string }) {
  return (
    <>
      <AssistantPendingScopeLine tenant={tenant} label={stopping ?? currentStepTitle(steps)} />
      {steps?.length ? <StepTimeline steps={steps} /> : <StepSkeleton />}
    </>
  );
}

function upsertMessage(
  current: IntuneChatMessage[],
  next: IntuneChatMessage,
  updateExisting?: (existing: IntuneChatMessage) => IntuneChatMessage,
): IntuneChatMessage[] {
  let found = false;
  const updated = current.map((message) => {
    if (message.id !== next.id) return message;
    found = true;
    return updateExisting ? updateExisting(message) : next;
  });
  return found ? updated : [...updated, next];
}

function mergeOptimisticMessages(
  messages: IntuneChatMessage[],
  draft: OptimisticChatDraft | null,
): IntuneChatMessage[] {
  if (!draft) return messages;
  const messageIds = new Set(messages.map((message) => message.id));
  const merged = [...messages];
  if (!messageIds.has(draft.userMessage.id)) {
    merged.push(draft.userMessage);
  }
  if (!messageIds.has(draft.assistantMessage.id)) {
    merged.push(draft.assistantMessage);
  }
  return merged;
}

function previousUserPromptForMessage(
  messages: IntuneChatMessage[],
  message: IntuneChatMessage,
): string | null {
  const messageIndex = messages.findIndex((candidate) => candidate.id === message.id);
  if (messageIndex <= 0) return null;
  for (let index = messageIndex - 1; index >= 0; index -= 1) {
    const candidate = messages[index];
    if (candidate?.role === "user" && candidate.content.trim()) {
      return candidate.resultQuestion ? null : candidate.content.trim();
    }
  }
  return null;
}

function ComposerScopePopover({
  label,
  scopeMode,
  onScopeModeChange,
  tenants,
  activeTenantId,
  selectedTenantIds,
  onToggleTenant,
  tenantGroups,
  selectedGroupIds,
  onToggleGroup,
  workspaces,
  workspace,
  attachedWorkspaceId,
  onWorkspaceChange,
  selectedEvidenceIds,
  onToggleEvidence,
  selectedNoteIds,
  onToggleNote,
  includeInstructions,
  onIncludeInstructionsChange,
  disabled,
}: {
  label: string;
  scopeMode: MultiTenantScopeMode;
  onScopeModeChange: (mode: MultiTenantScopeMode) => void;
  tenants: TenantRecord[];
  activeTenantId?: string;
  selectedTenantIds: string[];
  onToggleTenant: (tenantId: string) => void;
  tenantGroups: TenantGroup[];
  selectedGroupIds: string[];
  onToggleGroup: (groupId: string) => void;
  workspaces: WorkspaceSummary[];
  workspace: WorkspaceDetail | null;
  attachedWorkspaceId: string;
  onWorkspaceChange: (id: string) => void;
  selectedEvidenceIds: string[];
  onToggleEvidence: (id: string) => void;
  selectedNoteIds: string[];
  onToggleNote: (id: string) => void;
  includeInstructions: boolean;
  onIncludeInstructionsChange: (include: boolean) => void;
  disabled: boolean;
}) {
  const detailsRef = useRef<HTMLDetailsElement | null>(null);
  const hasMultipleTenants = tenants.length >= 2;
  const hasWorkspaceContext =
    Boolean(workspace) &&
    (selectedEvidenceIds.length > 0 ||
      selectedNoteIds.length > 0 ||
      (includeInstructions && Boolean(workspace?.instructions?.trim())));
  const activeTenant = tenants.find((tenant) => tenant.id === activeTenantId);

  useEffect(() => {
    const closeFromOutside = (event: globalThis.MouseEvent) => {
      const details = detailsRef.current;
      if (details?.open && !details.contains(event.target as Node)) details.open = false;
    };
    const closeFromEscape = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const details = detailsRef.current;
      if (event.key !== "Escape" || !details?.open) return;
      event.preventDefault();
      details.open = false;
      details.querySelector<HTMLElement>("summary")?.focus();
    };
    window.addEventListener("mousedown", closeFromOutside);
    window.addEventListener("keydown", closeFromEscape);
    return () => {
      window.removeEventListener("mousedown", closeFromOutside);
      window.removeEventListener("keydown", closeFromEscape);
    };
  }, []);

  return (
    <details ref={detailsRef} className="group relative min-w-0">
      <summary
        aria-label={`Scope: ${label}`}
        aria-disabled={disabled}
        onClick={(event) => {
          if (event.defaultPrevented) return;
          if (disabled) event.preventDefault();
        }}
        onKeyDown={(event) => {
          if (event.defaultPrevented) return;
          if (disabled && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
          }
        }}
        className={`flex h-8 max-w-[260px] cursor-pointer list-none max-sm:max-w-[140px] items-center gap-1.5 rounded-[9px] px-2.5 text-sm text-[var(--color-text-soft)] transition-colors hover:bg-[var(--color-hover)] hover:text-[var(--color-text)] [&::-webkit-details-marker]:hidden ${focusRingClass} ${
          disabled ? "pointer-events-none opacity-50" : ""
        }`}
      >
        {scopeMode === "active" && activeTenant ? (
          <TenantTile tenantId={activeTenant.id} displayName={activeTenant.displayName} size="xs" />
        ) : (
          <MultiTenantTile size="xs" />
        )}
        <span className="max-w-52 truncate">{label}</span>
        {hasWorkspaceContext && <Badge tone="info">Context</Badge>}
        <IconChevronDown size={11} />
      </summary>
      <div className="absolute bottom-[calc(100%+8px)] left-0 z-[70] w-[min(440px,calc(100vw-64px))] rounded-[14px] bg-[var(--color-raised)] p-3 shadow-[var(--shadow-pop)]">
        <div className="text-sm font-medium text-[var(--color-text)]">Tenant scope</div>
        {hasMultipleTenants ? (
          <SegmentedControl
            className="mt-2"
            ariaLabel="Tenant scope"
            value={scopeMode}
            options={[
              { id: "active", label: "Active tenant" },
              { id: "selected", label: "Selected tenants" },
              { id: "all", label: "All connected tenants" },
            ]}
            onValueChange={(value) => onScopeModeChange(value as MultiTenantScopeMode)}
          />
        ) : (
          <div className="mt-2 text-sm text-[var(--color-text-muted)]">
            Active tenant: {tenants.find((tenant) => tenant.id === activeTenantId)?.displayName ?? "Not connected"}
          </div>
        )}

        {hasMultipleTenants && scopeMode === "selected" && (
          <div className="mt-3 border-t border-[var(--color-border-soft)] pt-3">
            <div className="text-xs font-medium text-[var(--color-text-muted)]">Tenants</div>
            <div className="mt-2 grid max-h-28 gap-1 overflow-y-auto sm:grid-cols-2">
              {tenants.map((tenant) => (
                <label
                  key={tenant.id}
                  className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-[var(--color-text-soft)] hover:bg-[var(--color-surface)]"
                >
                  <input
                    type="checkbox"
                    checked={selectedTenantIds.includes(tenant.id)}
                    onChange={() => onToggleTenant(tenant.id)}
                    className="h-3.5 w-3.5 accent-[var(--color-accent)]"
                  />
                  <span className="truncate">{tenant.displayName}</span>
                </label>
              ))}
            </div>
            {tenantGroups.length > 0 && (
              <div className="mt-3">
                <div className="text-xs font-medium text-[var(--color-text-muted)]">Tenant groups</div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {tenantGroups.map((group) => (
                    <button
                      key={group.id}
                      type="button"
                      onClick={() => onToggleGroup(group.id)}
                      className={`rounded-md px-2 py-1 text-xs ${focusRingClass} ${
                        selectedGroupIds.includes(group.id)
                          ? "bg-[var(--color-accent-soft)] text-[var(--color-accent)]"
                          : "bg-[var(--color-surface)] text-[var(--color-text-muted)]"
                      }`}
                    >
                      {group.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {workspaces.length > 0 && (
          <div className="mt-3 border-t border-[var(--color-border-soft)] pt-3">
            <label className="block text-xs font-medium text-[var(--color-text-muted)]">
              Workspace context
              <Select
                aria-label="Workspace context"
                value={attachedWorkspaceId}
                onChange={(event) => onWorkspaceChange(event.target.value)}
                className="mt-2 h-8 w-full rounded-md bg-[var(--color-bg-raised)] px-2 text-sm text-[var(--color-text)] outline-none ring-1 ring-[var(--color-border-soft)] focus:ring-[var(--color-accent)]"
              >
                <option value="">No workspace attached</option>
                {workspaces.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.title}
                  </option>
                ))}
              </Select>
            </label>
            {workspace && (
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                <label className="flex items-start gap-2 text-xs text-[var(--color-text-soft)]">
                  <input
                    type="checkbox"
                    checked={includeInstructions && Boolean(workspace.instructions?.trim())}
                    disabled={!workspace.instructions?.trim()}
                    onChange={(event) => onIncludeInstructionsChange(event.target.checked)}
                    className="mt-0.5 h-3.5 w-3.5 accent-[var(--color-accent)]"
                  />
                  Instructions
                </label>
                <div>
                  <div className="text-xs font-medium text-[var(--color-text-muted)]">Evidence</div>
                  <div className="mt-1 max-h-20 space-y-1 overflow-y-auto">
                    {workspace.evidence.slice(0, 12).map((entry) => (
                      <label key={entry.id} className="flex items-center gap-2 text-xs text-[var(--color-text-soft)]">
                        <input
                          type="checkbox"
                          checked={selectedEvidenceIds.includes(entry.id)}
                          onChange={() => onToggleEvidence(entry.id)}
                          className="h-3.5 w-3.5 accent-[var(--color-accent)]"
                        />
                        <span className="truncate">{entry.title}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-[var(--color-text-muted)]">Notes</div>
                  <div className="mt-1 max-h-20 space-y-1 overflow-y-auto">
                    {workspace.notes.slice(0, 12).map((note) => (
                      <label key={note.id} className="flex items-center gap-2 text-xs text-[var(--color-text-soft)]">
                        <input
                          type="checkbox"
                          checked={selectedNoteIds.includes(note.id)}
                          onChange={() => onToggleNote(note.id)}
                          className="h-3.5 w-3.5 accent-[var(--color-accent)]"
                        />
                        <span className="truncate">{note.content}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </details>
  );
}

function ScopeReviewCard({
  preflight,
  progressJob,
  groupName,
  onGroupNameChange,
  onSaveGroup,
  onCancel,
  onRun,
  running,
  installedAgents,
  selectedBatchAgentSlug,
  onSelectedBatchAgentSlugChange,
  onQueueBatch,
  batchNotice,
}: {
  preflight: TenantScopePreflight;
  progressJob: MultiTenantChatJob | null;
  groupName: string;
  onGroupNameChange: (value: string) => void;
  onSaveGroup: () => void;
  onCancel: () => void;
  onRun: () => void;
  running: boolean;
  installedAgents: { slug: string; name: string; mode: "read" | "write" }[];
  selectedBatchAgentSlug: string;
  onSelectedBatchAgentSlugChange: (slug: string) => void;
  onQueueBatch: () => void;
  batchNotice: string | null;
}) {
  const blocked = preflight.tenants.filter((tenant) =>
    ["expired", "missing-scopes", "throttled", "failed"].includes(tenant.status),
  );
  const selectedBatchAgent = installedAgents.find(
    (agent) => agent.slug === selectedBatchAgentSlug,
  );
  return (
    <div className="mx-auto w-full max-w-[920px] rounded-xl bg-[var(--color-bg-raised)] ring-1 ring-[var(--color-border-soft)]">
      <div className="border-b border-[var(--color-border-soft)] px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-[var(--color-text)]">
              Review multi-tenant scope
            </div>
            <div
              title={`${preflight.providerName}${preflight.model ? ` · ${preflight.model}` : ""}`}
              className="mt-1 max-w-full truncate text-xs text-[var(--color-text-muted)]"
            >
              {preflight.resolvedTenantIds.length} tenant{preflight.resolvedTenantIds.length === 1 ? "" : "s"} · {preflight.providerName}
              {preflight.model ? ` · ${preflight.model}` : ""}
            </div>
          </div>
          <Badge tone={preflight.providerIsLocal ? "success" : "warning"}>
            {preflight.providerIsLocal ? "Local provider" : "Hosted confirmation required"}
          </Badge>
        </div>
        <div className="mt-3 rounded-lg bg-[var(--color-bg)] px-3 py-2 text-sm leading-5 text-[var(--color-text-soft)] ring-1 ring-[var(--color-border-soft)]">
          {preflight.prompt}
        </div>
      </div>
      <div className="grid gap-3 p-4 lg:grid-cols-[1fr_260px]">
        <div className="min-w-0 overflow-hidden rounded-lg ring-1 ring-[var(--color-border-soft)]">
          <table className="w-full table-fixed text-left text-sm">
            <thead className="bg-[var(--color-bg)] text-xs text-[var(--color-text-muted)]">
              <tr>
                <th className="px-3 py-2">Tenant</th>
                <th className="w-28 px-3 py-2">Readiness</th>
                <th className="w-36 px-3 py-2">Freshness</th>
                <th className="px-3 py-2">Recovery</th>
              </tr>
            </thead>
            <tbody>
              {preflight.tenants.map((tenant) => (
                <tr key={tenant.tenantId} className="border-t border-[var(--color-border-soft)]">
                  <td className="min-w-0 px-3 py-2">
                    <div className="truncate font-medium text-[var(--color-text)]" title={tenant.tenantName}>
                      {tenant.tenantName}
                    </div>
                    <div className="truncate font-mono text-xs text-[var(--color-text-muted)]">
                      {tenant.username ?? tenant.tenantId}
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <ReadinessBadge status={tenant.status} />
                  </td>
                  <td className="px-3 py-2 text-xs text-[var(--color-text-muted)]">
                    {tenant.cacheFreshness ? formatRefreshTime(tenant.cacheFreshness) : "No cache"}
                  </td>
                  <td className="px-3 py-2 text-xs leading-5 text-[var(--color-text-muted)]">
                    {tenant.recovery}
                    {tenant.missingScopes.length > 0 && (
                      <div className="mt-1 font-mono text-xs text-[var(--color-warning)]">
                        {tenant.missingScopes.slice(0, 2).join(", ")}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="space-y-3">
          {progressJob && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-lg bg-[var(--color-bg)] p-3 ring-1 ring-[var(--color-border-soft)]"
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="text-xs font-medium text-[var(--color-text-muted)]">
                  Run progress
                </div>
                <Badge tone={progressJob.status === "partial" ? "warning" : "info"}>
                  {progressJob.status}
                </Badge>
              </div>
              <div className="space-y-1.5">
                {progressJob.progress.map((entry) => (
                  <div
                    key={entry.tenantId}
                    className="flex items-center justify-between gap-2 rounded-md bg-[var(--color-bg-raised)] px-2 py-1.5 text-xs ring-1 ring-[var(--color-border-soft)]"
                  >
                    <span className="min-w-0 truncate text-[var(--color-text-soft)]">
                      {entry.tenantName}
                    </span>
                    <span className="shrink-0 text-xs text-[var(--color-text-muted)]">
                      {entry.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="rounded-lg bg-[var(--color-bg)] p-3 ring-1 ring-[var(--color-border-soft)]">
            <div className="text-xs font-medium text-[var(--color-text-muted)]">
              Resources
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {preflight.resources.map((resource) => (
                <Badge key={resource}>{chatResourceLabel(resource)}</Badge>
              ))}
            </div>
          </div>
          <div className="rounded-lg bg-[var(--color-bg)] p-3 ring-1 ring-[var(--color-border-soft)]">
            <div className="text-xs font-medium text-[var(--color-text-muted)]">
              Save group
            </div>
            <div className="mt-2 flex gap-2">
              <label htmlFor="tenant-group-name" className="sr-only">
                Tenant group name
              </label>
              <input
                id="tenant-group-name"
                name="tenant-group-name"
                value={groupName}
                onChange={(event) => onGroupNameChange(event.target.value)}
                placeholder="Tenant group name"
                autoComplete="off"
                className="min-w-0 flex-1 rounded-md bg-[var(--color-bg-raised)] px-2 text-sm text-[var(--color-text)] outline-none ring-1 ring-[var(--color-border-soft)] focus:ring-[var(--color-accent)]"
              />
              <Button size="sm" variant="secondary" disabled={!groupName.trim()} onClick={onSaveGroup}>
                Save
              </Button>
            </div>
          </div>
          <div className="rounded-lg bg-[var(--color-bg)] p-3 ring-1 ring-[var(--color-border-soft)]">
            <div className="text-xs font-medium text-[var(--color-text-muted)]">
              Agent batch
            </div>
            <div className="mt-2 flex gap-2">
              <Select
                value={selectedBatchAgentSlug}
                onChange={(event) => onSelectedBatchAgentSlugChange(event.target.value)}
                disabled={running || installedAgents.length === 0}
                className="min-w-0 flex-1 rounded-md bg-[var(--color-bg-raised)] px-2 text-sm text-[var(--color-text)] outline-none ring-1 ring-[var(--color-border-soft)] focus:ring-[var(--color-accent)] disabled:cursor-not-allowed disabled:opacity-50"
                aria-label="Agent to queue for selected tenants"
              >
                <option value="">Select agent</option>
                {installedAgents.map((agent) => (
                  <option key={agent.slug} value={agent.slug}>
                    {formatAgentDisplayName(agent)} · {agent.mode}
                  </option>
                ))}
              </Select>
              <Button
                size="sm"
                variant="secondary"
                disabled={!selectedBatchAgentSlug || running || !preflight.canRun}
                onClick={onQueueBatch}
              >
                Queue
              </Button>
            </div>
            <p className="mt-2 text-xs leading-5 text-[var(--color-text-muted)]">
              Queues one tenant-pinned run per ready tenant.
              {selectedBatchAgent?.mode === "write"
                ? " Write runs still pause for per-run typed confirmation."
                : " Read runs start with the normal run history."}
            </p>
            {batchNotice && (
              <div className="mt-2 rounded-md bg-[var(--color-success-soft)] px-2 py-1.5 text-xs text-[var(--color-success)] ring-1 ring-[var(--color-success)]/25">
                {batchNotice}
              </div>
            )}
          </div>
          {blocked.length > 0 && (
            <div className="rounded-lg bg-[var(--color-warning-soft)] p-3 text-sm leading-5 text-[var(--color-warning)] ring-1 ring-[var(--color-warning)]/25">
              {blocked.length} tenant{blocked.length === 1 ? "" : "s"} will be skipped unless recovered.
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onCancel} disabled={running}>
              Cancel
            </Button>
            <Button variant="primary" onClick={onRun} disabled={!preflight.canRun || running}>
              {running ? "Running" : "Run read-only query"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ReadinessBadge({ status }: { status: string }) {
  const tone =
    status === "ready"
      ? "success"
      : status === "stale"
        ? "warning"
        : status === "skipped"
          ? "neutral"
          : "danger";
  return <Badge tone={tone}>{statusLabel(status)}</Badge>;
}

function MultiTenantResultArtifact({
  job,
  filters,
  onFiltersChange,
  expandedTenantIds,
  onToggleTenant,
  onExport,
  onSplit,
}: {
  job: MultiTenantChatJob;
  filters: MultiTenantFilterState;
  onFiltersChange: (filters: MultiTenantFilterState) => void;
  expandedTenantIds: string[];
  onToggleTenant: (tenantId: string) => void;
  onExport: (format: "md" | "json" | "csv") => void;
  onSplit: () => void;
}) {
  const filteredRows = job.deviceRows.filter((row) => {
    if (filters.tenantId !== "all" && row.tenantId !== filters.tenantId) return false;
    if (
      filters.complianceState !== "all" &&
      normalizeComplianceLabel(row.complianceState) !== filters.complianceState
    ) {
      return false;
    }
    if (filters.os !== "all" && row.operatingSystem !== filters.os) return false;
    if (filters.staleOnly && !row.stale) return false;
    return true;
  });
  const visibleComparisons = job.comparisons.filter((comparison) => {
    if (filters.tenantId !== "all" && comparison.tenantId !== filters.tenantId) return false;
    if (filters.readiness !== "all" && comparison.status !== filters.readiness) return false;
    return true;
  });
  const osOptions = [...new Set(job.deviceRows.map((row) => row.operatingSystem))].sort();
  const comparisonColumns: OutputTableColumn<MultiTenantChatJob["comparisons"][number]>[] = [
    {
      id: "tenant",
      header: "Tenant",
      sticky: true,
      sortValue: (tenant) => tenant.tenantName,
      render: (tenant) => {
        const expanded = expandedTenantIds.includes(tenant.tenantId);
        return (
          <button
            type="button"
            onClick={() => onToggleTenant(tenant.tenantId)}
            className={`inline-flex max-w-[240px] items-center gap-1.5 truncate text-left font-medium text-[var(--color-text)] hover:text-[var(--color-accent)] ${focusRingClass}`}
            aria-expanded={expanded}
          >
            {expanded ? <IconChevronDown size={12} aria-hidden="true" /> : <IconChevronRight size={12} aria-hidden="true" />}
            <span className="truncate" title={tenant.tenantName}>
              {tenant.tenantName}
            </span>
          </button>
        );
      },
    },
    {
      id: "status",
      header: "Status",
      sortValue: (tenant) => tenant.status,
      render: (tenant) => <ReadinessBadge status={tenant.status} />,
    },
    {
      id: "windows",
      header: "Windows",
      align: "right",
      sortValue: (tenant) => tenant.windowsDevices,
      render: (tenant) => tenant.windowsDevices.toLocaleString(),
      cellClassName: "tabular-nums",
    },
    {
      id: "compliant",
      header: "Compliant",
      align: "right",
      sortValue: (tenant) => tenant.compliant,
      render: (tenant) => tenant.compliant.toLocaleString(),
      cellClassName: "tabular-nums text-[var(--color-success)]",
    },
    {
      id: "nonCompliant",
      header: "Non-compliant",
      align: "right",
      sortValue: (tenant) => tenant.nonCompliant,
      render: (tenant) => tenant.nonCompliant.toLocaleString(),
      cellClassName: "tabular-nums text-[var(--color-danger)]",
    },
    {
      id: "unknown",
      header: "Unknown",
      align: "right",
      sortValue: (tenant) => tenant.unknown,
      render: (tenant) => tenant.unknown.toLocaleString(),
      cellClassName: "tabular-nums",
    },
    {
      id: "lastRefresh",
      header: "Last refresh",
      sortValue: (tenant) => tenant.lastRefresh ?? "",
      render: (tenant) => (tenant.lastRefresh ? formatRefreshTime(tenant.lastRefresh) : "Unknown"),
      cellClassName: "text-xs text-[var(--color-text-muted)]",
    },
  ];

  const resultSubtitle = `${job.providerName}${job.model ? ` · ${job.model}` : ""} · ${formatDateTime(job.updatedAt)}`;
  return (
    <OutputPane
      title="Multi-tenant result"
      subtitle={<span title={resultSubtitle} className="block max-w-full truncate">{resultSubtitle}</span>}
      className="relative left-1/2 w-[min(100%,calc(100vw-380px))] -translate-x-1/2"
      actions={
        <>
          <Button size="sm" variant="ghost" aria-label="Export multi-tenant result as CSV" onClick={() => onExport("csv")}>
            CSV
          </Button>
          <Button size="sm" variant="ghost" aria-label="Export multi-tenant result as JSON" onClick={() => onExport("json")}>
            JSON
          </Button>
          <Button size="sm" variant="ghost" aria-label="Export multi-tenant result dossier" onClick={() => onExport("md")}>
            Dossier
          </Button>
          <Button size="sm" variant="secondary" leadingIcon={<IconHardDrive size={12} />} onClick={onSplit}>
            Split to Workspaces
          </Button>
        </>
      }
    >
      <div className="border-b border-[var(--color-border-soft)] p-4">
        <OutputSummaryGrid>
          <OutputSummaryTile label="Tenants" value={job.summary.tenantsScanned} />
          <OutputSummaryTile label="Windows devices" value={job.summary.windowsDevices} />
          <OutputSummaryTile label="Compliant" value={job.summary.compliant} tone="success" />
          <OutputSummaryTile label="Non-compliant" value={job.summary.nonCompliant} tone="danger" />
        </OutputSummaryGrid>
        {job.progress.length > 0 && (
          <div
            role="status"
            aria-live="polite"
            className="mt-3 grid gap-2 lg:grid-cols-2"
          >
            {job.progress.map((entry) => (
              <div
                key={entry.tenantId}
                className="flex min-w-0 items-start justify-between gap-3 rounded-lg bg-[var(--color-bg)] px-3 py-2 ring-1 ring-[var(--color-border-soft)]"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-[var(--color-text)]" title={entry.tenantName}>
                    {entry.tenantName}
                  </div>
                  {entry.detail && (
                    <div className="mt-0.5 truncate text-xs text-[var(--color-text-muted)]" title={entry.detail}>
                      {entry.detail}
                    </div>
                  )}
                </div>
                <Badge
                  tone={
                    entry.status === "ready"
                      ? "success"
                      : entry.status === "failed"
                        ? "danger"
                        : entry.status === "skipped"
                          ? "neutral"
                          : "warning"
                  }
                >
                  {statusLabel(entry.status)}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </div>
      <OutputPaneToolbar>
        <OutputFilterSelect
          label="Tenant"
          value={filters.tenantId}
          onChange={(tenantId) => onFiltersChange({ ...filters, tenantId })}
          options={[
            { value: "all", label: "All tenants" },
            ...job.comparisons.map((tenant) => ({
              value: tenant.tenantId,
              label: tenant.tenantName,
            })),
          ]}
        />
        <OutputFilterSelect
          label="Readiness"
          value={filters.readiness}
          onChange={(readiness) => onFiltersChange({ ...filters, readiness })}
          options={[
            { value: "all", label: "All readiness" },
            { value: "ready", label: "Ready" },
            { value: "stale", label: "Stale" },
            { value: "failed", label: "Failed" },
            { value: "skipped", label: "Skipped" },
          ]}
        />
        <OutputFilterSelect
          label="Compliance"
          value={filters.complianceState}
          onChange={(complianceState) => onFiltersChange({ ...filters, complianceState })}
          options={[
            { value: "all", label: "All compliance" },
            { value: "compliant", label: "Compliant" },
            { value: "non-compliant", label: "Non-compliant" },
            { value: "unknown", label: "Unknown" },
          ]}
        />
        <OutputFilterSelect
          label="OS"
          value={filters.os}
          onChange={(os) => onFiltersChange({ ...filters, os })}
          options={[
            { value: "all", label: "All OS" },
            ...osOptions.map((os) => ({ value: os, label: os })),
          ]}
        />
        <label
          htmlFor="multi-tenant-stale-only"
          className="inline-flex h-8 items-center gap-2 rounded-md bg-[var(--color-bg)] px-2 text-sm text-[var(--color-text-soft)] ring-1 ring-[var(--color-border-soft)]"
        >
          <input
            id="multi-tenant-stale-only"
            name="multi-tenant-stale-only"
            type="checkbox"
            checked={filters.staleOnly}
            onChange={(event) => onFiltersChange({ ...filters, staleOnly: event.target.checked })}
            className="h-3.5 w-3.5 accent-[var(--color-accent)]"
          />
          Stale only
        </label>
      </OutputPaneToolbar>
      <OutputDataTable
        rows={visibleComparisons}
        columns={comparisonColumns}
        getRowId={(tenant) => tenant.tenantId}
        initialSort={{ columnId: "tenant", direction: "ascending" }}
        minWidthClassName="min-w-[880px]"
        isRowExpanded={(tenant) => expandedTenantIds.includes(tenant.tenantId)}
        renderExpandedRow={(tenant) => {
          const tenantRows = filteredRows.filter((row) => row.tenantId === tenant.tenantId);
          return <DeviceRowsTable rows={tenantRows} />;
        }}
      />
    </OutputPane>
  );
}

function DeviceRowsTable({ rows }: { rows: MultiTenantChatJob["deviceRows"] }) {
  const columns: OutputTableColumn<MultiTenantChatJob["deviceRows"][number]>[] = [
    {
      id: "device",
      header: "Device",
      sortValue: (row) => row.deviceName,
      render: (row) => row.deviceName,
      cellClassName: "max-w-[220px] truncate text-[var(--color-text)]",
      title: (row) => row.deviceName,
    },
    {
      id: "compliance",
      header: "Compliance",
      sortValue: (row) => normalizeComplianceLabel(row.complianceState),
      render: (row) => (
        <Badge tone={complianceTone(row.complianceState)}>
          {normalizeComplianceLabel(row.complianceState)}
        </Badge>
      ),
    },
    {
      id: "os",
      header: "OS",
      sortValue: (row) => row.operatingSystem,
      render: (row) => row.operatingSystem,
      cellClassName: "text-[var(--color-text-soft)]",
    },
    {
      id: "version",
      header: "Version",
      sortValue: (row) => row.osVersion ?? "",
      render: (row) => row.osVersion ?? "unknown",
      cellClassName: "font-mono text-[var(--color-text-muted)]",
    },
    {
      id: "lastSync",
      header: "Last sync",
      sortValue: (row) => row.lastSyncDateTime ?? "",
      render: (row) => formatDeviceSyncDate(row.lastSyncDateTime ?? "", window.openAdminOS?.chatDateTimeLocale) ?? "unknown",
      cellClassName: "text-[var(--color-text-muted)]",
    },
    {
      id: "owner",
      header: "Owner",
      sortValue: (row) => row.owner ?? "",
      render: (row) => row.owner ?? "unknown",
      cellClassName: "max-w-[220px] truncate text-[var(--color-text-muted)]",
      title: (row) => row.owner,
    },
    {
      id: "freshness",
      header: "Freshness",
      sortValue: (row) => row.sourceRefreshedAt ?? "",
      render: (row) => (row.sourceRefreshedAt ? formatRefreshTime(row.sourceRefreshedAt) : "unknown"),
      cellClassName: "text-[var(--color-text-muted)]",
    },
  ];

  if (rows.length === 0) {
    return (
      <div className="rounded-lg bg-[var(--color-bg-raised)] px-3 py-3 text-sm text-[var(--color-text-muted)] ring-1 ring-[var(--color-border-soft)]">
        No device rows match the current filters.
      </div>
    );
  }
  return (
    <div className="overflow-hidden rounded-lg ring-1 ring-[var(--color-border-soft)]">
      <OutputDataTable
        rows={rows.slice(0, 250)}
        columns={columns}
        getRowId={(row) => `${row.tenantId}:${row.deviceId ?? row.deviceName}`}
        initialSort={{ columnId: "device", direction: "ascending" }}
        minWidthClassName="min-w-[920px]"
        tableClassName="text-sm"
      />
      {rows.length > 250 && (
        <div className="border-t border-[var(--color-border-soft)] px-3 py-2 text-xs text-[var(--color-text-muted)]">
          Showing first 250 matching rows. Export the dossier for the full local result.
        </div>
      )}
    </div>
  );
}

function HostedBatchConsentModal({
  preflight,
  onClose,
  onConfirm,
}: {
  preflight: TenantScopePreflight | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal open={Boolean(preflight)} onClose={onClose} size="lg">
      <ModalHeader
        title="Send multi-tenant context to hosted provider"
        subtitle={preflight?.providerName === OLLAMA_CLOUD_NAME
          ? providerDataLocation({ id: "ollama", name: OLLAMA_CLOUD_NAME })
          : preflight?.providerName ?? "Hosted provider"}
        badge={<Badge tone="warning">Hosted batch</Badge>}
        onClose={onClose}
      />
      <div className="space-y-4 p-6">
        <div className="rounded-lg bg-[var(--color-warning-soft)] px-4 py-3 text-sm leading-relaxed text-[var(--color-warning)] ring-1 ring-[var(--color-warning)]/25">
          Retrieved context from {preflight?.resolvedTenantIds.length ?? 0} tenant
          {(preflight?.resolvedTenantIds.length ?? 0) === 1 ? "" : "s"} will be sent to {preflight?.providerName}.
        </div>
        <div className="max-h-28 overflow-y-auto whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">
          {preflight?.prompt}
        </div>
        <div className="max-h-52 overflow-y-auto rounded-lg bg-[var(--color-bg-raised)] ring-1 ring-[var(--color-border-soft)]">
          {preflight?.tenants.map((tenant) => (
            <div key={tenant.tenantId} className="flex items-center justify-between gap-3 border-b border-[var(--color-border-soft)] px-3 py-2 last:border-b-0">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium text-[var(--color-text)]">
                  {tenant.tenantName}
                </div>
                <div className="truncate font-mono text-xs text-[var(--color-text-muted)]">
                  {tenant.username ?? tenant.tenantId}
                </div>
              </div>
              <ReadinessBadge status={tenant.status} />
            </div>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={onConfirm}>
            Confirm batch
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function SplitToWorkspacesModal({
  job,
  result,
  onClose,
  onConfirm,
}: {
  job: MultiTenantChatJob | null;
  result: ImportMultiTenantResultToWorkspacesResult | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const tenants =
    job?.comparisons.filter((tenant) => tenant.windowsDevices > 0 || tenant.status === "stale") ??
    [];
  return (
    <Modal open={Boolean(job)} onClose={onClose} size="lg">
      <ModalHeader
        title="Split result to Workspaces"
        subtitle="One tenant-specific evidence entry per workspace"
        badge={<Badge tone="info">Single-tenant evidence</Badge>}
        onClose={onClose}
      />
      <div className="space-y-4 p-6">
        <div className="rounded-lg bg-[var(--color-bg-raised)] px-4 py-3 text-sm leading-5 text-[var(--color-text-soft)] ring-1 ring-[var(--color-border-soft)]">
          This does not create a mixed-tenant workspace. Each row below becomes local evidence for that tenant only.
        </div>
        <div className="overflow-hidden rounded-lg ring-1 ring-[var(--color-border-soft)]">
          {tenants.map((tenant) => (
            <div key={tenant.tenantId} className="grid grid-cols-[1fr_auto_auto] gap-3 border-b border-[var(--color-border-soft)] px-3 py-2 text-sm last:border-b-0">
              <div className="min-w-0">
                <div className="truncate font-medium text-[var(--color-text)]">{tenant.tenantName}</div>
                <div className="text-xs text-[var(--color-text-muted)]">
                  New workspace evidence · {tenant.windowsDevices} Windows devices
                </div>
              </div>
              <ReadinessBadge status={tenant.status} />
              <span className="text-xs tabular-nums text-[var(--color-text-muted)]">
                {tenant.lastRefresh ? formatRefreshTime(tenant.lastRefresh) : "no cache"}
              </span>
            </div>
          ))}
        </div>
        {result && (
          <div className="rounded-lg bg-[var(--color-success-soft)] px-3 py-2 text-sm text-[var(--color-success)] ring-1 ring-[var(--color-success)]/25">
            Created {result.evidence.length} evidence entr{result.evidence.length === 1 ? "y" : "ies"} across {result.workspaces.length} workspace{result.workspaces.length === 1 ? "" : "s"}.
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button variant="primary" disabled={tenants.length === 0 || Boolean(result)} onClick={onConfirm}>
            Create evidence
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function PinMessageToWorkspaceModal({
  message,
  workspaces,
  selectedWorkspaceId,
  onWorkspaceChange,
  onClose,
  onConfirm,
}: {
  message: IntuneChatMessage | null;
  workspaces: WorkspaceSummary[];
  selectedWorkspaceId: string;
  onWorkspaceChange: (workspaceId: string) => void;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal open={Boolean(message)} onClose={onClose} size="md">
      <ModalHeader
        title="Pin answer to workspace"
        subtitle="Creates tenant-scoped evidence from this chat answer"
        badge={<Badge tone="info">Workspace evidence</Badge>}
        onClose={onClose}
      />
      <div className="space-y-4 p-6">
        <div className="rounded-lg bg-[var(--color-bg-raised)] px-4 py-3 text-sm leading-5 text-[var(--color-text-soft)] ring-1 ring-[var(--color-border-soft)]">
          This stores the answer and visible sources in the selected workspace. {message?.dataTables?.some(table => table.source === "live")
            ? "Includes the sign-in and policy evidence tables, including event and device identifiers."
            : "Multi-tenant answers must be split into tenant-specific workspace evidence first."}
        </div>
        <label htmlFor="pin-answer-workspace" className="block">
          <span className="text-xs font-medium text-[var(--color-text-muted)]">
            Workspace
          </span>
          <Select
            id="pin-answer-workspace"
            name="pin-answer-workspace"
            value={selectedWorkspaceId}
            onChange={(event) => onWorkspaceChange(event.target.value)}
            className="mt-2 h-9 w-full rounded-md bg-[var(--color-bg-raised)] px-2 text-base text-[var(--color-text)] outline-none ring-1 ring-[var(--color-border-soft)] focus:ring-[var(--color-accent)]"
          >
            {workspaces.map((workspace) => (
              <option key={workspace.id} value={workspace.id}>
                {workspace.title}
              </option>
            ))}
          </Select>
        </label>
        {message && (
          <div className="max-h-36 overflow-y-auto rounded-lg bg-[var(--color-bg)] p-3 text-sm leading-5 text-[var(--color-text-muted)] ring-1 ring-[var(--color-border-soft)]">
            {message.content.slice(0, 600)}
            {message.content.length > 600 ? "..." : ""}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!selectedWorkspaceId || workspaces.length === 0}
            onClick={onConfirm}
          >
            Pin answer
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * The hosted send confirmation, inline above the composer (mockup 32,
 * section D): the typed question stays visible and nothing can be cut off
 * at a small window. Enter sends, Escape cancels and returns to the
 * composer.
 */
function HostedChatConsentPanel({
  prompt,
  remember,
  onRememberChange,
  onClose,
  onConfirm,
  onUseLocal,
  tenantName,
  modelFit,
}: {
  prompt: HostedChatConsentPrompt;
  tenantName?: string | undefined;
  /**
   * The per-request accept after the local model could not do the request
   * (mockup 36, section B): no remember box, Back instead of Cancel, and
   * only the Send button sends.
   */
  modelFit?: { issue: ModelFitIssue; returnModel: string };
  remember: boolean;
  onRememberChange: (remember: boolean) => void;
  onClose: () => void;
  onConfirm: () => void;
  onUseLocal: () => void;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  // Focus starts on the primary action, so Enter sends and Escape cancels.
  // A model fit accept starts on the panel itself: the admin chose this
  // provider a moment ago, and the send needs its own click.
  // Keyed on the offer, so a re-render while the step is open does not pull focus back.
  const modelFitOfferId = modelFit?.issue.offerId;
  useEffect(() => {
    if (modelFitOfferId !== undefined) panelRef.current?.focus();
    else panelRef.current?.querySelector<HTMLButtonElement>("[data-hosted-send]")?.focus();
  }, [modelFitOfferId]);
  const noTenant = !prompt.tenantId;
  const company = PROVIDER_COMPANIES[prompt.providerId] ?? prompt.providerName;
  const tool = prompt.providerName === OLLAMA_CLOUD_NAME ? prompt.providerName : PROVIDER_TOOL_NAMES[prompt.providerId] ?? prompt.providerName;
  const tenant = tenantName ?? "the active tenant";
  const workspace = prompt.workspaceContextSummary
    ? `${prompt.workspaceContextSummary.workspaceTitle} (${prompt.workspaceContextSummary.evidenceCount} evidence, ${prompt.workspaceContextSummary.noteCount} notes)`
    : undefined;
  const { state: appState } = useAppState();
  const modelName = prompt.model ? providerModelLabel(appState.providers.find((entry) => entry.id === prompt.providerId), prompt.model) : undefined;
  // Copilot Fusion can show the prompt to more than one model; say so where the destination is named.
  const fusionNote = prompt.model ? modelTrustNote(prompt.providerId, prompt.model) : undefined;
  const locationDetail = [providerDataLocationDetail({ id: prompt.providerId }), fusionNote && `${fusionNote}.`].filter(Boolean).join(" ") || undefined;
  const through = sendsThroughTool({ id: prompt.providerId });
  // An API named like its product answers through that API, not through itself.
  const apiName = company === tool ? `the ${company} API` : company;
  const facts: Array<[string, string, boolean]> = [
    [HOSTED_CONFIRM_COPY.goesTo, providerDataLocation({ id: prompt.providerId, name: prompt.providerName }), true],
    // The acknowledgement is bound to the model, with or without a tenant.
    ...(modelName ? [[HOSTED_CONFIRM_COPY.model, modelName, false] as [string, string, boolean]] : []),
    [HOSTED_CONFIRM_COPY.whatIsSent, prompt.runEvidence && prompt.reportTitle
      ? `This question and ${prompt.runEvidence.rowIds.length} selected ${prompt.runEvidence.rowIds.length === 1 ? "count" : "counts"} from ${prompt.reportTitle}, with their labels and the report date.`
      : prompt.runEvidence ? `This question and ${prompt.runEvidence.rowIds.length} selected device ${prompt.runEvidence.rowIds.length === 1 ? "row" : "rows"} from run ${prompt.runEvidence.runId}, with its date and thresholds. Exact ownership filters and counts can be answered on this device.` : noTenant ? HOSTED_CONFIRM_COPY.sentNoTenant(Boolean(prompt.toolHosts?.length)) : HOSTED_CONFIRM_COPY.sentTenant(tenant, workspace), false],
    [HOSTED_CONFIRM_COPY.staysHere, prompt.reportTitle ? "Unselected counts, account details, report text, logs and Chat history" : prompt.runEvidence ? "Other rows, Chat history and the local cache" : noTenant ? HOSTED_CONFIRM_COPY.staysNoTenant : HOSTED_CONFIRM_COPY.staysTenant, false],
    ...(modelFit ? [[MODEL_FIT_COPY.cost, MODEL_FIT_COPY.costFact(prompt.providerId, tool), false] as [string, string, boolean]] : []),
  ];
  const toolHosts = prompt.toolHosts?.length ? deriveTrustCopy({ provider: { id: prompt.providerId, name: prompt.providerName, isLocal: false }, toolHosts: prompt.toolHosts, noTenant }).toolHosts : undefined;
  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      ref={panelRef}
      {...(modelFit ? { tabIndex: -1, "data-model-fit-accept": "" } : {})}
      className="hosted-confirm mb-3 rounded-lg bg-[var(--color-surface)] px-[18px] py-4 shadow-[var(--shadow-pop)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)]"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        } else if (!modelFit && event.key === "Enter" && !(event.target instanceof HTMLButtonElement) && !(event.target instanceof HTMLInputElement)) {
          event.preventDefault();
          onConfirm();
        }
      }}
    >
      <h2 id={titleId} className="text-base font-medium text-[var(--color-text)]">
        {modelFit ? MODEL_FIT_COPY.acceptTitle(tool) : through ? HOSTED_CONFIRM_COPY.titleThrough(tool) : HOSTED_CONFIRM_COPY.title(company)}
      </h2>
      <p className="mt-1 text-sm text-[var(--color-text-soft)]">
        {modelFit
          ? MODEL_FIT_COPY.acceptBody(modelFit.issue, modelFitModelName(modelFit.issue), modelFit.returnModel, tool)
          : prompt.runEvidence
          ? `This question uses the saved result from ${tenant}. Your redaction settings apply.`
          : through
          ? noTenant
            ? HOSTED_CONFIRM_COPY.bodyThroughNoTenant(tool)
            : HOSTED_CONFIRM_COPY.bodyThroughTenant(tool, tenant)
          : noTenant
            ? HOSTED_CONFIRM_COPY.bodyNoTenant(tool, apiName)
            : HOSTED_CONFIRM_COPY.bodyTenant(tool, apiName, tenant)}
      </p>
      {modelFit ? (
        <figure className="mt-3">
          <figcaption className="mb-1 text-xs text-[var(--color-text-muted)]">{MODEL_FIT_COPY.questionLabel}</figcaption>
          {/* Focusable, so a long question scrolls by keyboard too. */}
          <blockquote data-model-fit-question="" tabIndex={0} className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text)] ring-1 ring-[var(--color-border)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)]">
            {prompt.content}
          </blockquote>
        </figure>
      ) : null}
      <dl className="mt-3 grid grid-cols-[88px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
        {facts.map(([term, value, hosted]) => (
          <div key={term} className="contents">
            <dt className="text-[var(--color-text-muted)]">{term}</dt>
            <dd className={hosted ? "text-[var(--color-warning)]" : "text-[var(--color-text)]"}>
              {value}
              {hosted && locationDetail ? <span className="mt-0.5 block text-xs text-[var(--color-text-muted)]">{locationDetail}</span> : null}
            </dd>
          </div>
        ))}
      </dl>
      {toolHosts ? <p className="mt-2 text-xs text-[var(--color-text-muted)]">{toolHosts.detail}</p> : null}
      {modelFit || prompt.runEvidence ? <p className="mt-3 text-xs text-[var(--color-text-soft)]">{MODEL_FIT_COPY.once}</p> : (
      <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-sm text-[var(--color-text-soft)]">
        <input
          type="checkbox"
          checked={remember}
          onChange={(event) => onRememberChange(event.target.checked)}
          className="mt-[3px] h-3.5 w-3.5 accent-[var(--color-accent)]"
        />
        <span>
          {noTenant ? HOSTED_CONFIRM_COPY.rememberNoTenant(modelName ?? tool) : HOSTED_CONFIRM_COPY.rememberTenant(tenant, tool, modelName)}
        </span>
      </label>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button data-hosted-send="" variant="primary" onClick={onConfirm}>
          {through ? HOSTED_CONFIRM_COPY.sendThrough(tool) : HOSTED_CONFIRM_COPY.send(company)}
        </Button>
        <Button variant="ghost" onClick={onClose}>
          {modelFit ? MODEL_FIT_COPY.back : HOSTED_CONFIRM_COPY.cancel}
        </Button>
        <span className="flex-1" />
        {modelFit ? null : <button
          type="button"
          onClick={onUseLocal}
          className="rounded-sm text-sm text-[var(--color-text-soft)] underline decoration-[var(--color-border-strong)] underline-offset-[3px] hover:text-[var(--color-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus)]"
        >
          {HOSTED_CONFIRM_COPY.useLocal}
        </button>}
      </div>
    </div>
  );
}

/**
 * A hosted send asks once per tenant and provider, and once per provider
 * for questions with nothing connected. The two are separate decisions:
 * a remembered no-tenant confirmation never covers a send with a tenant.
 */
/** The model Chat goes back to after a model fit offer: the one active when it was made. */
function modelFitReturnModel(offer: ModelFitOffer): string {
  return modelFitModelName({ providerId: offer.activeProviderId, ...(offer.activeModel ? { model: offer.activeModel } : {}) });
}

function requiresHostedChatConsent(
  provider: Pick<ProviderSummary, "id" | "isLocal" | "remoteModels"> | undefined,
  tenant: { id: string } | undefined,
  model?: string,
): provider is { id: ProviderId; isLocal: false } {
  if (!provider || provider.isLocal) return false;
  return !hasRememberedHostedChatConsent(tenant?.id, provider.id, model, hostedOllamaDestination(provider, model));
}

function rememberedHostedProviderConsent(
  provider: Pick<ProviderSummary, "id" | "isLocal" | "remoteModels"> | undefined,
  tenant: { id: string } | undefined,
  model?: string,
): HostedProviderConsentInput | undefined {
  if (!provider || provider.isLocal) return undefined;
  const destination = hostedOllamaDestination(provider, model);
  if (!hasRememberedHostedChatConsent(tenant?.id, provider.id, model, destination)) return undefined;
  return createHostedProviderConsent(tenant?.id, provider.id, true, undefined, model, undefined, destination);
}

/** `tenantId` undefined binds the confirmation to a send with no tenant. */
export function createHostedProviderConsent(
  tenantId: string | undefined,
  providerId: ProviderId,
  remember: boolean,
  workspaceContext?: WorkspacePromptContextSummary,
  model?: string,
  /** The model fit offer this acceptance is for; it covers that one request only. */
  modelFitOfferId?: string,
  ollamaDestination?: HostedOllamaDestination,
): HostedProviderConsentInput {
  const acknowledgedAt = new Date().toISOString();
  // The model the admin saw in the confirmation; the host refuses a send that would use another.
  const named = { ...(model ? { model } : {}), ...(modelFitOfferId ? { modelFitOfferId } : {}), ...(ollamaDestination ? { ollamaDestination } : {}) };
  if (!tenantId) {
    return { noTenant: true, providerId, ...named, acknowledgedAt, ...(remember ? { remember: true } : {}) };
  }
  return {
    tenantId,
    providerId,
    ...named,
    acknowledgedAt,
    ...(remember ? { remember: true } : {}),
    ...(workspaceContext ? { workspaceContext } : {}),
  };
}

export function createHostedBatchProviderConsent(
  preflight: TenantScopePreflight,
  acknowledgedAt: string,
): NonNullable<RunMultiTenantChatInput["hostedProviderConsent"]> {
  return {
    tenantIds: preflight.resolvedTenantIds,
    providerId: preflight.providerId,
    acknowledgedAt,
  };
}

function createInitialChatProgress(): ChatProgressState {
  return {
    message: "Checking cached tenant data.",
    progressPercent: 8,
    steps: [
      { id: "cache-check", label: "Check cached tenant data", status: "active" },
      { id: "context-pack", label: "Build answer context", status: "pending" },
      { id: "model-answer", label: "Generate response", status: "pending" },
    ],
  };
}

function createStoppedChatProgress(message: string): ChatProgressState {
  return {
    message,
    progressPercent: 100,
    steps: [
      { id: "cache-check", label: "Check cached tenant data", status: "completed" },
      { id: "context-pack", label: "Build answer context", status: "completed" },
      { id: "model-answer", label: "Generate response", status: "failed" },
    ],
  };
}

function progressFromStatusEvent(
  event: Extract<IntuneChatStreamEvent, { type: "status" }>,
): ChatProgressState {
  const steps = event.progressSteps ?? fallbackProgressSteps(event.stage);
  return {
    message: event.message,
    progressPercent:
      typeof event.progressPercent === "number"
        ? event.progressPercent
        : estimateProgressPercent(steps),
    steps,
  };
}

function fallbackProgressSteps(
  stage: Extract<IntuneChatStreamEvent, { type: "status" }>["stage"],
): IntuneChatProgressStep[] {
  if (stage === "completed") {
    return [
      { id: "cache-check", label: "Check cached tenant data", status: "completed" },
      { id: "context-pack", label: "Build answer context", status: "completed" },
      { id: "model-answer", label: "Generate response", status: "completed" },
    ];
  }
  if (stage === "failed") {
    return [
      { id: "cache-check", label: "Check cached tenant data", status: "completed" },
      { id: "context-pack", label: "Build answer context", status: "completed" },
      { id: "model-answer", label: "Generate response", status: "failed" },
    ];
  }
  return [
    {
      id: "cache-check",
      label: "Check cached tenant data",
      status: stage === "checking-cache" ? "active" : "completed",
    },
    {
      id: "context-pack",
      label: "Build answer context",
      status:
        stage === "building-context"
          ? "active"
          : stage === "running-tools" || stage === "generating-answer"
            ? "completed"
            : "pending",
    },
    {
      id: "model-answer",
      label: "Generate response",
      status:
        stage === "running-tools" || stage === "generating-answer"
          ? "active"
          : "pending",
    },
  ];
}

function estimateProgressPercent(steps: IntuneChatProgressStep[]): number {
  if (steps.length === 0) return 0;
  const score = steps.reduce((sum, step) => {
    if (step.status === "completed" || step.status === "failed") return sum + 1;
    if (step.status === "active") return sum + 0.45;
    return sum;
  }, 0);
  return Math.max(5, Math.min(100, Math.round((score / steps.length) * 100)));
}

function ChatMessageBubble({
  message,
  progress,
  stopping,
  copied,
  latestAssistant,
  canBrowseCache,
  tenant,
  liveModelFit = false,
  multiTenant,
  regenerateDisabled,
  editDisabled,
  onCopy,
  onEditPrompt,
  onRegenerate,
  pinDisabled,
  onPin,
}: {
  message: IntuneChatMessage;
  progress: ChatProgressState | null;
  /** Stop was pressed: the scope line shows the stop progress instead of a step. */
  stopping: boolean;
  copied: boolean;
  latestAssistant: boolean;
  canBrowseCache: boolean;
  tenant?: TenantRecord;
  /** The live model fit notice speaks for this answer. */
  liveModelFit?: boolean;
  multiTenant: boolean;
  regenerateDisabled: boolean;
  /** A send is still finishing, so Edit would be ignored; it waits instead. */
  editDisabled: boolean;
  onCopy: () => void;
  onEditPrompt: () => void;
  onRegenerate: () => void;
  pinDisabled: boolean;
  onPin: () => void;
}) {
  const isUser = message.role === "user";
  const hasWebSources = message.toolTrace?.some(t => t.webSources?.length);
  // Older stored answers carry the suggested agent as a trailing sentence;
  // the Suggested agents block now shows it, so drop the duplicate line.
  const bodyContent = message.content.replace(/\n\nDetected matching agent: [^\n]*$/, "");
  // Cache notices can follow the source list the host appends for exports.
  const displayContent = hasWebSources ? bodyContent.replace(/\n\nPublic web sources:(?:\n- [^\n]+)+/, "") : bodyContent;
  const timestamp = formatDateTime(message.createdAt);
  const cacheSources = new Map(
    (message.sources ?? [])
      .filter((source) => !source.error && source.source === "cache" && source.rows > 0)
      .map((source) => [source.resource, source]),
  );

  if (isUser) {
    return (
      <div className="group mb-[18px] flex justify-end">
        <div className="flex max-w-[78%] flex-col items-end">
          <div
            title={`Sent ${timestamp}`}
            className="whitespace-pre-wrap rounded-[16px_16px_4px_16px] bg-[var(--color-bubble)] px-[15px] py-2.5 text-md leading-[1.55] text-[var(--color-text)]"
          >
            {displayContent}
          </div>
          <div className="mt-1 flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
            <IconButton
              size="sm"
              label="Copy prompt"
              tooltip={`${copied ? "Copied" : "Copy"} · ${timestamp}`}
              icon={copied ? <IconCheck size={12} /> : <IconCopy size={12} />}
              disabled={!message.content.trim()}
              onClick={onCopy}
            />
            <IconButton
              size="sm"
              label="Edit and resend prompt"
              tooltip={`Edit · ${timestamp}`}
              icon={<IconPencil size={12} />}
              disabled={editDisabled}
              onClick={onEditPrompt}
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <article className="group mb-[34px] w-full" title={`Answered ${timestamp}`}>
      {progress ? (
        <>
          {message.switchedFrom && message.providerId ? <SwitchedProviderLine message={message} /> : null}
          <PendingAnswer tenant={tenant} steps={message.steps} {...(stopping ? { stopping: progress.message } : {})} />
        </>
      ) : (
        <>
          <AnswerScopeDisclosure tenant={tenant} multiTenant={multiTenant} message={message} liveModelFit={liveModelFit} />
          <StepSummary message={message} details={<AnswerDetails message={message} />} />
        </>
      )}
      {message.status === "failed"
        ? <FailedAnswer message={message} content={displayContent ?? ""} liveModelFit={liveModelFit} />
        : displayContent ? <AnswerBody message={message} content={displayContent} /> : null}
      {!progress && message.redaction ? <AnswerRedaction disclosure={message.redaction} /> : null}
      {message.dataTables?.map((table, index) => <ChatAnswerTable key={index} table={table} />)}
      <AnswerSources trace={message.toolTrace ?? []} />
      {!progress && displayContent ? <SourceList message={message} content={displayContent} /> : null}
      {!progress && canBrowseCache && !multiTenant ? [...cacheSources.values()].map((source) => (
        <Link key={source.resource} className="mr-3 text-sm text-[var(--color-accent)] underline" to={`/settings/data?resource=${source.resource}`}>
          View cached data · {source.label}
        </Link>
      )) : null}
      {!progress ? (
        <div className={`-ml-1.5 mt-1 flex gap-0.5 transition-opacity ${latestAssistant ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"}`}>
          <IconButton
            size="sm"
            label="Copy response"
            tooltip={`${copied ? "Copied" : "Copy"} · ${timestamp}`}
            icon={copied ? <IconCheck size={12} /> : <IconCopy size={12} />}
            disabled={!message.content.trim()}
            onClick={onCopy}
          />
          <IconButton
            size="sm"
            label="Regenerate response"
            tooltip={`Regenerate · ${timestamp}`}
            icon={<IconRefresh size={12} />}
            disabled={regenerateDisabled}
            onClick={onRegenerate}
          />
          <IconButton
            size="sm"
            label="Pin response to workspace"
            tooltip={`Pin answer · ${timestamp}`}
            icon={<IconStar size={12} />}
            disabled={pinDisabled}
            onClick={onPin}
          />
        </div>
      ) : null}
    </article>
  );
}

function failedAnswerParts(message: IntuneChatMessage, content: string) {
  const parts = message.failureParts;
  if (parts) {
    return {
      partial: message.content.slice(0, parts.partialLength),
      detail: message.error,
      notice: parts.notices.join("\n\n"),
      webFailure: parts.kind === "web-verification",
    };
  }
  // Older Chat history only has a formatted transcript and a separate error.
  const error = message.error?.trim().replace(/\r\n/g, "\n");
  content = content.replace(/\r\n/g, "\n");
  // Cache and source notices can follow the failure paragraph.
  const errorStart = error ? content.lastIndexOf(error) : -1;
  const errorEnd = error && errorStart >= 0 ? errorStart + error.length : content.length;
  const split = errorStart > 0 ? content.lastIndexOf("\n\n", errorStart) : -1;
  const partial = split >= 0 ? content.slice(0, split) : "";
  const detail = content.slice(split >= 0 ? split + 2 : 0, errorEnd);
  const trailing = content.slice(errorEnd);
  const notice = /^[ \t]*\n\n/.test(trailing) ? trailing.trimStart() : "";
  return { partial, detail, notice, webFailure: error?.startsWith("Public web research could not be verified.") };
}

function FailedAnswer({ message, content, liveModelFit }: { message: IntuneChatMessage; content: string; liveModelFit: boolean }) {
  const { partial, detail, notice, webFailure } = failedAnswerParts(message, content);
  // Model choices replace only the provider failure. A failed search is an
  // independent warning about unverified evidence.
  const showError = !liveModelFit || webFailure;
  return (
    <>
      {partial ? <AnswerBody message={message} content={partial} /> : null}
      {showError || notice ? (
        <div data-model-fit-recovery={liveModelFit ? "" : undefined}>
          {showError && (
            <div role="alert" className="whitespace-pre-wrap rounded-lg border border-[var(--color-danger)]/25 bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)] [overflow-wrap:anywhere]">
              {userFacingFailureReason(detail) ?? userFacingFailureReason(message.error) ?? (webFailure
                ? "Public web research could not be verified. Check your connection and try again."
                : "Chat could not finish this answer. Check the provider in Settings and try again.")}
            </div>
          )}
          {notice ? <AnswerBody message={message} content={notice} /> : null}
        </div>
      ) : null}
    </>
  );
}

/**
 * The line above an answer: the tenant and how old its data was. What the
 * answer used is named once, in the step summary below it. A docs answer
 * that never touched the tenant shows no tenant here; its summary says
 * "Tenant not used".
 */
function AnswerScopeDisclosure({
  tenant,
  multiTenant,
  message,
  liveModelFit = false,
}: {
  tenant?: TenantRecord;
  multiTenant: boolean;
  message: IntuneChatMessage;
  liveModelFit?: boolean;
}) {
  const notice = message.engineNotice;
  const sources = message.sources ?? [];
  const docsOnly = !multiTenant && tenantNotUsed(message);
  // Older answers stored tenant rows as sources without a tenant marker.
  const tenantUsed = usedTenantEvidence(message) || ((message.steps ?? []).length === 0 && sources.some((source) => source.rows > 0 && !source.error));
  // The stalest source bounds how current the answer can be. Showing
  // the newest refresh let a header claim "data from just now" while the
  // rows the answer used were hours old.
  const refreshedAt = tenantUsed ? oldestTimestamp(sources.flatMap((source) => source.refreshedAt ?? [])) : undefined;
  const scopeName = multiTenant ? "Multiple tenants" : tenant?.displayName ?? "Tenant";


  return (
    <>
    {message.switchedFrom && message.providerId && message.status !== "streaming" ? (
      <SwitchedProviderLine message={message} />
    ) : null}
    {message.modelFit && message.status !== "streaming" && !liveModelFit ? (
      // The reason stays with the stored answer after a reload; the choices live only with the request that failed.
      <div data-model-fit-reason="" className="mb-2.5 rounded-lg bg-[var(--color-surface)] px-3 py-2 text-sm ring-1 ring-[var(--color-border)]">
        <span className="font-medium text-[var(--color-text)]">{MODEL_FIT_COPY.title(message.modelFit, modelFitModelName(message.modelFit), "chat")}.</span>{" "}
        <span className="text-[var(--color-text-soft)] tabular-nums">{MODEL_FIT_COPY.why(message.modelFit, modelFitModelName(message.modelFit), "chat", message.status === "completed")}</span>
      </div>
    ) : null}
    {docsOnly ? null : (
      <div className="mb-2.5 flex flex-wrap items-center gap-2 text-sm text-[var(--color-text-muted)]">
        {multiTenant ? (
          <MultiTenantTile size="xs" />
        ) : tenant ? (
          <TenantTile tenantId={tenant.id} displayName={tenant.displayName} size="xs" />
        ) : null}
        <span>{scopeName}</span>
        {refreshedAt ? (
          <>
            <span aria-hidden="true" className="opacity-60">·</span>
            <span>{sources.length > 1 ? "oldest data from " : "data from "}{formatRelativeAge(refreshedAt)}</span>
          </>
        ) : null}
      </div>
    )}
    {notice ? (
      // A fallback or repair notice changes how much the answer can be
      // trusted, so it stays visible next to the answer.
      <div role="status" className="mb-2.5 rounded-lg bg-[var(--color-warning-soft)] px-3 py-2 text-sm text-[var(--color-warning)]">
        {notice}
      </div>
    ) : null}
    </>
  );
}

export function AnswerRedaction({ disclosure }: { disclosure: NonNullable<IntuneChatMessage["redaction"]> }) {
  const count = disclosure.replacements.length + (disclosure.withheld ?? 0);
  return (
    <details className="group/redaction my-3 min-w-0 max-w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-[length:calc(var(--text-answer)-1px)]">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 break-words font-medium text-[var(--color-text-soft)] [&::-webkit-details-marker]:hidden">
        <IconChevronRight size={12} aria-hidden="true" className="shrink-0 group-open/redaction:rotate-90" />
        <span>{count} {count === 1 ? "value" : "values"} replaced · View what was sent</span>
      </summary>
      <div className="mt-2 space-y-3 break-words text-[var(--color-text-muted)]">
        <p>Prompt and system text passed to the provider. The key stays on this device.</p>
        {disclosure.truncated && <p>Some calls are omitted because this answer reached the local recording limit.</p>}
        {disclosure.replacements.length > 0 && (
          <table className="w-full table-fixed text-left [overflow-wrap:anywhere]">
            <thead>
              <tr className="border-b border-[var(--color-border)]">
                <th scope="col" className="w-[36%] pb-1 pr-2 font-medium">Pseudonym</th>
                <th scope="col" className="pb-1 font-medium">Real value (on this device only)</th>
              </tr>
            </thead>
            <tbody>
              {disclosure.replacements.map(({ token, value }) => (
                <tr key={token}>
                  <td className="py-1 pr-2 align-top"><code className="rounded border border-[var(--color-border)] px-1 font-mono">{token}</code></td>
                  <td className="py-1 align-top">{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {disclosure.calls.map((call, index) => (
          <div key={index} className="space-y-1">
            {disclosure.calls.length > 1 && <h4 className="font-medium">Call {index + 1} of {disclosure.calls.length}</h4>}
            <p className="font-medium">Prompt</p>
            <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere]">{call.prompt}</pre>
            {call.system !== undefined && <>
              <p className="font-medium">System instructions</p>
              <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere]">{call.system}</pre>
            </>}
          </div>
        ))}
      </div>
    </details>
  );
}

export function ChatAnswerTable({ table }: { table: NonNullable<IntuneChatMessage["dataTables"]>[number] }) {
  const [expanded, setExpanded] = useState(false);
  const [exportError, setExportError] = useState<string>();
  const refreshedAt = formatCacheRefreshTime(table.refreshedAt, { locale: "en-GB", timeZone: "UTC" });
  const freshness = refreshedAt === "before the last write" ? refreshedAt : `${refreshedAt ?? table.refreshedAt} UTC`;
  const heading = `${table.totalCount.toLocaleString()} rows · ${table.resource} · ${table.source === "live" ? "live" : "cached"} ${freshness}`;
  const columns = useMemo(() => table.columns.map((header, index) => ({
    id: header, header, sortable: true, sortValue: ({ cells }: { cells: string[] }) => cells[index],
    render: ({ cells }: { cells: string[] }) => cells[index],
  })), [table.columns]);
  const rows = useMemo(() => table.rows.slice(0, 200).map((cells, index) => ({ cells, index })), [table.rows]);
  const exportCsv = async () => {
    setExportError(undefined);
    try {
      const api = window.openAdminOS;
      if (!api) throw new Error("File export is unavailable.");
      const scope = table.filters.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 64);
      await api.saveTextFile({
        suggestedName: `${table.resource}-${scope}-${table.totalCount}-${table.refreshedAt.slice(0, 10)}.csv`,
        content: `${[table.columns, ...table.rows].map(row => row.map(csvCell).join(",")).join("\n")}\n`,
        filters: [{ name: "CSV", extensions: ["csv"] }],
      });
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "Could not save the CSV file.");
    }
  };
  return (
    <section className="my-3 min-w-0 rounded-md border border-[var(--color-border-soft)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className="text-left text-sm hover:underline" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? "▾" : "▸"} {heading}
        </button>
        <button type="button" className="rounded border border-[var(--color-border-soft)] px-2 py-1 text-xs hover:underline" onClick={() => void exportCsv()}>
          Export CSV
        </button>
      </div>
      {table.partial ? <p className="mt-2 text-xs text-[var(--color-text-muted)]">{table.source === "live" ? "Partial results. Only the sampled events are shown." : "Partial cache. Results cover the cached rows."}</p> : null}
      {exportError ? <p role="alert" className="mt-2 text-sm">{exportError}</p> : null}
      {expanded ? (
        <>
          <p className="my-2 break-words text-xs text-[var(--color-text-muted)]">{table.filters}</p>
          {table.rows.length > rows.length ? (
            <p className="my-2 text-xs text-[var(--color-text-muted)]">Showing the first 200 of {table.totalCount.toLocaleString()} rows. Export CSV for the full list.</p>
          ) : null}
          <div className="max-h-80 overflow-auto" tabIndex={0} role="region" aria-label={heading}>
            <DataTable<{ cells: string[]; index: number }>
              columns={columns}
              rows={rows}
              rowKey={({ index }) => String(index)}
              caption={heading}
            />
          </div>
        </>
      ) : null}
    </section>
  );
}

/**
 * Which provider answered a request the admin moved off the local model
 * (mockup 36, section C). A hosted one is named with its location label.
 */
function SwitchedProviderLine({ message }: { message: IntuneChatMessage }) {
  const { state: { providers, activeProviderId, activeModelByProviderId } } = useAppState();
  const providerId = message.providerId!;
  const switchedFrom = message.switchedFrom!;
  const provider = providers.find((entry) => entry.id === providerId);
  const name = provider?.name ?? PROVIDER_TOOL_NAMES[providerId] ?? providerId;
  // Where it went is what was recorded when it was sent; a provider no longer
  // listed, or an older answer without the record, is named with its location label.
  const local = switchedFrom.toOnDevice ?? provider?.isLocal === true;
  const back = modelFitModelName({ providerId: switchedFrom.providerId, ...(switchedFrom.model ? { model: switchedFrom.model } : {}) });
  // "Chat is back on" names the model it left only while Chat still uses it; a stored answer
  // read after the admin changed the provider or model says only that it was this request.
  const activeModel = resolveProviderDefaultModel(providers.find((entry) => entry.id === activeProviderId), activeModelByProviderId).model;
  const stillOnModelLeft = switchedFrom.providerId === activeProviderId && (!switchedFrom.model || switchedFrom.model === activeModel);
  return (
    <div
      data-switched-provider=""
      className={`mb-2.5 rounded-lg px-3 py-1.5 text-sm ring-1 ${local ? "bg-[var(--color-success-soft)] ring-[var(--color-success)]/25" : "bg-[var(--color-warning-soft)] ring-[var(--color-warning)]/25"}`}
    >
      <span className="text-[var(--color-text)]">{message.status === "streaming" ? MODEL_FIT_COPY.sendingTo : message.status === "completed" ? MODEL_FIT_COPY.answeredBy : MODEL_FIT_COPY.sentTo}</span>{" "}
      <span className={local ? "text-[var(--color-success)]" : "text-[var(--color-warning)]"}>
        {local ? MODEL_FIT_COPY.answeredLocal(message.model ?? name, name) : providerDataLocation({ id: providerId, name })}
      </span>{" "}
      <span className="text-[var(--color-text-soft)]">{message.status === "streaming" || !stillOnModelLeft ? MODEL_FIT_COPY.sendingRest : MODEL_FIT_COPY.answeredRest(back)}</span>
    </div>
  );
}

/** The tenant sources and tool calls of an answer, shown when its step summary is expanded. */
function AnswerDetails({ message }: { message: IntuneChatMessage }) {
  const sources = message.sources ?? [];
  const trace = message.toolTrace ?? [];
  if (sources.length === 0 && trace.length === 0) return null;
  return (
    <div className="mb-4 border-l-2 border-[var(--color-border)] pl-3 text-sm text-[var(--color-text-soft)]">
      {sources.length > 0 ? <SourceDetails sources={sources} /> : null}
      {trace.length > 0 ? <ToolTraceDetails trace={trace} /> : null}
    </div>
  );
}

function AnswerSources({
  trace,
}: {
  trace: IntuneChatToolTraceEntry[];
}) {
  // Tenant cache sources already live behind the step summary row of the
  // answer. Repeating every cache row count under the answer makes a
  // simple response look like a diagnostics dump, so only public web
  // citations stay visible here.
  const webSources = safeWebSources(trace);
  if (webSources.length === 0) return null;
  return (
    <ol aria-label="Sources" className="mb-4 mt-1 list-none space-y-0.5 p-0 font-sans text-sm text-[var(--color-text-muted)]">
      {webSources.map((source, webIndex) => (
        <li key={source.url} className="flex min-w-0 items-center gap-2 py-0.5">
          <span className="inline-grid h-[17px] min-w-[17px] place-items-center rounded-[5px] bg-[var(--color-hover)] px-1 text-[11px] font-medium text-[var(--color-text-soft)] ring-1 ring-inset ring-[var(--color-border-soft)]">
            {webIndex + 1}
          </span>
          <a href={source.url} target="_blank" rel="noopener noreferrer" className="truncate rounded font-medium text-[var(--color-text-soft)] hover:text-[var(--color-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus)]">
            {source.title || new URL(source.url).hostname}
          </a>
          <span className="shrink-0">· web source</span>
        </li>
      ))}
    </ol>
  );
}

function SourceDetails({ sources }: { sources: IntuneChatSource[] }) {
  return (
      <div>
        <div className="mb-2 text-xs font-medium text-[var(--color-text-muted)]">Sources</div>
        <div className="grid gap-2">
          {sources.map((source, index) => (
            <div
              key={`${source.resource}-${source.source}-${index}`}
              className="rounded-md bg-[var(--color-bg)] px-3 py-2 ring-1 ring-[var(--color-border-soft)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-[var(--color-text)]">
                    {source.label}
                  </div>
                  <div className="mt-0.5 font-mono text-xs text-[var(--color-text-muted)]">
                    {source.path ?? source.resource}
                  </div>
                </div>
                <Badge tone={source.error ? "warning" : source.source === "live" ? "success" : "neutral"}>
                  {sourceCoverageLabel(source)}
                </Badge>
              </div>
              <div className="mt-2 grid gap-1.5 text-xs leading-5 text-[var(--color-text-muted)] sm:grid-cols-2">
                <SourceFact label="Rows" value={String(source.rows)} />
                <SourceFact
                  label="Freshness"
                  value={source.refreshedAt ? formatRefreshTime(source.refreshedAt) : "Not refreshed"}
                />
                <SourceFact
                  label="Pages"
                  value={source.pages ? String(source.pages) : "Unknown"}
                />
                <SourceFact
                  label="Mode"
                  value={source.source === "live" ? "Refreshed for this answer" : "Read from cache"}
                />
              </div>
              {source.select && source.select.length > 0 && (
                <div className="mt-2 text-xs leading-5 text-[var(--color-text-muted)]">
                  <span className="font-medium text-[var(--color-text-soft)]">Select</span>{" "}
                  <span className="font-mono">
                    {source.select.slice(0, 10).join(", ")}
                    {source.select.length > 10 ? `, +${source.select.length - 10} more` : ""}
                  </span>
                </div>
              )}
              {source.query && Object.keys(source.query).length > 0 && (
                <div className="mt-1 text-xs leading-5 text-[var(--color-text-muted)]">
                  <span className="font-medium text-[var(--color-text-soft)]">Query</span>{" "}
                  <span className="font-mono">{formatSourceQuery(source.query)}</span>
                </div>
              )}
              {source.error && (
                <div className="mt-2 rounded-md bg-[var(--color-warning-soft)] px-2.5 py-2 text-xs leading-5 text-[var(--color-warning)] ring-1 ring-[var(--color-warning)]/25">
                  {source.error}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
  );
}

function formatToolResultSummary(entry: IntuneChatToolTraceEntry): string {
  if (entry.tool !== "query_cache" || entry.cacheSource) return entry.resultSummary;
  // Older voice traces kept freshness inline in their summary.
  return entry.resultSummary.replace(
    /; snapshot (\d{4}-\d{2}-\d{2}T[\d:.]+Z)$/,
    (_, timestamp: string) => ` · Snapshot refreshed ${formatRefreshTime(timestamp)}`,
  );
}

function ToolTraceDetails({ trace }: { trace: IntuneChatToolTraceEntry[] }) {
  return (
    <div className="mt-2">
      <OutputPaneSection
        title="What ran"
        subtitle={`${trace.length} read-only tool call${trace.length === 1 ? "" : "s"}`}
        defaultCollapsed
        bodyClassName="p-2"
      >
        <div className="grid gap-2">
          {trace.map((entry, index) => (
            <div
              key={entry.id}
              className="rounded-md bg-[var(--color-bg)] px-3 py-2 ring-1 ring-[var(--color-border-soft)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-mono text-xs text-[var(--color-text)]">
                    {index + 1}. {entry.tool}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-[var(--color-text-muted)]">
                    {summarizeToolParams(entry.params)}
                  </div>
                </div>
                <Badge tone={entry.error ? "warning" : "success"}>
                  {entry.durationMs} ms
                </Badge>
              </div>
              <div className="mt-2 text-xs leading-5 text-[var(--color-text-muted)]">
                {formatToolResultSummary(entry)}
              </div>
              {entry.mcpSource ? (
                <div className="mt-1 text-xs leading-5 text-[var(--color-warning)]">
                  {entry.mcpSource.blocked
                    ? `MCP tool · ${entry.mcpSource.serverName} at ${entry.mcpSource.host} · blocked because the query held tenant data, nothing was sent`
                    : `MCP tool · ${entry.mcpSource.serverName} at ${entry.mcpSource.host} · third-party content, not tenant evidence`}
                </div>
              ) : null}
              {entry.error && (
                <div className="mt-2 rounded-md bg-[var(--color-warning-soft)] px-2.5 py-2 text-xs leading-5 text-[var(--color-warning)] ring-1 ring-[var(--color-warning)]/25">
                  {entry.error}
                </div>
              )}
            </div>
          ))}
        </div>
      </OutputPaneSection>
    </div>
  );
}

function summarizeToolParams(params: unknown): string {
  if (!params || typeof params !== "object") return "{}";
  const json = JSON.stringify(params);
  if (!json) return "{}";
  return json.length > 180 ? `${json.slice(0, 180)}...` : json;
}

function SourceFact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="font-medium text-[var(--color-text-soft)]">{label}</span>{" "}
      <span>{value}</span>
    </div>
  );
}

function sourceCoverageLabel(source: IntuneChatSource): string {
  if (source.error) return "Partial";
  if (source.pageLimitReached) return "Capped";
  if (source.pages && source.pages > 1) return `${source.pages} pages`;
  if (source.rows === 0) return "No rows";
  return source.source === "live" ? "Live" : "Cache";
}

function chatResourceLabel(resource: GraphCacheResourceKind): string {
  const labels: Record<GraphCacheResourceKind, string> = {
    androidManagedAppProtections: "Android app protection policies",
    assignmentFilters: "Assignment filters",
    autopilotEvents: "Autopilot events",
    conditionalAccessPolicies: "Conditional Access policies",
    configurationPolicies: "Settings catalog policies",
    detectedApps: "Detected installed apps",
    deviceCompliancePolicies: "Device compliance policies",
    deviceConfigurations: "Legacy device configuration profiles",
    deviceEnrollmentConfigurations: "Enrollment configurations",
    deviceHealthScripts: "Remediations",
    deviceManagementScripts: "Platform scripts",
    directoryAudits: "Directory audit logs",
    intuneAuditEvents: "Intune audit events",
    endpointSecurityIntents: "Endpoint security policies",
    entraDevices: "Entra devices",
    groupPolicyConfigurations: "Administrative templates",
    groups: "Groups",
    iosManagedAppProtections: "iOS app protection policies",
    managedAppPolicies: "Managed app policies",
    managedDeviceEncryptionStates: "Device encryption states",
    managedDeviceOverview: "Managed device overview",
    managedDevices: "Intune managed devices",
    mobileAppConfigurations: "App configuration policies",
    mobileApps: "Intune apps",
    roleScopeTags: "Scope tags",
    intuneRoleDefinitions: "Intune role definitions",
    intuneRoleAssignments: "Intune role assignments",
    operationApprovalPolicies: "Intune Multi Admin Approval policies",
    rbacPimEligible: "PIM eligible role schedules",
    rbacPimActive: "PIM active role schedules",
    signIns: "Sign-in logs",
    troubleshootingEvents: "Troubleshooting events",
    users: "Users",
    windowsAutopilotDevices: "Windows Autopilot devices",
    windowsAutopilotProfiles: "Windows Autopilot profiles",
    windowsFeatureUpdateProfiles: "Windows feature update policies",
    windowsQualityUpdateProfiles: "Windows quality update policies",
    namedLocations: "Named locations",
    authenticationMethodsPolicy: "Authentication methods policy",
    authorizationPolicy: "Authorization policy",
    crossTenantAccessPolicy: "Cross-tenant access policy",
    directoryRoles: "Directory roles",
    administrativeUnits: "Administrative units",
    applications: "App registrations",
    servicePrincipals: "Service principals",
    domains: "Domains",
    securityAlerts: "Defender alerts",
    securityIncidents: "Defender incidents",
    secureScores: "Secure Score history",
    secureScoreControlProfiles: "Secure Score controls",
  };
  return labels[resource];
}

function formatSourceQuery(query: Record<string, string>): string {
  return Object.entries(query)
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
}


function detectsAllTenantPrompt(prompt: string): boolean {
  return /\b(all tenants|every tenant|every connected tenant|all customers|all clients|across tenants|from every tenant)\b/i.test(prompt);
}

function shouldUseMultiTenantFlow(prompt: string, scopeMode: MultiTenantScopeMode): boolean {
  return scopeMode !== "active" || detectsAllTenantPrompt(prompt);
}

function statusLabel(status: string): string {
  return status
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function normalizeComplianceLabel(value: string): "compliant" | "non-compliant" | "unknown" {
  const normalized = value.toLowerCase().replace(/[\s_]+/g, "-");
  if (normalized === "compliant") return "compliant";
  if (normalized === "noncompliant" || normalized === "non-compliant") {
    return "non-compliant";
  }
  return "unknown";
}

function complianceTone(value: string): "success" | "danger" | "warning" {
  const normalized = normalizeComplianceLabel(value);
  if (normalized === "compliant") return "success";
  if (normalized === "non-compliant") return "danger";
  return "warning";
}

function buildDeviceCsv(job: MultiTenantChatJob): string {
  const header = [
    "tenant",
    "device",
    "compliance",
    "operating_system",
    "os_version",
    "last_sync",
    "owner",
    "source_refreshed_at",
  ];
  const rows = job.deviceRows.map((row) => [
    row.tenantName,
    row.deviceName,
    row.complianceState,
    row.operatingSystem,
    row.osVersion ?? "",
    row.lastSyncDateTime ?? "",
    row.owner ?? "",
    row.sourceRefreshedAt ?? "",
  ]);
  return `${[header, ...rows].map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}

function safeFileName(value: string): string {
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return cleaned || "intune-chat-conversation";
}

// The host matcher is the single source of agent suggestions. A second
// renderer matcher used to score the same question with different rules
// and no write-intent handling, so the two surfaces disagreed about
// which agent fit. Cards now render only what the host attached to the
// message, which also keeps them identical after a reload.
function mergeSuggestedAgents(
  matched: IntuneChatAgentSuggestion[] | undefined,
): UnifiedAgentSuggestion[] {
  const suggestions = new Map<string, UnifiedAgentSuggestion>();
  for (const suggestion of matched ?? []) {
    suggestions.set(suggestion.agentSlug, {
      slug: suggestion.agentSlug,
      name: suggestion.agentName,
      mode: suggestion.mode,
      reason: suggestion.reason,
      scopes: suggestion.scopes,
      matchedTerms: suggestion.matchedTerms,
      matchedConcepts: suggestion.matchedConcepts,
      matchedResources: suggestion.matchedResources,
    });
  }
  return [...suggestions.values()];
}

function SuggestedAgentsBlock({
  suggestions,
  showNotes,
  onRun,
  onDismiss,
}: {
  suggestions: UnifiedAgentSuggestion[];
  showNotes: boolean;
  onRun: (slug: string, dryRun?: boolean) => void;
  onDismiss: () => void;
}) {
  const [detailsSlug, setDetailsSlug] = useState<string | null>(null);
  if (suggestions.length === 0) return null;
  return (
    <div className="mb-[34px] w-full max-w-[740px] space-y-2">
      {suggestions.map((suggestion) => {
        const detailsOpen = detailsSlug === suggestion.slug;
        return (
          <div key={suggestion.slug} className="rounded-[14px] px-4 py-3 font-sans text-base text-[var(--color-text-soft)] ring-1 ring-[var(--color-border)]">
            <div className="flex flex-wrap items-center gap-4">
              <div className="min-w-0 flex-[1_1_220px] leading-5">
                <span className="font-medium text-[var(--color-text)]">{suggestion.name}</span>{" "}
                <Badge tone={suggestion.mode === "write" ? "warning" : "info"}>
                  {suggestion.mode === "write" ? "Write agent" : "Read agent"}
                </Badge>{" "}
                <span>
                  {suggestion.mode === "write"
                    ? `${suggestion.reason} Nothing changes until you review and confirm.`
                    : suggestion.reason}
                </span>
                {suggestion.scopes.length > 0 ? (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-sm text-[var(--color-text-muted)]">
                    <span>Required scopes</span>
                    {suggestion.scopes.slice(0, 3).map((scope) => <Badge key={scope}>{scope}</Badge>)}
                    {suggestion.scopes.length > 3 ? <Badge>{suggestion.scopes.length - 3} more</Badge> : null}
                  </div>
                ) : null}
              </div>
              <Button
                size="sm"
                variant="ghost"
                aria-expanded={detailsOpen}
                onClick={() => setDetailsSlug(detailsOpen ? null : suggestion.slug)}
              >
                Details
              </Button>
              {showNotes && <IncidentNotes subject={suggestion.slug} />}
              <Button
                size="sm"
                variant={suggestion.mode === "write" ? "primary" : "secondary"}
                onClick={() => onRun(suggestion.slug)}
              >
                {suggestion.mode === "write" ? "Prepare changes" : "Run agent"}
              </Button>
              {suggestion.mode === "write" ? (
                <Button size="sm" variant="secondary" onClick={() => onRun(suggestion.slug, true)}>Dry run</Button>
              ) : null}
              <IconButton
                size="sm"
                label="Dismiss suggested agent"
                tooltip="Dismiss"
                icon={<IconClose size={12} />}
                onClick={onDismiss}
              />
          </div>
            {detailsOpen ? (
              <div className="mt-3 border-t border-[var(--color-border-soft)] pt-3 text-sm leading-5 text-[var(--color-text-muted)]">
                <div className="font-medium text-[var(--color-text-soft)]">Why suggested</div>
                <div>{suggestion.reason}</div>
                {(suggestion.matchedConcepts?.length ?? 0) > 0 ? (
                  <ul className="mt-2 space-y-1 text-[var(--color-text-soft)]">
                    {suggestion.matchedConcepts?.map((concept) => (
                      <li key={concept}>{concept}</li>
                    ))}
                  </ul>
                ) : null}
                {(suggestion.matchedTerms?.length ?? 0) > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {suggestion.matchedTerms?.map((term) => <Badge key={term}>{term}</Badge>)}
                  </div>
                ) : null}
                {(suggestion.matchedResources?.length ?? 0) > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {suggestion.matchedResources?.map((resource) => (
                      <Badge key={resource}>{chatResourceLabel(resource)}</Badge>
                    ))}
                  </div>
                ) : null}
                {suggestion.scopes.length > 3 ? (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span>All required scopes</span>
                    {suggestion.scopes.map((scope) => <Badge key={scope}>{scope}</Badge>)}
                  </div>
                ) : null}
                {suggestion.mode === "write" ? (
                  <div className="mt-2 text-[var(--color-warning)]">
                    Write actions still use the normal plan and confirmation flow.
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function formatDateTime(value: string) {
  const date = new Date(value);
  if (date.getTime() === 0) return formatRefreshTime(value);
  return formatChatDateTime(date, window.openAdminOS?.chatDateTimeLocale) ?? value;
}

function formatRefreshTime(value: string) {
  // The epoch is the store's stale-since-write marker.
  if (new Date(value).getTime() === 0) return "Before the last write (stale)";
  return formatCacheRefreshTime(value, window.openAdminOS?.chatDateTimeLocale) ?? "Unknown";
}

interface ComposerAgentMatch {
  agent: AgentSummary;
  extraInstructions: string;
}

function matchComposerAgent(
  content: string,
  agents: AgentSummary[],
): ComposerAgentMatch | undefined {
  const trimmed = content.trimStart();
  const normalized = trimmed.toLocaleLowerCase();
  if (!normalized.startsWith("/")) return undefined;
  const matches = agents.flatMap((agent) =>
    [formatAgentDisplayName(agent), agent.name, agent.slug].flatMap((name) => {
      const token = `/${name.toLocaleLowerCase()}`;
      if (!normalized.startsWith(token)) return [];
      const boundary = normalized[token.length];
      if (boundary !== undefined && !/\s/u.test(boundary)) return [];
      return [{ agent, tokenLength: token.length }];
    }),
  );
  const match = matches.sort((left, right) => right.tokenLength - left.tokenLength)[0];
  if (!match) return undefined;
  return {
    agent: match.agent,
    extraInstructions: trimmed.slice(match.tokenLength).trim(),
  };
}

function suggestionLabel(prompt: string): string {
  // Keep whole words; the chip truncates visually with an ellipsis if needed.
  return prompt.replace(/[?.]$/, "");
}

function oldestTimestamp(values: string[]): string | undefined {
  return values.reduce<string | undefined>((oldest, value) => {
    const time = Date.parse(value);
    if (!Number.isFinite(time)) return oldest;
    if (!oldest || time < Date.parse(oldest)) return value;
    return oldest;
  }, undefined);
}


function formatRelativeAge(value: string): string {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return value;
  if (time === 0) return "before the last write";
  const seconds = Math.max(0, Math.round((Date.now() - time) / 1000));
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function safeWebSources(trace: IntuneChatToolTraceEntry[]) {
  return [
    ...new Map(
      trace
        .flatMap((entry) => entry.webSources ?? [])
        .filter((source) => {
          try {
            const url = new URL(source.url);
            return url.protocol === "https:" && !url.username && !url.password;
          } catch {
            return false;
          }
        })
        .map((source) => [source.url, source]),
    ).values(),
  ];
}

function scrollLatestUserNearTop(
  scrollRoot: HTMLElement | null,
  messages: IntuneChatMessage[],
  targetId?: string | null,
): boolean {
  if (!scrollRoot) return false;
  const latestUser = (targetId && messages.find(message => message.id === targetId)) || [...messages].reverse().find((message) => message.role === "user");
  const element = latestUser
    ? [...scrollRoot.querySelectorAll<HTMLElement>("[data-message-id]")].find(
        (candidate) => candidate.dataset.messageId === latestUser.id,
      )
    : undefined;
  if (targetId && element) {
    element.focus({ preventScroll: true });
    element.scrollIntoView?.({ block: "start", behavior: "instant" });
    return scrollRoot.scrollHeight - scrollRoot.scrollTop - scrollRoot.clientHeight >= 56;
  }
  const top = Math.max(0, (element?.offsetTop ?? scrollRoot.scrollHeight) - 18);
  if (typeof scrollRoot.scrollTo === "function") scrollRoot.scrollTo({ top, behavior: "auto" });
  else scrollRoot.scrollTop = top;
  return scrollRoot.scrollHeight - scrollRoot.scrollTop - scrollRoot.clientHeight >= 56;
}

/**
 * The composer's hosted sentence. Hosted voice names its own destination,
 * keeps a local chat model local and still names a hosted chat model;
 * without an organization no tenant data is sent; references stay named.
 */
export function hostedComposerSentence(
  boundary: DataBoundary,
  provider: Pick<ProviderSummary, "id" | "name" | "isLocal" | "remoteMachines" | "machinePoolSelected"> | undefined,
  hasOrganization: boolean,
): string {
  const toolNote = boundary.kind !== "none" && boundary.toolHostsNote ? ` ${boundary.toolHostsNote}` : "";
  if (boundary.kind === "hosted" && boundary.isVoiceHosted) {
    const paired = provider?.id === "machines";
    const chat = paired ? ` ${pairedInferenceCopy(provider)}`
      : provider && !provider.isLocal ? ` ${promptsGoTo(provider, hasOrganization)} while this model is selected.` : "";
    return `${novaVoiceSentence(hasOrganization, provider?.isLocal && !paired ? provider.name : undefined)}${chat}${toolNote}`;
  }
  return hasOrganization
    ? `${provider ? promptsGoTo(provider, true) : "Prompts and tenant data go to the selected provider"} while this model is selected.${toolNote}`
    : `${provider ? promptsGoTo(provider) : "Prompts go to the selected provider"} while this model is selected. No organization is active, so no tenant data is included.${toolNote}`;
}
