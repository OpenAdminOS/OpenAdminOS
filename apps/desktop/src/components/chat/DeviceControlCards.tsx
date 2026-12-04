import { useEffect, useRef, useState, type ReactNode } from "react";

import { ipcErrorMessage } from "../../shared/ipc-error";
import type { DeviceControlApproval, DeviceControlClickConfirmation } from "../../shared/openAdminOS";
import { useDeviceControlList } from "../use-device-control-list";
import { Button } from "../Button";
import { IconCheck, IconShield } from "../icons";
import { PropertyChip, PropertyPanel } from "../PropertyPanel";

const REOPEN = "Ask Chat to open the portal again.";

export function deviceControlMode(mode: "read" | "write") {
  return mode === "read" ? "Read only" : "Read and write";
}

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
  const [failed, setFailed] = useState<{ id: string; message: string } | null>(null);
  const [expired, setExpired] = useState(false);
  const region = useRef<HTMLDivElement>(null);
  const pendingApprovals = approvals.items.filter((item): item is PortalApproval => item.surface === "portal" && item.conversationId === conversationId);
  const pendingClicks = clicks.items.filter((item) => item.session.conversationId === conversationId);
  const lastApproval = useRef<DeviceControlApproval | undefined>(undefined);
  const lastId = pendingClicks.at(-1)?.id ?? pendingApprovals.at(-1)?.id;

  useEffect(() => {
    const previous = lastApproval.current;
    const next = approvals.items.filter((item) => item.surface === "portal" && item.conversationId === conversationId).at(-1);
    if (next) setExpired(false);
    else if (previous && Date.parse(previous.expiresAt) <= Date.now()) setExpired(true);
    lastApproval.current = next;
  }, [approvals.items, conversationId]);

  useEffect(() => {
    if (lastId) region.current?.scrollIntoView?.({ block: "end" });
  }, [lastId]);

  function failedDecision(id: string, message: string | null) {
    setExpired(false);
    setFailed(message === null ? null : { id, message });
  }

  if (!lastId && !failed && !expired && !approvals.error && !clicks.error) return null;
  const activeFailure = failed && !pendingApprovals.some(({ id }) => id === failed.id) && !pendingClicks.some(({ id }) => id === failed.id);
  return (
    <div ref={region} className="mt-4 grid gap-2">
      {pendingApprovals.map((approval) => <ApprovalCard key={approval.id} approval={approval} onError={failedDecision} />)}
      {pendingClicks.map((click) => <ClickCard key={click.id} click={click} onError={failedDecision} />)}
      {activeFailure || expired ? <ReviewError message={(activeFailure ? failed?.message : undefined) ?? "The Allow request expired after two minutes."} onDismiss={() => { setExpired(false); setFailed(null); }} /> : null}
      {[approvals, clicks].map((list, index) => list.error ? (
        <div key={index} role="alert" className="flex items-center justify-between gap-2 rounded-lg bg-[var(--color-danger-soft)] px-3 py-2 text-xs text-[var(--color-danger)]">
          <span className="text-pretty">{list.error}</span>
          <Button size="sm" variant="secondary" className="text-xs!" onClick={list.reload}>Retry</Button>
        </div>
      ) : null)}
    </div>
  );
}

function ReviewError({ message, onDismiss }: { message: string; onDismiss?: () => void }) {
  return (
    <div role="alert" className="flex items-center justify-between gap-2 rounded-lg bg-[var(--color-danger-soft)] px-3 py-2 text-xs text-[var(--color-danger)]">
      <span className="text-pretty">{message.includes(REOPEN) ? message : `${message} ${REOPEN}`}</span>
      {onDismiss ? <Button size="sm" variant="ghost" className="text-xs!" onClick={onDismiss}>Dismiss</Button> : null}
    </div>
  );
}

type ReportError = (id: string, message: string | null) => void;

type PortalApproval = Extract<DeviceControlApproval, { surface: "portal" }>;

