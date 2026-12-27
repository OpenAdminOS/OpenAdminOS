export const DESKTOP_PROTOCOL_VERSION = "2025-06-18";
export const DESKTOP_EVENT_METHOD = "notifications/oaos/event";
export const DESKTOP_TOOLS = [
  "desktop_list_windows", "desktop_list_displays", "desktop_window", "desktop_snapshot", "desktop_find", "desktop_capture", "desktop_focus",
  "desktop_invoke", "desktop_select", "desktop_type", "desktop_wait", "desktop_read", "desktop_read_table",
  "desktop_batch", "desktop_file_dialog", "desktop_list_processes", "desktop_shortcut", "desktop_clipboard",
  "desktop_key", "desktop_scroll", "desktop_list_apps", "desktop_launch",
] as const;

export interface DesktopHello {
  oaos: "hello";
  nonce: string;
  blockedApps: string[];
  parentPid: number;
  allowBrowserPicks?: true;
}

export type DesktopEvent =
  | { type: "real-input"; device: "keyboard" | "mouse" }
  | { type: "session-locked" | "session-disconnected" | "overlay-stop" }
  | { type: "target-closed"; windowId: string }
  | { type: "log"; level: "error"; code: string; message: string };

export interface DesktopRpcError {
  code: number;
  message: string;
  data: { code: string };
}

export type DesktopParentNotification =
  | { jsonrpc: "2.0"; method: "notifications/initialized" | "notifications/oaos/overlay-clear" | "notifications/oaos/stop" }
  | { jsonrpc: "2.0"; method: "notifications/oaos/overlay"; params: { windowId: string } };

export const MACOS_INSPECTION_TOOLS = ["desktop_element_at_point", "desktop_get_selection"] as const;

export interface DesktopRect { x: number; y: number; width: number; height: number }
export interface DesktopPickedElement {
  windowId: string;
  bounds: DesktopBounds;
  windowBounds: DesktopBounds;
  clickPoint: { x: number; y: number };
  appName: string;
  appIconPng?: string;
  parents: { role: string; name: string }[];
  role: string;
  secure?: boolean;
  name?: string;
  title?: string;
  value?: string;
}

export interface DesktopBounds { left: number; top: number; right: number; bottom: number }
export interface DesktopDisplays {
  coordinateSpace: "pixels" | "points";
  displays: {
    id: string;
    primary: boolean;
    bounds: DesktopBounds;
    workArea: DesktopBounds;
    scale: number;
    effectiveDpi?: number;
    orientation: "landscape" | "portrait";
  }[];
}
export interface DesktopWindow {
  id: string;
  title: string;
  processImage: string;
  appName?: string;
  signerSubject?: string;
  elevated: boolean;
  bounds: DesktopBounds;
  available: boolean;
  restorable?: boolean;
}

export interface DesktopElement {
  id: number;
  parentId?: number;
  role: string;
  name: string;
  value?: string;
  states: { enabled: boolean; focused: boolean; selected?: boolean; expanded?: boolean; toggled?: boolean; default?: boolean; scrollHorizontal?: boolean; scrollVertical?: boolean };
  bounds: DesktopBounds;
  secure: boolean;
  nameClipped?: boolean;
  valueClipped?: boolean;
  itemPath?: string;
  explorerNavigation?: boolean;
  fileName?: string;
  extension?: string;
  itemType?: string;
  fileKind?: "folder" | "file" | "shortcut" | "alias" | "symlink";
}

export interface DesktopSnapshot {
  windowId: string;
  elements: DesktopElement[];
  truncated: boolean;
  snapshotId?: string;
  diff?: {
    baseSnapshotId: string;
    idOffset: number;
    elementCount: number;
    patches: { index: number; element: DesktopElement }[];
  };
}
export interface DesktopCapture { mimeType: "image/png"; png: string; width: number; height: number; outline?: DesktopBounds | null }
export interface DesktopApp { appId: string; name: string; image?: string; shortcutArguments?: boolean }
type DesktopActionResult = { ok: true; archiveEntries?: string[]; truncated?: boolean };
export interface DesktopToolDefinition { name: string; description: string; inputSchema: object }

