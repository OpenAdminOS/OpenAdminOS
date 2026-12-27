import AppKit
import ApplicationServices
import CoreFoundation
import Darwin

@MainActor
final class WindowManagement {
    private var maximized: [CGWindowID: (WindowIdentity, CGRect)] = [:]

    nonisolated static let coordinateLimit = 100_000
    nonisolated static let actions = ["minimize", "maximize", "restore", "set-bounds", "close"]

    private static func desktopRect(_ rect: CGRect, primaryTop: CGFloat) -> CGRect {
        CGRect(x: rect.minX, y: primaryTop - rect.maxY, width: rect.width, height: rect.height)
    }

    private static func displayID(_ screen: NSScreen) -> CGDirectDisplayID? {
        (screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value
    }

    private static func primaryScreen() -> NSScreen? {
        NSScreen.screens.first { displayID($0) == CGMainDisplayID() }
    }

    static func displays() throws -> JSON {
        guard let primary = primaryScreen() else {
            throw Refusal("displays-unavailable", "macOS could not enumerate the active displays. Check your display connection and try again.")
        }
        let displays: [JSON] = NSScreen.screens.compactMap { screen in
            guard let id = displayID(screen) else { return nil }
            return [
                "id": String(id), "primary": id == CGMainDisplayID(),
                "bounds": wireBounds(desktopRect(screen.frame, primaryTop: primary.frame.maxY)),
                "workArea": wireBounds(desktopRect(screen.visibleFrame, primaryTop: primary.frame.maxY)),
                "scale": screen.backingScaleFactor,
                "orientation": screen.frame.height > screen.frame.width ? "portrait" : "landscape"
            ]
        }
        return ["coordinateSpace": "points", "displays": displays]
    }

    nonisolated static func bounds(_ args: JSON, action: String) throws -> CGRect? {
        let fields = ["x", "y", "width", "height"]
        guard action == "set-bounds" else {
            guard fields.allSatisfy({ args[$0] == nil }) else { throw Refusal.invalid }
            return nil
        }
        guard let x = integer(args["x"]), let y = integer(args["y"]),
              let width = integer(args["width"]), let height = integer(args["height"]),
              (-coordinateLimit...coordinateLimit).contains(x), (-coordinateLimit...coordinateLimit).contains(y),
              (1...coordinateLimit).contains(width), (1...coordinateLimit).contains(height) else { throw Refusal.invalid }
        return CGRect(x: x, y: y, width: width, height: height)
    }

    func apply(_ action: String, target: DesktopWindow, root: AXUIElement, bounds: CGRect?,
               beforeChange: () throws -> Void) throws {
        let error = Refusal("window-operation-failed", "macOS did not accept the requested window operation. Check the window and display, then try again.")
        switch action {
        case "minimize":
            try beforeChange()
            guard AXUIElementSetAttributeValue(root, kAXMinimizedAttribute as CFString, kCFBooleanTrue) == .success else { throw error }
        case "restore":
            if AX.flag(root, kAXMinimizedAttribute) == true {
                try beforeChange()
                guard AXUIElementSetAttributeValue(root, kAXMinimizedAttribute as CFString, kCFBooleanFalse) == .success else { throw error }
            } else if let (identity, frame) = maximized[target.id], identity == target.identity {
                try setBounds(frame, on: root, beforeChange: beforeChange)
                maximized.removeValue(forKey: target.id)
            } else {
                try beforeChange()
            }
        case "maximize":
            guard let primary = Self.primaryScreen() else { throw error }
            let screen = NSScreen.screens.max { lhs, rhs in
                let a = Self.desktopRect(lhs.frame, primaryTop: primary.frame.maxY).intersection(target.bounds)
                let b = Self.desktopRect(rhs.frame, primaryTop: primary.frame.maxY).intersection(target.bounds)
                return (a.isNull ? 0 : a.width * a.height) < (b.isNull ? 0 : b.width * b.height)
            }
            guard let screen else { throw error }
            let frame = Self.desktopRect(screen.visibleFrame, primaryTop: primary.frame.maxY)
            if maximized[target.id]?.0 != target.identity {
                if maximized.count >= 128 { maximized.removeAll() }
                maximized[target.id] = (target.identity, target.bounds)
            }
            try setBounds(frame, on: root, beforeChange: beforeChange)
        case "set-bounds":
            guard let bounds else { throw Refusal.invalid }
            try setBounds(bounds, on: root, beforeChange: beforeChange)
            maximized.removeValue(forKey: target.id)
        case "close":
            guard let button = AX.element(root, kAXCloseButtonAttribute),
                  AX.owned(button, by: target.pid) else { throw error }
            try AX.requireWithin(button, root: root, pid: target.pid)
            try beforeChange()
            guard AXUIElementPerformAction(button, kAXPressAction as CFString) == .success else { throw error }
        default: throw Refusal.invalid
        }
    }

    private func setBounds(_ bounds: CGRect, on root: AXUIElement, beforeChange: () throws -> Void) throws {
        guard let primary = Self.primaryScreen(),
              NSScreen.screens.contains(where: { Self.desktopRect($0.frame, primaryTop: primary.frame.maxY).intersects(bounds) })
        else { throw Refusal("window-operation-failed", "Choose bounds that intersect an active display.") }
        var position = bounds.origin
        var size = bounds.size
        var positionSettable = DarwinBoolean(false)
        var sizeSettable = DarwinBoolean(false)
        guard AXUIElementIsAttributeSettable(root, kAXPositionAttribute as CFString, &positionSettable) == .success, positionSettable.boolValue,
              AXUIElementIsAttributeSettable(root, kAXSizeAttribute as CFString, &sizeSettable) == .success, sizeSettable.boolValue,
              let pointValue = AXValueCreate(.cgPoint, &position),
              let sizeValue = AXValueCreate(.cgSize, &size) else { throw Refusal.unavailable }
        try beforeChange()
        guard AXUIElementSetAttributeValue(root, kAXPositionAttribute as CFString, pointValue) == .success else { throw Refusal.unavailable }
        try beforeChange()
        guard AXUIElementSetAttributeValue(root, kAXSizeAttribute as CFString, sizeValue) == .success else {
            throw Refusal("window-operation-failed", "macOS moved the window but could not resize it. List windows to check its current bounds.")
        }
    }
}
