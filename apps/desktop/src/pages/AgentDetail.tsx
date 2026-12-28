import { calendarLabel } from "../shared/calendar";
import { agentSettingError, isPortableSkill, isRemoteBackedModel, providerForModel, settingValues, type AgentSettingsPrecheck } from "@openadminos/agent-sdk";
import { newChatRequestId } from "../shared/chat-runs";
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { ServiceMark } from "../components/ServiceMark";
import { ProviderLogo } from "../components/ProviderLogo";
import { Select } from "../components/Select";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { Card } from "../components/Card";
import { CheckForUpdatesButton } from "../components/CheckForUpdatesButton";
import { Pill } from "../components/Pill";
import { AgentScheduleCard } from "../components/AgentScheduleCard";
import { InvalidAgentNotice } from "../components/InvalidAgentNotice";
import { AGENT_COPY, COMMON_COPY, PROVIDER_TOOL_NAMES, modelTrustNote, pairedInferenceCopy, promptsGoTo, providerDataLocation, providerDataLocationDetail } from "../copy";
import { MODEL_FIT_COPY } from "../copy/model-fit";
import { modelFitModelName } from "../components/ModelFitNotice";
import { hostedModelFitModel, isListedHostedModel, isPlaceholderModel, onDeviceRerunProvider } from "../shared/model-fit";
import {
  DeclaredGraphOperations,
  ManifestPreview,
  ManifestSections,
} from "../components/ManifestPreview";
import { stripMarkdownToPlainText } from "../components/MarkdownPreview";
import { Modal, ModalHeader } from "../components/Modal";
import { AgentSettingsSummary } from "../components/AgentSettingsSummary";
import { ConfigureAgentModal } from "../components/ConfigureAgentModal";
import { RunWithMenu } from "../components/RunWithMenu";
import {
  PortableSkillModal,
  SkillIsolation,
  SkillModelPicker,
  SkillQuestion,
  STALE_QUESTION,
  skillModelOptions,
  useSkillStatus,
  validSkillQuestion,
  type SkillReview,
} from "../components/PortableSkill";
import { useToast } from "../components/Toast";
import {
  ServiceAccessDialog,
  ServiceChips,
  ServiceNotConnectedNotice,
  agentConsentNote,
} from "../components/ServiceAccess";
import { NewAgentModal } from "../components/NewAgentModal";
import { CommunityShareModal } from "../components/CommunityShareModal";
import {
  IconBadgeCheck,
  IconChevronDown,
  IconClock,
  IconConnectors,
  IconShare,
} from "../components/icons";
import {
  Badge,
  Button,
  Drawer,
  IconButton,
  KeyValue,
  Menu,
  Section,
  Skeleton,
} from "../components/ui";
import { useAppState } from "../state";
import { agentNeeds, partShortLabel } from "../shared/agent-needs";
import { manualRunReportDestinations } from "../shared/delivery-destinations";
import { AgentNeedChips } from "../components/AgentNeedChips";
import type { PendingIntent } from "../setup/pending-intent";
import { useSetupFlow } from "../setup/SetupFlowContext";
import { isProviderImplemented } from "../shared/providers";
import { extractWhatsAppRecipientInput } from "../shared/whatsappTarget";
import {
  activeOrganizationOf,
  hardenerReadScopes,
  partIdsFor,
  organizationForTenant,
  formatServiceList,
  resolveOrganizations,
  serviceById,
  serviceForScope,
  servicePartById,
  partForScope,
  normalizeGraphScopeName,
  resolveProviderDefaultModel,
  agentServiceIds,
  serviceStatus,
  availableScopeSet,
  missingPartsForScopes,
  missingServicesForAgent,
  partLabel,
  uncoveredScopesCopy,
  unmappedScopesCopy,
  type ServiceId,
  type StartRunOptions,
  resolveRunModel,
  type AgentManifestPreview,
  type AgentSummary,
  type AgentDiscordDelivery,
  type AgentOutlookDelivery,
  type AgentSignalDelivery,
  type AgentSlackDelivery,
  type AgentTeamsDelivery,
  type AgentWhatsAppWebDelivery,
  type AgentUpdateReview,
  type ConnectorChannelRef,
  type ConnectorSummary,
  type ConnectorTeamRef,
  type ModelFitIssue,
  type ProviderId,
  type ProviderSummary,
  type RequestedScope,
  type RegistryAgentSummary,
  type RunRecord,
  type TenantRecord,
  type WhatsAppWebGroupRef,
  type WhatsAppWebRecipientType,
  providerModelLabel,
} from "../shared/openAdminOS";

const RunProviderSettings = lazy(() => import("./Settings").then(module => ({ default: module.RunProviderSettings })));

type RunChoice = RerunChoice & { runForRealOfRunId?: string; retryOfRunId?: string; rbacAuditRunId?: string };
type PendingRun = RunChoice & {
  chatRequestId?: string;
  undoReviewId?: string;
  slug: string;
  organizationId: string | null;
  settings: Record<string, unknown> | null;
  expectedProviderDestination?: string;
  destinationFailed?: true;
  startRefused?: true;
  skillModelState?: "stale" | "unselected";
};

function manifestLoadErrorCopy(error: string, recovery: string): string {
  const reason = error.trim();
  const sentence = /[.?]$/.test(reason) ? reason : `${reason}.`;
  return `The manifest could not be loaded: ${sentence} ${recovery}`;
}

function scrollAgentSection(targetId: string) {
  const target = document.getElementById(targetId);
  const scrollRoot = target?.closest<HTMLElement>("[data-drawer-scroll-root]");
  if (!(target instanceof HTMLElement) || !scrollRoot) return;
  const rootRect = scrollRoot.getBoundingClientRect();
  const targetRect = target.getBoundingClientRect();
  const top = Math.max(
    0,
    scrollRoot.scrollTop + targetRect.top - rootRect.top - 12,
  );
  if (typeof scrollRoot.scrollTo === "function") {
    scrollRoot.scrollTo({ top, behavior: "auto" });
  } else {
    scrollRoot.scrollTop = top;
  }
}

