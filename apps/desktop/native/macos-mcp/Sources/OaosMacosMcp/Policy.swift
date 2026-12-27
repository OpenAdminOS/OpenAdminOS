import Foundation

struct AppPolicy {
    static let finder = "com.apple.finder"
    static let hostBundle = "com.openadminos.desktop"

    private static let browsers: Set<String> = [
        "com.apple.safari", "com.apple.safaritechnologypreview",
        "com.google.chrome", "com.google.chrome.beta", "com.google.chrome.dev", "com.google.chrome.canary",
        "com.google.chrome.for.testing",
        "com.microsoft.edgemac", "com.microsoft.edgemac.beta", "com.microsoft.edgemac.dev", "com.microsoft.edgemac.canary",
        "org.mozilla.firefox", "org.mozilla.firefoxdeveloperedition", "org.mozilla.nightly",
        "company.thebrowser.browser",
        "com.brave.browser", "com.brave.browser.beta", "com.brave.browser.dev", "com.brave.browser.nightly",
        "com.operasoftware.opera", "com.operasoftware.operanext", "com.operasoftware.operadeveloper", "com.operasoftware.operagx",
        "com.vivaldi.vivaldi", "com.vivaldi.vivaldi.snapshot", "org.chromium.chromium"
    ]

    private static let builtIn: Set<String> = [
        "com.apple.terminal", "com.googlecode.iterm2", "com.apple.scripteditor2", "com.apple.automator",
        "com.apple.systempreferences", "com.apple.settings", "com.apple.keychainaccess",
        "com.apple.passwords", "com.apple.securityagent", "com.apple.localauthentication.uiagent",
        "com.apple.coreautha", "com.apple.loginwindow", "coreautha", "loginwindow",
        hostBundle, "openadminos", "oaos-macos-mcp",
        "dev.warp.warp-stable", "dev.warp.warp-preview", "com.mitchellh.ghostty", "net.kovidgoyal.kitty",
        "org.alacritty", "com.github.wez.wezterm", "com.microsoft.vscode", "com.microsoft.vscodeinsiders",
        "com.apple.shortcuts", "com.apple.console", "org.keepassx.keepassx", "org.keepassx.keepassxc",
        "org.keepass.keepass", "com.1password.1password", "com.agilebits.onepassword7", "com.agilebits.onepassword-osx",
        "com.bitwarden.desktop", "com.bitwarden.desktop.appstore", "com.dashlane.dashlane", "com.callpod.keepermac",
        "com.keepersecurity.keeper", "com.lastpass.lastpass", "com.lastpass.lastpassmacdesktop", "in.sinew.enpass", "in.sinew.enpass-desktop.app",
        "com.sinew.enpass-desktop", "com.nordvpn.nordpass", "com.nordpass.nordpass", "com.siber.roboform",
        "com.protonpass.mac", "me.proton.pass", "me.proton.pass.macos", "me.proton.pass.desktop"
    ]

    private let blocked: Set<String>

    private let allowBrowserPicks: Bool

    init(_ additions: [String], allowBrowserPicks: Bool = false) {
        self.allowBrowserPicks = allowBrowserPicks
        blocked = Self.builtIn.union(additions.map { $0.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() })
    }

    func blocks(_ bundleID: String, _ name: String, readOnly: Bool = false) -> Bool {
        let id = bundleID.lowercased()
        let appName = name.lowercased()
        return blocked.contains(id) || blocked.contains(appName) || id.hasPrefix(Self.hostBundle + ".") ||
            (!(readOnly && allowBrowserPicks) && (Self.browsers.contains(id) || Self.browsers.contains(appName)))
    }
}

