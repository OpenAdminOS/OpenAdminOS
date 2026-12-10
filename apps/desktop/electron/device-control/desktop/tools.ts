import { z } from "zod";
import type { DeviceControlPlatform } from "../policy.js";
import { DESKTOP_BATCH_READS, DESKTOP_WINDOW_ACTIONS, type DesktopToolArgs } from "./protocol.js";

export const DESKTOP_ROUTING = "Use desktop tools only for questions about this device or when the admin asks to work in a desktop app. Prefer Graph and the cache for tenant questions.";
export function isDesktopCaptureTool(tool: string): boolean {
  return tool === "mcp__windows__desktop_capture" || tool === "mcp__macos__desktop_capture";
}
export const DESKTOP_WAITING = "Waiting for the admin to confirm this action in OpenAdminOS.";

const windowId = z.string().max(80);
const elementId = z.number().int().min(1).max(2147483647);
const window = { windowId };
const element = { windowId, elementId };
const snapshotScope = { parentElementId: elementId.optional(), maxDepth: z.number().int().min(1).max(12).optional() };
const coordinate = z.number().int().min(-100_000).max(100_000).optional();
const dimension = z.number().int().min(1).max(100_000).optional();
const accessibleText = z.strictObject({
  ...window, parentElementId: elementId.optional(), source: z.enum(["accessibility", "article"]).optional(),
}).describe("Read accessible text or an accessible document.");

