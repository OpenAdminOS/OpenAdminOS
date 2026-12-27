import CoreFoundation
import ApplicationServices
import Foundation

enum AX {
    static func attribute(_ node: AXUIElement, _ key: String) -> CFTypeRef? {
        var result: CFTypeRef?
        guard AXUIElementCopyAttributeValue(node, key as CFString, &result) == .success else { return nil }
        return result
    }

    static func element(_ node: AXUIElement, _ key: String) -> AXUIElement? {
        guard let raw = attribute(node, key), CFGetTypeID(raw) == AXUIElementGetTypeID() else { return nil }
        return unsafeDowncast(raw, to: AXUIElement.self)
    }

    static func elements(_ node: AXUIElement, _ key: String) -> [AXUIElement] {
        attribute(node, key) as? [AXUIElement] ?? []
    }

    static func owned(_ node: AXUIElement, by pid: pid_t) -> Bool {
        var owner: pid_t = 0
        return AXUIElementGetPid(node, &owner) == .success && owner == pid
    }

    static func string(_ node: AXUIElement, _ key: String) -> String? { attribute(node, key) as? String }

    static func valueText(_ value: CFTypeRef?) -> String? {
        value as? String ?? (value as? NSNumber)?.stringValue
    }

    static func flag(_ node: AXUIElement, _ key: String) -> Bool? { boolean(attribute(node, key)) }

    static func bounds(_ node: AXUIElement) -> CGRect? {
        guard let position = attribute(node, kAXPositionAttribute), let size = attribute(node, kAXSizeAttribute),
              CFGetTypeID(position) == AXValueGetTypeID(), CFGetTypeID(size) == AXValueGetTypeID() else { return nil }
        var point = CGPoint.zero
        var dimensions = CGSize.zero
        guard AXValueGetValue(unsafeDowncast(position, to: AXValue.self), .cgPoint, &point),
              AXValueGetValue(unsafeDowncast(size, to: AXValue.self), .cgSize, &dimensions) else { return nil }
        return validRect(CGRect(origin: point, size: dimensions))
    }

    static func app(_ pid: pid_t) -> AXUIElement {
        let app = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(app, 0.25)
        return app
    }

    static func matchingWindow(_ app: AXUIElement, target: DesktopWindow, allowMinimized: Bool = false) throws -> AXUIElement {
        let candidates = elements(app, kAXWindowsAttribute).prefix(256).filter { node in
            guard owned(node, by: target.pid), let bounds = bounds(node), sameGeometry(bounds, target.bounds) else { return false }
            return allowMinimized || flag(node, kAXMinimizedAttribute) != true
        }
        let matching = target.title.isEmpty ? Array(candidates) : candidates.filter { string($0, kAXTitleAttribute) == target.title }
        guard matching.count == 1, let window = matching.first else { throw Refusal.stale }
        return window
    }

    static func isWindowOrAttachedSheet(_ focused: AXUIElement, of root: AXUIElement, pid: pid_t) -> Bool {
        if CFEqual(focused, root) { return true }
        guard owned(focused, by: pid), string(focused, kAXRoleAttribute) == kAXSheetRole,
              let parent = element(focused, kAXParentAttribute) else { return false }
        return CFEqual(parent, root)
    }

    static func sameGeometry(_ a: CGRect, _ b: CGRect) -> Bool {
        [(a.minX, b.minX), (a.minY, b.minY), (a.width, b.width), (a.height, b.height)]
            .allSatisfy { abs($0 - $1) <= 2 }
    }

    static func secure(_ node: AXUIElement) -> Bool {
        string(node, kAXSubroleAttribute) == kAXSecureTextFieldSubrole ||
            string(node, kAXRoleAttribute) == kAXSecureTextFieldSubrole
    }

    static func requireGenericActivation(isCloseButton: Bool, subrole: String?, role: String, name: String) throws {
        if isCloseButton || subrole == kAXCloseButtonSubrole ||
            (["button", "menu-item", "custom"].contains(role) &&
             ["close", "close window", "close button", "×"].contains(name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased())) {
            throw Refusal("not-allowed", "Use desktop_window to close the window with separate approval.")
        }
    }

