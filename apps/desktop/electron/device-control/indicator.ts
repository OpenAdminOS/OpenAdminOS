import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
import { pathToFileURL } from "node:url";
import type { DeviceControlInteraction } from "./interaction.js";

export const PORTAL_STOP_SHORTCUT = "CommandOrControl+Alt+Shift+X";
const WIDTH = 420;
const HEIGHT = 62;

export class DeviceControlIndicator {
  private window?: BrowserWindow;
  private registered = false;

  constructor(
    private readonly interaction: DeviceControlInteraction,
    private readonly page: string,
    private readonly preload: string,
    private readonly electron: Pick<typeof import("electron"), "BrowserWindow" | "globalShortcut" | "screen">,
  ) {}

  get captureWindow(): BrowserWindow | undefined { return this.window; }

  sync(): void {
    const active = this.interaction.sessions()[0];
    if (!active) {
      this.close();
      return;
    }
    if (!this.window || this.window.isDestroyed()) {
      try {
        this.registered = this.electron.globalShortcut.register(PORTAL_STOP_SHORTCUT, () => {
          void this.interaction.stopCurrent().catch((error: unknown) => console.error("[device-control] Device control stop failed", error));
        });
      } catch {
        this.registered = false;
      }
      const window = new this.electron.BrowserWindow({
        width: WIDTH, height: HEIGHT, show: false, frame: false, focusable: false, alwaysOnTop: true,
        skipTaskbar: true, minimizable: false, maximizable: false, movable: false, resizable: false,
        webPreferences: {
          preload: this.preload, contextIsolation: true, nodeIntegration: false,
          sandbox: true, webSecurity: true, devTools: false,
        },
      });
      this.window = window;
      window.setAlwaysOnTop(true, "floating");
      if (process.platform === "darwin") window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      window.webContents.on("will-frame-navigate", (event) => event.preventDefault());
      window.webContents.once("did-finish-load", () => {
        if (this.window !== window || window.isDestroyed()) return;
        this.sync();
        this.sendState(window);
        window.showInactive();
      });
      void window.loadFile(this.page).catch((error: unknown) => {
        if (this.window !== window) return;
        console.error("[device-control] Could not load the device control indicator", error);
        // Keep the session from running without a Stop control.
        void this.interaction.stopCurrent().catch((stopError: unknown) => console.error("[device-control] Device control stop failed", stopError));
      });
    }
    const { screen } = this.electron;
    const display = this.interaction.bounds ? screen.getDisplayMatching(this.interaction.bounds) : screen.getPrimaryDisplay();
    const area = display.workArea;
    const width = Math.min(WIDTH, area.width);
    this.window.setBounds({ x: area.x + Math.round((area.width - width) / 2), y: area.y + 8, width, height: HEIGHT });
    if (!this.window.webContents.isLoading()) this.sendState(this.window);
  }

  private sendState(window: BrowserWindow): void {
    const active = this.interaction.sessions()[0];
    if (active) window.webContents.send("openadminos:portal-indicator-state", {
      surface: active.surface,
      mcpId: active.mcp.id,
      gateway: active.origin.kind === "gateway",
      title: active.origin.kind === "gateway"
        ? `${active.origin.clientName} via gateway is controlling ${active.target?.name ?? "the window list"}`
        : active.surface === "desktop"
        ? active.target ? `${active.mcp.name} is controlling ${active.target.name}` : `${active.mcp.name} is reading the window list`
        : `${active.mcp.name} is using ${active.portal.name}`,
      mode: active.mode,
      shortcutAvailable: this.registered,
    });
  }

  stopFromRenderer(event: IpcMainInvokeEvent): Promise<void> {
    if (!this.window || event.sender !== this.window.webContents ||
        event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== pathToFileURL(this.page).href) {
      throw new Error("Use Stop in the device control indicator to end the session.");
    }
    return this.interaction.stopCurrent();
  }

  close(): void {
    if (this.registered) this.electron.globalShortcut.unregister(PORTAL_STOP_SHORTCUT);
    this.registered = false;
    const window = this.window;
    this.window = undefined;
    if (window && !window.isDestroyed()) window.destroy();
  }
}
