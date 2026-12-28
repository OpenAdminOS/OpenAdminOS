import { calendarLabel, localParts } from "../shared/calendar";
import { scheduleDueAtMs } from "../shared/agent-schedule";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { hasLicenseShortfall } from "../components/marketplace/AgentHubList";
import { NewAgentModal } from "../components/NewAgentModal";
import { PortableSkillModal } from "../components/PortableSkill";
import { SchedulesPausedNotice } from "../components/SchedulesPausedNotice";
import { useToast } from "../components/Toast";
import { AgentNeedChips } from "../components/AgentNeedChips";
import { AGENT_COPY, SCHEDULE_ORGANIZATION_COPY, SERVICE_COPY, userFacingErrorReason } from "../copy";
import { reportDestinations, resultDestinations, targetlessDestinations } from "../shared/delivery-destinations";
import { isReasoningWithoutAnswerRun } from "../shared/ollama-failure";
import {
  IconChevronDown,
  IconClock,
  IconFlask,
  IconMarketplace,
  IconPlay,
  IconSearch,
  IconSettings,
  IconShare,
} from "../components/icons";
import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  Menu,
  Tabs,
  type MenuEntry,
} from "../components/ui";
import type { AgentDisplay } from "../shared/agent-display";
import { formatAgentDisplayName } from "../shared/agent-display";
import {
  AVAILABLE_SERVICES,
  activeOrganizationOf,
  agentServiceIds,
  isPortableSkill,
  isServiceId,
  resolveOrganizations,
  serviceById,
  type AgentSummary,
  type ConnectorSummary,
  type InvalidAgentManifest,
  type PortableSkillSlug,
  type RunRecord,
  type ServiceId,
} from "../shared/openAdminOS";
import { createPendingIntent, type PendingIntent } from "../setup/pending-intent";
import { useSetupFlow } from "../setup/SetupFlowContext";
import { useAppState } from "../state";
import { agentNeeds, type AgentNeeds } from "../shared/agent-needs";

type ModeFilter = "all" | "read" | "write";

interface BatchNotice {
  organizationId: string;
  summary: string;
  skipped: { slug: string; name: string; reason: string }[];
}

/** Installed agents only. The registry catalog lives in the Marketplace. */
interface LibraryRow {
  id: string;
  slug: string;
  display: AgentDisplay;
  installed: AgentSummary;
  latestRun?: RunRecord;
  latestScheduledRun?: RunRecord;
  licenseMissing: boolean;
}

