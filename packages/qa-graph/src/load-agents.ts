import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { load as parseYaml } from "js-yaml";

import type { GraphHttpMethod, GraphOperation } from "@openadminos/agent-sdk";

export interface AgentManifest {
  id: string;
  slug: string;
  name: string;
  scopes: string[];
  /** As declared in the manifest. Absent when the manifest omits it. */
  services?: string[];
  mode: "read" | "write";
  graphOperations: GraphOperation[];
  manifestPath: string;
}

export function loadAgentManifests(): AgentManifest[] {
  const agentsRoot = findAgentsRoot();
  return readdirSync(agentsRoot)
    .map((entry) => join(agentsRoot, entry))
    .filter((entryPath) => statSync(entryPath).isDirectory())
    .filter((agentDir) => {
      try {
        return statSync(join(agentDir, "manifest.yaml")).isFile();
      } catch {
        return false;
      }
    })
    .map((agentDir) => parseManifest(join(agentDir, "manifest.yaml")))
    .sort((left, right) => left.slug.localeCompare(right.slug));
}

interface ParsedSkill {
  format?: string;
  settings?: {
    method?: string;
    path?: string;
    select?: unknown;
    scopes?: unknown;
    optionalScopes?: unknown;
    kind?: string;
    actionTemplate?: { request?: { method?: string; path?: string } };
  };
  detail?: string;
}

interface ParsedManifest {
  descriptor?: {
    id?: string;
    name?: string;
    mode?: string;
    services?: unknown;
  };
  skills?: ParsedSkill[];
  execution?: { kind?: string };
}

function parseManifest(manifestPath: string): AgentManifest {
  const raw = parseYaml(readFileSync(manifestPath, "utf8")) as ParsedManifest;
  const descriptor = raw?.descriptor ?? {};
  const skills = Array.isArray(raw?.skills) ? raw.skills : [];

  const scopes = new Set<string>();
  const graphOperations: GraphOperation[] = [];
  const visit = (list: ParsedSkill[] | undefined): void => {
    if (!Array.isArray(list)) return;
    for (const skill of list) {
      const skillScopes = skill?.settings?.scopes;
      if (Array.isArray(skillScopes)) {
        for (const scope of skillScopes) {
          if (typeof scope === "string") scopes.add(scope);
        }
      }
      if (skill?.format === "graph" && skill.settings) {
        const method = skill.settings.method;
        const path = skill.settings.path;
        if (isGraphMethod(method) && typeof path === "string") {
          const op: GraphOperation = { method, path };
          if (Array.isArray(skill.settings.optionalScopes)) op.optionalScopes = skill.settings.optionalScopes.filter((scope): scope is string => typeof scope === "string");
          const select = skill.settings.select;
          if (Array.isArray(select)) {
            const stringSelect = select.filter((item): item is string => typeof item === "string");
            if (stringSelect.length > 0) op.select = stringSelect;
          }
          if (typeof skill.detail === "string" && skill.detail.length > 0) {
            op.notes = skill.detail;
          }
          graphOperations.push(op);
        }
      }
      if (raw.execution?.kind === "script" && skill?.format === "write" && skill.settings?.kind === "graph-write") {
        const request = skill.settings.actionTemplate?.request;
        if (isGraphMethod(request?.method) && typeof request.path === "string") {
          graphOperations.push({ method: request.method, path: request.path });
        }
      }
      if (skill?.format === "map" && skill.settings) {
        const inner = (skill.settings as { do?: unknown }).do;
        if (Array.isArray(inner)) visit(inner as ParsedSkill[]);
      }
    }
  };
  visit(skills);

  const id = typeof descriptor.id === "string" ? descriptor.id : "";
  return {
    id,
    slug: id,
    name: typeof descriptor.name === "string" ? descriptor.name : id,
    scopes: [...scopes],
    ...(Array.isArray(descriptor.services)
      ? { services: descriptor.services.filter((entry): entry is string => typeof entry === "string") }
      : {}),
    mode: descriptor.mode === "write" ? "write" : "read",
    graphOperations,
    manifestPath,
  };
}

function isGraphMethod(value: unknown): value is GraphHttpMethod {
  return (
    value === "GET" ||
    value === "POST" ||
    value === "PATCH" ||
    value === "PUT" ||
    value === "DELETE"
  );
}

function findAgentsRoot(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [process.cwd(), here];
  for (const start of candidates) {
    let current = resolve(start);
    while (true) {
      const candidate = join(current, "agents");
      try {
        if (statSync(candidate).isDirectory()) {
          return candidate;
        }
      } catch {
        // not a directory; keep walking
      }
      const parent = dirname(current);
      if (parent === current) break;
      current = parent;
    }
  }
  throw new Error("Unable to locate the root agents folder.");
}