export default function AgentDetail({
  startRunOnOpen = false,
  guidedRun,
}: {
  startRunOnOpen?: boolean;
  guidedRun?: {
    slug: string;
    onClose: () => void;
    onFinishLater: () => void;
    onStarted: (run: RunRecord) => void;
  };
}) {
  const params = useParams();
  const slug = guidedRun?.slug ?? params.slug;
  const skillSlug = slug && isPortableSkill(slug) ? slug : undefined;
  const [skillOpen, setSkillOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { openSetupForParts } = useSetupFlow();
  const {
    state,
    loading: appStateLoading,
    registryAgents,
    installAgent,
    startRun,
    refresh,
    setActiveOrganization,
    updateAgentSettings,
    uninstallAgent,
    getAgentUpdateReview,
    updateAgent,
    updateAgentSchedule,
    updateAgentTeamsDelivery,
    updateAgentWhatsAppWebDelivery,
    updateAgentOutlookDelivery,
    updateAgentSlackDelivery,
    updateAgentDiscordDelivery,
    updateAgentSignalDelivery,
    exportAgentDraftBundle,
  } = useAppState();
  const toast = useToast();
  const agent = state.installedAgents.find((a) => a.slug === slug);
  const registryAgent = registryAgents.find((candidate) => candidate.slug === slug);
  const recentRuns = state.runs
    .filter((run) => run.agentSlug === slug)
    .sort((left, right) => Date.parse(right.queuedAt) - Date.parse(left.queuedAt))
    .slice(0, 5);
  const [preview, setPreview] = useState<AgentManifestPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(true);
  const [configureOpen, setConfigureOpen] = useState(false);
  const [hardeningStep, setHardeningStep] = useState<string>();
  const [configureField, setConfigureField] = useState<string>();
  const updateRetry = useRef<RerunChoice | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editInvalidOpen, setEditInvalidOpen] = useState(false);
  const invalidEntry = agent?.manifestError
    ? state.invalidAgents?.find((entry) => entry.registryPath === agent.registryPath)
    : undefined;
  const editableInvalid =
    invalidEntry?.source === "user" && invalidEntry.sourceText !== undefined ? invalidEntry : undefined;
  const [communityShareOpen, setCommunityShareOpen] = useState(false);
  const [manifestOpen, setManifestOpen] = useState(false);
  const [hubInstallConfirm, setHubInstallConfirm] = useState(false);
  const [hubInstalling, setHubInstalling] = useState(false);
  const [installedFromReview, setInstalledFromReview] = useState<string>();
  const [updateReview, setUpdateReview] = useState<AgentUpdateReview | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [confirmHosted, setConfirmHosted] = useState(false);
  const [reviewedPermissions, setReviewedPermissions] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [uninstallOpen, setUninstallOpen] = useState(false);
  const [uninstalling, setUninstalling] = useState(false);
  const [requestedScopes, setRequestedScopes] = useState<RequestedScope[]>([]);
  const organizationId = activeOrganizationOf(state)?.id ?? null;
  const [pendingRun, setPendingRun] = useState<PendingRun | null>(null);
  const pendingRunChoice = pendingRun && pendingRun.slug === slug && pendingRun.organizationId === organizationId ? pendingRun : null;
  const reviewOpener = useRef<HTMLElement | null>(null);
  const [choosingOrganization, setChoosingOrganization] = useState(false);
  const [connectingOrganization, setConnectingOrganization] = useState(false);
  const [providerFix, setProviderFix] = useState<{ blockedProviderId?: ProviderId } | null>(null);
  const [accessFix, setAccessFix] = useState<{ serviceIds: ServiceId[]; partIds: string[] } | null>(null);
  useEffect(() => {
    if (!pendingRun || pendingRunChoice) return;
    if (pendingRun.organizationId !== organizationId) {
      toast.info("The organization changed. Open the run review again.");
    }
    setPendingRun(null);
    setRunError(null);
    setProviderFix(null);
    setAccessFix(null);
    setConfirmHosted(false);
    setReviewedPermissions(false);
    setChoosingOrganization(false);
    setConnectingOrganization(false);
    setConfigureOpen(false);
    setConfigureField(undefined);
  }, [organizationId, pendingRun, pendingRunChoice, toast]);
  const consumedStartRunOnOpen = useRef<string | undefined>(undefined);
  const resumedIntentRef = useRef<string | null>(null);
  const clearingResumedIntent = useRef<string | null>(null);
  const pendingDeliverySaves = useRef(new Set<Promise<void>>());
  const [pendingDeliverySaveCount, setPendingDeliverySaveCount] = useState(0);
  const activeTenant = state.activeTenantId
    ? state.tenants.find((tenant) => tenant.id === state.activeTenantId)
    : undefined;
  const licenseMissing = agent
    ? hasLicenseShortfall(agent.requiresEntraTier, activeTenant?.entraTier)
    : false;
  const missingAgentServices =
    agent && activeTenant ? missingServicesForAgent(activeTenant, agentServiceIds(agent)) : [];
  const pendingTenant = pendingRunChoice?.tenantId
    ? state.tenants.find((tenant) => tenant.id === pendingRunChoice.tenantId)
    : activeTenant;
  const organizationInactive = Boolean(pendingRunChoice?.tenantId && pendingRunChoice.tenantId !== state.activeTenantId);
  const pendingProviderId = pendingRunChoice?.providerId ?? state.activeProviderId;
  const pendingEndpoint = state.providers.find(
    (provider) => provider.id === pendingProviderId,
  );
  // A model fit rerun on a hosted provider with no model named (a provider picked in setup) uses the
  // model Chat and the run page would offer for it, so the review, the choices and the host agree.
  const pendingFitLike = Boolean(pendingRunChoice?.modelFit || pendingRunChoice?.safeguards);
  // A model the choice named is the one the review shows, even when its provider no longer lists it
  // (the review then says so and Start stays disabled), never a fallback this run would not use.
  const onDeviceRerun = pendingFitLike && (pendingRunChoice?.safeguards?.onDevice === true || pendingEndpoint?.isLocal === true);
  const onDeviceProvider = onDeviceRerun && pendingEndpoint ? onDeviceRerunProvider(pendingEndpoint) : undefined;
  const pendingModel =
    pendingRunChoice?.skillModelState
      ? undefined
      : (pendingFitLike || skillSlug) && pendingRunChoice?.model
      ? pendingRunChoice.model
      : pendingFitLike && pendingEndpoint && !onDeviceRerun
      ? hostedModelFitModel(pendingEndpoint, state.activeModelByProviderId)
      : resolveRunModel({
          provider: onDeviceProvider ?? pendingEndpoint,
          activeModelByProviderId: state.activeModelByProviderId,
          preferredModel: agent?.preferredModel,
          explicitModel: pendingRunChoice?.model,
        }).model;
  const pendingProvider = providerForModel(pendingEndpoint, pendingModel);
  const onDeviceModelMissing = onDeviceRerun && (
    !pendingModel || !onDeviceProvider?.models.includes(pendingModel)
  );

  const handleUninstallAgent = async () => {
    if (!agent || uninstalling) return;
    setUninstalling(true);
    try {
      await uninstallAgent(agent.slug);
      toast.success(`${agent.name} uninstalled.`);
      setUninstallOpen(false);
      navigate("/agents");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setUninstalling(false);
    }
  };

  const skillModels = skillSlug && pendingRunChoice?.skillModelState !== "stale" ? skillModelOptions(state) : [];
  const providerReady = isRunProviderReady(pendingProvider) && (!skillSlug ||
    skillModels.some(item => item.providerId === pendingProviderId && item.model === pendingModel));
  const blockedProvider = state.providers.find(provider => provider.id === providerFix?.blockedProviderId);
  useEffect(() => {
    if (isRunProviderReady(blockedProvider)) setProviderFix(null);
  }, [blockedProvider]);

  const applyProviderSelection = (providerId: ProviderId, model?: string | null) => {
    if (pendingRunChoice?.skillModelState && !skillModels.some(item => item.providerId === providerId && item.model === model)) return;
    if (skillSlug) setRunError(null);
    setPendingRun(current => current && !current.runForRealOfRunId ? {
      ...current,
      providerId,
      model: model ?? undefined,
      skillModelState: undefined,
      expectedProviderDestination: undefined,
      destinationFailed: undefined,
    } : current);
  };

  const refreshReviewedProviders = async () => {
    await refresh({ rethrow: true });
    setPendingRun(current => current?.skillModelState === "stale" ? { ...current, skillModelState: "unselected" } : current);
  };

  const queueRunPreflight = useCallback((choice: RunChoice = {}) => {
    if (!agent || (guidedRun && agent.mode !== "read")) return;
    const parentId = choice.undoRunId ?? choice.runForRealOfRunId;
    const linked = choice.source || choice.chatParentRunId || (parentId &&
      state.chatRunLinks?.some(link => link.runId === parentId && link.tenantId === state.activeTenantId));
    const undoFromRuns = !linked && choice.undoRunId && state.runs.some(run =>
      run.id === choice.undoRunId && run.tenantId === state.activeTenantId && run.chatSource);
    const reviewed: PendingRun = {
      ...choice,
      ...(isPortableSkill(agent.slug) ? { skillQuestion: choice.skillQuestion ?? STALE_QUESTION } : {}),
      ...(agent.slug === "intune-rbac-hardener" && searchParams.get("audit") && !parentId
        ? { rbacAuditRunId: searchParams.get("audit")! } : {}),
      chatRequestId: linked ? newChatRequestId() : undefined,
      undoReviewId: undoFromRuns ? newChatRequestId() : undefined,
      slug: agent.slug,
      organizationId,
      settings: state.runs.find(run => run.id === choice.runForRealOfRunId)?.inputSettings ?? agent.settings ?? null,
    };
    reviewOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setRunError(null);
    setPendingRun(reviewed);
  }, [agent, guidedRun, organizationId, state.runs, state.chatRunLinks, state.activeTenantId, searchParams]);

  useEffect(() => {
    const reviewed = pendingRunChoice;
    if (!pendingFitLike || !reviewed || reviewed.expectedProviderDestination || reviewed.destinationFailed) return;
    const read = window.openAdminOS?.getProviderDestination?.(pendingProviderId);
    void (read ?? Promise.reject(new Error("unavailable")))
      .then(destination => setPendingRun(current => current === reviewed ? { ...reviewed, expectedProviderDestination: destination } : current))
      .catch(() => setPendingRun(current => current === reviewed ? { ...reviewed, destinationFailed: true } : current));
  }, [pendingFitLike, pendingProviderId, pendingRunChoice]);

  const trackDeliverySave = (save: Promise<void>): Promise<void> => {
    const tracked = save.finally(() => {
      pendingDeliverySaves.current.delete(tracked);
      setPendingDeliverySaveCount(pendingDeliverySaves.current.size);
    });
    pendingDeliverySaves.current.add(tracked);
    setPendingDeliverySaveCount(pendingDeliverySaves.current.size);
    return tracked;
  };

  const waitForDeliverySaves = async () => {
    while (pendingDeliverySaves.current.size > 0) {
      await Promise.allSettled([...pendingDeliverySaves.current]);
    }
  };

  useEffect(() => {
    if (!startRunOnOpen || consumedStartRunOnOpen.current === location.key || !agent) return;
    consumedStartRunOnOpen.current = location.key;
    if (guidedRun) {
      queueRunPreflight();
      return;
    }
    if (clearingResumedIntent.current === location.pathname && !location.state) {
      clearingResumedIntent.current = null;
      return;
    }
    // A run resumed from setup opens its own review below; an empty review here
    // could open setup again with an ordinary provider picker.
    const resumed = (location.state as { resumePendingIntent?: PendingIntent } | null)?.resumePendingIntent;
    if (resumed?.kind === "agent-run" && resumed.slug === agent.slug) return;
    // Run again passes the original run's provider and model.
    const runChoice = (location.state as { runChoice?: RerunChoice } | null)?.runChoice;
    queueRunPreflight(runChoice);
  }, [agent, guidedRun, location.key, location.pathname, location.state, queueRunPreflight, startRunOnOpen]);

  useEffect(() => {
    if (guidedRun) return;
    const routeState = location.state as { resumePendingIntent?: PendingIntent } | null;
    const resumed = routeState?.resumePendingIntent;
    if (
      resumed?.kind !== "agent-run" ||
      resumed.slug !== agent?.slug ||
      resumedIntentRef.current === resumed.createdAt
    ) {
      return;
    }
    resumedIntentRef.current = resumed.createdAt;
    clearingResumedIntent.current = startRunOnOpen ? location.pathname : null;
    navigate(location.pathname, { replace: true, state: null });
    const restoredTenantId = resumed.tenantId
      ? resumed.source || resumed.chatParentRunId || resumed.undoRunId || state.tenants.some(tenant => tenant.id === resumed.tenantId)
        ? resumed.tenantId
        : state.activeTenantId
      : undefined;
    if (resumed.tenantId && restoredTenantId !== resumed.tenantId && activeTenant) {
      toast.info(`The original tenant is no longer connected. Review this run against ${activeTenant.displayName}.`);
    }
    queueRunPreflight({
      ...(resumed.source ? { source: resumed.source } : {}),
      ...(resumed.chatParentRunId ? { chatParentRunId: resumed.chatParentRunId } : {}),
      ...(resumed.dryRun ? { dryRun: true } : {}),
      ...(resumed.runForRealOfRunId ? { runForRealOfRunId: resumed.runForRealOfRunId } : {}),
      ...(restoredTenantId ? { tenantId: restoredTenantId } : {}),
      ...(resumed.providerId ? { providerId: resumed.providerId } : {}),
      ...(resumed.model ? { model: resumed.model } : {}),
      ...(resumed.retryOfRunId ? { retryOfRunId: resumed.retryOfRunId } : {}),
      ...(resumed.undoRunId ? { undoRunId: resumed.undoRunId } : {}),
      ...(resumed.modelFit ? { modelFit: resumed.modelFit } : {}),
      ...(resumed.safeguards ? { safeguards: resumed.safeguards } : {}),
    });
  }, [
    activeTenant, agent, guidedRun, location.pathname, location.state, navigate, queueRunPreflight,
    startRunOnOpen, state.activeTenantId, state.tenants, toast,
  ]);

  const reviewAndApplyUpdate = async () => {
    if (!agent) return;
    setUpdating(true);
    try {
      const review = await getAgentUpdateReview(agent.slug);
      if (review.requiresConfirmation) {
        setUpdateReview(review);
        return;
      }
      await updateAgent(agent.slug);
      toast.success(`${agent.name} updated.`);
      if (updateRetry.current) queueRunPreflight(updateRetry.current);
      updateRetry.current = null;
    } catch (error) {
      updateRetry.current = null;
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setUpdating(false);
    }
  };

  const applyReviewedUpdate = async () => {
    if (!agent) return;
    setUpdating(true);
    try {
      await updateAgent(agent.slug, { confirmTrustChanges: true });
      setUpdateReview(null);
      toast.success(`${agent.name} updated.`);
      if (updateRetry.current) queueRunPreflight(updateRetry.current);
      updateRetry.current = null;
    } catch (error) {
      updateRetry.current = null;
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setUpdating(false);
    }
  };

  const dismissUpdateReview = () => {
    if (updating) return;
    setUpdateReview(null);
    updateRetry.current = null;
  };

  const startingRunRef = useRef(false);
  const [startingRun, setStartingRun] = useState(false);
  const handleStartRun = async () => {
    const choice = pendingRunChoice;
    if (!agent || !choice || onDeviceModelMissing || (guidedRun && agent.mode !== "read")) return;
    const skillQuestion = choice.skillQuestion ?? "";
    if (skillSlug && (!providerReady || !validSkillQuestion(skillQuestion))) return;
    // One start per click: a second activation while admission is pending (a double click, a slow
    // provider check) does nothing, so one review never queues two runs.
    if (startingRunRef.current) return;
    startingRunRef.current = true;
    setStartingRun(true);
    setConfirmHosted(false);
    const fitLike = Boolean(choice?.modelFit || choice?.safeguards);
    setRunError(null);
    try {
      await waitForDeliverySaves();
      const pinTenant = pendingTenant ? { tenantId: pendingTenant.id } : { expectNoTenant: true as const };
      const reviewedOllama = !fitLike && pendingEndpoint?.id === "ollama" && pendingModel &&
        (pendingEndpoint.isLocal || isRemoteBackedModel(pendingEndpoint, pendingModel))
        ? { providerId: pendingEndpoint.id, model: pendingModel, expectedOllamaCloud: isRemoteBackedModel(pendingEndpoint, pendingModel) }
        : undefined;
      const options: StartRunOptions = {
        ...(choice.dryRun ? { dryRun: true } : {}),
        ...(choice.runForRealOfRunId ? { runForRealOfRunId: choice.runForRealOfRunId } : {}),
        ...(choice.retryOfRunId ? { retryOfRunId: choice.retryOfRunId } : {}),
        ...(choice.undoRunId ? { undoRunId: choice.undoRunId } : {}),
        ...(choice.undoReviewId ? { undoReviewId: choice.undoReviewId } : {}),
        ...(choice.rbacAuditRunId ? { rbacAuditRunId: choice.rbacAuditRunId } : {}),
        ...pinTenant,
        ...(choice.source ? { source: choice.source } : {}),
        ...(onDeviceRerun || skillSlug ? { requireOnDeviceModel: true } : {}),
        ...(skillSlug ? { skillQuestion: skillQuestion.trim() } : {}),
        ...(choice.chatRequestId ? { chatRequestId: choice.chatRequestId } : {}),
        ...(choice.chatParentRunId ? { chatParentRunId: choice.chatParentRunId } : {}),
        ...(fitLike ? { bindProviderEndpoint: true, expectedProviderDestination: choice.expectedProviderDestination } : {}),
        providerId: pendingProviderId,
        ...(pendingModel ? { model: pendingModel } : {}),
        ...reviewedOllama,
      };
      const run = await startRun(agent.slug, options);
      setPendingRun(null);
      if (guidedRun) guidedRun.onStarted(run);
      else navigate(`/runs/${run.id}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setRunError(message);
      // The host may have found that a local alias moved to the cloud. Hide the old
      // catalog immediately and require an explicit choice after checking it again.
      if (skillSlug) {
        setPendingRun(current => current === choice ? { ...current, model: undefined, skillModelState: "stale" } : current);
        try {
          const api = window.openAdminOS;
          if (!api?.recheckProvider) throw new Error("Provider checks are unavailable.");
          await api.recheckProvider(pendingProviderId);
          await refreshReviewedProviders();
        } catch (recheckError) {
          const detail = recheckError instanceof Error ? recheckError.message : String(recheckError);
          setRunError(`${message} ${detail} Refresh providers in provider settings, then choose an on-device model.`);
        }
      }
      // A refused model fit start is not retried from this review: where the provider is reached may
      // have changed to a place this review does not show. A fresh review reads it again.
      if (fitLike) setPendingRun((current) => (current === choice ? { ...current, startRefused: true } : current));
    } finally {
      startingRunRef.current = false;
      setStartingRun(false);
    }
  };

  const manifestError = agent?.manifestError;
  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    setPreviewLoading(true);
    setPreviewError(null);
    const api = window.openAdminOS;
    // Wait for the installed agents, because an invalid manifest has its
    // own notice and loading it again would only repeat the same error.
    if (appStateLoading) return;
    if (!api || manifestError || isPortableSkill(slug)) {
      setPreview(null);
      setPreviewLoading(false);
      return;
    }
    api
      .getAgentManifest(slug)
      .then((result) => {
        if (cancelled) return;
        setPreview(result ?? null);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setPreviewError(error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug, agent?.version, registryAgent?.version, manifestError, appStateLoading]);

  useEffect(() => {
    window.openAdminOS
      ?.getRequestedScopes()
      .then(setRequestedScopes)
      .catch(() => setRequestedScopes([]));
  }, []);

  const fromMarketplace = searchParams.get("from") === "marketplace" || searchParams.get("source") === "hub";
  const closeDrawer = () => {
    // Listings opened from the Marketplace return there.
    if (fromMarketplace) {
      navigate("/marketplace?kind=agents");
      return;
    }
    const next = new URLSearchParams(searchParams);
    next.delete("action");
    next.delete("step");
    next.delete("audit");
    next.delete("field");
    next.delete("install");
    next.delete("add");
    navigate({
      pathname: "/agents",
      search: next.toString() ? `?${next.toString()}` : "",
    });
  };

  const clearAction = useCallback(() => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.delete("action");
    next.delete("step");
    next.delete("field");
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  useEffect(() => {
    const action = searchParams.get("action");
    if (!slug) return;
    if (!agent) {
      if (action === "install") setHubInstallConfirm(true);
      return;
    }
    if (isPortableSkill(slug) && action !== "uninstall") return;
    if (action === "configure") {
      if (!preview) return;
      setHardeningStep(slug === "intune-rbac-hardener" ? searchParams.get("step") ?? undefined : undefined);
      setConfigureField(searchParams.get("field") ?? undefined);
      setConfigureOpen(true);
      clearAction();
    } else if (action === "update-retry" && agent.updateAvailable && !updateRequiresNewerApp(agent)) {
      updateRetry.current = (location.state as { runChoice?: RerunChoice } | null)?.runChoice ?? {};
      clearAction();
      void reviewAndApplyUpdate();
    } else if (action === "uninstall") {
      setUninstallOpen(true);
      clearAction();
    } else if (action === "manifest") {
      setManifestOpen(true);
      clearAction();
    } else if (action === "schedule") {
      window.requestAnimationFrame(() => {
        scrollAgentSection("agent-schedule");
      });
      clearAction();
    } else if (action === "share" && preview) {
      if (preview.isUserAuthored) {
        setCommunityShareOpen(true);
      } else {
        void window.openAdminOS?.openExternal(
          `https://github.com/OpenAdminOS/OpenAdminOS/tree/main/agents/${agent.slug}`,
        );
      }
      clearAction();
    }
    // Route actions run only while their query parameter is present.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent, clearAction, preview, searchParams, slug]);

  if (!slug) return null;

  if (!agent) {
    return registryAgent ? (
      <HubAgentDrawer
        agent={registryAgent}
        preview={preview}
        previewLoading={previewLoading}
        previewError={previewError}
        installConfirm={hubInstallConfirm}
        installing={hubInstalling}
        onClose={closeDrawer}
        onRequestInstall={() => setHubInstallConfirm(true)}
        onCancelInstall={() => setHubInstallConfirm(false)}
        onInstall={() => {
          setHubInstalling(true);
          void installAgent(registryAgent.registryId)
            .then(() => {
              toast.success(`${registryAgent.name} installed.`);
              setInstalledFromReview(slug);
              setHubInstallConfirm(false);
            })
            .catch((caught) => {
              toast.error(caught instanceof Error ? caught.message : String(caught));
            })
            .finally(() => setHubInstalling(false));
        }}
        onViewManifest={() => setManifestOpen(true)}
        manifestOpen={manifestOpen}
        onCloseManifest={() => setManifestOpen(false)}
        tenantTier={activeTenant?.entraTier}
        activeTenant={activeTenant}
      />
    ) : (
      <Drawer open title="Agent not found" onClose={closeDrawer}>
        <div className="space-y-4 p-5 text-sm text-[var(--color-text-muted)]">
          <p>This agent is unavailable in your library and the Marketplace.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => navigate("/agents")}>Back to agents</Button>
            {fromMarketplace ? (
              <Button onClick={() => navigate("/marketplace?kind=agents")}>Browse agents</Button>
            ) : null}
          </div>
        </div>
      </Drawer>
    );
  }

  const settings = preview?.manifest.definition.settings;
  const selectedSteps = settingValues(agent.settings?.steps);
  const originalSteps = selectedSteps.length ? selectedSteps : settingValues(settings?.find(setting => setting.id === "steps")?.default);
  const organizations = resolveOrganizations(state);
  const needs = agentNeeds(agent, activeTenant, organizations.length > 0);
  const reviewedAgent = pendingRunChoice?.dryRun && agent.slug === "intune-rbac-hardener"
    ? { ...agent, scopes: hardenerReadScopes(preview?.manifest) } : agent;
  const reviewAfterInstall = installedFromReview === slug;
  const rebindReviewOrganization = (nextOrganizationId: string | null, tenantId?: string) => {
    setPendingRun(current => current && current.slug === slug && current.organizationId === organizationId &&
      (!current.tenantId || current.tenantId === tenantId)
      ? { ...current, organizationId: nextOrganizationId }
      : current);
  };
  const fixServiceAccess = () => {
    if (guidedRun) setReviewedPermissions(true);
    const serviceIds = agentServiceIds(agent);
    const granted = pendingTenant ? availableScopeSet(pendingTenant) : new Set<string>();
    const parts = missingPartsForScopes(reviewedAgent.scopes, granted, serviceIds);
    const unconnected = serviceIds.filter(id => !pendingTenant || serviceStatus(pendingTenant, id) === "missing");
    const partIds = [
      ...parts.map(part => part.id),
      ...partIdsFor(unconnected.filter(id => !parts.some(part => part.service === id))),
    ];
    if (pendingTenant) {
      setAccessFix({ serviceIds: [...new Set([...unconnected, ...parts.map(part => part.service)])], partIds });
    } else {
      setConnectingOrganization(true);
      openSetupForParts(partIds, {
        onConnected: (tenant, connectedOrganizationId) => {
          rebindReviewOrganization(connectedOrganizationId, tenant.id);
          setConnectingOrganization(false);
        },
        onClose: () => setConnectingOrganization(false),
      });
    }
  };
  return (
    <>
      {!guidedRun && <>
      <Drawer
        open
        title={agent.name}
        onClose={closeDrawer}
        widthClassName={agent.mode === "write" ? "w-full sm:w-[clamp(520px,45vw,560px)]" : undefined}
        actions={
          <>
            {skillSlug ? (
              <Button variant="primary" size="sm" disabled={Boolean(agent.manifestError)} onClick={() => queueRunPreflight()}>
                Review run
              </Button>
            ) : <RunWithMenu
              label={agent.mode === "write" ? "Prepare changes" : reviewAfterInstall ? "Review and run" : needs.action.kind === "run" ? "Start run" : needs.action.label}
              providers={state.providers}
              activeProviderId={state.activeProviderId}
              activeModelByProviderId={state.activeModelByProviderId}
              disabled={agent.compatibility?.supported === false || Boolean(agent.manifestError)}
              onRun={(choice) => {
                setInstalledFromReview(undefined);
                queueRunPreflight(choice);
              }}
            />}
            {agent.mode === "write" ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={agent.compatibility?.supported === false || Boolean(agent.manifestError)}
                onClick={() => {
                  setInstalledFromReview(undefined);
                  queueRunPreflight({ dryRun: true });
                }}
              >
                Dry run
              </Button>
            ) : null}
            <Menu
              ariaLabel={`${agent.name} actions`}
              trigger={
                <IconButton
                  label={`${agent.name} actions`}
                  icon={<IconChevronDown size={13} />}
                  size="sm"
                />
              }
              items={skillSlug ? [
                { id: "skill", label: "View PowerShell skill", onSelect: () => setSkillOpen(true) },
                { id: "uninstall", label: "Uninstall", danger: true, onSelect: () => setUninstallOpen(true) },
              ] : [
                {
                  id: "configure",
                  label: "Configure",
                  disabled:
                    previewLoading ||
                    !preview ||
                    (preview.manifest.definition.settings ?? []).length === 0,
                  onSelect: () => setConfigureOpen(true),
                },
                {
                  id: "share",
                  label: "Share",
                  icon: <IconShare size={13} />,
                  onSelect: () => {
                    if (preview?.isUserAuthored) setCommunityShareOpen(true);
                    else void window.openAdminOS?.openExternal(
                      `https://github.com/OpenAdminOS/OpenAdminOS/tree/main/agents/${agent.slug}`,
                    );
                  },
                },
                {
                  id: "schedule",
                  label: "Schedule",
                  icon: <IconClock size={13} />,
                  onSelect: () => scrollAgentSection("agent-schedule"),
                },
                {
                  id: "manifest",
                  label: "View manifest",
                  onSelect: () => setManifestOpen(true),
                },
                ...(preview?.isUserAuthored
                  ? [
                      { id: "edit", label: "Edit", onSelect: () => setEditOpen(true) },
                      {
                        id: "export",
                        label: "Export bundle",
                        onSelect: () => {
                          void exportAgentDraftBundle(preview.sourceText)
                            .then((path) => {
                              if (path) toast.success("Agent bundle exported.");
                            })
                            .catch((caught) => toast.error(caught instanceof Error ? caught.message : String(caught)));
                        },
                      },
                    ]
                  : []),
                { id: "separator", type: "separator" as const },
                {
                  id: "uninstall",
                  label: "Uninstall",
                  danger: true,
                  onSelect: () => setUninstallOpen(true),
                },
              ]}
            />
          </>
        }
      >
      <div className="space-y-4 p-5">
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--color-border-soft)] pb-4">
          <Badge tone={agent.mode === "write" ? "warning" : "neutral"}>
            {agent.mode === "write" ? "Write" : "Read"}
          </Badge>
          <span className="text-sm text-[var(--color-text-soft)]">v{agent.version}</span>
          <span className="text-sm text-[var(--color-text-muted)]">{agent.author.name}</span>
          {agent.author.verified ? (
            <IconBadgeCheck aria-label="Verified publisher" size={13} className="text-[var(--color-info)]" />
          ) : null}
          {agent.compatibility?.supported === false ? (
            <Badge tone="warning">Incompatible</Badge>
          ) : null}
          {agent.manifestError ? <Badge tone="danger">{AGENT_COPY.invalidBadge}</Badge> : null}
          {licenseMissing ? <Badge tone="warning">License required</Badge> : null}
        </div>
        <AgentNeedChips needs={agentNeeds(agent, activeTenant, resolveOrganizations(state).length > 0)} />
        {activeTenant && missingAgentServices.length > 0 ? (
          <ServiceNotConnectedNotice
            tenant={activeTenant}
            serviceIds={missingAgentServices.map((service) => service.id)}
          />
        ) : null}
        {agent.manifestError ? (
          <InvalidAgentNotice
            name={agent.name}
            reason={agent.manifestError}
            manifestPath={invalidEntry?.manifestPath}
            source={invalidEntry?.source}
            onEdit={editableInvalid ? () => setEditInvalidOpen(true) : undefined}
            onUninstall={() => setUninstallOpen(true)}
          />
        ) : null}
        {agent.compatibility?.supported === false && (
          <div className="mb-4 rounded-lg bg-[var(--color-warning-soft)] px-4 py-3 ring-1 ring-[var(--color-warning)]/30">
            <div className="text-sm font-medium text-[var(--color-text)]">
              Update OpenAdminOS before running this agent.
            </div>
            <div className="mt-1 text-sm leading-relaxed text-[var(--color-text-soft)]">
              {agent.name} requires OpenAdminOS {agent.compatibility.minAppVersion} or newer.
              You are running {agent.compatibility.appVersion}.
            </div>
            <div className="mt-3"><CheckForUpdatesButton /></div>
          </div>
        )}
        {agent.updateAvailable && (
          <div className={`mb-4 flex flex-wrap items-start justify-between gap-3 rounded-lg px-4 py-3 ring-1 ${
            updateRequiresNewerApp(agent)
              ? "bg-[var(--color-warning-soft)] ring-[var(--color-warning)]/30"
              : "bg-[var(--color-accent-soft)] ring-[var(--color-accent)]/30"
          }`}>
            <div className="text-sm leading-relaxed text-[var(--color-text)]">
              <span className="font-medium">
                {updateRequiresNewerApp(agent) ? "App update required." : "Update available."}
              </span>{" "}
              <span>v{agent.version}</span>
              <span className="opacity-50"> → </span>
              <span>v{agent.updateAvailable.version}</span>
              <span className="opacity-70">
                {" "}
                {updateRequiresNewerApp(agent)
                  ? `, this agent update requires OpenAdminOS ${agent.updateAvailable.minAppVersion}. Update the app before applying it.`
                  : ", this fetches the new manifest from GitHub and replaces the local copy. Settings and schedule are preserved."}
              </span>
              {agent.updateAvailable.changes && <p className="mt-1 break-words [text-wrap:pretty]">
                <span className="font-medium">What changed</span>{" "}{agent.updateAvailable.changes}
              </p>}
            </div>
            {updateRequiresNewerApp(agent) ? <CheckForUpdatesButton /> : (
              <Button variant="secondary" disabled={updating} onClick={() => void reviewAndApplyUpdate()}>
                {updating ? "Checking…" : "Review update"}
              </Button>
            )}
          </div>
        )}
        {!skillSlug && settings?.length ? <AgentSettingsSummary agent={agent} fields={settings} tenantId={state.activeTenantId ?? null}
          onEdit={() => setConfigureOpen(true)} /> : null}
        {/* While the run review is open, it shows the error itself. */}
        {runError && pendingRunChoice === null && (
          <div className="mb-4 flex items-start justify-between gap-3 rounded-lg bg-[var(--color-danger-soft)] px-4 py-3 ring-1 ring-[var(--color-danger)]/30">
            <div className="text-sm leading-relaxed text-[var(--color-danger)]">
              {runError}
            </div>
            <button
              onClick={() => setRunError(null)}
              aria-label="Dismiss"
              className="text-[var(--color-danger)]/70 hover:text-[var(--color-danger)]"
            >
              ×
            </button>
          </div>
        )}
        <div className="space-y-6">
          <Section title="About">
            <p className="text-base leading-relaxed text-[var(--color-text-soft)]">
              {agent.description}
            </p>
            {skillSlug && (
              <Button size="sm" className="mt-3" onClick={() => setSkillOpen(true)}>View skill files and setup</Button>
            )}
          </Section>

          {previewLoading ? (
            <div className="space-y-3" role="status" aria-label="Loading agent details">
              <Skeleton className="w-2/3" />
              <Skeleton className="w-full" />
            </div>
          ) : null}

          {previewError ? (
            <p role="alert" className="text-sm text-[var(--color-danger)]">
              {manifestLoadErrorCopy(previewError, "Refresh the agent and try again.")}
            </p>
          ) : null}

          {!previewLoading && !previewError && preview ? (
            <ManifestSections
              preview={preview}
              sections={["permissions"]}
              consentNote={agentConsentNote(activeTenant, agent)}
            />
          ) : null}

          {!previewLoading && !preview && skillSlug !== "device-health-sample" ? (
            <FallbackScopesCard
              scopes={agent.scopes}
              consentNote={agentConsentNote(activeTenant, agent)}
            />
          ) : null}

          {!skillSlug && <>
          <Section id="agent-schedule" title="Schedule" className="scroll-mt-4">
            <AgentScheduleCard
              key={agent.slug}
              agent={agent}
              onChange={async (next) => {
                await updateAgentSchedule(agent.slug, next);
                toast.success(
                  next === null
                    ? "Schedule disabled."
                    : next.calendar ? `Schedule saved. ${calendarLabel(next.calendar)}.`
                    : `Schedule saved, every ${Math.round(next.intervalSeconds / 60)}m.`,
                );
              }}
            />
          </Section>

          <DeliveryDisclosure
            configured={Boolean(
              agent.delivery &&
                Object.values(agent.delivery).some((entry) => entry != null),
            )}
          >
            <AgentTeamsDeliveryCard
              delivery={agent.delivery?.teams}
              onOpenConnectors={() => navigate("/connections")}
              onChange={async (next) => {
                await trackDeliverySave(updateAgentTeamsDelivery(agent.slug, next));
              }}
            />

            <AgentWhatsAppWebDeliveryCard
              delivery={agent.delivery?.whatsappWeb}
              onOpenConnectors={() => navigate("/connections")}
              onChange={async (next) => {
                await trackDeliverySave(
                  updateAgentWhatsAppWebDelivery(agent.slug, next),
                );
              }}
            />

            <AgentDefaultConnectorDeliveryCard
              connectorId="outlook"
              connectorName="Outlook"
              delivery={agent.delivery?.outlook}
              defaultFlag="useDefaultRecipients"
              onOpenConnectors={() => navigate("/connections")}
              onChange={async (next) => {
                await trackDeliverySave(
                  updateAgentOutlookDelivery(
                    agent.slug,
                    next as AgentOutlookDelivery | null,
                  ),
                );
              }}
            />

            <AgentDefaultConnectorDeliveryCard
              connectorId="slack"
              connectorName="Slack"
              delivery={agent.delivery?.slack}
              defaultFlag="useDefaultChannel"
              onOpenConnectors={() => navigate("/connections")}
              onChange={async (next) => {
                await trackDeliverySave(
                  updateAgentSlackDelivery(
                    agent.slug,
                    next as AgentSlackDelivery | null,
                  ),
                );
              }}
            />

            <AgentDefaultConnectorDeliveryCard
              connectorId="discord"
              connectorName="Discord"
              delivery={agent.delivery?.discord}
              defaultFlag="useDefaultWebhook"
              onOpenConnectors={() => navigate("/connections")}
              onChange={async (next) => {
                await trackDeliverySave(
                  updateAgentDiscordDelivery(
                    agent.slug,
                    next as AgentDiscordDelivery | null,
                  ),
                );
              }}
            />

            <AgentDefaultConnectorDeliveryCard
              connectorId="signal"
              connectorName="Signal"
              delivery={agent.delivery?.signal}
              defaultFlag="useDefaultRecipient"
              onOpenConnectors={() => navigate("/connections")}
              onChange={async (next) => {
                await trackDeliverySave(
                  updateAgentSignalDelivery(
                    agent.slug,
                    next as AgentSignalDelivery | null,
                  ),
                );
              }}
            />
          </DeliveryDisclosure>
          </>}

          {preview ? (
            <ManifestSections
              preview={preview}
              settingsOverrides={agent.settings}
              sections={["settings", "result"]}
            />
          ) : null}

          <Section
            title="Recent runs"
            action={
              <Link
                to={`/runs?agent=${encodeURIComponent(agent.slug)}&tenant=all`}
                className="rounded-md text-sm text-[var(--color-text-soft)] hover:text-[var(--color-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]"
              >
                View all
              </Link>
            }
          >
            <div className="divide-y divide-[var(--color-border-soft)]">
              {recentRuns.length === 0 ? (
                <div className="py-2 text-sm text-[var(--color-text-muted)]">
                  No runs recorded for this agent.
                </div>
              ) : (
                recentRuns.map((run) => (
                  <div key={run.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <div className="line-clamp-2 text-base text-[var(--color-text)]">
                        {run.summary ? stripMarkdownToPlainText(run.summary) : run.status}
                      </div>
                      <div className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                        {run.status === "planned" ? "Dry run: not applied · " : ""}{formatDate(run.queuedAt)} · {formatDuration(run)}
                      </div>
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => navigate(`/runs/${run.id}`)}>
                      View
                    </Button>
                  </div>
                ))
              )}
            </div>
          </Section>

          {preview ? <ManifestSections preview={preview} sections={["pipeline"]} /> : null}

          <Section title="Model">
            {skillSlug ? (
              <p className="text-sm text-[var(--color-text-soft)]">Choose an on-device model when you review the run. This skill runs manually and keeps results in Runs.</p>
            ) : <ModelCardBody
              agent={agent}
              providers={state.providers}
              activeProviderId={state.activeProviderId}
              activeModelByProviderId={state.activeModelByProviderId}
            />}
          </Section>
        </div>
      </div>
      </Drawer>
      {skillOpen && skillSlug && <PortableSkillModal initialSlug={skillSlug} onClose={() => setSkillOpen(false)} />}
      <Modal open={manifestOpen} onClose={() => setManifestOpen(false)} size="lg">
        <ModalHeader
          title={`${agent.name} manifest`}
          onClose={() => setManifestOpen(false)}
        />
        <div className="overflow-y-auto p-5">
          {previewLoading ? (
            <div className="space-y-3" role="status" aria-label="Loading manifest">
              <Skeleton className="w-2/3" />
              <Skeleton className="w-full" />
              <Skeleton className="w-5/6" />
            </div>
          ) : previewError ? (
            <p role="alert" className="text-sm text-[var(--color-danger)]">
              {manifestLoadErrorCopy(previewError, "Refresh the agent and try again.")}
            </p>
          ) : preview ? (
            <ManifestPreview preview={preview} settingsOverrides={agent.settings} />
          ) : (
            <p className="text-sm text-[var(--color-text-muted)]">No manifest is available.</p>
          )}
        </div>
      </Modal>
      {preview && (
        <ConfigureAgentModal
          open={configureOpen}
          onClose={() => { setConfigureOpen(false); setHardeningStep(undefined); setConfigureField(undefined); }}
          agent={agent}
          initialOverrides={hardeningStep ? { steps: hardeningStep === "server-operations-role" && searchParams.has("audit")
            ? hardeningStep : [...new Set([...originalSteps, hardeningStep])].join(",") } : undefined}
          focusField={configureField}
          precheck={preview.settingsPrecheck}
          manifest={preview.manifest}
          onSave={async values => {
            await updateAgentSettings(agent.slug, values);
            setPendingRun(current => current === pendingRunChoice && current && !current.runForRealOfRunId
              ? { ...current, settings: values }
              : current);
          }}
        />
      )}
      {editableInvalid ? (
        <NewAgentModal
          open={editInvalidOpen}
          onClose={() => setEditInvalidOpen(false)}
          initialYamlSource={editableInvalid.sourceText}
          editingSlug={editableInvalid.folder}
        />
      ) : null}
      {preview?.isUserAuthored && (
        <NewAgentModal
          open={editOpen}
          onClose={() => setEditOpen(false)}
          initialYamlSource={preview.sourceText}
          editingSlug={agent.slug}
        />
      )}
      {preview?.isUserAuthored && (
        <CommunityShareModal
          open={communityShareOpen}
          onClose={() => setCommunityShareOpen(false)}
          preview={preview}
          slug={agent.slug}
        />
      )}
      <Modal
        open={updateReview !== null}
        onClose={dismissUpdateReview}
        size="lg"
      >
        <ModalHeader
          title="Review trust changes"
          subtitle={
            updateReview
              ? `${agent.name} v${updateReview.fromVersion} -> v${updateReview.toVersion}`
              : undefined
          }
          onClose={dismissUpdateReview}
          badge={<Pill tone="warning">Registry update</Pill>}
        />
        {updateReview && (
          <div className="space-y-3 overflow-y-auto p-6">
            <div className="rounded-md bg-[var(--color-bg-subtle)] p-3 text-sm leading-relaxed text-[var(--color-text-muted)] ring-1 ring-[var(--color-border)]">
              Manifest SHA-256{" "}
              <span className="break-all font-mono text-[var(--color-text)]">
                {updateReview.manifestSha256}
              </span>
            </div>
            <div className="space-y-2">
              {updateReview.changes.map((change) => (
                <div
                  key={change.id}
                  className="rounded-md bg-[var(--color-bg-subtle)] p-3 ring-1 ring-[var(--color-border)]"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="text-sm font-medium text-[var(--color-text)]">
                      {change.label}
                    </div>
                    <Pill
                      tone={
                        change.severity === "danger"
                          ? "danger"
                          : change.severity === "warn"
                            ? "warning"
                            : "default"
                      }
                    >
                      {change.severity}
                    </Pill>
                  </div>
                  <p className="mt-1 text-base leading-relaxed text-[var(--color-text-muted)]">
                    {change.detail}
                  </p>
                  {(change.before || change.after) && (
                    <div className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
                      <div>
                        <div className="mb-1 text-[var(--color-text-muted)]">
                          Before
                        </div>
                        <div className="break-words font-mono text-[var(--color-text)]">
                          {change.before ?? "none"}
                        </div>
                      </div>
                      <div>
                        <div className="mb-1 text-[var(--color-text-muted)]">
                          After
                        </div>
                        <div className="break-words font-mono text-[var(--color-text)]">
                          {change.after ?? "none"}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--color-border-soft)] pt-4">
              <Button
                variant="ghost"
                disabled={updating}
                onClick={dismissUpdateReview}
              >
                Cancel
              </Button>
              <Button disabled={updating} onClick={() => void applyReviewedUpdate()}>
                {updating ? "Updating..." : "Apply update"}
              </Button>
            </div>
          </div>
        )}
      </Modal>
      <UninstallAgentModal
        open={uninstallOpen}
        agentName={agent.name}
        userAuthored={preview?.isUserAuthored === true}
        busy={uninstalling}
        onClose={() => {
          if (!uninstalling) setUninstallOpen(false);
        }}
        onConfirm={() => void handleUninstallAgent()}
      />
      </>}
      {agent && (
        <RunPreflightModal
          open={pendingRunChoice !== null && !configureOpen && !accessFix && !providerFix && !choosingOrganization && !connectingOrganization && !confirmHosted}
          returnFocusTo={reviewOpener}
          dryRun={pendingRunChoice?.dryRun === true}
          fromNewChat={pendingRunChoice?.fromNewChat}
          undoFromRuns={Boolean(pendingRunChoice?.undoReviewId)}
          inactivityBands={agent.slug === "find-inactive-devices" && pendingRunChoice?.source
            ? settings?.filter(setting => ["warnDays", "staleDays", "retireDays"].includes(setting.id))
              .map(setting => `${setting.label} · ${pendingRunChoice.settings?.[setting.id] ?? setting.default}`).join(" / ")
            : undefined}
          agent={reviewedAgent}
          settingsCheckSlug={preview?.settingsPrecheck && !pendingRunChoice?.undoRunId ? agent.slug : undefined}
          skill={skillSlug && pendingRunChoice ? {
            question: pendingRunChoice.skillQuestion ?? STALE_QUESTION,
            onQuestion: skillQuestion => {
              setRunError(null);
              setPendingRun(current => current ? { ...current, skillQuestion } : current);
            },
            models: skillModels,
            onSelectModel: applyProviderSelection,
          } : undefined}
          settingsCheckLoading={!pendingRunChoice?.undoRunId && agent.mode === "write" && agent.execution?.kind === "script" && previewLoading}
          settingsCheckValues={pendingRunChoice?.settings}
          onFixSettings={field => {
            setConfigureField(field);
            setConfigureOpen(true);
          }}
          activeTenant={pendingTenant}
          providerName={pendingProvider?.name ?? pendingProviderId}
          providerId={pendingProviderId}
          providerIsLocal={pendingProvider?.isLocal === true}
          pairedInference={pendingProvider?.id === "machines" ? pairedInferenceCopy(pendingProvider) : undefined}
          onDeviceModelMissing={onDeviceModelMissing}
          requestedScopes={requestedScopes}
          organizationName={organizationForTenant(resolveOrganizations(state), pendingTenant?.id)?.name}
          organizationInactive={organizationInactive}
          hasOrganizations={organizations.length > 0}
          model={pendingModel}
          modelLabel={pendingModel ? providerModelLabel(pendingProvider, pendingModel) : undefined}
          modelFit={pendingRunChoice?.modelFit}
          deliverySaving={pendingDeliverySaveCount > 0}
          starting={startingRun}
          // A model fit rerun starts only once the review knows where its provider is reached.
          {...((pendingRunChoice?.modelFit || pendingRunChoice?.safeguards) && pendingRunChoice.model && !isPlaceholderModel(pendingRunChoice.model) && pendingProvider && pendingProvider.models.length > 0 && !pendingProvider.models.includes(pendingRunChoice.model)
            ? { destinationState: "model-gone" as const, missingModel: pendingRunChoice.model }
            : onDeviceModelMissing
            ? { destinationState: "on-device-model-missing" as const }
            : (pendingRunChoice?.modelFit || pendingRunChoice?.safeguards) && pendingProvider && !pendingProvider.isLocal && !isListedHostedModel(pendingProvider, pendingRunChoice.model ?? pendingModel)
            ? { destinationState: "no-model" as const }
            : (pendingRunChoice?.modelFit || pendingRunChoice?.safeguards) && pendingRunChoice.startRefused
            ? { destinationState: "refused" as const }
            : (pendingRunChoice?.modelFit || pendingRunChoice?.safeguards) && pendingRunChoice.destinationFailed
            ? { destinationState: "failed" as const }
            : (pendingRunChoice?.modelFit || pendingRunChoice?.safeguards) && !pendingRunChoice.expectedProviderDestination
              ? { destinationState: "pending" as const }
              : {})}
          providerReady={providerReady}
          providerStatusDetail={pendingProvider?.detail}
          startError={runError}
          onOpenProviderSettings={() => {
            setRunError(null);
            setProviderFix(providerReady || skillSlug ? {} : { blockedProviderId: pendingProviderId });
          }}
          onConnect={fixServiceAccess}
          onChooseOrganization={() => setChoosingOrganization(true)}
          onClose={() => {
            if (guidedRun && startingRunRef.current) return;
            setPendingRun(null);
            guidedRun?.onClose();
          }}
          onFinishLater={guidedRun?.onFinishLater}
          reviewedPermissions={reviewedPermissions}
          onConfirm={() => {
            if (guidedRun && pendingProvider && !pendingProvider.isLocal) setConfirmHosted(true);
            else void handleStartRun();
          }}
          onChooseDryRun={agent.mode === "write" && pendingRunChoice && !pendingRunChoice.dryRun &&
            !pendingRunChoice.runForRealOfRunId && !pendingRunChoice.undoRunId && !pendingRunChoice.retryOfRunId &&
            !pendingRunChoice.modelFit && !pendingRunChoice.safeguards ? () => {
              setRunError(null);
              setPendingRun(current => current ? { ...current, dryRun: true } : current);
            } : undefined}
        />
      )}
      {pendingRunChoice && pendingTenant && accessFix && (
        <ServiceAccessDialog tenant={pendingTenant} serviceId={null} serviceIds={accessFix.serviceIds}
          initialPartIds={accessFix.partIds} onlyInitialParts open onClose={() => setAccessFix(null)}
          guidedReview={guidedRun ? { scopes: agent.scopes, onFinishLater: guidedRun.onFinishLater } : undefined} />
      )}
      {guidedRun && confirmHosted && pendingRunChoice && pendingProvider ? (
        <Modal open onClose={() => setConfirmHosted(false)}>
          <ModalHeader title="Confirm hosted send" focusHeading onClose={() => setConfirmHosted(false)} />
          <div className="space-y-4 overflow-y-auto p-6">
            <p>{promptsGoTo(pendingProvider, Boolean(pendingTenant))}, with agent context.</p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" onClick={guidedRun.onFinishLater}>Finish later</Button>
              <Button variant="secondary" onClick={() => setConfirmHosted(false)}>Back to review</Button>
              <Button variant="primary" onClick={() => void handleStartRun()}>Send and start run</Button>
            </div>
          </div>
        </Modal>
      ) : null}
      {guidedRun && !pendingRunChoice ? (
        <Button variant="primary" onClick={() => queueRunPreflight()}>Review run</Button>
      ) : null}
      {pendingRunChoice && choosingOrganization && (
        <Modal open onClose={() => setChoosingOrganization(false)}>
          <ModalHeader title="Choose an organization" onClose={() => setChoosingOrganization(false)} />
          <div className="min-h-0 space-y-3 overflow-y-auto p-6">
            {organizations.map(organization => (
              <Button key={organization.id} disabled={organization.id === organizationId} variant="secondary"
                onClick={() => void setActiveOrganization(organization.id, activatedId => {
                  if (activatedId === organization.id) {
                    rebindReviewOrganization(activatedId, organization.connections.microsoft365?.tenantId);
                    setChoosingOrganization(false);
                  }
                }).catch(error => toast.error(error instanceof Error ? error.message : String(error)))}>
                {organization.name}
              </Button>
            ))}
          </div>
        </Modal>
      )}
      {pendingRunChoice && providerFix && (
        <Modal open onClose={() => setProviderFix(null)} size="lg">
          <ModalHeader title="Provider settings" onClose={() => setProviderFix(null)} />
          <div className="min-h-0 overflow-y-auto p-6">
            <Suspense fallback={<p role="status">Loading providers…</p>}>
              <RunProviderSettings onSelection={applyProviderSelection} />
            </Suspense>
          </div>
          <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--color-border-soft)] px-6 py-4">
            <Button variant="secondary" onClick={async () => {
              try {
                await window.openAdminOS?.refreshProviders?.();
                await refreshReviewedProviders();
              } catch (error) {
                toast.error(error instanceof Error ? error.message : String(error));
              }
            }}>Refresh providers</Button>
            <Button variant="primary" onClick={() => setProviderFix(null)}>Return to run review</Button>
          </div>
        </Modal>
      )}
    </>
  );
}

