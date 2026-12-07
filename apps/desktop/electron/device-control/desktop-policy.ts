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
