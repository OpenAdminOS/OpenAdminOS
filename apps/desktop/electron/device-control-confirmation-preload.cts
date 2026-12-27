import { contextBridge, ipcRenderer } from "electron";
import type { ConfirmationBridge, ConfirmationState } from "../src/shared/device-control-confirmation.js";

const bridge: ConfirmationBridge = {
  list(listener) {
    if (typeof listener !== "function") throw new TypeError("Retry loading the confirmation request.");
    const onList = (_event: Electron.IpcRendererEvent, state: ConfirmationState) => listener(state);
    ipcRenderer.on("openadminos:confirmation-list", onList);
    return () => { ipcRenderer.removeListener("openadminos:confirmation-list", onList); };
  },
  decide: (id, gate, decision, phrase) => ipcRenderer.invoke("openadminos:confirmation-decide", id, gate, decision, phrase),
  showNext: () => ipcRenderer.invoke("openadminos:confirmation-show-next"),
};
contextBridge.exposeInMainWorld("deviceControlConfirmation", bridge);
