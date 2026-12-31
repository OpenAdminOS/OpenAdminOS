import { useState } from "react";
import type { RehearsalAction, RehearsalState } from "@openadminos/agent-sdk";
import { ipcErrorMessage } from "../../shared/ipc-error";
import { Button } from "../ui";

export function NetworkRehearsal() {
  const [snapshot, setSnapshot] = useState<RehearsalState>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const act = window.openAdminOS?.rehearseAgentNetwork;
  if (!act) return null;
  const action = (name: RehearsalAction, label: string) =>
    <Button size="sm" variant="secondary" disabled={busy} onClick={async () => {
      setBusy(true);
      setError("");
      try { setSnapshot(await act(name)); }
      catch (reason) { setError(ipcErrorMessage(reason)); }
      finally { setBusy(false); }
    }}>{label}</Button>;
  return <section aria-label="Agent Network rehearsal" className="space-y-2 rounded-lg border border-[var(--color-border)] p-3 text-sm">
    <strong>Agent Network · Local rehearsal</strong>
    <p>Two fictional admins in Example. All data and messages stay in this simulation.</p>
    {error && <p role="alert">{error}</p>}
    {!snapshot ? action("inspect", "Open example inbox") : <>
      <p>Alex / Inventory → Sam / Operations</p>
      <p>{snapshot.request}</p>
      <p role="status">{snapshot.revoked ? "Connection revoked." : !snapshot.received ? "Waiting for delivery." :
        !snapshot.acknowledged ? "One inbox item. Acknowledgement lost." : "One inbox item. Acknowledged."}</p>
      {snapshot.result && <p>Local result · {snapshot.result}</p>}
      {snapshot.reviewedReply && <p>Reply to Alex / Inventory · {snapshot.reviewedReply}</p>}
      {snapshot.sent && <p>Delivered to the example peer.</p>}
      <div className="flex flex-wrap gap-2">
        {!snapshot.revoked && <>
          {!snapshot.received && action("lose-ack", "Simulate lost acknowledgement")}
          {action("receive", snapshot.received ? "Retry delivery" : "Receive example")}
          {snapshot.acknowledged && !snapshot.result && action("run", "Count example devices locally")}
          {snapshot.result && !snapshot.reviewedReply && action("review", "Review example reply")}
          {snapshot.reviewedReply && !snapshot.sent && action("send", "Send to example peer")}
          {action("revoke", "Revoke example connection")}
        </>}
        {action("reset", "Reset example")}
      </div>
    </>}
  </section>;
}
