import { useEffect, useEffectEvent } from "react";
import { useLocation, useNavigate } from "react-router";
import { companionDraftScope } from "../shared/companion-draft";
import type { AppState } from "../shared/openAdminOS";

/** Navigation carries a single-use reference. Only an empty, unscoped composer may accept it.
 * Read the latest input and connection after IPC so typing during startup always wins. */
export function useCompanionDraft(
  state: AppState,
  ready: boolean,
  occupied: boolean,
  fill: (content: string) => void,
  notify: (notice: string) => void,
) {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const id = pathname === "/chat" ? new URLSearchParams(search).get("companionDraft") : null;
  const scope = id ? companionDraftScope(state) : null;
  const receive = useEffectEvent((requestedScope: string | null, content: string | null) => {
    navigate("/chat", { replace: true });
    if (!content || !scope || scope !== requestedScope) {
      notify("The menu bar question is unavailable. Check the organization and model, then try again from the menu bar.");
      return false;
    }
    if (occupied) {
      notify("Your question is still in the menu bar. Finish or clear the current draft, then try again.");
      return false;
    }
    fill(content);
    notify("Question from the menu bar. Review it before sending.");
    return true;
  });

  useEffect(() => {
    const api = window.openAdminOS;
    if (!api || !id || !ready) return;
    let active = true;
    // Let a superseded mount detach before consuming the single-use reference.
    queueMicrotask(async () => {
      if (!active) return;
      const content = await api.takeCompanionDraft(id, scope ?? "").catch(() => null);
      const placed = active && receive(scope, content);
      if (content) {
        // A lost acknowledgement leaves a second copy in the companion.
        await api.finishCompanionDraft(id, placed).catch(() => undefined);
      }
    });
    return () => { active = false; };
  }, [id, ready, scope]);
}
