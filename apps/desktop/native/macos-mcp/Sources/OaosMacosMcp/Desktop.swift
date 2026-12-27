import Darwin
import CoreFoundation
import AppKit
import ApplicationServices

func textEndRange(_ text: String) -> CFRange {
    CFRange(location: text.utf16.count, length: 0)
}

@MainActor
final class Desktop: WireDesktop {
    private let windows: Windows
    private let applications: AppCatalog
    private let session: Session
    private let windowManagement = WindowManagement()
    private let standalone: Bool
    private let liveCheck: Bool
    private var liveCheckLaunches: [pid_t: Date] = [:]
    private var latest: Snapshot?
    private var baseline: SnapshotBaseline?
    private var elementSequence = 0

    init(hello: Hello, emit: @escaping (String, String?) -> Void) {
        let ancestors = hello.standalone ? Self.standaloneAncestors() : (pids: Set<pid_t>(), bundles: [String]())
        let policy = AppPolicy(hello.blockedApps + ancestors.bundles, allowBrowserPicks: hello.allowBrowserPicks)
        let windows = Windows(policy: policy, parentPid: hello.parentPid)
        self.windows = windows
        liveCheck = hello.liveCheck
        standalone = hello.standalone
        applications = AppCatalog(policy: policy)
        session = Session(windows: windows, parentPid: hello.parentPid, standalone: hello.standalone,
                          clientPids: ancestors.pids,
                          clientBundles: Set(ancestors.bundles.map { $0.lowercased() }),
                          emit: emit)
        session.start()
    }

    static func standaloneAncestors(
        pid: pid_t = getpid(),
        parentOf: ((pid_t) -> pid_t?)? = nil,
        bundleOf: ((pid_t) -> String?)? = nil
    ) -> (pids: Set<pid_t>, bundles: [String]) {
        var pids: Set<pid_t> = []
        var bundles: [String] = []
        var current = pid
        for _ in 0..<128 {
            let next = parentOf != nil ? parentOf!(current) : Self.parentPid(of: current)
            guard let parent = next, parent > 1, parent != pid, !pids.contains(parent) else { break }
            let bundle = bundleOf != nil ? bundleOf!(parent) : Self.bundleId(of: parent)
            if let bundle {
                if bundle.lowercased() == AppPolicy.finder { break }
                bundles.append(bundle)
            }
            pids.insert(parent)
            current = parent
        }
        return (pids, bundles)
    }

