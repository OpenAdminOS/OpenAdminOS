import type { DirectoryChoice, DirectoryPickerKind, RunGraphApi } from "@openadminos/agent-sdk";

export const directoryResources = {
  "entra-group": { path: "/groups", select: "id,displayName,groupTypes,securityEnabled,mailEnabled" },
  "entra-user": { path: "/users", select: "id,displayName,userPrincipalName" },
  "intune-scope-tag": { path: "/deviceManagement/roleScopeTags", select: "id,displayName,description" },
} satisfies Record<DirectoryPickerKind, { path: string; select: string }>;

export interface DirectoryRow {
  id: string;
  displayName?: string;
  description?: string;
  userPrincipalName?: string;
  groupTypes?: string[];
  securityEnabled?: boolean;
  mailEnabled?: boolean;
}

export function directoryChoice(row: DirectoryRow): DirectoryChoice {
  const groupType = row.groupTypes?.includes("Unified") ? "Microsoft 365 group"
    : row.securityEnabled ? row.mailEnabled ? "Mail-enabled security group" : "Security group"
    : row.mailEnabled ? "Mail-enabled group" : undefined;
  const detail = row.userPrincipalName || row.description || groupType;
  return { id: row.id, label: row.displayName || row.userPrincipalName || row.id, ...(detail ? { detail } : {}) };
}

export async function* directoryPages(
  graph: RunGraphApi, path: string, firstQuery: Record<string, string>, headers?: Record<string, string>,
) {
  let query = firstQuery;
  for (let page = 0; page < 20; page++) {
    const response = await graph.request({ method: "GET", path, query, headers }) as {
      value?: DirectoryRow[];
      "@odata.nextLink"?: string;
    };
    if (!Array.isArray(response?.value)) throw new Error("The directory returned an invalid list. Try the search again.");
    yield response.value.filter(row => typeof row?.id === "string");
    const link = response["@odata.nextLink"];
    if (!link) return;
    const url = new URL(link);
    if (url.origin !== "https://graph.microsoft.com" || url.pathname !== "/beta" + path || url.username || url.password || url.hash) {
      throw new Error("The directory returned an invalid continuation. Try the search again.");
    }
    query = Object.fromEntries(url.searchParams);
  }
  throw new Error("The search reached its page limit. Enter a more specific name or paste an ID.");
}

export async function lookupDirectory(graph: RunGraphApi, kind: DirectoryPickerKind, query: string, ids: string[]) {
  const { path, select } = directoryResources[kind];
  if (ids.length) {
    const items = await Promise.all(ids.map(async id => {
      if (!/^[\w-]+$/.test(id) && !(kind === "entra-user" && /^[^\s/@?#%]+@[^\s/@?#%]+$/.test(id))) return;
      try {
        const row = await graph.request({ method: "GET", path: path + "/" + encodeURIComponent(id), query: { $select: select } }) as DirectoryRow;
        if (row?.id) return { ...directoryChoice(row), id };
      } catch (error) {
        if (!(error instanceof Error && /\b404\b/.test(error.message))) throw error;
      }
    }));
    return items.filter((item): item is DirectoryChoice => !!item);
  }
  const term = query.trim();
  if (!term) return [];
  const params: Record<string, string> = { $select: select };
  if (kind === "entra-group") {
    const search = term.replace(/["\\]/g, " ").trim();
    if (!search) return [];
    params.$search = `"displayName:${search}"`;
  } else if (kind === "entra-user") {
    const literal = term.replace(/'/g, "''");
    params.$filter = `startsWith(displayName,'${literal}') or startsWith(userPrincipalName,'${literal}')`;
  }
  const matches: DirectoryChoice[] = [];
  for await (const page of directoryPages(graph, path, params, kind === "entra-group" ? { ConsistencyLevel: "eventual" } : undefined)) {
    for (const row of page) {
      if (kind !== "intune-scope-tag" || row.displayName?.toLowerCase().includes(term.toLowerCase())) {
        matches.push(directoryChoice(row));
      }
      if (matches.length === 20) return matches;
    }
  }
  return matches;
}
