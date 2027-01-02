import { useEffect, useMemo, useReducer } from "react";
import { Link } from "react-router";
import type { AppState } from "../shared/openAdminOS";
import { dailyBrief, dailyBriefPrompt, investigateNowPrompt, type DailyBriefItem } from "../shared/daily-brief";
import { formatChatDateTime } from "../shared/chat-date-time";
import { IconClock, IconWarning } from "./icons";

/** A new snapshot brings new results. Timers only age out existing results
 * and make due schedules visible, even when the desktop has been asleep. */
export function useDailyBrief(state: AppState) {
  const [revision, tick] = useReducer(value => value + 1, 0);
  const brief = useMemo(() => dailyBrief(state, Date.now()), [state, revision]);
  useEffect(() => {
    const timer = Number.isFinite(brief.nextUpdate)
      ? window.setTimeout(tick, Math.min(2_147_483_647, Math.max(1, brief.nextUpdate - Date.now())))
      : undefined;
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [brief.nextUpdate, revision]);
  return brief;
}

const action = "rounded-[6px] text-sm text-[var(--color-text-soft)] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]";

function BriefItem({ item }: { item: DailyBriefItem }) {
  return (
    <li className="flex items-start gap-2 py-2 text-sm">
      {item.alert
        ? <IconWarning aria-hidden="true" className="mt-1 shrink-0 text-[var(--color-warning)]" />
        : <IconClock aria-hidden="true" className="mt-1 shrink-0 text-[var(--color-text-muted)]" />}
      <div className="min-w-0 flex-1 break-words">
        <Link className={`${action} font-medium tabular-nums`} to={item.href}>
          {item.alert && <span className="sr-only">Alert · </span>}{item.title}
        </Link>
        <div className="text-[var(--color-text-muted)]">
          {item.detail}{" "}
          {item.previous && (
            <Link to={`/runs/${encodeURIComponent(item.previous.runId)}`} className={`${action} underline`}>
              Baseline run · {formatChatDateTime(new Date(item.previous.at))}
            </Link>
          )}
        </div>
      </div>
      {item.at !== undefined && (
        <time dateTime={new Date(item.at).toISOString()} className="max-w-[35%] text-right tabular-nums text-[var(--color-text-muted)]">
          {formatChatDateTime(new Date(item.at))}
        </time>
      )}
    </li>
  );
}

export function DailyBrief({ state, onAsk }: { state: AppState; onAsk: (question: string) => void }) {
  const brief = useDailyBrief(state);
  if (!brief.active) return null;
  const more = brief.items.slice(2);
  return (
    <section aria-label="Morning brief" className="mt-5 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="font-medium">Morning brief <span className="font-normal text-[var(--color-text-muted)]">· Last 24 hours</span></h2>
        <span className="tabular-nums text-[var(--color-text-soft)]">{brief.headline}</span>
      </div>
      {brief.items.length > 0 && (
        <div className="mt-2 rounded-2xl px-3 py-0.5 ring-1 ring-[var(--color-border-soft)]">
          <ul className="divide-y divide-[var(--color-border-soft)]">
            {brief.items.slice(0, 2).map(item => <BriefItem key={item.id} item={item} />)}
          </ul>
          {more.length > 0 && (
            <details className="border-t border-[var(--color-border-soft)]">
              <summary className={`${action} cursor-pointer py-2`}>More from this device ({more.length})</summary>
              <ul className="divide-y divide-[var(--color-border-soft)]">
                {more.map(item => <BriefItem key={item.id} item={item} />)}
              </ul>
            </details>
          )}
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-x-3 text-[var(--color-text-muted)]">
        <p>{brief.coverage}</p>
        {brief.setup && <Link className={`${action} underline`} to={brief.setup.href}>{brief.setup.label}</Link>}
        <Link className={`${action} underline`} to="/changes">View changes</Link>
      </div>
      <div className="mb-3 mt-2">
        <div className="flex flex-wrap gap-2">
          <button type="button" className={`${action} bg-[var(--color-raised)] px-3 py-1.5 font-medium`} onClick={() => onAsk(dailyBriefPrompt)}>Brief me in Chat</button>
          <button type="button" aria-describedby="daily-investigation-hint" className={`${action} px-3 py-1.5 font-medium ring-1 ring-[var(--color-border-soft)]`} onClick={() => onAsk(investigateNowPrompt)}>Investigate now</button>
        </div>
        <p id="daily-investigation-hint" className="mt-1.5 text-[var(--color-text-muted)]">Check live sign-ins, directory audits and inactive guests. Review suggested fixes before running them.</p>
      </div>
    </section>
  );
}
