import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("portalIndicator", {
  onState(listener: (state: { title: string; mode: "read" | "write"; shortcutAvailable: boolean }) => void) {
    ipcRenderer.on("openadminos:portal-indicator-state", (_event, state) => listener(state));
  },
  stop: () => ipcRenderer.invoke("openadminos:portal-indicator-stop"),
});
