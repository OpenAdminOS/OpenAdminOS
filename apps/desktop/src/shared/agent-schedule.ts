import type { AgentSchedule, AgentScheduleInput, AgentScheduleTiming, AgentSummary } from "@openadminos/agent-sdk";
import { nextCalendarRun, validateCalendar } from "./calendar.js";

/** Only accept editable fields. Ownership, model binding and the clock are host-owned. */
export function validateAgentSchedule(value: unknown): AgentScheduleInput | null {
  if (value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Agent schedule must be an object or null.");
  const input = value as Record<string, unknown>;
  if (typeof input.enabled !== "boolean") throw new Error("Agent schedule enabled must be a boolean.");
  const { intervalSeconds, calendar } = input;
  let timing: AgentScheduleTiming;
  if (calendar !== undefined) {
    if (intervalSeconds !== undefined) throw new Error("Choose either an interval or a calendar schedule.");
    timing = { calendar: validateCalendar(calendar) };
  } else {
    if (typeof intervalSeconds !== "number" || !Number.isSafeInteger(intervalSeconds) ||
        intervalSeconds < 60 || intervalSeconds > 31_536_000)
      throw new Error("Choose an interval from one minute to 365 days.");
    timing = { intervalSeconds };
  }
  const schedule: AgentScheduleInput = { ...timing, enabled: input.enabled };
  for (const key of ["notifyOnSuccess", "notifyOnFailure", "notifyOnChangeOnly", "reviewModelDestination"] as const) {
    const field = input[key];
    if (field !== undefined) {
      if (typeof field !== "boolean") throw new Error(`Agent schedule ${key} must be a boolean.`);
      schedule[key] = field;
    }
  }
  return schedule;
}

export function sameTiming(a: AgentScheduleTiming, b: AgentScheduleTiming) {
  if (!a.calendar || !b.calendar) return a.intervalSeconds === b.intervalSeconds;
  return a.calendar.time === b.calendar.time && a.calendar.timeZone === b.calendar.timeZone &&
    a.calendar.date === b.calendar.date && a.calendar.weekdays?.join() === b.calendar.weekdays?.join();
}

export function sameSlot(current: AgentSchedule, expected: AgentSchedule) {
  return current.enabled && !current.lastSkipReason && sameTiming(current, expected) &&
    current.nextRunAt === expected.nextRunAt && current.lastScheduledRunAt === expected.lastScheduledRunAt &&
    current.organizationId === expected.organizationId &&
    JSON.stringify(current.modelDestination) === JSON.stringify(expected.modelDestination);
}

/** A zone rule change can invalidate a previously correct UTC slot. Never
 * treat that as a due time, or fall back to an interval. */
function calendarSlotMs(schedule: AgentSchedule): number {
  const due = Date.parse(schedule.nextRunAt ?? "");
  if (!Number.isFinite(due) || schedule.intervalSeconds !== undefined) return Infinity;
  try {
    const calendar = validateCalendar(schedule.calendar);
    return nextCalendarRun(calendar, due - 1) === schedule.nextRunAt ? due : Infinity;
  } catch {
    return Infinity;
  }
}

/** Use the saved slot even after sleep. */
export function scheduleDueAtMs(agent: Pick<AgentSummary, "schedule" | "installedAt">): number {
  const { schedule, installedAt } = agent;
  if (!schedule?.enabled || schedule.lastSkipReason) return Infinity;
  if (schedule.calendar !== undefined) return calendarSlotMs(schedule);
  const anchor = Date.parse(schedule.lastScheduledRunAt ?? installedAt);
  const due = anchor + schedule.intervalSeconds * 1000;
  return schedule.intervalSeconds >= 60 && Number.isFinite(new Date(due).getTime()) ? due : Infinity;
}

/** A save can repair an invalid slot. Notification changes must never
 * postpone a valid overdue run. */
export function savedTiming(input: AgentScheduleInput, previous: AgentSchedule | undefined, now: number) {
  if (!input.calendar) {
    const anchor = input.enabled && (!previous?.enabled || previous.calendar || input.reviewModelDestination)
      ? new Date(now).toISOString() : previous?.lastScheduledRunAt;
    return { intervalSeconds: input.intervalSeconds, ...(anchor ? { lastScheduledRunAt: anchor } : {}) };
  }
  const reset = !previous?.enabled || input.reviewModelDestination || !sameTiming(input, previous) ||
    !Number.isFinite(calendarSlotMs(previous));
  return {
    calendar: input.calendar,
    ...(input.enabled ? { nextRunAt: reset ? nextCalendarRun(input.calendar, now) : previous.nextRunAt } : {}),
    ...(previous?.calendar && previous.lastScheduledRunAt ? { lastScheduledRunAt: previous.lastScheduledRunAt } : {}),
    ...(!reset && previous?.lastMissedRunAt ? { lastMissedRunAt: previous.lastMissedRunAt } : {}),
  };
}

/** Consume exactly one scheduled attempt in the same write as its run.
 * Keep a finished one-time schedule for notification preferences and editing. */
export function afterScheduledAttempt(schedule: AgentSchedule, at: string): AgentSchedule {
  if (!schedule.calendar) return { ...schedule, lastScheduledRunAt: at };
  const { nextRunAt, lastMissedRunAt: _missed, ...rest } = schedule;
  const now = Date.parse(at);
  return {
    ...rest, lastScheduledRunAt: at,
    ...(nextRunAt && now - Date.parse(nextRunAt) >= 60_000 ? { lastMissedRunAt: nextRunAt } : {}),
    ...(schedule.calendar.date !== undefined
      ? { enabled: false }
      : { nextRunAt: nextCalendarRun(schedule.calendar, now) }),
  };
}
