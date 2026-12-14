import { app, nativeImage } from "electron";
import { NOVA_SCREEN_TEXT_BYTES } from "@openadminos/agent-sdk";
import { DeviceControlRefusal } from "./device-control/refusal.js";
import type { DesktopMcpHelperClient } from "./device-control/desktop/helper-client.js";
import type { DesktopPickedElement, DesktopRect } from "./device-control/desktop/protocol.js";
import { elementRect, elementOcrArea } from "./nova-element-position.js";
import { boundScreenText, layoutScreenText, recognizeScreen } from "./nova-screen-ocr.js";
import type { ScreenCaptureResult } from "./nova-screen.js";

function accessibilityText(element: DesktopPickedElement): string {
  const values = [...new Set([element.name, element.title, element.value].map(value => value?.trim()).filter(Boolean))];
  if (element.role === "AXWindow" || values.length === 0) return "";
  const parents = element.parents.map(parent => [parent.role, parent.name].filter(Boolean).join(" "));
  return [`App: ${element.appName}`, `Role: ${element.role}`, ...values,
    ...(parents.length ? [`Parents: ${parents.join(" > ")}`] : [])].join("\n");
}

async function sourceAppIcon(path: string | undefined): Promise<string | undefined> {
  if (!path) return;
  const icon = await app.getFileIcon(path, { size: "small" }).catch(() => undefined);
  if (icon && !icon.isEmpty()) return icon.resize({ width: 24, height: 24 }).toDataURL();
}

export async function captureNovaElement(helper: DesktopMcpHelperClient, appleHelper: string, signal: AbortSignal,
  onPick: (rect: DesktopRect) => void): Promise<ScreenCaptureResult> {
  const picked = await helper.pickElement(20_000, signal);
  if (!picked || signal.aborted) return { status: "cancelled" };
  onPick(elementRect(picked.bounds));
  if (picked.secure) throw new Error("Nova cannot read secure fields. Pick another element.");
  const rect = elementRect(picked.bounds);
  const selection = (await helper.selectedText(picked.windowId))?.trim();
  signal.throwIfAborted();
  const text = selection || accessibilityText(picked);
  if (text) {
    return {
      status: "captured", region: { width: rect.width, height: rect.height }, engine: "macos-accessibility",
      text: boundScreenText(text, NOVA_SCREEN_TEXT_BYTES), thumbnail: "",
      element: { contextSource: selection ? "selection" : "accessibility", appName: picked.appName, appIcon: await sourceAppIcon(picked.appBundlePath) },
    };
  }
  if ((await helper.recheckPermissions()).screenRecording !== "granted") return { status: "permission" };
  signal.throwIfAborted();
  const capture = await helper.call("desktop_capture", { windowId: picked.windowId, rect: elementOcrArea(picked) }).catch((error: unknown) => {
    if (error instanceof DeviceControlRefusal && error.code === "screen-recording-denied") return;
    throw error;
  });
  if (!capture) return { status: "permission" };
  signal.throwIfAborted();
  const png = Buffer.from(capture.png, "base64");
  try {
    const { engine, lines } = await recognizeScreen(png, appleHelper);
    signal.throwIfAborted();
    const image = nativeImage.createFromBuffer(png);
    return {
      status: "captured", region: { width: capture.width, height: capture.height }, engine,
      text: layoutScreenText(lines, NOVA_SCREEN_TEXT_BYTES),
      thumbnail: image.resize({ width: Math.min(capture.width, 640) }).toDataURL(),
      element: { contextSource: "ocr", appName: picked.appName, appIcon: await sourceAppIcon(picked.appBundlePath) },
    };
  } finally {
    png.fill(0);
  }
}
