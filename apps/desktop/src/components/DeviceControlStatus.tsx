import { useState } from "react";
import { Link, useLocation } from "react-router";

import { ipcErrorMessage } from "../shared/ipc-error";
import { useDeviceControlList } from "./use-device-control-list";
import { Button } from "./Button";
import { Drawer } from "./ui/Drawer";
import { ActionCard, ApprovalCard, CaptureConsentCard, ClickCard, deviceControlMode } from "./DeviceControlDecisionCards";
import { PermissionCard } from "./chat/DeviceControlCards";

export function DeviceControlReviewBanner() {
  const { pathname } = useLocation();
  const api = window.openAdminOS;
  const { items: approvals } = useDeviceControlList(api?.listDeviceControlApprovals);
  const { items: clicks } = useDeviceControlList(api?.listDeviceControlClickConfirmations);
  const { items: actions } = useDeviceControlList(api?.listDeviceControlActionConfirmations);
  const { items: captures } = useDeviceControlList(api?.listDeviceControlCaptureConsents);
  const { items: permissions } = useDeviceControlList(api?.listDeviceControlPermissionNotices);
  const [windowError, setWindowError] = useState<string | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [failure, setFailure] = useState<{ id: string; message: string } | null>(null);
  const reportFailure = (id: string, message: string | null) => setFailure(message ? { id, message } : null);
  const rows = [
    ...approvals.map(item => ({ item, card: <ApprovalCard approval={item} onError={reportFailure} /> })),
    ...clicks.map(item => ({ item, card: <ClickCard click={item} onError={reportFailure} /> })),
    ...actions.map(item => ({ item, card: <ActionCard action={item} onError={reportFailure} /> })),
    ...captures.map(item => ({ item, card: <CaptureConsentCard capture={item} onError={reportFailure} /> })),
    ...permissions.map(item => ({ item, card: <PermissionCard notice={item} /> })),
  ].flatMap(({ item, card }) => item.origin.kind === "gateway"
    ? [{ id: item.id, name: item.origin.clientName, card }] : []);
  async function showConfirmation() {
    setWindowError(null);
    try {
      if (!api?.showDeviceControlConfirmation) throw new Error("Update OpenAdminOS to open the confirmation window.");
      await api.showDeviceControlConfirmation();
    } catch (caught) {
      setWindowError(ipcErrorMessage(caught));
    }
  }

  const gatewayDecision = [...approvals, ...clicks, ...actions, ...captures].some(item => item.origin.kind === "gateway");
  const elsewhere = (id: string | undefined) => id !== undefined && pathname !== `/chat/${encodeURIComponent(id)}`;
  const allowReview = approvals.find(({ conversationId }) => elsewhere(conversationId));
  const desktopReviews = actions.filter(({ conversationId }) => elsewhere(conversationId));
  const portalReview = clicks.find(({ session }) => elsewhere(session.conversationId));
  const captureReviews = captures.filter(({ conversationId }) => elsewhere(conversationId));
  const permissionReviews = permissions.filter(({ conversationId }) => elsewhere(conversationId));
  const desktopReview = desktopReviews[0] ?? captureReviews[0] ?? permissionReviews[0];
  const desktopCount = desktopReviews.length + captureReviews.length + permissionReviews.length;
  const reviewName = permissionReviews.length === desktopCount ? "permission notice"
    : captureReviews.length === desktopCount ? "window capture consent"
    : desktopReviews.length === desktopCount ? "desktop action confirmation" : "desktop review";
  const desktopLabel = desktopCount === 1 ? reviewName : `${desktopCount} ${reviewName}s`;
  const review = desktopReview ? {
    conversationId: desktopReview.conversationId,
    permissionOnly: "kind" in desktopReview,
    label: `${"kind" in desktopReview ? "macOS MCP" : desktopReview.mcp?.name ?? "Windows MCP"} is waiting for ${desktopLabel}.`,
  } : portalReview ? {
    conversationId: portalReview.session.conversationId,
    permissionOnly: false,
    label: `${portalReview.session.mcp.name} is waiting for click confirmation in ${portalReview.portal.name}.`,
  } : allowReview ? {
    conversationId: allowReview.conversationId,
    permissionOnly: false,
    label: `${allowReview.mcp.name} is waiting for Allow.`,
  } : null;
  if (!review && !rows.length && !drawer) return null;
  const banner = "flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border-soft)] bg-[var(--color-surface)] px-4 py-2 text-xs";
  const reviewClass = "rounded-md bg-[var(--color-hover)] px-2.5 py-1 font-medium focus-visible:outline focus-visible:outline-[var(--color-focus)]";
  return (
    <>
      {rows.length ? (
        <div role="status" className={banner}>
          <span>{rows.length === 1 ? "1 request from a paired client" : `${rows.length} requests from paired clients`}</span>
          <div className="flex flex-wrap gap-2">
            {gatewayDecision ? <button type="button" className={reviewClass} onClick={() => void showConfirmation()}>Review</button> : null}
            <button type="button" className={reviewClass} data-gateway-review onClick={() => setDrawer(true)}>View requests</button>
          </div>
        </div>
      ) : null}
      {review?.conversationId ? (
        <div role="status" className={banner}>
          <span className="text-pretty">{review.label}</span>
          {review.permissionOnly
            ? <Link to={`/chat/${encodeURIComponent(review.conversationId)}`} className={reviewClass}>Review</Link>
            : <button type="button" className={reviewClass} onClick={() => void showConfirmation()}>Review</button>}
        </div>
      ) : null}
      {windowError ? <p role="alert" className={`${banner} text-[var(--color-danger)]`}>{windowError}</p> : null}
      <Drawer open={drawer} onClose={() => setDrawer(false)} title="Requests from paired clients" widthClassName="w-[min(500px,calc(100vw-32px))]">
        {rows.length ? (
          <ul className="divide-y divide-[var(--color-border-soft)]">
            {rows.map(({ id, name, card }) => (
              <li key={id} className="grid min-w-0 gap-2 px-4 py-3">
                <p className="break-words text-xs text-[var(--color-text-muted)]">From {name} via gateway</p>
                {card}
              </li>
            ))}
          </ul>
        ) : <p className="px-4 py-3 text-sm text-[var(--color-text-muted)]">No requests are waiting for review.</p>}
        {failure && !rows.some(row => row.id === failure.id) ? (
          <p role="alert" className="px-4 py-3 text-xs text-[var(--color-danger)]">{failure.message} Ask the client to try again.</p>
        ) : null}
      </Drawer>
    </>
  );
}