function HubAgentDrawer({
  agent,
  preview,
  previewLoading,
  previewError,
  installConfirm,
  installing,
  manifestOpen,
  tenantTier,
  activeTenant,
  onClose,
  onRequestInstall,
  onCancelInstall,
  onInstall,
  onViewManifest,
  onCloseManifest,
}: {
  agent: RegistryAgentSummary;
  preview: AgentManifestPreview | null;
  previewLoading: boolean;
  previewError: string | null;
  installConfirm: boolean;
  installing: boolean;
  manifestOpen: boolean;
  tenantTier?: "free" | "p1" | "p2" | "unknown";
  activeTenant: TenantRecord | undefined;
  onClose: () => void;
  onRequestInstall: () => void;
  onCancelInstall: () => void;
  onInstall: () => void;
  onViewManifest: () => void;
  onCloseManifest: () => void;
}) {
  const licenseMissing = hasLicenseShortfall(agent.requiresEntraTier, tenantTier);
  const showInstallReview = installConfirm && agent.compatibility?.supported !== false;
  return (
    <>
      <Drawer
        open
        title={agent.name}
        onClose={onClose}
        actions={
          <>
            {agent.compatibility?.supported === false ? (
              <CheckForUpdatesButton />
            ) : !installConfirm ? (
              <Button
                size="sm"
                variant="primary"
                onClick={onRequestInstall}
              >
                Install
              </Button>
            ) : null}
            <Menu
              ariaLabel={`${agent.name} actions`}
              trigger={
                <IconButton
                  label={`${agent.name} actions`}
                  icon={<IconChevronDown size={13} />}
                  size="sm"
                />
              }
              items={[
                { id: "manifest", label: "View manifest", onSelect: onViewManifest },
              ]}
            />
          </>
        }
      >
        <div className="space-y-6 p-5">
          <div className="flex flex-wrap items-center gap-2 border-b border-[var(--color-border-soft)] pb-4">
            <Badge tone={agent.mode === "write" ? "warning" : "neutral"}>
              {agent.mode === "write" ? "Write" : "Read"}
            </Badge>
            <span className="text-sm text-[var(--color-text-soft)]">v{agent.version}</span>
            <span className="text-sm text-[var(--color-text-muted)]">{agent.author.name}</span>
            {agent.author.verified ? (
              <IconBadgeCheck aria-label="Verified publisher" size={13} className="text-[var(--color-info)]" />
            ) : null}
            {agent.compatibility?.supported === false ? (
              <Badge tone="warning">Incompatible</Badge>
            ) : null}
            {licenseMissing ? <Badge tone="warning">License required</Badge> : null}
            <ServiceChips services={agentServiceIds(agent)} />
          </div>

          {showInstallReview ? (
            <div className="space-y-3 rounded-lg bg-[var(--color-warning-soft)] p-4 ring-1 ring-[var(--color-warning)]/30">
              <div>
                <h2 className="font-medium text-[var(--color-text)]">Review install</h2>
                <p className="mt-1 text-sm text-[var(--color-text-soft)]">
                  Installing saves this agent on this device. It runs only when started separately.
                </p>
              </div>
              <InstallReviewFacts agent={agent} preview={preview} activeTenant={activeTenant} />
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" disabled={installing} onClick={onCancelInstall}>
                  Cancel
                </Button>
                <Button size="sm" variant="primary" disabled={installing} onClick={onInstall}>
                  {installing ? "Installing" : "Confirm install"}
                </Button>
              </div>
            </div>
          ) : null}

          <Section title="About">
            <p className="text-base leading-relaxed text-[var(--color-text-soft)]">{agent.description}</p>
            <dl className="mt-3 divide-y divide-[var(--color-border-soft)]">
              <KeyValue label="Category" value={<span className="capitalize">{agent.category}</span>} />
              <KeyValue label="Minimum app" value={agent.minAppVersion ?? "0.1.0"} />
              <KeyValue
                label="License"
                value={agent.requiresEntraTier === "free" ? "No premium tier declared" : `Entra ID ${agent.requiresEntraTier.toUpperCase()}`}
              />
              {typeof agent.installs === "number" ? (
                <KeyValue label="Installs" value={new Intl.NumberFormat().format(agent.installs)} />
              ) : null}
            </dl>
          </Section>

          {!showInstallReview ? <Section title="Permissions">
            <div className="space-y-1.5">
              {agent.scopes.length > 0 ? agent.scopes.map((scope) => (
                <div key={scope} className="break-all font-mono text-xs text-[var(--color-text)]">{scope}</div>
              )) : <p className="text-sm text-[var(--color-text-muted)]">No Microsoft Graph scopes declared.</p>}
            </div>
            <p className="mt-2 text-sm text-[var(--color-text-muted)]">
              {agentConsentNote(activeTenant, agent)}
            </p>
            {preview ? (
              <DeclaredGraphOperations manifest={preview.manifest} />
            ) : null}
          </Section> : null}

          {previewLoading ? (
            <div className="space-y-3" role="status" aria-label="Loading agent details">
              <Skeleton className="w-2/3" />
              <Skeleton className="w-full" />
            </div>
          ) : previewError ? (
            <p role="alert" className="text-sm text-[var(--color-danger)]">
              {manifestLoadErrorCopy(previewError, "Refresh the hub and try again.")}
            </p>
          ) : preview ? (
            <ManifestSections preview={preview} sections={["settings", "result", "pipeline"]} />
          ) : null}
        </div>
      </Drawer>
      <Modal open={manifestOpen} onClose={onCloseManifest} size="lg">
        <ModalHeader title={`${agent.name} manifest`} onClose={onCloseManifest} />
        <div className="overflow-y-auto p-5">
          {preview ? (
            <ManifestPreview preview={preview} />
          ) : (
            <p className="text-sm text-[var(--color-text-muted)]">No manifest is available.</p>
          )}
        </div>
      </Modal>
    </>
  );
}