struct FinderItem: Equatable {
    static let scriptExtensions: Set<String> = [".command", ".sh", ".zsh", ".bash", ".tool", ".scpt", ".applescript", ".workflow", ".shortcut", ".terminal", ".fileloc", ".webloc", ".inetloc", ".mobileconfig", ".prefpane", ".jar"]
    static let executableExtensions: Set<String> = [".app", ".pkg", ".mpkg", ".dmg", ".appinstaller", ".msixbundle", ".appxbundle"]
    static let documentExtensions: Set<String> = [".pdf", ".txt", ".log", ".csv", ".tsv", ".json", ".xml", ".yaml", ".yml", ".md", ".rtf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".odt", ".ods", ".odp", ".png", ".jpg", ".jpeg", ".gif", ".bmp", ".tif", ".tiff", ".webp", ".heic", ".zip"]

    let url: URL
    let fileName: String
    let fileExtension: String
    let kind: String
    let itemType: String
    let identity: NSObject
    var isZip: Bool { kind == "file" && fileExtension == ".zip" }

    static func resolve(_ url: URL) -> FinderItem? {
        guard url.isFileURL, let values = try? url.resourceValues(forKeys: [
            .isAliasFileKey, .isSymbolicLinkKey, .isDirectoryKey, .isPackageKey, .isRegularFileKey, .fileResourceIdentifierKey
        ]), let identity = values.fileResourceIdentifier as? NSObject else { return nil }

        let ext = url.pathExtension.lowercased()
        let suffix = ext.isEmpty ? "" : "." + ext
        let kind: String
        if values.isAliasFile == true || values.isSymbolicLink == true {
            kind = "shortcut"
        } else if values.isDirectory == true && values.isPackage != true && executableExtensions.contains(suffix) == false && scriptExtensions.contains(suffix) == false {
            kind = "folder"
        } else if values.isDirectory == true || values.isRegularFile == true {
            kind = "file"
        } else {
            return nil
        }
        let itemType = executableExtensions.contains(suffix) ? "executable" : kind
        return FinderItem(url: url, fileName: url.lastPathComponent, fileExtension: suffix, kind: kind, itemType: itemType, identity: identity)
    }

    static func requireOpenable(_ item: FinderItem?) throws {
        guard let item else {
            throw Refusal("not-allowed", "Select one Finder item with a resolvable local path, then take a new snapshot.")
        }
        if item.kind == "shortcut" {
            throw Refusal("shortcut-blocked", "Shortcuts cannot be opened by macOS MCP. Open it yourself if you trust it.")
        }
        if item.kind == "folder" { return }
        if scriptExtensions.contains(item.fileExtension) {
            throw Refusal("script-blocked", "Script files cannot be opened by macOS MCP. Open it yourself if you trust it.")
        }
        guard documentExtensions.contains(item.fileExtension) || executableExtensions.contains(item.fileExtension) else {
            throw Refusal("file-type-blocked", "OpenAdminOS does not open this file type. Open it yourself if you trust it.")
        }
    }

    func browseArchive() throws -> JSON {
        let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize
        guard isZip, let size else { throw Refusal.stale }
        guard !url.path.contains(where: { "*?[]".contains($0) }) else {
            throw Refusal("archive-read", "OpenAdminOS could not read this ZIP. Open it yourself if you trust it.")
        }
        guard size <= 64 * 1024 * 1024 else {
            throw Refusal("archive-limit", "This ZIP is too large to browse here. Open it yourself to view its contents.")
        }
        // Finder's default ZIP action extracts the archive. Read its directory only.
        let process = Process()
        let pipe = Pipe()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/zipinfo")
        process.arguments = ["-1", url.path]
        process.standardOutput = pipe
        process.standardError = FileHandle.nullDevice
        // Ignore the user's zipinfo options so only the directory is read.
        process.environment = ["LANG": "C"]
        let maxBytes = 64 * 1024
        var output = Data()
        var truncated = false
        do {
            try process.run()
            while let chunk = try pipe.fileHandleForReading.read(upToCount: 4096), !chunk.isEmpty {
                output.append(chunk)
                if output.count >= maxBytes {
                    truncated = true
                    if process.isRunning { process.terminate() }
                    break
                }
            }
            process.waitUntilExit()
        } catch {
            if process.isRunning { process.terminate() }
            throw Refusal("archive-read", "OpenAdminOS could not read this ZIP. Open it yourself if you trust it.")
        }
        guard truncated || process.terminationStatus == 0 else {
            throw Refusal("archive-read", "OpenAdminOS could not read this ZIP. Open it yourself if you trust it.")
        }
        let entries = String(decoding: output, as: UTF8.self).split(separator: "\n")
        return ["ok": true, "archiveEntries": entries.prefix(Snapshot.maxElements).map { cap(String($0)) },
                "truncated": truncated || entries.count > Snapshot.maxElements]
    }
}

enum DesktopInputPolicy {
    static let statefulRoles: Set<String> = ["radio-button", "slider", "combobox", "spinner", "spin-button", "tab", "tab-item"]
    static let navigationKeys: Set<String> = ["Left", "Right", "Up", "Down", "Home", "End", "PageUp", "PageDown"]

    static func requireKeyConfirmation(_ key: String, role: String, confirmed: Bool) throws {
        if !confirmed, statefulRoles.contains(role), navigationKeys.contains(key) {
            throw Refusal("confirmation-required", "Ask Chat to prepare a confirmation for this key, or press it yourself.")
        }
    }

    static func requireWheelAllowed(_ role: String) throws {
        if statefulRoles.contains(role) {
            throw Refusal("not-allowed", "Scroll this control yourself, or choose a scrollable container.")
        }
    }

    static func requireCaptureSafe(secure: Bool, truncated: Bool) throws {
        if secure {
            throw Refusal("secure-capture", "The window contains a secure field. Close it before asking Chat for a capture.")
        }
        if truncated {
            throw Refusal("capture-truncated", "The window snapshot is incomplete. Close extra panels or choose a smaller window, then try again.")
        }
    }
}
