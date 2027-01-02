import { NetworkRehearsal } from "../components/office/NetworkRehearsal";
import { providerForModel } from "@openadminos/agent-sdk";
import { pairedInferenceCopy } from "../copy";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import type {
  OfficeMission,
  OfficeFinding,
  OfficePersona,
  RunRecord,
} from "../shared/openAdminOS";
import { providerModelLabel } from "../shared/openAdminOS";
import { useAppState } from "../state";
import { Button } from "../components/Button";
import { PageHeader } from "../components/AppShell";
import { IconButton, SegmentedControl, StatusDot, type StatusDotTone } from "../components/ui";
import { IconCloud, IconLock, IconRefresh } from "../components/icons";
import { TenantTile } from "../components/TenantTile";
import { Modal, ModalHeader } from "../components/Modal";
import { OfficeScene, PersonaAvatar } from "../components/office/OfficeScene";
import "../styles/office.css";
import { PersonaEditor } from "../components/office/PersonaEditor";
import { useOfficeFullscreen } from "../components/office/useOfficeFullscreen";
import { TeamInbox, PersonaConversation } from "../components/office/TeamInbox";

const isActive = (r?: RunRecord) =>
  r && ["queued", "running", "awaiting-confirmation"].includes(r.status);
const date = (value?: string) =>
  value
    ? new Date(value).toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "Not yet";
