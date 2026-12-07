import { DEFAULT_HOSTED_CAPTURES, type DeviceControlApproval, type ManagedPolicyValues } from "@openadminos/agent-sdk";

// TODO(ugur): confirm the openable document allowlist
export const DESKTOP_OPEN_EXTENSIONS = {
  windows: {
    scripts: [".ps1", ".psm1", ".bat", ".cmd", ".vbs", ".vbe", ".js", ".jse", ".wsf", ".wsh", ".hta", ".msc", ".reg", ".scr", ".cpl", ".application", ".appref-ms", ".msp", ".jar", ".py", ".pyw", ".chm", ".inf", ".wsc", ".sct", ".scf", ".settingcontent-ms", ".diagcab"],
    shortcuts: [".lnk", ".url", ".pif"],
    executables: [".exe", ".msi", ".msix", ".appx", ".com", ".appinstaller", ".msixbundle", ".appxbundle"],
    documents: [".pdf", ".txt", ".log", ".csv", ".tsv", ".json", ".xml", ".yaml", ".yml", ".md", ".rtf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".odt", ".ods", ".odp", ".png", ".jpg", ".jpeg", ".gif", ".bmp", ".tif", ".tiff", ".webp", ".heic", ".zip"],
  },
  macos: {
    scripts: [".command", ".sh", ".zsh", ".bash", ".tool", ".scpt", ".applescript", ".workflow", ".shortcut", ".terminal", ".fileloc", ".webloc", ".inetloc", ".mobileconfig", ".prefpane", ".jar"],
    executables: [".app", ".pkg", ".mpkg", ".dmg", ".appinstaller", ".msixbundle", ".appxbundle"],
    documents: [".pdf", ".txt", ".log", ".csv", ".tsv", ".json", ".xml", ".yaml", ".yml", ".md", ".rtf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".odt", ".ods", ".odp", ".png", ".jpg", ".jpeg", ".gif", ".bmp", ".tif", ".tiff", ".webp", ".heic", ".zip"],
  },
} as const;

export function hostedCapturePolicy(platform: "windows" | "macos", policy: ManagedPolicyValues | undefined): "ask" | "off" {
  return (platform === "windows" ? policy?.windowsMcp : policy?.macosMcp)?.hostedCaptures ?? DEFAULT_HOSTED_CAPTURES;
}

export function permitsDesktopCapture(provider: DeviceControlApproval["provider"], policy: ManagedPolicyValues | undefined, platform: "windows" | "macos" = "windows"): boolean {
  return provider.kind === "local" || (Boolean(provider.destination) && hostedCapturePolicy(platform, policy) === "ask");
}
