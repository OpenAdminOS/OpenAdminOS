import Darwin
import CoreFoundation
import AppKit
import ApplicationServices
import CoreGraphics
import Foundation

struct WindowIdentity: Equatable {
    let pid: pid_t
    let bundle: String
    let launched: Date?
}

struct DesktopWindow {
    let id: CGWindowID
    let identity: WindowIdentity
    let title: String
    let appName: String
    let bounds: CGRect
    let available: Bool
    var pid: pid_t { identity.pid }
    var isFinder: Bool { identity.bundle.lowercased() == AppPolicy.finder }
    var key: String { String(id) }

    var wire: JSON {
        var result: JSON = [
            "id": key, "title": available ? cap(title) : "Not available",
            "processImage": identity.bundle, "elevated": false,
            "bounds": wireBounds(bounds), "available": available
        ]
        if available { result["appName"] = cap(appName) }
        return result
    }
}

@MainActor
final class Windows {
    private var minimized: [CGWindowID: WindowIdentity] = [:]
    private let policy: AppPolicy
    private let parentPid: pid_t
    private var listed: [CGWindowID: WindowIdentity] = [:]
    private var retired: Set<CGWindowID> = []

    init(policy: AppPolicy, parentPid: pid_t) {
        self.policy = policy
        self.parentPid = parentPid
    }

    private func rows(_ option: CGWindowListOption) -> [JSON]? {
        CGWindowListCopyWindowInfo(option, kCGNullWindowID) as? [JSON]
    }

    private nonisolated static func windowID(_ row: JSON) -> CGWindowID? {
        guard let value = row[kCGWindowNumber as String] as? NSNumber else { return nil }
        return value.uint32Value
    }

    private func number(_ row: JSON) -> CGWindowID? { Self.windowID(row) }

    private func inspect(_ row: JSON, visible: Bool, readOnly: Bool = false) -> DesktopWindow? {
        guard let id = number(row), id != kCGNullWindowID,
              integer(row[kCGWindowLayer as String]) == 0,
              let owner = integer(row[kCGWindowOwnerPID as String]), owner > 0,
              let raw = row[kCGWindowBounds as String] as? NSDictionary,
              let rect = CGRect(dictionaryRepresentation: raw as CFDictionary),
              let bounds = validRect(rect), let app = NSRunningApplication(processIdentifier: pid_t(owner)),
              app.activationPolicy == .regular else { return nil }
        let bundle = app.bundleIdentifier ?? ""
        let name = app.localizedName ?? row[kCGWindowOwnerName as String] as? String ?? bundle
        let available = visible && app.isHidden == false && app.isTerminated == false &&
            bundle.isEmpty == false && owner != Int(parentPid) && policy.blocks(bundle, name, readOnly: readOnly) == false && retired.contains(id) == false
        return DesktopWindow(id: id, identity: WindowIdentity(pid: pid_t(owner), bundle: bundle, launched: app.launchDate),
                             title: row[kCGWindowName as String] as? String ?? "", appName: name,
                             bounds: bounds, available: available)
    }

    nonisolated static func isAppWindow(bounds: CGRect, title: String, axWindows: [(bounds: CGRect, title: String?)]?) -> Bool {
        guard let axWindows else { return true }
        return axWindows.contains {
            AX.sameGeometry(bounds, $0.bounds) && (title.isEmpty || title == $0.title)
        }
    }

    func list() -> [JSON] {
        let options: CGWindowListOption = [.optionAll, .excludeDesktopElements]
        guard let windows = rows(options) else { return [] }
        let onScreen = Set((rows([.optionOnScreenOnly, .excludeDesktopElements]) ?? []).compactMap { number($0) })
        retireMissing(from: windows)
        var axWindowsByPID: [pid_t: [(bounds: CGRect, title: String?)]?] = [:]
        var result: [JSON] = []
        for row in windows {
            guard let id = number(row), let window = inspect(row, visible: onScreen.contains(id)) else { continue }
            if let prior = listed[id], prior != window.identity {
                retired.insert(id)
                listed.removeValue(forKey: id)
                continue
            }
            let pid = window.pid
            if axWindowsByPID[pid] == nil {
                let app = AX.app(pid)
                let nodes = AX.attribute(app, kAXWindowsAttribute) as? [AXUIElement]
                let axWindows: [(bounds: CGRect, title: String?)]? = nodes?.prefix(256).compactMap { node in
                    guard let bounds = AX.bounds(node) else { return nil }
                    return (bounds, AX.string(node, kAXTitleAttribute))
                }
                axWindowsByPID.updateValue(axWindows, forKey: pid)
            }
            guard Self.isAppWindow(bounds: window.bounds, title: window.title,
                                   axWindows: axWindowsByPID[pid] ?? nil) else { continue }
            if listed.count < 1024 && retired.contains(id) == false { listed[id] = window.identity }
            var wire = window.wire
            if !window.available, minimized[id] == window.identity,
               inspect(row, visible: true)?.available == true {
                wire["restorable"] = true
                wire["appName"] = cap(window.appName)
            }
            result.append(wire)
            if result.count == 128 { break }
        }
        return result
    }

