import { novaHint } from "../shared/nova-keyboard";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  IconActivity,
  IconAgents,
  IconBolt,
  IconCache,
  IconChanges,
  IconAgentTeam,
  IconChat,
  IconCheck,
  IconConnectors,
  IconHardDrive,
  IconMarketplace,
  IconPlay,
  IconSearch,
  IconSettings,
  IconShield,
  IconSparkle,
} from "./icons";
import { useAppState } from "../state";
import { SETTINGS_ITEMS, SETTINGS_SECTIONS, userFacingErrorReason } from "../copy";
import { formatAgentDisplayName } from "../shared/agent-display";
import { registerOverlay } from "../shared/overlay-stack";
import { openNovaPanel, openNovaShortcut } from "../shared/nova-panel";
import { Kbd } from "./ui";
import { isPortableSkill, type IntuneChatConversation, type WorkspaceSummary } from "../shared/openAdminOS";
import {
  THEMES,
  setAppearance as applyAppearance,
  useAppearance,
} from "../styles/appearance";

interface PaletteItem {
  id: string;
  label: string;
  hint?: string;
  keywords?: readonly string[];
  group: "Agents" | "Hub" | "Navigate" | "Actions" | "Conversations" | "Workspaces";
  icon: React.ReactNode;
  shortcut?: string;
  matchesActiveQuery?: boolean;
  action: () => void | Promise<void>;
}