function InstallReviewFacts({ agent, preview, activeTenant }: {
  agent: RegistryAgentSummary;
  preview: AgentManifestPreview | null;
  activeTenant: TenantRecord | undefined;
}) {
  const { state } = useAppState();
  const { openSetup, openSetupForParts } = useSetupFlow();
  const [access, setAccess] = useState<{ tenantId: string; serviceId: ServiceId; partId?: string }>();
  const endpoint = state.providers.find((entry) => entry.id === state.activeProviderId);
  const model = resolveProviderDefaultModel(endpoint, state.activeModelByProviderId).model;
  const provider = providerForModel(endpoint, model);
  const needs = agentNeeds(agent, activeTenant);
  const organizations = resolveOrganizations(state);
  const organization = organizationForTenant(organizations, activeTenant?.id);
  const available = activeTenant && availableScopeSet(activeTenant);
  const missing = needs.chips.filter((chip) => chip.state === "missing");
  const reads = new Map<string, Set<string>>();
  const changes = new Set<string>();
  const runConsent: string[] = [];

  for (const scope of agent.scopes) {
    const name = normalizeGraphScopeName(scope);
    const service = serviceForScope(scope, needs.serviceIds);
    const part = partForScope(scope, needs.serviceIds);
    const grant = service?.agentOnlyScopes.find((entry) => entry.name === name);
    const reason = part?.scopes.find((entry) => entry.name === name)?.reason ?? grant?.reason;
    const summary = reason?.split(". ")[0]?.replace(/\.$/, "");
    const read = /\.Read(?:Basic|Write)?(?:\.|$)/i.test(name);
    const write = /\.(?:ReadWrite|Write|PrivilegedOperations)(?:\.|$)/i.test(name);
    if (read) {
      const title = service?.title ?? "Microsoft Graph";
      const entries = reads.get(title) ?? new Set<string>();
      entries.add(write ? "Read access included with change permissions" : summary ?? (
        name === "User.Read" ? "Reads your signed-in profile" : "Additional data listed under Exact permissions"
      ));
      reads.set(title, entries);
    }
    if (write && summary) changes.add(summary);
    if (available && !available.has(name) && grant && service && !missing.some((chip) => chip.key === service.id)) {
      runConsent.push(name);
    }
  }

  const connect = (serviceId: ServiceId | undefined) => {
    const parts = serviceId ? serviceById(serviceId).parts.filter((part) => !part.planned) : [];
    const requested = missingPartsForScopes(agent.scopes, new Set(), needs.serviceIds)
      .filter((part) => part.service === serviceId);
    const selected = requested.length > 0 ? requested : parts.filter((part) => !part.optional);
    if (selected.length > 0) openSetupForParts(selected.map((part) => part.id));
    else openSetup();
  };

  return (
    <>
      <p className="text-sm text-[var(--color-text-soft)]">{organization?.name ?? activeTenant?.displayName ?? "No organization"}</p>
      <dl className="preflight-facts break-words">
        <PreflightFact label="Reads">
          {reads.size > 0 ? (
            <ul className="space-y-1">
              {[...reads].map(([service, summaries]) => (
                <li key={service}><strong>{service}</strong> · {[...summaries].join(". ")}.</li>
              ))}
            </ul>
          ) : "No read permissions declared."}
          {agent.scopes.length > 0 || preview ? (
            <details className="mt-1">
              <summary className="cursor-pointer">Exact permissions</summary>
              <ul className="mt-1 space-y-0.5 break-all font-mono text-xs">
                {agent.scopes.map((scope) => <li key={scope}>{scope}</li>)}
              </ul>
              {preview ? <DeclaredGraphOperations manifest={preview.manifest} /> : null}
            </details>
          ) : null}
        </PreflightFact>
        <PreflightFact label="Changes">
          {agent.mode === "read" ? "Nothing" : (
            <>
              <p>{changes.size > 0 ? `${[...changes].join(". ")}.` : agent.description}</p>
              <p className="mt-1">Every change pauses for your confirmation.</p>
            </>
          )}
        </PreflightFact>
        <PreflightFact label="Model and where prompts go">
          {provider ? (
            <>
              <p>{provider.name}{model ? ` · ${providerModelLabel(provider, model)}` : " · No model selected"}</p>
              <p>{provider.id === "machines" ? pairedInferenceCopy(provider) : provider.isLocal ? "Stays on this device" : providerDataLocation(provider)}</p>
            </>
          ) : "No model selected"}
        </PreflightFact>
        {missing.length > 0 || runConsent.length > 0 ? (
          <PreflightFact label="Missing">
            <ul className="space-y-2">
              {missing.map((chip) => {
                const part = servicePartById(chip.key);
                const serviceId = chip.serviceId;
                return (
                  <li key={chip.key}>
                    <p>{chip.label}</p>
                    {activeTenant && serviceId ? (
                      <Button size="sm" variant="secondary" onClick={() => setAccess({ tenantId: activeTenant.id, serviceId, ...(part ? { partId: part.id } : {}) })}>
                        {part ? `Add ${partShortLabel(part)}` : `Connect ${chip.label}`}
                      </Button>
                    ) : (
                      <Button size="sm" variant="secondary" onClick={() => connect(serviceId)}>
                        Connect {serviceId ? chip.label : "Microsoft 365"}
                      </Button>
                    )}
                  </li>
                );
              })}
              {!activeTenant && organizations.length > 0 ? (
                <li><Link className="underline underline-offset-2" to="/connections?view=organizations">Choose an organization</Link></li>
              ) : null}
              {runConsent.length > 0 ? (
                <li>
                  <details>
                    <summary className="cursor-pointer">Grant additional permissions when starting a run</summary>
                    <ul className="mt-1 break-all font-mono text-xs">
                      {runConsent.map((scope) => <li key={scope}>{scope}</li>)}
                    </ul>
                  </details>
                </li>
              ) : null}
            </ul>
          </PreflightFact>
        ) : null}
      </dl>
      {activeTenant && access?.tenantId === activeTenant.id ? (
        <ServiceAccessDialog
          key={activeTenant.id}
          tenant={activeTenant}
          serviceId={access.serviceId}
          {...(access.partId ? { initialPartIds: [access.partId] } : {})}
          open
          onClose={() => setAccess(undefined)}
        />
      ) : null}
    </>
  );
}

