import { lazy, Suspense, useEffect, useRef, useState } from "react";

import { Button } from "../components/Button";
import { DeviceTile } from "../components/DeviceTile";
import { IconLogo } from "../components/icons";
import { providerDataLocation } from "../copy";
import { agentNeeds } from "../shared/agent-needs";
import {
  activeOrganizationOf, organizationForTenant, providerForModel, resolveOrganizations, resolveRunModel, serviceStatus,
  type FirstRunCheckpoint, type RegistryAgentSummary, type RunRecord, type TenantRecord,
} from "../shared/openAdminOS";
import { useAppState } from "../state";
import { OnboardingSteps } from "./OnboardingSteps";

const AgentDetail = lazy(() => import("../pages/AgentDetail"));
const reports = {
  "compliance-overview": { name: "Compliance overview", count: "totalDevices", noun: "device" },
  "user-license-overview": { name: "User license overview", count: "total", noun: "user" },
} as const;
type ReportId = keyof typeof reports;
export type GuidedCheckpoint = Extract<FirstRunCheckpoint, { step: "agent" | "review" | "result" }>;

function isReport(slug: string): slug is ReportId {
  return Object.hasOwn(reports, slug);
}

function reportIds(tenant: TenantRecord | undefined): ReportId[] {
  if (!tenant) return [];
  const intune = serviceStatus(tenant, "intune");
  const entra = serviceStatus(tenant, "entra");
  const candidates = [
    { id: "compliance-overview", status: intune },
    { id: "user-license-overview", status: entra },
  ] as const;
  return candidates.filter(item => item.status === "connected").map(item => item.id)
    .concat(candidates.filter(item => item.status === "partial").map(item => item.id));
}

function reportResult(run: RunRecord, agentId: ReportId, organization: string): string {
  const report = reports[agentId];
  const count = run.result && typeof run.result === "object"
    ? (run.result as Record<string, unknown>)[report.count]
    : undefined;
  return typeof count === "number" && Number.isSafeInteger(count) && count >= 0
    ? `First run finished. ${report.name} read ${count.toLocaleString()} ${report.noun}${count === 1 ? "" : "s"} from ${organization}.`
    : `First run finished. ${report.name} completed in ${organization}.`;
}

function recovery(run: RunRecord | undefined) {
  if (run?.modelFit || run?.failureReason?.code === "context-too-small") {
    return {
      title: "This model is too small for the report",
      detail: "Choose a model with a larger context window, then review and start the run again.",
      action: "Choose a model",
    };
  }
  if (run?.accessDenial) {
    return {
      title: run.accessDenial.title,
      detail: `${run.accessDenial.message} ${run.accessDenial.recovery}`,
      action: "Open Connections",
    };
  }
  if (/\b429\b|too many requests|throttl/i.test(run?.error ?? "")) {
    return {
      title: "Microsoft Graph is throttling requests",
      detail: "Wait for Microsoft Graph to accept requests again, then review and start the run.",
      action: "Review run again",
    };
  }
  return {
    title: run ? "The first run did not finish" : "The run did not start",
    detail: "Review the run and its connections, then try again.",
    action: "Review run again",
  };
}

