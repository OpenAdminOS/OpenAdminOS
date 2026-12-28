import { setTimeout as delay } from "node:timers/promises";
import {
  availableScopeSet,
  missingServicesForAgent,
  type GuestVerification,
  type RunRecord,
  type WriteAction,
} from "@openadminos/agent-sdk";
import type { RunPersistedState, RunServiceHost } from "./runs.js";
import { ranOnThisDesktop } from "./sandbox-runs.js";

const slug = "stale-guest-cleanup";
const readScope = "User.Read.All";
const maxGuests = 50; // The bundled cleanup's reviewed candidate limit.
const accountPath = /^\/users\/([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/i;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
type Check = GuestVerification["checks"][number];

export function assertGuestConnection(state: RunPersistedState, run: RunRecord) {
  const tenant = state.tenants.find(record => record.id === run.tenantId);
  const binding = run.briefSource;
  if (!tenant || state.activeTenantId !== tenant.id || !ranOnThisDesktop(run) ||
      !binding?.homeAccountId || binding.mode !== "write" || binding.homeAccountId !== tenant.homeAccountId ||
      binding.connectionId !== tenant.connectionId || binding.clientId !== tenant.appRegistration?.clientId ||
      missingServicesForAgent(tenant, ["entra"]).length) {
    throw new Error("The organization or Entra connection changed. Open the original organization and review a new guest cleanup plan.");
  }
  return tenant;
}

function readBackAllowed(state: RunPersistedState, run: RunRecord) {
  const tenant = assertGuestConnection(state, run);
  const agent = state.installedAgents.find(entry => entry.slug === slug);
  if (agent?.mode !== "write" || !agent.scopes.includes(readScope) || !availableScopeSet(tenant).has(readScope)) {
    throw new Error("Check Entra read access in Connections.");
  }
  return tenant;
}

/** Save a conservative receipt with the apply result, before the first GET. A
 * crash or a failed receipt write cannot turn a disable into a retryable failure. */
export function initialGuestVerification(run: RunRecord): GuestVerification | undefined {
  if (run.agentSlug !== slug || run.origin || run.dryRun || !run.confirmedAt || run.status !== "completed" ||
      !ranOnThisDesktop(run) || !run.plan?.actions.length || !isRecord(run.result) || run.result.mode !== "real") return;
  return {
    status: "unknown", checkedAt: new Date().toISOString(), checks: [],
    detail: "No guest read-back has been recorded yet. Check the accounts in Entra before retrying.",
  };
}

function guestId(action: WriteAction) {
  const request = action.request;
  if (action.kind !== "graph-write" || request?.method !== "PATCH" || !isRecord(request.body) ||
      Object.keys(request.body).length !== 1 || request.body.accountEnabled !== false) return;
  const id = accountPath.exec(request.path)?.[1];
  if (!id || /^0{8}-(?:0{4}-){3}0{12}$/.test(id) || id !== action.metadata?.userId) return;
  return id;
}

/** Only an exact, approved PATCH target with a corresponding successful
 * dispatch can be verified. No display names or model-supplied paths. */
export async function verifyGuestDisables(host: RunServiceHost, run: RunRecord, parent: AbortSignal): Promise<GuestVerification> {
  const initial = initialGuestVerification(run);
  if (!initial || !run.tenantId || !run.plan || !isRecord(run.result)) throw new Error("No live guest cleanup to verify.");
  const { actions } = run.plan;
  // The generic Graph handler records successful paths in this legacy field.
  const { retiredDeviceIds: succeeded, failed, successCount, failureCount, total } = run.result;
  const invalid = { ...initial, detail: "The result could not be matched to the reviewed guest list. Check the accounts in Entra before retrying." };
  if (actions.length > maxGuests || total !== actions.length || !Array.isArray(succeeded) || !Array.isArray(failed) ||
      successCount !== succeeded.length || failureCount !== failed.length || succeeded.length + failed.length !== total ||
      new Set(actions.map(action => action.id)).size !== actions.length) return invalid;
  const ids = actions.map(guestId);
  const failedIds = new Set(failed.map(item => isRecord(item) ? item.id : undefined));
  const applied = new Set(succeeded);
  if (new Set(ids.map(id => id?.toLowerCase())).size !== actions.length ||
      actions.some((action, i) => !ids[i] || applied.has(action.request?.path) === failedIds.has(action.id))) return invalid;

  const checks: Check[] = actions.map(action => ({
    actionId: action.id, status: "unknown",
    detail: failedIds.has(action.id) ? "The change was not confirmed. Inspect this account in Entra." : "The account could not be verified.",
  }));
  const signal = AbortSignal.any([parent, AbortSignal.timeout(30_000)]);
  const assertCurrent = async () => {
    const tenant = readBackAllowed(await host.read(), run);
    signal.throwIfAborted();
    if (host.tenantWritable?.(tenant.id) === false) throw new Error("The organization is closing.");
    return tenant;
  };
  if (succeeded.length) {
    try {
      const tenant = await assertCurrent();
      const selection = await host.buildGraph(tenant.id, [readScope], {
        signal, allowInteractive: false, onAuthRequired: async () => {},
      });
      if (selection.tenantId !== tenant.id || selection.tenantSession.tenantId !== tenant.id) return invalid;
      const graph = selection.createGraph(() => {});
      const readAccount = async (check: Check, id: string) => {
        await assertCurrent();
        let user: unknown;
        try {
          user = await graph.request({ method: "GET", path: "/users/" + id, query: { $select: "id,userType,accountEnabled" }, signal });
        } catch {
          check.detail = check.status === "different" ? "Enabled at first read. The follow-up read failed."
            : "The account could not be read. Check access and the account in Entra.";
          return;
        }
        await assertCurrent();
        if (!isRecord(user) || typeof user.id !== "string" || user.id.toLowerCase() !== id.toLowerCase() ||
            user.userType !== "Guest" || typeof user.accountEnabled !== "boolean") {
          check.detail = check.status === "different" ? "Enabled at first read. The follow-up did not identify this guest."
            : "Entra did not return the expected guest and account state.";
          return;
        }
        check.status = user.accountEnabled ? "different" : "matched";
        check.detail = user.accountEnabled ? "Still enabled at read-back." : "Disabled at read-back.";
      };
      for (const [index, check] of checks.entries()) {
        if (!failedIds.has(check.actionId)) await readAccount(check, ids[index]!);
      }
      // Entra can return the pre-change value immediately after accepting a
      // disable. Share one delay across the batch and keep the original deadline.
      if (checks.some(check => check.status === "different")) {
        await delay(4000, undefined, { signal });
        for (const [index, check] of checks.entries()) {
          if (check.status === "different") await readAccount(check, ids[index]!);
        }
      }
    } catch {
      // Keep checks already observed. Timeout, disconnect, or sign-in required
      // leaves the remainder unknown. Never request additional consent here.
      for (const check of checks) {
        if (check.status === "unknown" && !failedIds.has(check.actionId)) {
          check.detail = "Verification unavailable. Check the connection and Entra access.";
        }
      }
    }
  }
  const matches = checks.filter(check => check.status === "matched").length;
  const different = checks.filter(check => check.status === "different").length;
  const unknown = checks.length - matches - different;
  return {
    checkedAt: new Date().toISOString(), checks,
    status: different ? "different" : unknown ? "unknown" : "matched",
    detail: [
      `Entra confirmed ${matches} of ${checks.length} guest account${checks.length === 1 ? "" : "s"} disabled.`,
      different ? `${different} still enabled at read-back. Entra may still be updating.` : "",
      failed.length ? `${failed.length} change${failed.length === 1 ? "" : "s"} unconfirmed.` : "",
      unknown > failed.length ? `${unknown - failed.length} unverified.` : "",
      matches < checks.length ? "Check these accounts in Entra before retrying." : "",
    ].filter(Boolean).join(" "),
  };
}
