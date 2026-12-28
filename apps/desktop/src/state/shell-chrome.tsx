import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

export const SIDEBAR_COLLAPSED_KEY = "openadminos:sidebar-collapsed:v1";

interface ShellChromeContextValue {
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
  toggleSidebar: () => void;
  titleTarget: HTMLElement | null;
  actionsTarget: HTMLElement | null;
  setTitleTarget: (target: HTMLElement | null) => void;
  setActionsTarget: (target: HTMLElement | null) => void;
}

const ShellChromeContext = createContext<ShellChromeContextValue | undefined>(undefined);

function savedPreference(): boolean | null {
  const stored = localStorage.getItem(SIDEBAR_COLLAPSED_KEY);
  if (stored === "true") return true;
  if (stored === "false") return false;
  return null;
}

export function ShellChromeProvider({ children }: { children: ReactNode }) {
  const [preference, setCollapsed] = useState(savedPreference);
  const [narrow, setNarrow] = useState(() => window.innerWidth < 1000);
  const collapsed = preference ?? narrow;
  const focusToggle = useRef(false);
  const [titleTarget, setTitleTarget] = useState<HTMLElement | null>(null);
  const [actionsTarget, setActionsTarget] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (preference !== null) {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(preference));
      return;
    }
    const resize = () => setNarrow(window.innerWidth < 1000);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [preference]);

  useLayoutEffect(() => {
    if (!focusToggle.current) return;
    focusToggle.current = false;
    document.getElementById(collapsed ? "expand-sidebar" : "collapse-sidebar")?.focus();
  }, [collapsed]);

  const value = useMemo<ShellChromeContextValue>(
    () => ({
      collapsed,
      setCollapsed,
      toggleSidebar: () => {
        // Only move focus when the current control is about to disappear.
        focusToggle.current = Boolean(document.activeElement?.matches("#expand-sidebar, .app-sidebar *"));
        setCollapsed(!collapsed);
      },
      titleTarget,
      actionsTarget,
      setTitleTarget,
      setActionsTarget,
    }),
    [actionsTarget, collapsed, titleTarget],
  );
  return <ShellChromeContext.Provider value={value}>{children}</ShellChromeContext.Provider>;
}

export function useShellChrome(): ShellChromeContextValue {
  const value = useContext(ShellChromeContext);
  if (!value) throw new Error("useShellChrome must be used within ShellChromeProvider.");
  return value;
}

export function useShellChromeOptional(): ShellChromeContextValue | undefined {
  return useContext(ShellChromeContext);
}

export function TopBarTitle({ children }: { children: ReactNode }) {
  const shell = useShellChromeOptional();
  return shell?.titleTarget ? createPortal(children, shell.titleTarget) : <>{children}</>;
}

export function TopBarActions({ children }: { children: ReactNode }) {
  const shell = useShellChromeOptional();
  return shell?.actionsTarget ? createPortal(children, shell.actionsTarget) : <>{children}</>;
}
