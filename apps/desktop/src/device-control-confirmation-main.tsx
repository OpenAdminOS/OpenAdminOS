import { createRoot } from "react-dom/client";
import "@fontsource-variable/geist/wght.css";
import "@fontsource-variable/geist-mono/wght.css";
import "./styles/globals.css";
import { initializeAppearance } from "./styles/appearance";
import { DeviceControlConfirmation } from "./DeviceControlConfirmation";
import type { ConfirmationBridge } from "./shared/device-control-confirmation";

declare global {
  interface Window {
    deviceControlConfirmation?: ConfirmationBridge;
  }
}

initializeAppearance();
createRoot(document.getElementById("root")!).render(<DeviceControlConfirmation api={window.deviceControlConfirmation} />);