export function CommandPalette({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const { state, loading } = useAppState();
  const { theme: activeTheme } = useAppearance();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [actionError, setActionError] = useState<string | null>(null);
  const [recentConversations, setRecentConversations] = useState<IntuneChatConversation[]>([]);
  const [conversationSearchResult, setConversationSearchResult] = useState<{
    query: string;
    tenantId: string | undefined;
    conversations: IntuneChatConversation[];
  } | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const overlayIdRef = useRef(`command-palette-${window.crypto.randomUUID()}`);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const items: PaletteItem[] = useMemo(() => {
    const go = (path: string) => () => {
      // When navigating, let the destination focus its heading or selected setting.
      returnFocusRef.current = null;
      navigate(path);
      onClose();
    };
    const normalizedQuery = query.trim().toLocaleLowerCase();
    const currentConversationSearch =
      normalizedQuery && conversationSearchResult?.query === normalizedQuery &&
      conversationSearchResult.tenantId === state.activeTenantId
        ? conversationSearchResult
        : null;
    const displayedConversations = (normalizedQuery ? currentConversationSearch?.conversations ?? [] : recentConversations)
      .filter(chat => !chat.tenantId || chat.scopeKind === "multi-tenant" || chat.tenantId === state.activeTenantId);
    return [
      ...state.installedAgents.map((a) => ({
        id: `agent-${a.id}`,
        label: formatAgentDisplayName(a),
        hint: `${a.mode === "write" ? "Write" : "Read-only"} · ${a.version}`,
        group: "Agents" as const,
        icon:
          a.mode === "write" ? (
            <IconBolt size={13} className="text-[var(--color-warning)]" />
          ) : (
            <IconShield size={13} className="text-[var(--color-text-soft)]" />
          ),
        shortcut: "↵ Open",
        action: go(`/agents/${a.slug}`),
      })),
      ...state.installedAgents.map((agent) => ({
        id: `run-agent-${agent.id}`,
        label: agent.mode === "write" ? `Prepare changes with ${formatAgentDisplayName(agent)}` : `Run ${formatAgentDisplayName(agent)}`,
        hint: isPortableSkill(agent.slug) ? "Review your question and choose an on-device model"
          : agent.mode === "write" ? "Review required before changes" : "Run in the active organization with the current provider",
        group: "Actions" as const,
        icon: <IconPlay size={13} className="text-[var(--color-accent)]" />,
        action: go(`/agents/${encodeURIComponent(agent.slug)}/confirm`),
      })),
      {
        id: "act-new-chat",
        label: "New chat",
        hint: "Start a local conversation",
        group: "Actions",
        icon: <IconChat size={13} className="text-[var(--color-accent)]" />,
        action: go("/chat?new=1"),
      },
      ...THEMES.map((theme) => ({
        id: `act-theme-${theme.id}`,
        label: `Theme: ${theme.label}`,
        hint: `${theme.id === activeTheme ? "Current · " : ""}${
          theme.mode === "system"
            ? "Follows system"
            : theme.mode === "dark"
              ? "Dark"
              : "Light"
        }`,
        group: "Actions" as const,
        icon:
          theme.id === activeTheme ? (
            <IconCheck size={13} className="text-[var(--color-accent)]" />
          ) : (
            <IconSettings size={13} className="text-[var(--color-text-soft)]" />
          ),
        action: () => {
          applyAppearance(theme.id);
          onClose();
        },
      })),
      ...displayedConversations.map((conversation) => {
        const match = conversation.searchMatch;
        const date = match ? new Date(match.createdAt) : null;
        const when = date && Number.isFinite(date.getTime()) ? date.toLocaleDateString() + " · " : "";
        return {
          id: `chat-${conversation.id}`,
          label: conversation.title,
          hint: match ? `${when}${match.role === "user" ? "You" : "Answer"} · ${match.excerpt}` :
            currentConversationSearch ? "Matching conversation" : "Recent conversation",
          group: "Conversations" as const,
          matchesActiveQuery: Boolean(currentConversationSearch),
          icon: <IconChat size={13} className="text-[var(--color-text-soft)]" />,
          action: go(`/chat/${encodeURIComponent(conversation.id)}` +
            (match ? `?message=${encodeURIComponent(match.messageId)}` : "")),
        };
      }),
      ...workspaces.map((workspace) => ({
        id: `workspace-${workspace.id}`,
        label: workspace.title,
        hint: workspace.tenantName ?? "Workspace",
        group: "Workspaces" as const,
        icon: <IconHardDrive size={13} className="text-[var(--color-text-soft)]" />,
        action: go(`/chat/workspaces/${encodeURIComponent(workspace.id)}`),
      })),
      {
        id: "nav-chat",
        label: "Go to Chat",
        group: "Navigate",
        icon: <IconChat size={13} className="text-[var(--color-accent)]" />,
        action: go("/chat"),
      },
      {
        id: "nav-agents",
        label: "Agents",
        group: "Navigate",
        icon: <IconAgents size={13} className="text-[var(--color-accent)]" />,
        action: go("/agents"),
      },
      {
        id: "nav-marketplace",
        label: "Marketplace",
        hint: "Agents and MCP tools to install",
        group: "Navigate",
        icon: <IconMarketplace size={13} className="text-[var(--color-accent)]" />,
        action: go("/marketplace"),
      },
      {
        id: "nav-connections",
        label: "Connections",
        hint: "Services, public references, where results go",
        group: "Navigate",
        icon: <IconConnectors size={13} className="text-[var(--color-accent)]" />,
        action: go("/connections"),
      },
      {
        id: "nav-office", label: "Agent Team", group: "Navigate",
        icon: <IconAgentTeam size={13} className="text-[var(--color-accent)]" />,
        action: go("/office"),
      },
      {
        id: "nav-changes",
        label: "Go to Changes",
        group: "Navigate",
        icon: <IconChanges size={13} className="text-[var(--color-accent)]" />,
        action: go("/changes"),
      },
      {
        id: "nav-runs",
        label: "Runs",
        group: "Navigate",
        icon: <IconActivity size={13} className="text-[var(--color-accent)]" />,
        action: go("/runs"),
      },
      {
        id: "nav-runs-review",
        label: "Runs: Needs review",
        group: "Navigate",
        icon: <IconActivity size={13} className="text-[var(--color-warning)]" />,
        action: go("/runs?status=review#needs-review"),
      },
      {
        id: "nav-runs-failed",
        label: "Runs: Failed across all organizations",
        group: "Navigate",
        icon: <IconActivity size={13} className="text-[var(--color-danger)]" />,
        action: go("/runs?status=failed&tenant=all#history"),
      },
      {
        id: "nav-data",
        label: "Data",
        hint: "Open cache freshness, preload, and retention settings",
        group: "Navigate",
        icon: <IconCache size={13} className="text-[var(--color-accent)]" />,
        action: go("/settings/data"),
      },
      ...(state.tenants.length >= 2
        ? ([
            {
              id: "nav-fleet",
              label: "Changes: All tenants",
              group: "Navigate",
              icon: <IconChanges size={13} className="text-[var(--color-accent)]" />,
              action: go("/changes?scope=all"),
            },
          ] as PaletteItem[])
        : []),
      {
        id: "nav-workspaces",
        label: "Workspaces",
        group: "Navigate",
        icon: <IconHardDrive size={13} className="text-[var(--color-accent)]" />,
        action: go("/chat?panel=workspaces"),
      },
      {
        id: "nav-settings",
        label: "Open Settings",
        group: "Navigate",
        icon: <IconSettings size={13} className="text-[var(--color-accent)]" />,
        action: go("/settings"),
      },
      {
        id: "act-add-teammate",
        label: "Add teammate",
        hint: "Create a persistent assignment",
        group: "Actions",
        icon: <IconAgentTeam size={13} className="text-[var(--color-accent)]" />,
        action: go("/office?add=teammate"),
      },
      {
        id: "act-voice",
        label: "Open Voice",
        hint: `Nova voice assistant · Shortcut ${novaHint(state.novaRegisteredShortcut)}`,
        group: "Actions",
        icon: <IconSparkle size={13} className="text-[var(--color-accent)]" />,
        action: () => {
          onClose();
          openNovaPanel();
        },
      },
      ...(state.novaProfile?.shortcuts ?? []).map((shortcut) => ({
        id: `nova-shortcut-${shortcut.id}`,
        label: `Nova: run ${shortcut.name}`,
        hint: `Shortcut · ${shortcut.prompt}`,
        group: "Actions" as const,
        icon: <IconSparkle size={13} className="text-[var(--color-accent)]" />,
        action: () => {
          onClose();
          openNovaShortcut(shortcut.name);
        },
      })),
      ...SETTINGS_SECTIONS.map((entry) => ({
        id: `settings-section-${entry.id}`,
        keywords: entry.keywords,
        label: `Settings: ${entry.title}`,
        hint: entry.description,
        group: "Navigate" as const,
        icon: <IconSettings size={13} className="text-[var(--color-accent)]" />,
        action: go(`/settings/${entry.id}`),
      })),
      ...Object.entries(SETTINGS_ITEMS).map(([id, entry]) => ({
        id: `settings-item-${id}`,
        keywords: entry.keywords,
        label: entry.title,
        hint: `Settings · ${entry.description}`,
        group: "Navigate" as const,
        icon: <IconSettings size={13} className="text-[var(--color-text-soft)]" />,
        action: go(`/settings/${entry.section}?target=${id}`),
      })),
      ...(state.installedAgents.length === 0
        ? ([
            {
              id: "act-browse-hub",
              label: "Browse agents to install",
              hint: "Install an agent before running",
              group: "Actions",
              icon: <IconMarketplace size={13} className="text-[var(--color-accent)]" />,
              action: go("/marketplace?kind=agents"),
            },
          ] as PaletteItem[])
        : []),
    ];
  }, [activeTheme, conversationSearchResult, navigate, onClose, query, recentConversations, state.activeTenantId, state.installedAgents, state.novaProfile?.shortcuts, state.novaRegisteredShortcut, state.tenants.length, workspaces]);

  const filtered = useMemo(() => {
    if (!query.trim()) return items;
    const q = query.trim().toLowerCase();
    return items.filter(
      (i) =>
        i.matchesActiveQuery ||
        i.label.toLowerCase().includes(q) ||
        i.hint?.toLowerCase().includes(q) ||
        i.keywords?.some((keyword) => keyword.toLowerCase().includes(q)) ||
        i.group.toLowerCase().includes(q),
    );
  }, [items, query]);

  const grouped = useMemo(() => {
    const order: PaletteItem["group"][] = ["Actions", "Conversations", "Workspaces", "Navigate", "Agents", "Hub"];
    const map: Record<string, PaletteItem[]> = {};
    for (const i of filtered) {
      if (!map[i.group]) map[i.group] = [];
      map[i.group].push(i);
    }
    return order.filter((g) => map[g]).map((g) => ({ group: g, items: map[g] }));
  }, [filtered]);

  // flat order for keyboard nav
  const flatList = grouped.flatMap((g) => g.items);

  useEffect(() => {
    if (open) {
      returnFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setQuery("");
      setActiveIndex(0);
      setActionError(null);
      setTimeout(() => inputRef.current?.focus(), 0);
      const unregister = registerOverlay({
        id: overlayIdRef.current,
        onEscape: () => onCloseRef.current(),
      });
      return () => {
        unregister();
        window.requestAnimationFrame(() => returnFocusRef.current?.focus());
      };
    }
    return undefined;
  }, [open]);

  useEffect(() => {
    const api = window.openAdminOS;
    if (!open || loading || !api) return;
    let cancelled = false;
    setRecentConversations([]);
    setWorkspaces([]);
    void Promise.all([api.listIntuneChatConversations(), api.listWorkspaces()])
      .then(([nextConversations, nextWorkspaces]) => {
        if (cancelled) return;
        setRecentConversations(nextConversations);
        setWorkspaces(nextWorkspaces);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setActionError(paletteError("Recent conversations and workspaces could not be loaded", error));
      });
    return () => {
      cancelled = true;
    };
  }, [open, loading, state.activeTenantId]);

  useEffect(() => {
    const api = window.openAdminOS;
    const search = query.trim();
    setConversationSearchResult(null);
    if (!open || loading || !api || !search) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void api
        .searchIntuneChatConversations(search)
        .then((conversations) => {
          if (!cancelled) {
            setConversationSearchResult({
              query: search.toLocaleLowerCase(),
              tenantId: state.activeTenantId,
              conversations,
            });
          }
        })
        .catch((error: unknown) => {
          if (!cancelled) {
            setActionError(paletteError("Conversation search failed", error));
          }
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, loading, query, state.activeTenantId]);

  useEffect(() => {
    setActiveIndex(0);
    setActionError(null);
  }, [query]);

  const runAction = (item: PaletteItem) => {
    setActionError(null);
    void Promise.resolve(item.action()).catch((error: unknown) => {
      setActionError(error instanceof Error ? error.message : String(error));
    });
  };

  const onPaletteKeyDown = (e: React.KeyboardEvent) => {
    if (e.defaultPrevented) return;
    if (e.key === "Escape") {
      // The overlay stack leaves Escape to expanded comboboxes. Here the
      // listbox is the palette itself, so dismiss the whole dialog.
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === "Tab") {
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]):not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      const first = focusable[0] ?? dialog;
      const last = focusable.at(-1) ?? dialog;
      const active = document.activeElement;
      if (
        focusable.length <= 1 ||
        (e.shiftKey && active === first) ||
        (!e.shiftKey && active === last)
      ) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, flatList.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Home") {
      e.preventDefault();
      setActiveIndex(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setActiveIndex(Math.max(0, flatList.length - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const item = flatList[activeIndex];
      if (item) runAction(item);
    }
  };

  useEffect(() => {
    const activeId = flatList[activeIndex]?.id;
    if (!activeId) return;
    const option = document.getElementById(`command-option-${activeId}`);
    const results = document.getElementById("command-palette-results");
    if (!(option instanceof HTMLElement) || !(results instanceof HTMLElement)) return;
    const optionTop = option.offsetTop;
    const optionBottom = optionTop + option.offsetHeight;
    if (optionTop < results.scrollTop) results.scrollTop = optionTop;
    else if (optionBottom > results.scrollTop + results.clientHeight) {
      results.scrollTop = optionBottom - results.clientHeight;
    }
  }, [activeIndex, flatList]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-x-0 bottom-0 top-[52px] z-[100] flex items-start justify-center px-6 pt-11"
      style={{ background: "rgba(10, 12, 16, 0.55)" }}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Command Palette"
        tabIndex={-1}
        className="w-full max-w-[620px] overscroll-contain overflow-hidden rounded-[16px] bg-[var(--color-bg-elevated)] shadow-[var(--shadow-modal)] ring-1 ring-[var(--color-border-strong)] animate-fade-in-scale"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onPaletteKeyDown}
      >
        <div className="flex h-14 items-center gap-3 border-b border-[var(--color-border-soft)] px-4">
          <IconSearch size={15} className="text-[var(--color-text-muted)]" />
          <label htmlFor="command-palette-search" className="sr-only">
            Search commands, agents, or pages
          </label>
          <input
            id="command-palette-search"
            name="command-palette-search"
            type="search"
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a command, agent name, or page…"
            autoComplete="off"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-results"
            aria-autocomplete="list"
            aria-activedescendant={
              flatList[activeIndex] ? `command-option-${flatList[activeIndex]!.id}` : undefined
            }
            className="flex-1 bg-transparent text-md text-[var(--color-text)] placeholder:text-[var(--color-text-placeholder)] focus:outline-none"
          />
          <Kbd>esc</Kbd>
        </div>

        {actionError && (
          <div
            role="alert"
            className="mx-3 mt-3 rounded-lg bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)] ring-1 ring-[var(--color-danger)]/25"
          >
            {actionError}
          </div>
        )}

        <div
          id="command-palette-results"
          role="listbox"
          aria-label="Command results"
          className="max-h-[440px] overscroll-contain overflow-y-auto py-1"
        >
          {grouped.length === 0 && (
            <div role="status" className="px-4 py-8 text-center text-base text-[var(--color-text-muted)]">
              No matches for “{query}”. Try a page, setting, or agent name.
            </div>
          )}
          {grouped.map((g) => (
            <div key={g.group} className="px-1.5 py-1">
              <div className="px-3 pb-1 pt-2 text-xs font-medium text-[var(--color-text-muted)]">
                {g.group}
              </div>
              {g.items.map((it) => {
                const flatIdx = flatList.indexOf(it);
                const isActive = flatIdx === activeIndex;
                return (
                  <button
                    key={it.id}
                    id={`command-option-${it.id}`}
                    role="option"
                    aria-selected={isActive}
                    tabIndex={-1}
                    onMouseEnter={() => setActiveIndex(flatIdx)}
                    onClick={() => runAction(it)}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors ${
                      isActive
                        ? "bg-[var(--color-surface-hover)]"
                        : "hover:bg-[var(--color-surface)]"
                    }`}
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--color-bg-raised)] ring-1 ring-[var(--color-border-soft)]">
                      {it.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-base text-[var(--color-text)]">
                        {it.label}
                      </span>
                      {it.hint && (
                        <span className="block truncate text-xs text-[var(--color-text-muted)]">
                          {it.hint}
                        </span>
                      )}
                    </span>
                    {isActive && (
                      <kbd className="rounded-md bg-[var(--color-accent-soft)] px-1.5 py-0.5 text-xs text-[var(--color-accent)]">
                        ↵
                      </kbd>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-[var(--color-border-soft)] bg-[var(--color-surface)] px-4 py-2.5 text-xs text-[var(--color-text-muted)]">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd> Navigate
            </span>
            <span className="inline-flex items-center gap-1">
              <Kbd>↵</Kbd> Select
            </span>
            <span className="inline-flex items-center gap-1">
              <Kbd>esc</Kbd> Close
            </span>
          </div>
          <span className="tabular-nums">{flatList.length} results</span>
        </div>
      </div>
    </div>
  );
}

function paletteError(action: string, error: unknown): string {
  const detail = userFacingErrorReason(error instanceof Error ? error.message : String(error));
  return `${action}.${detail ? ` ${detail}` : ""} Close and reopen Search to try again.`;
}