    // Follow live containment and refuse cross-app, detached and secure descendants.
    static func requireWithin(_ node: AXUIElement, root: AXUIElement, pid: pid_t, activating: Bool = false) throws {
        let close = activating ? element(root, kAXCloseButtonAttribute) : nil
        var current = node
        for _ in 0...64 {
            guard owned(current, by: pid) else { break }
            if secure(current) { throw Refusal.secure }
            if CFEqual(current, root) { return }
            if activating {
                try requireGenericActivation(isCloseButton: close.map { CFEqual($0, current) } ?? false,
                                             subrole: string(current, kAXSubroleAttribute), role: role(current), name: name(current))
            }
            if let parent = element(current, kAXParentAttribute), CFEqual(parent, current) == false {
                current = parent
            } else {
                break
            }
        }
        throw Refusal.stale
    }

    static func role(_ node: AXUIElement) -> String {
        switch string(node, kAXRoleAttribute) ?? "" {
        case "AXWindow": return "window"
        case "AXButton", "AXDisclosureTriangle": return "button"
        case "AXCheckBox": return "checkbox"
        case "AXRadioButton": return "radio-button"
        case "AXTextField", "AXTextArea", "AXSecureTextField": return "edit"
        case "AXStaticText": return "text"
        case "AXComboBox", "AXPopUpButton": return "combobox"
        case "AXRow", "AXCell": return "data-item"
        case "AXList": return "list"
        case "AXOutline": return "tree"
        case "AXLink": return "hyperlink"
        case "AXImage": return "image"
        case "AXMenu": return "menu"
        case "AXGroup": return "group"
        case "AXTable": return "table"
        case "AXProgressIndicator": return "progress-bar"
        case "AXScrollBar": return "scroll-bar"
        case "AXSlider": return "slider"
        case "AXIncrementor": return "spinner"
        case "AXTabGroup": return "tab"
        case "AXToolbar": return "toolbar"
        case "AXSplitter": return "separator"
        case "AXListItem": return "list-item"
        case "AXScrollArea": return "pane"
        case "AXWebArea": return "document"
        case "AXMenuBar": return "menu-bar"
        case "AXMenuItem": return "menu-item"
        case "": return "unknown"
        case let role: return role.lowercased()
        }
    }

    static func rawName(_ node: AXUIElement) -> String {
        if let title = string(node, kAXTitleAttribute), title.isEmpty == false { return title }
        return string(node, kAXDescriptionAttribute) ?? ""
    }

    static func name(_ node: AXUIElement) -> String { cap(rawName(node)) }

    static func finderItem(_ node: AXUIElement) -> FinderItem? {
        let rawURL = attribute(node, kAXURLAttribute)
        if let url = rawURL as? URL { return FinderItem.resolve(url) }
        if let text = rawURL as? String, let url = URL(string: text), url.isFileURL {
            return FinderItem.resolve(url)
        }
        if let filename = string(node, kAXFilenameAttribute), filename.hasPrefix("/") {
            return FinderItem.resolve(URL(fileURLWithPath: filename))
        }
        return nil
    }
}

func validRect(_ rect: CGRect) -> CGRect? {
    guard [rect.minX, rect.minY, rect.maxX, rect.maxY].allSatisfy({ $0.isFinite && abs($0) < 1_000_000 }),
          rect.width > 0, rect.height > 0 else { return nil }
    return rect
}

func wireBounds(_ rect: CGRect) -> JSON {
    ["left": Int(floor(rect.minX)), "top": Int(floor(rect.minY)),
     "right": Int(ceil(rect.maxX)), "bottom": Int(ceil(rect.maxY))]
}

struct SnapshotNode {
    let node: AXUIElement
    let id: Int
    let parent: Int?
    let role: String
    let name: String
    let value: String?
    let states: JSON
    let bounds: CGRect?
    let secure: Bool
    let item: FinderItem?
    let nameClipped: Bool
    let valueClipped: Bool

    init(node: AXUIElement, id: Int, parent: Int?, role: String, name: String, value: String?,
         states: JSON, bounds: CGRect?, secure: Bool, item: FinderItem?) {
        self.node = node
        self.id = id
        self.parent = parent
        self.role = role
        self.name = secure ? "" : cap(name)
        self.value = secure ? nil : value.map { cap($0) }
        nameClipped = !secure && name.utf16.prefix(257).count > 256
        valueClipped = !secure && (value?.utf16.prefix(257).count ?? 0) > 256
        self.states = states
        self.bounds = bounds
        self.secure = secure
        self.item = item
    }