export function GuidedFirstRun({ checkpoint, onStep, onFinishLater, onExit, onStarted, started, saveError }: {
  checkpoint: GuidedCheckpoint;
  onStep: (checkpoint: GuidedCheckpoint) => void;
  onFinishLater: (checkpoint: GuidedCheckpoint) => void;
  onExit: (path: string) => void;
  onStarted: (run: RunRecord) => void;
  started: RunRecord | null;
  saveError: string | null;
}) {
  const { state, registryAgents, installAgent, refreshRegistry } = useAppState();
  const organization = activeOrganizationOf(state);
  const tenant = state.tenants.find(entry => entry.id === organization?.connections.microsoft365?.tenantId);
  const candidates = reportIds(tenant);
  const recommendations = candidates.map(id => ({
    id,
    entry: registryAgents.find(entry => entry.slug === id && entry.mode === "read"),
  }));
  const [picked, setPicked] = useState<ReportId>();
  const previous = checkpoint.step === "agent" ? checkpoint.agentId : undefined;
  const chosen = recommendations.find(item => item.id === (picked ?? previous) && Boolean(item.entry))
    ?? recommendations.find(({ entry }) => entry && agentNeeds(entry, tenant).action.kind === "run")
    ?? recommendations.find(item => Boolean(item.entry));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const heading = useRef<HTMLHeadingElement>(null);
  const { organizationId } = checkpoint;
  const agentId = checkpoint.agentId && isReport(checkpoint.agentId) ? checkpoint.agentId : undefined;
  const savedRun = checkpoint.step === "result"
    ? state.runs.find(run => run.id === checkpoint.runId && run.agentSlug === agentId && run.tenantId === tenant?.id)
    : undefined;
  const startedRun = checkpoint.step === "result" && started?.id === checkpoint.runId && started.tenantId === tenant?.id
    ? started : undefined;
  const activeRun = startedRun?.status === "completed" && savedRun?.status !== "completed"
    ? startedRun : savedRun ?? startedRun;
  const succeeded = activeRun?.status === "completed";
  const running = activeRun?.status === "queued" || activeRun?.status === "running";
  const screenTitle = checkpoint.step === "result"
    ? succeeded ? "First run result" : running ? "First run in progress" : recovery(activeRun).title
    : "Run a first agent";
  useEffect(() => { heading.current?.focus(); }, [checkpoint.step, screenTitle]);

  const endpoint = state.providers.find(provider => provider.id === state.activeProviderId);
  const model = resolveRunModel({ provider: endpoint, activeModelByProviderId: state.activeModelByProviderId, preferredModel: chosen?.entry?.preferredModel }).model;
  const provider = providerForModel(endpoint, model);
  const installed = state.installedAgents.find(agent => agent.slug === agentId && agent.mode === "read");
  const investigator = registryAgents.find(agent => agent.slug === "sign-in-failure-explainer" && agent.mode === "read");
  const resultOrganization = organizationForTenant(resolveOrganizations(state), activeRun?.tenantId)?.name
    ?? organization?.name ?? "the organization";

  async function review(entry: RegistryAgentSummary) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      if (!state.installedAgents.some(agent => agent.slug === entry.slug)) await installAgent(entry.id);
      onStep({ step: "review", organizationId, agentId: entry.slug });
    } catch {
      setError("The agent could not be installed. Check your connection, then try again.");
    } finally {
      setBusy(false);
    }
  }

  async function retryRegistry() {
    setBusy(true);
    setError(undefined);
    try {
      await refreshRegistry();
    } catch {
      setError("The agent registry could not be reached. Check your connection, then try again.");
    } finally {
      setBusy(false);
    }
  }

  const platform = window.openAdminOS?.platform;
  return (
    <div className="scan-screen flex h-full flex-col bg-[var(--color-bg)] text-[var(--color-text)]" data-phase="settled">
      <header className={`app-region-drag flex h-[52px] shrink-0 items-center gap-2 pl-4 ${platform === "macos" ? "pl-[92px]" : ""}`}
        style={{ paddingRight: platform === "windows" ? 140 : 16 }}>
        <IconLogo size={21} />
        <span className="font-serif font-medium">OpenAdminOS</span>
        <span className="ml-auto truncate text-xs text-[var(--color-text-muted)]">{organization?.name ?? "No organization"}</span>
      </header>
      <div className="px-4 pb-2"><OnboardingSteps current={checkpoint.step === "result" ? 3 : 2} /></div>
      <main id="main-content" aria-labelledby="guided-first-run-heading" className="min-h-0 flex-1 overflow-y-auto">
        <div className="scan-grid mx-auto grid min-h-full max-w-[1080px] items-center gap-6 px-6 py-6 min-[860px]:grid-cols-2 min-[860px]:px-12">
          <div className="relative mx-auto hidden aspect-square w-full max-w-[380px] place-items-center min-[860px]:grid" aria-hidden="true">
            <div className="absolute inset-[12%] rounded-full border border-[var(--color-border)]" />
            <div className="absolute inset-[27%] rounded-full border border-dashed border-[var(--color-border-strong)]" />
            <DeviceTile />
          </div>
          <section className="mx-auto w-full max-w-[480px] space-y-4">
            <h1 id="guided-first-run-heading" ref={heading} tabIndex={-1} className="font-serif text-display font-medium focus:outline-none">{screenTitle}</h1>
            {checkpoint.step === "agent" ? (
              <>
                <p className="text-[var(--color-text-soft)]">
                  Choose a read-only report for this organization.
                  {provider && !provider.isLocal ? ` The report sends prompts and tenant context to ${providerDataLocation(provider)}.` : ""}
                </p>
                {state.registryRefreshError ? (
                  <div className="space-y-3 rounded-lg border border-[var(--color-border-soft)] p-4">
                    <p role="status">The agent registry is unreachable. Check your internet connection and try again.</p>
                    <Button disabled={busy} onClick={() => void retryRegistry()}>{busy ? "Checking registry…" : "Try again"}</Button>
                  </div>
                ) : recommendations.length === 0 ? (
                  <p role="status">Connect Intune or Entra in the active organization to choose a recommended report.</p>
                ) : (
                  <fieldset className="divide-y divide-[var(--color-border-soft)] rounded-lg border border-[var(--color-border-soft)] bg-[var(--color-surface)]">
                    <legend className="sr-only">Recommended agents</legend>
                    {recommendations.map(({ id, entry }) => (
                      <label key={id} className="flex items-start gap-3 p-3">
                        <input type="radio" name="first-agent" checked={chosen?.id === id && Boolean(entry)}
                          disabled={busy || !entry} onChange={() => setPicked(id)} className="mt-1 accent-[var(--color-accent)]" />
                        <span>
                          <span className="block font-medium">{entry?.name ?? reports[id].name}</span>
                          <span className="block text-sm text-[var(--color-text-muted)]">{entry?.description ?? "This report is unavailable in the agent registry."}</span>
                        </span>
                      </label>
                    ))}
                  </fieldset>
                )}
                <div className="flex flex-wrap gap-2">
                  {chosen?.entry && !state.registryRefreshError ? (
                    <Button variant="primary" disabled={busy} onClick={() => void review(chosen.entry!)}>
                      {busy ? "Installing…" : "Install and review"}
                    </Button>
                  ) : null}
                  <Button variant="secondary" disabled={busy} onClick={() => onExit("/marketplace?kind=agents")}>Browse agents</Button>
                  {candidates.length === 0 ? <Button variant="secondary" onClick={() => onExit("/connections")}>Open Connections</Button> : null}
                </div>
              </>
            ) : checkpoint.step === "review" ? (
              installed ? (
                <Suspense fallback={<p role="status">Opening run review…</p>}>
                  <AgentDetail startRunOnOpen guidedRun={{
                    slug: installed.slug,
                    onClose: () => onStep({ step: "agent", organizationId }),
                    onFinishLater: () => onFinishLater(checkpoint),
                    onStarted,
                  }} />
                </Suspense>
              ) : (
                <>
                  <p role="status">The report is no longer installed. Choose a first agent to continue.</p>
                  <Button onClick={() => onStep({ step: "agent", organizationId })}>Choose a first agent</Button>
                </>
              )
            ) : succeeded && activeRun && agentId ? (
              <>
                <p role="status">{reportResult(activeRun, agentId, resultOrganization)}</p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" onClick={() => onExit("/chat")}>Open Chat</Button>
                  <Button variant="secondary" onClick={() => onExit(`/agents/${agentId}?action=schedule`)}>Schedule this agent</Button>
                </div>
                {investigator ? <div className="border-t border-[var(--color-border-soft)] pt-3">
                  <h2 className="font-medium">Try an investigator next</h2>
                  <p className="my-2 text-sm text-[var(--color-text-muted)]">{investigator.description}</p>
                  <Button variant="secondary" onClick={() => onExit(`/agents/${investigator.slug}`)}>{investigator.name}</Button>
                </div> : null}
              </>
            ) : running ? (
              <p role="status">The report is running in {resultOrganization}.</p>
            ) : (
              <>
                <p role="status">{recovery(activeRun).detail}</p>
                <Button variant="primary" onClick={() => {
                  const { action } = recovery(activeRun);
                  if (action === "Choose a model") onExit("/settings/providers");
                  else if (action === "Open Connections") onExit("/connections");
                  else onStep(agentId ? { step: "review", organizationId, agentId } : { step: "agent", organizationId });
                }}>{recovery(activeRun).action}</Button>
              </>
            )}
            {!succeeded && (checkpoint.step !== "review" || !installed) ? (
              <Button variant="ghost" disabled={busy} onClick={() => {
                onFinishLater(checkpoint.step === "agent" && chosen ? { ...checkpoint, agentId: chosen.id } : checkpoint);
              }}>Finish later</Button>
            ) : null}
            {error || saveError ? <p role="status" className="text-[var(--color-danger)]">{error ?? saveError}</p> : null}
          </section>
        </div>
      </main>
    </div>
  );
}