function UninstallAgentModal({
  open,
  agentName,
  userAuthored,
  busy,
  onClose,
  onConfirm,
}: {
  open: boolean;
  agentName: string;
  userAuthored: boolean;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal open={open} onClose={onClose} size="md">
      <ModalHeader
        title="Uninstall agent"
        subtitle={agentName}
        badge={<Pill tone="danger">Local deletion</Pill>}
        onClose={onClose}
      />
      <div className="space-y-4 p-6">
        <div className="rounded-lg bg-[var(--color-danger-soft)] px-4 py-3 text-sm leading-relaxed text-[var(--color-danger)] ring-1 ring-[var(--color-danger)]/25">
          This removes the installed agent from this device.
          {userAuthored
            ? " The local user-authored manifest folder is deleted from disk."
            : " Registry agents can be installed again from Agent Hub."}{" "}
          Run history is kept.
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" disabled={busy} onClick={onConfirm}>
            {busy ? "Uninstalling" : "Uninstall"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function AgentTeamsDeliveryCard({
  delivery,
  onChange,
  onOpenConnectors,
}: {
  delivery: AgentTeamsDelivery | undefined;
  onChange: (delivery: AgentTeamsDelivery | null) => Promise<void>;
  onOpenConnectors: () => void;
}) {
  const [summary, setSummary] = useState<ConnectorSummary | null>(null);
  const [teams, setTeams] = useState<ConnectorTeamRef[]>([]);
  const [channels, setChannels] = useState<ConnectorChannelRef[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const onChangeRef = useRef(onChange);
  const lastSavedKey = useRef(stableDeliveryKey(delivery ?? null));
  const [enabled, setEnabled] = useState(delivery?.enabled === true);
  const [useDefaultTarget, setUseDefaultTarget] = useState(
    delivery?.useDefaultTarget !== false,
  );
  const [teamId, setTeamId] = useState(delivery?.teamId ?? "");
  const [channelId, setChannelId] = useState(delivery?.channelId ?? "");
  const [includeManualRuns, setIncludeManualRuns] = useState(
    delivery?.includeManualRuns ?? true,
  );
  const [includeScheduledRuns, setIncludeScheduledRuns] = useState(
    delivery?.includeScheduledRuns ?? true,
  );
  const [notifyOnSuccess, setNotifyOnSuccess] = useState(
    delivery?.notifyOnSuccess ?? true,
  );
  const [notifyOnFailure, setNotifyOnFailure] = useState(
    delivery?.notifyOnFailure ?? false,
  );
  const [notifyOnChangeOnly, setNotifyOnChangeOnly] = useState(
    delivery?.notifyOnChangeOnly ?? false,
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    window.openAdminOS
      ?.listConnectors()
      .then((connectors) => {
        if (cancelled) return;
        setSummary(
          connectors.find((connector) => connector.descriptor.id === "teams") ?? null,
        );
      })
      .catch((caught) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : String(caught));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (useDefaultTarget || !enabled || teams.length > 0) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    window.openAdminOS
      ?.listConnectorTeams("teams")
      .then((list) => {
        if (!cancelled) setTeams(list);
      })
      .catch((caught) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : String(caught));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, teams.length, useDefaultTarget]);

  useEffect(() => {
    if (useDefaultTarget || !enabled || !teamId) {
      setChannels([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    window.openAdminOS
      ?.listConnectorChannels("teams", teamId)
      .then((list) => {
        if (!cancelled) setChannels(list);
      })
      .catch((caught) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : String(caught));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, teamId, useDefaultTarget]);

  const defaultTargetLabel =
    typeof summary?.config.defaultTeamName === "string" &&
    typeof summary?.config.defaultChannelName === "string"
      ? `${summary.config.defaultTeamName} → #${summary.config.defaultChannelName}`
      : "Connector default";
  const hasDefaultTarget =
    typeof summary?.config.defaultTeamId === "string" &&
    typeof summary?.config.defaultChannelId === "string";
  const connected = summary?.status === "connected";
  const selectedTeam = teams.find((team) => team.id === teamId);
  const selectedChannel = channels.find((channel) => channel.id === channelId);
  const desiredDelivery: AgentTeamsDelivery | null | undefined = !enabled
    ? null
    : useDefaultTarget
      ? hasDefaultTarget
        ? {
            enabled: true,
            useDefaultTarget: true,
            includeManualRuns,
            includeScheduledRuns,
            notifyOnSuccess,
            notifyOnFailure,
            notifyOnChangeOnly,
          }
        : undefined
      : teamId && channelId
        ? {
            enabled: true,
            useDefaultTarget: false,
            includeManualRuns,
            includeScheduledRuns,
            notifyOnSuccess,
            notifyOnFailure,
            notifyOnChangeOnly,
            teamId,
            channelId,
            ...(selectedTeam ? { teamName: selectedTeam.displayName } : {}),
            ...(selectedChannel ? { channelName: selectedChannel.displayName } : {}),
          }
        : undefined;
  const desiredDeliveryKey =
    desiredDelivery === undefined ? undefined : stableDeliveryKey(desiredDelivery);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (desiredDeliveryKey === undefined) return;
    if (desiredDeliveryKey === lastSavedKey.current) return;

    let cancelled = false;
    const nextDelivery = parseDeliveryKey<AgentTeamsDelivery>(desiredDeliveryKey);
    setSaving(true);
    setError(null);
    void onChangeRef
      .current(nextDelivery)
      .then(() => {
        if (cancelled) return;
        lastSavedKey.current = desiredDeliveryKey;
        setSavedAt(new Date().toISOString());
      })
      .catch((caught) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : String(caught));
        }
      })
      .finally(() => {
        if (!cancelled) setSaving(false);
      });

    return () => {
      cancelled = true;
    };
  }, [desiredDeliveryKey]);

  const deliveryStatus = !enabled
    ? saving
      ? "Disabling delivery…"
      : savedAt
        ? `Delivery disabled · saved ${formatRelative(savedAt)}`
        : "Delivery off."
    : desiredDeliveryKey === undefined
      ? useDefaultTarget
        ? "Choose a default channel or switch to a custom channel."
        : "Choose a team and channel to save delivery."
      : saving
        ? "Saving delivery…"
        : savedAt
          ? `Saved ${formatRelative(savedAt)}`
          : "Delivery saved.";

  return (
    <Card>
      <div className="p-5">
        <div className="flex items-center justify-between gap-3">
          <SectionLabel>Delivery</SectionLabel>
          <Pill tone={enabled ? "success" : "default"}>
            {enabled ? "Teams on" : "Manual only"}
          </Pill>
        </div>
        <div className="mt-3 flex items-start gap-3 rounded-md bg-[var(--color-bg-raised)] p-3 ring-1 ring-[var(--color-border-soft)]">
          <IconConnectors
            size={18}
            className={enabled ? "text-[var(--color-success)]" : "text-[var(--color-text-soft)]"}
          />
          <div className="min-w-0 flex-1">
            <div className="text-base font-medium text-[var(--color-text)]">
              Microsoft Teams
            </div>
            <div className="mt-0.5 text-xs leading-relaxed text-[var(--color-text-muted)]">
              Send terminal run reports to a Teams channel. Saved delivery
              rules post without another prompt.
            </div>
          </div>
        </div>

        {!connected && (
          <div className="mt-3 rounded-md bg-[var(--color-warning-soft)] px-3 py-2 text-sm leading-relaxed text-[var(--color-warning)] ring-1 ring-[var(--color-warning)]/25">
            Connect and test Microsoft Teams before enabling delivery.
            <button
              type="button"
              className="ml-1 font-medium underline"
              onClick={onOpenConnectors}
            >
              Open Connectors
            </button>
          </div>
        )}

        <div className="mt-4 space-y-3">
          <ToggleRow
            label="Send to Teams"
            checked={enabled}
            onChange={(checked) => {
              setEnabled(checked);
              if (checked && !hasDefaultTarget) setUseDefaultTarget(false);
            }}
            disabled={!connected}
          />

          {enabled && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <ChoiceButton
                  active={useDefaultTarget}
                  label="Default channel"
                  detail={defaultTargetLabel}
                  onClick={() => setUseDefaultTarget(true)}
                />
                <ChoiceButton
                  active={!useDefaultTarget}
                  label="Custom channel"
                  detail="Per-agent target"
                  onClick={() => setUseDefaultTarget(false)}
                />
              </div>

              {!useDefaultTarget && (
                <div className="grid gap-2">
                  <Select
                    value={teamId}
                    onChange={(event) => {
                      setTeamId(event.target.value);
                      setChannelId("");
                    }}
                    className="rounded-md border border-[var(--color-border-soft)] bg-[var(--color-bg-raised)] px-2 py-1.5 text-sm text-[var(--color-text)]"
                  >
                    <option value="">{loading ? "Loading teams…" : "Select team"}</option>
                    {teams.map((team) => (
                      <option key={team.id} value={team.id}>
                        {team.displayName}
                      </option>
                    ))}
                  </Select>
                  <Select
                    value={channelId}
                    disabled={!teamId}
                    onChange={(event) => setChannelId(event.target.value)}
                    className="rounded-md border border-[var(--color-border-soft)] bg-[var(--color-bg-raised)] px-2 py-1.5 text-sm text-[var(--color-text)] disabled:opacity-60"
                  >
                    <option value="">
                      {!teamId
                        ? "Pick a team first"
                        : loading
                          ? "Loading channels…"
                          : "Select channel"}
                    </option>
                    {channels.map((channel) => (
                      <option key={channel.id} value={channel.id}>
                        {channel.displayName}
                      </option>
                    ))}
                  </Select>
                </div>
              )}

              <div className="grid gap-2">
                <ToggleRow
                  label="Manual runs"
                  checked={includeManualRuns}
                  onChange={setIncludeManualRuns}
                />
                <ToggleRow
                  label="Scheduled runs"
                  checked={includeScheduledRuns}
                  onChange={setIncludeScheduledRuns}
                />
                <ToggleRow
                  label="Completed runs"
                  checked={notifyOnSuccess}
                  onChange={setNotifyOnSuccess}
                />
                <ToggleRow
                  label="Failed runs"
                  checked={notifyOnFailure}
                  onChange={setNotifyOnFailure}
                />
                <ToggleRow
                  label="Only when scheduled findings changed"
                  checked={notifyOnChangeOnly}
                  onChange={setNotifyOnChangeOnly}
                />
              </div>
            </>
          )}
        </div>

        {enabled && useDefaultTarget && !hasDefaultTarget && (
          <div className="mt-3 rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)] ring-1 ring-[var(--color-danger)]/25">
            Set a default Teams channel on the Connectors page, or choose a
            custom channel for this agent.
          </div>
        )}
        {error && (
          <div className="mt-3 rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)] ring-1 ring-[var(--color-danger)]/25">
            {error}
          </div>
        )}
        <div className="mt-4 flex items-center justify-between gap-3 border-t border-[var(--color-border-soft)] pt-3">
          <span
            role="status"
            aria-live="polite"
            className="text-xs text-[var(--color-text-muted)]"
          >
            {deliveryStatus}
          </span>
        </div>
      </div>
    </Card>
  );
}