export type DesktopKey =
  | "Enter" | "Tab" | "Shift+Tab" | "Escape" | "Left" | "Right" | "Up" | "Down"
  | "Home" | "End" | "PageUp" | "PageDown" | "Space" | "Delete" | "Backspace";

type WindowArgs = { windowId: string };
type SnapshotScope = { parentElementId?: number; maxDepth?: number };
type ElementArgs = WindowArgs & { elementId: number };
export const DESKTOP_WINDOW_ACTIONS = ["minimize", "maximize", "restore", "set-bounds", "close"] as const;
type WindowOperation = WindowArgs & {
  action: typeof DESKTOP_WINDOW_ACTIONS[number];
  x?: number;
  y?: number;
  width?: number;
  height?: number;
};

export const DESKTOP_BATCH_READS = ["snapshot", "text", "dialog"] as const;
export type DesktopBatchRead = typeof DESKTOP_BATCH_READS[number];
type WindowText = { source: "accessibility" | "article" | "ocr"; text: string; truncated: boolean };
type DialogPresence = { present: boolean; truncated: boolean };

export interface DesktopToolArgs {
  desktop_list_windows: Record<string, never>;
  desktop_list_displays: Record<string, never>;
  desktop_window: WindowOperation;
  desktop_snapshot: WindowArgs & SnapshotScope & { mode?: "full" | "auto" | "diff"; baseSnapshotId?: string };
  desktop_find: WindowArgs & SnapshotScope & { text?: string; role?: string; match?: "contains" | "exact" | "regex"; timeoutMs?: number };
  desktop_wait: WindowArgs & { text?: string; role?: string; condition?: "present" | "absent"; timeoutMs?: number };
  desktop_read: WindowArgs & { parentElementId?: number; source?: "accessibility" | "article" | "ocr" };
  desktop_read_table: ElementArgs;
  desktop_capture: WindowArgs & { outline?: number; rect?: DesktopRect; x?: number; y?: number; width?: number; height?: number };
  desktop_list_processes: Record<string, never>;
  desktop_batch: WindowArgs & { reads: DesktopBatchRead[] };
  desktop_file_dialog: WindowArgs;
  desktop_shortcut: WindowArgs & { action: "find" | "select-all" };
  desktop_clipboard: WindowArgs & { action: "read" | "write"; text?: string };
  desktop_focus: WindowArgs;
  desktop_invoke: ElementArgs;
  desktop_select: ElementArgs;
  desktop_type: ElementArgs & { text: string; clearFirst?: boolean };
  desktop_key: WindowArgs & { key: DesktopKey; confirmedElementId?: number };
  desktop_scroll: WindowArgs & { elementId?: number; direction: "up" | "down" | "left" | "right" };
  desktop_list_apps: Record<string, never>;
  desktop_launch: { appId: string };
}

export interface DesktopToolResults {
  desktop_list_windows: DesktopWindow[];
  desktop_list_displays: DesktopDisplays;
  desktop_window: { ok: true };
  desktop_snapshot: DesktopSnapshot;
  desktop_find: DesktopSnapshot;
  desktop_wait: DesktopSnapshot;
  desktop_read: WindowText;
  desktop_read_table: { rows: (string | null)[][]; truncated: boolean };
  desktop_capture: DesktopCapture;
  desktop_list_processes: { processes: { pid: number; image: string; windowCount: number }[] };
  desktop_batch: WindowArgs & { snapshot?: DesktopSnapshot; text?: WindowText; dialog?: DialogPresence };
  desktop_file_dialog: WindowArgs & { dialog: DialogPresence };
  desktop_shortcut: { ok: true };
  desktop_clipboard: { text: string; truncated: boolean } | { ok: true };
  desktop_focus: { ok: true };
  desktop_invoke: DesktopActionResult;
  desktop_select: { ok: true };
  desktop_type: { ok: true; replaced?: true };
  desktop_key: DesktopActionResult;
  desktop_scroll: { ok: true };
  desktop_list_apps: DesktopApp[];
  desktop_launch: { ok: true };
}