export default function AgentsHome() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();
  const { state, startRun } = useAppState();
  const { requireTenantAndProvider } = useSetupFlow();
  const [query, setQuery] = useState("");
  const [bulkRunning, setBulkRunning] = useState<"due" | "all" | null>(null);
  const [batchNotice, setBatchNotice] = useState<BatchNotice>();
  const [scheduler, setScheduler] = useState<{ enabled: boolean; canTurnOn: boolean } | null>(null);
  // Where schedule results go needs each connector's saved configuration:
  // undefined while loading, "failed" when the list could not be read.
  const [connectors, setConnectors] = useState<ConnectorSummary[] | "failed" | undefined>(undefined);
  const [schedulerBusy, setSchedulerBusy] = useState(false);
  const [schedulerError, setSchedulerError] = useState<string | null>(null);
  const resumedBatchRef = useRef<string | null>(null);
  const [editingInvalid, setEditingInvalid] = useState<InvalidAgentManifest | null>(null);
  const [skill, setSkill] = useState<PortableSkillSlug>();
  const invalidAgents = state.invalidAgents ?? [];
  const invalidEntryFor = (agent: AgentSummary | undefined) =>
    agent?.manifestError
      ? invalidAgents.find((entry) => entry.registryPath === agent.registryPath)
      : undefined;
  const editableInvalid = (entry: InvalidAgentManifest | undefined) =>
    entry?.source === "user" && entry.sourceText !== undefined ? entry : undefined;

  const modeParam = searchParams.get("mode");
  const modeFilter: ModeFilter = modeParam === "read" || modeParam === "write" ? modeParam : "all";
  const categoryFilter = searchParams.get("category") || "all";
  const serviceParam = searchParams.get("service");
  const serviceFilter: ServiceId | "all" = isServiceId(serviceParam) ? serviceParam : "all";
  const scheduledOnly = searchParams.get("filter") === "scheduled";
  const activeTab = scheduledOnly ? "schedules" : "installed";
  const updatesOnly = searchParams.get("updates") === "available";
  const addFlow = searchParams.get("add");
  const activeTenant = state.activeTenantId
    ? state.tenants.find((tenant) => tenant.id === state.activeTenantId)
    : undefined;
  const organizations = resolveOrganizations(state);
  const activeOrganization = activeOrganizationOf(state);
  const schedulesPaused = !activeOrganization;

  // Run due now and Run all scheduled run only the schedules of the active
  // organization; the others wait for their organization.
  const scheduledAgents = useMemo(
    () =>
      state.installedAgents.filter(
        (agent) =>
          agent.schedule?.enabled === true &&
          activeOrganization !== undefined &&
          agent.schedule.organizationId === activeOrganization.id &&
          (state.localScheduleIds?.includes(agent.id) ?? true),
      ),
    [activeOrganization, state.installedAgents, state.localScheduleIds],
  );
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!scheduledAgents.length) return;
    const id = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, [scheduledAgents.length]);
  const dueAgents = useMemo(
    () => scheduledAgents.filter(agent => scheduleDueAtMs(agent) <= now),
    [scheduledAgents, now],
  );
  // Run all can request an interval early. A dated slot stays reserved
  // until due, even when the user runs this agent separately.
  const batchAgents = useMemo(
    () => scheduledAgents.filter(agent => !agent.schedule?.calendar || dueAgents.includes(agent)),
    [scheduledAgents, dueAgents],
  );

  useEffect(() => {
    if (addFlow !== "teammate") return;
    const next = new URLSearchParams(searchParams);
    next.set("add", "teammate");
    navigate(
      { pathname: "/office", search: `?${next.toString()}`, hash: location.hash },
      { replace: true },
    );
  }, [addFlow, navigate, searchParams]);

  useEffect(() => {
    if (!scheduledOnly) return;
    let cancelled = false;
    setConnectors(undefined);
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
  }, [scheduledOnly]);

  useEffect(() => {
    if (!scheduledOnly) return;
    let cancelled = false;
    window.openAdminOS
      ?.getSchedulerLaunchSettings()
      .then((settings) => {
        if (!cancelled) setScheduler({ enabled: settings.enabled === true, canTurnOn: settings.supported === true && !settings.requiresTenant });
      })
      .catch(() => {
        if (!cancelled) setScheduler(null);
      });
    return () => {
      cancelled = true;
    };
  }, [scheduledOnly]);

  const runScheduledBatch = useCallback(
    async (agents: AgentSummary[], mode: "due" | "all") => {
      if (schedulesPaused) return;
      if (agents.length === 0) {
        toast.info(mode === "due" ? "No schedules are due." : "No schedules are enabled.");
        return;
      }
      if (
        !requireTenantAndProvider(
          createPendingIntent({
            kind: "scheduled-batch",
            mode,
            returnTo: "/agents?filter=scheduled",
          }),
        )
      ) {
        return;
      }
      setBulkRunning(mode);
      setBatchNotice(undefined);
      let started = 0;
      const skipped: BatchNotice["skipped"] = [];
      try {
        // The host checks ownership and availability again for every start.
        // A busy agent or a slot just consumed by the timer affects only that agent.
        for (const agent of agents) {
          let reason = agent.schedule?.lastSkipReason;
          if (!reason) {
            try {
              const run = await startRun(agent.slug, { trigger: "schedule" });
              if (run.status !== "failed") {
                started += 1;
                continue;
              }
              reason = run.summary ?? run.error;
            } catch (caught) {
              reason = caught instanceof Error ? caught.message : String(caught);
            }
          }
          skipped.push({
            slug: agent.slug,
            name: formatAgentDisplayName(agent),
            reason: userFacingErrorReason(reason) ?? "Check Runs and review the schedule before trying again.",
          });
        }
        const summary = `${started} scheduled ${started === 1 ? "run" : "runs"} queued.`;
        if (skipped.length) setBatchNotice({ organizationId: activeOrganization.id, summary, skipped });
        else toast.success(summary);
      } finally {
        setBulkRunning(null);
      }
    },
    [activeOrganization, requireTenantAndProvider, schedulesPaused, startRun, toast],
  );

  useEffect(() => {
    const routeState = location.state as { resumePendingIntent?: PendingIntent } | null;
    const resumed = routeState?.resumePendingIntent;
    if (
      resumed?.kind !== "scheduled-batch" ||
      resumedBatchRef.current === resumed.createdAt
    ) {
      return;
    }
    resumedBatchRef.current = resumed.createdAt;
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    void runScheduledBatch(
      resumed.mode === "due" ? dueAgents : batchAgents,
      resumed.mode,
    );
  }, [dueAgents, location.pathname, location.search, location.state, navigate, runScheduledBatch, batchAgents]);

  const scheduledFailure = scheduledOnly && state.schedulerStatus?.lastWakeAt
    ? state.runs.find((run) => run.trigger === "schedule" && run.queuedAt === state.schedulerStatus?.lastWakeAt)
    : undefined;
  const reasoningScheduleFailure = scheduledFailure?.status === "failed" && isReasoningWithoutAnswerRun(scheduledFailure)
    ? scheduledFailure
    : undefined;

  const sourceRows = useMemo<LibraryRow[]>(() => {
    const latestRun = (slug: string, scheduled = false) =>
      state.runs
        .filter((run) => run.agentSlug === slug && (!scheduled || run.trigger === "schedule"))
        .sort((left, right) => Date.parse(right.queuedAt) - Date.parse(left.queuedAt))[0];
    return state.installedAgents.map((agent) => ({
      id: agent.id,
      slug: agent.slug,
      display: toInstalledDisplay(agent),
      installed: agent,
      latestRun: latestRun(agent.slug),
      latestScheduledRun: latestRun(agent.slug, true),
      licenseMissing: hasLicenseShortfall(agent.requiresEntraTier, activeTenant?.entraTier),
    }));
  }, [activeTenant?.entraTier, state.installedAgents, state.runs]);

  const rowNeeds = (row: LibraryRow): AgentNeeds =>
    agentNeeds(row.installed, activeTenant, organizations.length > 0);

  const categories = useMemo(
    () => Array.from(new Set(sourceRows.map((row) => row.display.category))).sort(),
    [sourceRows],
  );
  const rows = sourceRows.filter((row) => {
    const normalizedQuery = query.trim().toLowerCase();
    const matchesQuery =
      normalizedQuery === "" ||
      [
        row.display.name,
        row.display.description,
        row.display.author.name,
        row.display.category,
      ]
        .join(" ")
        .toLowerCase()
        .includes(normalizedQuery);
    const matchesMode = modeFilter === "all" || row.display.mode === modeFilter;
    const matchesCategory = categoryFilter === "all" || row.display.category === categoryFilter;
    const matchesService =
      serviceFilter === "all" || agentServiceIds(row.display).includes(serviceFilter);
    const matchesSchedule = !scheduledOnly || row.installed.schedule?.enabled === true;
    const matchesUpdates = !updatesOnly || Boolean(row.installed.updateAvailable);
    return matchesQuery && matchesMode && matchesCategory && matchesService && matchesSchedule && matchesUpdates;
  });

  const sectionSize = scheduledOnly ? sourceRows.filter((row) => row.installed.schedule?.enabled).length : sourceRows.length;
  const noSchedules = scheduledOnly && sectionSize === 0;

  const setLibraryTab = (nextTab: string) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.delete("add");
      next.delete("source");
      if (nextTab === "schedules") next.set("filter", "scheduled");
      else next.delete("filter");
      return next;
    });
  };

  const setScheduledOnly = (enabled: boolean) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (enabled) next.set("filter", "scheduled");
      else next.delete("filter");
      return next;
    });
  };

  const setModeFilter = (mode: ModeFilter) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (mode === "all") next.delete("mode");
      else next.set("mode", mode);
      return next;
    });
  };

  const setCategoryFilter = (category: string) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (category === "all") next.delete("category");
      else next.set("category", category);
      return next;
    });
  };

  const setServiceFilter = (service: ServiceId | "all") => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (service === "all") next.delete("service");
      else next.set("service", service);
      return next;
    });
  };

  const setUpdatesOnly = (enabled: boolean) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (enabled) next.set("updates", "available");
      else next.delete("updates");
      return next;
    });
  };

  const closeAddFlow = () => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.delete("add");
      return next;
    }, { replace: true });
  };

  const openAgent = (slug: string, action?: string) => {
    const next = new URLSearchParams(searchParams);
    next.delete("add");
    if (action) next.set("action", action);
    else next.delete("action");
    navigate({
      pathname: `/agents/${encodeURIComponent(slug)}`,
      search: next.toString() ? `?${next.toString()}` : "",
    });
  };

  const reviewRun = (slug: string, dryRun = false) => {
    navigate({ pathname: `/agents/${encodeURIComponent(slug)}/confirm`, search: location.search },
      dryRun ? { state: { runChoice: { dryRun } } } : undefined);
  };

  function installedAgentMenu(row: LibraryRow): MenuEntry[] {
    const editable = editableInvalid(invalidEntryFor(row.installed));
    const slug = row.slug;
    if (isPortableSkill(slug)) {
      return [
        { id: "skill", label: "View PowerShell skill", onSelect: () => setSkill(slug) },
        { id: "uninstall", label: "Uninstall", danger: true, onSelect: () => openAgent(slug, "uninstall") },
      ];
    }
    return [
      ...(editable
        ? [{
            id: "edit-manifest",
            label: AGENT_COPY.invalidEditAction,
            onSelect: () => setEditingInvalid(editable),
          }]
        : []),
      {
        id: "schedule",
        label: "Schedule",
        icon: <IconClock size={13} />,
        disabled: Boolean(row.installed.manifestError),
        onSelect: () => openAgent(row.slug, "schedule"),
      },
      {
        id: "configure",
        label: "Configure",
        icon: <IconSettings size={13} />,
        onSelect: () => openAgent(row.slug, "configure"),
      },
      {
        id: "share",
        label: "Share",
        icon: <IconShare size={13} />,
        onSelect: () => openAgent(row.slug, "share"),
      },
      { id: "separator", type: "separator" },
      {
        id: "uninstall",
        label: "Uninstall",
        danger: true,
        onSelect: () => openAgent(row.slug, "uninstall"),
      },
    ];
  }

  const filterItems: MenuEntry[] = [
    {
      id: "mode-all",
      label: "All modes",
      checked: modeFilter === "all",
      radio: true,
      onSelect: () => setModeFilter("all"),
    },
    {
      id: "mode-read",
      label: "Read mode",
      checked: modeFilter === "read",
      radio: true,
      onSelect: () => setModeFilter("read"),
    },
    {
      id: "mode-write",
      label: "Write mode",
      checked: modeFilter === "write",
      radio: true,
      onSelect: () => setModeFilter("write"),
    },
    { id: "mode-separator", type: "separator" },
    {
      id: "category-all",
      label: "All categories",
      checked: categoryFilter === "all",
      radio: true,
      onSelect: () => setCategoryFilter("all"),
    },
    ...categories.map((category) => ({
      id: `category-${category}`,
      label: titleCase(category),
      checked: categoryFilter === category,
      radio: true,
      onSelect: () => setCategoryFilter(category),
    })),
    { id: "service-separator", type: "separator" as const },
    {
      id: "service-all",
      label: SERVICE_COPY.filterAll,
      checked: serviceFilter === "all",
      radio: true,
      onSelect: () => setServiceFilter("all"),
    },
    ...AVAILABLE_SERVICES.map((service) => ({
      id: `service-${service.id}`,
      label: SERVICE_COPY.filterLabel(service.title),
      checked: serviceFilter === service.id,
      radio: true,
      onSelect: () => setServiceFilter(service.id),
    })),
    { id: "filter-separator", type: "separator" as const },
    {
      id: "scheduled",
      label: "Scheduled only",
      checked: scheduledOnly,
      onSelect: () => setScheduledOnly(!scheduledOnly),
    },
    {
      id: "updates",
      label: "Updates available",
      checked: updatesOnly,
      onSelect: () => setUpdatesOnly(!updatesOnly),
    },
  ];

  return (
    <div className="calm-page-column">
      <section aria-labelledby="agent-library-title">
        <h2 id="agent-library-title" className="sr-only">Library</h2>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <Tabs
            ariaLabel="Agent library sections"
            value={activeTab}
            onValueChange={setLibraryTab}
            tabs={[
              { id: "installed", label: "Installed" },
              { id: "schedules", label: "Schedules" },
            ]}
          />
          <div className="flex min-w-0 flex-[1_1_300px] items-center justify-end gap-2">
            <label className="relative min-w-0 flex-1 sm:max-w-[280px]">
              <span className="sr-only">Search agents</span>
              <IconSearch size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]" />
              <input
                name="agent-library-search"
                type="search"
                autoComplete="off"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={scheduledOnly ? "Search scheduled agents…" : "Search installed agents…"}
                className="h-8 w-full rounded-lg bg-[var(--color-surface)] pl-9 pr-3 text-sm text-[var(--color-text)] ring-1 ring-[var(--color-border)] placeholder:text-[var(--color-text-placeholder)] focus:outline-none focus:ring-2 focus:ring-[var(--color-focus)]"
              />
            </label>
            <Menu ariaLabel="Filter agents" align="end" trigger={<Button size="sm" variant="ghost">Filter</Button>} items={filterItems} />
          </div>
        </div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--color-text-muted)]">
          <span>{rows.length} of {sectionSize} {scheduledOnly ? "scheduled" : "installed"} agents</span>
          <span className="flex items-center gap-2">
            {serviceFilter !== "all" ? (
              <Badge tone="info">{SERVICE_COPY.filterLabel(serviceById(serviceFilter).title)}</Badge>
            ) : null}
            {noSchedules ? null : scheduledOnly ? (
              <Menu
                ariaLabel="Schedule actions"
                align="end"
                trigger={
                  <Button size="sm" variant="ghost" trailingIcon={<IconChevronDown size={14} />}>
                    Schedule actions
                  </Button>
                }
                items={[
                  {
                    id: "run-due",
                    label: bulkRunning === "due" ? "Queueing due schedules" : `Run due now (${dueAgents.length})`,
                    disabled: schedulesPaused || bulkRunning !== null || dueAgents.length === 0,
                    icon: <IconPlay size={13} />,
                    onSelect: () => void runScheduledBatch(dueAgents, "due"),
                  },
                  {
                    id: "run-all",
                    label: bulkRunning === "all" ? "Queueing schedules" : batchAgents.length === scheduledAgents.length ? "Run all scheduled" : "Run intervals and due calendar schedules",
                    disabled: schedulesPaused || bulkRunning !== null || batchAgents.length === 0,
                    icon: <IconPlay size={13} />,
                    onSelect: () => void runScheduledBatch(batchAgents, "all"),
                  },
                ]}
              />
            ) : (
              <Button size="sm" variant="ghost" icon={<IconFlask size={14} />} onClick={() => setSkill("device-health-sample")}>
                PowerShell skill
              </Button>
            )}
          </span>
        </div>
        {/* The persistent warning with its fix comes first; one-time notes follow as plain text. */}
        {scheduledOnly && scheduledAgents.length > 0 && scheduler?.enabled === false ? (
          <div className="mb-2 flex items-center justify-between gap-3 rounded-lg bg-[var(--color-warning-soft)] px-3.5 py-2 text-sm text-[var(--color-warning)]">
            <span>{SCHEDULE_ORGANIZATION_COPY.backgroundOff}</span>
            <Button
              size="sm"
              variant="secondary"
              disabled={schedulerBusy}
              onClick={() => {
                if (!scheduler.canTurnOn) {
                  navigate("/settings/general?target=os-scheduler");
                  return;
                }
                setSchedulerBusy(true);
                setSchedulerError(null);
                void window.openAdminOS
                  ?.setSchedulerLaunchEnabled(true)
                  .then((next) => setScheduler({ enabled: next.enabled === true, canTurnOn: next.supported === true && !next.requiresTenant }))
                  .catch((caught) => setSchedulerError(caught instanceof Error ? caught.message : String(caught)))
                  .finally(() => setSchedulerBusy(false));
              }}
            >
              {schedulerBusy ? "Turning on" : scheduler.canTurnOn ? "Turn on" : "Open setting"}
            </Button>
          </div>
        ) : null}
        {schedulerError ? (
          <p role="alert" className="mb-2 text-sm text-[var(--color-danger)]">{SCHEDULE_ORGANIZATION_COPY.backgroundFailed(schedulerError)}</p>
        ) : null}
        {scheduledOnly ? <SchedulesPausedNotice className="mb-3" /> : null}
        {scheduledOnly && batchNotice && batchNotice.organizationId === activeOrganization?.id && (
          <div role="alert" className="mb-3 rounded-lg bg-[var(--color-warning-soft)] px-3 py-2 text-sm text-[var(--color-warning)]">
            <div className="flex items-center justify-between gap-3">
              <span>{batchNotice.summary} {batchNotice.skipped.length} skipped.</span>
              <Button size="sm" variant="ghost" onClick={() => setBatchNotice(undefined)}>Dismiss</Button>
            </div>
            <ul className="space-y-1 text-[var(--color-text-soft)]">
              {batchNotice.skipped.map(item => (
                <li key={item.slug} className="break-words"><span className="font-medium">{item.name}</span> · {item.reason}</li>
              ))}
            </ul>
          </div>
        )}
        {scheduledOnly ? state.installedAgents.map((agent) => {
          const reason = agent.schedule?.lastSkipReason;
          if (!agent.schedule?.enabled || !reason) return null;
          return (
            <div key={agent.slug} role="status" className="mb-3 flex items-center justify-between gap-3 rounded-lg bg-[var(--color-warning-soft)] px-3 py-2 text-sm text-[var(--color-warning)]">
              <span>Schedule paused: {reason.replace(/^Skipped: /, "")}</span>
              <Button size="sm" variant="secondary" onClick={() => openAgent(agent.slug, "schedule")}>
                Review schedule
              </Button>
            </div>
          );
        }) : null}
        {scheduledOnly && state.schedulerStatus?.lastError ? (
          <div role="alert" className="mb-3 flex items-center justify-between gap-3 rounded-lg bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)] ring-1 ring-[var(--color-danger)]/25">
            <span>Latest scheduled run failed: {reasoningScheduleFailure ? "Model reasoned without answering." : state.schedulerStatus.lastError}</span>
            <Link className="shrink-0 font-medium underline underline-offset-2" to={reasoningScheduleFailure ? `/runs/${encodeURIComponent(reasoningScheduleFailure.id)}` : "/runs?status=failed&tenant=all"}>
              {reasoningScheduleFailure ? "Open run" : "Open runs"}
            </Link>
          </div>
        ) : null}
        <div aria-label="Installed agents">
          {rows.map((row) => {
            const scheduled = row.installed.schedule?.enabled === true;
            const needs = rowNeeds(row);
            const canPrepareChanges = row.display.mode === "write" && needs.action.kind === "run";
            const scheduleOrganization = organizations.find(
              (organization) => organization.id === row.installed.schedule?.organizationId,
            );
            const modeText = row.display.mode === "write" ? "Makes changes" : "Read-only";
            const timing = row.installed.schedule;
            const every = !timing?.enabled ? "" : timing.calendar ? calendarLabel(timing.calendar)
              : `Every ${intervalWords(timing.intervalSeconds)}`;
            // A sentence, not a dotted string: what it does, then when.
            const meta = scheduledOnly
              ? `${every}. ${scheduleOrganization ? scheduleOrganization.name : "Unassigned, paused"}`
              : `${modeText}. ${
                  scheduled
                    ? `${every}${scheduleOrganization ? "" : ". Unassigned, paused"}`
                    : row.latestRun
                      ? `Last run ${formatRelative(row.latestRun.queuedAt)}`
                      : "Never run"
                }`;
            return (
              <div key={row.id} className="calm-list-row group">
                <div className="min-w-0 flex-1">
                  <button type="button" className="block w-full min-w-0 text-left" onClick={() => openAgent(row.slug)}>
                    <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="truncate text-md font-medium text-[var(--color-text)]">{formatAgentDisplayName(row.display)}</span>
                      <span className="text-sm text-[var(--color-text-muted)]">{meta}</span>
                    </span>
                    {scheduledOnly ? (
                      <span className="mt-0.5 block truncate text-sm text-[var(--color-text-soft)]">
                        {scheduleLine(row.installed, scheduleOrganization, activeOrganization?.id, connectors, state.localScheduleIds)}
                      </span>
                    ) : (
                      <>
                        <span className="mt-0.5 block truncate text-sm text-[var(--color-text-soft)]">{row.display.description}</span>
                        <AgentNeedChips needs={needs} />
                      </>
                    )}
                    {row.licenseMissing ? <span className="mt-0.5 block text-xs text-[var(--color-text-muted)]">License required</span> : null}
                    {row.installed.manifestError ? (
                      <span className="mt-0.5 block truncate text-xs text-[var(--color-danger)]" title={row.installed.manifestError}>
                        {AGENT_COPY.invalidRowHint} {row.installed.manifestError}
                      </span>
                    ) : null}
                  </button>
                </div>
                <div
                  className="calm-row-actions flex shrink-0 items-center gap-1"
                  role="group"
                  aria-label={`Actions for ${formatAgentDisplayName(row.display)}`}
                  // The row's action is its next step: the fix, or Run.
                  data-persistent="true"
                  onClick={(event) => event.stopPropagation()}
                >
                  {scheduledOnly ? (
                    <Button size="sm" variant="ghost" onClick={() => openAgent(row.slug, "schedule")} aria-label={`Edit the schedule of ${row.display.name}`}>
                      Edit
                    </Button>
                  ) : (
                    <>
                      <Button
                        size="sm"
                        variant={canPrepareChanges ? "primary" : "secondary"}
                        leadingIcon={needs.action.kind === "run" && !canPrepareChanges ? <IconPlay size={13} /> : undefined}
                        aria-label={needs.action.kind === "run" ? `${canPrepareChanges ? "Prepare changes" : "Run"} ${formatAgentDisplayName(row.display)}` : undefined}
                        disabled={row.display.compatibility?.supported === false || Boolean(row.installed.manifestError)}
                        title={row.installed.manifestError ? AGENT_COPY.invalidRowHint : undefined}
                        onClick={() => reviewRun(row.slug)}
                      >
                        {canPrepareChanges ? "Prepare changes" : needs.action.label}
                      </Button>
                      {canPrepareChanges ? (
                        <Button size="sm" variant="secondary"
                          disabled={row.display.compatibility?.supported === false || Boolean(row.installed.manifestError)}
                          onClick={() => reviewRun(row.slug, true)}>Dry run</Button>
                      ) : null}
                    </>
                  )}
                  <Menu
                    ariaLabel={`${row.display.name} actions`}
                    trigger={<IconButton label={`More actions for ${row.display.name}`} icon={<IconChevronDown size={13} />} size="sm" />}
                    items={installedAgentMenu(row)}
                  />
                </div>
              </div>
            );
          })}
          {sourceRows.length === 0 ? (
            <EmptyState
              icon={<IconMarketplace size={20} />}
              title="No agents installed yet."
              description="Browse the Marketplace to install your first agent."
              action={<Button variant="primary" onClick={() => navigate("/marketplace?kind=agents")}>Browse agents</Button>}
            />
          ) : rows.length === 0 ? (
            <EmptyState
              icon={noSchedules ? <IconClock size={20} /> : <IconSearch size={20} />}
              title={noSchedules ? "No schedules enabled" : "No installed agents match"}
              description={noSchedules
                ? "Choose an installed agent to set up a schedule."
                : "Clear filters or search for another agent."}
              action={
                <Button onClick={() => {
                  setQuery("");
                  setSearchParams((current) => {
                    const next = new URLSearchParams(current);
                    for (const key of ["mode", "category", "service", "filter", "updates"]) next.delete(key);
                    return next;
                  });
                }}>
                  {noSchedules ? "Choose an agent" : "Clear filters"}
                </Button>
              }
            />
          ) : null}
        </div>
      </section>
      <NewAgentModal open={addFlow === "agent"} onClose={closeAddFlow} />
      {skill && <PortableSkillModal initialSlug={skill} onClose={() => setSkill(undefined)} />}
      {editingInvalid ? (
        <NewAgentModal
          open
          onClose={() => setEditingInvalid(null)}
          initialYamlSource={editingInvalid.sourceText}
          editingSlug={editingInvalid.folder}
        />
      ) : null}
    </div>
  );
}

