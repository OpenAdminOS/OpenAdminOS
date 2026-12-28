import type { AgentCalendar } from "@openadminos/agent-sdk";

const dayMs = 86_400_000;
const clocks = new Map<string, Intl.DateTimeFormat>();

function clock(zone: string) {
  let formatter = clocks.get(zone);
  if (!formatter) {
    if (typeof zone !== "string" || !zone || zone.length > 100)
      throw new Error("Choose an IANA time zone.");
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    });
    if (clocks.size >= 64) clocks.clear();
    clocks.set(zone, formatter);
  }
  return formatter;
}

export function localParts(now: number, zone: string) {
  const p = Object.fromEntries(clock(zone).formatToParts(now).map(part => [part.type, part.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, hour: Number(p.hour) };
}

export function validateCalendar(value: unknown, options: { allowFixedOffset?: boolean } = {}): AgentCalendar {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Choose weekdays or a specific date.");
  const { time, timeZone, date, weekdays } = value as Record<string, unknown>;
  if (typeof time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
    throw new Error("Choose a local time in HH:mm format.");
  try {
    // Agent Team has always accepted fixed offsets, including for quiet hours.
    // Installed agents require named zones even if a teammate cached the clock.
    const zone = clock(timeZone as string).resolvedOptions().timeZone;
    if (!options.allowFixedOffset && /^[+-]/.test(zone)) throw new Error();
  } catch {
    throw new Error("Choose a valid IANA time zone, such as Europe/Berlin.");
  }
  const base = { time, timeZone: timeZone as string };
  if (Object.keys(value).some(key => !["time", "timeZone", "date", "weekdays"].includes(key)) ||
      (date !== undefined && weekdays !== undefined))
    throw new Error("Choose either weekdays or one specific date.");
  if (date !== undefined) {
    if (typeof date !== "string" || !/^[1-9]\d{3}-\d\d-\d\d$/.test(date) ||
        !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)
      throw new Error("Choose a valid date on the calendar.");
    return { ...base, date };
  }
  if (!Array.isArray(weekdays) || !weekdays.length || weekdays.length > 7 ||
      new Set(weekdays).size !== weekdays.length ||
      [...weekdays].some(d => !Number.isInteger(d) || d < 0 || d > 6))
    throw new Error("Choose at least one weekday, with no duplicates.");
  return { ...base, weekdays: [...weekdays].sort() };
}

/** Try the offsets on both sides of the local date. Round-tripping discards
 * gaps and choosing the earliest match gives a repeated time only one slot.
 * This also handles fractional-hour offsets and date-line changes. */
function localInstant(date: string, calendar: AgentCalendar) {
  const nominal = Date.parse(`${date}T${calendar.time}:00Z`);
  let first = Infinity;
  for (const sample of [nominal - dayMs, nominal, nominal + dayMs]) {
    const local = localParts(sample, calendar.timeZone);
    const offset = Date.parse(`${local.date}T${local.time}:00Z`) - sample;
    const candidate = nominal - offset;
    if (!Number.isFinite(candidate) || candidate >= first) continue;
    const check = localParts(candidate, calendar.timeZone);
    if (check.date === date && check.time === calendar.time) first = candidate;
  }
  return first;
}

/** Strictly future slots only. A weekly time in a DST gap can be two weeks away. */
export function nextCalendarRun(calendar: AgentCalendar, now: number, allowed?: (instant: number) => boolean): string {
  if (calendar.date !== undefined) {
    const instant = localInstant(calendar.date, calendar);
    if (!Number.isFinite(instant)) throw new Error("That local time does not exist on this date. Choose another time.");
    if (instant <= now) throw new Error("Choose a future date and time in the selected time zone.");
    return new Date(instant).toISOString();
  }
  const today = Date.parse(localParts(now, calendar.timeZone).date);
  for (let i = 0; i <= 14; i++) {
    const day = new Date(today + i * dayMs);
    if (!calendar.weekdays.includes(day.getUTCDay())) continue;
    const instant = localInstant(day.toISOString().slice(0, 10), calendar);
    if (Number.isFinite(instant) && instant > now && (!allowed || allowed(instant)))
      return new Date(instant).toISOString();
  }
  throw new Error("The calendar schedule is entirely inside quiet hours. Choose another time.");
}

export function calendarLabel(calendar: AgentCalendar) {
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const when = calendar.date !== undefined ? `Once on ${calendar.date}`
    : calendar.weekdays.length === 7 ? "Every day"
    : calendar.weekdays.join() === "1,2,3,4,5" ? "Weekdays"
    : calendar.weekdays.map(day => days[day]).join(", ");
  return `${when} at ${calendar.time} (${calendar.timeZone})`;
}
