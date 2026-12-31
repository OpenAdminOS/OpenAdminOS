import { ScheduleSuggestion } from "../components/ReusableCheck";
import { chatRunStatus, hasReviewableWriteOutcome, newChatRequestId, partialSystemApply } from "../shared/chat-runs";
import { isRbacAudit, RbacAuditResult } from "../components/RbacAuditResult";
import { isPortableSkill } from "@openadminos/agent-sdk";
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import { PageBody, PageHeader } from "../components/AppShell";
import { ActivityFeed } from "../components/ActivityFeed";
import { MarkdownPreview, stripMarkdownToPlainText } from "../components/MarkdownPreview";
import { DeviceHealthReport, isDeviceHealthResult } from "../components/DeviceHealthReport";
import { ResultPanel } from "../components/ResultPanel";
import { inactiveDeviceCount } from "../components/RunEvidence";
import { RunFailureRemediation } from "../components/RunFailureRemediation";
import { ModelFitNotice } from "../components/ModelFitNotice";
import { isOnDeviceModel, type ModelFitChoice, type ModelFitChoices } from "../shared/model-fit";
import { isOllamaKeptContextFailure, isReasoningWithoutAnswerRun } from "../shared/ollama-failure";
import { useModelFitChoices } from "../state/use-model-fit-choices";
import { RunProgressBar, RunStepTimeline } from "../components/RunProgress";
import { RunSection } from "../components/RunSection";
import { RoleVerification } from "../components/RoleVerification";
import { IncidentNotes } from "../components/IncidentNotes";
import { useToast } from "../components/Toast";
import { TenantTile } from "../components/TenantTile";
import { WritePlanRiskSummary } from "../components/WritePlanRiskSummary";
import {
  IconArrowLeft,
  IconBolt,
  IconChat,
  IconCheck,
  IconChevronDown,
  IconClock,
  IconCloud,
  IconCopy,
  IconDownload,
  IconHardDrive,
  IconPlay,
  IconShare,
  IconShield,
  IconWarning,
} from "../components/icons";
import {
  Badge,
  Button,
  IconButton,
  Menu,
  Section,
  StatusDot,
  type MenuEntry,
} from "../components/ui";
import { ORGANIZATION_COPY, RERUN_COPY, RUN_LOCATION_COPY, historicalRunProvider, isRunVerified, runVerificationLabel, pairedInferenceCopy, runLocationLabel, userFacingErrorReason, userFacingFailureReason } from "../copy";
import { Modal, ModalHeader } from "../components/Modal";
import { createPendingIntent } from "../setup/pending-intent";
import { useSetupFlow } from "../setup/SetupFlowContext";
import { copyTextToClipboard } from "../shared/clipboard";
import { formatAgentDisplayName } from "../shared/agent-display";
import {
  activeOrganizationOf,
  deriveTrustState,
  resolveOrganizations,
  splashtopRegion,
  type ModelFitIssue,
  type RunRecord,
  type TenantRecord,
  type WriteAction,
  type WritePlan,
  type WritePlanRiskFlag,
} from "../shared/openAdminOS";
import {
  runReportJson,
  runReportMarkdown,
  runReportPlaintext,
} from "../shared/runReport";
import { useAppState, useConversationsOptional } from "../state";
import { chatDraftSlot, readComposerDraft, writeChatDraft } from "../shared/chat-drafts";
import { incidentScope } from "../shared/incidents";
import { ipcErrorMessage } from "../shared/ipc-error";
import { runMetrics } from "../shared/run-metrics";
import type { RerunChoice } from "./AgentDetail";
import {
  agentNameForRun,
  formatDate,
  formatDuration,
  providerNameForRun,
  statusLabel,
  tenantNameForRun,
  triggerForRun,
} from "./Runs";

export default function RunResult() {
  const navigate = useNavigate();
  const location = useLocation();
  const { id } = useParams();
  const { state } = useAppState();
  const run = state.runs.find((candidate) => candidate.id === id);
  if (!run) {
    return <MissingRun onBack={() => navigate(`/runs${location.search}`, { state: location.state })} />;
  }
  return <RunResultPage key={run.id} run={run} />;
}