function toInstalledDisplay(agent: AgentSummary): AgentDisplay {
  return {
    ...agent,
    installed: true,
    author: {
      name: agent.author.name,
      handle: agent.author.handle ?? "local",
      verified: agent.author.verified ?? false,
    },
  };
}

/** "day", "week", "6 hours", "15 minutes": how often, in words. */
export function intervalWords(seconds: number): string {
  const unit = (count: number, word: string) => (count === 1 ? word : `${count} ${word}s`);
  if (seconds % 604800 === 0) return unit(seconds / 604800, "week");
  if (seconds % 86400 === 0) return unit(seconds / 86400, "day");
  if (seconds >= 3600 && seconds % 3600 === 0) return unit(seconds / 3600, "hour");
  return unit(Math.max(1, Math.round(seconds / 60)), "minute");
}

/** "today at 07:00", "tomorrow at 07:00", "Monday at 08:00", or a date. */
export function nextRunWords(at: number, now = Date.now()): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });
  const startOf = (value: number) => new Date(new Date(value).toDateString()).getTime();
  const days = Math.round((startOf(at) - startOf(now)) / 86400000);
  if (days <= 0) return `today at ${time}`;
  if (days === 1) return `tomorrow at ${time}`;
  if (days < 7) return `${date.toLocaleDateString(undefined, { weekday: "long" })} at ${time}`;
  return `${date.toLocaleDateString(undefined, { day: "numeric", month: "long" })} at ${time}`;
}

