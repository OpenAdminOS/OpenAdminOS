import { nativeImage } from "electron";
import { NOVA_SCREEN_TEXT_BYTES } from "@openadminos/agent-sdk";
import { DesktopMcpHelperClient, type HelperOptions } from "./device-control/desktop/helper-client.js";
import type { DesktopRect } from "./device-control/desktop/protocol.js";
import { elementRect } from "./nova-element-position.js";
import { boundScreenText, layoutScreenText, recognizeScreen } from "./nova-screen-ocr.js";
import type { ScreenCaptureResult } from "./nova-screen.js";

export async function captureNovaElement(options: HelperOptions, appleHelper: string, signal: AbortSignal,
  anchor: (rect: DesktopRect) => void): Promise<ScreenCaptureResult> {
  const helper = await DesktopMcpHelperClient.start(options);
  const stop = () => { void helper.stop(); };
  signal.addEventListener("abort", stop, { once: true });
  try {
    signal.throwIfAborted();
    const element = await helper.pickElement();
    if (!element || signal.aborted) return { status: "cancelled" };
    if (element.secure) throw new Error("Nova cannot read secure fields. Pick another element.");
    const rect = elementRect(element.bounds);
    anchor(rect);
    const selection = await helper.selectedText(element.windowId);
    const names = element.role === "AXWindow" ? [] : [element.title, element.name];
    const text = selection?.trim() || [...new Set([...names, element.value].map(value => value?.trim()).filter(Boolean))].join("\n");
    if (text) {
      return {
        status: "captured", region: { width: rect.width, height: rect.height }, engine: "macos-accessibility",
        text: boundScreenText(text, NOVA_SCREEN_TEXT_BYTES), thumbnail: "",
      };
    }
    if (helper.initialPermissions?.screenRecording !== "granted") return { status: "permission" };
    const capture = await helper.call("desktop_capture", { windowId: element.windowId, rect });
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
      };
    } finally {
      png.fill(0);
    }
  } finally {
    signal.removeEventListener("abort", stop);
    await helper.stop();
  }
}
