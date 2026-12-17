import { useEffect, useState } from "react";
import {
  ActionCard, ApprovalCard, CaptureConsentCard, ClickCard,
} from "./components/DeviceControlDecisionCards";
import { Button } from "./components/Button";
import { ipcErrorMessage } from "./shared/ipc-error";
import { CONFIRMATION_ENABLE_DELAY_MS, type ConfirmationBridge, type ConfirmationState } from "./shared/device-control-confirmation";

type Decide = (accepted: boolean, phrase?: string) => Promise<void>;

export function DeviceControlConfirmation({ api }: { api?: ConfirmationBridge }) {
  const [state, setState] = useState<ConfirmationState>();
  const [enabledGate, setEnabledGate] = useState<number>();
  const [failure, setFailure] = useState<string | null>(null);
  const gate = state?.gate;
  const focused = state?.focused;

  function receive(next: ConfirmationState) {
    setState(current => !current || next.revision >= current.revision ? next : current);
    setFailure(null);
  }

  async function refresh() {
    try {
      if (!api) throw new Error("Close this window and select Show confirmation window in Chat.");
      receive(await api.showNext());
    } catch (error) {
      setFailure(ipcErrorMessage(error));
    }
  }

  useEffect(() => {
    const unlisten = api?.list(receive);
    void refresh();
    return unlisten;
  }, [api]);

  useEffect(() => {
    if (!focused) return;
    const timeout = window.setTimeout(() => setEnabledGate(gate), CONFIRMATION_ENABLE_DELAY_MS);
    return () => window.clearTimeout(timeout);
  }, [gate, focused]);

  const item = state?.item;
  const locked = !focused || gate !== enabledGate;
  let card;
  if (api && item && gate !== undefined) {
    const id = item.fields.id;
    const send = (accept: Parameters<ConfirmationBridge["decide"]>[2], decline: Parameters<ConfirmationBridge["decide"]>[2]): Decide =>
      (accepted, phrase) => api.decide(id, gate, accepted ? accept : decline, phrase);
    switch (item.kind) {
      case "approval": card = <ApprovalCard key={id} approval={item.fields} locked={locked} decide={send("allow", "deny")} />; break;
      case "click": card = <ClickCard key={id} click={item.fields} locked={locked} decide={send("confirm", "cancel")} />; break;
      case "action": card = <ActionCard key={id} action={item.fields} locked={locked} decide={send("confirm", "cancel")} />; break;
      case "capture": card = <CaptureConsentCard key={id} capture={item.fields} locked={locked} decide={send("send", "skip")} />; break;
    }
  }

  return (
    <main className="mx-auto grid min-w-0 max-w-lg content-start gap-3 p-4" onKeyDownCapture={event => {
      if (event.key === "Enter") event.preventDefault();
    }}>
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-sm font-semibold">Device control confirmation</h1>
        {state && state.count > 1 ? <p role="status" className="text-xs tabular-nums text-[var(--color-text-muted)]">1 of {state.count}</p> : null}
      </header>
      {item?.clientName ? <p className="text-xs text-[var(--color-text-muted)] [overflow-wrap:anywhere]">From {item.clientName} via gateway</p> : null}
      {card}
      {!card && !failure ? <p role="status" className="text-xs text-[var(--color-text-muted)]">{state ? "No requests are waiting for confirmation." : "Loading request"}</p> : null}
      {failure ? (
        <div role="alert" className="grid gap-2 rounded-lg bg-[var(--color-danger-soft)] p-3 text-xs text-[var(--color-danger)]">
          <p>{failure}</p>
          {api ? <Button type="button" size="sm" className="justify-self-start" onClick={() => void refresh()}>Retry</Button> : null}
        </div>
      ) : null}
    </main>
  );
}