    private static func parentPid(of pid: pid_t) -> pid_t? {
        var info = kinfo_proc()
        var size = MemoryLayout<kinfo_proc>.stride
        var mib: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_PID, pid]
        let status = sysctl(&mib, UInt32(mib.count), &info, &size, nil, 0)
        guard status == 0, size == MemoryLayout<kinfo_proc>.stride else { return nil }
        let ppid = info.kp_eproc.e_ppid
        return ppid > 1 ? ppid : nil
    }

    private static func bundleId(of pid: pid_t) -> String? {
        NSRunningApplication(processIdentifier: pid)?.bundleIdentifier
    }

    var permissions: JSON {
        let screen = CGPreflightScreenCaptureAccess()
        return ["accessibility": AXIsProcessTrusted() ? "granted" : "denied",
                "screenRecording": screen ? "granted" : "denied"]
    }

    func reviewPending(_ pending: Bool) { session.setReview(pending) }

    func pick(timeoutMs: Int) async throws -> JSON {
        try await Picker().run(inspecting: ElementInspector(windows: windows), timeoutMs: timeoutMs) {
            try self.session.requireInput()
        }
    }

    func overlay(_ key: String?) throws {
        if let key {
            try session.setOverlay(windows.require(key, allowManagedMinimized: true))
        } else {
            try session.setOverlay(nil)
        }
    }

    func call(_ name: String, args: JSON, expectedImage: String?) async throws -> JSON {
        let attachOverlay = standalone && Catalog.isWindowMutation(name)
        if attachOverlay, name != "desktop_focus" { try session.requireInput() }
        switch name {
        case "desktop_list_windows": return ["windows": windows.list()]
        case "desktop_list_processes": return ["processes": windows.listProcesses()]
        case "desktop_list_displays": return try WindowManagement.displays()
        case "desktop_list_apps": return ["apps": applications.list()]
        case "desktop_element_at_point":
            guard let x = finiteNumber(args["x"]), let y = finiteNumber(args["y"]) else { throw Refusal.invalid }
            let inspector = ElementInspector(windows: windows)
            guard let hit = try inspector.hit(at: CGPoint(x: x, y: y)) else { return [:] }
            return inspector.payload(hit)
        case "desktop_get_selection":
            return try ElementInspector(windows: windows).selection(windowId: args["windowId"] as? String)
        case "desktop_launch":
            guard let id = args["appId"] as? String else { throw Refusal.invalid }
            try session.requireInput()
            if let launched = try await applications.launch(id, expectedImage: expectedImage, liveCheck: liveCheck),
               let date = launched.launched {
                liveCheckLaunches[launched.pid] = date
            }
            latest = nil
            return ["ok": true]
        case "desktop_capture":
            guard CGPreflightScreenCaptureAccess() else { throw Refusal.screenRecording }
        case "desktop_read" where args["source"] as? String == "ocr":
            guard CGPreflightScreenCaptureAccess() else { throw Refusal.screenRecording }
        default:
            guard AXIsProcessTrusted() else { throw Refusal.accessibility }
        }

        guard let key = args["windowId"] as? String else { throw Refusal.invalid }
        if standalone, name == "desktop_clipboard", ProcessInfo.processInfo.environment["OAOS_MCP_ALLOW_CLIPBOARD"] != "1" {
            throw Refusal("clipboard-disabled", "Enable clipboard access explicitly for this standalone client before using the tool.")
        }
        let windowAction = name == "desktop_window" ? args["action"] as? String : nil
        let restoring = windowAction == "restore"
        if standalone, windowAction == "close", ProcessInfo.processInfo.environment["OAOS_MCP_ALLOW_WINDOW_CLOSE"] != "1" {
            throw Refusal("not-allowed", "Close the window yourself or enable OAOS_MCP_ALLOW_WINDOW_CLOSE for this standalone client.")
        }
        let liveCheckClose = name == "desktop_key" && args["key"] as? String == Catalog.liveCheckClose
        let target: DesktopWindow
        do {
            target = try windows.require(key, readOnly: name == "desktop_capture", allowManagedMinimized: restoring)
        } catch is Refusal where liveCheckClose {
            throw Refusal.invalid
        }
        if ["desktop_window", "desktop_shortcut", "desktop_clipboard"].contains(name),
           !standalone, expectedImage != target.identity.bundle { throw Refusal.stale }
        if liveCheckClose {
            let launchedHere = liveCheckLaunches[target.pid].map { $0 == target.identity.launched } ?? false
            guard Catalog.allowsLiveCheckClose(Catalog.liveCheckClose, liveCheck: liveCheck,
                                               bundle: target.identity.bundle, launchedHere: launchedHere) else {
                throw Refusal.invalid
            }
        }
        if attachOverlay {
            if name == "desktop_focus" { try session.resumeStandalone() }
            try session.setOverlay(target)
        }
        switch name {
        case "desktop_snapshot", "desktop_find":
            return try await snapshot(target, query: SnapshotQuery(args, find: name == "desktop_find"))
        case "desktop_wait":
            return try await wait(target, query: SnapshotQuery(args, find: true, wait: true), absent: args["condition"] as? String == "absent")
        case "desktop_read":
            return try await readText(target, args: args)
        case "desktop_batch", "desktop_file_dialog":
            return try await readViews(target, reads: args["reads"] as? [String] ?? ["dialog"])
        case "desktop_shortcut", "desktop_clipboard":
            return try focusedAction(name, target: target, args: args)
        case "desktop_read_table":
            defer { latest = nil }
            guard let id = integer(args["elementId"]), let state = latest else { throw Refusal.stale }
            try requireTable(target, id: id, root: state.root)
            let result = try await Task.detached {
                guard let table = state.nodes.first(where: { $0.id == id }) else { throw Refusal.stale }
                return try WindowReads.table(table.node, root: state.root, pid: state.target.pid)
            }.value
            try revalidate(target)
            try requireTable(target, id: id, root: state.root)
            return result.wire
        case "desktop_capture":
            var outline: CGRect?
            if let id = integer(args["outline"]) {
                guard AXIsProcessTrusted() else { throw Refusal.accessibility }
                outline = try selected(target, id: id, forInput: false).bounds
            }
            return try await Capture.read(target, element: outline, region: Capture.region(args),
                                          desktopRect: Capture.requestedRect(args["rect"])) {
                try self.checkCapture(target, readOnly: true)
            }
        case "desktop_focus":
            try await focus(target)
        case "desktop_window":
            guard let windowAction else { throw Refusal.invalid }
            latest = nil
            let root = try AX.matchingWindow(AX.app(target.pid), target: target, allowMinimized: restoring)
            try windowManagement.apply(windowAction, target: target, root: root,
                                       bounds: WindowManagement.bounds(args, action: windowAction)) {
                try self.session.requireInput()
                let live = try self.windows.require(key, allowManagedMinimized: restoring)
                guard live.identity == target.identity else { throw Refusal.stale }
                try AX.requireWithin(root, root: root, pid: target.pid)
            }
            if windowAction == "minimize" || restoring {
                windows.recordMinimized(target, windowAction == "minimize")
            }
        default:
            let result = try mutate(name, target: target, args: args)
            latest = nil
            return result
        }
        latest = nil
        return ["ok": true]
    }

    private func checkCapture(_ target: DesktopWindow, readOnly: Bool = false) throws {
        guard AXIsProcessTrusted() else { throw Refusal.accessibility }
        try revalidate(target, readOnly: readOnly)
        let root = try AX.matchingWindow(AX.app(target.pid), target: target)
        var check = Snapshot(target: target, root: root, foregroundGeneration: nil)
        var id = 0
        check.read { id += 1; return id }
        try DesktopInputPolicy.requireCaptureSafe(secure: check.nodes.contains(where: \.secure), truncated: check.truncated)
    }

    private func requireTable(_ target: DesktopWindow, id: Int, root: AXUIElement) throws {
        let table = try selected(target, id: id, forInput: false)
        try AX.requireWithin(table.node, root: root, pid: target.pid)
        guard AX.name(table.node) == table.name, AX.role(table.node) == table.role else { throw Refusal.stale }
    }

    private func readText(_ target: DesktopWindow, args: JSON) async throws -> JSON {
        let source = args["source"] as? String ?? "accessibility"
        if source == "ocr" {
            let image = try await Capture.windowImage(target) { try self.checkCapture(target) }
            let text = try await WindowReads.recognize(image)
            try revalidate(target)
            return WindowReads.textResult(text, source: source)
        }
        defer { latest = nil }
        let result = try await snapshot(target, query: SnapshotQuery(args, find: false))
        guard let elements = result["elements"] as? [JSON], let truncated = result["truncated"] as? Bool else { throw Refusal.unavailable }
        return try WindowReads.text(elements, truncated: truncated, source: source)
    }

    private func revalidate(_ target: DesktopWindow, readOnly: Bool = false) throws {
        let live = try windows.require(target.key, readOnly: readOnly)
        guard live.identity == target.identity, AX.sameGeometry(live.bounds, target.bounds) else { throw Refusal.stale }
    }

    private func frontmost(_ target: DesktopWindow, root: AXUIElement, app: AXUIElement) -> Bool {
        guard NSWorkspace.shared.frontmostApplication?.processIdentifier == target.pid,
              let focused = AX.element(app, kAXFocusedWindowAttribute) else { return false }
        return AX.isWindowOrAttachedSheet(focused, of: root, pid: target.pid)
    }

    private func focus(_ target: DesktopWindow) async throws {
        try session.requireInput()
        let app = AX.app(target.pid)
        let root = try AX.matchingWindow(app, target: target)
        guard let running = NSRunningApplication(processIdentifier: target.pid) else { throw Refusal.stale }
        if frontmost(target, root: root, app: app) { return }
        try revalidate(target)
        running.activate(options: [])
        AXUIElementPerformAction(root, kAXRaiseAction as CFString)
        AXUIElementSetAttributeValue(root, kAXMainAttribute as CFString, kCFBooleanTrue)
        for _ in 0..<10 {
            if frontmost(target, root: root, app: app) { return }
            try await Task.sleep(for: .milliseconds(20))
            try session.requireInput()
        }
        throw Refusal("focus-failed", "macOS kept another window in front. Bring the target forward yourself, then take a snapshot.")
    }

    private func wait(_ target: DesktopWindow, query: SnapshotQuery, absent: Bool) async throws -> JSON {
        latest = nil
        return try await SnapshotQuery.waitFor(absent: absent, checkTime: query.checkTime) {
            try await snapshot(windows.require(target.key), query: query)
        } pause: {
            latest = nil
            try await Task.sleep(for: .milliseconds(100))
        }
    }

    private func snapshot(_ target: DesktopWindow, query: SnapshotQuery) async throws -> JSON {
        let prior = latest
        latest = nil
        let parent: AXUIElement?
        if let parentID = query.parent {
            guard let prior, prior.target.id == target.id, prior.target.identity == target.identity,
                  let node = prior.nodes.first(where: { $0.id == parentID && !$0.secure }) else { throw Refusal.stale }
            parent = node.node
        } else {
            parent = nil
        }
        let app = AX.app(target.pid)
        let root = try AX.matchingWindow(app, target: target)
        let generation = frontmost(target, root: root, app: app) ? session.foregroundGeneration : nil
        if let parent { try AX.requireWithin(parent, root: root, pid: target.pid) }
        let first = elementSequence
        elementSequence += Snapshot.maxElements
        let request = Snapshot(target: target, root: root, foregroundGeneration: generation, scope: parent)
        let deadline = query.deadline
        let maxDepth = query.depth ?? Snapshot.maxDepth
        let state = await Task.detached {
            var sequence = first
            var state = request
            state.read(deadline: deadline, maxDepth: maxDepth) {
                sequence += 1
                return sequence
            }
            return state
        }.value
        try query.checkTime()
        try revalidate(target)
        let current = try AX.matchingWindow(app, target: target)
        guard CFEqual(current, root) else { throw Refusal.stale }
        if let parent { try AX.requireWithin(parent, root: root, pid: target.pid) }
        let (rows, textClipped) = try query.select(state.nodes)
        latest = state
        var result: JSON = ["windowId": target.key, "elements": rows, "truncated": state.truncated || textClipped]
        guard query.incremental else { return result }

        let snapshotID = UUID().uuidString.lowercased()
        let diff = query.baseID.flatMap { baseID in
            baseline?.windowID == target.key ? baseline?.diff(baseID: baseID, current: rows) : nil
        }
        baseline = SnapshotBaseline(windowID: target.key, id: snapshotID, rows: rows)
        result["snapshotId"] = snapshotID
        if let diff {
            let diffSize = (try? JSONSerialization.data(withJSONObject: diff).count) ?? Int.max
            let rowsSize = (try? JSONSerialization.data(withJSONObject: rows).count) ?? 0
            if query.mode == "diff" || diffSize < rowsSize {
                result["diff"] = diff
                if standalone { result.removeValue(forKey: "elements") }
            }
        }
        return result
    }

    private func readViews(_ target: DesktopWindow, reads: [String]) async throws -> JSON {
        let snapshot = try await snapshot(target, query: SnapshotQuery([:], find: false))
        guard let elements = snapshot["elements"] as? [JSON],
              let state = latest else { throw Refusal.stale }
        let truncated = snapshot["truncated"] as? Bool ?? true
        var result: JSON = ["windowId": target.key]
        if reads.contains("snapshot") {
            let publicRows = standalone ? elements.map { row in
                row.filter { $0.key != "itemPath" && $0.key != "explorerNavigation" }
            } : elements
            result["snapshot"] = ["windowId": target.key, "truncated": truncated, "elements": publicRows] as JSON
        }
        if reads.contains("text") {
            result["text"] = try WindowReads.text(elements, truncated: truncated, source: "accessibility")
        }
        if reads.contains("dialog") {
            let found = state.nodes.contains { node in
                guard !node.secure else { return false }
                let identifier = AX.string(node.node, kAXIdentifierAttribute)
                return identifier == "NSOpenPanel" || identifier == "NSSavePanel"
            }
            result["dialog"] = ["present": found, "truncated": truncated]
        }
        try revalidate(target)
        return result
    }

    private func focusedAction(_ name: String, target: DesktopWindow, args: JSON) throws -> JSON {
        guard !target.isFinder else { throw Refusal.unavailable }
        let state = try requireSnapshot(target)
        let app = AX.app(target.pid)
        guard let focused = AX.element(app, kAXFocusedUIElementAttribute) else { throw Refusal.stale }
        try AX.requireWithin(focused, root: state.root, pid: target.pid)
        guard let cached = state.nodes.first(where: { CFEqual($0.node, focused) }) else { throw Refusal.stale }
        _ = try selected(target, id: cached.id)
        _ = try requireSnapshot(target)
        guard let current = AX.element(app, kAXFocusedUIElementAttribute), CFEqual(current, focused) else {
            throw Refusal.stale
        }
        try AX.requireWithin(current, root: state.root, pid: target.pid)
        try session.requireInput()
        latest = nil
        if name == "desktop_shortcut" {
            try session.key(args["action"] as? String == "find" ? 3 : 0, modifiers: .maskCommand, pid: target.pid)
            return ["ok": true]
        }

        let clipboard = NSPasteboard.general
        if let replacement = args["text"] as? String {
            clipboard.clearContents()
            guard clipboard.setString(replacement, forType: .string) else {
                throw Refusal("clipboard-unavailable", "macOS did not complete the clipboard request. Check the clipboard before trying again.")
            }
            return ["ok": true]
        }
        let text = clipboard.string(forType: .string) ?? ""
        return ["text": String(decoding: text.utf16.prefix(Catalog.clipboardLimit), as: UTF16.self),
                "truncated": text.utf16.count > Catalog.clipboardLimit]
    }

    private func requireSnapshot(_ target: DesktopWindow) throws -> Snapshot {
        try session.requireInput()
        try revalidate(target)
        guard let state = latest, state.target.id == target.id, state.target.identity == target.identity,
              AX.sameGeometry(state.target.bounds, target.bounds), state.foregroundGeneration == session.foregroundGeneration,
              frontmost(target, root: state.root, app: AX.app(target.pid)) else { throw Refusal.stale }
        return state
    }

    private func selected(_ target: DesktopWindow, id: Int, forInput: Bool = true) throws -> SnapshotNode {
        guard let state = latest, state.target.id == target.id, state.target.identity == target.identity,
              AX.sameGeometry(state.target.bounds, target.bounds), let selected = state.nodes.first(where: { $0.id == id }),
              let bounds = selected.bounds, AX.owned(selected.node, by: target.pid),
              AX.bounds(selected.node) == bounds else { throw Refusal.stale }
        if forInput {
            let item = selected.item
            let role = AX.role(selected.node)
            guard selected.secure == false else { throw Refusal.secure }
            try AX.requireWithin(selected.node, root: state.root, pid: target.pid)
            guard AX.flag(selected.node, kAXEnabledAttribute) != false,
                  target.bounds.contains(CGPoint(x: bounds.midX, y: bounds.midY)),
                  selected.name == AX.name(selected.node),
                  selected.role == role || (item != nil && selected.role == "list-item") else { throw Refusal.stale }
        }
        return selected
    }

    private func mutate(_ name: String, target: DesktopWindow, args: JSON) throws -> JSON {
        if target.isFinder, name == "desktop_type" {
            throw Refusal("not-allowed", "Enter paths and text yourself in Finder.")
        }
        if target.isFinder, name == "desktop_key",
           let key = args["key"] as? String, ["Delete", "Backspace"].contains(key) {
            throw Refusal("not-allowed", "Use Delete and Backspace yourself in Finder.")
        }

        let state = try requireSnapshot(target)
        let node = try integer(args["elementId"]).map { try selected(target, id: $0) }
        switch name {
        case "desktop_invoke":
            guard let node else { throw Refusal.invalid }
            if target.isFinder {
                try requireFinderItem(node)
                if let item = node.item, item.isZip { return try item.browseArchive() }
            }
            try invoke(node, target: target)
        case "desktop_type":
            guard let node, let text = args["text"] as? String else { throw Refusal.invalid }
            return try type(text, into: node, target: target, clearFirst: boolean(args["clearFirst"]) == true)
        case "desktop_select":
            guard let node else { throw Refusal.invalid }
            try select(node, target: target)
        case "desktop_key":
            guard let key = args["key"] as? String else { throw Refusal.invalid }
            return try sendKey(key, target: target, state: state, confirmedElementID: integer(args["confirmedElementId"]))
        case "desktop_scroll":
            guard let direction = args["direction"] as? String else { throw Refusal.invalid }
            try scroll(direction, node: node, target: target, root: state.root)
        default:
            throw Refusal.invalid
        }
        return ["ok": true]
    }

    private func invoke(_ node: SnapshotNode, target: DesktopWindow) throws {
        var raw: CFArray?
        if AXUIElementCopyActionNames(node.node, &raw) == .success, let actions = raw as? [String] {
            for action in [kAXPressAction, kAXConfirmAction, kAXPickAction] where actions.contains(action) {
                let state = try requireSnapshot(target)
                _ = try selected(target, id: node.id)
                try AX.requireWithin(node.node, root: state.root, pid: target.pid, activating: true)
                if target.isFinder { try requireFinderItem(node) }
                switch AXUIElementPerformAction(node.node, action as CFString) {
                case .success: return
                case .actionUnsupported: continue
                default: throw Refusal.unavailable
                }
            }
        }
        throw Refusal("not-allowed", "Choose an enabled element with an available action from a fresh snapshot.")
    }

    private func select(_ node: SnapshotNode, target: DesktopWindow) throws {
        let attribute = kAXSelectedAttribute as CFString
        var settable = DarwinBoolean(false)
        guard !target.isFinder, AXUIElementIsAttributeSettable(node.node, attribute, &settable) == .success, settable.boolValue else {
            throw Refusal("selection-unsupported", "Choose an enabled item with an accessibility selection control outside Finder.")
        }
        _ = try requireSnapshot(target)
        _ = try selected(target, id: node.id)
        latest = nil
        let status = AXUIElementSetAttributeValue(node.node, attribute, kCFBooleanTrue)
        try Self.verifySelection(status == .success && AX.flag(node.node, kAXSelectedAttribute) == true)
    }

    nonisolated static func verifySelection(_ selected: Bool) throws {
        guard selected else {
            throw Refusal("selection-unverified", "The app did not confirm the selection. Take a fresh snapshot before trying again.")
        }
    }

    nonisolated static func verifyReplacement(_ actual: String?, _ expected: String) throws {
        guard let actual, actual.utf16.elementsEqual(expected.utf16) else {
            throw Refusal("replacement-unverified", "The app did not confirm the replacement text. Check the field before trying again.")
        }
    }

    private func type(_ text: String, into node: SnapshotNode, target: DesktopWindow, clearFirst: Bool) throws -> JSON {
        guard ["edit", "document", "combobox"].contains(node.role),
              text.unicodeScalars.contains(where: CharacterSet.controlCharacters.contains) == false else {
            throw Refusal("not-allowed", "Choose a text field and use plain text without control characters.")
        }
        var settable = DarwinBoolean(false)
        if AXUIElementIsAttributeSettable(node.node, kAXValueAttribute as CFString, &settable) == .success, settable.boolValue {
            _ = try requireSnapshot(target)
            _ = try selected(target, id: node.id)
            if clearFirst { latest = nil }
            guard AXUIElementSetAttributeValue(node.node, kAXValueAttribute as CFString, text as CFString) == .success else {
                throw Refusal.unavailable
            }
            if clearFirst {
                try AX.requireWithin(node.node, root: AX.matchingWindow(AX.app(target.pid), target: target), pid: target.pid)
                try Self.verifyReplacement(AX.valueText(AX.attribute(node.node, kAXValueAttribute)), text)
                return ["ok": true, "replaced": true]
            }
            let caret = moveCaretToEnd(of: text, in: node, target: target)
            return ["ok": true, "caret": caret ? "end" : "unchanged"]
        }

        if clearFirst { throw Refusal("replacement-unsupported", "Choose a field with a writable accessibility value to replace its text.") }
        _ = try requireSnapshot(target)
        _ = try selected(target, id: node.id)
        let app = AX.app(target.pid)
        AXUIElementSetAttributeValue(node.node, kAXFocusedAttribute as CFString, kCFBooleanTrue)
        var sent = false
        do {
            for chunk in unicodeChunks(text) {
                guard let focused = AX.element(app, kAXFocusedUIElementAttribute), CFEqual(focused, node.node) else { throw Refusal.stale }
                _ = try requireSnapshot(target)
                _ = try selected(target, id: node.id)
                try session.key(0, text: chunk, pid: target.pid)
                sent = true
            }
        } catch {
            if sent { latest = nil }
            throw error
        }
        return ["ok": true]
    }

    private func moveCaretToEnd(of text: String, in node: SnapshotNode, target: DesktopWindow) -> Bool {
        let attribute = kAXSelectedTextRangeAttribute as CFString
        var settable = DarwinBoolean(false)
        guard AXUIElementIsAttributeSettable(node.node, attribute, &settable) == .success, settable.boolValue else {
            return false
        }
        var range = textEndRange(text)
        guard let value = AXValueCreate(.cfRange, &range),
              (try? requireSnapshot(target)) != nil,
              (try? selected(target, id: node.id)) != nil else { return false }
        return AXUIElementSetAttributeValue(node.node, attribute, value) == .success
    }

    private func sendKey(_ key: String, target: DesktopWindow, state: Snapshot, confirmedElementID: Int?) throws -> JSON {
        let app = AX.app(target.pid)
        let liveCheckClose = key == Catalog.liveCheckClose
        let modifiers: CGEventFlags = liveCheckClose ? .maskCommand : key == "Shift+Tab" ? .maskShift : []
        guard let code = liveCheckClose ? UInt16(13) : Catalog.keys[key],
              let focused = AX.element(app, kAXFocusedUIElementAttribute) else { throw Refusal.stale }
        try AX.requireWithin(focused, root: state.root, pid: target.pid)
        guard let cached = state.nodes.first(where: { CFEqual($0.node, focused) }) else { throw Refusal.stale }
        let node = try selected(target, id: cached.id)
        try DesktopInputPolicy.requireKeyConfirmation(key, role: node.role, confirmed: confirmedElementID == node.id)
        if key == "Enter" {
            let cachedDefault = state.nodes.first { $0.states["default"] as? Bool == true }
            let currentDefault = AX.element(state.root, kAXDefaultButtonAttribute)
            switch (cachedDefault, currentDefault) {
            case (nil, nil): break
            case let (cached?, current?) where CFEqual(cached.node, current) && cached.name == AX.name(current):
                try AX.requireWithin(current, root: state.root, pid: target.pid, activating: true)
            default: throw Refusal.stale
            }
        }
        let isActivation = key == "Enter" || key == "Space"
        if isActivation {
            guard node.states["focused"] as? Bool == true else { throw Refusal.stale }
            try AX.requireWithin(node.node, root: state.root, pid: target.pid, activating: true)
        }
        if target.isFinder && isActivation {
            try requireFinderItem(node)
            try requireSingleFinderSelection(node, root: state.root)
        }
        _ = try requireSnapshot(target)
        guard let current = AX.element(app, kAXFocusedUIElementAttribute), CFEqual(current, focused) else { throw Refusal.stale }
        if target.isFinder, isActivation, let item = node.item, item.isZip {
            return try item.browseArchive()
        }
        try session.key(code, modifiers: modifiers, pid: target.pid)
        return ["ok": true]
    }

    private func requireFinderItem(_ node: SnapshotNode) throws {
        try FinderItem.requireOpenable(node.item)
        let current = AX.finderItem(node.node)
        try FinderItem.requireOpenable(current)
        guard current == node.item else { throw Refusal.stale }
        if standalone, let item = current, FinderItem.executableExtensions.contains(item.fileExtension) {
            throw Refusal("confirmation-required", "Open executable files and installers yourself in Finder.")
        }
    }

    private func requireSingleFinderSelection(_ node: SnapshotNode, root: AXUIElement) throws {
        var current = node.node
        for _ in 0...Snapshot.maxDepth {
            let selected = AX.elements(current, kAXSelectedChildrenAttribute) + AX.elements(current, kAXSelectedRowsAttribute)
            if let first = selected.first {
                if CFEqual(first, node.node), selected.allSatisfy({ CFEqual($0, first) }) { return }
                break
            }
            if CFEqual(current, root) { break }
            guard let parent = AX.element(current, kAXParentAttribute), CFEqual(current, parent) == false else { break }
            current = parent
        }
        throw Refusal("not-allowed", "Select and focus one Finder item, then take a new snapshot.")
    }

    private func scroll(_ direction: String, node: SnapshotNode?, target: DesktopWindow, root: AXUIElement) throws {
        let bounds = node?.bounds ?? target.bounds
        let point = CGPoint(x: bounds.midX, y: bounds.midY)
        let desktop = AXUIElementCreateSystemWide()
        var hit: AXUIElement?
        guard windows.isTopWindow(target, at: point),
              AXUIElementCopyElementAtPosition(desktop, Float(point.x), Float(point.y), &hit) == .success,
              let hit else { throw Refusal.stale }
        try AX.requireWithin(hit, root: node?.node ?? root, pid: target.pid)
        try AX.requireWithin(hit, root: root, pid: target.pid)
        var current = hit
        for depth in 0...Snapshot.maxDepth {
            try DesktopInputPolicy.requireWheelAllowed(AX.role(current))
            if CFEqual(current, root) { break }
            guard depth < Snapshot.maxDepth, let ancestor = AX.element(current, kAXParentAttribute),
                  CFEqual(current, ancestor) == false else { throw Refusal.stale }
            current = ancestor
        }
        _ = try requireSnapshot(target)
        guard windows.isTopWindow(target, at: point) else { throw Refusal.stale }
        try session.scroll(at: point, direction: direction)
    }
}
