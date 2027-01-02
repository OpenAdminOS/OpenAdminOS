import { useState } from "react";
import { useNavigate } from "react-router";
import type { DeviceCheckReview, IntuneChatMessage, RunRecord } from "@openadminos/agent-sdk";
import { ipcErrorMessage } from "../shared/ipc-error";
import { useAppState } from "../state";
import { Button, Drawer } from "./ui";

export function SaveAsSkill({ message }: { message: IntuneChatMessage }) {
  const { refresh } = useAppState();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [exclude, setExclude] = useState(false);
  const [review, setReview] = useState<DeviceCheckReview>();
  const [error, setError] = useState("");
  const request = (excludeKioskCategory: boolean) => ({
    messageId: message.id, conversationId: message.conversationId, excludeKioskCategory,
  });
  async function attempt(action: () => Promise<void>) {
    setError("");
    setBusy(true);
    try { await action(); } catch (reason) { setError(ipcErrorMessage(reason)); }
    finally { setBusy(false); }
  }
  function preview(value: boolean) {
    setOpen(true);
    setSaved(false);
    if (!open) setReview(undefined);
    void attempt(async () => {
      const updated = await window.openAdminOS!.reviewDeviceCheck(request(value));
      setReview(updated);
      setExclude(value);
    });
  }
  function openAgent(slug: string) {
    void attempt(async () => {
      await refresh();
      navigate("/agents/" + encodeURIComponent(slug));
    });
  }
  return <>
    <Button size="sm" variant="secondary" disabled={busy} onClick={() => preview(false)}>Save as skill</Button>
    <Drawer open={open} title="Review read-only skill" onClose={() => setOpen(false)}>
      <div className="space-y-4 p-5 text-sm text-[var(--color-text-soft)]">
        {error && <p role="alert">{error}</p>}
        {busy && <p role="status">Checking the local draft…</p>}
        {saved && review ? <>
          <p role="status">Saved on this device. Review the agent to install it. No run or schedule was created.</p>
          <Button disabled={busy} onClick={() => openAgent(review.slug)}>Review saved agent</Button>
        </> : review && <>
          {review.match && <div className="space-y-2 rounded-lg border border-[var(--color-border)] p-3">
            <p>{review.match.exact ? (review.match.installed ? "Already installed" : "Already saved") : "Related installed agent"} · {review.match.name}</p>
            {!review.match.exact && <p>Check its filters before using it. They differ from this draft.</p>}
            <Button size="sm" disabled={busy} variant="secondary" onClick={() => openAgent(review.match!.slug)}>Review existing agent</Button>
          </div>}
          <h3 className="font-medium text-[var(--color-text)]">{review.name}</h3>
          <p>Source · {review.organization} · Read only</p>
          <ol className="list-decimal space-y-1 pl-5">{review.steps.map(step => <li key={step}>{step}</li>)}</ol>
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-1" checked={exclude} disabled={busy} onChange={event => preview(event.target.checked)} />
            Exclude devices in the Intune category “Kiosk” (case insensitive). Devices without a category remain included.
          </label>
          <p className="break-all font-mono text-xs">{review.scope}</p>
          <p>The draft saves only these steps and filters. Each run uses the active organization and requires current read access.</p>
          {!review.match?.exact && <Button disabled={busy} onClick={() => void attempt(async () => {
            await window.openAdminOS!.saveDeviceCheck(request(exclude), review.fingerprint);
            setSaved(true);
          })}>Save read-only draft</Button>}
        </>}
      </div>
    </Drawer>
  </>;
}

export function ScheduleSuggestion({ run }: { run: RunRecord }) {
  const { state, refresh } = useAppState();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  if (state.activeTenantId !== run.tenantId || !state.scheduleSuggestionRunIds?.includes(run.id)) return null;
  return <div className="flex flex-wrap items-center gap-2 text-sm">
    <span>You’ve repeated this check with the same settings.</span>
    <Button size="sm" variant="secondary" onClick={() => navigate("/agents/" + encodeURIComponent(run.agentSlug) + "?action=schedule")}>Review schedule</Button>
    <Button size="sm" variant="ghost" disabled={busy} onClick={async () => {
      setBusy(true);
      try { await window.openAdminOS!.dismissScheduleSuggestion(run.id); await refresh(); }
      catch (reason) { setError(ipcErrorMessage(reason)); }
      finally { setBusy(false); }
    }}>Dismiss suggestion</Button>
    {error && <span role="alert">{error}</span>}
  </div>;
}
