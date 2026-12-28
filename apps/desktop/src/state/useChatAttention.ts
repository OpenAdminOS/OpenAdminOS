import { useEffect, useMemo, useReducer } from "react";
import type { AppState } from "../shared/openAdminOS";
import { chatAttention } from "../shared/chat-runs";

/** Recompute on a host snapshot or at the next snooze expiry, without polling. */
export function useChatAttention(state: AppState) {
  const [revision, tick] = useReducer(value => value + 1, 0);
  const attention = useMemo(() => chatAttention(state), [state, revision]);
  useEffect(() => {
    const now = Date.now();
    const wake = (state.office?.findings ?? []).reduce((earliest, finding) => {
      if (finding.tenantId !== state.activeTenantId || finding.state !== "snoozed") return earliest;
      const expiry = Date.parse(finding.snoozedUntil ?? "");
      return expiry > now ? Math.min(earliest, expiry) : earliest;
    }, Infinity);
    if (!Number.isFinite(wake)) return;
    const timer = window.setTimeout(tick, Math.min(2_147_483_647, wake - now));
    return () => window.clearTimeout(timer);
  }, [state.activeTenantId, state.office?.findings, revision]);
  return attention;
}
