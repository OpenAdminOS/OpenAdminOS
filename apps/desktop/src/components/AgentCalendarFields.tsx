import { useEffect, useState } from "react";
import type { AgentCalendar } from "../shared/openAdminOS";
import { localParts } from "../shared/calendar";
import { IconChevronRight } from "./icons";
import { IconButton } from "./ui";

const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const zones = Intl.supportedValuesOf("timeZone");
const field = "h-9 min-w-0 rounded-md bg-[var(--color-surface)] px-2 text-base text-[var(--color-text)] ring-1 ring-[var(--color-border)] focus:ring-2 focus:ring-[var(--color-accent)]";

export function AgentCalendarFields({ value, onChange, disabled }: {
  value: AgentCalendar;
  onChange: (calendar: AgentCalendar) => void;
  disabled: boolean;
}) {
  const { timeZone, time, weekdays: selected } = value;
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-3 text-sm text-[var(--color-text-muted)]">
      {selected ? (
        <div role="group" aria-label="Run on" className="grid grid-cols-7 gap-1">
          {weekdays.map((label, index) => {
            const day = (index + 1) % 7;
            const checked = selected.includes(day);
            return (
              <button type="button" key={day} aria-pressed={checked}
                onClick={() => onChange({ timeZone, time, weekdays: checked
                  ? selected.filter(d => d !== day) : [...selected, day].sort() })}
                className="h-8 rounded-md text-xs font-medium ring-1 ring-[var(--color-border)] hover:bg-[var(--color-bg-raised)] aria-pressed:bg-[var(--color-accent)] aria-pressed:text-[var(--color-on-accent)]">
                {label}
              </button>
            );
          })}
        </div>
      ) : (
        <DatePicker value={value.date} today={localParts(Date.now(), timeZone).date}
          onChange={date => onChange({ timeZone, time, date })} />
      )}
      <div className="flex flex-wrap gap-3">
        <label className="grid gap-1">
          Local time
          <input type="time" value={time} onChange={e => onChange({ ...value, time: e.target.value })} className={field} />
        </label>
        <label className="grid min-w-0 flex-1 gap-1">
          Time zone
          <select aria-label="Time zone" value={timeZone} onChange={e => onChange({ ...value, timeZone: e.target.value })} className={field}>
            {!zones.includes(timeZone) && timeZone !== "UTC" && <option>{timeZone}</option>}
            <option>UTC</option>
            {zones.map(zone => <option key={zone}>{zone}</option>)}
          </select>
        </label>
      </div>
    </fieldset>
  );
}

/** Use the schedule's local date for today. UTC here is just date arithmetic,
 * independent of the computer's time zone and daylight saving transitions. */
function DatePicker({ value, today, onChange }: { value: string; today: string; onChange: (date: string) => void }) {
  const selectedMonth = (value < today ? today : value).slice(0, 7);
  const [month, setMonth] = useState(selectedMonth);
  useEffect(() => setMonth(selectedMonth), [selectedMonth]);
  const start = new Date(`${month}-01T00:00:00Z`);
  const year = start.getUTCFullYear();
  const index = start.getUTCMonth();
  const count = new Date(Date.UTC(year, index + 1, 0)).getUTCDate();
  const step = (delta: number) => setMonth(new Date(Date.UTC(year, index + delta, 1)).toISOString().slice(0, 7));
  return (
    <div role="group" aria-label="Run date" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="grid gap-1">
          Run date
          <input type="date" min={today} max="9999-12-31" value={value} className={field}
            onChange={event => onChange(event.target.value)} />
        </label>
        <div className="flex items-center gap-1 self-end">
          <IconButton label="Previous month" disabled={month <= today.slice(0, 7)} onClick={() => step(-1)}
            icon={<IconChevronRight className="rotate-180" />} />
          <span aria-live="polite" className="font-medium text-[var(--color-text)]">
            {start.toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" })}
          </span>
          <IconButton label="Next month" disabled={month === "9999-12"} onClick={() => step(1)} icon={<IconChevronRight />} />
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs tabular-nums">
        {weekdays.map(label => <span key={label}>{label}</span>)}
        {Array.from({ length: count }, (_, i) => {
          const day = i + 1;
          const date = `${month}-${String(day).padStart(2, "0")}`;
          return (
            <button type="button" key={date} aria-label={date} aria-pressed={date === value}
              aria-current={date === today ? "date" : undefined} disabled={date < today}
              style={day === 1 ? { gridColumnStart: (start.getUTCDay() + 6) % 7 + 1 } : undefined}
              onClick={() => onChange(date)}
              className="h-7 rounded-md text-[var(--color-text)] hover:bg-[var(--color-bg-raised)] disabled:opacity-30 aria-[current=date]:ring-1 aria-[current=date]:ring-[var(--color-border-strong)] aria-pressed:bg-[var(--color-accent)] aria-pressed:text-[var(--color-on-accent)]">
              {day}
            </button>
          );
        })}
      </div>
    </div>
  );
}