// Mirrors the native ToolCatalog. Chat needs the schemas before the first call starts the helper.
export const desktopTools = {
  desktop_list_windows: z.strictObject({}).describe("List visible top-level windows."),
  desktop_list_displays: z.strictObject({}).describe("List active displays, work areas and scaling."),
  desktop_window: z.strictObject({
    ...window, action: z.enum(DESKTOP_WINDOW_ACTIONS),
    x: coordinate, y: coordinate, width: dimension, height: dimension,
  }).refine(({ action, x, y, width, height }) => {
    const geometry = [x, y, width, height];
    return action === "set-bounds" ? geometry.every(value => value !== undefined) : geometry.every(value => value === undefined);
  }).describe("Request a window state or bounds change, or ask the app to close the window. Set-bounds requires x, y, width and height in the units from desktop_list_displays."),
  desktop_capture: z.strictObject({
    ...window, outline: elementId.optional(),
    x: coordinate.unwrap().min(0).optional(), y: coordinate.unwrap().min(0).optional(), width: dimension, height: dimension,
  }).refine(({ x, y, width, height }) => {
    const geometry = [x, y, width, height];
    return geometry.every(value => value === undefined) || geometry.every(value => value !== undefined);
  }).describe("Capture one window or a window-relative region as an image. A region requires x, y, width and height in display units. Hosted models need the admin to share each capture."),
  desktop_snapshot: z.strictObject({
    ...window, ...snapshotScope, mode: z.enum(["full", "auto", "diff"]).optional(), baseSnapshotId: z.string().max(80).optional(),
  }).refine(({ parentElementId, maxDepth, mode, baseSnapshotId }) => {
    const incremental = mode === "auto" || mode === "diff";
    return incremental ? parentElementId === undefined && maxDepth === undefined : baseSnapshotId === undefined;
  }).describe("Read a window tree. For a diff, start with mode auto or diff, then pass the last snapshotId as baseSnapshotId. Add idOffset to retained IDs and parent IDs, resize to elementCount, and replace the indexed patches. Scoped reads use full mode."),
  desktop_find: z.strictObject({
    ...window, ...snapshotScope, text: z.string().max(256).optional(), role: z.string().max(80).optional(),
    match: z.enum(["contains", "exact", "regex"]).optional(), timeoutMs: z.number().int().min(1).max(3_000).optional(),
  }).refine(({ text, match }) => match === undefined || text !== undefined)
    .describe("Find elements by name, value or role in a fresh snapshot. Use a parentElementId from the latest read to limit the search to that subtree."),
  desktop_wait: z.strictObject({
    ...window, text: z.string().max(256).optional(), role: z.string().max(80).optional(),
    condition: z.enum(["present", "absent"]).optional(), timeoutMs: z.number().int().min(1).max(3_000).optional(),
  }).refine(({ text, role }) => !!(text?.trim() || role?.trim()))
    .describe("Wait for a name, value or role to appear or disappear from the window. Defaults to present and a two-second timeout."),
  desktop_read: z.strictObject({
    ...window, parentElementId: elementId.optional(), source: z.enum(["accessibility", "article", "ocr"]).optional(),
  }).refine(({ source, parentElementId }) => source !== "ocr" || parentElementId === undefined)
    .describe("Read accessible text, an accessible document, or locally recognized window text. OCR is available in local Chat."),
  desktop_read_table: z.strictObject(element).describe("Read cells from an accessible table or grid identified in the latest snapshot."),
  desktop_list_apps: z.strictObject({}).describe("List available Start-menu apps."),
  desktop_focus: z.strictObject(window).describe("Bring an available window forward."),
  desktop_scroll: z.strictObject({ ...window, elementId: elementId.optional(), direction: z.enum(["up", "down", "left", "right"]) }).describe("Scroll the target window or an element."),
  desktop_invoke: z.strictObject(element).describe("Activate the selected enabled element."),
  desktop_select: z.strictObject(element).describe("Select an enabled choice using its accessibility selection control."),
  desktop_type: z.strictObject({ ...element, text: z.string().max(2000), clearFirst: z.boolean().optional() })
    .describe("Enter text in a non-secure field. With clearFirst, replace and verify the whole value."),
  desktop_key: z.strictObject({
    ...window, key: z.enum(["Enter", "Tab", "Shift+Tab", "Escape", "Left", "Right", "Up", "Down",
      "Home", "End", "PageUp", "PageDown", "Space", "Delete", "Backspace"]),
  }).describe("Send one allowed key to the target window."),
  desktop_launch: z.strictObject({ appId: z.string().max(512) }).describe("Launch an available Start-menu app."),
  desktop_list_processes: z.strictObject({}).describe("List process IDs and application identifiers for available visible windows."),
  desktop_batch: z.strictObject({ ...window, reads: z.array(z.enum(DESKTOP_BATCH_READS)).min(1).max(3) })
    .refine(({ reads }) => new Set(reads).size === reads.length)
    .describe("Read up to three distinct views from one fresh window snapshot."),
  desktop_file_dialog: z.strictObject(window).describe("Inspect a standard file dialog using the dialog window ID from desktop_list_windows, or its host window ID for an attached sheet."),
  desktop_shortcut: z.strictObject({ ...window, action: z.enum(["find", "select-all"]) })
    .describe("With admin confirmation, send Find or Select All to the focused window."),
  desktop_clipboard: z.strictObject({ ...window, action: z.enum(["read", "write"]), text: z.string().max(2000).optional() })
    .refine(({ action, text }) => (action === "write") === (text !== undefined) && !text?.includes("\0"))
    .describe("With admin confirmation, read or replace plain clipboard text. Reading is available only in local Chat."),
} satisfies { [K in keyof DesktopToolArgs]: z.ZodType<DesktopToolArgs[K]> };

export type DesktopTool = keyof typeof desktopTools;
export const DESKTOP_READ_TOOLS: ReadonlySet<DesktopTool> = new Set([
  "desktop_list_windows", "desktop_list_displays", "desktop_snapshot", "desktop_find", "desktop_wait", "desktop_read",
  "desktop_read_table", "desktop_list_apps", "desktop_capture", "desktop_list_processes", "desktop_batch", "desktop_file_dialog",
]);

export function desktopToolDefinitions(mode: "read" | "write", captures = false, platform: DeviceControlPlatform = "windows", localOcr = false) {
  return (Object.keys(desktopTools) as DesktopTool[])
    .filter(tool => (mode === "write" || DESKTOP_READ_TOOLS.has(tool)) && (tool !== "desktop_capture" || captures))
    .map(tool => {
      const schema = tool === "desktop_read" && !(captures && localOcr) ? accessibleText : desktopTools[tool];
      return {
        name: `mcp__${platform}__${tool}` as const,
        description: `${platform === "macos" ? (schema.description ?? "").replace("Start-menu ", "installed ") : schema.description} ${DESKTOP_ROUTING}`,
        inputSchema: z.toJSONSchema(schema, { io: "input" }),
      };
    });
}
