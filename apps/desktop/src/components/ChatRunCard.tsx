import { ScheduleSuggestion } from "./ReusableCheck";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";
import type { ChatRunLink, RunRecord } from "../shared/openAdminOS";
import { formatAgentDisplayName } from "../shared/agent-display";
import { formatChatDateTime } from "../shared/chat-date-time";
import { changeCounts, chatRunStatus, runNeedsDecision } from "../shared/chat-runs";
import { useAppState } from "../state";
import { RunProgressBar } from "./RunProgress";
import { Button } from "./Button";
import { IncidentNotes } from "./IncidentNotes";

export function ChatRunCard({ link, run, children }: { link: ChatRunLink; run?: RunRecord; children?: ReactNode }) {
  const { state } = useAppState();
  const navigate = useNavigate();
  if (link.tenantId !== state.activeTenantId || (run && (run.id !== link.runId || run.tenantId !== link.tenantId))) return null;
  const agent = state.installedAgents.find(entry => entry.slug === link.agentSlug);
  const live = run?.status === "queued" || run?.status === "running";
  const review = run?.status === "awaiting-confirmation";
  const last = run?.steps.find(step => step.status === "running") ?? run?.steps.at(-1);
  const label = run ? chatRunStatus(run) : "Run no longer available";
  const counts = run?.confirmedAt && run.status === "completed" ? changeCounts(run) : undefined;
  const detail = !run ? "This receipt remains in Chat after the run leaves history."
    : review ? "Check the proposed changes before applying them."
    : label === "Sign in" ? "Complete Microsoft sign-in in your browser or open the run to cancel."
    : run.status === "planned" ? "Nothing was applied. Open the plan to review a live run."
    : run.uncertainWrite ? "Check the affected objects before starting another run."
    : run.status === "failed" ? "Open the run to review the error and recovery steps."
    : counts && (counts.failed || counts.unknown || counts.pending)
      ? `${counts.success} completed · ${counts.pending} pending · ${counts.unknown} unknown · ${counts.failed} failed`
    : last?.label;
  return (
    <section aria-label={`Agent run · ${link.agentSlug}`} className="my-3 min-w-0 space-y-2 rounded-[14px] border border-[var(--color-border-soft)] bg-[var(--color-surface)] p-4 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="min-w-0 break-words font-medium text-[var(--color-text)]">{agent ? formatAgentDisplayName(agent) : link.agentSlug}</h3>
        <span role="status" className={run && runNeedsDecision(run) ? "text-[var(--color-warning)]" : "text-[var(--color-text-soft)]"}>{label}</span>
        {run ? <time className="ml-auto text-xs text-[var(--color-text-muted)]" dateTime={run.queuedAt}>{formatChatDateTime(new Date(run.queuedAt))}</time> : null}
      </div>
      {live && run ? <div className="overflow-hidden"><RunProgressBar run={run} /></div> : null}
      {detail ? <p className="break-words text-[var(--color-text-muted)]">{detail}</p> : null}
      {run?.guestVerification && <p className="break-words">{run.guestVerification.detail}</p>}
      {link.missingReceipt ? <p role="alert">Chat could not save this receipt. Open the run to follow it. Reload OpenAdminOS to retry linking it.</p> : null}
      {run ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => navigate(`/runs/${encodeURIComponent(run.id)}`)}>
            {review ? "Review changes" : "Open run"}
          </Button>
          {!link.missingReceipt ? children : null}
          <IncidentNotes run={run} />
          <ScheduleSuggestion run={run} />
        </div>
      ) : null}
    </section>
  );
}