function AgentWhatsAppWebDeliveryCard({
  delivery,
  onChange,
  onOpenConnectors,
}: {
  delivery: AgentWhatsAppWebDelivery | undefined;
  onChange: (delivery: AgentWhatsAppWebDelivery | null) => Promise<void>;
  onOpenConnectors: () => void;
}) {
  const [summary, setSummary] = useState<ConnectorSummary | null>(null);
  const [groups, setGroups] = useState<WhatsAppWebGroupRef[]>([]);
  const [statusState, setStatusState] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const onChangeRef = useRef(onChange);
  const lastSavedKey = useRef(stableDeliveryKey(delivery ?? null));
  const [enabled, setEnabled] = useState(delivery?.enabled === true);
  const [useDefaultRecipient, setUseDefaultRecipient] = useState(
    delivery?.useDefaultRecipient !== false,
  );
  const [recipientType, setRecipientType] = useState<WhatsAppWebRecipientType>(
    inferWhatsAppRecipientType(delivery?.recipientType, delivery?.recipient),
  );
  const [recipient, setRecipient] = useState(delivery?.recipient ?? "");
  const [recipientLabel, setRecipientLabel] = useState(
    delivery?.recipientLabel ?? "WhatsApp recipient",
  );
  const [dropActive, setDropActive] = useState(false);
  const [includeManualRuns, setIncludeManualRuns] = useState(
    delivery?.includeManualRuns ?? true,
  );
  const [includeScheduledRuns, setIncludeScheduledRuns] = useState(
    delivery?.includeScheduledRuns ?? true,
  );
  const [notifyOnSuccess, setNotifyOnSuccess] = useState(
    delivery?.notifyOnSuccess ?? true,
  );
  const [notifyOnFailure, setNotifyOnFailure] = useState(
    delivery?.notifyOnFailure ?? false,
  );
  const [notifyOnChangeOnly, setNotifyOnChangeOnly] = useState(
    delivery?.notifyOnChangeOnly ?? false,
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    Promise.all([
      window.openAdminOS?.listConnectors(),
      window.openAdminOS?.getWhatsAppWebStatus(),
    ])
      .then(([connectors, status]) => {
        if (cancelled) return;
        setSummary(
          connectors?.find((connector) => connector.descriptor.id === "whatsapp-web") ??
            null,
        );
        setStatusState(status?.state ?? null);
      })
      .catch((caught) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : String(caught));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (
      useDefaultRecipient ||
      !enabled ||
      recipientType !== "group" ||
      statusState !== "connected" ||
      groups.length > 0
    ) {
      return;
    }
    let cancelled = false;
    setLoadingGroups(true);
    setError(null);
    window.openAdminOS
      ?.listWhatsAppWebGroups()
      .then((list) => {
        if (!cancelled) setGroups(list);
      })
      .catch((caught) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : String(caught));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingGroups(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    enabled,
    groups.length,
    recipientType,
    statusState,
    useDefaultRecipient,
  ]);

  const loadGroups = async () => {
    setLoadingGroups(true);
    setError(null);
    try {
      setGroups((await window.openAdminOS?.listWhatsAppWebGroups()) ?? []);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setLoadingGroups(false);
    }
  };

  const defaultTarget = summary
    ? readWhatsAppTargetFromConnectorConfig(summary.config)
    : null;
  const connected = statusState === "connected";
  const hasDefaultRecipient = Boolean(defaultTarget?.recipient);
  const customTarget = buildAgentWhatsAppTarget(
    recipientType,
    recipient,
    recipientLabel,
    groups,
  );
  const desiredDelivery: AgentWhatsAppWebDelivery | null | undefined = !enabled
    ? null
    : useDefaultRecipient
      ? hasDefaultRecipient
        ? {
            enabled: true,
            useDefaultRecipient: true,
            includeManualRuns,
            includeScheduledRuns,
            notifyOnSuccess,
            notifyOnFailure,
            notifyOnChangeOnly,
          }
        : undefined
      : customTarget.recipient.trim().length > 0
        ? {
            enabled: true,
            useDefaultRecipient: false,
            includeManualRuns,
            includeScheduledRuns,
            notifyOnSuccess,
            notifyOnFailure,
            notifyOnChangeOnly,
            recipientType: customTarget.type,
            recipient: customTarget.recipient,
            recipientLabel: customTarget.label,
          }
        : undefined;
  const desiredDeliveryKey =
    desiredDelivery === undefined ? undefined : stableDeliveryKey(desiredDelivery);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (desiredDeliveryKey === undefined) return;
    if (desiredDeliveryKey === lastSavedKey.current) return;

    let cancelled = false;
    const nextDelivery =
      parseDeliveryKey<AgentWhatsAppWebDelivery>(desiredDeliveryKey);
    setSaving(true);
    setError(null);
    void onChangeRef
      .current(nextDelivery)
      .then(() => {
        if (cancelled) return;
        lastSavedKey.current = desiredDeliveryKey;
        setSavedAt(new Date().toISOString());
      })
      .catch((caught) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : String(caught));
        }
      })
      .finally(() => {
        if (!cancelled) setSaving(false);
      });

    return () => {
      cancelled = true;
    };
  }, [desiredDeliveryKey]);

  const deliveryStatus = !enabled
    ? saving
      ? "Disabling delivery…"
      : savedAt
        ? `Delivery disabled · saved ${formatRelative(savedAt)}`
        : connected
          ? "Delivery off."
          : "Not linked."
    : desiredDeliveryKey === undefined
      ? useDefaultRecipient
        ? "Choose a default target or switch to a custom target."
        : "Choose a WhatsApp target to save delivery."
      : saving
        ? "Saving delivery…"
        : savedAt
          ? `Saved ${formatRelative(savedAt)}`
          : "Delivery saved.";

  return (
    <Card>
      <div className="p-5">
        <div className="flex items-center justify-between gap-3">
          <SectionLabel>Delivery</SectionLabel>
          <Pill tone={enabled ? "success" : "default"}>
            {enabled ? "WhatsApp on" : "Manual only"}
          </Pill>
        </div>
        <div className="mt-3 flex items-start gap-3 rounded-md bg-[var(--color-bg-raised)] p-3 ring-1 ring-[var(--color-border-soft)]">
          <IconConnectors
            size={18}
            className={enabled ? "text-[var(--color-success)]" : "text-[var(--color-text-soft)]"}
          />
          <div className="min-w-0 flex-1">
            <div className="text-base font-medium text-[var(--color-text)]">
              WhatsApp Web
            </div>
            <div className="mt-0.5 text-xs leading-relaxed text-[var(--color-text-muted)]">
              Send terminal run reports through the linked local WhatsApp
              session. Saved delivery rules post without another prompt.
            </div>
          </div>
        </div>

        {!connected && (
          <div className="mt-3 rounded-md bg-[var(--color-warning-soft)] px-3 py-2 text-sm leading-relaxed text-[var(--color-warning)] ring-1 ring-[var(--color-warning)]/25">
            Link WhatsApp Web before enabling delivery.
            <button
              type="button"
              className="ml-1 font-medium underline"
              onClick={onOpenConnectors}
            >
              Open Connectors
            </button>
          </div>
        )}

        <div className="mt-4 space-y-3">
          <ToggleRow
            label="Send to WhatsApp"
            checked={enabled}
            onChange={setEnabled}
            disabled={!connected}
          />

          {enabled && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <ChoiceButton
                  active={useDefaultRecipient}
                  label="Default target"
                  detail={defaultTarget?.label ?? "Connector default"}
                  onClick={() => setUseDefaultRecipient(true)}
                />
                <ChoiceButton
                  active={!useDefaultRecipient}
                  label="Custom target"
                  detail="Per-agent target"
                  onClick={() => setUseDefaultRecipient(false)}
                />
              </div>

              {!useDefaultRecipient && (
                <div className="space-y-2">
                  <div className="grid grid-cols-3 gap-2">
                    <ChoiceButton
                      active={recipientType === "self"}
                      label="Me"
                      detail="Linked account"
                      onClick={() => {
                        setRecipientType("self");
                        setRecipient("self");
                        setRecipientLabel("My WhatsApp");
                      }}
                    />
                    <ChoiceButton
                      active={recipientType === "group"}
                      label="Group"
                      detail="Pick locally"
                      onClick={() => {
                        const currentRecipient = recipient.trim();
                        setRecipientType("group");
                        setRecipient(
                          currentRecipient.endsWith("@g.us") ? currentRecipient : "",
                        );
                        setRecipientLabel(
                          currentRecipient.endsWith("@g.us")
                            ? recipientLabel || "WhatsApp group"
                            : "WhatsApp group",
                        );
                      }}
                    />
                    <ChoiceButton
                      active={recipientType === "manual"}
                      label="Number/JID"
                      detail="Paste or drop"
                      onClick={() => {
                        const currentRecipient = recipient.trim();
                        setRecipientType("manual");
                        setRecipient(
                          recipientType === "manual" &&
                            currentRecipient !== "self" &&
                            !currentRecipient.endsWith("@g.us")
                            ? currentRecipient
                            : "",
                        );
                        setRecipientLabel("WhatsApp recipient");
                      }}
                    />
                  </div>

                  {recipientType === "self" && (
                    <div className="rounded-md bg-[var(--color-success-soft)]/15 px-3 py-2 text-sm leading-relaxed text-[var(--color-text-muted)] ring-1 ring-[var(--color-success-soft)]">
                      Sends to the linked WhatsApp account. The account number is
                      resolved locally when the run report is sent.
                    </div>
                  )}

                  {recipientType === "group" && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm text-[var(--color-text-soft)]">
                          WhatsApp group
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            void loadGroups();
                          }}
                          disabled={!connected || loadingGroups}
                          className="rounded-md border border-[var(--color-border-soft)] bg-[var(--color-surface)] px-2 py-1 text-xs text-[var(--color-text-soft)] hover:bg-[var(--color-bg-raised)] disabled:opacity-50"
                        >
                          {loadingGroups ? "Loading…" : "Refresh groups"}
                        </button>
                      </div>
                      <Select
                        value={recipient}
                        disabled={!connected || loadingGroups}
                        onChange={(event) => {
                          const group = groups.find(
                            (entry) => entry.id === event.target.value,
                          );
                          setRecipient(event.target.value);
                          setRecipientLabel(group?.subject ?? "WhatsApp group");
                        }}
                        className="w-full rounded-md border border-[var(--color-border-soft)] bg-[var(--color-bg-raised)] px-2 py-1.5 text-sm text-[var(--color-text)] disabled:opacity-60"
                      >
                        <option value="">
                          {!connected
                            ? "Link WhatsApp Web first"
                            : loadingGroups
                              ? "Loading groups…"
                              : "Select group"}
                        </option>
                        {recipient &&
                          !groups.some((group) => group.id === recipient) && (
                            <option value={recipient}>
                              {recipientLabel || "Saved group"}
                            </option>
                          )}
                        {groups.map((group) => (
                          <option key={group.id} value={group.id}>
                            {group.subject}
                            {group.participantCount !== undefined
                              ? ` (${group.participantCount})`
                              : ""}
                          </option>
                        ))}
                      </Select>
                    </div>
                  )}

                  {recipientType === "manual" && (
                    <div
                      className={`rounded-md border border-dashed px-3 py-2 transition-colors ${
                        dropActive
                          ? "border-[var(--color-accent)] bg-[var(--color-accent-soft)]/25"
                          : "border-[var(--color-border-soft)] bg-[var(--color-bg-raised)]/40"
                      }`}
                      onDragOver={(event) => {
                        event.preventDefault();
                        setDropActive(true);
                      }}
                      onDragLeave={() => setDropActive(false)}
                      onDrop={(event) => {
                        event.preventDefault();
                        setDropActive(false);
                        const parsed = extractWhatsAppRecipientInput(
                          event.dataTransfer.getData("text"),
                        );
                        if (!parsed) return;
                        setRecipient(parsed);
                        setRecipientLabel("WhatsApp recipient");
                      }}
                    >
                      <label className="flex flex-col gap-1 text-sm text-[var(--color-text-soft)]">
                        <span>Number, wa.me link, or raw JID</span>
                        <input
                          value={recipient}
                          onChange={(event) => {
                            setRecipient(event.target.value);
                            setRecipientLabel("WhatsApp recipient");
                          }}
                          placeholder="+15551234567"
                          inputMode="tel"
                          className="rounded-md border border-[var(--color-border-soft)] bg-[var(--color-bg-raised)] px-2 py-1.5 text-sm text-[var(--color-text)]"
                        />
                      </label>
                    </div>
                  )}
                </div>
              )}

              <div className="grid gap-2">
                <ToggleRow
                  label="Manual runs"
                  checked={includeManualRuns}
                  onChange={setIncludeManualRuns}
                />
                <ToggleRow
                  label="Scheduled runs"
                  checked={includeScheduledRuns}
                  onChange={setIncludeScheduledRuns}
                />
                <ToggleRow
                  label="Completed runs"
                  checked={notifyOnSuccess}
                  onChange={setNotifyOnSuccess}
                />
                <ToggleRow
                  label="Failed runs"
                  checked={notifyOnFailure}
                  onChange={setNotifyOnFailure}
                />
                <ToggleRow
                  label="Only when scheduled findings changed"
                  checked={notifyOnChangeOnly}
                  onChange={setNotifyOnChangeOnly}
                />
              </div>
            </>
          )}
        </div>

        {enabled && useDefaultRecipient && !hasDefaultRecipient && (
          <div className="mt-3 rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)] ring-1 ring-[var(--color-danger)]/25">
            Set a default WhatsApp target on the Connectors page, or choose a
            custom target for this agent.
          </div>
        )}
        {error && (
          <div className="mt-3 rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)] ring-1 ring-[var(--color-danger)]/25">
            {error}
          </div>
        )}
        <div className="mt-4 flex items-center justify-between gap-3">
          <span
            role="status"
            aria-live="polite"
            className="text-xs text-[var(--color-text-muted)]"
          >
            {loading ? "Checking WhatsApp Web…" : deliveryStatus}
          </span>
        </div>
      </div>
    </Card>
  );
}

type AgentDefaultNotificationDelivery =
  | AgentOutlookDelivery
  | AgentSlackDelivery
  | AgentDiscordDelivery
  | AgentSignalDelivery;

type AgentDefaultNotificationFlag =
  | "useDefaultRecipients"
  | "useDefaultChannel"
  | "useDefaultWebhook"
  | "useDefaultRecipient";

function AgentDefaultConnectorDeliveryCard({
  connectorId,
  connectorName,
  delivery,
  defaultFlag,
  onChange,
  onOpenConnectors,
}: {
  connectorId: "outlook" | "slack" | "discord" | "signal";
  connectorName: string;
  delivery: AgentDefaultNotificationDelivery | undefined;
  defaultFlag: AgentDefaultNotificationFlag;
  onChange: (delivery: AgentDefaultNotificationDelivery | null) => Promise<void>;
  onOpenConnectors: () => void;
}) {
  const [summary, setSummary] = useState<ConnectorSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const onChangeRef = useRef(onChange);
  const lastSavedKey = useRef(stableDeliveryKey(delivery ?? null));
  const [enabled, setEnabled] = useState(delivery?.enabled === true);
  const [includeManualRuns, setIncludeManualRuns] = useState(
    delivery?.includeManualRuns ?? true,
  );
  const [includeScheduledRuns, setIncludeScheduledRuns] = useState(
    delivery?.includeScheduledRuns ?? true,
  );
  const [notifyOnSuccess, setNotifyOnSuccess] = useState(
    delivery?.notifyOnSuccess ?? true,
  );
  const [notifyOnFailure, setNotifyOnFailure] = useState(
    delivery?.notifyOnFailure ?? false,
  );
  const [notifyOnChangeOnly, setNotifyOnChangeOnly] = useState(
    delivery?.notifyOnChangeOnly ?? false,
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    window.openAdminOS
      ?.listConnectors()
      .then((connectors) => {
        if (cancelled) return;
        setSummary(
          connectors.find((connector) => connector.descriptor.id === connectorId) ??
            null,
        );
      })
      .catch((caught) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : String(caught));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [connectorId]);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const defaultStatus = connectorDefaultStatus(connectorId, summary);
  const ready = defaultStatus.ready;
  const desiredDelivery: AgentDefaultNotificationDelivery | null | undefined =
    !enabled
      ? null
      : ready
        ? ({
            enabled: true,
            [defaultFlag]: true,
            includeManualRuns,
            includeScheduledRuns,
            notifyOnSuccess,
            notifyOnFailure,
            notifyOnChangeOnly,
          } as AgentDefaultNotificationDelivery)
        : undefined;
  const desiredDeliveryKey =
    desiredDelivery === undefined ? undefined : stableDeliveryKey(desiredDelivery);

  useEffect(() => {
    if (desiredDeliveryKey === undefined) return;
    if (desiredDeliveryKey === lastSavedKey.current) return;

    let cancelled = false;
    const nextDelivery =
      parseDeliveryKey<AgentDefaultNotificationDelivery>(desiredDeliveryKey);
    setSaving(true);
    setError(null);
    void onChangeRef
      .current(nextDelivery)
      .then(() => {
        if (cancelled) return;
        lastSavedKey.current = desiredDeliveryKey;
        setSavedAt(new Date().toISOString());
      })
      .catch((caught) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : String(caught));
        }
      })
      .finally(() => {
        if (!cancelled) setSaving(false);
      });

    return () => {
      cancelled = true;
    };
  }, [desiredDeliveryKey]);

  const deliveryStatus = !enabled
    ? saving
      ? "Disabling delivery…"
      : savedAt
        ? `Delivery disabled · saved ${formatRelative(savedAt)}`
        : "Delivery off."
    : desiredDeliveryKey === undefined
      ? defaultStatus.reason
      : saving
        ? "Saving delivery…"
        : savedAt
          ? `Saved ${formatRelative(savedAt)}`
          : "Delivery saved.";

  return (
    <Card>
      <div className="p-5">
        <div className="flex items-center justify-between gap-3">
          <SectionLabel>Delivery</SectionLabel>
          <Pill tone={enabled ? "success" : "default"}>
            {enabled ? `${connectorName} on` : "Manual only"}
          </Pill>
        </div>
        <div className="mt-3 flex items-start gap-3 rounded-md bg-[var(--color-bg-raised)] p-3 ring-1 ring-[var(--color-border-soft)]">
          <IconConnectors
            size={18}
            className={enabled ? "text-[var(--color-success)]" : "text-[var(--color-text-soft)]"}
          />
          <div className="min-w-0 flex-1">
            <div className="text-base font-medium text-[var(--color-text)]">
              {connectorName}
            </div>
            <div className="mt-0.5 text-xs leading-relaxed text-[var(--color-text-muted)]">
              Send terminal run reports through the connector default. Saved
              delivery rules post without another prompt.
            </div>
          </div>
        </div>

        {!ready && (
          <div className="mt-3 rounded-md bg-[var(--color-warning-soft)] px-3 py-2 text-sm leading-relaxed text-[var(--color-warning)] ring-1 ring-[var(--color-warning)]/25">
            {defaultStatus.reason}
            <button
              type="button"
              className="ml-1 font-medium underline"
              onClick={onOpenConnectors}
            >
              Open Connectors
            </button>
          </div>
        )}

        <div className="mt-4 space-y-3">
          <ToggleRow
            label={`Send to ${connectorName}`}
            checked={enabled}
            onChange={setEnabled}
            disabled={!ready && !enabled}
          />

          {enabled && (
            <>
              <div className="rounded-md bg-[var(--color-bg-raised)] px-3 py-2 text-sm text-[var(--color-text-soft)] ring-1 ring-[var(--color-border-soft)]">
                Default target: {defaultStatus.label}
              </div>
              <div className="grid gap-2">
                <ToggleRow
                  label="Manual runs"
                  checked={includeManualRuns}
                  onChange={setIncludeManualRuns}
                />
                <ToggleRow
                  label="Scheduled runs"
                  checked={includeScheduledRuns}
                  onChange={setIncludeScheduledRuns}
                />
                <ToggleRow
                  label="Completed runs"
                  checked={notifyOnSuccess}
                  onChange={setNotifyOnSuccess}
                />
                <ToggleRow
                  label="Failed runs"
                  checked={notifyOnFailure}
                  onChange={setNotifyOnFailure}
                />
                <ToggleRow
                  label="Only when scheduled findings changed"
                  checked={notifyOnChangeOnly}
                  onChange={setNotifyOnChangeOnly}
                />
              </div>
            </>
          )}
        </div>

        {error && (
          <div className="mt-3 rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)] ring-1 ring-[var(--color-danger)]/25">
            {error}
          </div>
        )}
        <div className="mt-4 flex items-center justify-between gap-3">
          <span
            role="status"
            aria-live="polite"
            className="text-xs text-[var(--color-text-muted)]"
          >
            {loading ? `Checking ${connectorName}…` : deliveryStatus}
          </span>
        </div>
      </div>
    </Card>
  );
}

function connectorDefaultStatus(
  connectorId: "outlook" | "slack" | "discord" | "signal",
  summary: ConnectorSummary | null,
): { ready: boolean; label: string; reason: string } {
  if (!summary) {
    return {
      ready: false,
      label: "Connector not found",
      reason: "Connector setup is unavailable.",
    };
  }
  if (summary.status !== "connected") {
    return {
      ready: false,
      label: "Connector not connected",
      reason: `Configure and test ${summary.descriptor.name} before enabling delivery.`,
    };
  }
  switch (connectorId) {
    case "outlook": {
      const recipients = readConnectorConfigString(summary.config, "defaultRecipients");
      const count = recipients ? recipients.split(/[,\n;]/g).filter(Boolean).length : 0;
      return count > 0
        ? {
            ready: true,
            label: count === 1 ? "1 Outlook recipient" : `${count} Outlook recipients`,
            reason: "Outlook delivery ready.",
          }
        : {
            ready: false,
            label: "No default recipients",
            reason: "Set default Outlook recipients on the Connectors page.",
          };
    }
    case "slack": {
      const channel = readConnectorConfigString(summary.config, "defaultChannel");
      const label =
        readConnectorConfigString(summary.config, "defaultChannelLabel") ??
        channel;
      return channel
        ? { ready: true, label: label ?? "Slack channel", reason: "Slack delivery ready." }
        : {
            ready: false,
            label: "No default channel",
            reason: "Set a default Slack channel on the Connectors page.",
          };
    }
    case "discord": {
      const label =
        readConnectorConfigString(summary.config, "defaultTargetLabel") ??
        "Discord webhook";
      return { ready: true, label, reason: "Discord delivery ready." };
    }
    case "signal": {
      const account = readConnectorConfigString(summary.config, "account");
      const recipient = readConnectorConfigString(summary.config, "defaultRecipient");
      const label =
        readConnectorConfigString(summary.config, "defaultRecipientLabel") ??
        "Signal recipient";
      return account && recipient
        ? { ready: true, label, reason: "Signal delivery ready." }
        : {
            ready: false,
            label: "No default Signal recipient",
            reason: "Set the Signal account and default recipient on the Connectors page.",
          };
    }
  }
}

