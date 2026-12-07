import type { DeviceControlPermission, DeviceControlPermissionNotice } from "@openadminos/agent-sdk";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { ipcErrorMessage } from "../../shared/ipc-error";
import type { DeviceControlActionConfirmation, DeviceControlApproval, DeviceControlClickConfirmation, DeviceControlCaptureConsent } from "../../shared/openAdminOS";
import { useDeviceControlList } from "../use-device-control-list";
import { Button } from "../Button";
import { Modal, ModalHeader } from "../Modal";
import { IconCheck, IconShield } from "../icons";
import { PropertyChip, PropertyPanel } from "../PropertyPanel";

const REOPEN = "Ask Chat to open the portal again.";
const RETRY_DESKTOP = "Ask Chat to try again.";
const ALLOW_EXPIRED = "The Allow request expired after two minutes.";
const DESKTOP_ALLOW_EXPIRED = "This Allow request has expired.";
const ACTION_EXPIRED = "The confirmation expired.";
const CAPTURE_EXPIRED = "The capture request expired.";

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

function ReviewError({ message, recovery = REOPEN, onDismiss }: { message: string; recovery?: string; onDismiss?: () => void }) {
  return (
    <div role="alert" className="flex items-center justify-between gap-2 rounded-lg bg-[var(--color-danger-soft)] px-3 py-2 text-xs text-[var(--color-danger)]">
      <span className="text-pretty">{message.includes(recovery) ? message : `${message} ${recovery}`}</span>
      {onDismiss ? <Button size="sm" variant="ghost" className="text-xs!" onClick={onDismiss}>Dismiss</Button> : null}
    </div>
  );
}

type ReportError = (id: string, message: string | null, recovery?: string) => void;