/** The Schedules row's second line: when it runs next, and where results go. */
function scheduleLine(
  agent: AgentSummary,
  organization: { id: string; name: string } | undefined,
  activeOrganizationId: string | undefined,
  connectors: readonly ConnectorSummary[] | "failed" | undefined,
  localIds?: string[],
): string {
  if (agent.schedule?.lastSkipReason) return agent.schedule.lastSkipReason;
  const due = scheduleDueAtMs(agent);
  const calendar = agent.schedule?.calendar;
  const when = !organization
    ? "Paused until it is assigned to an organization."
    : organization.id !== activeOrganizationId
      ? `Runs only while ${organization.name} is active.`
      : localIds && !localIds.includes(agent.id) ? "Check Where it runs for this schedule."
      : !Number.isFinite(due) ? "Check the schedule and save a new time."
      : calendar ? `${due <= Date.now() ? "Due since" : "Next run"} ${localParts(due, calendar.timeZone).date} at ${calendar.time} (${calendar.timeZone}).`
      : `Next run ${nextRunWords(Math.max(due, Date.now()))}.`;
  return `${when} ${scheduleResults(agent, connectors)}`;
}

/**
 * Where a schedule's results go, by the same decision Connections and the
 * host use. Unknown configuration is never shown as a destination.
 */
