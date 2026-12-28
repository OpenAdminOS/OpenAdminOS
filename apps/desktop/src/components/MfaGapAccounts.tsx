import { useEffect, useState } from "react";
import type { MfaAccountNames } from "../shared/openAdminOS";
import { mfaGapId, type mfaNameAccess } from "../shared/mfa-gap";
import { Button } from "./Button";
import { formatOutputValue, OutputDataTable, type OutputTableColumn } from "./OutputPane";

type Account = Record<string, unknown>;
type Lookup = { status: "hidden" | "loading" } | MfaAccountNames;

const messages = {
  hidden: "Look up current names in Entra. Names appear only here and stay out of saved results, exports and model prompts.",
  loading: "Reading account names from Entra…",
  unavailable: "To see names, select the original organization and account or run the audit again on this device.",
  permission: "Check Entra sign-in logs access in Connections. You need a role that can read registration reports, such as Reports Reader.",
  "sign-in": "Sign in again in Connections, then run a new audit to see names.",
  error: "Couldn’t read the Entra registration report. Check your connection and try again.",
};

function column(id: string, header: string): OutputTableColumn<Account> {
  return {
    id, header, render: row => formatOutputValue(row[id]), sortValue: row => formatOutputValue(row[id]),
    cellClassName: "text-xs text-[var(--color-text-soft)]",
  };
}

export function MfaGapAccounts({ runId, rows, access }: {
  runId: string;
  rows: Account[];
  access: ReturnType<typeof mfaNameAccess>;
}) {
  const [lookup, setLookup] = useState<Lookup>({ status: "hidden" });
  const loading = lookup.status === "loading";
  useEffect(() => {
    if (!loading) return;
    let pending = true;
    const api = window.openAdminOS;
    const finish = (result: MfaAccountNames) => {
      if (pending) setLookup(result);
      pending = false;
    };
    if (!api?.resolveMfaAccountNames) return finish({ status: "unavailable" });
    void api.resolveMfaAccountNames(runId).then(finish, () => finish({ status: "error" }));
    return () => {
      if (!pending) return;
      pending = false;
      // The reply is already invalidated locally even if the window closes during IPC.
      void api.cancelMfaAccountNames?.().catch(() => {});
    };
  }, [loading, runId]);

  const names = lookup.status === "ok" ? new Map(lookup.accounts.map(({ id, name }) => [id, name])) : undefined;
  const columns: OutputTableColumn<Account>[] = [
    { ...column("id", "ID"), cellClassName: "min-w-40 break-all font-mono text-xs text-[var(--color-text-soft)]" },
    column("userType", "User type"), column("isAdmin", "Admin"), column("isMfaRegistered", "MFA registered"),
    column("isMfaCapable", "MFA capable"), column("lastUpdatedDateTime", "Last updated"),
  ];
  if (names) {
    columns.splice(1, 0, {
      id: "account", header: "Account name", cellClassName: "min-w-36 break-words text-sm [overflow-wrap:anywhere]",
      render: row => <bdi>{names.get(mfaGapId(row) ?? "") ?? "Unavailable"}</bdi>,
      sortValue: row => names.get(mfaGapId(row) ?? ""),
    });
  }
  const status = access === "ready" ? lookup.status : access;
  const action = loading ? "Cancel lookup" : names ? "Hide account names" :
    status === "hidden" ? "Show account names" : "Retry lookup";
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        {access === "ready" && (
          <Button type="button" size="sm" onClick={() => setLookup({ status: loading || names ? "hidden" : "loading" })}>
            {action}
          </Button>
        )}
        <span role="status" className="min-w-48 flex-1 text-xs leading-5 text-[var(--color-text-muted)]">
          {status === "ok"
            ? "Current names or usernames appear only here. “Unavailable” means Entra returned no matching name in the current report."
            : messages[status]}
        </span>
      </div>
      <div className="overflow-hidden rounded-lg ring-1 ring-[var(--color-border-soft)]">
        <OutputDataTable rows={rows} columns={columns} getRowId={(_, index) => String(index)}
          initialSort={{ columnId: "isAdmin", direction: "descending" }} pageSize={8} />
      </div>
    </div>
  );
}
