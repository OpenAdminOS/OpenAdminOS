import AppKit
import ApplicationServices

@MainActor
final class Picker {
    private let overlay = Overlay()
    private var mouseDown: CGPoint?
    private var click: CGPoint?
    private var tapDisabled = false
    private var escaped = false
    private var escapeHeld = false

    static func timeout(_ params: JSON) throws -> Int {
        guard let value = params["timeoutMs"] else { return 15_000 }
        guard let timeout = integer(value), (250...60_000).contains(timeout) else { throw Refusal.invalid }
        return timeout
    }

    func run(inspecting inspector: ElementInspector, timeoutMs: Int, checkSession: () throws -> Void) async throws -> JSON {
        guard AXIsProcessTrusted() else { throw Refusal.accessibility }
        try checkSession()
        inspector.windows.pruneInspectionTargets()
        let mouseMask = (CGEventMask(1) << CGEventType.leftMouseDown.rawValue) |
                        (CGEventMask(1) << CGEventType.leftMouseUp.rawValue)
        let keyboardMask = (CGEventMask(1) << CGEventType.keyDown.rawValue) |
                           (CGEventMask(1) << CGEventType.keyUp.rawValue)
        // Active filtering uses Accessibility. Retain mouse selection if macOS refuses the keyboard mask.
        if Task.isCancelled { return ["cancelled": true] }
        let keyboardTap = eventTap(mask: mouseMask | keyboardMask)
        guard let tap = keyboardTap ?? eventTap(mask: mouseMask) else {
            throw Refusal("picker-input-unavailable", "Nova could not intercept the selection click. Check OpenAdminOS in Accessibility settings and try again.")
        }
        guard let source = CFMachPortCreateRunLoopSource(nil, tap, 0) else {
            CFMachPortInvalidate(tap)
            throw Refusal("picker-input-unavailable", "Nova could not intercept the selection click. Check OpenAdminOS in Accessibility settings and try again.")
        }
        CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
        CGEvent.tapEnable(tap: tap, enable: true)
        defer {
            overlay.hide()
            CGEvent.tapEnable(tap: tap, enable: false)
            CFRunLoopRemoveSource(CFRunLoopGetMain(), source, .commonModes)
            CFMachPortInvalidate(tap)
        }

        let clock = ContinuousClock()
        let deadline = clock.now + .milliseconds(timeoutMs)
        var lastPoint: CGPoint?
        var lastHit: ElementInspector.Hit?
        var refresh = clock.now
        var escapeReady = !CGEventSource.keyState(.combinedSessionState, key: 0x35)
        var escapeWasDown = false
        while clock.now < deadline {
            if Task.isCancelled { return ["cancelled": true] }
            try checkSession()
            if tapDisabled {
                throw Refusal("picker-input-interrupted", "macOS interrupted element selection. Start the picker again.")
            }
            if escaped {
                overlay.hide()
                if !escapeHeld { return ["cancelled": true] }
                try? await Task.sleep(for: .milliseconds(24))
                continue
            }
            // macOS may accept a mixed mask but omit the keyboard events.
            let escape = CGEventSource.keyState(.combinedSessionState, key: 0x35)
            if escape && escapeReady && (keyboardTap == nil || escapeWasDown) { return ["cancelled": true] }
            escapeWasDown = escape && escapeReady
            escapeReady = escapeReady || !escape
            if let click {
                guard let hit = try inspector.hit(at: click) else {
                    throw Refusal("no-element", "Point inside a visible app window and start the picker again.")
                }
                return ["element": inspector.pickPayload(hit, at: click)]
            }

            if mouseDown == nil, let point = CGEvent(source: nil)?.location, point != lastPoint || clock.now >= refresh {
                lastPoint = point
                if clock.now >= refresh {
                    refresh = clock.now + .milliseconds(250)
                    lastHit = nil
                }
                do {
                    lastHit = try inspector.hit(at: point, cached: lastHit, remember: false)
                    if let hit = lastHit {
                        overlay.showHighlight(around: hit.bounds)
                    } else {
                        overlay.hide()
                    }
                } catch let refusal as Refusal where refusal.code == "blocked-app" || refusal.code == "stale-element" {
                    lastHit = nil
                    overlay.hide()
                }
            }
            try? await Task.sleep(for: .milliseconds(24))
        }
        return ["cancelled": true]
    }

    private func eventTap(mask: CGEventMask) -> CFMachPort? {
        CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap, options: .defaultTap,
                          eventsOfInterest: mask, callback: { _, type, event, context in
            guard let context else { return Unmanaged.passUnretained(event) }
            let picker = Unmanaged<Picker>.fromOpaque(context).takeUnretainedValue()
            let swallow = MainActor.assumeIsolated { picker.handleInput(type, event: event) }
            return swallow ? nil : Unmanaged.passUnretained(event)
        }, userInfo: Unmanaged.passUnretained(self).toOpaque())
    }

    private func handleInput(_ type: CGEventType, event: CGEvent) -> Bool {
        switch type {
        case .keyDown, .keyUp:
            guard event.getIntegerValueField(.keyboardEventKeycode) == 0x35 else { return false }
            escapeHeld = type == .keyDown
            if escapeHeld { escaped = true }
            return true
        case .leftMouseDown:
            if escaped { return false }
            if click == nil, mouseDown == nil { mouseDown = event.location }
            return true
        case .leftMouseUp:
            if let mouseDown {
                click = mouseDown
                self.mouseDown = nil
                return true
            }
        case .tapDisabledByTimeout, .tapDisabledByUserInput: tapDisabled = true
        default: break
        }
        return false
    }
}
