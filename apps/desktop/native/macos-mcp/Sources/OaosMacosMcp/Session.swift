import AppKit
import CoreGraphics

struct IdleTracker<Key: Hashable> {
    private var lastEvents: [Key: TimeInterval] = [:]
    private var ownEvents: [Key: TimeInterval] = [:]

    mutating func posted(_ types: [Key], at now: TimeInterval) {
        for type in types { ownEvents[type] = now }
    }

    mutating func reset(_ type: Key, now: TimeInterval, idle: TimeInterval) -> Bool {
        guard idle.isFinite, idle > 0 else { return false }
        let event = now - idle
        let previous = lastEvents.updateValue(event, forKey: type)
        guard let previous, event > previous + 0.02 else { return false }
        if let own = ownEvents[type], abs(event - own) <= 0.025 && now - own <= 0.2 { return false }
        return true
    }
}

@MainActor
final class Session {
    private static let inputTypes: [(CGEventType, String)] = [
        (.keyDown, "keyboard"), (.keyUp, "keyboard"), (.flagsChanged, "keyboard"),
        (.leftMouseDown, "mouse"), (.leftMouseUp, "mouse"), (.rightMouseDown, "mouse"),
        (.rightMouseUp, "mouse"), (.otherMouseDown, "mouse"), (.otherMouseUp, "mouse"),
        (.mouseMoved, "mouse"), (.leftMouseDragged, "mouse"), (.rightMouseDragged, "mouse"),
        (.otherMouseDragged, "mouse"), (.scrollWheel, "mouse")
    ]

    private let windows: Windows
    private let parentPid: pid_t
    private let standalone: Bool
    private let clientPids: Set<pid_t>
    private let clientBundles: Set<String>
    private let emit: (String, String?) -> Void
    private let overlay = Overlay()
    private var target: DesktopWindow?
    private var timer: Timer?
    private var locked = false
    private var reviewing = false
    private var pauseReason: String?
    private var foregroundPid = NSWorkspace.shared.frontmostApplication?.processIdentifier
    private(set) var foregroundGeneration = 0
    private var idle = IdleTracker<CGEventType>()
    private var lastInput = -Double.infinity
    private var lastPointer = CGEvent(source: nil)?.location
    private let source = CGEventSource(stateID: .privateState)

    init(windows: Windows, parentPid: pid_t, standalone: Bool,
         clientPids: Set<pid_t> = [], clientBundles: Set<String> = [],
         emit: @escaping (String, String?) -> Void) {
        self.windows = windows
        self.parentPid = parentPid
        self.standalone = standalone
        self.clientPids = clientPids
        self.clientBundles = clientBundles
        self.emit = emit
    }

