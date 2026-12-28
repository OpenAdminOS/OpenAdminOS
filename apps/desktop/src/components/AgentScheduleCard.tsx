import { useEffect, useId, useMemo, useState } from "react";
import { Link } from "react-router";
import type { AgentCalendar, AgentScheduleTiming, AgentScheduleInput, AgentSummary } from "../shared/openAdminOS";
import { AgentCalendarFields } from "./AgentCalendarFields";
import { sameTiming, scheduleDueAtMs } from "../shared/agent-schedule";
import { calendarLabel, localParts, nextCalendarRun, validateCalendar } from "../shared/calendar";
import { ScheduleUsageForecast } from "./ScheduleUsageForecast";
import {
  Badge,
  Button,
  SegmentedControl,
  StatusDot,
  Switch,
} from "./ui";
import { SchedulesPausedNotice } from "./SchedulesPausedNotice";
import { useAppState } from "../state";
import { SCHEDULE_ORGANIZATION_COPY, userFacingErrorReason } from "../copy";
import { providerForModel, resolveOrganizations, resolveRunModel } from "../shared/openAdminOS";
import { useToast } from "./Toast";
import { alsoRunsOnFor, currentTargetFor, ENTERPRISE_UI_LIMITS, uncertainFor } from "@openadminos/enterprise/ui";
import { EnterpriseNotice, invokeUiAction, ModuleUiBoundary } from "./EnterpriseUi";
import { useEnterpriseStatus } from "./useEnterpriseStatus";
import type { EnterpriseScheduleTargetView, EnterpriseUiNoticeView, SchedulePlacementView, SchedulePlacementsView } from "@openadminos/agent-sdk";
import { Modal, ModalHeader } from "./Modal";

const PRESETS = [
  { id: "900", label: "15m", seconds: 15 * 60 },
  { id: "3600", label: "1h", seconds: 60 * 60 },
  { id: "14400", label: "4h", seconds: 4 * 60 * 60 },
  { id: "86400", label: "24h", seconds: 24 * 60 * 60 },
] as const;

