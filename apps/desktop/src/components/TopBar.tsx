import { useNavigate } from "react-router";

import { chatToolHosts, useAppState, useDataBoundary, useShellChrome } from "../state";
import { MICROSOFT_ADMIN_HOST } from "../copy";
import { sophosToolHost } from "../state/data-boundary";
import { IconChat, IconChevronRight, IconCloud, IconLock, IconSettings } from "./icons";
import { EnterpriseStatusChip } from "./EnterpriseStatusChip";
import { DeviceControlStatus } from "./DeviceControlStatus";
import { OrganizationSwitcher } from "./OrganizationSwitcher";
import { Tooltip } from "./ui";

export function TopBar({ inert = false }: { inert?: boolean }) {
  const navigate = useNavigate();
  const platform = window.openAdminOS?.platform;
  const { collapsed, toggleSidebar, setTitleTarget, setActionsTarget } = useShellChrome();
  const { boundary } = useDataBoundary();
  const { state } = useAppState();
  // The chip keeps the destination and reference count on one line at narrow widths.
  const hosts = boundary.kind !== "none" && boundary.toolHosts ? chatToolHosts(state) : [];
  const referenceCount = hosts.filter(host => host !== MICROSOFT_ADMIN_HOST).length;
  const sophosHost = boundary.kind !== "none" && boundary.toolHosts ? sophosToolHost(state) : undefined;
  const draggable = platform === "macos" || platform === "windows";

  const newConversation = () => {
    navigate("/chat?new=1");
  };

  return (
    <header
      inert={inert}
      aria-label="Current organization, provider, and data boundary"
      className={`flex shrink-0 flex-col border-b border-[var(--color-border-soft)] min-[1150px]:flex-row min-[1150px]:flex-wrap ${platform === "windows" ? "min-[1150px]:pr-[140px]" : ""}`}
    >
      {/* Keep the title row at its preferred width when session status needs to wrap. */}
      <div
        className={`app-topbar relative flex h-[52px] min-w-0 flex-none items-center bg-[var(--color-bg)] px-3 min-[1150px]:flex-[1_1_max-content] ${draggable ? "app-region-drag" : ""} ${platform === "windows" ? "max-[1149px]:pr-[140px]" : ""}`}
      >
        <div className={`app-region-no-drag flex min-w-0 max-w-[52%] items-center gap-1 max-sm:max-w-[45%] sm:max-w-none ${collapsed && platform === "macos" ? "pl-[76px]" : ""}`}>
          {collapsed ? (
            <>
              <Tooltip content="Expand sidebar" side="bottom">
                <button
                  type="button"
                  id="expand-sidebar"
                  aria-label="Expand sidebar"
                  onClick={toggleSidebar}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[var(--color-text-muted)] hover:bg-[var(--color-hover)] hover:text-[var(--color-text)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                >
                  <IconChevronRight size={14} />
                </button>
              </Tooltip>
              <Tooltip content="New chat" side="bottom">
                <button
                  type="button"
                  aria-label="New chat"
                  onClick={newConversation}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[var(--color-text-muted)] hover:bg-[var(--color-hover)] hover:text-[var(--color-text)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                >
                  <IconChat size={14} />
                </button>
              </Tooltip>
            </>
          ) : null}
          <OrganizationSwitcher />
        </div>
        <div ref={setTitleTarget} className="app-region-no-drag pointer-events-auto min-w-0 flex-1 truncate px-4 text-center text-sm max-sm:px-0 font-medium text-[var(--color-text-soft)]" />
        <div className="flex min-w-0 shrink items-center gap-2 max-sm:max-w-[55%]">
          <div ref={setActionsTarget} className="app-region-no-drag flex shrink-0 items-center gap-1" />
          <EnterpriseStatusChip />
          <Tooltip content={boundary.tooltip} side="bottom" className="min-w-0">
            {boundary.kind === "none" ? (
              <button
                type="button"
                onClick={() => navigate("/settings/providers")}
                className="app-region-no-drag flex h-8 min-w-0 max-w-[390px] items-center gap-1.5 rounded-[8px] bg-[var(--color-warning-soft)] px-2 text-xs text-[var(--color-warning)] hover:bg-[var(--color-hover)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
              >
                <IconSettings size={11} className="shrink-0" />
                <span className="truncate">{boundary.label}</span>
              </button>
            ) : (
              <span
                role="status"
                aria-label={`${boundary.label}${boundary.model ? ` · ${boundary.model}` : ""}${boundary.toolHosts ? ` · ${boundary.toolHosts}` : ""}${boundary.kind === "local" && boundary.note ? ` · ${boundary.note}` : ""}${boundary.kind === "hosted" && boundary.redactionNote ? ` · ${boundary.redactionNote}` : ""}`}
                tabIndex={0}
                className={`app-region-no-drag flex h-8 min-w-0 max-w-[520px] items-center gap-1.5 rounded-[8px] px-2 text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)] ${
                  boundary.kind === "hosted"
                    ? "bg-[var(--color-warning-soft)] text-[var(--color-warning)]"
                    : "text-[var(--color-text-soft)]"
                }`}
              >
                {boundary.kind === "local" ? <IconLock size={11} className="shrink-0" /> : <IconCloud size={11} className="shrink-0" />}
                <span className="min-w-0 truncate">
                  {boundary.label}
                  {boundary.kind === "local" && boundary.note ? (
                    <span className="hidden text-[var(--color-text-muted)] min-[1100px]:inline"> · {boundary.note}</span>
                  ) : null}
                </span>
                {boundary.kind === "hosted" && boundary.redactionNote ? (
                  <span className="hidden shrink-0 min-[1100px]:inline">· {boundary.redactionNote}</span>
                ) : null}
                {hosts.includes(MICROSOFT_ADMIN_HOST) ? <span className="shrink-0 text-[var(--color-text-muted)]">{MICROSOFT_ADMIN_HOST}</span> : null}
                {sophosHost ? <span className="truncate text-[var(--color-text-muted)]">{sophosHost}</span> : null}
                {/* One short line at every width: the model and the host list are in the name and tooltip. */}
                {referenceCount > 0 ? (
                  <span data-testid="boundary-reference-count" className="shrink-0 whitespace-nowrap text-[var(--color-text-muted)]">
                    {`+${referenceCount} reference${referenceCount === 1 ? "" : "s"}`}
                  </span>
                ) : null}
              </span>
            )}
          </Tooltip>
        </div>
      </div>
      <DeviceControlStatus />
    </header>
  );
}
