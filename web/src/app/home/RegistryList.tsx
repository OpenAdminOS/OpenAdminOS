"use client";

import { useState } from "react";

import type { RegistryAgent } from "./agents";
import styles from "./Landing.module.css";

const modes = { all: "All agents", read: "Read-only", write: "Write" } as const;

export function RegistryList({ agents }: { agents: readonly RegistryAgent[] }) {
  const [filter, setFilter] = useState<keyof typeof modes>("all");
  const filtered = agents.filter((agent) => filter === "all" || agent.mode === filter);
  const limit = 9;

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 [@media(scripting:none)]:hidden">
        <div
          role="group"
          aria-label="Filter by agent access"
          className="inline-flex rounded-xl border border-brand-line p-1 max-[20rem]:w-full max-[20rem]:flex-col"
        >
          {(Object.keys(modes) as (keyof typeof modes)[]).map((mode) => (
            <button
              type="button"
              key={mode}
              aria-pressed={filter === mode}
              onClick={() => setFilter(mode)}
              className="rounded-lg px-3 py-2 text-sm text-brand-muted hover:bg-brand-hover aria-pressed:bg-brand-ink aria-pressed:text-brand-on-ink sm:px-5"
            >
              {modes[mode]}
            </button>
          ))}
        </div>
        <span className="sr-only text-sm text-brand-muted sm:not-sr-only" aria-live="polite">
          {filtered.length} {filtered.length === 1 ? "agent" : "agents"}
        </span>
      </div>
      <div className="overflow-hidden rounded-[14px] border border-brand-line">
        <div aria-hidden className={`${styles.registryRow} bg-brand-surface py-3 text-sm text-brand-muted`}>
          <span>Agent</span>
          <span>Access</span>
          <span className="max-lg:hidden">Graph permissions</span>
        </div>
        {filtered.slice(0, limit).map((agent) => (
          <AgentRow key={agent.name} agent={agent} />
        ))}
        {filtered.length > limit ? (
          <details key={filter} className="group/list border-t border-brand-line">
            <summary className="cursor-pointer list-none p-4 text-center text-sm font-medium hover:bg-brand-hover focus-visible:-outline-offset-2 [&::-webkit-details-marker]:hidden">
              <span className="group-open/list:hidden">Show all {filtered.length} agents</span>
              <span className="hidden group-open/list:inline">Show fewer agents</span>
            </summary>
            {filtered.slice(limit).map((agent) => (
              <AgentRow key={agent.name} agent={agent} />
            ))}
          </details>
        ) : null}
      </div>
    </div>
  );
}

function AgentRow({ agent }: { agent: RegistryAgent }) {
  return (
    <details className="group border-t border-brand-line open:bg-brand-raised">
      <summary
        className={`${styles.registryRow} cursor-pointer list-none py-5 text-sm hover:bg-brand-hover focus-visible:-outline-offset-2 sm:text-base [&::-webkit-details-marker]:hidden`}
      >
        <span className="font-medium">{agent.name}</span>
        <span
          className={`flex items-center gap-2 text-sm ${agent.mode === "write" ? "text-brand-warn" : "text-brand-ok"}`}
        >
          <span className="size-1.5 rounded-full bg-current" />
          {modes[agent.mode]}
        </span>
        <span className="truncate font-mono text-xs text-brand-muted max-lg:hidden">
          {agent.scopes[0] ?? "None"}
          {agent.scopes.length > 1 ? ` +${agent.scopes.length - 1}` : ""}
        </span>
        <span
          aria-hidden
          className="text-center text-xl font-light transition-transform group-open:rotate-45"
        >
          +
        </span>
      </summary>
      <div className="px-4 pb-6 text-sm leading-6 text-brand-muted sm:px-6">
        <p className="max-w-3xl">{agent.description}</p>
        <p className="mt-4 font-medium text-brand-ink">Required Graph permissions</p>
        {agent.scopes.length ? (
          <ul className="mt-1 break-all font-mono text-xs leading-6">
            {agent.scopes.map((scope) => (
              <li key={scope}>{scope}</li>
            ))}
          </ul>
        ) : (
          <p>None</p>
        )}
      </div>
    </details>
  );
}
