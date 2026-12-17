import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { ActionReviewFields, ApprovalReviewFields, CaptureReviewFields, ClickReviewFields } from "../shared/device-control-confirmation";
import { ipcErrorMessage } from "../shared/ipc-error";
import type { DeviceControlActionConfirmation, DeviceControlApproval, DeviceControlClickConfirmation, DeviceControlCaptureConsent } from "../shared/openAdminOS";
import { Button } from "./Button";
import { Modal, ModalHeader } from "./Modal";
import { IconCheck } from "./icons";
import { PropertyChip, PropertyPanel } from "./PropertyPanel";

const REOPEN = "Ask Chat to open the portal again.";
export const RETRY_DESKTOP = "Ask Chat to try again.";
export const ALLOW_EXPIRED = "The Allow request expired after two minutes.";
export const DESKTOP_ALLOW_EXPIRED = "This Allow request has expired.";
export const ACTION_EXPIRED = "The confirmation expired.";
export const CAPTURE_EXPIRED = "The capture request expired.";

export function deviceControlMode(mode: "read" | "write") {
  return mode === "read" ? "Read only" : "Read and write";
}

export function ReviewError({ message, recovery = REOPEN, onDismiss }: { message: string; recovery?: string; onDismiss?: () => void }) {
  return (
    <div role="alert" className="flex items-center justify-between gap-2 rounded-lg bg-[var(--color-danger-soft)] px-3 py-2 text-xs text-[var(--color-danger)]">
      <span className="text-pretty">{message.includes(recovery) ? message : `${message} ${recovery}`}</span>
      {onDismiss ? <Button size="sm" variant="ghost" className="text-xs!" onClick={onDismiss}>Dismiss</Button> : null}
    </div>
  );
}

type ReportError = (id: string, message: string | null, recovery?: string) => void;

type ReviewControls = {
  onError?: ReportError;
  decide?: (accepted: boolean, phrase?: string) => Promise<void>;
  locked?: boolean;
};

export const WAITING_FOR_CONFIRMATION = "Waiting for your decision in the confirmation window.";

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

export function ApprovalCard({ approval, onError, decide, locked }: { approval: DeviceControlApproval | ApprovalReviewFields } & ReviewControls) {
  const desktop = approval.surface === "desktop";
  const destination = approval.provider.destination ?? approval.provider.name;
  const hosted = approval.provider.kind === "hosted";
  const paired = !hosted && Boolean(approval.provider.destination);
  const countdown = useReviewCountdown(approval.expiresAt);
  const gateway = ("gateway" in approval ? approval.gateway : approval.origin.kind === "gateway");
  const recovery = gateway ? "Ask the client to try again." : desktop ? RETRY_DESKTOP : undefined;
  return (
    <ReviewCard
      desktopKind={desktop ? "allow" : undefined}
      title={`${approval.mcp.name} wants to use ${desktop ? approval.target.name : approval.portal.name}`}
      meta={desktop ? "Desktop session request" : "Portal session request"}
      description={desktop ? undefined : gateway ? "Allow this paired client to use this portal in a managed browser for this session." : "Allow Chat to use this portal in a managed browser for this session."}
      accept="Allow"
      reject="Deny"
      disabled={locked || countdown.expired}
      recovery={recovery}
      onDecide={decide}
      onError={(message) => onError?.(approval.id, message, recovery)}
    >
      <PropertyPanel rows={[
        desktop ? ["App", appProperty(approval.target)] : ["Portal", <PropertyChip>{approval.portal.name}</PropertyChip>],
        ["Mode", <PropertyChip>{deviceControlMode(approval.mode)}</PropertyChip>],
        desktop ? ["Scope", <PropertyChip>This device</PropertyChip>] : ["Organization", <PropertyChip>{approval.organization.name}</PropertyChip>],
        gateway ? ["Destination", destination] : ["Model", <><PropertyChip>{approval.provider.name}</PropertyChip><span>{hosted || paired ? destination : "On this device"}</span></>],
        ["Expires", <span className="tabular-nums">{countdown.label}</span>],
      ]} />
      {hosted ? <p className="text-pretty text-xs text-[var(--color-text-muted)]">{desktop ? "Window" : "Page"} text goes to {destination}{gateway ? " under the organization’s redaction settings." : " after redaction."}</p> : null}
      {paired ? <p className="text-pretty text-xs text-[var(--color-text-muted)]">{desktop ? "Window" : "Page"} text is included in the prompt sent for inference.</p> : null}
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

export function ActionCard({ action, onError, decide, locked }: { action: DeviceControlActionConfirmation | ActionReviewFields } & ReviewControls) {
  const [typed, setTyped] = useState("");
  const phraseId = useId();
  const recovery = ("gateway" in action ? action.gateway : action.origin.kind === "gateway") ? "Ask the client to try again." : RETRY_DESKTOP;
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
      disabled={locked || countdown.expired}
      acceptDisabled={action.requiresTypedPhrase && (!action.typedPhrase || typed.trim() !== action.typedPhrase)}
      recovery={recovery}
      onDecide={decide && (confirmed => decide(confirmed, confirmed && action.requiresTypedPhrase ? typed.trim() : undefined))}
      onError={(message) => onError?.(action.id, message, recovery)}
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
      {action.requiresTypedPhrase && decide ? action.typedPhrase ? (
        <div className="grid gap-1 text-xs text-[var(--color-text-soft)]">
          <p id={`${phraseId}-hint`} className="[overflow-wrap:anywhere]">Type <code className="font-mono">{action.typedPhrase}</code> to confirm.</p>
          <label htmlFor={phraseId} className="font-medium">Confirmation phrase</label>
          <input id={phraseId} aria-describedby={`${phraseId}-hint`} className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg-raised)] px-2 py-1.5 font-mono text-[var(--color-text)] focus-visible:outline-2 focus-visible:outline-[var(--color-focus)]" autoComplete="off" spellCheck={false} maxLength={4096} disabled={locked || countdown.expired} value={typed} onChange={(event) => setTyped(event.target.value)} />
        </div>
      ) : <ReviewError message="The required phrase is unavailable. Perform the action manually if you trust it." recovery="Cancel this request." /> : null}
      {countdown.expired ? <ReviewError message={ACTION_EXPIRED} recovery={recovery} /> : null}
    </ReviewCard>
  );
}

