import { DEFAULT_HOSTED_CAPTURES, type DeviceControlApproval, type ManagedPolicyValues } from "@openadminos/agent-sdk";

// The per-OS desktop helper slices use these lists before opening a file.
export const DESKTOP_OPEN_EXTENSIONS = {
  windows: {
    scripts: [".ps1", ".psm1", ".bat", ".cmd", ".vbs", ".vbe", ".js", ".jse", ".wsf", ".wsh", ".hta", ".msc", ".reg", ".scr"],
    shortcuts: [".lnk", ".url", ".pif"],
    executables: [".exe", ".msi", ".msix", ".appx", ".com"],
  },
  macos: {
    scripts: [".command", ".sh", ".zsh", ".bash", ".tool", ".scpt", ".applescript", ".workflow", ".shortcut"],
    executables: [".app", ".pkg", ".mpkg", ".dmg"],
  },
} as const;

export function hostedCapturePolicy(platform: "windows" | "macos", policy: ManagedPolicyValues | undefined): "ask" | "off" {
  return (platform === "windows" ? policy?.windowsMcp : policy?.macosMcp)?.hostedCaptures ?? DEFAULT_HOSTED_CAPTURES;
}

export function permitsDesktopCapture(provider: DeviceControlApproval["provider"], policy: ManagedPolicyValues | undefined, platform: "windows" | "macos" = "windows"): boolean {
  return provider.kind === "local" || (Boolean(provider.destination) && hostedCapturePolicy(platform, policy) === "ask");
}
