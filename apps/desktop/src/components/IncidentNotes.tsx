import { useState } from "react";
import { useNavigate } from "react-router";
import type { IncidentNote, RunRecord, TenantRecord } from "@openadminos/agent-sdk";
import { userFacingErrorReason } from "../copy/errors";
import { useAppState } from "../state";
import { canDocumentRun, incidentOutcome, incidentScope } from "../shared/incidents";
import { formatChatDateTime } from "../shared/chat-date-time";
import { ipcErrorMessage } from "../shared/ipc-error";
import { Button, Drawer } from "./ui";

/** Notes are only fetched by opening the drawer. No note goes into a Chat message. */
export function IncidentNotes({ run, subject = run?.agentSlug }: { run?: RunRecord; subject?: string }) {
  const { state } = useAppState();
  const tenant = state.tenants.find(t => t.id === state.activeTenantId);
  if (!tenant?.homeAccountId || !window.openAdminOS?.listIncidentNotes ||
      state.tenantCleanups?.some(t => t.tenantId === tenant.id) ||
      (run ? !canDocumentRun(run, tenant) : !state.incidentSubjects?.length)) return null;
  const count = state.incidentSubjects?.filter(slug => !subject || subject === slug).length ?? 0;
  if (!run && !count) return null;
  return <NoteDrawer key={JSON.stringify([incidentScope(tenant), run?.id, subject])}
    tenant={tenant} run={run} subject={subject} count={count} />;
}

const field = "w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)] focus-visible:ring-2 focus-visible:ring-[var(--color-focus)]";

