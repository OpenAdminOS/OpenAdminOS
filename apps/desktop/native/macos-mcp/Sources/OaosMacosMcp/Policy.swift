import Foundation

struct AppPolicy {
    static let finder = "com.apple.finder"
    static let hostBundle = "com.openadminos.desktop"

    private static let builtIn: Set<String> = [
        "com.apple.terminal", "com.googlecode.iterm2", "com.apple.scripteditor2", "com.apple.automator",
        "com.apple.systempreferences", "com.apple.settings", "com.apple.keychainaccess",
        "com.apple.passwords", "com.apple.securityagent", "com.apple.localauthentication.uiagent",
        "com.apple.coreautha", "com.apple.loginwindow", "coreautha", "loginwindow",
        "com.apple.safari", "com.apple.safaritechnologypreview", "com.google.chrome", "com.microsoft.edgemac",
        "org.mozilla.firefox", "company.thebrowser.browser", "com.brave.browser", "com.operasoftware.opera",
        "com.vivaldi.vivaldi", "org.chromium.chromium", hostBundle, "openadminos"
    ]

    private let blocked: Set<String>

    init(_ additions: [String]) {
        blocked = Self.builtIn.union(additions.map { $0.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() })
    }

    func blocks(_ bundleID: String, _ name: String) -> Bool {
        let id = bundleID.lowercased()
        return blocked.contains(id) || blocked.contains(name.lowercased()) || id.hasPrefix(Self.hostBundle + ".")
    }
}

struct FinderItem: Equatable {
    static let scriptExtensions: Set<String> = [
        ".command", ".sh", ".zsh", ".bash", ".tool", ".scpt", ".applescript", ".workflow", ".shortcut"
    ]
    static let executableExtensions: Set<String> = [".app", ".pkg", ".mpkg", ".dmg"]

    let url: URL
    let fileName: String
    let fileExtension: String
    let kind: String
    let itemType: String
    let identity: NSObject

    static func resolve(_ url: URL) -> FinderItem? {
        guard url.isFileURL, let values = try? url.resourceValues(forKeys: [
            .isAliasFileKey, .isSymbolicLinkKey, .isDirectoryKey, .isRegularFileKey, .fileResourceIdentifierKey
        ]), let identity = values.fileResourceIdentifier as? NSObject else { return nil }

        let ext = url.pathExtension.lowercased()
        let suffix = ext.isEmpty ? "" : "." + ext
        let kind: String
        if values.isAliasFile == true || values.isSymbolicLink == true {
            kind = "shortcut"
        } else if values.isDirectory == true && executableExtensions.contains(suffix) == false && scriptExtensions.contains(suffix) == false {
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
        if scriptExtensions.contains(item.fileExtension) {
            throw Refusal("script-blocked", "Script files cannot be opened by macOS MCP. Open it yourself if you trust it.")
        }
    }
}