export function AgentScheduleCard({
  agent,
  onChange,
}: {
  agent: AgentSummary;
  onChange: (next: AgentScheduleInput | null) => Promise<void> | void;
}) {
  const schedule = agent.schedule;
  const [placements, setPlacements] = useSchedulePlacements();
  const where = useScheduleTarget(agent, placements.placements[agent.id]);
  // While the module reports the schedule elsewhere, this card does not run or change it here.
  const elsewhere = where && where.current !== "this-computer" && !where.kept ? where.currentLabel : undefined;
  // While a move runs, nothing here changes the schedule: the main process is moving it.
  const [moving, setMoving] = useState(false);
  const locked = elsewhere !== undefined || moving;
  // A local provider and cost forecast describe only schedules that can run here.
  const showLocalModel = !elsewhere && !where?.alsoRunsOnLabel && !where?.uncertain &&
    !placements.placements[agent.id] && (!placements.held || placements.held.released.includes(agent.id));
  const { state } = useAppState();
  const endpoint = state.providers.find((provider) => provider.id === state.activeProviderId);
  const reviewModel = resolveRunModel({ provider: endpoint, activeModelByProviderId: state.activeModelByProviderId, preferredModel: agent.preferredModel }).model;
  const reviewProvider = providerForModel(endpoint, reviewModel);
  const reviewed = schedule?.modelDestination;
  const reviewedProvider = reviewed?.ollamaCloud ? "Ollama Cloud" : state.providers.find((provider) => provider.id === reviewed?.providerId)?.name ?? reviewed?.providerId;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [customValue, setCustomValue] = useState("30");
  const [customUnit, setCustomUnit] = useState<"minutes" | "hours">("minutes");
  const enabled = schedule?.enabled === true;
  const currentSeconds = schedule?.intervalSeconds ?? 60 * 60;
  const preset = PRESETS.find((option) => option.seconds === currentSeconds);
  const [selectedInterval, setSelectedInterval] = useState<string>(preset?.id ?? "custom");
  const notificationPrefs = {
    notifyOnSuccess: schedule?.notifyOnSuccess ?? true,
    notifyOnFailure: schedule?.notifyOnFailure ?? true,
    notifyOnChangeOnly: schedule?.notifyOnChangeOnly ?? false,
  };

  useEffect(() => {
    setSelectedInterval(preset?.id ?? "custom");
    if (preset) return;
    if (currentSeconds % 3600 === 0) {
      setCustomValue(String(currentSeconds / 3600));
      setCustomUnit("hours");
    } else {
      setCustomValue(String(Math.max(1, Math.round(currentSeconds / 60))));
      setCustomUnit("minutes");
    }
  }, [currentSeconds, preset]);

  const apply = async (next: AgentScheduleInput | null) => {
    setBusy(true);
    setError(null);
    try {
      await onChange(next);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  const [calendar, setCalendar] = useState<AgentCalendar | undefined>(schedule?.calendar);
  const savedCalendarKey = JSON.stringify(schedule?.calendar);
  useEffect(() => setCalendar(schedule?.calendar), [savedCalendarKey]);

  const selectedKind = !calendar ? "interval" : calendar.date !== undefined ? "once" : "weekly";
  const chooseTiming = (kind: string) => {
    if (kind === selectedKind) return;
    const time = calendar?.time ?? schedule?.calendar?.time ?? "09:00";
    const timeZone = calendar?.timeZone ?? schedule?.calendar?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    setCalendar(kind === "interval" ? undefined : kind === "once"
      ? { time, timeZone, date: schedule?.calendar?.date ?? "" }
      : { time, timeZone, weekdays: schedule?.calendar?.weekdays ?? [1, 2, 3, 4, 5] });
  };

  const customSeconds = useMemo(() => {
    const parsed = Number(customValue);
    const seconds = parsed * (customUnit === "hours" ? 60 * 60 : 60);
    return Number.isSafeInteger(parsed) && parsed > 0 && Number.isSafeInteger(seconds) ? seconds : 0;
  }, [customUnit, customValue]);
  const draftSeconds = selectedInterval === "custom" ? customSeconds : Number(selectedInterval);

  const timing: AgentScheduleTiming = calendar ? { calendar } : { intervalSeconds: draftSeconds };
  const draft = { ...timing, enabled: true, ...notificationPrefs };
  const nextFireMs = scheduleDueAtMs(agent);
  const needsRepair = enabled && !!schedule.calendar && !schedule.lastSkipReason && !Number.isFinite(nextFireMs);
  const changed = !schedule || !sameTiming(schedule, timing) || needsRepair;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (selectedKind === "interval") return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [selectedKind]);
  const preview = useMemo(() => {
    if (!calendar) return draftSeconds >= 60 && draftSeconds <= 31_536_000
      ? {} : { error: "Enter an interval from one minute to 365 days." };
    if (agent.mode !== "read") return { error: "Calendar schedules require a read-only agent. Prepare changes manually." };
    if (!showLocalModel) return { error: "Bring the schedule back to this computer before choosing a calendar time." };
    try {
      const valid = validateCalendar(calendar);
      const at = enabled && !changed && Number.isFinite(nextFireMs)
        ? nextFireMs : Date.parse(nextCalendarRun(valid, now));
      return { at };
    } catch (caught) {
      return { error: caught instanceof Error ? caught.message : String(caught) };
    }
  }, [calendar, draftSeconds, agent.mode, showLocalModel, enabled, changed, nextFireMs, now]);

  return (
    <div className="space-y-4">
      <SchedulesPausedNotice />
      {schedule ? <ScheduleOrganizationRow agent={agent} /> : null}
      {/* Live only when the module names this agent; a kept place it no longer names keeps its recovery. */}
      <LastKnownPlacement
        agent={agent}
        view={placements}
        onView={setPlacements}
        live={where !== undefined && !where.kept && (where.current !== "this-computer" || where.alsoRunsOnLabel !== undefined || where.uncertain !== undefined)}
      />
      {where ? (
        <ModuleUiBoundary resetKey={JSON.stringify([where.targets, where.current])}>
          {/* The move and the schedule here change in the main process; this draws what they report. */}
          <ScheduleTargetRow
            agent={agent}
            where={where}
            // The saved interval when a schedule exists here, not an unsaved draft.
            intervalSeconds={schedule?.intervalSeconds ?? draftSeconds}
            hasSchedule={schedule !== undefined}
            onMoving={setMoving}
          />
        </ModuleUiBoundary>
      ) : null}
      {elsewhere && enabled && schedule ? (
        <div role="alert" className="rounded-[10px] bg-[var(--color-danger-soft)] px-3 py-2.5 text-sm text-[var(--color-danger)]">
          <p className="font-medium">{SCHEDULE_TARGET_COPY.bothTitle(elsewhere)}</p>
          <p className="mt-0.5 text-[var(--color-text-soft)]">{SCHEDULE_TARGET_COPY.bothMessage}</p>
          <Button size="sm" variant="danger" className="mt-2" disabled={busy || moving} onClick={() => void apply({ ...schedule, enabled: false })}>
            {SCHEDULE_TARGET_COPY.turnOffHere}
          </Button>
        </div>
      ) : null}
      <Switch
        checked={enabled}
        disabled={busy || locked || (!enabled && !!preview.error)}
        label="Automatic runs"
        description={
          elsewhere
            ? SCHEDULE_TARGET_COPY.runsElsewhere(elsewhere)
            : enabled
              ? schedule.calendar ? calendarLabel(schedule.calendar) : `Runs every ${formatInterval(currentSeconds)}.`
              : !changed && schedule?.calendar?.date && schedule.lastScheduledRunAt
                ? `Last attempt ${formatRelative(schedule.lastScheduledRunAt)}. Choose another date to run again.`
                : calendar ? "Turn on to save this calendar schedule." : "Manual only. Enabling starts one full interval from now."
        }
        onCheckedChange={(checked) =>
          void apply(checked ? draft : null)
        }
      />

      {showLocalModel && enabled && reviewed ? (
        <div className="space-y-2 text-sm text-[var(--color-text-muted)]">
          <p>Scheduled model {reviewed.model ?? "Provider default"} · {reviewedProvider}</p>
          {schedule?.lastSkipReason ? (
            <div role="status">
              <p>{schedule.lastSkipReason}</p>
              <Link className="underline underline-offset-2" to="/settings/providers">Review provider settings</Link>
            </div>
          ) : null}
          <Button size="sm" variant="secondary" disabled={busy || locked || !reviewProvider}
            onClick={() => void apply({ ...schedule, reviewModelDestination: true })}>
            Use {reviewModel ?? "provider default"} · {reviewProvider?.name}
          </Button>
        </div>
      ) : showLocalModel && reviewProvider ? (
        <p className="text-sm text-[var(--color-text-muted)]">
          Scheduled model {reviewModel ?? "Provider default"} · {reviewProvider.name}
        </p>
      ) : null}

      {needsRepair && !elsewhere && (
        <p role="alert" className="rounded-lg bg-[var(--color-warning-soft)] px-3 py-2 text-sm text-[var(--color-warning)]">
          The saved run time no longer matches the calendar. Review and save the schedule to resume automatic runs and edit notifications.
        </p>
      )}
      {agent.mode === "read" || calendar ? (
        <SegmentedControl ariaLabel="Schedule type" fullWidth
          value={selectedKind}
          onValueChange={chooseTiming}
          options={[
            { id: "interval", label: "Interval", disabled: busy || locked },
            { id: "weekly", label: "Weekdays", disabled: busy || locked || !showLocalModel },
            { id: "once", label: "Once", disabled: busy || locked || !showLocalModel },
          ]} />
      ) : <p className="text-xs text-[var(--color-text-muted)]">Calendar schedules are available for read-only agents. Changes always require confirmation.</p>}

      {calendar ? (
        <div className="space-y-3">
          <AgentCalendarFields value={calendar} onChange={setCalendar} disabled={busy || locked} />
          {preview.at !== undefined && (!enabled || changed || (!schedule?.lastSkipReason && !!schedule?.organizationId)) && (
            <p aria-live="polite" className="text-sm text-[var(--color-text)]">
              {changed || !enabled ? "First run" : preview.at <= now ? "Due since" : "Next run"}{" "}
              {localParts(preview.at, calendar.timeZone).date} at {calendar.time} ({calendar.timeZone})
            </p>
          )}
          <p className="text-xs leading-relaxed text-[var(--color-text-muted)]">
            Runs on this computer when the organization is active. {calendar.date !== undefined
              ? "If missed, it runs once when available, then turns off."
              : "Missed runs combine into one. Clock changes skip missing times and use the first occurrence of repeated times."}
            {state.schedulerStatus?.supported
              ? " Keep OpenAdminOS open unless background runs are enabled."
              : " Keep OpenAdminOS open."}
          </p>
        </div>
      ) : (
        <>
          <div>
            {agent.mode !== "read" && <div className="mb-2 text-sm font-medium text-[var(--color-text)]">Interval</div>}
            <SegmentedControl
              ariaLabel="Schedule interval"
              value={selectedInterval}
              onValueChange={setSelectedInterval}
              options={[
                ...PRESETS.map(({ id, label }) => ({ id, label, disabled: busy || locked })),
                { id: "custom", label: "Custom", disabled: busy || locked },
              ]}
              className="max-w-full flex-wrap"
            />
          </div>

          {selectedInterval === "custom" ? (
            <div className="flex flex-wrap items-end gap-2">
              <label className="grid gap-1 text-sm text-[var(--color-text-muted)]">
                Interval
                <input
                  type="number"
                  name="schedule-interval"
                  autoComplete="off"
                  min={1}
                  step={1}
                  inputMode="numeric"
                  value={customValue}
                  disabled={busy || locked}
                  onChange={(event) => setCustomValue(event.target.value)}
                  className="h-9 w-24 rounded-md bg-[var(--color-surface)] px-3 text-base tabular-nums text-[var(--color-text)] ring-1 ring-[var(--color-border)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]"
                />
              </label>
              <label className="grid gap-1 text-sm text-[var(--color-text-muted)]">
                Unit
                <select
                  name="schedule-interval-unit"
                  value={customUnit}
                  disabled={busy || locked}
                  onChange={(event) =>
                    setCustomUnit(event.target.value === "hours" ? "hours" : "minutes")
                  }
                  className="h-9 rounded-md bg-[var(--color-surface)] px-3 text-base text-[var(--color-text)] ring-1 ring-[var(--color-border)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]"
                >
                  <option value="minutes">minutes</option>
                  <option value="hours">hours</option>
                </select>
              </label>
            </div>
          ) : null}
        </>
      )}
      {preview.error ? (
        <p role="status" className="text-sm text-[var(--color-warning)]">{preview.error}</p>
      ) : showLocalModel && <ScheduleUsageForecast agent={agent} {...timing} />}
      {enabled && !elsewhere && changed && (
        <Button size="sm" variant="secondary" disabled={busy || locked || !!preview.error}
          onClick={() => void apply(draft)}>
          {calendar || schedule.calendar ? "Save schedule" : "Save interval"}
        </Button>
      )}

      {schedule?.lastMissedRunAt && !changed && (
        <p className="text-xs text-[var(--color-text-muted)]">
          The last attempt included a missed run from {new Date(schedule.lastMissedRunAt).toLocaleString()} (device time).
        </p>
      )}

      {enabled ? (
        <div className="border-t border-[var(--color-border-soft)] pt-3">
          <div className="mb-1 flex items-center justify-between gap-3">
            <span className="text-sm font-medium text-[var(--color-text)]">Notifications</span>
            <Badge tone="success">
              <StatusDot tone="success" /> Enabled
            </Badge>
          </div>
          <ScheduleNotificationSwitch
            label="Notify on success"
            checked={notificationPrefs.notifyOnSuccess}
            disabled={busy || locked || needsRepair}
            onChange={(checked) =>
              void apply({
                ...schedule,
                notifyOnSuccess: checked,
              })
            }
          />
          <ScheduleNotificationSwitch
            label="Notify on failure"
            checked={notificationPrefs.notifyOnFailure}
            disabled={busy || locked || needsRepair}
            onChange={(checked) =>
              void apply({
                ...schedule,
                notifyOnFailure: checked,
              })
            }
          />
          <ScheduleNotificationSwitch
            label="Only when findings change"
            checked={notificationPrefs.notifyOnChangeOnly}
            disabled={busy || locked || needsRepair}
            onChange={(checked) =>
              void apply({
                ...schedule,
                notifyOnChangeOnly: checked,
              })
            }
          />
          {!calendar && !schedule?.calendar && !schedule?.lastSkipReason && Number.isFinite(nextFireMs) && showLocalModel ? <div className="mt-3 text-xs text-[var(--color-text-muted)]">
            Next run <NextFireCountdown targetMs={nextFireMs} />
            {schedule?.lastScheduledRunAt
              ? `, last fired ${formatRelative(schedule.lastScheduledRunAt)}`
              : ""}
          </div> : null}
        </div>
      ) : null}

      {error ? (
        <div role="alert" className="text-sm text-[var(--color-danger)]">
          {/* A move refusal already includes its own recovery step. */}
          {/try again\.?$/i.test(error.trim()) ? error : `${error} Review the schedule and try again.`}
        </div>
      ) : null}
    </div>
  );
}

function ScheduleNotificationSwitch({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <Switch
      label={label}
      checked={checked}
      disabled={disabled}
      onCheckedChange={onChange}
      className="py-1.5"
    />
  );
}

function NextFireCountdown({ targetMs }: { targetMs: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const remainingMs = targetMs - now;
  if (remainingMs <= 0) return <span>is due</span>;
  return <span>in {formatInterval(Math.floor(remainingMs / 1000))}</span>;
}

function formatInterval(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (hours < 24) {
    return remainingMinutes > 0 ? `${hours}h ${remainingMinutes}m` : `${hours}h`;
  }
  return `${Math.floor(hours / 24)}d`;
}

function formatRelative(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 60_000) return "just now";
  if (ms < 60 * 60 * 1000) return `${Math.floor(ms / 60_000)}m ago`;
  if (ms < 24 * 60 * 60 * 1000) return `${Math.floor(ms / (60 * 60_000))}h ago`;
  return new Date(iso).toLocaleDateString();
}

/** Which organization the schedule runs in, with Assign for an unassigned one. */
function ScheduleOrganizationRow({ agent }: { agent: AgentSummary }) {
  const { state, assignAgentSchedule } = useAppState();
  const toast = useToast();
  // Only organizations this version can make active: not the sample, and with Microsoft 365.
  const choices = resolveOrganizations(state).filter(
    (organization) => organization.connections.microsoft365 !== undefined,
  );
  const current = choices.find((organization) => organization.id === agent.schedule?.organizationId);
  const [selected, setSelected] = useState(choices[0]?.id ?? "");
  // Organizations can be connected or removed while the card stays open:
  // keep a selection that is still offered, otherwise take the first.
  const choiceIds = choices.map((organization) => organization.id).join("\n");
  useEffect(() => {
    const ids = choiceIds ? choiceIds.split("\n") : [];
    setSelected((current) => (ids.includes(current) ? current : ids[0] ?? ""));
  }, [choiceIds]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="rounded-lg bg-[var(--color-bg-raised)] px-3 py-2.5 ring-1 ring-[var(--color-border-soft)]">
      <div className="text-sm font-medium text-[var(--color-text)]">{SCHEDULE_ORGANIZATION_COPY.rowLabel}</div>
      {current ? (
        <p className="mt-0.5 text-sm text-[var(--color-text-soft)]">
          {current.name}. {SCHEDULE_ORGANIZATION_COPY.runsIn(current.name)}
        </p>
      ) : (
        <>
          <p className="mt-0.5 text-sm text-[var(--color-warning)]">{SCHEDULE_ORGANIZATION_COPY.unassigned}</p>
          {choices.length === 0 ? (
            <p className="mt-1 text-sm text-[var(--color-text-muted)]">{SCHEDULE_ORGANIZATION_COPY.noOrganizations}</p>
          ) : (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <select
                aria-label={`${SCHEDULE_ORGANIZATION_COPY.assignLabel} for ${agent.name}`}
                name="schedule-organization"
                value={selected}
                disabled={busy}
                onChange={(event) => setSelected(event.target.value)}
                className="h-8 rounded-md bg-[var(--color-surface)] px-2.5 text-sm text-[var(--color-text)] ring-1 ring-[var(--color-border)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]"
              >
                {choices.map((organization) => (
                  <option key={organization.id} value={organization.id}>{organization.name}</option>
                ))}
              </select>
              <Button
                size="sm"
                variant="secondary"
                disabled={busy || !selected}
                onClick={() => {
                  setBusy(true);
                  setError(null);
                  const name = choices.find((organization) => organization.id === selected)?.name ?? "";
                  void assignAgentSchedule(agent.slug, selected)
                    .then(() => toast.success(SCHEDULE_ORGANIZATION_COPY.assigned(name)))
                    .catch((caught) =>
                      setError(
                        SCHEDULE_ORGANIZATION_COPY.failed(
                          userFacingErrorReason(caught instanceof Error ? caught.message : String(caught)) ?? "",
                        ),
                      ),
                    )
                    .finally(() => setBusy(false));
                }}
              >
                {SCHEDULE_ORGANIZATION_COPY.assignAction}
              </Button>
            </div>
          )}
        </>
      )}
      {error ? <p role="alert" className="mt-1 text-sm text-[var(--color-danger)]">{error}</p> : null}
    </div>
  );
}

export const SCHEDULE_TARGET_COPY = {
  legend: "Where it runs",
  thisComputer: "This computer",
  thisComputerDetail: "Runs here while OpenAdminOS is open.",
  needsInterval: "Choose an interval from one minute to 365 days first.",
  calendarHere: "Calendar schedules run on this computer. Save an interval to move this schedule.",
  sandboxInterval: "Save an interval from 15 minutes to 31 days before moving this schedule to a sandbox.",
  provenance: "Places other than this computer are provided by the team features module.",
  moduleBadge: "Team features",
  bothTitle: (label: string) => `Turned on here and on ${label}`,
  bothMessage: "The team features module reports this schedule running in another place, and the schedule on this computer is on too. It does not run here until this is resolved.",
  needsSchedule: "Turn on Automatic runs first; a schedule can move only once it exists here.",
  needsOrganization: "Assign this schedule to an organization first; a place is paired for one organization.",
  alsoRunsOn: (label: string) => `The schedule here does not run while ${label}'s own configuration runs it. Remove it from ${label}'s own configuration to run it here or move it.`,
  notOffered: "Not offered for this agent.",
  lastKnown: (label: string) => `Last known to run on ${label}`,
  lastKnownUnpaired: (label: string) => `Last known to run on ${label}, which is no longer paired here.`,
  lastKnownUnpairedStep: "It does not run here until you choose Run it here, or remove it there.",
  placementsProblemTitle: "Where schedules last ran cannot be read",
  placementsUnsavedTitle: "Where schedules last ran could not be saved",
  placementsFullTitle: "Where some schedules last ran could not be kept",
  heldUnknown: "The app cannot read where this schedule last ran, so it does not run here until you take it back.",
  heldFull: "The app was given more places than it keeps, so this schedule does not run here until you take it back.",
  heldUnknownOff: "Choose Run it here once it no longer runs in another place.",
  heldUnknownOn: "Choose Run it here once it no longer runs in another place, or wait until team features report that it runs here.",
  runItHereUnknownTitle: "Run it here",
  runItHereUnknownMessage: "The app cannot tell where this schedule last ran. It can run here again. If it still runs in another place, remove it there too, or it may run in both places.",
  lastKnownOff: "Team features are off, so it does not run here until you bring it back or remove it there.",
  lastKnownWaiting: "Team features have not said where it runs yet, so it does not run here meanwhile. Open Settings, Sandboxes and use the step shown for that sandbox, or wait until it answers.",
  runItHere: "Run it here",
  runItHerePhrase: "RUN IT HERE",
  runItHereTitle: (label: string) => `Run it here instead of ${label}`,
  runItHereMessage: (label: string) => `The app forgets that this schedule ran on ${label}, and it can run here again. Remove it on ${label} too, or it may run in both places.`,
  cancel: "Cancel",
  typeToConfirm: (phrase: string) => `Type ${phrase} to confirm`,
  removeFromConfiguration: (label: string) => `Remove it from ${label}'s own configuration first.`,
  uncertainTitle: (label: string) => `Not certain it runs on ${label}`,
  turnOffHere: "Turn off here",
  working: "Working",
  runsElsewhere: (label: string) => `This schedule runs on ${label}. Its interval is set there.`,
} as const;

interface ScheduleTargetChoice {
  action: string;
  targets: readonly EnterpriseScheduleTargetView[];
  /** Where the schedule runs now, as the module reports it. */
  current: string;
  currentLabel: string;
  /** Why no place can be chosen now, such as a schedule without an organization. */
  blockedReason?: string;
  /** A place that also runs the agent from its own configuration. */
  alsoRunsOnLabel?: string;
  /** The module is not certain where it runs: shown with its recovery, and nothing moves. */
  uncertain?: { label: string; message: string; recovery: string };
  /**
   * The module does not name this agent, but the app keeps it as running on an offered place: that place
   * is shown as current, so choosing This computer asks the module to move it back.
   */
  kept?: boolean;
}

/** Where an agent's schedule runs, when a team features module offers places for it or reports one. */
function useScheduleTarget(agent: AgentSummary, keptPlacement?: SchedulePlacementView): ScheduleTargetChoice | undefined {
  const status = useEnterpriseStatus();
  const contribution = status?.active ? status.scheduleTargets : undefined;
  if (!contribution) return undefined;
  // The shared resolution, against every place the module reports: a place elsewhere is never shown as this computer.
  const reported = currentTargetFor(contribution, agent.id);
  const also = alsoRunsOnFor(contribution, agent.id);
  const unsure = uncertainFor(contribution, agent.id);
  // An agent the module leaves out is not here while the app keeps it on a place the module still offers.
  const kept =
    reported === "this-computer" &&
    contribution.current?.[agent.id] === undefined &&
    also === undefined &&
    unsure === undefined &&
    keptPlacement !== undefined &&
    contribution.targets.some((target) => target.id === keptPlacement.targetId);
  const current = kept && keptPlacement ? keptPlacement.targetId : reported;
  const labelOf = (targetId: string) => contribution.targets.find((target) => target.id === targetId)?.label ?? targetId;
  // A place is offered only for a schedule of the organization it is paired for.
  const organizationId = agent.schedule?.organizationId;
  const eligible = contribution.targets.filter(
    (target) => (!target.agentIds || target.agentIds.includes(agent.id)) && (organizationId === undefined || target.organizationId === organizationId),
  );
  // Every place the module names for this agent is shown, offered or not: the current one, one whose own
  // configuration runs it, and one it is not certain about.
  const named = [current, also, unsure?.targetId].filter((id): id is string => id !== undefined && id !== "this-computer");
  const targets = [
    ...eligible,
    ...contribution.targets
      .filter((target) => named.includes(target.id) && !eligible.some((offered) => offered.id === target.id))
      // Shown so the card says where the schedule is, but not offered for a choice.
      .map((target) => ({ ...target, disabledReason: target.disabledReason ?? SCHEDULE_TARGET_COPY.notOffered })),
  ];
  if (targets.length === 0) return undefined;
  const currentLabel = current === "this-computer" ? SCHEDULE_TARGET_COPY.thisComputer : labelOf(current);
  return {
    action: contribution.action,
    targets,
    current,
    currentLabel,
    ...(agent.schedule && organizationId === undefined ? { blockedReason: SCHEDULE_TARGET_COPY.needsOrganization } : {}),
    ...(also ? { alsoRunsOnLabel: labelOf(also) } : {}),
    ...(unsure ? { uncertain: { label: labelOf(unsure.targetId), message: unsure.message, recovery: unsure.recovery } } : {}),
    ...(kept ? { kept: true } : {}),
  };
}

/**
 * Where the schedule runs: this computer, or a place a team features
 * module offers for this agent. The checked place is always the one the
 * module reports, never a local guess: a choice changes it only after the
 * module took it and reported it back.
 */
function ScheduleTargetRow({
  agent,
  where,
  intervalSeconds,
  hasSchedule,
  onMoving,
}: {
  agent: AgentSummary;
  where: ScheduleTargetChoice;
  intervalSeconds: number;
  /** Module places are offered only once the agent has a schedule here. */
  hasSchedule: boolean;
  /** Tells the card a move runs, so its own controls wait. */
  onMoving: (moving: boolean) => void;
}) {
  const [notice, setNotice] = useState<EnterpriseUiNoticeView | undefined>();
  const [busy, setBusy] = useState<string | undefined>();
  const reasonPrefix = useId();
  const limits = ENTERPRISE_UI_LIMITS;
  const invalidLocal = !Number.isSafeInteger(intervalSeconds) || intervalSeconds < limits.minLocalIntervalSeconds || intervalSeconds > limits.maxLocalIntervalSeconds;
  const invalidSandbox = !Number.isSafeInteger(intervalSeconds) || intervalSeconds < limits.minIntervalSeconds || intervalSeconds > limits.maxIntervalSeconds;

  const choose = async (targetId: string) => {
    if (targetId === where.current) return;
    setNotice(undefined);
    setBusy(targetId);
    onMoving(true);
    const reply = await invokeUiAction(where.action, { kind: "schedule", agentId: agent.id, targetId, intervalSeconds });
    setBusy(undefined);
    onMoving(false);
    // The main process moved the schedule here or not, and says which; this shows what it says.
    setNotice(reply.notice);
  };

  const options = [
    {
      id: "this-computer",
      label: SCHEDULE_TARGET_COPY.thisComputer,
      detail: SCHEDULE_TARGET_COPY.thisComputerDetail,
      disabledReason:
        where.current === "this-computer"
          ? undefined
          : where.alsoRunsOnLabel
            ? SCHEDULE_TARGET_COPY.removeFromConfiguration(where.alsoRunsOnLabel)
            : invalidLocal
              ? SCHEDULE_TARGET_COPY.needsInterval
              : undefined,
    },
    ...where.targets.map((target) => ({
      id: target.id,
      label: target.label,
      detail: target.detail,
      disabledReason:
        where.current === target.id
          ? undefined
          : !hasSchedule
            ? SCHEDULE_TARGET_COPY.needsSchedule
            : agent.schedule?.calendar ? SCHEDULE_TARGET_COPY.calendarHere
            : where.blockedReason ?? target.disabledReason ?? (invalidSandbox ? SCHEDULE_TARGET_COPY.sandboxInterval : undefined),
    })),
  ];
  return (
    <fieldset className="rounded-lg bg-[var(--color-bg-raised)] px-3 py-2.5 ring-1 ring-[var(--color-border-soft)]" aria-busy={busy !== undefined}>
      <legend className="float-left w-full text-sm font-medium text-[var(--color-text)]">{SCHEDULE_TARGET_COPY.legend}</legend>
      <div className="clear-both grid gap-1.5 pt-1.5">
        {options.map((option) => (
          <label key={option.id} className={`flex items-start gap-2 text-sm ${option.disabledReason ? "opacity-60" : ""}`}>
            <input
              type="radio"
              name={`schedule-target-${agent.id}`}
              aria-describedby={option.disabledReason ? `${reasonPrefix}-${option.id}` : undefined}
              value={option.id}
              checked={where.current === option.id}
              disabled={busy !== undefined || where.uncertain !== undefined || (option.disabledReason !== undefined && where.current !== option.id)}
              onChange={() => void choose(option.id)}
              className="mt-0.5"
            />
            <span>
              <span className="text-[var(--color-text)]">{option.label}</span>
              {option.id !== "this-computer" ? (
                <Badge tone="neutral" className="ml-1.5 align-middle">{SCHEDULE_TARGET_COPY.moduleBadge}</Badge>
              ) : null}
              {busy === option.id ? <span className="ml-1.5 text-xs text-[var(--color-text-muted)]">{SCHEDULE_TARGET_COPY.working}</span> : null}
              {option.detail ? <span className="block text-xs text-[var(--color-text-muted)]">{option.detail}</span> : null}
              {option.disabledReason ? <span id={`${reasonPrefix}-${option.id}`} className="block text-xs text-[var(--color-warning)]">{option.disabledReason}</span> : null}
            </span>
          </label>
        ))}
      </div>
      {where.alsoRunsOnLabel ? (
        <p className="mt-2 text-sm text-[var(--color-warning)]">{SCHEDULE_TARGET_COPY.alsoRunsOn(where.alsoRunsOnLabel)}</p>
      ) : null}
      {where.uncertain ? (
        <div className="mt-2">
          <EnterpriseNotice notice={{ type: "notice", tone: "warning", title: SCHEDULE_TARGET_COPY.uncertainTitle(where.uncertain.label), message: where.uncertain.message, recovery: where.uncertain.recovery }} />
        </div>
      ) : null}
      <p className="mt-2 text-xs text-[var(--color-text-muted)]">{SCHEDULE_TARGET_COPY.provenance}</p>
      {notice ? (
        <div className="mt-2">
          <EnterpriseNotice notice={notice} live />
        </div>
      ) : null}
    </fieldset>
  );
}

/**
 * Where a schedule was last known to run, when no module names it in this
 * session: kept by the app, so the schedule does not run here as well. When
 * the kept file cannot be read, every schedule is held, wherever it ran. Run
 * it here takes one back after typed confirmation.
 */
/** The placements the app keeps, read again whenever the team features status changes. */
function useSchedulePlacements(): [SchedulePlacementsView, (next: SchedulePlacementsView) => void] {
  const status = useEnterpriseStatus();
  const [view, setView] = useState<SchedulePlacementsView>({ placements: {} });
  useEffect(() => {
    const bridge = window.openAdminOS;
    if (!bridge?.getSchedulePlacements) return;
    let current = true;
    bridge.getSchedulePlacements().then(
      (next) => {
        if (current) setView(next);
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [status]);
  return [view, setView];
}

function LastKnownPlacement({
  agent,
  live,
  view,
  onView: setView,
}: {
  agent: AgentSummary;
  live: boolean;
  view: SchedulePlacementsView;
  onView: (next: SchedulePlacementsView) => void;
}) {
  const status = useEnterpriseStatus();
  const [error, setError] = useState<string | undefined>();
  const clear = async () => {
    setError(undefined);
    try {
      const next = await window.openAdminOS?.clearSchedulePlacement?.(agent.id);
      if (next) setView(next);
    } catch (caught) {
      // Electron wraps the main process error; the card shows only its message.
      const raw = caught instanceof Error ? caught.message : String(caught);
      setError(raw.replace(/^Error invoking remote method '[^']*':\s*(?:\w*Error:\s*)?/, "").trim() || raw);
    }
  };
  const placement = view.placements[agent.id];
  const off = status?.active === false;
  const unsaved =
    view.problem?.kind === "unwritable" ? (
      <div role="status" className="rounded-[10px] bg-[var(--color-danger-soft)] px-3 py-2.5 text-sm text-[var(--color-danger)]">
        <p className="font-medium">{SCHEDULE_TARGET_COPY.placementsUnsavedTitle}</p>
        <p className="mt-0.5 text-[var(--color-text-soft)]">{view.problem.message}</p>
      </div>
    ) : null;
  const errorLine = error ? <p role="alert" className="mt-1 text-[var(--color-danger)]">{error}</p> : null;

  // Held because the kept places cannot be read or were not all kept: the place is not known, so the step is Run it here.
  if (!placement && view.held && !view.held.released.includes(agent.id)) {
    const full = view.held.reason === "full";
    // Waiting for the module helps only when a place it offers lists this agent, so it can report it here.
    const moduleCanReport = status?.active && status.scheduleTargets?.targets.some((target) => target.agentIds?.includes(agent.id)) === true;
    return (
      <>
        {unsaved}
        <div role="status" className="rounded-[10px] bg-[var(--color-danger-soft)] px-3 py-2.5 text-sm text-[var(--color-danger)]">
          <p className="font-medium">{full ? SCHEDULE_TARGET_COPY.placementsFullTitle : SCHEDULE_TARGET_COPY.placementsProblemTitle}</p>
          <p className="mt-0.5 text-[var(--color-text-soft)]">
            {full ? SCHEDULE_TARGET_COPY.heldFull : SCHEDULE_TARGET_COPY.heldUnknown} {moduleCanReport ? SCHEDULE_TARGET_COPY.heldUnknownOn : SCHEDULE_TARGET_COPY.heldUnknownOff}
          </p>
          <RunItHere
            title={SCHEDULE_TARGET_COPY.runItHereUnknownTitle}
            message={SCHEDULE_TARGET_COPY.runItHereUnknownMessage}
            onConfirm={clear}
          />
          {errorLine}
        </div>
      </>
    );
  }
  // A live row already says where it runs, unless the kept place is no longer paired here.
  if (!placement || (live && !placement.stale)) return unsaved;
  const canTakeBack = off || placement.stale === true;
  return (
    <>
      {unsaved}
      <div role="status" className="rounded-[10px] bg-[var(--color-warning-soft)] px-3 py-2.5 text-sm text-[var(--color-warning)]">
        <p className="font-medium">{placement.stale ? SCHEDULE_TARGET_COPY.lastKnownUnpaired(placement.label) : SCHEDULE_TARGET_COPY.lastKnown(placement.label)}</p>
        <p className="mt-0.5 text-[var(--color-text-soft)]">
          {placement.stale ? SCHEDULE_TARGET_COPY.lastKnownUnpairedStep : off ? SCHEDULE_TARGET_COPY.lastKnownOff : SCHEDULE_TARGET_COPY.lastKnownWaiting}
        </p>
        {canTakeBack ? (
          <RunItHere
            title={SCHEDULE_TARGET_COPY.runItHereTitle(placement.label)}
            message={SCHEDULE_TARGET_COPY.runItHereMessage(placement.label)}
            onConfirm={clear}
          />
        ) : null}
        {errorLine}
      </div>
    </>
  );
}

/** Run it here, after typing RUN IT HERE. */
function RunItHere({ title, message, onConfirm }: { title: string; message: string; onConfirm: () => Promise<void> }) {
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  const inputId = useId();
  const close = () => {
    setConfirming(false);
    setTyped("");
  };
  return (
    <>
      <Button size="sm" variant="secondary" className="mt-2" onClick={() => setConfirming(true)}>
        {SCHEDULE_TARGET_COPY.runItHere}
      </Button>
      {confirming ? (
        <Modal open onClose={close} size="md">
          <ModalHeader title={title} onClose={close} />
          <div className="space-y-4 p-6">
            <p className="text-sm leading-relaxed text-[var(--color-text-soft)]">{message}</p>
            <div className="grid gap-1">
              <label htmlFor={inputId} className="text-sm text-[var(--color-text-muted)]">{SCHEDULE_TARGET_COPY.typeToConfirm(SCHEDULE_TARGET_COPY.runItHerePhrase)}</label>
              <input
                id={inputId}
                data-autofocus
                type="text"
                autoComplete="off"
                spellCheck={false}
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                className="h-9 rounded-md bg-[var(--color-surface)] px-3 font-mono text-base text-[var(--color-text)] ring-1 ring-[var(--color-border)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]"
              />
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" onClick={close}>{SCHEDULE_TARGET_COPY.cancel}</Button>
              <Button
                variant="primary"
                disabled={typed !== SCHEDULE_TARGET_COPY.runItHerePhrase}
                onClick={() => {
                  close();
                  void onConfirm();
                }}
              >
                {SCHEDULE_TARGET_COPY.runItHere}
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