function NoteDrawer({ tenant, run, subject, count }: { tenant: TenantRecord; run?: RunRecord; subject?: string; count: number }) {
  const { state, refresh } = useAppState();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState<IncidentNote[]>([]);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [current, setCurrent] = useState<IncidentNote>();
  const [draft, setDraft] = useState("");
  const [pendingExit, setPendingExit] = useState<{ sourceRunId?: string }>();
  const [removing, setRemoving] = useState<string>();
  const [notice, setNotice] = useState("");
  const scope = incidentScope(tenant);
  const dirty = draft.trim() !== (current?.note ?? "");
  const titleFor = (slug: string) => state.installedAgents.find(a => a.slug === slug)?.name ?? slug;
  const matches = notes.filter(n => n.runId !== run?.id && (!subject || n.agentSlug === subject) &&
    [titleFor(n.agentSlug), n.note, n.outcome, n.runId].join(" ").toLowerCase().includes(query.trim().toLowerCase()));

  // Keep the draft and its revision together. Deleting a different note also
  // returns a fresh collection, which may contain another editor's changes.
  function loadDraft(entries: IncidentNote[]) {
    const entry = entries.find(n => n.runId === run?.id && n.agentSlug === run.agentSlug);
    setCurrent(entry);
    setDraft(entry?.note ?? "");
  }

  function close(sourceRunId?: string) {
    setPendingExit(undefined);
    setOpen(false);
    if (sourceRunId) navigate("/runs/" + encodeURIComponent(sourceRunId));
  }

  function requestClose(sourceRunId?: string) {
    if (pendingExit) setPendingExit(undefined);
    else if (!dirty) close(sourceRunId);
    else if (!busy) setPendingExit({ sourceRunId });
  }

  async function load() {
    setOpen(true);
    setBusy(true);
    setError("");
    setNotice("");
    setQuery("");
    setNotes([]);
    setRemoving(undefined);
    loadDraft([]);
    try {
      const result = await window.openAdminOS!.listIncidentNotes!(scope);
      setNotes(result);
      loadDraft(result);
    } catch {
      setError("Resolution notes could not be loaded. Check the organization and reopen the drawer.");
    } finally { setBusy(false); }
  }

  async function save(runId: string, value: string | null, revision?: string) {
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const updated = await window.openAdminOS!.saveIncidentNote!(scope, runId, value, revision);
      setNotes(updated);
      setRemoving(undefined);
      if (runId === run?.id) loadDraft(updated);
      setNotice(value === null ? "Note deleted." : "Resolution note saved on this device.");
      await refresh({ rethrow: true }).catch(() => setError("The note changed. Reload the window to refresh the count."));
    } catch (reason) {
      const message = reason instanceof Error || typeof reason === "string" ? ipcErrorMessage(reason) : undefined;
      setError(userFacingErrorReason(message) ?? "Check the account and reopen resolution notes to try again.");
    } finally { setBusy(false); }
  }

  const remove = (entry: IncidentNote) => removing === entry.runId ? <>
    <Button size="sm" disabled={busy} variant="danger" onClick={() => void save(entry.runId, null, entry.revision)}>Confirm deletion</Button>
    <Button size="sm" disabled={busy} variant="ghost" onClick={() => setRemoving(undefined)}>Keep note</Button>
  </> : <Button size="sm" disabled={busy} variant="ghost" onClick={() => setRemoving(entry.runId)}>Delete note</Button>;

  return <>
    <Button size="sm" variant="ghost" disabled={busy} onClick={() => void load()}>
      {run ? "Incident record" : "Resolution notes"}{count ? " · " + count : ""}
    </Button>
    <Drawer open={open} title={run ? "Incident record" : "Resolution notes"} onClose={() => requestClose()}>
      {pendingExit ? <div className="space-y-4 p-5 text-sm text-[var(--color-text-soft)]">
        <p role="alert">Discard unsaved changes to this resolution note?</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" autoFocus onClick={() => setPendingExit(undefined)}>Continue editing</Button>
          <Button size="sm" variant="danger" onClick={() => close(pendingExit.sourceRunId)}>Discard changes</Button>
        </div>
      </div> :
      <div className="space-y-4 p-5 text-sm text-[var(--color-text-soft)]">
        <p>{tenant.displayName} · {tenant.username}</p>
        <p className="text-[var(--color-text-muted)]">Stored on this device for your account. Notes stay out of model prompts and remain after deleting a chat or run. Leave out secrets.</p>
        {run && <section className="space-y-2 border-b border-[var(--color-border-soft)] pb-4">
          <h3 className="font-medium">{titleFor(run.agentSlug)}</h3>
          <p className="break-all text-xs">{run.id} · {formatChatDateTime(new Date(run.finishedAt ?? run.queuedAt))}</p>
          {run.plan && <p>{run.plan.actions.length} proposed · {run.confirmedAt ? "Approved " + formatChatDateTime(new Date(run.confirmedAt)) : "No approval recorded"}</p>}
          <p>{incidentOutcome(run)}</p>
          {run.guestVerification && <p>{run.guestVerification.detail}</p>}
          <label className="block">What happened and what worked?
            <textarea className={field + " mt-2"} rows={5} maxLength={2000} disabled={busy} value={draft} autoFocus={dirty}
              onChange={event => setDraft(event.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="primary" disabled={busy || !draft.trim() || !dirty}
              onClick={() => void save(run.id, draft.trim(), current?.revision)}>Save resolution</Button>
            {current && remove(current)}
          </div>
        </section>}
        {busy && <p role="status">Updating notes…</p>}
        {error && <p role="alert" className="break-words text-[var(--color-danger)]">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        <h3 className="font-medium">{subject ? "Earlier notes for " + titleFor(subject) : "Saved resolutions"}</h3>
        <input aria-label="Search resolution notes" type="search" placeholder="Search notes and outcomes" value={query} className={field} onChange={event => setQuery(event.target.value)} />
        {!matches.length && !busy && !error && <p>{query ? "No matching notes. Try another term." : "No other resolutions saved."}</p>}
        {matches.map(n => {
          const source = state.runs.find(r => r.id === n.runId && r.agentSlug === n.agentSlug && canDocumentRun(r, tenant));
          return <article key={n.runId} className="space-y-2 rounded-xl border border-[var(--color-border)] p-3">
            <h4>{titleFor(n.agentSlug)} · {formatChatDateTime(new Date(n.updatedAt))}</h4>
            <p className="text-xs text-[var(--color-text-muted)]">{n.outcome} when recorded</p>
            <p className="whitespace-pre-wrap break-words">{n.note}</p>
            <div className="flex flex-wrap gap-2">
              {source ? <Button size="sm" disabled={busy} onClick={() => requestClose(n.runId)}>Open source run</Button>
                : <span className="text-xs">Source unavailable on this connection</span>}
              {run && <Button size="sm" disabled={busy || !!draft.trim()} onClick={() => setDraft(n.note)}>Use as draft</Button>}
              {remove(n)}
            </div>
          </article>;
        })}
      </div>}
    </Drawer>
  </>;
}
