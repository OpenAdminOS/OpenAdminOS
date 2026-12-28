import type { OfficePersonaInput } from "@openadminos/agent-sdk";

import { localParts, nextCalendarRun, validateCalendar } from "../src/shared/calendar.js";

type Schedule = Pick<
  OfficePersonaInput,
  "intervalMinutes" | "calendar" | "quietHours"
>;
export function validateOfficeSchedule(p: Schedule) {
  if (p.calendar) {
    const calendar = validateCalendar(p.calendar, { allowFixedOffset: true });
    if (!calendar.weekdays) throw new Error("Choose at least one weekday.");
  }
  if (p.quietHours) {
    const q = p.quietHours;
    if (
      ![q.start, q.end].every(
        (h) => Number.isInteger(h) && h >= 0 && h <= 23,
      ) ||
      q.start === q.end
    )
      throw new Error(
        "Quiet hours need different start and end hours between 0 and 23.",
      );
    try {
      localParts(Date.now(), q.timeZone);
    } catch {
      throw new Error("Choose a valid time zone for quiet hours.");
    }
  }
}
export function officeQuiet(p: Schedule, now: number) {
  if (!p.quietHours) return false;
  const q = p.quietHours,
    h = localParts(now, q.timeZone).hour;
  return q.start < q.end
    ? h >= q.start && h < q.end
    : h >= q.start || h < q.end;
}
export function nextOfficeRun(p: Schedule, now: number): string | undefined {
  if (p.calendar) return nextCalendarRun(p.calendar, now, at => !officeQuiet(p, at));
  if (p.intervalMinutes === null) return undefined;
  let next = now + p.intervalMinutes * 60000;
  for (let i = 0; i < 8 * 24 * 60; i++, next += 60000) {
    if (!officeQuiet(p, next)) return new Date(next).toISOString();
  }
  throw new Error("The schedule is entirely inside quiet hours. Choose another time.");
}