function RunResultPage({ run }: { run: RunRecord }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { state, startRun, confirmRun, rejectRun, cancelRun, setActiveOrganization } = useAppState();
  const { requireTenantAndProvider } = useSetupFlow();
  const toast = useToast();
  const [crossOrganization, setCrossOrganization] = useState(false);
  // The organization a Switch in the cross-organization dialog is moving
  // to; the rerun runs on the render where it is active, with fresh gates.
  const [rerunAfterSwitch, setRerunAfterSwitch] = useState<string | null>(null);
  const pendingRerunRef = useRef<string | null>(null);
  const proceedRerunRef = useRef<(() => void) | null>(null);
  // Set by Run with <provider> after a model fit failure, for the next rerun only.
  const rerunOverrideRef = useRef<RerunChoice | null>(null);
  const activeOrganizationId = activeOrganizationOf(state)?.id;

  const link = state.chatRunLinks?.find(entry => entry.tenantId === state.activeTenantId &&
    entry.tenantId === run.tenantId && entry.runId === run.id);
  const reviewRequest = useRef<{ parentRunId: string; id: string } | undefined>(undefined);
  const closeToRuns = () => navigate(`/runs${location.search}`, { state: location.state });

  const agent = state.installedAgents.find(
    (candidate) => candidate.slug === run.agentSlug,
  );
  const runTenant = run.tenantId
    ? state.tenants.find((tenant) => tenant.id === run.tenantId)
    : undefined;
  const currentProvider = state.providers.find((provider) => provider.id === run.providerId);
  const runProvider = historicalRunProvider(run, state.providers);
  const derivedTrust = deriveTrustState({
    provider: runProvider,
    activeTenant: runTenant,
    model: run.model,
  });
  const runTrust = run.providerId === "machines" ? { ...derivedTrust, detail: pairedInferenceCopy(runProvider) } : derivedTrust;
  // A sandbox run names the sandbox and its model; it never claims the
  // data stayed on this device.
  // Its locality, model and model server come from the run record, not
  // from this desktop's providers: the host refuses a model that is not
  // served on the sandbox itself.
  const sandbox = run.executedOn?.kind === "sandbox" ? run.executedOn : undefined;
  const trustDetail = sandbox ? RUN_LOCATION_COPY.ranOn(sandbox.name, sandbox.model) : runTrust.detail;
  const runIsLocal = sandbox ? true : runTrust.isLocal;
  const providerIsLocal = sandbox ? true : runProvider?.isLocal;
  const providerName = sandbox ? RUN_LOCATION_COPY.sandboxProvider(sandbox.name) : runProvider?.name ?? providerNameForRun(run, state.providers);
  const modelName = sandbox ? sandbox.model : run.model;
  const displayName = agent
    ? formatAgentDisplayName(agent)
    : agentNameForRun(run, state.installedAgents);
  const tenantName = tenantNameForRun(run, state.tenants);
  const isSystemRun = run.origin !== undefined;
  const requiresTeamReview = Boolean(
    run.officeContext && (agent?.mode === "write" || !runIsLocal),
  );

  // Team runs keep their own review. Older reasoning failures can recover the
  // issue from their saved cause or Ollama's own message.
  let modelFit: ModelFitIssue | undefined;
  if (run.status === "failed" && !sandbox && !isPortableSkill(run.agentSlug) && !isSystemRun && !run.officeContext && !run.ollamaOffDevice && runProvider && isOnDeviceModel(runProvider, run.model)) {
    if (isReasoningWithoutAnswerRun(run)) {
      if (currentProvider && isOnDeviceModel(currentProvider, run.model)) {
        modelFit = run.modelFit?.reason === "thinking-only"
          ? run.modelFit
          : { reason: "thinking-only", providerId: runProvider.id, ...(run.model ? { model: run.model } : {}) };
      }
    } else if (!isOllamaKeptContextFailure(run.error, run.failureReason)) {
      modelFit = run.modelFit;
    }
  }
  // Run again of a model fit rerun keeps its safeguards: the on-device check and the endpoint binding.
  const ownRerunChoice: RerunChoice = {
    ...(isPortableSkill(run.agentSlug) && typeof run.inputSettings?.question === "string"
      ? { skillQuestion: run.inputSettings.question } : {}),
    ...(run.providerId ? { providerId: run.providerId } : {}),
    ...(run.model ? { model: run.model } : {}),
    ...(!isPortableSkill(run.agentSlug) && (run.requireOnDeviceModel || run.providerEndpointBinding) ? { safeguards: { onDevice: run.requireOnDeviceModel === true } } : {}),
    ...(run.dryRun && (run.requireOnDeviceModel || run.providerEndpointBinding) ? { dryRun: true } : {}),
  };
  const { choices: fitChoices, checkingLocalContext } = useModelFitChoices({
    issue: modelFit, providers: state.providers, activeModelByProviderId: state.activeModelByProviderId, managedPolicy: state.managedPolicy,
  });

  const openRerunPreflight = (slug: string, runChoice: RerunChoice) => {
    const linked = link && !runChoice.undoRunId && run.tenantId === state.activeTenantId;
    navigate(`/agents/${encodeURIComponent(slug)}/confirm`, {
      state: { runChoice: linked ? { ...runChoice, chatParentRunId: run.id, tenantId: run.tenantId } : runChoice },
    });
  };

  // A rerun of a run from an organization that is not active asks first:
  // switch to that organization, or run in the active one.
  const runOrganization = run.tenantId
    ? resolveOrganizations(state).find((organization) => organization.connections.microsoft365?.tenantId === run.tenantId)
    : undefined;
  const activeOrganization = activeOrganizationOf(state);

  const reRun = () => {
    // Agent Team reviews its own assignments with their tenant.
    if (!requiresTeamReview && run.tenantId && run.tenantId !== state.activeTenantId) {
      setCrossOrganization(true);
      return;
    }
    proceedRerun();
  };

  const proceedRerun = () => {
    proceedRerunImpl();
  };
  // The latest render's rerun, set before the effect below reads it.
  useEffect(() => {
    proceedRerunRef.current = proceedRerun;
  });
  useEffect(() => {
    pendingRerunRef.current = rerunAfterSwitch;
    if (!rerunAfterSwitch || activeOrganizationId !== rerunAfterSwitch) return;
    pendingRerunRef.current = null;
    setRerunAfterSwitch(null);
    proceedRerunRef.current?.();
  }, [activeOrganizationId, rerunAfterSwitch]);
  // Leaving the page before the switch lands does not drop the rerun silently.
  useEffect(
    () => () => {
      if (pendingRerunRef.current) toast.info(RERUN_COPY.rerunNotContinued);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const proceedRerunImpl = () => {
    if (requiresTeamReview) {
      navigate(
        run.office?.personaId
          ? `/office?persona=${encodeURIComponent(run.office.personaId)}`
          : "/office",
      );
      return;
    }
    // An ordinary rerun opens the agent's preflight with the same provider
    // and model, so it names the organization and services it will use,
    // whether or not the original run had an organization. Run for real
    // and Team retries keep their own flows.
    if (run.status !== "planned" && !run.officeContext) {
      // Run with <provider> reruns on the chosen provider; the preflight is its accept step.
      const override = rerunOverrideRef.current;
      rerunOverrideRef.current = null;
      openRerunPreflight(run.agentSlug, override ?? ownRerunChoice);
      return;
    }
    if (
      !requireTenantAndProvider(
        createPendingIntent({
          kind: "agent-run",
          slug: run.agentSlug,
          ...(run.status === "planned" ? { runForRealOfRunId: run.id } : {}),
          ...(run.officeContext ? { retryOfRunId: run.id } : {}),
          ...(run.tenantId ? { tenantId: run.tenantId } : {}),
          ...(run.providerId ? { providerId: run.providerId } : {}),
          ...(run.model ? { model: run.model } : {}),
          // Run for real of a model fit dry run keeps its safeguards through setup.
          ...(run.requireOnDeviceModel || run.providerEndpointBinding ? { safeguards: { onDevice: run.requireOnDeviceModel === true } } : {}),
          returnTo: `/runs/${encodeURIComponent(run.id)}`,
        }),
      )
    ) {
      return;
    }
    const options: {
      chatRequestId?: string;
      runForRealOfRunId?: string;
      retryOfRunId?: string;
      tenantId?: string;
      providerId?: typeof run.providerId;
      model?: string;
    } = {};
    if (link) {
      if (reviewRequest.current?.parentRunId !== run.id) {
        reviewRequest.current = { parentRunId: run.id, id: newChatRequestId() };
      }
      options.chatRequestId = reviewRequest.current.id;
    }
    if (run.status === "planned") options.runForRealOfRunId = run.id;
    if (run.officeContext) options.retryOfRunId = run.id;
    if (run.tenantId) options.tenantId = run.tenantId;
    if (run.providerId) options.providerId = run.providerId;
    if (run.model) options.model = run.model;
    void startRun(run.agentSlug, options)
      .then((nextRun) => navigate(`/runs/${nextRun.id}`))
      .catch((error) =>
        toast.error(error instanceof Error ? error.message : String(error)),
      );
  };

  // Only an ordinary rerun can move to the active organization; Run for
  // real and Team retries stay with the run's own tenant.
  const ordinaryRerun = run.status !== "planned" && !run.officeContext;
  // Closing the dialog drops a Run with <provider> choice, so a later Run again uses the run's own provider.
  const closeCrossOrganization = () => {
    rerunOverrideRef.current = null;
    setCrossOrganization(false);
  };
  const crossOrganizationDialog = (
    <Modal open={crossOrganization} onClose={closeCrossOrganization} size="md">
      <ModalHeader
        title={RERUN_COPY.title(runOrganization?.name)}
        subtitle={displayName}
        onClose={closeCrossOrganization}
      />
      <div className="space-y-4 p-6">
        <p className="text-sm leading-relaxed text-[var(--color-text-soft)]">
          {RERUN_COPY.body(runOrganization?.name, activeOrganization?.name, ordinaryRerun)}
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={closeCrossOrganization}>Cancel</Button>
          {ordinaryRerun && activeOrganization ? (
            <Button
              variant="secondary"
              onClick={() => {
                setCrossOrganization(false);
                const override = rerunOverrideRef.current;
                rerunOverrideRef.current = null;
                openRerunPreflight(run.agentSlug, override ?? ownRerunChoice);
              }}
            >
              {RERUN_COPY.runInActive(activeOrganization.name)}
            </Button>
          ) : null}
          {runOrganization ? (
            <Button
              variant="primary"
              onClick={() => {
                setCrossOrganization(false);
                // The rerun continues once the switch reaches the app state:
                // this closure still sees the organization before the switch.
                const target = runOrganization.id;
                setRerunAfterSwitch(target);
                void setActiveOrganization(target).catch((caught) => {
                  pendingRerunRef.current = null;
                  rerunOverrideRef.current = null;
                  setRerunAfterSwitch(null);
                  toast.error(
                    ORGANIZATION_COPY.switchFailed(
                      userFacingErrorReason(caught instanceof Error ? caught.message : String(caught)) ?? "",
                    ),
                  );
                });
              }}
            >
              {RERUN_COPY.switchTo(runOrganization.name)}
            </Button>
          ) : null}
        </div>
      </div>
    </Modal>
  );

  const switchToRunOrganization = (organizationId: string) => {
    void setActiveOrganization(organizationId).catch((caught) =>
      toast.error(ORGANIZATION_COPY.switchFailed(
        userFacingErrorReason(caught instanceof Error ? caught.message : String(caught)) ?? "",
      )),
    );
  };
  if (run.status === "awaiting-confirmation" || run.status === "planned") {
    return (
      <>
      {crossOrganizationDialog}
      <ConfirmationPage
        key={JSON.stringify([run.id, run.status, run.plan, run.riskAssessment])}
        run={run}
        displayName={displayName}
        tenant={runTenant}
        tenantName={tenantName}
        trustDetail={trustDetail}
        providerIsLocal={providerIsLocal === true}
        onBack={closeToRuns}
        onConfirm={confirmRun}
        onReject={rejectRun}
        onRunForReal={reRun}
        inactiveOrganization={
          run.status === "awaiting-confirmation" && Boolean(run.tenantId) && run.tenantId !== state.activeTenantId
            ? { name: runOrganization?.name ?? tenantName, ...(runOrganization ? { id: runOrganization.id } : {}) }
            : undefined
        }
        onSwitchOrganization={switchToRunOrganization}
      />
      </>
    );
  }

  return (
    <>
    {crossOrganizationDialog}
    <RunPage
      canUpdate={!!agent?.updateAvailable && agent.updateAvailable.supported !== false}
      key={run.id}
      run={run}
      displayName={displayName}
      tenantName={tenantName}
      providerName={providerName}
      providerIsLocal={providerIsLocal}
      modelName={modelName}
      trustDetail={trustDetail}
      activeTenantId={state.activeTenantId}
      organizationName={runOrganization?.name ?? tenantName}
      tenants={state.tenants}
      isSystemRun={isSystemRun}
      rerunLabel={requiresTeamReview ? "Review in Agent Team" : "Run again"}
      onBack={closeToRuns}
      onRerun={() => {
        rerunOverrideRef.current = null;
        reRun();
      }}
      {...(modelFit && fitChoices
        ? {
            modelFit: {
              issue: modelFit,
              choices: fitChoices,
              checkingLocalContext,
              onChoose: (choice: ModelFitChoice) => {
                rerunOverrideRef.current = {
                  providerId: choice.providerId,
                  ...(choice.model ? { model: choice.model } : {}),
                  modelFit,
                  ...(choice.isLocal ? { safeguards: { onDevice: true } } : {}),
                  ...(run.dryRun ? { dryRun: true } : {}),
                };
                reRun();
              },
              onOpenProviders: () => navigate("/settings/providers"),
            },
          }
        : {})}
      onCancel={() => cancelRun(run.id)}
      onSwitchOrganization={runOrganization ? () => switchToRunOrganization(runOrganization.id) : undefined}
      onStartUndo={() => {
        openRerunPreflight(run.agentSlug, {
          ...ownRerunChoice,
          undoRunId: run.id,
          tenantId: run.tenantId,
        });
      }}
      onRetargetCurrent={() => {
        if (!run.officeContext) {
          openRerunPreflight(run.agentSlug, {});
          return;
        }
        if (
          !requireTenantAndProvider(
            createPendingIntent({
              kind: "agent-run",
              slug: run.agentSlug,
              ...(state.activeTenantId
                ? { tenantId: state.activeTenantId }
                : {}),
              returnTo: `/runs/${encodeURIComponent(run.id)}`,
            }),
          )
        ) {
          return;
        }
        const options: { tenantId?: string } = {};
        if (state.activeTenantId) options.tenantId = state.activeTenantId;
        void startRun(run.agentSlug, options)
          .then((nextRun) => navigate(`/runs/${nextRun.id}`))
          .catch((error) =>
            toast.error(error instanceof Error ? error.message : String(error)),
          );
      }}
    />
    </>
  );
}

function MissingRun({ onBack }: { onBack: () => void }) {
  return (
    <>
      <PageHeader title="Run not found" breadcrumb={<BackToRuns onClick={onBack} />} />
      <PageBody>
        <div className="rounded-[10px] bg-[var(--color-surface)] px-6 py-8 text-base text-[var(--color-text-muted)] ring-1 ring-[var(--color-border)]">
          Run records are stored locally in this app profile. This record may
          have been removed or created in another profile.
        </div>
      </PageBody>
    </>
  );
}

function AskAboutRun({ run, tenant }: { run: RunRecord; tenant: TenantRecord }) {
  const conversations = useConversationsOptional();
  const navigate = useNavigate();
  const toast = useToast();
  const [opening, setOpening] = useState(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const devices = run.agentSlug === "find-inactive-devices";
  if (run.status !== "completed" || run.dryRun || run.plan || run.origin || run.office ||
      run.officeContext || run.attestedBy || run.executedOn?.kind === "sandbox" || run.confirmedAt ||
      run.briefSource?.mode === "write" || (devices ? inactiveDeviceCount(run) === 0 : !runMetrics(run))) return null;

  const open = async () => {
    if (opening) return;
    if (!run.briefSource && !(devices && run.chatSource)) {
      toast.info("This older result has no saved account and connection. Choose Run again, then ask about the new result.", null);
      return;
    }
    setOpening(true);
    try {
      const result = await window.openAdminOS?.openRunConversation?.(run.id);
      if (!mounted.current) return;
      if (!result || result.preview.runId !== run.id || result.preview.tenantId !== tenant.id ||
          result.conversation.tenantId !== tenant.id || result.preview.conversationId !== result.conversation.id) {
        throw new Error("Could not verify the conversation. Reopen this run in its original organization.");
      }
      const { conversation, preview } = result;
      const slot = chatDraftSlot(conversation.id, tenant);
      const draft = readComposerDraft(slot);
      // Keep any previous deselections, including an empty selection. Chat
      // verifies the digest again before showing the attachment or sending.
      if (!draft.selection && !draft.text) {
        const rowIds = (preview.summary?.fields ?? preview.rows).map(row => row.key);
        writeChatDraft(slot, "", { runId: run.id, digest: preview.digest, rowIds });
        if (readComposerDraft(slot).selection?.digest !== preview.digest) {
          throw new Error("Could not save the selection on this device. Reopen the app and try again.");
        }
      } else if (draft.selection?.runId !== run.id) {
        toast.info("Your existing draft was kept. Finish or clear it, then open the run again to attach this result.", null);
      }
      if (conversations) {
        conversations.upsertConversation(conversation);
        conversations.openConversation(conversation.id);
      } else navigate("/chat/" + encodeURIComponent(conversation.id));
    } catch (error) {
      if (mounted.current) toast.error(userFacingErrorReason(ipcErrorMessage(error)) ??
        "Could not open this result in Chat. Check the original connection and run the check again.");
    } finally {
      if (mounted.current) setOpening(false);
    }
  };
  return <Button variant="secondary" size="sm" leadingIcon={<IconChat size={14} />}
    disabled={opening} onClick={() => void open()}>{opening ? "Opening Chat…" : "Ask about this result"}</Button>;
}

function RunPage({
  run,
  canUpdate,
  displayName,
  tenantName,
  providerName,
  providerIsLocal,
  modelName,
  trustDetail,
  activeTenantId,
  organizationName,
  tenants,
  isSystemRun,
  rerunLabel,
  onBack,
  onRerun,
  onCancel,
  onSwitchOrganization,
  onStartUndo,
  onRetargetCurrent,
  modelFit,
}: {
  /** The run failed because the local model could not fit it; its alternatives. */
  modelFit?: {
    issue: ModelFitIssue;
    choices: ModelFitChoices;
    checkingLocalContext: boolean;
    onChoose: (choice: ModelFitChoice) => void;
    onOpenProviders: () => void;
  };
  run: RunRecord;
  canUpdate?: boolean;
  displayName: string;
  tenantName: string;
  providerName: string;
  /** Undefined when the run recorded no provider. */
  providerIsLocal: boolean | undefined;
  modelName: string | undefined;
  trustDetail: string;
  activeTenantId?: string;
  organizationName: string;
  tenants: TenantRecord[];
  isSystemRun: boolean;
  rerunLabel: string;
  onBack: () => void;
  onRerun: () => void;
  onCancel: () => Promise<RunRecord>;
  onSwitchOrganization?: () => void;
  onStartUndo: () => void;
  onRetargetCurrent: () => void;
}) {
  const navigate = useNavigate();
  const activeTenant = tenants.find(tenant => tenant.id === activeTenantId);
  const hardenerFailure = run.agentSlug === "intune-rbac-hardener" && run.status === "failed" && run.error;
  const failingField = run.errorField ?? (typeof hardenerFailure === "string" && /^Step ".+" is unavailable for automation/.test(hardenerFailure) ? "steps" : undefined);
  const configurePath = "/agents/intune-rbac-hardener?action=configure" + (failingField ? `&field=${encodeURIComponent(failingField)}` : "");
  const updateAndRetry = canUpdate && run.status === "failed" && !isSystemRun ? (
    <Button size="sm" variant="secondary" onClick={() => navigate(`/agents/${encodeURIComponent(run.agentSlug)}?action=update-retry`, {
      state: { runChoice: { tenantId: run.tenantId, providerId: run.providerId, model: run.model, dryRun: run.dryRun } },
    })}>Update and retry</Button>
  ) : null;
  const live = run.status === "queued" || run.status === "running";
  const toast = useToast();
  const [cancelling, setCancelling] = useState(false);
  const cancel = () => {
    if (cancelling) return;
    setCancelling(true);
    onCancel()
      .catch((error: unknown) => {
        const reason = userFacingErrorReason(
          error instanceof Error ? error.message : String(error),
        );
        toast.error(
          `The run could not be cancelled${reason ? `: ${reason}` : ""}. It may still be running. Check Runs before starting it again.`,
        );
      })
      .finally(() => setCancelling(false));
  };

  const failedLike = run.status === "failed" || run.status === "cancelled";
  // While a run is live, run.summary holds host status text such as
  // "X is running.", so only the streamed liveSummary counts as report.
  // Terminal non-completed summaries are host text too; the status card
  // shows them instead of presenting them as a report.
  const reportSource = live ? run.liveSummary : run.status === "completed" ? run.summary : undefined;
  const summaryStreaming = live && Boolean(run.liveSummary);
  // The skill's first model turn is a JSON tool selection, never a report.
  const health = isPortableSkill(run.agentSlug) && isDeviceHealthResult(run.result) ? run.result : undefined;
  const showReport = !health && (!isPortableSkill(run.agentSlug) || !live) && (Boolean(reportSource) || live);
  const showSteps = run.steps.length > 0 && (live || failedLike);
  const showResult =
    run.result !== undefined || run.status === "completed" || run.status === "failed";
  let hardenerOutcome: HardenerWriteOutcome | undefined;
  if (run.executedOn?.kind !== "sandbox" && run.agentSlug === "intune-rbac-hardener") {
    if (isHardenerOutcome(run.result)) {
      hardenerOutcome = run.result;
    } else if (run.status === "completed" && run.undoOfRunId && run.plan?.skipped?.length) {
      hardenerOutcome = {
        mode: "undo", undoOfRunId: run.undoOfRunId, completed: [], pendingApproval: [],
        skipped: run.plan.skipped, failed: [],
      };
    }
  }

  // Sections fade in one after another. Sections that are already on
  // screen keep their place when the run updates, so nothing flickers.
  let sectionIndex = 0;
  const rise = (): CSSProperties => ({ animationDelay: `${60 * ++sectionIndex}ms` });

  return (
    <>
      <PageHeader
        title={displayName}
        breadcrumb={<BackToRuns onClick={onBack} run={run} />}
        subtitle={`${capitalize(triggerForRun(run))} run · ${formatDate(run.startedAt ?? run.queuedAt)}`}
        actions={
          <>
            {activeTenant && activeTenant.id === run.tenantId &&
              <AskAboutRun key={incidentScope(activeTenant)} run={run} tenant={activeTenant} />}
            {live ? (
              <>
                <Button variant="secondary" size="sm" onClick={onBack} title="The run continues in the background">
                  Run in background
                </Button>
                {run.tenantId && run.tenantId !== activeTenantId ? (
                  <Button variant="secondary" size="sm" onClick={onSwitchOrganization} disabled={!onSwitchOrganization}
                    title="Switch to this run’s organization to cancel it">
                    {RERUN_COPY.switchTo(organizationName)}
                  </Button>
                ) : (
                  <Button variant="danger" size="sm" onClick={cancel} disabled={cancelling}>
                    Cancel run
                  </Button>
                )}
              </>
            ) : !isSystemRun ? (
              <Button variant="primary" size="sm" leadingIcon={<IconPlay size={12} />} onClick={onRerun}>
                {rerunLabel}
              </Button>
            ) : null}
            <RunActionsMenu run={run} agentName={displayName} tenantName={tenantName} />
          </>
        }
      />
      <PageBody>
        <div className="calm-page-column space-y-5">
          <RunStatusCard
            run={run}
            tenantName={tenantName}
            providerName={providerName}
            providerIsLocal={providerIsLocal}
            modelName={modelName}
            trustDetail={trustDetail}
          />

          <DeliveryIssues key={run.id} run={run} activeTenantId={activeTenantId} />

          {!isSystemRun ? (
            <TenantDriftNote
              runTenantId={run.tenantId}
              activeTenantId={activeTenantId}
              tenants={tenants}
              allowRetarget={!run.officeContext}
              onRetargetCurrent={onRetargetCurrent}
            />
          ) : null}

          {hardenerFailure ? (
            <div role="alert" className="rounded-[14px] bg-[var(--color-danger-soft)] px-4 py-3 text-sm text-[var(--color-danger)]">
              <p className="font-medium">Intune RBAC run stopped</p>
              <p className="mt-1 break-words">{hardenerFailure}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={() => navigate(configurePath)}>Open hardener settings</Button>
                {updateAndRetry}
              </div>
            </div>
          ) : !modelFit || modelFit.issue.reason === "thinking-only" ? (
            <RunFailureRemediation
              run={run}
              hasReasoningModelFitOffer={!!modelFit && (modelFit.choices.local.length > 0 || modelFit.choices.hosted.length > 0)}
            />
          ) : null}
          {!hardenerFailure && updateAndRetry}
          {modelFit ? (
            <ModelFitNotice
              issue={modelFit.issue}
              choices={modelFit.choices}
              checkingLocalContext={modelFit.checkingLocalContext}
              surface="run"
              onChoose={modelFit.onChoose}
              onOpenProviders={modelFit.onOpenProviders}
            />
          ) : null}
          {run.plan && run.plan.actions.length > 0 && run.riskAssessment ? (
            <WritePlanRiskSummary assessment={run.riskAssessment} />
          ) : null}

          {showSteps ? (
            <RunSection
              title={live ? "Progress" : "Where it stopped"}
              meta={`${settledStepCount(run)} of ${run.steps.length} steps finished`}
              className="run-rise"
              style={rise()}
            >
              <RunStepTimeline steps={run.steps} live={live} />
            </RunSection>
          ) : null}

          {showReport ? (
            <RunSection
              title="Report"
              meta={
                summaryStreaming ? (
                  <span className="inline-flex items-center gap-1.5 text-[var(--color-info)]">
                    <StatusDot tone="info" className="animate-pulse-soft" />
                    Writing
                  </span>
                ) : undefined
              }
              className="run-rise"
              style={rise()}
              bodyClassName="px-5 pb-6 sm:px-6"
            >
              <RunReport source={reportSource} streaming={summaryStreaming} queued={run.status === "queued"} />
            </RunSection>
          ) : null}

          {!live && run.rbacVerification && (
            <RoleVerification runId={run.id} verification={run.rbacVerification} active={run.tenantId === activeTenantId} />
          )}
          {!live && run.executedOn?.kind !== "sandbox" && run.agentSlug === "stale-guest-cleanup" && run.guestVerification && (
            <RunSection title="Guest account verification" meta={formatDate(run.guestVerification.checkedAt)}
              bodyClassName="space-y-2 px-5 pb-5 text-sm">
              <p role="status" className={run.guestVerification.status === "matched" ? "" : "text-[var(--color-warning)]"}>
                {run.guestVerification.detail}
              </p>
              {run.guestVerification.checks.length > 0 && (
                <details>
                  <summary className="cursor-pointer">Reviewed accounts and observed state</summary>
                  <ul className="mt-2 space-y-2">
                    {run.guestVerification.checks.map(check => (
                      <li key={check.actionId} className="break-words">
                        {run.plan?.actions.find(action => action.id === check.actionId)?.label ?? check.actionId}
                        <span className={check.status === "matched" ? "text-[var(--color-text-muted)]" : "text-[var(--color-warning)]"}>
                          {" · "}{check.detail}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              <p className="text-[var(--color-text-muted)]">This checks the account setting only. Existing sessions may remain active.</p>
            </RunSection>
          )}
          {!live && run.status !== "awaiting-confirmation" && run.executedOn?.kind !== "sandbox" && <>
            <IncidentNotes run={run} />
            <ScheduleSuggestion run={run} />
          </>}
          {showResult ? (
            <div className="run-rise" style={rise()}>
              {health ? <DeviceHealthReport result={health} question={run.inputSettings?.question} />
                : run.agentSlug === "intune-rbac-auditor" && isRbacAudit(run.result)
                ? <RbacAuditResult key={run.id} audit={run.result} onHardeningStep={run.executedOn?.kind !== "sandbox" && run.tenantId === activeTenantId ? step =>
                    navigate(`/agents/intune-rbac-hardener?action=configure&step=${encodeURIComponent(step)}` +
                      (step === "server-operations-role" && run.rbacConnection ? `&audit=${encodeURIComponent(run.id)}` : "")) : undefined} />
                : hardenerOutcome
                  ? <HardenerOutcome result={hardenerOutcome} run={run} activeTenantId={activeTenantId}
                      organizationName={organizationName} onStartUndo={onStartUndo} />
                  : <ResultPanel run={run} activeTenant={activeTenant} />}
            </div>
          ) : null}

          {hasReviewableWriteOutcome(run) && (
            <WriteOutcomeReview run={run} active={Boolean(activeTenantId && activeTenantId === run.tenantId)} />
          )}
          <RunDetails run={run} openOnFailure={run.status === "failed"} style={rise()} />
        </div>
      </PageBody>
    </>
  );
}

function WriteOutcomeReview({ run, active }: { run: RunRecord; active: boolean }) {
  const { refresh } = useAppState();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const markReviewed = async () => {
    setBusy(true);
    setError(undefined);
    try {
      if (!window.openAdminOS?.markRunReviewed) throw new Error("Restart OpenAdminOS to enable outcome review.");
      await window.openAdminOS.markRunReviewed(run.id);
      await refresh({ rethrow: true });
    } catch (reason) {
      setError(userFacingErrorReason(reason instanceof Error ? reason.message : undefined) ??
        "The review could not be saved. Reopen this run and try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <RunSection title="Outcome review" meta={chatRunStatus(run)} bodyClassName="space-y-2 px-5 pb-5 text-sm">
      {run.writeReview ? (
        <p role="status">Reviewed on this device · {formatDate(run.writeReview.reviewedAt)}. The recorded outcome is unchanged.</p>
      ) : (
        <>
          <p>Check the affected objects before retrying. Marking this run reviewed clears its reminder and records your review on this device. It does not verify or change anything in the organization.</p>
          {active ? (
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void markReviewed()}>Mark reviewed</Button>
          ) : <p>Switch to the original organization to mark this run reviewed.</p>}
          {error && <p role="alert" className="text-[var(--color-danger)]">{error}</p>}
        </>
      )}
    </RunSection>
  );
}

type HardenerWriteOutcome = {
  mode?: "undo";
  undoOfRunId?: string;
  completed: Array<{ id: string; name: string; objectId?: string; kind?: string; displayName?: string }>;
  pendingApproval?: Array<{ id: string; name: string; detail?: string }>;
  pending?: Array<{ id: string; name: string; detail: string }>;
  unknown?: Array<{ id: string; name: string; detail: string }>;
  alreadyRemoved?: Array<{ id: string; name: string }>;
  skipped?: WritePlan["skipped"];
  failed: Array<{ id: string; name: string; error: string }>;
};

function isHardenerOutcome(result: unknown): result is HardenerWriteOutcome {
  if (!result || typeof result !== "object") return false;
  const outcome = result as Partial<HardenerWriteOutcome>;
  return Array.isArray(outcome.completed) && Array.isArray(outcome.failed);
}

function HardenerOutcome({ result, run, activeTenantId, organizationName, onStartUndo }: {
  result: HardenerWriteOutcome;
  run: RunRecord;
  activeTenantId: string | undefined;
  organizationName: string;
  onStartUndo: () => void;
}) {
  const toast = useToast();
  const [undoError, setUndoError] = useState<string | null>(null);
  const isUndo = result.mode === "undo" || Boolean(run.undoOfRunId);
  const unverified = run.rbacVerification && run.rbacVerification.status !== "matched";
  const { state } = useAppState();
  const tenant = state.tenants.find(record => record.id === run.tenantId);
  const reconnected = run.rbacVerification && run.rbacConnection &&
    (tenant?.connectionId !== run.rbacConnection.connectionId || tenant?.homeAccountId !== run.rbacConnection.homeAccountId ||
      tenant?.appRegistration?.clientId !== run.rbacConnection.clientId);
  const canUndo = !reconnected && !unverified && !isUndo && !run.dryRun && run.status === "completed" && result.completed.some(change =>
    typeof change.objectId === "string" && ["role", "assignment", "scopeTag", "approvalPolicy"].includes(change.kind ?? ""),
  );
  const handleUndo = () => {
    if (run.tenantId && run.tenantId !== activeTenantId) {
      setUndoError(`Undo can only run in ${organizationName}, where the original run was applied. Switch to ${organizationName} and try again.`);
      return;
    }
    onStartUndo();
  };
  const openIntune = () => {
    void window.openAdminOS?.openExternal("https://intune.microsoft.com/").catch(() => toast.error("Open the Intune admin center in your browser and choose Tenant administration."));
  };
  return (
    <RunSection title="Change outcomes">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-2">
        <p className="text-sm text-[var(--color-text-muted)]">
          {isUndo
            ? "Reviewed Intune RBAC removals were processed. Pending approvals can be completed in Intune under Tenant administration, Multi Admin Approval."
            : canUndo
              ? "Undo checks eligible objects in Intune and requires review and typed confirmation before deleting anything."
              : !result.completed.length
              ? "No creation was confirmed. Check objects and approval requests in Intune under Tenant administration before retrying."
              : reconnected
              ? "The original connection changed. A new sign-in can check the role, but cannot undo this run. Review any removal in Intune."
              : unverified
              ? "Undo is unavailable until Intune confirms the reviewed role and its assignments."
              : "This run was applied before undo was available. Remove its objects in Intune under Tenant administration."}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {canUndo ? <Button variant="secondary" size="sm" onClick={handleUndo}>Undo changes</Button> : null}
          <Button variant="ghost" size="sm" onClick={openIntune}>Open Intune admin center</Button>
        </div>
      </div>
      {undoError ? <div role="alert" className="mx-4 mb-2 rounded-[10px] bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)]">{undoError}</div> : null}
      <ul className="divide-y divide-[var(--color-border-soft)]">
        {result.completed.map(change => (
          <li key={change.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
            <span>{change.name}</span>
            <Badge tone="neutral">{isUndo ? "Deleted" : "Applied"}</Badge>
          </li>
        ))}
        {result.alreadyRemoved?.map(change => (
          <li key={change.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
            <span>{change.name}</span>
            <Badge tone="neutral">Already removed</Badge>
          </li>
        ))}
        {[...(result.pending ?? []), ...(result.unknown ?? [])].map(change => (
          <li key={change.id} className="px-4 py-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{change.name}</span>
              <Badge tone="warning">{result.pending?.includes(change) ? "Pending completion" : "Unknown effect"}</Badge>
            </div>
            <p className="mt-1 break-words text-[var(--color-text-muted)]">{change.detail}</p>
          </li>
        ))}
        {result.pendingApproval?.map(change => (
          <li key={change.id} className="px-4 py-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{change.name}</span>
              <Badge tone="warning">Pending approval in Intune</Badge>
            </div>
            <p className="mt-1 break-words text-[var(--color-text-muted)]">{change.detail ?? "A second admin must approve this removal in Intune. Requests expire after 3 days."}</p>
          </li>
        ))}
        {result.skipped?.map(item => <HardenerSkippedRow key={item.id} item={item} />)}
        {result.failed.map(change => (
          <li key={change.id} className="px-4 py-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{change.name}</span>
              <Badge tone="danger">Failed</Badge>
            </div>
            <p className="mt-1 break-words text-[var(--color-text-muted)]">{change.error}</p>
          </li>
        ))}
      </ul>
    </RunSection>
  );
}

type StatusTone = "success" | "info" | "warning" | "danger" | "neutral";

const STATUS_TONE: Record<StatusTone, { text: string; tile: string; bar: string }> = {
  success: {
    text: "text-[var(--color-success)]",
    tile: "bg-[var(--color-success-soft)] text-[var(--color-success)]",
    bar: "bg-[var(--color-success)]",
  },
  info: {
    text: "text-[var(--color-info)]",
    tile: "bg-[var(--color-info-soft)] text-[var(--color-info)]",
    bar: "bg-[var(--color-info)]",
  },
  warning: {
    text: "text-[var(--color-warning)]",
    tile: "bg-[var(--color-warning-soft)] text-[var(--color-warning)]",
    bar: "bg-[var(--color-warning)]",
  },
  danger: {
    text: "text-[var(--color-danger)]",
    tile: "bg-[var(--color-danger-soft)] text-[var(--color-danger)]",
    bar: "bg-[var(--color-danger)]",
  },
  neutral: {
    text: "text-[var(--color-text)]",
    tile: "bg-[var(--color-hover)] text-[var(--color-text-muted)]",
    bar: "bg-[var(--color-border-strong)]",
  },
};

interface StatusView {
  tone: StatusTone;
  icon: ReactNode;
  headline: string;
  detail?: string;
  /** Shown next to the headline: a live clock, or when the run ended. */
  aside?: string;
}

function describeRunStatus(run: RunRecord, nowMs: number): StatusView {
  const formattedDuration = run.startedAt ? formatDuration(run, nowMs) : undefined;
  const elapsed = formattedDuration === "Not recorded" ? undefined : formattedDuration;
  const hostSummary = run.summary ? stripMarkdownToPlainText(run.summary) : undefined;
  const total = run.steps.length;
  const currentIndex = run.steps.findIndex((step) => step.status === "running");
  const current = currentIndex >= 0 ? run.steps[currentIndex] : undefined;
  const finished = run.finishedAt ? `Finished ${formatDate(run.finishedAt)}` : undefined;
  const tokens = totalTokens(run);
  const settledDetail = [
    total > 0 ? `${total} step${total === 1 ? "" : "s"}` : undefined,
    tokens > 0 ? `${tokens.toLocaleString()} tokens` : undefined,
  ]
    .filter(Boolean)
    .join(" · ");

  switch (run.status) {
    case "queued":
      return {
        tone: "warning",
        icon: <IconClock size={18} />,
        headline: "Queued",
        detail: "Waiting to start. The run begins automatically.",
      };
    case "running":
      return {
        tone: "info",
        icon: (
          <span className="h-[18px] w-[18px] animate-spin rounded-full border-2 border-[var(--color-info)]/25 border-t-[var(--color-info)]" />
        ),
        headline: current && total > 0 ? `Running step ${currentIndex + 1} of ${total}` : "Running",
        detail: current?.label ?? "Starting the pipeline.",
        aside: elapsed,
      };
    case "completed":
      if (hasReviewableWriteOutcome(run)) {
        return {
          tone: "warning", icon: <IconWarning size={18} />,
          headline: chatRunStatus(run), detail: settledDetail || undefined, aside: finished,
        };
      }
      if (run.agentSlug === "intune-rbac-hardener" && isHardenerOutcome(run.result) &&
          (run.result.pending?.length || run.result.pendingApproval?.length || run.result.unknown?.length ||
           run.result.failed.length || (run.rbacVerification && run.rbacVerification.status !== "matched"))) {
        return {
          tone: "warning", icon: <IconWarning size={18} />,
          headline: run.rbacVerification?.closedAt ? "Closed as unverified" : "Review change outcomes",
          detail: run.rbacVerification?.detail ?? run.summary, aside: finished,
        };
      }
      return {
        tone: "success",
        icon: <IconCheck size={18} />,
        headline: elapsed ? `Completed in ${elapsed}` : "Completed",
        detail: settledDetail || undefined,
        aside: finished,
      };
    case "failed": {
      if (partialSystemApply(run)) {
        return {
          tone: "warning", icon: <IconWarning size={18} />,
          headline: chatRunStatus(run), detail: hostSummary, aside: finished,
        };
      }
      const failedIndex = run.steps.findIndex((step) => step.status === "failed");
      const failedStep = failedIndex >= 0 ? run.steps[failedIndex] : undefined;
      return {
        tone: "danger",
        icon: <IconWarning size={18} />,
        headline: elapsed ? `Failed after ${elapsed}` : "Failed",
        detail: failedStep
          ? `Stopped at step ${failedIndex + 1} of ${total}: ${failedStep.label}`
          : userFacingFailureReason(run.error)
            ? "The run stopped before it finished. Review the error below."
            : run.logs.length > 0
              ? "The run stopped before it finished. Open Run details below for the logs."
              : "The run stopped before it finished. Check the agent configuration and connection before retrying.",
        aside: finished,
      };
    }
    case "cancelled":
      return {
        tone: "neutral",
        icon: <IconWarning size={18} />,
        headline: elapsed ? `Cancelled after ${elapsed}` : "Cancelled",
        detail: hostSummary ?? "The run was stopped before it finished.",
        aside: finished,
      };
    case "rejected":
      return {
        tone: "neutral",
        icon: <IconShield size={18} />,
        headline: "Rejected",
        detail: hostSummary ?? "The write plan was declined. No changes were applied to the tenant.",
        aside: run.rejectedAt ? `Rejected ${formatDate(run.rejectedAt)}` : finished,
      };
    default:
      // Confirmation and dry-run states render on the confirmation page.
      return {
        tone: "warning",
        icon: <IconBolt size={18} />,
        headline: statusLabel(run.status),
      };
  }
}

/** A clock that ticks only while `active`, so idle pages do not re-render. */
function useNow(active: boolean, intervalMs = 250): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNowMs(Date.now());
    const interval = window.setInterval(() => setNowMs(Date.now()), intervalMs);
    return () => window.clearInterval(interval);
  }, [active, intervalMs]);
  return nowMs;
}

function settledStepCount(run: RunRecord): number {
  return run.steps.filter((step) => step.status === "completed" || step.status === "skipped").length;
}

function totalTokens(run: RunRecord): number {
  return (
    run.tokens?.totalTokens ??
    (run.tokens?.promptTokens ?? 0) + (run.tokens?.completionTokens ?? 0)
  );
}

function DeliveryIssues({ run, activeTenantId }: { run: RunRecord; activeTenantId?: string }) {
  const [reviewing, setReviewing] = useState<string>();
  const toast = useToast();
  const canReview = (!run.tenantId || run.tenantId === activeTenantId) &&
    !isPortableSkill(run.agentSlug) && run.executedOn?.kind !== "sandbox";
  async function review(stepId: string) {
    if (reviewing || !canReview) return;
    setReviewing(stepId);
    try {
      if (!window.openAdminOS) throw new Error("Open this report in the desktop app to review delivery.");
      await window.openAdminOS.reviewRunDelivery(run.id, stepId);
    } catch (error) {
      toast.error(ipcErrorMessage(error));
    } finally {
      setReviewing(undefined);
    }
  }
  return run.steps.filter(step => step.deliveryIssue).map(step => (
    <section key={step.id} aria-label="Report delivery" className="flex flex-wrap items-center justify-between gap-3 border-l-2 border-[var(--color-warning)] bg-[var(--color-warning-soft)] px-4 py-3">
      <div>
        <h3 className="text-sm font-medium">{step.label}</h3>
        <p className="mt-1 text-sm">{step.detail}</p>
        {step.deliveryIssue === "unconfirmed" && run.tenantId && run.tenantId !== activeTenantId && (
          <p className="mt-1 text-sm">Select the original organization to review this delivery.</p>
        )}
      </div>
      {step.deliveryIssue === "unconfirmed" && canReview && (
        <Button size="sm" variant="secondary" disabled={Boolean(reviewing)} onClick={() => void review(step.id)}>
          {reviewing === step.id ? "Reviewing…" : "Review resend"}
        </Button>
      )}
    </section>
  ));
}

function RunStatusCard({
  run,
  tenantName,
  providerName,
  providerIsLocal,
  modelName,
  trustDetail,
}: {
  run: RunRecord;
  tenantName: string;
  providerName: string;
  providerIsLocal: boolean | undefined;
  modelName: string | undefined;
  trustDetail: string;
}) {
  const live = run.status === "queued" || run.status === "running";
  const nowMs = useNow(live);
  const status = describeRunStatus(run, nowMs);
  const tone = STATUS_TONE[status.tone];
  const tokens = totalTokens(run);
  const verification = runVerificationLabel(run);
  const verified = isRunVerified(run);

  return (
    <section
      aria-label="Run status"
      className="relative overflow-hidden rounded-[14px] bg-[var(--color-surface)] shadow-[inset_0_0_0_1px_var(--color-border-soft)]"
    >
      <span
        aria-hidden="true"
        className={`absolute inset-x-0 top-0 h-[2px] opacity-70 transition-colors duration-500 ${tone.bar}`}
      />
      <div className="p-5 sm:p-6">
        <div className="flex items-start gap-4">
          <div
            aria-hidden="true"
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] transition-colors duration-500 ${tone.tile} ${
              run.status === "running" ? "run-live-ring" : ""
            }`}
          >
            {status.icon}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
              <div role="status" aria-live="polite" className={`text-md font-semibold ${tone.text}`}>
                {status.headline}
              </div>
              {status.aside ? (
                <div
                  className={`font-mono text-xs tabular-nums ${
                    live ? "text-[var(--color-info)]" : "text-[var(--color-text-muted)]"
                  }`}
                >
                  {status.aside}
                </div>
              ) : null}
            </div>
            {status.detail ? (
              <div className="mt-0.5 line-clamp-2 text-sm text-[var(--color-text-soft)]">{status.detail}</div>
            ) : null}
          </div>
        </div>

        <div className="mt-4">
          <RunProgressBar run={run} />
        </div>

        {run.external?.requiredScopes.length ? (
          <p className="mt-3 text-sm text-[var(--color-text-muted)]">
            Required scopes: {run.external.requiredScopes.join(", ")}
          </p>
        ) : null}
        {run.rollback && run.rollback.manualCount > 0 ? (
          <p className="mt-3 text-sm text-[var(--color-text-muted)]">
            {run.rollback.manualCount.toLocaleString()} changes need manual review and are not part of this plan.
          </p>
        ) : null}

        <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-[var(--color-border-soft)] pt-4 sm:grid-cols-3 lg:grid-cols-6">
          <RunFact label={RUN_LOCATION_COPY.label} value={runLocationLabel(run.executedOn)} />
          {verification ? (
            <RunFact
              label={RUN_LOCATION_COPY.auditLabel}
              value={verification}
              icon={verified ? <IconShield size={12} /> : <IconWarning size={12} />}
              tone={verified ? "success" : "warning"}
            />
          ) : null}
          <RunFact label="Tenant" value={tenantName} />
          <RunFact
            label="Provider"
            value={providerName}
            icon={
              providerIsLocal === undefined ? undefined : providerIsLocal ? <IconHardDrive size={12} /> : <IconCloud size={12} />
            }
            tone={providerIsLocal === undefined ? undefined : providerIsLocal ? "success" : "warning"}
          />
          <RunFact label="Model" value={modelName ?? "Not recorded"} mono={Boolean(modelName)} />
          <RunFact
            label="Tokens"
            value={tokens > 0 ? tokens.toLocaleString() : live ? "Counting" : "Not recorded"}
            mono={tokens > 0}
          />
          <RunFact
            label="Cost"
            value={
              providerIsLocal === undefined
                ? "Not recorded"
                : providerIsLocal
                  ? "Local, not billed"
                  : "Hosted, not recorded"
            }
          />
        </dl>

        <div className="mt-4">
          <TrustLine local={providerIsLocal === true} detail={trustDetail} />
        </div>
      </div>
    </section>
  );
}

function RunFact({
  label,
  value,
  icon,
  tone,
  mono = false,
}: {
  label: string;
  value: string;
  icon?: ReactNode;
  tone?: "success" | "warning";
  mono?: boolean;
}) {
  const iconTone =
    tone === "success"
      ? "text-[var(--color-success)]"
      : tone === "warning"
        ? "text-[var(--color-warning)]"
        : "text-[var(--color-text-muted)]";
  return (
    <div className="min-w-0">
      <dt className="text-xs text-[var(--color-text-muted)]">{label}</dt>
      <dd className="mt-0.5 flex min-w-0 items-center gap-1.5">
        {icon ? (
          <span aria-hidden="true" className={`inline-flex shrink-0 ${iconTone}`}>
            {icon}
          </span>
        ) : null}
        <span
          title={value}
          className={`truncate text-sm font-medium text-[var(--color-text)] ${mono ? "font-mono" : ""}`}
        >
          {value}
        </span>
      </dd>
    </div>
  );
}

function RunReport({
  source,
  streaming,
  queued,
}: {
  source: string | undefined;
  streaming: boolean;
  queued: boolean;
}) {
  if (!source) {
    return (
      <div>
        <div aria-hidden="true" className="flex max-w-[68ch] flex-col gap-2.5">
          <div className="run-skeleton h-3.5 w-[40%]" />
          <div className="run-skeleton h-3 w-[94%]" />
          <div className="run-skeleton h-3 w-[88%]" />
          <div className="run-skeleton h-3 w-[62%]" />
        </div>
        <p className="mt-4 text-sm text-[var(--color-text-muted)]">
          {queued
            ? "The report appears here once the run starts."
            : "The report appears here as the agent writes it."}
        </p>
      </div>
    );
  }
  return (
    <div aria-live={streaming ? "polite" : undefined} aria-busy={streaming || undefined}>
      <MarkdownPreview
        source={source}
        className="chat-answer run-report max-w-[68ch] text-[var(--color-text)]"
      />
      {streaming ? (
        <div aria-hidden="true" className="mt-4 flex max-w-[68ch] flex-col gap-2.5">
          <div className="run-skeleton h-3 w-[86%]" />
          <div className="run-skeleton h-3 w-[58%]" />
        </div>
      ) : null}
    </div>
  );
}

function RunDetails({
  run,
  openOnFailure,
  style,
}: {
  run: RunRecord;
  openOnFailure: boolean;
  style?: CSSProperties;
}) {
  // Opens by default for failed runs, including a run that fails while
  // the page is open. RunPage is keyed by run id, so this resets per run.
  const [open, setOpen] = useState(openOnFailure);
  useEffect(() => {
    if (openOnFailure) setOpen(true);
  }, [openOnFailure]);
  const panelId = useId();
  const reasoningCount = run.steps.filter(
    (step) => step.thinking && step.thinking.text.length > 0,
  ).length;
  return (
    <div
      style={style}
      className="run-rise overflow-hidden rounded-[14px] bg-[var(--color-surface)] shadow-[inset_0_0_0_1px_var(--color-border-soft)]"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-[var(--color-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-focus)]"
      >
        <span className="flex min-w-0 items-baseline gap-2.5">
          <span className="text-md font-semibold text-[var(--color-text)]">Run details</span>
          <span className="truncate text-sm text-[var(--color-text-muted)]">
            {run.steps.length} step{run.steps.length === 1 ? "" : "s"} · {run.logs.length} log
            {run.logs.length === 1 ? "" : "s"}
            {reasoningCount > 0 ? ` · reasoning for ${reasoningCount}` : ""}
          </span>
        </span>
        <IconChevronDown
          size={13}
          aria-hidden="true"
          className={`shrink-0 text-[var(--color-text-muted)] transition-transform motion-reduce:transition-none ${open ? "" : "-rotate-90"}`}
        />
      </button>
      {open ? (
        <div id={panelId} className="border-t border-[var(--color-border-soft)] px-5 pb-5 pt-3">
          {/* "Where it stopped" already shows the pipeline for failed runs. */}
          <ActivityFeed run={run} initialTab={openOnFailure && run.logs.length > 0 ? "logs" : "pipeline"} />
        </div>
      ) : null}
    </div>
  );
}

function ConfirmationPage({
  run,
  displayName,
  tenant,
  tenantName,
  trustDetail,
  providerIsLocal,
  onBack,
  onConfirm,
  onReject,
  onRunForReal,
  inactiveOrganization,
  onSwitchOrganization,
}: {
  run: RunRecord;
  displayName: string;
  tenant?: TenantRecord;
  tenantName: string;
  trustDetail: string;
  providerIsLocal: boolean;
  /** The plan's organization when it is not the active one. Applying waits for it. */
  inactiveOrganization?: { name: string; id?: string } | undefined;
  onSwitchOrganization?: (organizationId: string) => void;
  onBack: () => void;
  onConfirm: (runId: string, phrase: string) => Promise<RunRecord>;
  onReject: (runId: string) => Promise<RunRecord>;
  onRunForReal: () => void;
}) {
  // A new plan starts at its scope and warnings. An unchanged refresh preserves focus.
  const titleRef = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => { titleRef.current?.focus({ preventScroll: true }); }, []);
  const dryRun = run.dryRun === true || run.status === "planned";
  const [rejectError, setRejectError] = useState<string>();
  const [rejecting, setRejecting] = useState(false);
  const plan = run.plan;
  const destructiveCount =
    plan?.actions.filter((action) => action.severity === "destructive").length ?? 0;
  const actionCount = plan
    ? `${plan.actions.length} ${plan.actions.length === 1 ? "action" : "actions"}`
    : null;
  return (
    <>
      <PageHeader
        title={displayName}
        titleRef={titleRef}
        breadcrumb={<BackToRuns onClick={onBack} run={run} />}
        actions={
          <>
            <span className="inline-flex items-center gap-1.5 text-sm text-[var(--color-text-muted)]"><StatusDot tone={dryRun ? "info" : "warning"} />{dryRun ? "Dry run: not applied" : "Awaiting confirmation"}</span>
            <RunActionsMenu run={run} agentName={displayName} tenantName={tenantName} />
          </>
        }
      />
      <PageBody>
        <div className="calm-page-column space-y-6">
          <div className="flex items-center gap-3 rounded-[14px] bg-[var(--color-surface)] px-4 py-3 shadow-[inset_0_0_0_1px_var(--color-border-soft)]">
            {tenant ? <TenantTile tenantId={tenant.id} displayName={tenant.displayName} size="row" /> : <span className="calm-row-icon"><IconWarning size={15} /></span>}
            <div className="min-w-0 flex-1">
              <div className="font-medium text-[var(--color-text)]">{tenantName}</div>
              <div className="mt-0.5 truncate text-sm text-[var(--color-text-muted)]">Proposed by {run.external?.clientName ?? run.deviceControl?.clientName ?? displayName}</div>
              <div className="mt-1 text-sm text-[var(--color-text-soft)]">
                {dryRun ? "Planning is complete. This run cannot apply changes." : destructiveCount > 0
                  ? "Write operation paused for confirmation. OpenAdminOS will not proceed until the exact phrase is typed."
                  : "Write operation paused for confirmation."}
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 text-sm text-[var(--color-warning)]"><StatusDot tone={dryRun ? "info" : "warning"} />{dryRun ? "Not applied" : "Review required"}</span>
          </div>

          <p className="text-sm text-[var(--color-text-muted)]">
            {dryRun ? `Proposed changes for ${tenantName}` : run.tenantId
              ? `Applies to ${tenantName} through ${run.origin === "splashtop-change" ? `the Splashtop Open API (${splashtopRegion(run.splashtop?.region ?? "global").host})` : run.sophos ? `Sophos Central (${run.sophos.host})` : "Microsoft Graph"}`
              : `Simulates changes for ${tenantName} without Microsoft Graph writes`}
            {actionCount ? ` · ${actionCount}` : ""}
            {destructiveCount > 0 ? ` · ${destructiveCount} destructive` : ""}
          </p>

          {dryRun ? (
            <div role="status" className="rounded-[14px] bg-[var(--color-info-soft)] px-4 py-3 text-sm leading-relaxed text-[var(--color-info)]">
              Dry run. Nothing was changed in {tenantName}.
            </div>
          ) : plan && run.tenantId ? (
            <div className="rounded-[14px] bg-[var(--color-danger-soft)] px-4 py-3 text-sm leading-relaxed text-[var(--color-danger)] ring-1 ring-[var(--color-danger)]/25">
              {run.sophos ? (
                <>
                  <div className="mb-1 flex items-center gap-2 font-medium"><IconWarning size={14} />Sophos Central write</div>
                  Approving sends requests to Sophos Central at {run.sophos.host} in order. The first error stops the rest. Sophos Central reports which requests it accepted.
                </>
              ) : run.origin === "splashtop-change" ? (
                <>
                  <div className="mb-1 flex items-center gap-2 font-medium"><IconWarning size={14} />Splashtop write</div>
                  Approving will call the Splashtop Open API at {splashtopRegion(run.splashtop?.region ?? "global").host} with the token of {tenantName}. {plan.actions.length} planned {plan.actions.length === 1 ? "change" : "changes"} will be applied in order, and the first error stops the rest. Reboots, deletions, disabled users and ended sessions cannot be undone from OpenAdminOS.
                </>
              ) : (
                <>
                  <div className="mb-1 flex items-center gap-2 font-medium"><IconWarning size={14} />Microsoft Graph write</div>
                  Approving will call Microsoft Graph. {plan.actions.length} planned {plan.actions.length === 1 ? "change" : "changes"} will be applied to {tenantName}. Review every operation below. Microsoft Graph changes may not be reversible.
                </>
              )}
            </div>
          ) : plan && run.status === "awaiting-confirmation" ? (
            // The host refuses a plan with no organization; it is never applied elsewhere.
            <div role="alert" className="rounded-[14px] bg-[var(--color-warning-soft)] px-4 py-3 text-sm leading-relaxed text-[var(--color-text)] ring-1 ring-[var(--color-warning)]/25">
              <div className="font-medium">{RERUN_COPY.planNoOrganizationTitle}</div>
              <p className="mt-1 text-[var(--color-text-soft)]">{RERUN_COPY.planNoOrganizationBody}</p>
            </div>
          ) : null}

          {inactiveOrganization && !dryRun ? (
            <div role="alert" className="rounded-[14px] bg-[var(--color-warning-soft)] px-4 py-3 text-sm leading-relaxed text-[var(--color-text)] ring-1 ring-[var(--color-warning)]/25">
              <div className="font-medium">{RERUN_COPY.planElsewhereTitle(inactiveOrganization.name)}</div>
              <p className="mt-1 text-[var(--color-text-soft)]">{RERUN_COPY.planElsewhereBody(inactiveOrganization.name)}</p>
              {inactiveOrganization.id && onSwitchOrganization ? (
                <div className="mt-3">
                  <Button variant="primary" onClick={() => onSwitchOrganization(inactiveOrganization.id!)}>
                    {RERUN_COPY.switchTo(inactiveOrganization.name)}
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}

          {run.external?.requiredScopes.length ? (
            <p className="text-sm text-[var(--color-text-muted)]">
              Required scopes: {run.external.requiredScopes.join(", ")}
            </p>
          ) : null}

          {plan ? (
            <>
              <WritePlanRiskSummary assessment={run.riskAssessment} />
              <Section title={dryRun && run.agentSlug === "intune-rbac-hardener" ? "Would create" : plan.summary}>
                <div className="divide-y divide-[var(--color-border-soft)] overflow-hidden rounded-[14px] bg-[var(--color-surface)] shadow-[inset_0_0_0_1px_var(--color-border-soft)]">
                  {plan.actions.map((action, index) => (
                    <ActionRow key={action.id} action={action} index={index} showDiff={run.agentSlug === "intune-rbac-hardener"}
                      flags={run.riskAssessment?.status === "complete" ? run.riskAssessment.flags.filter((flag) => flag.actionIds.includes(action.id)) : []} />
                  ))}
                </div>
              </Section>
              {run.agentSlug === "intune-rbac-hardener" && plan.actions.length === 1 && plan.actions[0]?.id === "server-operations-role" && (
                <p className="mt-3 text-sm text-[var(--color-text-muted)]">
                  The new role excludes wipe and retire. It has no assignments and leaves existing access in place.
                  A live change requires DeviceManagementRBAC.ReadWrite.All. OpenAdminOS checks the created role using
                  DeviceManagementRBAC.Read.All. With the RBAC Auditor installed it also compares server wipe access
                  before and after the change using existing Intune and Entra read permissions.
                </p>
              )}
              {run.agentSlug === "intune-rbac-hardener" ? <HardenerSkipped summary={plan.summary} skipped={plan.skipped} /> : null}
              {dryRun ? (
                <div className="space-y-3 border-t border-[var(--color-border)] pt-5">
                  <p className="text-sm text-[var(--color-text-muted)]">Run for real reads the tenant again and prepares a fresh plan using the same settings. Review and confirmation are required before any change.</p>
                  <Button variant="primary" onClick={onRunForReal}>Run for real</Button>
                </div>
              ) : <TypedConfirmation
                runId={run.id}
                plan={plan}
                hasDestructiveChanges={destructiveCount > 0}
                requiresRiskAcknowledgement={run.riskAssessment?.status === "complete" && run.riskAssessment.flags.some((flag) => flag.severity === "danger")}
                blocked={Boolean(inactiveOrganization) || !run.tenantId}
                rejectBlocked={Boolean(inactiveOrganization)}
                onConfirm={onConfirm}
                onReject={onReject}
              />}
            </>
          ) : (
            <div
              role="alert"
              className="rounded-[10px] bg-[var(--color-danger-soft)] px-4 py-3 text-base text-[var(--color-danger)] ring-1 ring-[var(--color-danger)]/30"
            >
              {dryRun ? "The dry run plan is unavailable. Prepare a new proposal." : <>
                <p>The confirmation plan is unavailable. Reject it and prepare a new proposal.</p>
                <Button variant="secondary" size="sm" className="mt-2" disabled={rejecting || Boolean(inactiveOrganization)}
                  onClick={() => {
                    setRejecting(true);
                    setRejectError(undefined);
                    void onReject(run.id).catch(error => setRejectError(error instanceof Error ? error.message : String(error)))
                      .finally(() => setRejecting(false));
                  }}>Reject plan</Button>
                {rejectError && <p>{rejectError}</p>}
              </>}
            </div>
          )}

          <TrustLine local={providerIsLocal} detail={trustDetail} />
        </div>
      </PageBody>
    </>
  );
}

function HardenerSkippedRow({ item }: { item: NonNullable<WritePlan["skipped"]>[number] }) {
  return (
    <li className="px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>{item.label}</span>
        <Badge tone="neutral">Skipped</Badge>
      </div>
      <p className="mt-1 break-words text-[var(--color-text-muted)]">{item.reason}</p>
    </li>
  );
}

function HardenerSkipped({ summary, skipped }: { summary: string; skipped?: WritePlan["skipped"] }) {
  if (skipped?.length) {
    return <Section title="Skipped">
      <ul className="divide-y divide-[var(--color-border-soft)] overflow-hidden rounded-[14px] bg-[var(--color-surface)] shadow-[inset_0_0_0_1px_var(--color-border-soft)]">
        {skipped.map(item => <HardenerSkippedRow key={item.id} item={item} />)}
      </ul>
    </Section>;
  }
  const items = summary.replace(/^\d+ Intune RBAC changes proposed\.\s*/, "").match(
    /The assignment was skipped because [^.]+\. Review its permissions before assigning it manually\.|[^.]+ already exists and was skipped\./g,
  ) ?? [];
  if (!items.length) return null;
  return <Section title="Already exists, skipped">
    <ul className="list-disc space-y-1 pl-5 text-sm text-[var(--color-text-muted)]">
      {items.map(item => <li key={item}>{item.trim().replace(/ already exists and was skipped\.$/, "")}</li>)}
    </ul>
  </Section>;
}

function TypedConfirmation({
  runId,
  plan,
  hasDestructiveChanges,
  requiresRiskAcknowledgement,
  blocked = false,
  rejectBlocked = false,
  onConfirm,
  onReject,
}: {
  runId: string;
  plan: WritePlan;
  hasDestructiveChanges: boolean;
  /** Apply stays disabled while the plan's organization is not active. */
  blocked?: boolean;
  rejectBlocked?: boolean;
  requiresRiskAcknowledgement: boolean;
  onConfirm: (runId: string, phrase: string) => Promise<RunRecord>;
  onReject: (runId: string) => Promise<RunRecord>;
}) {
  const [typed, setTyped] = useState("");
  const [riskAcknowledged, setRiskAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const armed = !blocked && typed === plan.confirmationPhrase && (!requiresRiskAcknowledgement || riskAcknowledged);

  const confirm = async () => {
    if (!armed || busy) return;
    setError(null);
    setBusy(true);
    try {
      await onConfirm(runId, typed);
      setTyped("");
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : String(caughtError));
    } finally {
      setBusy(false);
    }
  };

  const reject = async () => {
    if (busy || rejectBlocked) return;
    setError(null);
    setBusy(true);
    try {
      await onReject(runId);
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : String(caughtError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby="typed-confirmation-title"
      className="@container border-t border-[var(--color-border)] pt-5"
    >
      <h2 id="typed-confirmation-title" className="text-md font-semibold text-[var(--color-text)]">
        Type the phrase below to confirm
      </h2>
      {hasDestructiveChanges ? (
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Every destructive operation requires a typed phrase. There is no "remember my choice."
        </p>
      ) : null}
      {requiresRiskAcknowledgement ? (
        <label className="mt-4 flex items-center gap-2 text-sm text-[var(--color-text)]">
          <input type="checkbox" name="risk-acknowledgement" autoComplete="off" checked={riskAcknowledged} disabled={busy}
            onChange={(event) => setRiskAcknowledged(event.target.checked)}
            className="h-4 w-4 accent-[var(--color-danger)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)]" />
          I have reviewed the flagged actions
        </label>
      ) : null}
      <div className="mt-4 grid grid-cols-1 gap-3 @[800px]:grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)_auto]">
        <div id="run-confirmation-phrase-value" className="[overflow-wrap:anywhere] flex min-h-11 items-center rounded-lg bg-[var(--color-danger-soft)] px-4 font-mono text-base text-[var(--color-danger)] ring-1 ring-[var(--color-danger)]/25">
          {plan.confirmationPhrase}
        </div>
        <label htmlFor="run-confirmation-phrase" className="sr-only">
          Type confirmation phrase
        </label>
        <input
          id="run-confirmation-phrase"
          aria-describedby="run-confirmation-phrase-value"
          name="run-confirmation-phrase"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          placeholder="Type here to enable Apply"
          autoComplete="off"
          disabled={busy}
          className={`h-11 min-w-0 rounded-lg bg-[var(--color-bg-raised)] px-4 font-mono text-base text-[var(--color-text)] ring-1 placeholder:text-[var(--color-text-placeholder)] focus:outline-none focus:ring-2 ${
            armed
              ? "ring-[var(--color-danger)] focus:ring-[var(--color-danger)]"
              : "ring-[var(--color-border)] focus:ring-[var(--color-focus)]"
          }`}
        />
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="md" onClick={() => void reject()} disabled={busy || rejectBlocked}>
            Reject plan
          </Button>
          <Button
            variant="danger"
            size="md"
            disabled={!armed || busy}
            onClick={() => void confirm()}
            leadingIcon={<IconBolt size={12} />}
          >
            Apply {plan.actions.length} change{plan.actions.length === 1 ? "" : "s"}
          </Button>
        </div>
      </div>
      {error ? (
        <div role="alert" className="mt-3 text-sm text-[var(--color-danger)]">
          {userFacingErrorReason(error) ??
            "The confirmation action could not be completed. Review the tenant connection, then try again."}
        </div>
      ) : null}
    </section>
  );
}

function ActionRow({ action, index, flags = [], showDiff = false }: { action: WriteAction; index: number; flags?: WritePlanRiskFlag[]; showDiff?: boolean }) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const previewId = useId();
  const destructive = action.severity === "destructive";
  const badgeLabel = action.request?.method ?? action.kind;
  return (
    <div className="px-4 py-3">
      <div className="grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-3">
        <div className="text-xs tabular-nums text-[var(--color-text-muted)]">
          {String(index + 1).padStart(2, "0")}
        </div>
        <div className="min-w-0">
          <div className="[overflow-wrap:anywhere] text-base font-medium text-[var(--color-text)]">
            {action.label}
          </div>
          {action.description ? (
            <div className="mt-0.5 whitespace-pre-wrap [overflow-wrap:anywhere] text-xs text-[var(--color-text-muted)]">
              {action.description}
            </div>
          ) : null}
          {flags.length > 0 ? (
            <ul aria-label={`Risk flags for ${action.label}`} className="mt-1 flex flex-wrap gap-2">
              {flags.map((flag) => (
                <li key={flag.id}><Badge tone={flag.severity === "danger" ? "danger" : "warning"}>{flag.severity === "danger" ? "Danger" : "Warning"}: {flag.title}</Badge></li>
              ))}
            </ul>
          ) : null}
          <div className={`mt-1 whitespace-pre-wrap break-words font-mono text-xs ${destructive ? "text-[var(--color-danger)]" : "text-[var(--color-text-soft)]"}`}>
            {showDiff ? `${action.request?.method ?? ""} ${action.request?.path ?? ""}` : actionRequestSummary(action)}
          </div>
        </div>
        <Badge tone={destructive ? "danger" : "neutral"}>{badgeLabel}</Badge>
      </div>
      {showDiff && action.request ? (
        <dl className="mt-2 grid gap-2 text-xs sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <div className="min-w-0 rounded-md bg-[var(--color-bg-raised)] p-2">
            <dt className="font-medium">Before</dt>
            <dd className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere] text-[var(--color-text-muted)]">{String(action.metadata?.before ?? "Object does not exist")}</dd>
          </div>
          <div className="min-w-0 rounded-md bg-[var(--color-bg-raised)] p-2">
            <dt className="font-medium">After</dt>
            <dd className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere] font-mono text-[var(--color-text-soft)]">
              {String(action.metadata?.after ?? actionRequestSummary(action))}
            </dd>
          </div>
        </dl>
      ) : null}
      {action.request ? (
        <div className="mt-2 pl-10">
          <button
            type="button"
            onClick={() => setPreviewOpen((open) => !open)}
            aria-expanded={previewOpen}
            aria-controls={previewId}
            className="inline-flex items-center gap-1.5 rounded text-xs text-[var(--color-text-muted)] hover:text-[var(--color-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]"
          >
            <IconChevronDown
              size={11}
              aria-hidden="true"
              className={`transition-transform motion-reduce:transition-none ${previewOpen ? "" : "-rotate-90"}`}
            />
            {previewOpen ? "Hide request preview" : "Show request preview"}
          </button>
          {previewOpen ? (
            <pre
              id={previewId}
              className="mt-2 max-h-[280px] overflow-auto whitespace-pre-wrap rounded-md bg-[var(--color-bg-raised)] p-3 font-mono text-xs leading-relaxed text-[var(--color-text-soft)] ring-1 ring-[var(--color-border-soft)]"
            >
              {formatRequestPreview(action.request)}
            </pre>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function TenantDriftNote({
  runTenantId,
  activeTenantId,
  tenants,
  allowRetarget,
  onRetargetCurrent,
}: {
  runTenantId: string | undefined;
  activeTenantId: string | undefined;
  tenants: TenantRecord[];
  allowRetarget: boolean;
  onRetargetCurrent: () => void;
}) {
  if (!runTenantId || runTenantId === activeTenantId) return null;
  const runTenant = tenants.find((tenant) => tenant.id === runTenantId);
  const activeTenant = activeTenantId
    ? tenants.find((tenant) => tenant.id === activeTenantId)
    : undefined;
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-l-2 border-[var(--color-warning)] bg-[var(--color-warning-soft)] px-4 py-3">
      <div className="flex min-w-0 flex-1 items-start gap-2 text-sm leading-relaxed text-[var(--color-text-soft)]">
        <IconWarning size={14} className="mt-0.5 shrink-0 text-[var(--color-warning)]" />
        <span>
          This run used {runTenant?.displayName ?? runTenantId}. The active tenant is now {activeTenant?.displayName ?? "not connected"}, so this result still reflects the original tenant.
        </span>
      </div>
      {allowRetarget ? (
        <Button variant="secondary" size="sm" onClick={onRetargetCurrent}>
          Re-run against current tenant
        </Button>
      ) : null}
    </div>
  );
}

function RunActionsMenu({
  run,
  agentName,
  tenantName,
}: {
  run: RunRecord;
  agentName: string;
  tenantName: string;
}) {
  const toast = useToast();
  const items: MenuEntry[] = [
    {
      id: "copy-report",
      label: "Copy report",
      icon: <IconCopy size={13} />,
      onSelect: () => {
        void copyTextToClipboard(runReportPlaintext(run, { agentName, tenantName }))
          .then(() => toast.success("Run report copied."))
          .catch((error) =>
            toast.error(error instanceof Error ? error.message : String(error)),
          );
      },
    },
    {
      id: "export",
      label: "Export",
      icon: <IconDownload size={13} />,
      onSelect: () => {
        void window.openAdminOS?.saveTextFile({
          suggestedName: `${run.agentSlug}-${run.id}.json`,
          content: runReportJson(run),
          filters: [{ name: "JSON", extensions: ["json"] }],
        });
      },
    },
    {
      id: "share",
      label: "Share",
      icon: <IconShare size={13} />,
      onSelect: () => {
        void window.openAdminOS?.saveTextFile({
          suggestedName: `${run.agentSlug}-${run.id}.md`,
          content: runReportMarkdown(run, { agentName, tenantName }),
          filters: [{ name: "Markdown", extensions: ["md"] }],
        });
      },
    },
    { id: "separator-id", type: "separator" },
    {
      id: "copy-id",
      label: "Copy run ID",
      icon: <IconCopy size={13} />,
      onSelect: () => {
        void copyTextToClipboard(run.id)
          .then(() => toast.success("Run ID copied."))
          .catch((error) =>
            toast.error(error instanceof Error ? error.message : String(error)),
          );
      },
    },
  ];
  return (
    <Menu
      ariaLabel="Run actions"
      items={items}
      trigger={
        <IconButton
          label="Run actions"
          tooltip="Copy, export, or share"
          size="sm"
          icon={<span className="text-md leading-none">•••</span>}
        />
      }
    />
  );
}

function BackToRuns({ onClick, run }: { onClick: () => void; run?: RunRecord }) {
  const { state } = useAppState();
  const navigate = useNavigate();
  const link = run && state.chatRunLinks?.find(entry => entry.tenantId === state.activeTenantId &&
    entry.tenantId === run.tenantId && entry.runId === run.id);
  const audit = run?.rbacAuditRunId && state.runs.find(source => source.id === run.rbacAuditRunId &&
    source.agentSlug === "intune-rbac-auditor" && source.tenantId === run.tenantId && source.tenantId === state.activeTenantId);
  return (
    <>
    {audit ? (
      <button type="button" className="mr-3 inline-flex items-center gap-1.5 rounded text-[var(--color-text-soft)] hover:underline focus-visible:ring-2"
        onClick={() => navigate(`/runs/${encodeURIComponent(audit.id)}`)}>
        <IconArrowLeft size={12} aria-hidden="true" /> Back to RBAC audit
      </button>
    ) : null}
    {link ? (
      <button type="button" className="mr-3 inline-flex items-center gap-1.5 rounded text-[var(--color-text-soft)] hover:underline focus-visible:ring-2"
        onClick={() => navigate(`/chat/${encodeURIComponent(link.conversationId)}?message=${encodeURIComponent(link.messageId ?? link.receiptId)}`)}>
        <IconArrowLeft size={12} aria-hidden="true" /> Back to conversation
      </button>
    ) : null}
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded text-[var(--color-text-muted)] transition-colors hover:text-[var(--color-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]"
    >
      <IconArrowLeft size={12} aria-hidden="true" /> Runs
    </button>
    </>
  );
}

function TrustLine({ local, detail }: { local: boolean; detail: string }) {
  return (
    <div className="flex items-start gap-2 text-xs leading-relaxed text-[var(--color-text-muted)]">
      <StatusDot tone={local ? "success" : "warning"} />
      <span>{detail}</span>
    </div>
  );
}

function formatRequestPreview(request: NonNullable<WriteAction["request"]>): string {
  const head = `${request.method} ${request.path}`;
  if (request.body === undefined) return head;
  let body: string;
  try {
    body = JSON.stringify(request.body, null, 2);
  } catch {
    body = String(request.body);
  }
  return `${head}\n\n${body}`;
}

function actionRequestSummary(action: WriteAction): string {
  const request = action.request;
  if (!request) return `${action.kind}: ${action.label}`;
  const requestTarget = `${request.method} ${request.path}`;
  if (request.body === undefined) return requestTarget;
  if (
    request.body !== null &&
    typeof request.body === "object" &&
    !Array.isArray(request.body)
  ) {
    const fields = Object.entries(request.body as Record<string, unknown>);
    if (fields.length === 0) return `${requestTarget} · body: {}`;
    return `${requestTarget} · ${fields
      .map(([field, value]) => `${field}: ${requestSummaryValue(value)}`)
      .join(" · ")}`;
  }
  return `${requestTarget} · body: ${requestSummaryValue(request.body)}`;
}

function requestSummaryValue(value: unknown): string {
  if (value === undefined) return "undefined";
  if (value === null) return "null";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function capitalize(value: string): string {
  return `${value.charAt(0).toUpperCase()}${value.slice(1)}`;
}
