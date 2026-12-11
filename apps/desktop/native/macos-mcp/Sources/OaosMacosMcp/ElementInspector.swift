import AppKit
import ApplicationServices
import CoreFoundation

func finiteNumber(_ value: Any?) -> Double? {
    guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID(),
          number.doubleValue.isFinite else { return nil }
    return number.doubleValue
}

@MainActor
struct ElementInspector {
    let windows: Windows

    struct Hit {
        let bounds: CGRect
        let payload: JSON
    }

    func hit(at point: CGPoint) throws -> Hit? {
        guard AXIsProcessTrusted() else { throw Refusal.accessibility }
        guard let target = try windows.window(at: point) else { return nil }
        let app = AX.app(target.pid)
        var node: AXUIElement?
        guard AXUIElementCopyElementAtPosition(app, Float(point.x), Float(point.y), &node) == .success,
              let node, AX.owned(node, by: target.pid),
              let bounds = AX.bounds(node)?.intersection(target.bounds), bounds.contains(point),
              let ancestry = ancestry(of: node, in: target) else {
            return Hit(bounds: target.bounds, payload: details(target, bounds: target.bounds))
        }

        let secure = ancestry.contains(where: AX.secure)
        var result = details(target, bounds: bounds)
        result["role"] = AX.string(node, kAXRoleAttribute) ?? "AXUnknown"
        result["subrole"] = AX.string(node, kAXSubroleAttribute)
        result["secure"] = secure
        result["parents"] = ancestry.dropFirst().prefix(4).map { parent in
            ["role": AX.string(parent, kAXRoleAttribute) ?? "AXUnknown",
             "name": AX.secure(parent) ? "" : AX.name(parent)]
        }
        if !secure {
            result["name"] = AX.name(node)
            result["title"] = AX.string(node, kAXTitleAttribute).map { cap($0) }
            if let value = AX.string(node, kAXValueAttribute) {
                result["value"] = cap(value, 1400)
            }
        }
        return Hit(bounds: bounds, payload: result)
    }

    func selection(windowId: String?) throws -> JSON {
        guard AXIsProcessTrusted() else { throw Refusal.accessibility }
        let requested = try windowId.map { try windows.require($0) }
        guard let pid = NSWorkspace.shared.frontmostApplication?.processIdentifier,
              requested == nil || requested?.pid == pid else { return [:] }
        try windows.requireInspectableApp(pid)
        let app = AX.app(pid)
        guard let focused = AX.element(app, kAXFocusedWindowAttribute), let bounds = AX.bounds(focused),
              let target = try windows.focusedWindow(pid: pid, bounds: bounds, title: AX.string(focused, kAXTitleAttribute)),
              requested == nil || requested?.id == target.id,
              let node = AX.element(app, kAXFocusedUIElementAttribute),
              let ancestry = ancestry(of: node, in: target),
              !ancestry.contains(where: AX.secure),
              let text = AX.string(node, kAXSelectedTextAttribute), !text.isEmpty else { return [:] }

        var result: JSON = ["text": cap(text, 1400), "windowId": target.key]
        if let range = AX.attribute(node, kAXSelectedTextRangeAttribute),
           CFGetTypeID(range) == AXValueGetTypeID(),
           AXValueGetType(unsafeDowncast(range, to: AXValue.self)) == .cfRange {
            var raw: CFTypeRef?
            if AXUIElementCopyParameterizedAttributeValue(node, kAXBoundsForRangeParameterizedAttribute as CFString, range, &raw) == .success,
               let raw, CFGetTypeID(raw) == AXValueGetTypeID() {
                var bounds = CGRect.zero
                if AXValueGetValue(unsafeDowncast(raw, to: AXValue.self), .cgRect, &bounds),
                   let bounds = validRect(bounds.intersection(target.bounds)) {
                    result["bounds"] = wireBounds(bounds)
                }
            }
        }
        return result
    }

    private func details(_ target: DesktopWindow, bounds: CGRect) -> JSON {
        ["windowId": target.key, "appName": cap(target.appName), "bundleId": target.identity.bundle,
         "pid": target.pid, "bounds": wireBounds(bounds), "role": "AXUnknown", "parents": [JSON]()]
    }

    private func ancestry(of node: AXUIElement, in target: DesktopWindow) -> [AXUIElement]? {
        var path: [AXUIElement] = []
        var current = node
        for _ in 0..<48 {
            guard AX.owned(current, by: target.pid) else { break }
            path.append(current)
            if AX.string(current, kAXRoleAttribute) == kAXWindowRole,
               let bounds = AX.bounds(current), AX.sameGeometry(bounds, target.bounds) {
                return path
            }
            guard let parent = AX.element(current, kAXParentAttribute), !CFEqual(current, parent) else { break }
            current = parent
        }
        return nil
    }
}