    var wire: JSON {
        var result: JSON = [
            "id": id, "role": role, "name": name, "states": states,
            "bounds": wireBounds(bounds ?? .zero), "secure": secure
        ]
        result["parentId"] = parent
        result["value"] = value
        if nameClipped { result["nameClipped"] = true }
        if valueClipped { result["valueClipped"] = true }
        result["itemPath"] = item?.url.absoluteString
        result["fileName"] = item.map { cap($0.fileName) }
        result["extension"] = item?.fileExtension
        result["itemType"] = item?.itemType
        result["fileKind"] = item?.kind
        return result
    }
}

// Only the snapshot task reads AX nodes while assembling a tree. The main actor
// takes ownership of the result before processing the next protocol request.
struct Snapshot: @unchecked Sendable {
    static let maxElements = 160
    static let maxDepth = 12

    let target: DesktopWindow
    let root: AXUIElement
    private let scope: AXUIElement?
    let foregroundGeneration: Int?
    private var defaultButton: AXUIElement?
    private(set) var nodes: [SnapshotNode] = []
    private(set) var truncated = false

    init(target: DesktopWindow, root: AXUIElement, foregroundGeneration: Int?, scope: AXUIElement? = nil) {
        self.target = target
        self.root = root
        self.foregroundGeneration = foregroundGeneration
        self.scope = scope
    }

    mutating func read(deadline requestedDeadline: TimeInterval? = nil, maxDepth: Int = Snapshot.maxDepth, nextID: () -> Int) {
        defaultButton = AX.element(root, kAXDefaultButtonAttribute)
        let deadline = min(requestedDeadline ?? .infinity, ProcessInfo.processInfo.systemUptime + 4)
        visit(scope ?? root, parent: nil, depth: 0, maxDepth: maxDepth, deadline: deadline, nextID: nextID)
    }

    private mutating func visit(_ node: AXUIElement, parent: Int?, depth: Int, maxDepth: Int, deadline: TimeInterval, nextID: () -> Int) {
        guard depth <= maxDepth, nodes.count < Self.maxElements,
              ProcessInfo.processInfo.systemUptime < deadline else {
            truncated = true
            return
        }
        guard AX.owned(node, by: target.pid), nodes.contains(where: { CFEqual($0.node, node) }) == false else { return }
        let secure = AX.secure(node)
        let role = AX.role(node)
        let rawValue = secure ? nil : AX.attribute(node, kAXValueAttribute)
        let value = AX.valueText(rawValue)
        var states: JSON = [
            "enabled": AX.flag(node, kAXEnabledAttribute) ?? true,
            "focused": AX.flag(node, kAXFocusedAttribute) ?? false
        ]
        if secure == false {
            if let defaultButton, CFEqual(defaultButton, node) { states["default"] = true }
            states["selected"] = AX.flag(node, kAXSelectedAttribute)
            states["expanded"] = AX.flag(node, kAXExpandedAttribute)
            if role == "checkbox" || role == "radio-button" {
                states["toggled"] = (rawValue as? NSNumber).map { $0.intValue == 1 }
            }
        }

        let id = nextID()
        let item = target.isFinder && secure == false && !CFEqual(node, root) ? AX.finderItem(node) : nil
        let wireRole = item == nil || role == "data-item" ? role : "list-item"
        nodes.append(SnapshotNode(node: node, id: id, parent: parent, role: wireRole, name: secure ? "" : AX.rawName(node),
                                  value: value, states: states, bounds: AX.bounds(node), secure: secure, item: item))
        guard secure == false else { return }

        var count: CFIndex = 0
        let key = kAXChildrenAttribute as CFString
        let status = AXUIElementGetAttributeValueCount(node, key, &count)
        if status != .success {
            if status != .attributeUnsupported && status != .noValue { truncated = true }
            return
        }
        guard count > 0 else { return }
        if depth == maxDepth || nodes.count == Self.maxElements {
            truncated = true
            return
        }
        let limit = min(count, Self.maxElements)
        if limit < count { truncated = true }
        var children: CFArray?
        guard AXUIElementCopyAttributeValues(node, key, 0, limit, &children) == .success,
              let children = children as? [AXUIElement] else {
            truncated = true
            return
        }
        if children.count != limit { truncated = true }
        for child in children {
            if nodes.count == Self.maxElements { truncated = true; break }
            visit(child, parent: id, depth: depth + 1, maxDepth: maxDepth, deadline: deadline, nextID: nextID)
        }
    }

}