function status(
  p: OfficePersona,
  m: OfficeMission | undefined,
  runs: RunRecord[],
  findings?: OfficeFinding[],
) {
  const current = runs.find((r) => m?.runIds.includes(r.id) && isActive(r));
  if (current?.status === "awaiting-confirmation" || (!current && m?.status === "awaiting-review")) return "Needs approval";
  if (current?.status === "running") return "Working";
  if (current?.status === "queued" || ["queued", "running", "executing"].includes(m?.status ?? "")) return "Queued";
  if (
    p.lastError ||
    findings?.some((f) => f.personaId === p.id && f.state === "open")
  )
    return "Needs attention";
  if (!p.enabled) return "Paused";
  return p.nextRunAt ? "Scheduled" : "Ready";
}
export default function Office() {
  const { state, refresh, loading, error: stateError } = useAppState();
  const [params, setParams] = useSearchParams();
  const fullscreen = useOfficeFullscreen();
  const [inboxOpen, setInboxOpen] = useState(() => params.get("inbox") === "1");
  const selectedId = params.get("persona");
  const view =
    !fullscreen.active && params.get("view") === "list" ? "list" : "room";
  const setParam = (key: string, value: string) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.set(key, value);
        return next;
      },
      { replace: true },
    );
  const setSelectedId = (id: string) => setParam("persona", id);
  const setView = (view: string) => setParam("view", view);
  const [editing, setEditing] = useState<OfficePersona | "new" | undefined>(() =>
    params.get("add") === "teammate" ? "new" : undefined,
  );
  const [removeId, setRemoveId] = useState<string>();
  const [historyQuery, setHistoryQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const focusedOffice = expanded || fullscreen.active;
  const [presentation, setPresentation] = useState(false);
  useEffect(() => {
    if (params.get("add") === "teammate") {
      setEditing((current) => current ?? "new");
    }
  }, [params]);
  useEffect(() => {
    document.documentElement.toggleAttribute(
      "data-team-presentation",
      presentation,
    );
    return () =>
      document.documentElement.removeAttribute("data-team-presentation");
  }, [presentation]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const office = state.office ?? { personas: [], missions: [] };
  const selected =
    office.personas.find((p) => p.id === selectedId) ?? office.personas[0];
  const selectedTenant = state.tenants.find((tenant) => tenant.id === selected?.tenantId);
  const endpoint = state.providers.find((provider) => provider.id === selected?.providerId);
  const selectedProvider = providerForModel(endpoint, selected?.model ?? endpoint?.defaultModel ?? endpoint?.models[0]);
  const selectedMissions = office.missions.filter(
    (m) => m.personaId === selected?.id,
  );
  const mission = selectedMissions[0];
  // The child run can reach confirmation before the next mission update.
  const statuses = Object.fromEntries(
    office.personas.map((p) => [
      p.id,
      status(p, office.missions.find((m) => m.personaId === p.id), state.runs, office.findings),
    ]),
  );
  const labels = Object.values(statuses);
  const running = labels.filter((label) => label === "Working").length;
  const queued = labels.filter((label) => label === "Queued").length;
  const approvals = labels.filter((label) => label === "Needs approval").length;
  const openFindings = (office.findings ?? []).filter((finding) => finding.state === "open");
  const api = window.openAdminOS;
  const act = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await action();
      await refresh();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  // Keep the scene and editor mounted during background run-state refreshes.
  if (loading && !state.office)
    return (
      <div className="office-loading" role="status">
        Opening your team
      </div>
    );
  return (
    <>
    <PageHeader
      title="Agent Team"
      wide
      actions={
        <>
          <SegmentedControl
            ariaLabel="Team view"
            value={view}
            onValueChange={setView}
            options={[
              { id: "room", label: "Office" },
              { id: "list", label: "List", disabled: presentation || fullscreen.active },
            ]}
          />
          <Button
            variant="primary"
            size="sm"
            disabled={busy || !api?.saveOfficePersona}
            onClick={() => setEditing("new")}
          >
            Add teammate
          </Button>
        </>
      }
    />
    <div className="app-page-body min-w-0 flex-1 overflow-y-auto">
    <div
      className={`office-page ${focusedOffice ? "office-expanded" : ""} ${fullscreen.active ? "office-fullscreen" : ""}`}
    >
      {(error || stateError || office.error || fullscreen.error) && (
        <div className="office-error" role="alert">
          {error || stateError?.message || office.error || fullscreen.error}
          <Button size="sm" variant="secondary" onClick={() => void act(refresh)}>
            Refresh team
          </Button>
        </div>
      )}
      <Modal
        open={inboxOpen && !presentation}
        onClose={() => setInboxOpen(false)}
        size="lg"
        ariaLabel="Team briefing"
      >
        <ModalHeader
          title="Team briefing"
          subtitle="Approvals, findings and operational issues"
          onClose={() => setInboxOpen(false)}
        />
        <div className="team-inbox-dialog">
          <NetworkRehearsal />
          <TeamInbox state={state} act={act} busy={busy} />
        </div>
      </Modal>
      <div className="office-toolbar">
        <div>
          <strong>{office.personas.length}</strong>{" "}
          {office.personas.length === 1 ? "teammate" : "teammates"} <span>·</span>{" "}
          <strong>{running}</strong> working <span>·</span>{" "}
          {queued > 0 && <><strong>{queued}</strong> queued <span>·</span>{" "}</>}
          {approvals > 0 && <><strong>{approvals}</strong> awaiting approval <span>·</span>{" "}</>}
          <strong>{openFindings.length}</strong>{" "}
          {openFindings.length === 1 ? "finding" : "findings"} to review
        </div>
        <div className="office-view" aria-label="Agent Team controls">
          <span className="office-storage-note">Status reflects actual agent runs. Stored on this device.</span>
          {!presentation && (
            <Button size="sm" variant="ghost" onClick={() => setInboxOpen(true)}>Review inbox</Button>
          )}
          <IconButton
            label={expanded ? "Restore layout" : "Expand office"}
            icon={<IconRefresh size={14} />}
            aria-pressed={expanded}
            disabled={fullscreen.active}
            onClick={() => setExpanded((v) => !v)}
          />
          {focusedOffice && !presentation && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setShowDetails((v) => !v)}
            >
              {showDetails ? "Close assignment" : "Assignment details"}
            </Button>
          )}
          <IconButton
            label={fullscreen.active ? "Exit full screen" : "Full screen"}
            icon={<FullScreenIcon />}
            aria-pressed={fullscreen.active}
            disabled={fullscreen.pending}
            onClick={() => void fullscreen.change(!fullscreen.active)}
          />
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setPresentation((v) => !v);
              setView("room");
            }}
          >
            {presentation ? "Show details" : "Hide details"}
          </Button>
        </div>
      </div>
      {!presentation && openFindings.length > 0 ? (
        <section className="office-findings" aria-labelledby="office-findings-title">
          <h2 id="office-findings-title">Findings to review</h2>
          <div className="office-findings-group">
            {openFindings.map((finding) => {
              const persona = office.personas.find((candidate) => candidate.id === finding.personaId);
              const evidenceId = finding.runIds[0];
              return (
                <div key={finding.id} className="office-finding-row">
                  {persona ? <PersonaAvatar avatar={persona.avatar} color={persona.color} /> : null}
                  <div className="office-finding-copy">
                    <strong>{finding.title}</strong>
                    <span>{finding.summary}</span>
                  </div>
                  <div className="office-finding-actions">
                    {evidenceId ? <Link className="inline-flex h-[34px] items-center justify-center rounded-[10px] px-3 text-sm font-medium text-[var(--color-text-soft)] hover:bg-[var(--color-hover)] hover:text-[var(--color-text)]" to={`/runs/${evidenceId}`}>Open evidence</Link> : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy || !api?.reviewOfficeFinding}
                      onClick={() => void act(() => api!.reviewOfficeFinding!({ id: finding.id, state: "acknowledged" }))}
                    >
                      Acknowledge
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setInboxOpen(true)}>Review</Button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}
      <div className="office-layout">
        <section
          className={`office-room ${view === "list" ? "office-list" : ""}`}
          aria-label="Teammates"
        >
          {view === "room" && office.personas.length > 0 && (
            <OfficeScene
              immersive={fullscreen.active}
              personas={
                presentation
                  ? office.personas.map((p, i) => ({
                      ...p,
                      name: `Teammate ${i + 1}`,
                    }))
                  : office.personas
              }
              events={
                presentation
                  ? undefined
                  : Object.fromEntries(
                      office.personas
                        .map((p) => {
                          const m = office.missions.find(
                            (m) => m.personaId === p.id,
                          );
                          const run = state.runs.find((r) =>
                            m?.runIds.includes(r.id),
                          );
                          const handoff = office.handoffs?.find(
                            (h) => h.id === m?.handoffId,
                          );
                          const outgoing = office.handoffs?.find(
                            (h) =>
                              h.sourcePersonaId === p.id &&
                              Date.now() - Date.parse(h.createdAt) < 5000,
                          );
                          const event = outgoing
                            ? {
                                text: "Evidence handed over",
                                at: outgoing.createdAt,
                                runId: outgoing.sourceRunIds[0],
                                handoff: true,
                                handoffAt: outgoing.createdAt,
                              }
                            : run
                              ? {
                                  text:
                                    run.status === "planned" ? "Dry run: not applied" : run.status === "awaiting-confirmation"
                                      ? "Waiting for your approval"
                                      : run.status === "running"
                                        ? handoff
                                          ? "Investigating handed-over evidence"
                                          : "Running assigned agent"
                                        : run.status === "completed"
                                          ? "Assignment evidence ready"
                                          : run.status === "failed"
                                            ? "Assignment needs attention"
                                            : "Task queued",
                                  at:
                                    run.finishedAt ??
                                    run.startedAt ??
                                    run.queuedAt,
                                  runId: run.id,
                                  handoff: Boolean(handoff),
                                  handoffAt: handoff?.createdAt,
                                }
                              : handoff
                                ? {
                                    text: "Evidence received",
                                    at: handoff.createdAt,
                                    handoff: true,
                                    handoffAt: handoff.createdAt,
                                  }
                                : undefined;
                          return [p.id, event] as const;
                        })
                        .filter(
                          (
                            entry,
                          ): entry is [
                            string,
                            NonNullable<(typeof entry)[1]>,
                          ] => Boolean(entry[1]),
                        ),
                    )
              }
              selectedId={selected?.id}
              onSelect={setSelectedId}
              statuses={statuses}
            />
          )}
          {office.personas.length === 0 ? (
            <div className="office-empty">
              <div className="office-empty-avatar">
                <PersonaAvatar avatar="robot" color="amber" />
              </div>
              <div className="office-eyebrow">A desk is waiting</div>
              <h2>Your first teammate starts here.</h2>
              <p>
                Choose a responsibility, assign installed agents, and decide
                when the work should run.
              </p>
              <Button variant="secondary" onClick={() => setEditing("new")}>
                Add your first teammate
              </Button>
              <ol className="team-empty-steps">
                <li>Choose a role</li>
                <li>Prepare its workspace</li>
                <li>Review its schedule</li>
              </ol>
            </div>
          ) : view === "list" ? (
            <div className="office-persona-list">
              {office.personas.map((p) => {
                const m = office.missions.find((m) => m.personaId === p.id);
                const label = statuses[p.id];
                const current = state.runs.find(
                  (r) => m?.runIds.includes(r.id) && isActive(r),
                );
                return (
                  <button
                    key={p.id}
                    className="office-persona-row"
                    aria-pressed={selected?.id === p.id}
                    aria-label={`${p.name}, ${label}`}
                    onClick={() => setSelectedId(p.id)}
                  >
                    <PersonaAvatar avatar={p.avatar} color={p.color} />
                    <span className="office-persona-copy">
                      <span className="office-persona-line"><strong>{p.name}</strong><span><StatusDot tone={officeStatusTone(label)} className={label === "Working" ? "calm-status-pulse" : ""} />{label}</span></span>
                      <span>{current ? (state.installedAgents.find((agent) => agent.slug === current.agentSlug)?.name ?? current.agentSlug) : p.responsibility}</span>
                    </span>
                    <span className="office-persona-tenant">{state.tenants.find((tenant) => tenant.id === p.tenantId)?.displayName ?? "Tenant disconnected"}</span>
                  </button>
                );
              })}
            </div>
          ) : null}
          <footer className="office-room-footer">
            <span>
              {view === "list"
                ? "Select a teammate to inspect its assignment."
                : "Desks: working · Lounge & games: idle"}
            </span>
          </footer>
        </section>
        <aside
          className="office-panel"
          aria-label="Assignment details"
          hidden={presentation || (focusedOffice && !showDetails)}
        >
          {selected ? (
            <>
              <div className="office-persona-heading">
                <PersonaAvatar
                  avatar={selected.avatar}
                  color={selected.color}
                />
                <div>
                  <h2>{selected.name}</h2>
                  <span className="office-persona-role">Teammate</span>
                </div>
              </div>
              <p className="office-responsibility">{selected.responsibility}</p>
              {!mission && (
                <div className="team-first-result">
                  <strong>Your first result starts with an assignment.</strong>
                  <p>
                    {selected.nextRunAt
                      ? `Scheduled for ${date(selected.nextRunAt)}. You can also run it now.`
                      : "Run when ready. Completed work will link to its evidence below."}
                  </p>
                </div>
              )}
              <dl className="office-facts">
                <div>
                  <dt>Status</dt>
                  <dd className="office-fact-status"><StatusDot tone={officeStatusTone(statuses[selected.id])} />{statuses[selected.id]}</dd>
                </div>
                <div>
                  <dt>Tenant</dt>
                  <dd className="office-fact-tenant">
                    {selectedTenant ? <TenantTile tenantId={selectedTenant.id} displayName={selectedTenant.displayName} size="sm" /> : null}
                    {selectedTenant?.displayName ?? "Disconnected"}
                  </dd>
                </div>
                <div>
                  <dt>Provider</dt>
                  <dd className="office-fact-provider">
                    {selectedProvider?.isLocal ? <IconLock size={12} /> : <IconCloud size={12} />}
                    {selectedProvider?.name ?? selected.providerId} · {selectedProvider?.id === "machines" ? pairedInferenceCopy(selectedProvider) : selectedProvider?.isLocal ? "Local, stays on this device" : "Hosted provider"}
                  </dd>
                </div>
                <div>
                  <dt>Model</dt>
                  <dd>{selected.model ? providerModelLabel(selectedProvider, selected.model) : "Provider default"}</dd>
                </div>
                <div>
                  <dt>Schedule</dt>
                  <dd>
                    {selected.nextRunAt
                      ? date(selected.nextRunAt)
                      : selected.enabled
                        ? selected.watch
                          ? "Watching local findings"
                          : "Manual only"
                        : "Paused"}
                  </dd>
                </div>
                <div>
                  <dt>Last completed</dt>
                  <dd>
                    {date(
                      selectedMissions.find((m) => m.status === "completed")
                        ?.finishedAt,
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Time budget</dt>
                  <dd>{selected.maxMinutes} minutes</dd>
                </div>
              </dl>
              <p className="office-footnote">
                {mission
                  ? `${mission.status.replaceAll("-", " ")} · ${Math.round((mission.executionMs ?? 0) / 1000)}s execution used`
                  : "No assignment has run yet."}
                {mission?.approvalExpiresAt
                  ? ` · Approval expires ${date(mission.approvalExpiresAt)}`
                  : ""}
                {selected.lastMissedAt
                  ? ` · One overdue check was coalesced after ${date(selected.lastMissedAt)}`
                  : ""}
              </p>
              <p className="office-footnote">
                {mission?.planningReason}{" "}
                {mission?.skippedAgentSlugs?.length
                  ? `Skipped: ${mission.skippedAgentSlugs.join(", ")}.`
                  : ""}
              </p>
              <p className="office-footnote">
                One team agent executes at a time.{" "}
                {mission?.status === "queued"
                  ? `Queue position ${
                      office.missions
                        .filter((m) => m.status === "queued")
                        .reverse()
                        .findIndex((m) => m.id === mission.id) + 1
                    }.`
                  : ""}
                {selected.calendar
                  ? ` ${selected.calendar.time} · ${selected.calendar.timeZone}.`
                  : ""}
                {selected.quietHours
                  ? ` Quiet hours ${selected.quietHours.start}:00 to ${selected.quietHours.end}:00 (${selected.quietHours.timeZone}).`
                  : ""}{" "}
                Missed checks run once after wake, outside quiet hours. Token
                usage is available in source runs; monetary cost is unavailable.
              </p>
              <div className="office-actions">
                <Button
                  variant="secondary"
                  disabled={
                    busy ||
                    !selected.enabled ||
                    [
                      "queued",
                      "running",
                      "executing",
                      "awaiting-review",
                    ].includes(mission?.status ?? "")
                  }
                  onClick={() =>
                    void act(() => api!.startOfficePersona!(selected.id))
                  }
                >
                  {mission ? "Run assignment" : "Run first assignment"}
                </Button>
                <Button
                  disabled={
                    busy ||
                    [
                      "queued",
                      "running",
                      "executing",
                      "awaiting-review",
                    ].includes(mission?.status ?? "")
                  }
                  onClick={() => setEditing(selected)}
                >
                  Edit
                </Button>
                <Button
                  disabled={
                    busy || (!selected.enabled && mission?.status !== "running")
                  }
                  onClick={() =>
                    void act(() => api!.stopOfficePersona!(selected.id))
                  }
                >
                  Stop & pause
                </Button>
              </div>
              {selected.lastError && (
                <p className="office-error" role="alert">
                  {selected.lastError}
                </p>
              )}
              <h3>
                Work order <span>{selected.agentSlugs.length} steps</span>
              </h3>
              <ol className="office-work-order">
                {selected.agentSlugs.map((slug, i) => {
                  const run = state.runs.find(
                    (r) =>
                      mission?.runIds.includes(r.id) && r.agentSlug === slug,
                  );
                  const agent = state.installedAgents.find(
                    (a) => a.slug === slug,
                  );
                  return (
                    <li key={slug}>
                      <span className="office-step-number">{i + 1}</span>
                      <div>
                        <strong>{agent?.name ?? slug}</strong>
                        <small>
                          {run?.status.replaceAll("-", " ") ??
                            (mission?.skippedAgentSlugs?.includes(slug)
                              ? "Skipped by assignment plan"
                              : "Not started")}
                          {run?.status === "planned" ? " · Dry run: not applied" : agent?.mode === "write"
                            ? " · Approval required"
                            : ""}
                        </small>
                        {run && (
                          <Link to={`/runs/${run.id}`}>
                            {run.status === "awaiting-confirmation"
                              ? "Review proposed changes →"
                              : "View evidence →"}
                          </Link>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
              <p className="office-footnote">
                Selected agents run in assignment-plan order. Each next step waits
                for success and any required approval. Configure each agent
                on its page.
              </p>
              <Button
                size="sm"
                variant="ghost"
                disabled={
                  busy ||
                  [
                    "queued",
                    "running",
                    "executing",
                    "awaiting-review",
                  ].includes(mission?.status ?? "")
                }
                onClick={() => setRemoveId(selected.id)}
              >
                Remove teammate
              </Button>
            </>
          ) : (
            <div className="office-panel-empty">
              <div className="office-eyebrow">How it works</div>
              <h2>A small team. Clear responsibilities.</h2>
              <ol>
                <li>Choose a role for your first teammate.</li>
                <li>Choose its tenant and provider.</li>
                <li>Assign up to eight installed agents.</li>
                <li>Run once or set a recurring schedule.</li>
              </ol>
              <p>
                A Chief of Staff can coordinate an ordered set of checks. Every
                result remains linked to its source run.
              </p>
            </div>
          )}
        </aside>
      </div>
      {selected && !fullscreen.active && (!expanded || showDetails) && (
        <PersonaConversation
          key={selected.id}
          persona={selected}
          state={state}
          act={act}
          busy={busy}
        />
      )}
      <section className="office-briefing" aria-label="Team briefing">
        <div className="office-briefing-title">
          <div>
            <div className="office-eyebrow">The work, with evidence</div>
            <h2>Assignment history</h2>
          </div>
          <label className="team-search">
            Search assignments
            <input
              value={historyQuery}
              onChange={(e) => setHistoryQuery(e.target.value)}
              placeholder="Teammate, status, or task…"
            />
          </label>
        </div>
        {office.missions.length === 0 ? (
          <p className="office-briefing-empty">
            Completed work, failed checks, and approval requests will appear
            here after your first assignment.
          </p>
        ) : (
          <div className="office-briefing-grid">
            {office.missions
              .filter((m) =>
                `${m.personaName} ${m.status} ${m.agentSlugs.join(" ")}`
                  .toLowerCase()
                  .includes(historyQuery.toLowerCase()),
              )
              .map((m) => (
                <article key={m.id} className="office-briefing-entry">
                  <div>
                    <strong>{m.personaName}</strong>
                    <span>{m.status}</span>
                  </div>
                  <small>
                    {state.tenants.find((t) => t.id === m.tenantId)
                      ?.displayName ?? "Disconnected tenant"}{" "}
                    · {date(m.startedAt)}
                  </small>
                  {m.error && <p className="office-error">{m.error}</p>}
                  {m.runIds.map((id) => {
                    const r = state.runs.find((r) => r.id === id);
                    return r ? (
                      <div className="office-evidence" key={id}>
                        <Link to={`/runs/${id}`}>
                          {state.installedAgents.find(
                            (a) => a.slug === r.agentSlug,
                          )?.name ?? r.agentSlug}{" "}
                          →
                        </Link>
                        <span>
                          {r.status.replaceAll("-", " ")}
                          {r.changeState ? ` · ${r.changeState} findings` : ""}
                        </span>
                        <p>
                          {r.error ??
                            r.summary ??
                            (isActive(r)
                              ? "Work is in progress. Open the run for live steps."
                              : "Open the run to inspect its output.")}
                        </p>
                      </div>
                    ) : (
                      <p key={id}>Run removed by history retention.</p>
                    );
                  })}
                  {m.runIds.length === 0 && (
                    <p>
                      {[
                        "queued",
                        "running",
                        "executing",
                        "awaiting-review",
                      ].includes(m.status)
                        ? "Waiting for an available execution slot."
                        : "No agent runs were started."}
                    </p>
                  )}
                </article>
              ))}
          </div>
        )}
      </section>
      <p className="office-availability">
        Schedules require this computer and a signed-in user session.{" "}
        <Link to="/settings/general">Check background scheduler settings</Link>.
        Hosted providers receive the assigned tenant context. Writes always wait
        for approval.
      </p>
      {editing && (
        <PersonaEditor
          persona={editing === "new" ? undefined : editing}
          state={state}
          busy={busy}
          error={error}
          onClose={() => {
            if (!busy) {
              setEditing(undefined);
              setError("");
              setParams(
                (previous) => {
                  const next = new URLSearchParams(previous);
                  next.delete("add");
                  return next;
                },
                { replace: true },
              );
            }
          }}
          onSave={async (input) => {
            let savedId = input.id;
            if (
              await act(async () => {
                const result = await api!.saveOfficePersona!(input);
                savedId ??= result.personas.find(
                  (p) =>
                    !office.personas.some((previous) => previous.id === p.id),
                )?.id;
              })
            ) {
              setParams(
                (previous) => {
                  const next = new URLSearchParams(previous);
                  next.delete("add");
                  if (savedId) next.set("persona", savedId);
                  return next;
                },
                { replace: true },
              );
              setShowDetails(true);
              setEditing(undefined);
            }
          }}
        />
      )}
      <Modal
        open={Boolean(removeId)}
        onClose={() => {
          if (!busy) setRemoveId(undefined);
        }}
        ariaLabel="Remove teammate"
      >
        <ModalHeader
          title="Remove this teammate?"
          onClose={() => {
            if (!busy) setRemoveId(undefined);
          }}
        />
        <div className="office-modal-content">
          <p>
            This removes its assignment and Team briefings. Agent run history
            remains available in Runs.
          </p>
          <div className="office-actions">
            <Button disabled={busy} onClick={() => setRemoveId(undefined)}>
              Keep teammate
            </Button>
            <Button
              variant="danger"
              disabled={busy}
              onClick={() =>
                void (async () => {
                  if (await act(() => api!.deleteOfficePersona!(removeId!)))
                    setRemoveId(undefined);
                })()
              }
            >
              Remove teammate
            </Button>
          </div>
        </div>
      </Modal>
    </div>
    </div>
    </>
  );
}

function officeStatusTone(label: string): StatusDotTone {
  if (label === "Working") return "info";
  if (label === "Needs approval" || label === "Needs attention") return "warning";
  if (label === "Paused") return "neutral";
  return "success";
}

function FullScreenIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5" />
    </svg>
  );
}