function readConnectorConfigString(
  config: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = config[key];
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : undefined;
}

function readWhatsAppTargetFromConnectorConfig(
  config: Record<string, unknown>,
): {
  type: WhatsAppWebRecipientType;
  recipient: string;
  label: string;
} {
  const type = inferWhatsAppRecipientType(
    typeof config.defaultRecipientType === "string"
      ? config.defaultRecipientType
      : undefined,
    typeof config.defaultRecipient === "string"
      ? config.defaultRecipient
      : undefined,
  );
  const recipient =
    typeof config.defaultRecipient === "string"
      ? config.defaultRecipient.trim()
      : "";
  const label =
    typeof config.defaultRecipientLabel === "string" &&
    config.defaultRecipientLabel.trim()
      ? config.defaultRecipientLabel.trim()
      : undefined;

  if (type === "self" || recipient === "self" || !recipient) {
    return { type: "self", recipient: "self", label: label ?? "My WhatsApp" };
  }
  if (type === "group") {
    return { type, recipient, label: label ?? "WhatsApp group" };
  }
  return { type, recipient, label: label ?? "WhatsApp recipient" };
}

function buildAgentWhatsAppTarget(
  type: WhatsAppWebRecipientType,
  recipient: string,
  label: string,
  groups: WhatsAppWebGroupRef[],
): {
  type: WhatsAppWebRecipientType;
  recipient: string;
  label: string;
} {
  if (type === "self") {
    return { type, recipient: "self", label: "My WhatsApp" };
  }
  const value = recipient.trim();
  if (type === "group") {
    const group = groups.find((entry) => entry.id === value);
    const fallbackLabel = label.trim() || "WhatsApp group";
    return {
      type,
      recipient: value,
      label: group?.subject ?? fallbackLabel,
    };
  }
  return {
    type,
    recipient: value,
    label: "WhatsApp recipient",
  };
}

function stableDeliveryKey(delivery: unknown): string {
  return JSON.stringify(sortSerializable(delivery ?? null));
}

function parseDeliveryKey<T>(key: string): T | null {
  return JSON.parse(key) as T | null;
}

function sortSerializable(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortSerializable);
  }
  if (!value || typeof value !== "object") {
    return value;
  }
  return Object.fromEntries(
    Object.keys(value as Record<string, unknown>)
      .sort()
      .map((key) => [
        key,
        sortSerializable((value as Record<string, unknown>)[key]),
      ]),
  );
}

function inferWhatsAppRecipientType(
  type: unknown,
  recipient: string | undefined,
): WhatsAppWebRecipientType {
  if (type === "self" || type === "group" || type === "manual") return type;
  if (!recipient || recipient === "self") return "self";
  if (recipient.endsWith("@g.us")) return "group";
  return "manual";
}

function ToggleRow({
  label,
  checked,
  disabled = false,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-3 text-sm text-[var(--color-text-soft)]">
      <span>{label}</span>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="h-4 w-4 accent-[var(--color-accent)] disabled:opacity-60"
      />
    </label>
  );
}

function ChoiceButton({
  active,
  label,
  detail,
  onClick,
}: {
  active: boolean;
  label: string;
  detail: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-md px-3 py-2 text-left ring-1 transition-colors ${
        active
          ? "bg-[var(--color-accent-soft)] text-[var(--color-accent)] ring-[var(--color-accent)]/30"
          : "bg-[var(--color-bg-raised)] text-[var(--color-text-soft)] ring-[var(--color-border-soft)] hover:bg-[var(--color-surface-hover)]"
      }`}
    >
      <div className="text-sm font-medium">{label}</div>
      <div className="mt-0.5 truncate text-xs opacity-75">{detail}</div>
    </button>
  );
}

/** Where the report of a run with no organization goes, from the agent's saved delivery rules. */
function noOrganizationReportLine(destinations: { mayGo: string[]; skipped: string[]; noTarget: string[] }): string {
  const list = (names: string[]) =>
    names.length <= 1 ? names[0] ?? "" : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  const sent = destinations.mayGo.length > 0
    ? `Saved delivery rules can send its report to ${list(destinations.mayGo)}.`
    : "No saved delivery rule sends its report.";
  const skipped = destinations.skipped.length > 0
    ? ` ${list(destinations.skipped)} ${destinations.skipped.length === 1 ? "is" : "are"} skipped: ${destinations.skipped.length === 1 ? "it posts" : "they post"} with an organization's Microsoft sign-in.`
    : "";
  const notSetUp = destinations.noTarget.length > 0
    ? ` ${list(destinations.noTarget)} ${destinations.noTarget.length === 1 ? "has" : "have"} no destination set, so nothing is sent there.`
    : "";
  return `${sent}${skipped}${notSetUp}`;
}

/** What Run again keeps from the original run when it opens the preflight. */
export interface RerunChoice {
  skillQuestion?: string;
  chatParentRunId?: string;
  fromNewChat?: boolean;
  source?: StartRunOptions["source"];
  undoRunId?: string;
  tenantId?: string;
  providerId?: ProviderId;
  model?: string;
  /** Set by Run with <provider> on a run the local model could not fit (mockup 36, section F). */
  modelFit?: ModelFitIssue;
  /** The failed run was a dry run; a model fit rerun keeps it one. */
  dryRun?: boolean;
  /** Run again of a model fit rerun: it keeps the endpoint binding, and the on-device check when it ran here. */
  safeguards?: { onDevice: boolean };
}

function isRunProviderReady(provider: ProviderSummary | undefined): boolean {
  return Boolean(provider && isProviderImplemented(provider.id) &&
    (provider.status === "connected" || (provider.id === "azure-openai" && provider.status === "available")));
}

function RunPreflightModal({
  dryRun,
  fromNewChat,
  undoFromRuns,
  inactivityBands,
  open,
  skill,
  returnFocusTo,
  agent,
  activeTenant,
  providerName,
  providerId,
  providerIsLocal,
  pairedInference,
  requestedScopes,
  organizationName,
  organizationInactive = false,
  hasOrganizations = false,
  model,
  modelLabel,
  deliverySaving,
  starting = false,
  destinationState,
  onDeviceModelMissing,
  missingModel,
  onConnect,
  onChooseOrganization,
  providerReady = true,
  providerStatusDetail,
  startError,
  onOpenProviderSettings,
  onClose,
  onFinishLater,
  reviewedPermissions,
  onConfirm,
  onChooseDryRun,
  modelFit,
  settingsCheckSlug,
  settingsCheckLoading,
  settingsCheckValues,
  onFixSettings,
}: {
  returnFocusTo: RefObject<HTMLElement | null>;
  skill?: SkillReview;
  fromNewChat?: boolean;
  undoFromRuns?: boolean;
  inactivityBands?: string;
  settingsCheckSlug?: string;
  settingsCheckLoading?: boolean;
  settingsCheckValues?: Record<string, unknown> | null;
  onFixSettings?: (field?: string) => void;
  /** This run moves off the local model that could not fit the last one: say why, and that it is this run only. */
  modelFit?: ModelFitIssue | undefined;
  /** The run's provider can start a run now. */
  providerReady?: boolean;
  providerStatusDetail?: string | undefined;
  /** Why the last Start was refused; shown inside the review with a recovery action. */
  startError?: string | null;
  onOpenProviderSettings?: () => void;
  organizationName?: string | undefined;
  /** The run is pinned to an organization that is not the active one. */
  organizationInactive?: boolean;
  hasOrganizations?: boolean;
  onConnect?: () => void;
  onChooseOrganization?: () => void;
  dryRun: boolean;
  open: boolean;
  agent: { name: string; mode: "read" | "write"; scopes: string[]; services?: ServiceId[]; schedule?: unknown; connectors?: readonly unknown[]; graphOperations?: readonly unknown[]; delivery?: AgentSummary["delivery"] };
  activeTenant: TenantRecord | undefined;
  providerName: string;
  providerId: ProviderId;
  providerIsLocal: boolean;
  pairedInference?: string | undefined;
  requestedScopes: RequestedScope[];
  model: string | undefined;
  /** What the model is called on screen, such as "Copilot Fusion High". */
  modelLabel?: string | undefined;
  deliverySaving: boolean;
  /** A start from this review is being admitted; Start stays disabled until it returns. */
  starting?: boolean;
  /** A model fit rerun is still reading, or could not read, where its provider is reached, or its hosted provider names no model. */
  onDeviceModelMissing?: boolean;
  destinationState?: "pending" | "failed" | "no-model" | "model-gone" | "on-device-model-missing" | "refused";
  /** The model a model fit rerun named that its provider no longer reports. */
  missingModel?: string | undefined;
  onClose: () => void;
  onFinishLater?: (() => void) | undefined;
  reviewedPermissions?: boolean;
  onConfirm: () => void;
  onChooseDryRun?: (() => void) | undefined;
}) {
  const needs = agentNeeds(agent, activeTenant, hasOrganizations);
  const isSkill = Boolean(skill);
  const isolation = useSkillStatus(open && isSkill);
  const accessAction = needs.action.kind === "connect-service" || needs.action.kind === "add-part" ? needs.action : null;
  // Scopes the services cannot account for block the run, as in preflight.
  const scopeBlockCopy = unmappedScopesCopy(agent.scopes) ?? uncoveredScopesCopy(agent);
  // Report destinations depend on which connectors are set up.
  // null while loading, "failed" when the list could not be read: a failed
  // load is never treated as "nothing is set up".
  const [connectors, setConnectors] = useState<ConnectorSummary[] | null | "failed">(null);
  useEffect(() => {
    if (!open || isSkill) return;
    let cancelled = false;
    setConnectors(null);
    void Promise.resolve(window.openAdminOS?.listConnectors?.() ?? [])
      .then((list) => {
        if (!cancelled) setConnectors(list);
      })
      .catch(() => {
        if (!cancelled) setConnectors("failed");
      });
    return () => {
      cancelled = true;
    };
  }, [open, isSkill]);
  // Only an agent that calls no service API runs without an organization.
  const serviceFree = needs.serviceFree;
  const neededTitles = agentServiceIds(agent).map((id) => serviceById(id).title);
  const canStart =
    (!skill || (isolation.status?.ready === true && validSkillQuestion(skill.question))) &&
    (Boolean(activeTenant) || serviceFree) &&
    providerReady &&
    !organizationInactive &&
    !deliverySaving &&
    destinationState === undefined &&
    !accessAction &&
    !scopeBlockCopy;
  const [check, setCheck] = useState<AgentSettingsPrecheck>();
  const [checkRetry, retryCheck] = useState(0);
  const tenantId = activeTenant?.id ?? null;
  useEffect(() => {
    setCheck(undefined);
    if (!open || !canStart || !settingsCheckSlug) return;
    let cancelled = false;
    const fallback = "The organization check could not run. Retry or check the connection.";
    void (window.openAdminOS?.precheckAgent(settingsCheckSlug, tenantId, settingsCheckValues ?? null) ?? Promise.resolve(null))
      .then(result => { if (!cancelled) setCheck(result ?? { ok: false, error: { message: fallback } }); })
      .catch(error => { if (!cancelled) setCheck({ ok: false, error: agentSettingError(error) }); });
    return () => { cancelled = true; };
  }, [open, canStart, settingsCheckSlug, tenantId, settingsCheckValues, checkRetry]);
  const settingsCanStart = !settingsCheckLoading && (!settingsCheckSlug || check?.ok === true);
  const reviewBody = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open || !check) return;
    const dialog = reviewBody.current?.closest("[role=dialog]");
    const focused = document.activeElement;
    if (focused === dialog || focused === dialog?.querySelector(`button[aria-label="${COMMON_COPY.actions.close}"]`)) {
      reviewBody.current?.querySelector<HTMLButtonElement>("[data-autofocus]:not([disabled])")?.focus();
    }
  }, [open, check]);
  const firstNeeded = agentServiceIds(agent)[0];
  const neededText = neededTitles.length > 0 ? formatServiceList(neededTitles) : "Microsoft 365";
  // Why a model fit rerun cannot start yet; Start and Try again wait for the same thing.
  const fitHint =
    destinationState === "model-gone" ? MODEL_FIT_COPY.modelGone(missingModel ?? "", providerName)
    : destinationState === "on-device-model-missing" ? MODEL_FIT_COPY.onDeviceModelMissing(providerName, model)
    : destinationState === "no-model" ? MODEL_FIT_COPY.modelMissing(providerName)
    : destinationState === "refused" ? MODEL_FIT_COPY.reviewAgain
    : destinationState === "failed" ? MODEL_FIT_COPY.destinationFailed(providerName)
    : destinationState === "pending" ? MODEL_FIT_COPY.destinationPending(providerName)
    : undefined;
  // One blocker at a time, the first that stops this run. Its fix is the
  // only filled button in the review.
  const blocker: PreflightBlocker | null = startError
    ? {
        tone: "danger",
        title: "The run did not start.",
        body: startError,
        ...(fitHint || !canStart || !settingsCanStart ? {} : { primary: { label: "Try again", onClick: onConfirm } }),
        ...(onOpenProviderSettings ? { secondary: { label: "Open provider settings", onClick: onOpenProviderSettings } } : {}),
        hint: fitHint ?? (skill && !providerReady
          ? starting ? "Checking on-device models…" : "Choose an on-device model to start."
          : "Fix the reason above, then try again."),
      }
    : !activeTenant && !serviceFree
      ? {
          tone: "neutral",
          ...(firstNeeded ? { serviceId: firstNeeded } : {}),
          title: `Needs ${neededText} in an active organization`,
          body: hasOrganizations
            ? `No organization is active, so this agent has nothing to read. Connect ${neededTitles[0] ?? "Microsoft 365"}, or switch to an organization that has it.`
            : `No organization is active, so this agent has nothing to read. Connect ${neededTitles[0] ?? "Microsoft 365"} to add an organization.`,
          ...(onConnect ? { primary: { label: `Connect ${neededTitles[0] ?? "Microsoft 365"}`, onClick: onConnect } } : {}),
          ...(hasOrganizations && onChooseOrganization ? { secondary: { label: "Choose organization", onClick: onChooseOrganization } } : {}),
          hint: `Connect ${neededTitles[0] ?? "Microsoft 365"} to start this run.`,
        }
      : organizationInactive
        ? {
            tone: "neutral",
            title: `Set up for ${organizationName ?? activeTenant?.displayName ?? "the original organization"}`,
            body: `This run is set up for ${organizationName ?? activeTenant?.displayName ?? "the original organization"}, which is not the active organization. Switch to it in the organization menu to start it there.`,
            ...(onChooseOrganization ? { primary: { label: "Choose an organization", onClick: onChooseOrganization } } : {}),
            hint: `Switch to ${organizationName ?? activeTenant?.displayName ?? "the original organization"} to start this run.`,
          }
        : skill && !providerReady
          ? {
              tone: "neutral",
              title: "Choose an on-device model",
              body: skill.models.length
                ? "The selected model cannot run this skill on this device. Choose a local model below."
                : "Set up a local model, then refresh providers and return to the review. Hosted models and paired computers cannot run this skill.",
              ...(onOpenProviderSettings && !skill.models.length ? { primary: { label: "Open provider settings", onClick: onOpenProviderSettings } } : {}),
              hint: "Choose an on-device model to start.",
            }
        : !providerReady
          ? {
              tone: "neutral",
              title: `${providerName} is not ready to run this agent.`,
              body: `${providerStatusDetail ? `${providerStatusDetail} ` : ""}Choose or start a model in provider settings, then start the run.`,
              ...(onOpenProviderSettings ? { primary: { label: "Open provider settings", onClick: onOpenProviderSettings } } : {}),
              hint: "Start a model to start this run.",
            }
          : scopeBlockCopy
            ? { tone: "danger", title: "This agent cannot start as declared.", body: scopeBlockCopy, hint: "Fix the agent's declared permissions to start it." }
            : accessAction
              ? {
                  tone: "neutral",
                  serviceId: accessAction.serviceId,
                  title: accessAction.kind === "connect-service"
                    ? `Needs ${serviceById(accessAction.serviceId).title}`
                    : `Needs ${partLabel(servicePartById(accessAction.partId)!)}`,
                  body: "Review the access this agent needs in the active organization.",
                  ...(onConnect ? { primary: { label: accessAction.label, onClick: onConnect } } : {}),
                  hint: "Add the required access to start this run.",
                }
              : fitHint && destinationState !== "pending"
                ? {
                    tone: "neutral",
                    title: "The reviewed model is unavailable for this run",
                    body: fitHint,
                    ...(onOpenProviderSettings ? { primary: { label: "Open provider settings", onClick: onOpenProviderSettings } } : {}),
                    hint: "Check the reviewed provider and model.",
                  }
              : check?.ok === false
                ? {
                    tone: "neutral",
                    title: "Check agent settings",
                    announce: true,
                    body: check.error.message,
                    primary: check.error.field && onFixSettings
                      ? { label: "Fix in settings", onClick: () => onFixSettings(check.error.field) }
                      : { label: "Retry check", onClick: () => retryCheck(count => count + 1) },
                    hint: "Check the agent settings to start this run.",
                  }
                : null;
  const hint = blocker?.hint ?? (deliverySaving ? "Saving connector delivery changes before the run starts." : fitHint);
  const locationDetail = providerDataLocationDetail({ id: providerId });
  const changes = dryRun
    ? "None. This run only prepares a plan. Graph writes, connector changes and automatic result delivery are blocked."
    : agent.mode === "write"
      ? "Pauses for a diff and typed confirmation before anything is applied."
      : "None. This agent cannot change tenant state.";
  const actions = (
    <div className={`flex flex-wrap items-center justify-end gap-2 ${skill ? "border-t border-[var(--color-border-soft)] px-6 py-4" : "pt-1"}`}>
      {hint && !canStart ? <p className="mr-auto text-sm text-[var(--color-text-muted)]">{hint}</p> : null}
      {onFinishLater ? <Button variant="ghost" disabled={starting} onClick={onFinishLater}>Finish later</Button> : null}
      <Button variant="ghost" onClick={onClose}>
        Cancel
      </Button>
      <Button variant={canStart && settingsCanStart ? "primary" : "secondary"} disabled={!canStart || !settingsCanStart || starting} data-autofocus={canStart && settingsCanStart ? true : undefined} onClick={onConfirm}>
        {deliverySaving ? "Saving delivery…" : dryRun ? "Start dry run" : agent.mode === "write" ? "Prepare changes" : "Start run"}
      </Button>
      {onChooseDryRun ? (
        <Button variant="secondary" disabled={starting} onClick={() => {
          const focusTarget = reviewBody.current?.querySelector<HTMLButtonElement>("[data-autofocus]:not([disabled])")
            ?? reviewBody.current?.closest("[role=dialog]")?.querySelector<HTMLButtonElement>(`button[aria-label="${COMMON_COPY.actions.close}"]`);
          focusTarget?.focus();
          onChooseDryRun();
        }}>Dry run</Button>
      ) : null}
    </div>
  );
  return (
    <Modal open={open} onClose={onClose} size="md" returnFocusTo={returnFocusTo} {...(blocker ? { ariaDescribedBy: PREFLIGHT_BLOCKER_ID } : {})}>
      <ModalHeader
        title={dryRun ? "Review dry run" : "Review run"}
        focusHeading={Boolean(onFinishLater)}
        subtitle={agent.name}
        onClose={onClose}
      />
      <div ref={reviewBody} className={`min-h-0 space-y-4 overflow-y-auto px-6 pt-4 ${skill ? "" : "pb-6"}`}>
        {reviewedPermissions && canStart && !blocker ? <p role="status">Required permissions are granted.</p> : null}
        {!blocker && settingsCheckSlug && <p role="status" className="rounded-lg bg-[var(--color-surface)] px-3 py-2 text-base">
          {check?.ok
            ? `Ready: ${check.actionsCount} ${check.actionsCount === 1 ? "change" : "changes"} would be created.${check.approvers === undefined ? "" : ` Verified approvers: ${check.approvers}.`}`
            : `Checking settings against ${organizationName ?? activeTenant?.displayName ?? "the active organization"}…`}
        </p>}
        {blocker ? <PreflightBlockerBlock blocker={blocker} /> : null}
        {skill && <SkillQuestion value={skill.question} onChange={skill.onQuestion} disabled={starting} />}
        {modelFit && (modelFit.providerId !== providerId || modelFit.model !== model) ? (
          <p data-model-fit-reason="" className="rounded-lg bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-soft)] ring-1 ring-[var(--color-border)]">
            {MODEL_FIT_COPY.runReason(modelFit, modelFitModelName(modelFit), providerIsLocal ? (modelLabel ?? model ?? providerName) : PROVIDER_TOOL_NAMES[providerId] ?? providerName)}
          </p>
        ) : null}
        <dl className="preflight-facts" aria-label="What this run uses">
          <PreflightFact label="Organization">
            {activeTenant && !(skill && serviceFree) ? organizationName ?? activeTenant.displayName : serviceFree ? "None needed" : "None active"}
          </PreflightFact>
          {fromNewChat ? <PreflightFact label="Result">Open Runs to find this result. This agent starts outside a saved conversation.</PreflightFact> : null}
          {undoFromRuns ? <PreflightFact label="Undo">Review the removal in Runs. This will not restore the deleted conversation.</PreflightFact> : null}
          {inactivityBands ? <PreflightFact label="Thresholds">{inactivityBands}. Uses the agent settings. The chat question does not change them.</PreflightFact> : null}
          <PreflightFact label="Reads">
            {serviceFree ? null : (
              <span className="mr-1.5 inline-flex translate-y-[3px] gap-1" aria-hidden="true">
                {agentServiceIds(agent).map((id) => (
                  <ServiceMark key={id} serviceId={id} size="sm" off={!activeTenant || serviceStatus(activeTenant, id) === "missing"} />
                ))}
              </span>
            )}
            {skill
              ? serviceFree ? "Built-in sample devices only. No Intune data is read." : "Intune device IDs, names, last sync times and compliance states."
              : serviceFree
              ? "Nothing. It reads no service data."
              : `${neededTitles.length > 0 ? formatServiceList(neededTitles) : "Microsoft 365 sign-in"}, ${agent.mode === "write" && !dryRun ? "read and write" : "read-only"}`}
          </PreflightFact>
          {skill && <PreflightFact label="Isolation"><SkillIsolation {...isolation} /></PreflightFact>}
          <PreflightFact label="Model">
            {skill ? (
              <SkillModelPicker skill={skill} providerId={providerId} model={model} disabled={starting} />
            ) : <>
            <span className="inline-flex items-center gap-1.5">
              <ProviderLogo provider={providerId} size={14} />
              {modelLabel ?? model ?? (onDeviceModelMissing ? "No on-device model available" : "Provider default")}
            </span>
            {model && modelTrustNote(providerId, model) ? (
              <span className="mt-0.5 block text-xs text-[var(--color-warning)]">{`${modelTrustNote(providerId, model)}.`}</span>
            ) : null}
            {onDeviceModelMissing ? null : pairedInference ? (
              <span className="mt-0.5 block text-xs text-[var(--color-success)]">{pairedInference}</span>
            ) : providerIsLocal ? (
              <span className="mt-0.5 block text-xs text-[var(--color-success)]">{`${providerName}. Prompts stay on this device.`}</span>
            ) : (
              <>
                <span className="mt-0.5 block text-xs text-[var(--color-warning)]">
                  {activeTenant
                    ? `${promptsGoTo({ id: providerId, name: providerName }, true)}, with agent context.`
                    : `${promptsGoTo({ id: providerId, name: providerName })}, with agent context. No organization is active, so no tenant data is included.`}
                </span>
                {locationDetail ? <span className="mt-0.5 block text-xs text-[var(--color-text-muted)]">{locationDetail}</span> : null}
              </>
            )}
            </>}
          </PreflightFact>
          {agent.scopes.length > 0 && !onFinishLater ? (
            <PreflightFact label="Permissions">
              <span className="block space-y-0.5 font-mono text-sm">
                {agent.scopes.map((scope) => (
                  <span key={scope} className="block break-all">{scopeLabel(scope, requestedScopes)}</span>
                ))}
              </span>
            </PreflightFact>
          ) : null}
          {!skill && !activeTenant && serviceFree ? (
            <PreflightFact label="Report">
              {connectors === "failed"
                ? "Where its report goes could not be checked: saved delivery rules may still send it. Review them in Connections, under Results go to."
                : connectors
                  ? noOrganizationReportLine(manualRunReportDestinations(agent, false, connectors))
                  : "Checking where its report goes."}
            </PreflightFact>
          ) : null}
          <PreflightFact label="Changes">{changes}</PreflightFact>
        </dl>
        {!skill && actions}
      </div>
      {skill && actions}
    </Modal>
  );
}

