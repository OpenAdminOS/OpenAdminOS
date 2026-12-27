import type { DeviceControlPermission } from "@openadminos/agent-sdk";

export function deviceControlPermissionSettings(
  platform: NodeJS.Platform,
  promptAccessibility: (prompt: true) => boolean,
  openExternal: (url: string) => Promise<void>,
) {
  let prompted = false;
  return async (permission: unknown): Promise<void> => {
    if (permission !== "accessibility" && permission !== "screen-recording") {
      throw new Error("Choose a permission shown in Chat.");
    }
    if (platform !== "darwin") throw new Error("These permission settings are available on a Mac.");
    const urls: Record<DeviceControlPermission, string> = {
      accessibility: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
      "screen-recording": "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
    };
    try {
      if (permission === "accessibility" && !prompted) {
        prompted = true;
        promptAccessibility(true);
      }
      await openExternal(urls[permission]);
    } catch {
      throw new Error("System Settings could not open. Open Privacy & Security in System Settings and check the permission there.");
    }
  };
}
