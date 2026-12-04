import { useState } from "react";
import { Link, useLocation } from "react-router";

import { ipcErrorMessage } from "../shared/ipc-error";
import { useDeviceControlList } from "./use-device-control-list";
import { Button } from "./Button";
import { deviceControlMode } from "./chat/DeviceControlCards";

export function DeviceControlReviewBanner() {
  const { pathname } = useLocation();
  const { items } = useDeviceControlList(window.openAdminOS?.listDeviceControlClickConfirmations);
  const review = items.find(({ session }) => pathname !== `/chat/${encodeURIComponent(session.conversationId)}`);
  if (!review) return null;
  return (
    <div role="status" className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border-soft)] bg-[var(--color-surface)] px-4 py-2 text-xs">
      <span className="text-pretty">{review.session.mcp.name} is waiting for click confirmation in {review.portal.name}.</span>
      <Link to={`/chat/${encodeURIComponent(review.session.conversationId)}`} className="rounded-md bg-[var(--color-hover)] px-2.5 py-1 font-medium focus-visible:outline focus-visible:outline-[var(--color-focus)]">Review</Link>
    </div>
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
  return (
    <div className="app-region-no-drag flex min-w-0 flex-col justify-center gap-1 px-3 py-1.5 text-[11px] leading-4 text-[var(--color-text-soft)] min-[1150px]:ml-auto min-[1150px]:max-w-[32%]">
      {items.map((session) => {
        const target = session.surface === "desktop"
          ? `controlling ${session.target?.name ?? "this device"}`
          : `using ${session.portal.name}`;
        const label = `${session.mcp.name} is ${target} · ${deviceControlMode(session.mode)}`;
        return (
          <div key={session.id} className="flex min-w-0 items-center justify-end gap-2">
            <span role="status" title={label} className="truncate">{label}</span>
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