    func listProcesses() -> [JSON] {
        let identities = list().compactMap { row -> WindowIdentity? in
            guard row["available"] as? Bool == true,
                  let key = row["id"] as? String, let id = CGWindowID(key) else { return nil }
            return listed[id]
        }
        return Dictionary(grouping: identities, by: \.pid).sorted { $0.key < $1.key }.compactMap { pid, windows in
            guard let first = windows.first else { return nil }
            return ["pid": Int(pid), "image": first.bundle, "windowCount": windows.count]
        }
    }

    func track() -> Bool {
        guard let windows = rows([.optionAll, .excludeDesktopElements]) else { return false }
        retireMissing(from: windows)
        return true
    }

    private func retireMissing(from windows: [JSON]) {
        let live = Set(windows.compactMap { number($0) })
        for id in listed.keys where live.contains(id) == false {
            retired.insert(id)
            listed.removeValue(forKey: id)
            minimized.removeValue(forKey: id)
        }
    }

    func recordMinimized(_ window: DesktopWindow, _ isMinimized: Bool) {
        minimized[window.id] = isMinimized ? window.identity : nil
    }

    func require(_ key: String, readOnly: Bool = false, allowManagedMinimized: Bool = false) throws -> DesktopWindow {
        let gone = Refusal("not-found", "The window is gone. List windows and choose an available target.")
        guard let id = CGWindowID(key), String(id) == key, let known = listed[id], retired.contains(id) == false,
              let windowRows = CGWindowListCopyWindowInfo(.optionIncludingWindow, id) as? [JSON],
              let row = windowRows.first(where: { number($0) == id }),
              let window = inspect(row, visible: row[kCGWindowIsOnscreen as String] as? Bool == true ||
                                   (allowManagedMinimized && minimized[id] == known), readOnly: readOnly) else { throw gone }
        guard window.identity == known else {
            retired.insert(id)
            listed.removeValue(forKey: id)
            minimized.removeValue(forKey: id)
            throw Refusal.stale
        }
        guard window.available else {
            throw Refusal("blocked-app", "Choose an available app from the window list.")
        }
        return window
    }

    func isPresent(_ id: CGWindowID, identity: WindowIdentity) -> Bool {
        guard let rows = CGWindowListCopyWindowInfo(.optionIncludingWindow, id) as? [JSON] else { return false }
        return rows.contains { row in
            number(row) == id && inspect(row, visible: false)?.identity == identity
        }
    }

    nonisolated static func topWindowID(in rows: [JSON], at point: CGPoint, ignoringPID: pid_t) -> CGWindowID? {
        let covering = rows.first { row in
            guard integer(row[kCGWindowLayer as String]) == 0,
                  let raw = row[kCGWindowBounds as String] as? NSDictionary,
                  let rect = CGRect(dictionaryRepresentation: raw as CFDictionary), rect.contains(point),
                  let pid = integer(row[kCGWindowOwnerPID as String]) else { return false }
            return pid != Int(ignoringPID)
        }
        return covering.flatMap(windowID)
    }

    func isTopWindow(_ window: DesktopWindow, at point: CGPoint) -> Bool {
        guard let onScreen = rows([.optionOnScreenOnly, .excludeDesktopElements]) else { return false }
        return Self.topWindowID(in: onScreen, at: point, ignoringPID: getpid()) == window.id
    }
}

@MainActor
final class AppCatalog {
    private struct Entry {
        let id: String
        let name: String
        let url: URL

        var wire: JSON { ["appId": id, "name": cap(name), "image": id] }
    }

    private let policy: AppPolicy
    private var listed: [String: Entry] = [:]

    init(policy: AppPolicy) { self.policy = policy }

    private func inspect(_ url: URL) -> Entry? {
        guard url.pathExtension.lowercased() == "app",
              let options = try? url.resourceValues(forKeys: [.isDirectoryKey, .isSymbolicLinkKey, .isAliasFileKey]),
              options.isDirectory == true, options.isSymbolicLink == false, options.isAliasFile == false,
              let info = CFBundleCopyInfoDictionaryForURL(url as CFURL) as? JSON,
              info["CFBundlePackageType"] as? String == "APPL",
              let id = boundedText(info["CFBundleIdentifier"], 512), id.isEmpty == false,
              let bundle = Bundle(url: url), bundle.executableURL != nil else { return nil }
        let name = bundle.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String ??
            bundle.object(forInfoDictionaryKey: "CFBundleName") as? String ?? url.deletingPathExtension().lastPathComponent
        guard policy.blocks(id, name) == false, policy.blocks(id, url.deletingPathExtension().lastPathComponent) == false else { return nil }
        return Entry(id: id, name: name, url: url)
    }

