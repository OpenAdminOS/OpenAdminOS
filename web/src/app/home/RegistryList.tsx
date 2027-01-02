"use client";

import { useRef, useState } from "react";

import type { RegistryAgent } from "./agents";
import styles from "./Landing.module.css";
import { searchRegistry } from "./registry-search";

const modes = { all: "All agents", read: "Read-only", write: "Write" } as const;

export function RegistryList({ agents }: { agents: readonly RegistryAgent[] }) {
  const [filter, setFilter] = useState<keyof typeof modes>("all");
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const filtered = searchRegistry(agents, filter, query);
  const limit = query.trim() ? filtered.length : 9;

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-4 [@media(scripting:none)]:hidden">
        <label className="flex min-h-12 min-w-0 flex-[1_1_21rem] items-center gap-3 rounded-xl border border-brand-line px-4 focus-within:border-brand-focus">
          <svg
            aria-hidden
            className="size-5 shrink-0 text-brand-muted"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
          >
            <circle cx="10" cy="10" r="7" />
            <path d="m15 15 6 6" />
          </svg>
          <input
            ref={search}
            type="search"
            autoComplete="off"
            aria-label="Search agents by name, task, service or Graph permission"
            placeholder="Search agents"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="w-full min-w-0 py-2 placeholder:text-brand-faint focus:outline-none"
          />
        </label>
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
              className="rounded-lg px-3 py-2 text-sm font-medium text-brand-muted hover:bg-brand-hover aria-pressed:bg-brand-ink aria-pressed:text-brand-on-ink sm:px-5"
            >
              {modes[mode]}
            </button>
          ))}
        </div>
        <span className="min-w-[5rem] font-mono text-xs text-brand-muted sm:text-right" aria-live="polite">
          {filtered.length} {filtered.length === 1 ? "agent" : "agents"}
        </span>
      </div>
      <div className="overflow-hidden rounded-[14px] border border-brand-line">
        <div aria-hidden className={`${styles.registryRow} bg-brand-surface py-3 text-sm text-brand-muted`}>
          <span>Agent</span>
          <span>Access</span>
          <span className="max-lg:hidden">Graph permissions</span>
        </div>
        {filtered.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <p>No agents match these filters.</p>
            <button
              type="button"
              className="mt-3 py-2 text-sm font-medium underline underline-offset-4"
              onClick={() => {
                setQuery("");
                setFilter("all");
                search.current?.focus();
              }}
            >
              Clear filters
            </button>
          </div>
        ) : null}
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
