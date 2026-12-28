import { useState } from "react";
import type { RbacVerification, ServerAccessSnapshot } from "../shared/openAdminOS";
import { useAppState } from "../state";
import { userFacingErrorReason } from "../copy";
import { RunSection } from "./RunSection";
import { Button, Badge } from "./ui";

const quantity = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

function AccessEvidence({ label, data }: { label: string; data: ServerAccessSnapshot }) {
  const count = new Set(data.paths.map(item => item.principalId)).size;
  return (
    <details className="mt-2">
      <summary className="cursor-pointer">
        {label} · {quantity(count, "principal")} · {quantity(data.serverIds.length, "enrolled server")} · {data.defenderOnlyIds.length} Defender only
      </summary>
      <p className="mt-1 text-[var(--color-text-muted)]">
        {new Date(data.capturedAt).toLocaleString()} · {quantity(data.paths.length, "observed path")}
      </p>
      {data.gaps.length > 0 && <ul className="mt-1 list-inside list-disc break-words text-[var(--color-warning)]">
        {data.gaps.map(gap => <li key={gap}>{gap}</li>)}
      </ul>}
      <ul className="mt-1 space-y-1">
        {data.paths.slice(0, 10).map(path => (
          <li key={path.pathId} className="break-all">
            {path.principalId} → {path.targetId} · {path.kind} · {path.assignmentMode} · {path.approval}
          </li>
        ))}
      </ul>
      {data.paths.length > 10 && <p>Showing 10 paths. Export JSON to review all recorded paths.</p>}
    </details>
  );
}

const labels = { matched: "Role verified", different: "Role differs", pending: "Pending", unknown: "Unverified" };

export function RoleVerification({ runId, verification, active }: { runId: string; verification: RbacVerification; active: boolean }) {
  const { refresh } = useAppState();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [closing, setClosing] = useState(false);
  const update = async (action: "read" | "close") => {
    setBusy(true);
    setError(undefined);
    try {
      if (!window.openAdminOS?.checkRbacVerification) throw new Error("Restart OpenAdminOS to enable role verification.");
      await window.openAdminOS.checkRbacVerification(runId, action);
      await refresh({ rethrow: true });
    } catch (reason) {
      setError(userFacingErrorReason(reason instanceof Error ? reason.message : undefined) ??
        "The role check could not be updated. Check Connections and refresh Runs.");
    } finally {
      setBusy(false);
    }
  };
  const { status, checkedAt, closedAt, expected, observed, access, before, after } = verification;
  return (
    <RunSection title="Role verification" bodyClassName="space-y-2 px-5 pb-5 text-sm" meta={
      <Badge tone={status === "matched" ? "success" : "warning"}>{closedAt ? "Closed as unverified" : labels[status]}</Badge>
    }>
      <p role="status">{verification.detail}</p>
      {verification.inventory && <p className="text-[var(--color-text-muted)]">
        Before apply · {quantity(verification.inventory.roleIds.length, "role")} checked · {verification.inventory.matchingNameIds.length} with the proposed name
      </p>}
      <p className="break-all text-[var(--color-text-muted)]">
        {new Date(checkedAt).toLocaleString()}{expected && ` · ${expected.objectId}`}
        {observed && ` · ${quantity(observed.assignmentCount, "assignment")}`}
      </p>
      {expected && observed && (
        <details>
          <summary className="cursor-pointer">Reviewed and observed permissions</summary>
          {[expected, observed].map((role, index) => (
            <p key={index} className="mt-2 break-words">
              <strong>{index ? "Observed" : "Reviewed"}</strong> · {role.displayName} · Tags {role.roleScopeTagIds.join(", ")}<br />
              {role.allowedResourceActions.join(", ")}
            </p>
          ))}
        </details>
      )}
      <h3 className="pt-1 font-medium">Server wipe access</h3>
      <p>{access?.detail ?? "Server wipe access remains unassessed. Keep the finding open."}</p>
      {before && <AccessEvidence label="Before" data={before} />}
      {after && <AccessEvidence label="After" data={after} />}
      {error && <p role="alert" className="text-[var(--color-danger)]">{error}</p>}
      {!closedAt && !active && <p>Switch to the original organization to update this check.</p>}
      {!closedAt && active && (
        closing ? <div>
          <p>Closing records that you reviewed an unresolved change. It makes no changes in Intune and allows normal history pruning.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => void update("close")}>Confirm closure</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setClosing(false)}>Cancel</Button>
          </div>
        </div> : <div className="flex flex-wrap gap-2 pt-1">
          {expected && <Button size="sm" variant="secondary" disabled={busy} onClick={() => void update("read")}>
            {busy ? "Checking Intune…" : "Check again"}
          </Button>}
          {status !== "matched" && <Button size="sm" variant="ghost" disabled={busy} onClick={() => setClosing(true)}>Close as unverified</Button>}
        </div>
      )}
    </RunSection>
  );
}