    func list() -> [JSON] {
        let roots = [URL(fileURLWithPath: "/Applications", isDirectory: true),
                     URL(fileURLWithPath: "/System/Applications", isDirectory: true),
                     FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Applications", isDirectory: true)]
        listed.removeAll()
        for root in roots {
            let keys: [URLResourceKey] = [.isDirectoryKey, .isSymbolicLinkKey, .isAliasFileKey]
            guard let entries = FileManager.default.enumerator(at: root, includingPropertiesForKeys: keys,
                                                               options: [.skipsHiddenFiles, .skipsPackageDescendants]) else { continue }
            for case let url as URL in entries {
                if entries.level >= 4 { entries.skipDescendants() }
                if url.pathExtension.lowercased() == "app" {
                    entries.skipDescendants()
                    if let app = inspect(url), listed[app.id] == nil { listed[app.id] = app }
                }
                if listed.count == 512 { break }
            }
            if listed.count == 512 { break }
        }
        return listed.values.sorted { ($0.name.lowercased(), $0.id) < ($1.name.lowercased(), $1.id) }.map(\.wire)
    }

    func launch(_ id: String, expectedImage: String?, liveCheck: Bool) async throws -> WindowIdentity? {
        guard let old = listed[id] else {
            throw Refusal("not-found", "List apps and choose an app by its returned ID.")
        }
        guard let live = inspect(old.url), live.id == old.id,
              expectedImage.map({ $0.caseInsensitiveCompare(live.id) == .orderedSame }) ?? true else {
            throw Refusal("app-changed", "List apps again and choose an available app with a matching bundle ID.")
        }
        let configuration = NSWorkspace.OpenConfiguration()
        configuration.promptsUserIfNeeded = false
        configuration.allowsRunningApplicationSubstitution = false
        let tracksLaunch = liveCheck && live.id == Catalog.liveCheckBundle
        if tracksLaunch {
            configuration.createsNewApplicationInstance = true
            // Open a blank document instead of the iCloud Open panel.
            configuration.arguments = ["-NSShowAppCentricOpenPanelInsteadOfUntitledFile", "NO"]
        }
        let beforeLaunch = Date()
        let running: NSRunningApplication
        do {
            running = try await NSWorkspace.shared.openApplication(at: live.url, configuration: configuration)
        } catch {
            throw Refusal("launch-failed", "macOS could not open that app. Open it yourself and list windows again.")
        }
        guard running.bundleIdentifier == live.id else {
            throw Refusal("app-changed", "Check the app that opened, then list apps again.")
        }
        guard tracksLaunch, let date = running.launchDate, date >= beforeLaunch else { return nil }
        return WindowIdentity(pid: running.processIdentifier, bundle: live.id, launched: date)
    }
}

extension Windows {
    func pruneInspectionTargets() {
        if let windows = rows([.optionAll, .excludeDesktopElements]) { retireMissing(from: windows) }
    }

    func window(at point: CGPoint, remember: Bool = true) throws -> DesktopWindow? {
        let options: CGWindowListOption = [.optionOnScreenOnly, .excludeDesktopElements]
        for row in rows(options) ?? [] {
            guard integer(row[kCGWindowOwnerPID as String]) != Int(getpid()),
                  integer(row[kCGWindowOwnerPID as String]) != Int(parentPid),
                  let target = inspect(row, visible: true, readOnly: true), target.bounds.contains(point) else { continue }
            guard target.available else { throw inspectionBlocked }
            return remember ? try rememberInspectionTarget(target) : target
        }
        return nil
    }

    func requireInspectableApp(_ pid: pid_t) throws {
        guard pid != parentPid, pid != getpid(),
              let app = NSRunningApplication(processIdentifier: pid), let bundle = app.bundleIdentifier,
              !policy.blocks(bundle, app.localizedName ?? bundle, readOnly: true) else { throw inspectionBlocked }
    }

    func focusedWindow(pid: pid_t, bounds: CGRect, title: String?) throws -> DesktopWindow? {
        let options: CGWindowListOption = [.optionOnScreenOnly, .excludeDesktopElements]
        let candidates = (rows(options) ?? []).compactMap { row -> DesktopWindow? in
            guard integer(row[kCGWindowOwnerPID as String]) == Int(pid),
                  let target = inspect(row, visible: true, readOnly: true),
                  AX.sameGeometry(bounds, target.bounds),
                  target.title.isEmpty || target.title == title else { return nil }
            return target
        }
        guard candidates.count == 1, let target = candidates.first else { return nil }
        return try rememberInspectionTarget(target)
    }

    private var inspectionBlocked: Refusal {
        Refusal("blocked-app", "This app is blocked from element inspection. Pick an element in another app.")
    }

    private func rememberInspectionTarget(_ target: DesktopWindow) throws -> DesktopWindow {
        if let prior = listed[target.id], prior != target.identity {
            retired.insert(target.id)
            listed.removeValue(forKey: target.id)
            throw Refusal.stale
        }
        guard target.available else { throw inspectionBlocked }
        guard listed[target.id] != nil || listed.count < 1024 else { throw Refusal.unavailable }
        listed[target.id] = target.identity
        return target
    }
}