export function CaptureConsentCard({ capture, onError, decide, locked }: { capture: DeviceControlCaptureConsent | CaptureReviewFields } & ReviewControls) {
  const recovery = ("gateway" in capture ? capture.gateway : capture.origin.kind === "gateway") ? "Ask the client to try again." : RETRY_DESKTOP;
  const countdown = useReviewCountdown(capture.expiresAt);
  const [previewReady, setPreviewReady] = useState(false);
  return (
    <ReviewCard
      desktopKind="capture"
      title={`Send this capture to ${capture.provider.name}?`}
      meta={`${capture.mcp?.name ?? "Windows MCP"} · Window capture`}
      accept="Send"
      reject="Skip"
      disabled={locked || countdown.expired}
      acceptDisabled={!previewReady}
      recovery={recovery}
      onDecide={decide}
      onError={(message) => onError?.(capture.id, message, recovery)}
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

const actionLabel = {
  portal_open: "Open", portal_click: "Click", portal_submit: "Submit", portal_navigate: "Navigate",
  portal_fill: "Enter text", portal_choose: "Select option", portal_scroll: "Scroll", portal_highlight: "Highlight",
};

export function ClickCard({ click, onError, decide, locked }: { click: DeviceControlClickConfirmation | ClickReviewFields } & ReviewControls) {
  const gateway = ("gateway" in click ? click.gateway : click.origin.kind === "gateway");
  const recovery = gateway ? "Ask the client to try again." : undefined;
  const countdown = useReviewCountdown(click.expiresAt);
  const page = URL.canParse(click.url) ? new URL(click.url) : null;
  return (
    <ReviewCard
      title={`Confirm: ${click.name}`}
      meta={`${("mcp" in click ? click.mcp : click.session.mcp).name} · ${gateway ? "Portal action" : "Destructive click"}`}
      description="Confirm to send this input to the portal. Any held write still waits for review in Runs."
      accept="Confirm"
      recovery={recovery}
      reject="Cancel"
      disabled={locked || countdown.expired}
      onDecide={decide}
      onError={(message) => onError?.(click.id, message, recovery)}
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
  onDecide?: (accepted: boolean) => Promise<void>;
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
      if (onDecide) await onDecide(accepted);
      else {
        const open = window.openAdminOS?.showDeviceControlConfirmation;
        if (!open) throw new Error("Update OpenAdminOS to open the confirmation window.");
        await open();
      }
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
        {onDecide ? (
          <div className="ml-auto flex shrink-0 gap-1.5">
            <Button type="button" size="sm" variant="secondary" className="text-xs! max-sm:px-2!" disabled={busy || disabled} onClick={() => void decide(false)}>{reject}</Button>
            <Button type="button" size="sm" variant="primary" className="text-xs! max-sm:px-2!" leadingIcon={<IconCheck size={13} />} disabled={busy || disabled || acceptDisabled} onClick={() => void decide(true)}>{accept}</Button>
          </div>
        ) : null}
      </div>
      {description ? <p className="text-pretty text-xs text-[var(--color-text-soft)]">{description}</p> : null}
      {children}
      {!onDecide ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-[var(--color-text-muted)]">{WAITING_FOR_CONFIRMATION}</p>
          <Button type="button" size="sm" variant="secondary" className="text-xs!" disabled={busy || disabled} onClick={() => void decide(false)}>Show confirmation window</Button>
        </div>
      ) : null}
      {failure ? <ReviewError message={failure} recovery={recovery} /> : null}
    </section>
  );
}