export function DeviceControlStatus() {
  const api = window.openAdminOS;
  const { items, error, reload } = useDeviceControlList(api?.listDeviceControlSessions);
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  async function stop(id: string) {
    setBusy(id);
    setFailure(null);
    try {
      const pending = api?.stopDeviceControlSession?.(id);
      if (!pending) throw new Error("Use Stop in the device control indicator.");
      await pending;
    } catch (caught) {
      setFailure(ipcErrorMessage(caught));
    } finally {
      setBusy(null);
    }
  }

  if (items.length === 0 && !error && !failure) return null;
  const hasDesktopSession = items.some((session) => session.surface === "desktop");
  return (
    <div className={`app-region-no-drag flex min-w-0 flex-col justify-center gap-1 px-3 py-1.5 text-[11px] leading-4 text-[var(--color-text-soft)] min-[1150px]:ml-auto ${hasDesktopSession ? "max-w-full" : "min-[1150px]:max-w-[32%]"}`}>
      {items.map((session) => {
        const appName = session.surface === "desktop" ? session.target?.name : undefined;
        const target = session.surface === "desktop"
          ? appName ? `controlling ${appName}` : "reading the window list"
          : `using ${session.portal.name}`;
        const mode = deviceControlMode(session.mode);
        const origin = session.origin;
        const gateway = origin.kind === "gateway";
        const actor = gateway ? `${origin.clientName} via gateway` : session.mcp.name;
        const activity = gateway && session.surface === "portal" ? `controlling ${session.portal.name}` : target;
        const label = `${actor} is ${activity} · ${mode}`;
        return (
          <div key={session.id} className="flex min-w-0 items-center justify-end gap-2">
            {appName ? (
              <span role="status" title={label} className="flex min-w-0 overflow-hidden whitespace-nowrap">
                <span className="whitespace-pre">{actor} is controlling{" "}</span>
                <span className="min-w-0 truncate">{appName}</span>
                <span className="whitespace-pre">{" "}· {mode}</span>
              </span>
            ) : <span role="status" title={label} className="truncate">{label}</span>}
            <button type="button" className="h-6 shrink-0 rounded border border-[var(--color-danger)] px-2 font-medium text-[var(--color-danger)] hover:bg-[var(--color-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)] disabled:opacity-40" disabled={busy !== null} onClick={() => void stop(session.id)}>Stop</button>
          </div>
        );
      })}
      {error || failure ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-[var(--color-danger)]">
          <span className="text-pretty">{failure ?? error} {failure && items.length ? "Try Stop again or use the device control indicator." : null}</span>
          {failure ? <Button size="sm" variant="ghost" className="text-xs!" onClick={() => setFailure(null)}>Dismiss</Button> : null}
          {error ? <Button size="sm" variant="secondary" className="text-xs!" onClick={reload}>Retry</Button> : null}
        </div>
      ) : null}
    </div>
  );
}
