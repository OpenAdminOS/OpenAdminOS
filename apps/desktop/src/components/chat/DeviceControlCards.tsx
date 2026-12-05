import type { DeviceControlPermission, DeviceControlPermissionNotice } from "@openadminos/agent-sdk";
import { useEffect, useRef, useState } from "react";

import { ipcErrorMessage } from "../../shared/ipc-error";
import { useDeviceControlList } from "../use-device-control-list";
import { Button } from "../Button";
import { IconShield } from "../icons";
import { PropertyChip, PropertyPanel } from "../PropertyPanel";

import {
  ActionCard, ApprovalCard, CaptureConsentCard, ClickCard, ReviewError,
  ACTION_EXPIRED, ALLOW_EXPIRED, CAPTURE_EXPIRED, DESKTOP_ALLOW_EXPIRED, RETRY_DESKTOP,
} from "../DeviceControlDecisionCards";

export function DeviceControlIntro() {
  const [seen, setSeen] = useState<boolean>();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const api = window.openAdminOS;

  useEffect(() => {
    let active = true;
    void api?.getDeviceControlIntroSeen?.().then((value) => {
      if (active) {
        setSeen(value);
        setError(null);
      }
    }, (caught: unknown) => {
      if (active) setError(ipcErrorMessage(caught));
    });
    return () => { active = false; };
  }, [api, retry]);

  if (seen === true || (seen === undefined && error === null)) return null;

  async function dismiss() {
    setBusy(true);
    setError(null);
    try {
      const pending = api?.setDeviceControlIntroSeen?.();
      if (!pending) throw new Error("Update OpenAdminOS to save this acknowledgement.");
      await pending;
      setSeen(true);
    } catch (caught) {
      setError(ipcErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Portal tools in Chat" className="mb-3 flex items-start justify-between gap-3 rounded-[10px] bg-[var(--color-info-soft)] px-3 py-2.5 text-xs ring-1 ring-[var(--color-info)]/25">
      <IconShield size={15} className="mt-0.5 shrink-0 text-[var(--color-text-muted)]" />
      <div className="min-w-0 flex-1">
        <h2 className="text-balance font-medium">Portal tools in Chat</h2>
        {seen === false ? (
          <p className="mt-1 text-pretty text-[var(--color-text-soft)]">
            Chat can use approved Microsoft admin portals in a managed browser. Select Allow for each session. Writes wait in Runs for your typed confirmation. Press {api?.platform === "macos" ? "Cmd+Option+Shift+X" : "Ctrl+Alt+Shift+X"} to stop the session.
          </p>
        ) : null}
        {error ? <p role="alert" className="mt-1 text-pretty text-[var(--color-danger)]">{error} Try again.</p> : null}
      </div>
      {seen === undefined ? (
        <Button size="sm" variant="secondary" className="text-xs!" onClick={() => setRetry((count) => count + 1)}>Retry</Button>
      ) : (
        <Button size="sm" variant="secondary" className="text-xs!" disabled={busy} onClick={() => void dismiss()}>Got it</Button>
      )}
    </section>
  );
}

export function DeviceControlReviews({ conversationId }: { conversationId: string }) {
  const api = window.openAdminOS;
  const approvals = useDeviceControlList(api?.listDeviceControlApprovals);
  const clicks = useDeviceControlList(api?.listDeviceControlClickConfirmations);
  const actions = useDeviceControlList(api?.listDeviceControlActionConfirmations);
  const captures = useDeviceControlList(api?.listDeviceControlCaptureConsents);
  const permissions = useDeviceControlList(api?.listDeviceControlPermissionNotices);
  const [failed, setFailed] = useState<{ id: string; message: string; recovery?: string } | null>(null);
  const [expired, setExpired] = useState<{ message: string; recovery?: string } | null>(null);
  const region = useRef<HTMLDivElement>(null);
  const pendingApprovals = approvals.items.filter((item) => item.conversationId === conversationId);
  const pendingClicks = clicks.items.filter((item) => item.session.conversationId === conversationId);
  const pendingActions = actions.items.filter((item) => item.conversationId === conversationId);
  const permissionNotices = permissions.items.filter((item) => item.conversationId === conversationId);
  const pendingCaptures = captures.items.filter((item) => item.conversationId === conversationId);
  const lastReview = useRef<{ expiresAt: string; kind: "portal" | "desktop" | "action" | "capture" } | undefined>(undefined);
  const latestReview = pendingCaptures.at(-1) ?? pendingActions.at(-1) ?? pendingApprovals.at(-1);
  const latestId = latestReview?.id;
  const latestExpiry = latestReview?.expiresAt;
  const latestKind = latestReview && ("verb" in latestReview ? "action" : "mode" in latestReview ? latestReview.surface : "capture");
  const lastId = pendingCaptures.at(-1)?.id ?? pendingActions.at(-1)?.id ?? pendingClicks.at(-1)?.id
    ?? latestReview?.id ?? permissionNotices.at(-1)?.id;

  useEffect(() => {
    const previous = lastReview.current;
    if (latestId) setExpired(null);
    else if (previous && Date.parse(previous.expiresAt) <= Date.now()) {
      setExpired(previous.kind === "capture" ? { message: CAPTURE_EXPIRED, recovery: RETRY_DESKTOP }
        : previous.kind === "action" ? { message: ACTION_EXPIRED, recovery: RETRY_DESKTOP }
        : previous.kind === "desktop" ? { message: DESKTOP_ALLOW_EXPIRED, recovery: RETRY_DESKTOP }
        : { message: ALLOW_EXPIRED });
    }
    lastReview.current = latestExpiry && latestKind ? { expiresAt: latestExpiry, kind: latestKind } : undefined;
  }, [latestId, latestExpiry, latestKind]);

  useEffect(() => {
    if (lastId) region.current?.scrollIntoView?.({ block: "end" });
  }, [lastId]);

  function failedDecision(id: string, message: string | null, recovery?: string) {
    setExpired(null);
    setFailed(message === null ? null : { id, message, recovery });
  }

  if (!lastId && !failed && !expired && !approvals.error && !clicks.error && !actions.error && !captures.error && !permissions.error) return null;
  const activeFailure = failed && ![...pendingApprovals, ...pendingClicks, ...pendingActions, ...pendingCaptures].some(({ id }) => id === failed.id)
    ? failed : null;
  const notice = activeFailure ?? expired;
  return (
    <div ref={region} className={pendingActions.length || pendingCaptures.length ? "mt-4 grid scroll-mb-8 gap-2" : "mt-4 grid gap-2"}>
      {pendingApprovals.map((approval) => <ApprovalCard key={approval.id} approval={approval} onError={failedDecision} />)}
      {pendingClicks.map((click) => <ClickCard key={click.id} click={click} onError={failedDecision} />)}
      {pendingActions.map((action) => <ActionCard key={action.id} action={action} onError={failedDecision} />)}
      {pendingCaptures.map((capture) => <CaptureConsentCard key={capture.id} capture={capture} onError={failedDecision} />)}
      {permissionNotices.map((notice) => <PermissionCard key={notice.id} notice={notice} />)}
      {notice ? <ReviewError {...notice} onDismiss={() => { setExpired(null); setFailed(null); }} /> : null}
      {[approvals, clicks, actions, captures, permissions].map((list, index) => list.error ? (
        <div key={index} role="alert" className="flex items-center justify-between gap-2 rounded-lg bg-[var(--color-danger-soft)] px-3 py-2 text-xs text-[var(--color-danger)]">
          <span className="text-pretty">{list.error}</span>
          <Button size="sm" variant="secondary" className="text-xs!" onClick={list.reload}>Retry</Button>
        </div>
      ) : null)}
    </div>
  );
}

export function PermissionCard({ notice }: { notice: DeviceControlPermissionNotice }) {
  const title = "macOS MCP needs permission to control this Mac";
  const api = window.openAdminOS;
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const rows = [
    { permission: "accessibility", label: "Accessibility", granted: notice.permissions.accessibility === "granted" },
    { permission: "screen-recording", label: "Screen Recording", granted: notice.permissions.screenRecording === "granted" },
  ] satisfies { permission: DeviceControlPermission; label: string; granted: boolean }[];

  async function run(permission?: DeviceControlPermission) {
    setBusy(true);
    setFailure(null);
    try {
      const pending = permission ? api?.openDeviceControlPermissionSettings?.(permission) : api?.recheckDeviceControlPermissions?.(notice.id);
      if (!pending) throw new Error("Update OpenAdminOS to manage these permission settings from Chat.");
      await pending;
    } catch (caught) {
      setFailure(ipcErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label={title} data-device-control-permissions="" className="grid min-w-0 gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
      <div>
        <h2 className="text-balance break-words text-xs font-medium">{title}</h2>
        <p className="mt-0.5 text-pretty text-[11px] leading-4 text-[var(--color-text-muted)]">macOS MCP · System Settings</p>
      </div>
      <PropertyPanel rows={rows.map(({ label, granted }) => [label, <PropertyChip>{granted ? "On" : "Off"}</PropertyChip>])} />
      <p className="text-pretty text-xs text-[var(--color-text-muted)]">macOS asks for these once for OpenAdminOS. Turn them on in System Settings, then check again.</p>
      <div className="flex flex-wrap gap-1.5">
        {rows.filter(({ granted }) => !granted).map(({ permission, label }) => (
          <Button key={permission} size="sm" variant="secondary" className="text-xs!" disabled={busy} onClick={() => void run(permission)}>Open {label} settings</Button>
        ))}
        <Button size="sm" variant="primary" className="text-xs!" disabled={busy} onClick={() => void run()}>Check again</Button>
      </div>
      {failure ? <div role="alert" className="rounded-lg bg-[var(--color-danger-soft)] px-3 py-2 text-pretty text-xs text-[var(--color-danger)]">{failure}</div> : null}
    </section>
  );
}
