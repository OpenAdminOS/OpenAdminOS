import type { RunGraphApi, RunRecord } from "@openadminos/agent-sdk";
import { mfaGapId, mfaReportScope } from "../src/shared/mfa-gap.js";

const path = "/reports/authenticationMethods/userRegistrationDetails";
const query = { $select: "id,userDisplayName,userPrincipalName", $filter: "isMfaCapable eq false", $top: "999" };

export function mfaGapIds(run: RunRecord): Set<string> {
  const data = run.result;
  const rows = data && typeof data === "object" && "usersWithoutUsableMfa" in data && data.usersWithoutUsableMfa;
  const ids = new Set<string>();
  if (Array.isArray(rows)) {
    for (const row of rows) {
      const id = mfaGapId(row);
      if (id) ids.add(id);
    }
  }
  return ids;
}

function label(value: unknown): string {
  return typeof value === "string"
    ? value.replace(/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/g, "").trim().slice(0, 320)
    : "";
}

// Registration details cannot be filtered by object ID. Intersect each page
// in memory, keeping one display label only for IDs from the saved gap table.
export async function readMfaAccountNames(graph: RunGraphApi, ids: Set<string>, signal: AbortSignal) {
  const accounts: { id: string; name: string }[] = [];
  const tokens = new Set<string>();
  let token: string | undefined;
  let count = 0;
  do {
    signal.throwIfAborted();
    const page = await graph.request({
      method: "GET", path, query: token ? { ...query, $skiptoken: token } : { ...query },
      optionalScopes: [mfaReportScope], signal,
    });
    signal.throwIfAborted();
    if (!page || typeof page !== "object" || !("value" in page) || !Array.isArray(page.value)) {
      throw new Error("Invalid registration report.");
    }
    count += page.value.length;
    if (count > 100_000) throw new Error("Registration report exceeded the audit row limit.");
    for (const row of page.value) {
      if (!ids.has(row?.id)) continue;
      const name = label(row.userDisplayName) || label(row.userPrincipalName);
      if (name) {
        accounts.push({ id: row.id, name });
        ids.delete(row.id);
      }
    }
    if (!ids.size || !("@odata.nextLink" in page) || page["@odata.nextLink"] == null) break;
    // Keep the endpoint, filter and selected fields fixed across pages.
    const link = new URL(String(page["@odata.nextLink"]));
    token = link.searchParams.get("$skiptoken") ?? undefined;
    if (link.origin !== "https://graph.microsoft.com" || link.pathname !== "/beta" + path ||
        !token || tokens.has(token) || tokens.size >= 999) throw new Error("Invalid registration report continuation.");
    tokens.add(token);
  } while (token);
  return accounts;
}
