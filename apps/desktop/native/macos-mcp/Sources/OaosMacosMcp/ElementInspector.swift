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
        let window: DesktopWindow
        let element: AXUIElement?
        let bounds: CGRect
        let ancestry: [AXUIElement]

        func matches(_ window: DesktopWindow, element: AXUIElement?, at point: CGPoint) -> Bool {
            guard self.window.id == window.id, self.window.identity == window.identity,
                  self.window.bounds == window.bounds, bounds.contains(point) else { return false }
            if let current = self.element, let element { return CFEqual(current, element) }
            return self.element == nil && element == nil
        }
    }

    func hit(at point: CGPoint, cached: Hit? = nil, remember: Bool = true) throws -> Hit? {
        guard AXIsProcessTrusted() else { throw Refusal.accessibility }
        guard let target = try windows.window(at: point, remember: remember) else { return nil }
        var node: AXUIElement?
        let status = AXUIElementCopyElementAtPosition(AX.app(target.pid), Float(point.x), Float(point.y), &node)
        if status != .success { node = nil }
        if let cached, cached.matches(target, element: node, at: point) { return cached }
        guard let node, AX.owned(node, by: target.pid),
              let bounds = AX.bounds(node)?.intersection(target.bounds), bounds.contains(point),
              let ancestry = ancestry(of: node, in: target) else {
            return Hit(window: target, element: nil, bounds: target.bounds, ancestry: [])
        }
        return Hit(window: target, element: node, bounds: bounds, ancestry: ancestry)
    }

    func pickPayload(_ hit: Hit, at point: CGPoint) -> JSON {
        var result = payload(hit, parentLimit: 3)
        result["clickPoint"] = ["x": point.x, "y": point.y]
        result["windowBounds"] = wireBounds(hit.window.bounds)
        result["appIconPng"] = appIconPng(pid: hit.window.pid)
        if hit.element == nil { result["role"] = "AXWindow" }
        return result
    }

    private func appIconPng(pid: pid_t) -> String? {
        let size = 48
        var rect = CGRect(x: 0, y: 0, width: size, height: size)
        guard let icon = NSRunningApplication(processIdentifier: pid)?.icon,
              let image = icon.cgImage(forProposedRect: &rect, context: nil, hints: nil),
              let bitmap = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: size * 4,
                                     space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        bitmap.draw(image, in: CGRect(x: 0, y: 0, width: size, height: size))
        guard let scaled = bitmap.makeImage() else { return nil }
        return NSBitmapImageRep(cgImage: scaled).representation(using: .png, properties: [:])?.base64EncodedString()
    }

    func payload(_ hit: Hit, parentLimit: Int = 4) -> JSON {
        let target = hit.window
        let bounds = hit.bounds
        var result = details(target, bounds: bounds)
        guard let node = hit.element else { return result }
        let ancestry = hit.ancestry
        let secure = ancestry.contains(where: AX.secure)
        result["role"] = AX.string(node, kAXRoleAttribute) ?? "AXUnknown"
        result["subrole"] = AX.string(node, kAXSubroleAttribute)
        result["secure"] = secure
        if !secure {
            result["parents"] = ancestry.dropFirst().prefix(parentLimit).map { parent in
                ["role": AX.string(parent, kAXRoleAttribute) ?? "AXUnknown", "name": AX.name(parent)]
            }
            result["name"] = AX.name(node)
            result["title"] = AX.string(node, kAXTitleAttribute).map { cap($0) }
            if let value = AX.string(node, kAXValueAttribute) {
                result["value"] = cap(value, 1400)
            }
        }
        return result
    }

    func selection(windowId: String?) throws -> JSON {
        guard AXIsProcessTrusted() else { throw Refusal.accessibility }
        let requested = try windowId.map { try windows.require($0, readOnly: true) }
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