export function scheduleResults(agent: AgentSummary, connectors: readonly ConnectorSummary[] | "failed" | undefined): string {
  const hasRule = Object.values(agent.delivery ?? {}).some((rule) => rule?.enabled === true);
  if (!hasRule && !(agent.connectors?.length)) return "Results stay in Runs.";
  if (connectors === undefined) return "Checking where results go.";
  if (connectors === "failed") return "Where results go could not be checked. Review it in Connections, under Results go to.";
  const destinations = resultDestinations([agent], connectors);
  const reach = reportDestinations(destinations);
  const unset = targetlessDestinations(destinations);
  const results = reach.length > 0 ? `Results can go to ${listWords(reach)}.` : "Results stay in Runs.";
  return unset.length > 0 ? `${results} ${listWords(unset)} ${unset.length === 1 ? "has" : "have"} no destination set, so nothing is sent there.` : results;
}

function listWords(names: readonly string[]): string {
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

function formatRelative(iso: string, future = false) {
  const difference = future ? Date.parse(iso) - Date.now() : Date.now() - Date.parse(iso);
  const absolute = Math.abs(difference);
  if (absolute < 60_000) return future ? "now" : "just now";
  if (absolute < 60 * 60_000) return `${Math.floor(absolute / 60_000)}m ${future ? "from now" : "ago"}`;
  if (absolute < 24 * 60 * 60_000) return `${Math.floor(absolute / (60 * 60_000))}h ${future ? "from now" : "ago"}`;
  return `${Math.floor(absolute / (24 * 60 * 60_000))}d ${future ? "from now" : "ago"}`;
}

function titleCase(value: string) {
  return value.replaceAll("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