function useReviewCountdown(expiresAt: string) {
  const expiry = Date.parse(expiresAt);
  const [seconds, setSeconds] = useState(() => Math.max(0, Math.ceil((expiry - Date.now()) / 1000)));
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds(Math.max(0, Math.ceil((expiry - Date.now()) / 1000))), 1000);
    return () => window.clearInterval(timer);
  }, [expiry]);

  return {
    expired: seconds === 0,
    label: seconds > 0 ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} left` : "Expired",
  };
}

function appProperty(app: { name: string; image: string }) {
  return <><PropertyChip>{app.name}</PropertyChip>{app.image ? <PropertyChip><code className="font-mono">{app.image}</code></PropertyChip> : null}</>;
}

export function ApprovalCard({ approval, onError }: { approval: DeviceControlApproval; onError: ReportError }) {
  const desktop = approval.surface === "desktop";
  const destination = approval.provider.destination ?? approval.provider.name;
  const hosted = approval.provider.kind === "hosted";
  const countdown = useReviewCountdown(approval.expiresAt);
  const gateway = approval.origin.kind === "gateway";
  const recovery = gateway ? "Ask the client to try again." : desktop ? RETRY_DESKTOP : undefined;
  return (
    <ReviewCard
      desktopKind={desktop ? "allow" : undefined}
      title={`${approval.mcp.name} wants to use ${desktop ? approval.target.name : approval.portal.name}`}
      meta={desktop ? "Desktop session request" : "Portal session request"}
      description={desktop ? undefined : gateway ? "Allow this paired client to use this portal in a managed browser for this session." : "Allow Chat to use this portal in a managed browser for this session."}
      accept="Allow"
      reject="Deny"
      disabled={countdown.expired}
      recovery={recovery}
      onDecide={(allowed) => window.openAdminOS?.decideDeviceControlApproval?.(approval.id, allowed ? "allow" : "deny")}
      onError={(message) => onError(approval.id, message, recovery)}
    >
      <PropertyPanel rows={[
        desktop ? ["App", appProperty(approval.target)] : ["Portal", <PropertyChip>{approval.portal.name}</PropertyChip>],
        ["Mode", <PropertyChip>{deviceControlMode(approval.mode)}</PropertyChip>],
        desktop ? ["Scope", <PropertyChip>This device</PropertyChip>] : ["Organization", <PropertyChip>{approval.organization.name}</PropertyChip>],
        gateway ? ["Destination", destination] : ["Model", <><PropertyChip>{approval.provider.name}</PropertyChip><span>{hosted ? destination : "On this device"}</span></>],
        ["Expires", <span className="tabular-nums">{countdown.label}</span>],
      ]} />
      {hosted ? <p className="text-pretty text-xs text-[var(--color-text-muted)]">{desktop ? "Window" : "Page"} text goes to {destination}{gateway ? " under the organization’s redaction settings." : " after redaction."}</p> : null}
      {countdown.expired ? <ReviewError message={desktop ? DESKTOP_ALLOW_EXPIRED : ALLOW_EXPIRED} recovery={recovery} /> : null}
    </ReviewCard>
  );
}

function centerCapture(image: HTMLImageElement, focus: { x: number; y: number }) {
  const { naturalWidth, naturalHeight, clientWidth, clientHeight } = image;
  if (!naturalWidth || !naturalHeight || !clientWidth || !clientHeight) return;
  const scale = Math.max(clientWidth / naturalWidth, clientHeight / naturalHeight);
  const position = (frame: number, content: number, center: number) =>
    Math.max(frame - content, Math.min(0, frame / 2 - content * center));
  image.style.objectPosition = `${position(clientWidth, naturalWidth * scale, focus.x)}px ${position(clientHeight, naturalHeight * scale, focus.y)}px`;
}

function CapturePreview({ screenshot, focus, app, inlineReview, onReady }: {
  screenshot: string;
  focus?: DeviceControlActionConfirmation["screenshotFocus"];
  inlineReview?: boolean;
  onReady?: (ready: boolean) => void;
  app: string;
}) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const preview = useRef<HTMLImageElement>(null);
  const alt = `${inlineReview ? "Window" : "Outlined"} capture of ${app}`;
  useEffect(() => {
    const image = preview.current;
    if (!image || !focus || !Number.isFinite(focus.x) || !Number.isFinite(focus.y)) return;
    const center = () => centerCapture(image, focus);
    image.addEventListener("load", center);
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(center);
    observer?.observe(image);
    center();
    return () => {
      image.removeEventListener("load", center);
      observer?.disconnect();
    };
  }, [failed, focus]);
  if (failed) return <ReviewError message="The window capture could not be displayed." recovery={RETRY_DESKTOP} />;
  return (
    <>
      <button type="button" aria-label={`Open full capture of ${app}`} onClick={() => setOpen(true)} className="w-full cursor-zoom-in overflow-hidden rounded-md border border-[var(--color-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)]">
        <img ref={preview} src={screenshot} alt={alt} onLoad={() => onReady?.(true)} onError={() => { setFailed(true); onReady?.(false); }} className={`block h-[220px] w-full max-sm:h-[160px] ${inlineReview ? "bg-[var(--color-bg-raised)] object-contain" : "object-cover object-top"}`} />
      </button>
      <Modal open={open} onClose={() => setOpen(false)} size="lg">
        <ModalHeader title={alt} onClose={() => setOpen(false)} />
        <div className="min-h-0 overflow-auto">
          <img src={screenshot} alt={alt} className="block max-w-none" />
        </div>
      </Modal>
    </>
  );
}

export function ActionCard({ action, onError }: { action: DeviceControlActionConfirmation; onError: ReportError }) {
  const [typed, setTyped] = useState("");
  const phraseId = useId();
  const recovery = action.origin.kind === "gateway" ? "Ask the client to try again." : RETRY_DESKTOP;
  const countdown = useReviewCountdown(action.expiresAt);
  const target = action.name || action.target.name;
  const title = {
    desktop_invoke: `Confirm: ${target}`,
    desktop_type: `Confirm typing in ${target}`,
    desktop_key: `Confirm key ${action.key}`,
    desktop_launch: `Confirm: open ${action.target.name}`,
    desktop_focus: `Confirm: bring ${action.target.name} forward`,
    desktop_scroll: `Confirm: ${target}`,
  }[action.verb];
  return (
    <ReviewCard
      desktopKind="action"
      title={title}
      meta={`${action.mcp?.name ?? "Windows MCP"} · Desktop action`}
      accept="Confirm"
      reject="Cancel"
      disabled={countdown.expired}
      acceptDisabled={action.requiresTypedPhrase && typed.trim() !== action.typedPhrase}
      recovery={recovery}
      onDecide={(confirmed) => {
        const api = window.openAdminOS;
        return confirmed && action.requiresTypedPhrase
          ? api?.decideDeviceControlActionConfirmation?.(action.id, "confirm", typed.trim())
          : api?.decideDeviceControlActionConfirmation?.(action.id, confirmed ? "confirm" : "cancel");
      }}
      onError={(message) => onError(action.id, message, recovery)}
    >
      {action.screenshot ? <CapturePreview screenshot={action.screenshot} focus={action.screenshotFocus} app={action.target.name} />
        : action.noCaptureReason === "screen-recording-denied"
          ? <p className="text-pretty text-xs text-[var(--color-text-muted)]">No capture: Screen Recording is off.</p> : null}
      <PropertyPanel rows={[
        ["App", appProperty(action.target)],
        ...(action.role || action.name ? [["Element", <>{action.role ? <PropertyChip>{action.role}</PropertyChip> : null}{action.name ? <span>{action.name}</span> : null}</>]] as const : []),
        ...(action.fileName || action.fileType ? [["File", <>{action.fileName ? <code className="font-mono">{action.fileName}</code> : null}{action.fileType ? <span>{action.fileType}</span> : null}</>]] as const : []),
        ...(action.text !== undefined ? [["Text", <code className="whitespace-pre-wrap font-mono">{action.text}</code>]] as const : []),
        ...(action.key ? [["Key", <PropertyChip>{action.key}</PropertyChip>]] as const : []),
        ["Expires", <span className="tabular-nums">{countdown.label}</span>],
      ]} />
      {action.requiresTypedPhrase ? (
        <div className="grid gap-1 text-xs text-[var(--color-text-soft)]">
          <p id={`${phraseId}-hint`}>Type <code className="font-mono">{action.typedPhrase}</code> to confirm.</p>
          <label htmlFor={phraseId} className="font-medium">Confirmation phrase</label>
          <input id={phraseId} aria-describedby={`${phraseId}-hint`} className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg-raised)] px-2 py-1.5 font-mono text-[var(--color-text)] focus-visible:outline-2 focus-visible:outline-[var(--color-focus)]" autoComplete="off" spellCheck={false} value={typed} onChange={(event) => setTyped(event.target.value)} />
        </div>
      ) : null}
      {countdown.expired ? <ReviewError message={ACTION_EXPIRED} recovery={recovery} /> : null}
    </ReviewCard>
  );
}

export function CaptureConsentCard({ capture, onError }: { capture: DeviceControlCaptureConsent; onError: ReportError }) {
  const recovery = capture.origin.kind === "gateway" ? "Ask the client to try again." : RETRY_DESKTOP;
  const countdown = useReviewCountdown(capture.expiresAt);
  const [previewReady, setPreviewReady] = useState(false);
  return (
    <ReviewCard
      desktopKind="capture"
      title={`Send this capture to ${capture.provider.name}?`}
      meta={`${capture.mcp?.name ?? "Windows MCP"} · Window capture`}
      accept="Send"
      reject="Skip"
      disabled={countdown.expired}
      acceptDisabled={!previewReady}
      recovery={recovery}
      onDecide={(send) => window.openAdminOS?.decideDeviceControlCaptureConsent?.(capture.id, send ? "send" : "skip")}
      onError={(message) => onError(capture.id, message, recovery)}
    >
      <CapturePreview screenshot={capture.screenshot} app={capture.target.name} inlineReview onReady={setPreviewReady} />
      <PropertyPanel rows={[
        ["App", appProperty(capture.target)],
        ["Destination", capture.provider.destination],
        ["Redaction", "Not applied to images"],
        ["Expires", <span className="tabular-nums">{countdown.label}</span>],
      ]} />
      <p className="text-pretty text-xs text-[var(--color-text-muted)]">Check the preview for names, IDs and other data before you send it.</p>
      {countdown.expired ? <ReviewError message={CAPTURE_EXPIRED} recovery={recovery} /> : null}
    </ReviewCard>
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

const actionLabel = {
  portal_open: "Open", portal_click: "Click", portal_submit: "Submit", portal_navigate: "Navigate",
  portal_fill: "Enter text", portal_choose: "Select option", portal_scroll: "Scroll", portal_highlight: "Highlight",
};

export function ClickCard({ click, onError }: { click: DeviceControlClickConfirmation; onError: ReportError }) {
  const gateway = click.origin.kind === "gateway";
  const recovery = gateway ? "Ask the client to try again." : undefined;
  const page = URL.canParse(click.url) ? new URL(click.url) : null;
  return (
    <ReviewCard
      title={`Confirm: ${click.name}`}
      meta={`${click.session.mcp.name} · ${gateway ? "Portal action" : "Destructive click"}`}
      description="Confirm to send this input to the portal. Any held write still waits for review in Runs."
      accept="Confirm"
      recovery={recovery}
      reject="Cancel"
      onDecide={(confirmed) => window.openAdminOS?.decideDeviceControlClickConfirmation?.(click.id, confirmed ? "confirm" : "cancel")}
      onError={(message) => onError(click.id, message, recovery)}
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

function ReviewCard({ title, meta, description, accept, reject, disabled, acceptDisabled, desktopKind, recovery, onDecide, onError, children }: {
  title: string;
  meta: string;
  description?: string;
  accept: string;
  reject: string;
  disabled?: boolean;
  acceptDisabled?: boolean;
  desktopKind?: "allow" | "action" | "capture";
  recovery?: string;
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
      if (!pending) throw new Error(desktopKind ? "Update OpenAdminOS to respond to desktop requests." : "Update OpenAdminOS to respond to portal requests.");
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
    <section aria-label={title} data-device-control-desktop-allow={desktopKind === "allow" ? "" : undefined} data-device-control-desktop-action={desktopKind === "action" ? "" : undefined} data-device-control-capture-consent={desktopKind === "capture" ? "" : undefined} className="grid min-w-0 gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
      <div className="flex flex-wrap-reverse items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-balance break-words text-xs font-medium">{title}</h2>
          <p className="mt-0.5 text-pretty text-[11px] leading-4 text-[var(--color-text-muted)]">{meta}</p>
        </div>
        <div className="ml-auto flex shrink-0 gap-1.5">
          <Button size="sm" variant="secondary" className="text-xs! max-sm:px-2!" disabled={busy || disabled} onClick={() => void decide(false)}>{reject}</Button>
          <Button size="sm" variant="primary" className="text-xs! max-sm:px-2!" leadingIcon={<IconCheck size={13} />} disabled={busy || disabled || acceptDisabled} onClick={() => void decide(true)}>{accept}</Button>
        </div>
      </div>
      {description ? <p className="text-pretty text-xs text-[var(--color-text-soft)]">{description}</p> : null}
      {children}
      {failure ? <ReviewError message={failure} recovery={recovery} /> : null}
    </section>
  );
}
