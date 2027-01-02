import { OLLAMA_CLOUD_LOCATION, OLLAMA_CLOUD_NAME, tenantsNamedByOrganization, type ProviderSummary } from "@openadminos/agent-sdk";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { PageBody, PageHeader } from "../components/AppShell";
import { IconChevronDown, IconSearch } from "../components/icons";
import { stripMarkdownToPlainText } from "../components/MarkdownPreview";
import {
  Button,
  Menu,
  Section,
  SegmentedControl,
  StatusDot,
  Toolbar,
  type BadgeTone,
  type StatusDotTone,
  type MenuEntry,
} from "../components/ui";
import { RUN_LOCATION_COPY, historicalRunProvider, pairedInferenceCopy, runLocationLabel } from "../copy";
import { useAppState } from "../state";
import type { RunRecord, RunStatus } from "../shared/openAdminOS";

type RunFilter = "all" | "failed" | "review" | "planned";
type RunTrigger = "manual" | "scheduled" | "team" | "chat" | "gateway";

const terminalStatuses = new Set<RunStatus>([
  "planned",
  "completed",
  "failed",
  "rejected",
  "cancelled",
]);

export default function Runs() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { state } = useAppState();
  const tenants = useMemo(() => tenantsNamedByOrganization({
    organizations: state.organizations, tenants: state.tenants,
  }), [state.organizations, state.tenants]);
  // Search can contain tenant data. Carry it back in navigation state, off the URL.
  const [search, setSearch] = useState(() => ({
    owner: state.activeTenantId,
    text: location.state?.runSearchOwner === state.activeTenantId && typeof location.state?.runSearch === "string"
      ? location.state.runSearch as string : "",
  }));
  const query = search.owner === state.activeTenantId ? search.text : "";
  const [nowMs, setNowMs] = useState(() => Date.now());

  const statusParam = searchParams.get("status");
  const statusFilter: RunFilter =
    statusParam === "failed" || statusParam === "review" || statusParam === "planned" ? statusParam : "all";
  // An absent filter follows the active organization, including No organization.
  const tenantParam = searchParams.get("tenant") || undefined;
  const tenantFilter = tenantParam ?? (state.activeTenantId || "none");
  const scopedRuns = useMemo(() => tenantFilter === "all" ? state.runs :
    state.runs.filter(run => (run.tenantId || "none") === tenantFilter), [state.runs, tenantFilter]);
  const scopeLabel = tenantFilter === "all" ? "All organizations" : tenantFilter === "none" ? "No organization" :
    tenants.find(tenant => tenant.id === tenantFilter)?.displayName ?? "Unknown organization";
  const agentFilter = searchParams.get("agent") ?? "";
  const triggerParam = searchParams.get("trigger");
  const triggerFilter: RunTrigger | "" = isRunTrigger(triggerParam) ? triggerParam : "";
  // "desktop" for this computer, otherwise a sandbox id.
  const whereFilter = searchParams.get("where") ?? "";

  const runningCount = scopedRuns.filter(
    (run) => run.status === "queued" || run.status === "running",
  ).length;

  useEffect(() => {
    if (runningCount === 0) return;
    const interval = window.setInterval(() => setNowMs(Date.now()), 1_000);
    return () => window.clearInterval(interval);
  }, [runningCount]);

  const filteredRuns = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return scopedRuns.filter((run) => {
      if (agentFilter && run.agentSlug !== agentFilter) return false;
      if (triggerFilter && triggerForRun(run) !== triggerFilter) return false;
      if (whereFilter && runLocationKey(run) !== whereFilter) return false;
      if (!normalizedQuery) return true;
      const agentName = agentNameForRun(run, state.installedAgents);
      const tenantName = tenantNameForRun(run, tenants);
      return [
        agentName,
        run.agentSlug,
        run.id,
        tenantName,
        run.summary,
        run.plan?.summary,
        run.providerId,
        runLocationLabel(run.executedOn),
      ].some((value) => value?.toLocaleLowerCase().includes(normalizedQuery));
    });
  }, [
    agentFilter,
    query,
    state.installedAgents,
    scopedRuns,
    tenants,
    triggerFilter,
    whereFilter,
  ]);

  const needsReview = useMemo(
    () =>
      filteredRuns
        .filter((run) => run.status === "awaiting-confirmation")
        .sort((left, right) => Date.parse(right.queuedAt) - Date.parse(left.queuedAt)),
    [filteredRuns],
  );
  const running = useMemo(
    () =>
      filteredRuns
        .filter((run) => run.status === "queued" || run.status === "running")
        .sort((left, right) => Date.parse(right.queuedAt) - Date.parse(left.queuedAt)),
    [filteredRuns],
  );
  const history = useMemo(() => {
    if (statusFilter === "review") return [];
    return filteredRuns.filter((run) => {
      if (!terminalStatuses.has(run.status)) return false;
      if (statusFilter === "planned") return run.status === "planned";
      return statusFilter !== "failed" || run.status === "failed";
    });
  }, [filteredRuns, statusFilter]);
  const hasActiveHistoryFilters = Boolean(
    query.trim() || statusFilter !== "all" || tenantParam || agentFilter || triggerFilter || whereFilter,
  );

  useEffect(() => {
    const anchor = location.hash.slice(1);
    if (!anchor) return;
    const frame = window.requestAnimationFrame(() => {
      const section = document.getElementById(anchor);
      const scrollRoot = section?.closest<HTMLElement>(".app-page-body");
      if (!(section instanceof HTMLElement) || !scrollRoot) return;
      const rootRect = scrollRoot.getBoundingClientRect();
      const sectionRect = section.getBoundingClientRect();
      const top = Math.max(
        0,
        scrollRoot.scrollTop + sectionRect.top - rootRect.top - 16,
      );
      if (typeof scrollRoot.scrollTo === "function") {
        scrollRoot.scrollTo({ top, behavior: "auto" });
      } else {
        scrollRoot.scrollTop = top;
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [history.length, location.hash, needsReview.length, running.length]);

  const updateParam = (key: string, value?: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    setSearchParams(next, { replace: true });
  };

  const openRun = (run: RunRecord) => {
    const filters = searchParams.toString();
    navigate({
      pathname: `/runs/${encodeURIComponent(run.id)}`,
      search: filters ? `?${filters}` : "",
    }, { state: { runSearch: query, runSearchOwner: state.activeTenantId } });
  };

  const agentOptions = useMemo(() => {
    const options = new Map<string, string>();
    for (const run of scopedRuns) {
      options.set(run.agentSlug, agentNameForRun(run, state.installedAgents));
    }
    return [...options.entries()].sort((left, right) => left[1].localeCompare(right[1]));
  }, [state.installedAgents, scopedRuns]);

  const sandboxOptions = useMemo(() => {
    const options = new Map<string, string>();
    for (const run of scopedRuns) {
      if (run.executedOn?.kind === "sandbox") options.set(run.executedOn.sandboxId, run.executedOn.name);
    }
    return [...options.entries()].sort((left, right) => left[1].localeCompare(right[1]));
  }, [scopedRuns]);

  const selectTenant = (id: string) => {
    if (id !== tenantFilter) setSearch({ owner: state.activeTenantId, text: "" });
    updateParam("tenant", id === (state.activeTenantId || "none") ? undefined : id);
  };
  const filterMenuItems: MenuEntry[] = [
    {
      id: "tenant-all",
      label: `Organization: All${tenantFilter === "all" ? " (selected)" : ""}`,
      onSelect: () => selectTenant("all"),
    },
    {
      id: "tenant-none",
      label: `No organization${tenantFilter === "none" ? " (selected)" : ""}`,
      onSelect: () => selectTenant("none"),
    },
    ...tenants.map<MenuEntry>((tenant) => ({
      id: `tenant-${tenant.id}`,
      label: `Organization: ${tenant.displayName}${tenantFilter === tenant.id ? " (selected)" : ""}`,
      onSelect: () => selectTenant(tenant.id),
    })),
    { id: "separator-trigger", type: "separator" },
    {
      id: "trigger-all",
      label: `Trigger: All${triggerFilter ? "" : " (selected)"}`,
      onSelect: () => updateParam("trigger"),
    },
    ...(["manual", "scheduled", "team", "chat", "gateway"] as const).map<MenuEntry>(
      (trigger) => ({
        id: `trigger-${trigger}`,
        label: `Trigger: ${capitalize(trigger)}${triggerFilter === trigger ? " (selected)" : ""}`,
        onSelect: () => updateParam("trigger", trigger),
      }),
    ),
    { id: "separator-where", type: "separator" },
    {
      id: "where-all",
      label: `${RUN_LOCATION_COPY.filterAll}${whereFilter ? "" : " (selected)"}`,
      onSelect: () => updateParam("where"),
    },
    {
      id: "where-desktop",
      label: `${RUN_LOCATION_COPY.filterOption(RUN_LOCATION_COPY.thisComputer)}${whereFilter === "desktop" ? " (selected)" : ""}`,
      onSelect: () => updateParam("where", "desktop"),
    },
    ...sandboxOptions.map<MenuEntry>(([sandboxId, name]) => ({
      id: `where-sandbox-${sandboxId}`,
      label: `${RUN_LOCATION_COPY.filterOption(name)}${whereFilter === `sandbox:${sandboxId}` ? " (selected)" : ""}`,
      onSelect: () => updateParam("where", `sandbox:${sandboxId}`),
    })),
    { id: "separator-agent", type: "separator" },
    {
      id: "agent-all",
      label: `Agent: All${agentFilter ? "" : " (selected)"}`,
      onSelect: () => updateParam("agent"),
    },
    ...agentOptions.map<MenuEntry>(([slug, name]) => ({
      id: `agent-${slug}`,
      label: `Agent: ${name}${agentFilter === slug ? " (selected)" : ""}`,
      onSelect: () => updateParam("agent", slug),
    })),
  ];

  const reviewsOutsideScope = tenantFilter === "all" ? 0 : state.runs.filter(
    run => run.status === "awaiting-confirmation" && (run.tenantId || "none") !== tenantFilter,
  ).length;
  const activeFilterCount = [tenantParam, agentFilter, triggerFilter, whereFilter].filter(Boolean).length;
  return (
    <>
      <PageHeader title="Runs" subtitle={<span className="block truncate">{scopeLabel}</span>} />
      <PageBody>
        <div className="calm-page-column space-y-7">
          {reviewsOutsideScope > 0 && (
            <button type="button" className="text-sm text-[var(--color-text-soft)] underline underline-offset-2"
              onClick={() => {
                setSearch({ owner: state.activeTenantId, text: "" });
                setSearchParams({ tenant: "all", status: "review" }, { replace: true });
              }}>
              {reviewsOutsideScope} awaiting review outside this view. Show all reviews
            </button>
          )}
          {needsReview.length > 0 && (statusFilter === "all" || statusFilter === "review") ? (
            <Section id="needs-review" title="Needs review" className="scroll-mt-4">
              <div>
                {needsReview.map((run) => (
                  <RunListRow
                    key={run.id}
                    run={run}
                    title={agentNameForRun(run, state.installedAgents)}
                    tenant={tenantNameForRun(run, tenants)}
                    description={runDescription(run, state.providers, tenants, false)}
                    detail={reviewSummary(run)}
                    nowMs={nowMs}
                    action={<Button size="sm" variant="secondary" onClick={() => openRun(run)}>Review</Button>}
                  />
                ))}
              </div>
            </Section>
          ) : null}

          {running.length > 0 && statusFilter === "all" ? (
            <Section id="running" title="Running" className="scroll-mt-4">
              <div>
                {running.map((run) => {
                  const completed = run.steps.filter(
                    (step) => step.status === "completed" || step.status === "skipped",
                  ).length;
                  const total = run.steps.length;
                  const progress = total > 0 ? Math.round((completed / total) * 100) : 0;
                  return (
                    <button
                      key={run.id}
                      type="button"
                      onClick={() => openRun(run)}
                      className="calm-list-row w-full text-left"
                    >
                      <span className="calm-row-icon"><StatusDot tone={run.status === "running" ? "info" : "warning"} className={run.status === "running" ? "calm-status-pulse" : ""} /></span>
                      <span className="min-w-0 flex-1">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="truncate font-medium text-[var(--color-text)]">
                          {agentNameForRun(run, state.installedAgents)}
                          </span>
                          <span className="inline-flex items-center gap-1.5 text-sm text-[var(--color-text-muted)]"><StatusDot tone={run.status === "running" ? "info" : "warning"} />{statusLabel(run.status)}</span>
                        </span>
                        <span className="mt-0.5 block truncate text-sm text-[var(--color-text-muted)]">{runDescription(run, state.providers, tenants)}</span>
                        <span className="mt-1 block max-w-sm">
                          <span className="mb-1 flex items-center justify-between gap-2 text-xs text-[var(--color-text-muted)]">
                          <span>{total > 0 ? `${completed} of ${total} steps` : "Preparing pipeline"}</span>
                          <span className="tabular-nums">{progress}%</span>
                          </span>
                          <span className="block h-1 overflow-hidden rounded-full bg-[var(--color-bg-raised)]">
                          <div
                            className="h-full rounded-full bg-[var(--color-info)] transition-transform motion-reduce:transition-none"
                            style={{ width: `${progress}%` }}
                          />
                          </span>
                        </span>
                      </span>
                      <span className="shrink-0 text-right text-sm tabular-nums text-[var(--color-text-soft)]">
                        {formatDuration(run, nowMs)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </Section>
          ) : null}

          <Section id="history" title="History" className="scroll-mt-4">
            <div className="space-y-3">
              <Toolbar
                aria-label="Run history controls"
                search={
                  <div className="relative min-w-[220px] flex-1 sm:max-w-[320px]">
                    <IconSearch
                      size={14}
                      aria-hidden="true"
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]"
                    />
                    <label htmlFor="run-search" className="sr-only">
                      Search runs
                    </label>
                    <input
                      id="run-search"
                      name="run-search"
                      type="search"
                      value={query}
                      onChange={(event) => setSearch({ owner: state.activeTenantId, text: event.target.value })}
                      placeholder="Search runs"
                      autoComplete="off"
                      className="h-9 w-full rounded-lg bg-[var(--color-surface)] pl-9 pr-3 text-base text-[var(--color-text)] ring-1 ring-[var(--color-border)] placeholder:text-[var(--color-text-placeholder)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]"
                    />
                  </div>
                }
                filters={
                  <SegmentedControl
                    ariaLabel="Run status"
                    value={statusFilter}
                    onValueChange={(value) =>
                      updateParam("status", value === "all" ? undefined : value)
                    }
                    options={[
                      { id: "all", label: "All" },
                      { id: "failed", label: "Failed" },
                      { id: "review", label: "Needs review" },
                      { id: "planned", label: "Dry runs" },
                    ]}
                  />
                }
                actions={
                  <Menu
                    ariaLabel="Filter runs"
                    items={filterMenuItems}
                    trigger={
                      <Button
                        size="sm"
                        variant="secondary"
                        trailingIcon={<IconChevronDown size={12} />}
                      >
                        {activeFilterCount > 0 ? `Filter (${activeFilterCount})` : "Filter"}
                      </Button>
                    }
                  />
                }
              />
              <ul aria-label="Run history" className="calm-row-list">
                {[...history]
                  .sort((left, right) => Date.parse(right.startedAt ?? right.queuedAt) - Date.parse(left.startedAt ?? left.queuedAt))
                  .map((run) => (
                    <li key={run.id}>
                      <button type="button" onClick={() => openRun(run)} className="calm-list-row w-full text-left">
                        <span className="calm-row-icon"><StatusDot tone={statusDotTone(run.status)} /></span>
                        <span className="min-w-0 flex-1">
                          <span className="flex min-w-0 flex-wrap items-center gap-x-2">
                            <span className="truncate font-medium text-[var(--color-text)]">{agentNameForRun(run, state.installedAgents)}</span>
                            <span className="inline-flex items-center gap-1.5 text-sm text-[var(--color-text-muted)]"><StatusDot tone={statusDotTone(run.status)} />{statusLabel(run.status)}</span>
                          </span>
                          <span className="mt-0.5 block truncate text-sm text-[var(--color-text-muted)]">{runDescription(run, state.providers, tenants)}</span>
                          <span className="sr-only">{tenantNameForRun(run, tenants)}</span>
                          <span className="sr-only">{run.id}</span>
                        </span>
                        <span className="shrink-0 text-right text-sm text-[var(--color-text-muted)]">
                          <span className="block">{formatAge(run.startedAt ?? run.queuedAt, nowMs)}</span>
                          <span className="block text-xs tabular-nums">{formatDuration(run, nowMs)}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                {history.length === 0 && (statusFilter !== "review" || needsReview.length === 0) ? (
                  <li role="status" className="px-6 py-10 text-center">
                    <div className="font-medium text-[var(--color-text)]">{statusFilter === "review" ? "No runs awaiting review" : hasActiveHistoryFilters ? "No runs found" : "No finished runs yet"}</div>
                    <p className="mt-1 text-sm text-[var(--color-text-muted)]">{hasActiveHistoryFilters ? "Change the search or filters to see more runs." : scopedRuns.length === 0 ? "Runs appear here after an agent starts. Use Filter to see other organizations." : "Finished runs will appear here."}</p>
                  </li>
                ) : null}
              </ul>
            </div>
          </Section>
        </div>
      </PageBody>
    </>
  );
}

function RunListRow({
  run,
  title,
  tenant,
  description,
  detail,
  nowMs,
  action,
}: {
  run: RunRecord;
  title: string;
  tenant: string;
  description: string;
  detail?: string;
  nowMs: number;
  action?: ReactNode;
}) {
  return (
    <div className="calm-list-row">
      <span className="calm-row-icon"><StatusDot tone={statusDotTone(run.status)} /></span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2">
          <span className="truncate font-medium text-[var(--color-text)]">{title}</span>
          <span className="text-sm text-[var(--color-text-soft)] [overflow-wrap:anywhere]">{tenant}</span>
          <span className="inline-flex items-center gap-1.5 text-sm text-[var(--color-text-muted)]"><StatusDot tone={statusDotTone(run.status)} />{statusLabel(run.status)}</span>
        </span>
        <span className="mt-0.5 block truncate text-sm text-[var(--color-text-muted)]">{detail ? `${detail} · ${description}` : description}</span>
      </span>
      <span className="shrink-0 text-xs tabular-nums text-[var(--color-text-muted)]">{formatAge(run.queuedAt, nowMs)}</span>
      {action ? <span className="calm-row-actions flex shrink-0" data-persistent="true">{action}</span> : null}
    </div>
  );
}

function statusDotTone(status: RunStatus): StatusDotTone {
  if (status === "failed" || status === "rejected" || status === "cancelled") return "danger";
  if (status === "planned") return "info";
  if (status === "completed") return "success";
  if (status === "awaiting-confirmation" || status === "queued") return "warning";
  return "info";
}

function runDescription(
  run: RunRecord,
  providers: ProviderSummary[],
  tenants: { id: string; displayName: string }[],
  includeTenant = true,
): string {
  // A sandbox run names the model on the sandbox, never a desktop provider
  // that happens to share its id.
  const sandbox = run.executedOn?.kind === "sandbox" ? run.executedOn : undefined;
  const provider = historicalRunProvider(run, providers);
  const providerName = sandbox
    ? RUN_LOCATION_COPY.sandboxProvider(sandbox.name)
    : provider?.name ?? run.providerId ?? "Provider not recorded";
  const boundary = sandbox
    ? RUN_LOCATION_COPY.sandboxBoundary(sandbox.name)
    : run.providerId === "machines" ? pairedInferenceCopy(provider)
    : run.providerId === "ollama" && provider?.name === OLLAMA_CLOUD_NAME ? OLLAMA_CLOUD_LOCATION
    : provider ? (provider.isLocal ? "local, stays on this device" : "hosted") : "location not recorded";
  const modelName = sandbox ? sandbox.model : run.model;
  const model = modelName ? ` · ${modelName}` : "";
  const tenant = includeTenant ? ` · ${tenantNameForRun(run, tenants)}` : "";
  return `${runLocationLabel(run.executedOn)} · ${providerName}${model} · ${boundary}${tenant} · ${capitalize(triggerForRun(run))}`;
}

/** The Where filter value of a run: "desktop", or "sandbox:<id>". */
function runLocationKey(run: RunRecord): string {
  return run.executedOn?.kind === "sandbox" ? `sandbox:${run.executedOn.sandboxId}` : "desktop";
}

export function agentNameForRun(
  run: RunRecord,
  agents: { slug: string; name: string }[],
): string {
  if (run.origin === "baseline-rollback") return "Baseline rollback";
  if (run.origin === "sophos-change") return "Sophos Central change";
  if (run.origin === "splashtop-change") return "Splashtop change";
  if (run.deviceControl?.clientName) return `Portal change from ${run.deviceControl.clientName}`;
  if (run.origin === "external-proposal") {
    return `External proposal from ${run.external?.clientName ?? "unknown client"}`;
  }
  return agents.find((agent) => agent.slug === run.agentSlug)?.name ?? run.agentSlug;
}

export function tenantNameForRun(
  run: RunRecord,
  tenants: { id: string; displayName: string }[],
): string {
  if (!run.tenantId) return "No organization";
  return tenants.find((tenant) => tenant.id === run.tenantId)?.displayName ?? run.tenantId;
}

export function providerNameForRun(
  run: RunRecord,
  providers: { id: string; name: string }[],
): string {
  if (!run.providerId) return "Not recorded";
  return providers.find((provider) => provider.id === run.providerId)?.name ?? run.providerId;
}

export function triggerForRun(run: RunRecord): RunTrigger {
  if (run.origin === "external-proposal") return "gateway";
  if (run.office || run.officeContext) return "team";
  const source = (run as RunRecord & { source?: { type?: string } }).source;
  if (source?.type === "intune-chat") return "chat";
  if (run.trigger === "schedule") return "scheduled";
  return "manual";
}

export function statusLabel(status: RunStatus): string {
  if (status === "planned") return "Dry run: not applied";
  if (status === "queued") return "Queued";
  if (status === "running") return "Running";
  if (status === "awaiting-confirmation") return "Awaiting confirmation";
  if (status === "completed") return "Completed";
  if (status === "rejected") return "Rejected";
  if (status === "cancelled") return "Cancelled";
  return "Failed";
}

export function statusTone(status: RunStatus): BadgeTone {
  if (status === "failed") return "danger";
  if (status === "completed") return "success";
  if (status === "running" || status === "planned") return "info";
  if (status === "queued" || status === "awaiting-confirmation") return "warning";
  return "neutral";
}

export function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDuration(run: RunRecord, nowMs = Date.now()): string {
  if (run.status === "queued") return "Queued";
  if (run.status === "awaiting-confirmation") return "Paused";
  const milliseconds = durationMs(run, nowMs);
  if (milliseconds === undefined) return "Not recorded";
  if (milliseconds < 1_000) return `${milliseconds}ms`;
  const seconds = milliseconds / 1_000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${Math.floor(seconds % 60).toString().padStart(2, "0")}s`;
}

function durationMs(run: RunRecord, nowMs = Date.now()): number | undefined {
  if (!run.startedAt) return undefined;
  const end = run.finishedAt ? Date.parse(run.finishedAt) : nowMs;
  const start = Date.parse(run.startedAt);
  const duration = end - start;
  return Number.isNaN(duration) || duration < 0 ? undefined : duration;
}

function reviewSummary(run: RunRecord): string {
  const summary = run.plan?.summary ?? run.summary;
  return summary ? stripMarkdownToPlainText(summary) : "Review the proposed actions.";
}

function formatAge(value: string, nowMs: number): string {
  const elapsed = nowMs - Date.parse(value);
  if (Number.isNaN(elapsed) || elapsed < 0) return "Now";
  if (elapsed < 60_000) return "Now";
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)}m`;
  if (elapsed < 86_400_000) return `${Math.floor(elapsed / 3_600_000)}h`;
  return `${Math.floor(elapsed / 86_400_000)}d`;
}

function capitalize(value: string): string {
  return `${value.charAt(0).toUpperCase()}${value.slice(1)}`;
}

function isRunTrigger(value: string | null): value is RunTrigger {
  return value === "manual" ||
    value === "scheduled" ||
    value === "team" ||
    value === "chat" ||
    value === "gateway";
}