interface PreflightBlocker {
  tone: "neutral" | "danger";
  serviceId?: ServiceId;
  title: string;
  body: string;
  announce?: boolean;
  primary?: { label: string; onClick: () => void };
  secondary?: { label: string; onClick: () => void };
  hint: string;
}

const PREFLIGHT_BLOCKER_ID = "preflight-blocker";

/**
 * The one thing that stops this run, with its fix as the only filled
 * button. Not an alert: the dialog names it as its description, and its
 * fix takes focus when the dialog opens.
 */
function PreflightBlockerBlock({ blocker }: { blocker: PreflightBlocker }) {
  return (
    <div
      id={PREFLIGHT_BLOCKER_ID}
      // A refused start is announced; a standing blocker is the dialog's description.
      role={blocker.announce || blocker.tone === "danger" && blocker.title === "The run did not start." ? "alert" : undefined}
      data-tone={blocker.tone}
      className={`flex gap-3 rounded-lg px-4 py-3.5 ${
        blocker.tone === "danger"
          ? "bg-[var(--color-danger-soft)] ring-1 ring-inset ring-[var(--color-danger)]/25"
          : "bg-[var(--color-bg-raised)] ring-1 ring-inset ring-[var(--color-border-soft)]"
      }`}
    >
      {blocker.serviceId ? <ServiceMark serviceId={blocker.serviceId} size="lg" off /> : null}
      <div className="min-w-0 flex-1">
        <div className={`text-md font-medium ${blocker.tone === "danger" ? "text-[var(--color-danger)]" : "text-[var(--color-text)]"}`}>{blocker.title}</div>
        <p className="mt-0.5 text-sm leading-relaxed text-[var(--color-text-soft)]">{blocker.body}</p>
        {blocker.primary || blocker.secondary ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {blocker.primary ? <Button size="sm" variant="primary" data-autofocus onClick={blocker.primary.onClick}>{blocker.primary.label}</Button> : null}
            {blocker.secondary ? <Button size="sm" variant="secondary" onClick={blocker.secondary.onClick}>{blocker.secondary.label}</Button> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function scopeLabel(scope: string, requestedScopes: RequestedScope[]): string {
  const requested = requestedScopes.find((entry) => entry.name === scope);
  if (requested) return `${scope} · ${requested.mode}`;
  const known = GRAPH_SCOPE_LABELS[scope];
  return known ? `${scope} · ${known}` : scope;
}

const GRAPH_SCOPE_LABELS: Record<string, string> = {
  "Application.Read.All": "Read applications",
  "AuditLog.Read.All": "Read audit logs",
  "Device.Read.All": "Read devices",
  "DeviceManagementManagedDevices.Read.All": "Read Intune devices",
  "DeviceManagementManagedDevices.PrivilegedOperations.All": "Privileged Intune device actions",
  "Directory.Read.All": "Read directory",
  "Group.Read.All": "Read groups",
  "IdentityRiskyUser.Read.All": "Read risky users",
  "Organization.Read.All": "Read organization",
  "Policy.Read.All": "Read policies",
  "SecurityEvents.Read.All": "Read security events",
  "User.Read.All": "Read users",
  "User.ReadWrite.All": "Read and write users",
};

/** One fact of the run review: a term and its value on a hairline row. */
function PreflightFact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="preflight-fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function ModelCardBody({
  agent,
  providers,
  activeProviderId,
  activeModelByProviderId,
}: {
  agent: { preferredModel?: string };
  providers: ProviderSummary[];
  activeProviderId: ProviderId;
  activeModelByProviderId?: Partial<Record<ProviderId, string>>;
}) {
  const provider = providers.find((p) => p.id === activeProviderId);
  const installed = provider?.models ?? [];
  const preferred = agent.preferredModel;
  const resolvedModel = resolveRunModel({
    provider,
    activeModelByProviderId,
    preferredModel: preferred,
  });
  const resolved = resolvedModel.model;
  const source = modelSourceLabel(
    resolvedModel.source,
    provider?.name ?? activeProviderId,
  );

  const preferredButMissing =
    preferred && !installed.includes(preferred) && installed.length > 0;

  return (
    <>
      <div className="mt-3">
        <div className="font-mono text-base font-medium text-[var(--color-text)]">
          {resolved ?? "-"}
        </div>
        <div className="mt-0.5 text-xs text-[var(--color-text-muted)]">
          {source}
        </div>
      </div>
      {preferredButMissing && (
        <div className="mt-3 rounded-md bg-[var(--color-warning-soft)] px-3 py-2 ring-1 ring-[var(--color-warning)]/30">
          <div className="text-xs leading-relaxed text-[var(--color-text-soft)]">
            <span className="font-medium text-[var(--color-text)]">
              {preferred}
            </span>{" "}
            is the agent's preferred model but isn't installed for{" "}
            {provider?.name ?? activeProviderId}. Pull it with{" "}
            <span className="font-mono">{`ollama pull ${preferred}`}</span> to
            match the author's intent.
          </div>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-1.5">
        <Pill tone={providerForModel(provider, resolvedModel.model)?.isLocal ? "success" : "warning"}>
          {providerForModel(provider, resolvedModel.model)?.isLocal ? "Local" : "Hosted"}
        </Pill>
      </div>
    </>
  );
}

function modelSourceLabel(
  source: ReturnType<typeof resolveRunModel>["source"],
  providerName: string,
): string {
  if (source === "agent-preferred") return "Agent prefers this model (manifest)";
  if (source === "user-default") return `Your default for ${providerName}`;
  if (source === "provider-default") return `Provider default · ${providerName}`;
  if (source === "explicit") return "Selected for this run";
  return "No model installed for the active provider";
}

function FallbackScopesCard({ scopes, consentNote }: { scopes: string[]; consentNote: string }) {
  return (
    <Section title="Permissions">
      {scopes.length > 0 ? (
        <div className="divide-y divide-[var(--color-border-soft)]">
          {scopes.map((scope) => (
            <div key={scope} className="break-all py-2 font-mono text-sm text-[var(--color-text)]">
              {scope}
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-[var(--color-text-muted)]">No Microsoft Graph scopes declared.</p>
      )}
      <p className="mt-2 text-sm text-[var(--color-text-muted)]">{consentNote}</p>
    </Section>
  );
}

function SectionLabel({ children }: { children: string }) {
  return (
    <div className="text-xs font-medium text-[var(--color-text-muted)]">
      {children}
    </div>
  );
}

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatRelative(iso: string): string {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return iso;
  const diff = Date.now() - then;
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function formatDuration(run: RunRecord) {
  if (!run.startedAt || !run.finishedAt) return "-";
  const durationMs =
    new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime();
  if (Number.isNaN(durationMs) || durationMs < 0) return "-";
  return `${(durationMs / 1000).toFixed(1)}s`;
}

function updateRequiresNewerApp(agent: {
  compatibility?: { appVersion: string };
  updateAvailable?: { minAppVersion?: string; supported?: boolean };
}) {
  // The host reads nightly minimums exactly; use its answer when it gave one.
  if (typeof agent.updateAvailable?.supported === "boolean") return !agent.updateAvailable.supported;
  const min = agent.updateAvailable?.minAppVersion;
  const current = agent.compatibility?.appVersion;
  if (!min || !current) return false;
  return compareSemver(current, min) < 0;
}

function hasLicenseShortfall(
  required: "free" | "p1" | "p2",
  actual: "free" | "p1" | "p2" | "unknown" | undefined,
) {
  if (!actual || actual === "unknown") return false;
  const rank = { free: 0, p1: 1, p2: 2 } as const;
  return rank[actual] < rank[required];
}

function compareSemver(left: string, right: string): number {
  const l = left.split(".").map((part) => Number.parseInt(part, 10) || 0);
  const r = right.split(".").map((part) => Number.parseInt(part, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    const diff = (l[i] ?? 0) - (r[i] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

/**
 * Run delivery is six connector cards, and on an install with no
 * connectors set up each one renders its own "connect this first"
 * warning. That wall of near-identical warnings dominates the sidebar
 * and tells the admin nothing they can act on six times over. Collapse
 * it to a single entry point until this agent actually has delivery
 * configured.
 */
function DeliveryDisclosure({
  configured,
  children,
}: {
  configured: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(configured);
  if (open) {
    return (
      <Section title="Delivery">
      <div className="flex flex-col gap-4">
        {children}
        {!configured && (
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="self-start text-xs text-[var(--color-text-muted)] underline underline-offset-2 hover:text-[var(--color-text)]"
          >
            Hide delivery options
          </button>
        )}
      </div>
      </Section>
    );
  }
  return (
    <Section title="Delivery">
        <p className="text-sm leading-relaxed text-[var(--color-text-soft)]">
          Run reports stay in local history. You can also send them to Teams,
          WhatsApp, Outlook, Slack, Discord, or Signal once a connector is set up.
        </p>
        <Button
          className="mt-3"
          size="sm"
          variant="secondary"
          onClick={() => setOpen(true)}
        >
          Set up run delivery
        </Button>
    </Section>
  );
}