    func start() {
        let center = DistributedNotificationCenter.default()
        center.addObserver(forName: Notification.Name("com.apple.screenIsLocked"), object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.lock() }
        }
        if standalone {
            center.addObserver(forName: Notification.Name("com.apple.screenIsUnlocked"), object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.locked = false }
            }
        }
        NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didActivateApplicationNotification,
                                                          object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated {
                self?.foregroundGeneration += 1
                self?.foregroundPid = NSWorkspace.shared.frontmostApplication?.processIdentifier
            }
        }
        let session = CGSessionCopyCurrentDictionary() as? JSON
        if session?["CGSSessionScreenIsLocked"] as? Bool == true { lock() }

        let timer = Timer(timeInterval: 0.1, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.tick() }
        }
        self.timer = timer
        RunLoop.main.add(timer, forMode: .common)
        pollInput()
    }

    func setReview(_ pending: Bool) {
        pollInput()
        reviewing = pending
    }

    func setOverlay(_ window: DesktopWindow?) throws {
        guard let window else { clearOverlay(); return }
        if standalone { try requireInput() }
        guard pauseReason == nil, restrictedSession() == false, NSScreen.screens.isEmpty == false else {
            throw Refusal("overlay-unavailable", "Unlock macOS and start a desktop control session from the interactive desktop.")
        }
        target = window
        overlay.show(around: window.bounds) { [weak self] in self?.suspend("overlay-stop") }
        if standalone, !overlay.isVisible {
            clearOverlay()
            throw Refusal("overlay-unavailable", "macOS could not show the control indicator. Use the interactive desktop and try again.")
        }
    }

    func requireInput() throws {
        pollInput()
        if standalone, pauseReason != nil || restrictedSession() { throw inputPaused() }
        guard restrictedSession() == false, reviewing == false, pauseReason == nil else {
            throw Refusal("not-allowed", "Input is paused. Finish the review or start a new desktop control session.")
        }
    }

    func resumeStandalone() throws {
        guard standalone else { return }
        guard unlockedConsole() else { throw inputPaused() }
        locked = false
        if pauseReason != nil {
            pollInput()
            pauseReason = nil
        }
    }

    private func inputPaused() -> Refusal {
        Refusal("input-paused", "Desktop input is paused (\(pauseReason ?? "session-locked")). " +
                "Unlock macOS if needed and confirm with the user before calling desktop_focus to resume.")
    }

    private func restrictedSession() -> Bool { locked || !unlockedConsole() }

    private func unlockedConsole() -> Bool {
        guard let session = CGSessionCopyCurrentDictionary() as? JSON else { return false }
        return session[kCGSessionOnConsoleKey] as? Bool == true && session["CGSSessionScreenIsLocked"] as? Bool != true
    }

    private func tick() {
        let current = NSWorkspace.shared.frontmostApplication?.processIdentifier
        if current != foregroundPid {
            foregroundPid = current
            foregroundGeneration += 1
        }
        if let session = CGSessionCopyCurrentDictionary() as? JSON, session["CGSSessionScreenIsLocked"] as? Bool == true {
            lock()
        }
        pollInput()
        if windows.track(), let target {
            if windows.isPresent(target.id, identity: target.identity) == false {
                suspend("target-closed", value: target.key)
            } else if let live = try? windows.require(target.key) {
                overlay.move(around: live.bounds)
            } else {
                overlay.hide()
            }
        }
    }

    private func clearOverlay() {
        overlay.hide()
        target = nil
    }

    private func lock() {
        guard locked == false else { return }
        locked = true
        suspend("session-locked")
    }

    private func suspend(_ type: String, value: String? = nil) {
        pauseReason = type
        clearOverlay()
        emit(type, value)
    }

    // TODO(ugur): confirm HID idle polling instead of an event tap (avoids the Input Monitoring prompt)
    private func pollInput() {
        let now = ProcessInfo.processInfo.systemUptime
        let pointer = CGEvent(source: nil)?.location
        var device: String?
        for (type, name) in Self.inputTypes {
            let time = CGEventSource.secondsSinceLastEventType(.hidSystemState, eventType: type)
            guard idle.reset(type, now: now, idle: time) else { continue }
            if (type == .leftMouseDown || type == .leftMouseUp), overlay.pointerOverStop { continue }
            if type == .mouseMoved, let old = lastPointer, let new = pointer,
               hypot(new.x - old.x, new.y - old.y) < 3 { continue }
            if device == nil || name == "keyboard" { device = name }
        }
        lastPointer = pointer
        guard let device, reviewing == false, pauseReason == nil, restrictedSession() == false else { return }
        let frontmost = NSWorkspace.shared.frontmostApplication
        if let frontmost {
            let pid = frontmost.processIdentifier
            let bundle = frontmost.bundleIdentifier?.lowercased()
            // TODO(ugur): confirm ignoring physical input while an ancestor MCP client has focus in standalone mode (enables approval prompts without pausing control)
            if pid == getpid() || (parentPid != 0 && pid == parentPid) ||
                (standalone && (clientPids.contains(pid) || bundle.map { clientBundles.contains($0) } == true)) ||
                (!standalone && bundle == AppPolicy.hostBundle) { return }
        } else if !standalone {
            return
        }
        if target != nil {
            suspend("real-input", value: device)
        } else if !standalone, now - lastInput >= 0.5 {
            lastInput = now
            emit("real-input", device)
        }
    }

    func key(_ key: UInt16, modifiers: CGEventFlags = [], text: String? = nil, pid: pid_t) throws {
        try requireInput()
        try requireReleasedModifiers()
        guard let source,
              let down = CGEvent(keyboardEventSource: source, virtualKey: key, keyDown: true),
              let up = CGEvent(keyboardEventSource: source, virtualKey: key, keyDown: false) else { throw Refusal.unavailable }
        down.flags = modifiers
        up.flags = down.flags
        if let text {
            let utf16 = Array(text.utf16)
            utf16.withUnsafeBufferPointer { buffer in
                down.keyboardSetUnicodeString(stringLength: buffer.count, unicodeString: buffer.baseAddress)
                up.keyboardSetUnicodeString(stringLength: buffer.count, unicodeString: buffer.baseAddress)
            }
        }
        idle.posted([.keyDown, .keyUp], at: ProcessInfo.processInfo.systemUptime)
        down.postToPid(pid)
        up.postToPid(pid)
    }

    private func requireReleasedModifiers() throws {
        let flags = CGEventSource.flagsState(.hidSystemState)
        let modifiers: CGEventFlags = [.maskShift, .maskControl, .maskAlternate, .maskCommand, .maskSecondaryFn]
        guard flags.intersection(modifiers).isEmpty,
              CGEventSource.keyState(.hidSystemState, key: 57) == false,
              (0...4).allSatisfy({ button in
                  guard let button = CGMouseButton(rawValue: UInt32(button)) else { return true }
                  return CGEventSource.buttonState(.hidSystemState, button: button) == false
              }) else {
            throw Refusal("not-allowed", "Release held modifier keys and mouse buttons, then try the action again.")
        }
    }

    func scroll(at point: CGPoint, direction: String) throws {
        try requireInput()
        try requireReleasedModifiers()
        let vertical: Int32 = direction == "up" ? 3 : direction == "down" ? -3 : 0
        let horizontal: Int32 = direction == "left" ? 3 : direction == "right" ? -3 : 0
        guard let source, let event = CGEvent(scrollWheelEvent2Source: source, units: .line,
                                              wheelCount: 2, wheel1: vertical, wheel2: horizontal, wheel3: 0) else {
            throw Refusal.unavailable
        }
        event.location = point
        idle.posted([.scrollWheel], at: ProcessInfo.processInfo.systemUptime)
        event.post(tap: .cghidEventTap)
    }
}