function ApprovalCard({ approval, onError }: { approval: PortalApproval; onError: ReportError }) {
  const destination = approval.provider.destination ?? approval.provider.name;
  const hosted = approval.provider.kind === "hosted";
  const expiry = Date.parse(approval.expiresAt);
  const [seconds, setSeconds] = useState(() => Math.max(0, Math.ceil((expiry - Date.now()) / 1000)));
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds(Math.max(0, Math.ceil((expiry - Date.now()) / 1000))), 1000);
    return () => window.clearInterval(timer);
  }, [expiry]);

  const countdown = seconds > 0
    ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} left`
    : "Expired";
  return (
    <ReviewCard
      title={`${approval.mcp.name} wants to use ${approval.portal.name}`}
      meta="Portal session request"
      description="Allow Chat to use this portal in a managed browser for this session."
      accept="Allow"
      reject="Deny"
      disabled={seconds === 0}
      onDecide={(allowed) => window.openAdminOS?.decideDeviceControlApproval?.(approval.id, allowed ? "allow" : "deny")}
      onError={(message) => onError(approval.id, message)}
    >
      <PropertyPanel rows={[
        ["Portal", <PropertyChip>{approval.portal.name}</PropertyChip>],
        ["Mode", <PropertyChip>{deviceControlMode(approval.mode)}</PropertyChip>],
        ["Organization", <PropertyChip>{approval.organization.name}</PropertyChip>],
        ["Model", <><PropertyChip>{approval.provider.name}</PropertyChip><span>{hosted ? destination : "On this device"}</span></>],
        ["Expires", <span className="tabular-nums">{countdown}</span>],
      ]} />
      {hosted ? <p className="text-pretty text-xs text-[var(--color-text-muted)]">Page text goes to {destination} after redaction.</p> : null}
      {seconds === 0 ? <ReviewError message="The Allow request expired after two minutes." /> : null}
    </ReviewCard>
  );
}

const actionLabel = { portal_click: "Click", portal_submit: "Submit", portal_navigate: "Navigate" };

function ClickCard({ click, onError }: { click: DeviceControlClickConfirmation; onError: ReportError }) {
  const page = URL.canParse(click.url) ? new URL(click.url) : null;
  return (
    <ReviewCard
      title={`Confirm: ${click.name}`}
      meta={`${click.session.mcp.name} · Destructive click`}
      description="Confirm to send this input to the portal. Any held write still waits for review in Runs."
      accept="Confirm"
      reject="Cancel"
      onDecide={(confirmed) => window.openAdminOS?.decideDeviceControlClickConfirmation?.(click.id, confirmed ? "confirm" : "cancel")}
      onError={(message) => onError(click.id, message)}
    >
      <PropertyPanel rows={[
        ["Portal", <PropertyChip>{click.portal.name}</PropertyChip>],
        ["Page", <code className="font-mono">{page?.host ? `${page.host}${page.pathname}` : click.url.split(/[?#]/, 1)[0]}</code>],
        ["Element", <><PropertyChip>{click.role}</PropertyChip><span>{click.name}</span></>],
        ["Action", <PropertyChip>{actionLabel[click.verb]}</PropertyChip>],
      ]} />
    </ReviewCard>
  );
}

function ReviewCard({ title, meta, description, accept, reject, disabled, onDecide, onError, children }: {
  title: string;
  meta: string;
  description: string;
  accept: string;
  reject: string;
  disabled?: boolean;
  onDecide: (accepted: boolean) => Promise<void> | undefined;
  onError: (message: string | null) => void;
  children: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  async function decide(accepted: boolean) {
    setBusy(true);
    setFailure(null);
    onError(null);
    try {
      const pending = onDecide(accepted);
      if (!pending) throw new Error("Update OpenAdminOS to respond to portal requests.");
      await pending;
    } catch (caught) {
      const message = ipcErrorMessage(caught);
      setFailure(message);
      onError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label={title} className="grid gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
      <div className="flex flex-wrap-reverse items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-balance break-words text-xs font-medium">{title}</h2>
          <p className="mt-0.5 text-pretty text-[11px] leading-4 text-[var(--color-text-muted)]">{meta}</p>
        </div>
        <div className="ml-auto flex shrink-0 gap-1.5">
          <Button size="sm" variant="secondary" className="text-xs! max-sm:px-2!" disabled={busy || disabled} onClick={() => void decide(false)}>{reject}</Button>
          <Button size="sm" variant="primary" className="text-xs! max-sm:px-2!" leadingIcon={<IconCheck size={13} />} disabled={busy || disabled} onClick={() => void decide(true)}>{accept}</Button>
        </div>
      </div>
      <p className="text-pretty text-xs text-[var(--color-text-soft)]">{description}</p>
      {children}
      {failure ? <ReviewError message={failure} /> : null}
    </section>
  );
}
