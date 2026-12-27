import CoreFoundation
import Foundation

typealias JSON = [String: Any]

struct Refusal: Error {
    let code: String
    let message: String

    init(_ code: String, _ message: String) {
        self.code = code
        self.message = message
    }

    static let invalid = Refusal("invalid-arguments", "The tool arguments are invalid. Use the fields and values in tools/list.")
    static let stale = Refusal("stale-element", "The window or element changed. Bring the window forward and take a new snapshot.")
    static let secure = Refusal("secure-field", "Enter passwords and other secure input yourself in the target window.")
    static let unavailable = Refusal("not-allowed", "macOS did not allow this action. Check the target window and try again.")
    static let accessibility = Refusal("accessibility-denied", "Turn on OpenAdminOS in System Settings, Privacy and Security, Accessibility, then try again.")
    static let screenRecording = Refusal("screen-recording-denied", "Turn on OpenAdminOS in System Settings, Privacy and Security, Screen Recording, then try again.")
    static let capture = Refusal("capture-failed", "macOS could not capture that window. Bring it forward and try again.")
}

func boolean(_ value: Any?) -> Bool? {
    guard let number = value as? NSNumber, CFGetTypeID(number) == CFBooleanGetTypeID() else { return nil }
    return number.boolValue
}

func integer(_ value: Any?) -> Int? {
    guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID(),
          let result = Int(exactly: number.doubleValue), Int32(exactly: result) != nil else { return nil }
    return result
}

func boundedText(_ value: Any?, _ max: Int) -> String? {
    guard let text = value as? String, text.utf16.count <= max else { return nil }
    return text
}

func cap(_ value: String?, _ limit: Int = 256) -> String {
    String(decoding: (value ?? "").utf16.prefix(limit), as: UTF16.self)
}

// Quartz keyboard events carry small UTF-16 payloads. Keep surrogate pairs together.
func unicodeChunks(_ text: String) -> [String] {
    var chunks: [String] = []
    var chunk = String.UnicodeScalarView()
    var units = 0
    for scalar in text.unicodeScalars {
        let width = scalar.value > 0xffff ? 2 : 1
        if units + width > 20 {
            chunks.append(String(chunk))
            chunk.removeAll(keepingCapacity: true)
            units = 0
        }
        chunk.append(scalar)
        units += width
    }
    if chunk.isEmpty == false { chunks.append(String(chunk)) }
    return chunks
}

struct Hello {
    let nonce: String
    let blockedApps: [String]
    let allowBrowserPicks: Bool
    let parentPid: Int32
    let liveCheck: Bool
    let standalone: Bool

    static func standaloneConnection() -> Self {
        Self()
    }

    private init() {
        nonce = ""
        blockedApps = []
        allowBrowserPicks = false
        parentPid = 0
        liveCheck = false
        standalone = true
    }

    init(_ json: JSON, liveCheckEnvironment: String? = ProcessInfo.processInfo.environment["OAOS_LIVE_CHECK"]) throws {
        guard json["oaos"] as? String == "hello", let nonce = json["nonce"] as? String,
              Self.validNonce(nonce), let pid = integer(json["parentPid"]), pid > 0,
              let blocked = json["blockedApps"] as? [String], blocked.count <= 512,
              blocked.allSatisfy({ (1...256).contains($0.utf16.count) }) else {
            throw Refusal("hello-required", "Send the helper hello with a valid nonce, block list and parent process ID first.")
        }
        self.nonce = nonce
        self.blockedApps = blocked
        self.allowBrowserPicks = boolean(json["allowBrowserPicks"]) == true
        self.parentPid = Int32(pid)
        self.liveCheck = liveCheckEnvironment == "1" && boolean(json["liveCheck"]) == true
        self.standalone = false
    }

    static func validNonce(_ nonce: String) -> Bool {
        guard nonce.utf8.count == 43, let last = nonce.last, "AEIMQUYcgkosw048".contains(last),
              nonce.utf8.allSatisfy({ (65...90).contains($0) || (97...122).contains($0) || (48...57).contains($0) || $0 == 45 || $0 == 95 })
        else { return false }
        let base64 = nonce.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/") + "="
        return Data(base64Encoded: base64)?.count == 32
    }

    func requireNonce(_ meta: JSON) throws {
        let supplied = Array((meta["oaosNonce"] as? String ?? "").utf8)
        let expected = Array(nonce.utf8)
        if supplied.count == expected.count {
            let mismatch = zip(supplied, expected).reduce(UInt8(0)) { $0 | ($1.0 ^ $1.1) }
            if mismatch == 0 { return }
        }
        throw Refusal("bad-nonce", "Restart the desktop control session to reconnect the helper.")
    }
}

struct Field {
    let name: String
    var max: Int = 0
    var optional = false
    var choices: [String]? = nil
    var numeric = false
    var minimum = 1
    var maximum: Int? = nil
    var logical = false
    var listChoices: [String]? = nil
    var coordinate = false
    var captureRect = false

    var schema: JSON {
        if captureRect {
            return ["type": "object", "additionalProperties": false, "required": ["x", "y", "width", "height"],
                    "properties": ["x": ["type": "number"], "y": ["type": "number"],
                                   "width": ["type": "number", "exclusiveMinimum": 0],
                                   "height": ["type": "number", "exclusiveMinimum": 0]]]
        }
        if coordinate { return ["type": "number", "minimum": -999_999, "maximum": 999_999] }
        if let listChoices {
            return ["type": "array", "items": ["type": "string", "enum": listChoices],
                    "minItems": 1, "maxItems": listChoices.count, "uniqueItems": true]
        }
        var properties: JSON = ["type": logical ? "boolean" : numeric ? "integer" : "string"]
        if numeric { properties["minimum"] = minimum; properties["maximum"] = maximum }
        if max > 0 { properties["maxLength"] = max }
        if let choices { properties["enum"] = choices }
        return properties
    }

    func accepts(_ value: Any?) -> Bool {
        guard let value else { return optional }
        if let listChoices {
            guard let list = value as? [String], !list.isEmpty, list.count <= listChoices.count else { return false }
            return Set(list).count == list.count && list.allSatisfy(listChoices.contains)
        }
        if logical { return boolean(value) != nil }
        if captureRect { return Capture.requestedRect(value) != nil }
        if coordinate { return finiteNumber(value).map { abs($0) <= 999_999 } ?? false }
        if numeric {
            guard let number = integer(value) else { return false }
            return number >= minimum && number <= (maximum ?? Int.max)
        }
        guard let text = boundedText(value, max > 0 ? max : 32) else { return false }
        return choices?.contains(text) ?? true
    }
}

enum Catalog {
    static let batchReads = ["snapshot", "text", "dialog"]
    static let shortcuts = ["find", "select-all"]
    static let clipboardLimit = 2000

    static let liveCheckClose = "Command+W"
    static let liveCheckBundle = "com.apple.TextEdit"

    static func allowsLiveCheckClose(_ key: String, liveCheck: Bool, bundle: String, launchedHere: Bool) -> Bool {
        liveCheck && key == liveCheckClose && bundle == liveCheckBundle && launchedHere
    }

    static let keys: [String: UInt16] = [
        "Enter": 36, "Tab": 48, "Shift+Tab": 48, "Escape": 53,
        "Left": 123, "Up": 126, "Right": 124, "Down": 125,
        "Home": 115, "End": 119, "PageUp": 116, "PageDown": 121,
        "Space": 49, "Delete": 117, "Backspace": 51
    ]

    static let tools: [(String, String, [Field])] = {
        let window = Field(name: "windowId", max: 80)
        let element = Field(name: "elementId", numeric: true)
        return [
            ("desktop_list_windows", "List visible top-level windows.", []),
            ("desktop_list_displays", "List active displays, work areas and scaling.", []),
            ("desktop_list_processes", "List process IDs and application identifiers for available visible windows.", []),
            ("desktop_batch", "Read up to three distinct views from one fresh window snapshot.",
                [window, Field(name: "reads", listChoices: batchReads)]),
            ("desktop_file_dialog", "Inspect a standard file dialog using its own listed window ID, or the host window ID for an attached sheet.", [window]),
            ("desktop_shortcut", "Send Find or Select All to the focused safe window.", [window, Field(name: "action", choices: shortcuts)]),
            ("desktop_clipboard", "Read or replace plain clipboard text with explicit permission.", [window,
                Field(name: "action", choices: ["read", "write"]), Field(name: "text", max: clipboardLimit, optional: true)]),
            ("desktop_window", "Request a window state or bounds change, or ask the app to close the window.", [window,
                Field(name: "action", choices: WindowManagement.actions),
                Field(name: "x", optional: true, numeric: true, minimum: -WindowManagement.coordinateLimit, maximum: WindowManagement.coordinateLimit),
                Field(name: "y", optional: true, numeric: true, minimum: -WindowManagement.coordinateLimit, maximum: WindowManagement.coordinateLimit),
                Field(name: "width", optional: true, numeric: true, maximum: WindowManagement.coordinateLimit),
                Field(name: "height", optional: true, numeric: true, maximum: WindowManagement.coordinateLimit)]),
            ("desktop_element_at_point", "Read the accessibility element at Quartz desktop coordinates.", [Field(name: "x", coordinate: true), Field(name: "y", coordinate: true)]),
            ("desktop_get_selection", "Read selected text from the focused element.", [Field(name: "windowId", max: 80, optional: true)]),
            ("desktop_snapshot", "Read the accessibility tree of one window, optionally using an earlier snapshot as a diff base.", [window,
                Field(name: "parentElementId", optional: true, numeric: true),
                Field(name: "maxDepth", optional: true, numeric: true, maximum: Snapshot.maxDepth),
                Field(name: "mode", optional: true, choices: ["full", "auto", "diff"]),
                Field(name: "baseSnapshotId", max: 80, optional: true)]),
            ("desktop_find", "Find elements in a fresh snapshot.", [window, Field(name: "text", max: 256, optional: true),
                Field(name: "role", max: 80, optional: true), Field(name: "parentElementId", optional: true, numeric: true),
                Field(name: "maxDepth", optional: true, numeric: true, maximum: Snapshot.maxDepth),
                Field(name: "match", optional: true, choices: ["contains", "exact", "regex"]),
                Field(name: "timeoutMs", optional: true, numeric: true, maximum: 3_000)]),
            ("desktop_wait", "Wait up to three seconds for a matching accessibility element to appear or disappear.", [window,
                Field(name: "text", max: 256, optional: true), Field(name: "role", max: 80, optional: true),
                Field(name: "condition", optional: true, choices: ["present", "absent"]),
                Field(name: "timeoutMs", optional: true, numeric: true, maximum: 3_000)]),
            ("desktop_read", "Read accessible text, an accessible document, or locally recognized window text.", [window,
                Field(name: "parentElementId", optional: true, numeric: true),
                Field(name: "source", optional: true, choices: ["accessibility", "article", "ocr"])]),
            ("desktop_read_table", "Read cells from an accessible table or grid identified in the latest snapshot.", [window, element]),
            ("desktop_capture", "Capture a window or a window-relative region, with an optional element outline.", [window,
                Field(name: "outline", optional: true, numeric: true), Field(name: "rect", optional: true, captureRect: true),
                Field(name: "x", optional: true, numeric: true, minimum: 0, maximum: 100_000),
                Field(name: "y", optional: true, numeric: true, minimum: 0, maximum: 100_000),
                Field(name: "width", optional: true, numeric: true, maximum: 100_000),
                Field(name: "height", optional: true, numeric: true, maximum: 100_000)]),
            ("desktop_focus", "Bring an available window forward.", [window]),
            ("desktop_invoke", "Activate the selected enabled element.", [window, element]),
            ("desktop_select", "Select an enabled choice using its accessibility selection control.", [window, element]),
            ("desktop_type", "Enter text in a non-secure field. With clearFirst, replace and verify the whole value.", [window, element,
                Field(name: "text", max: 2000), Field(name: "clearFirst", optional: true, logical: true)]),
            ("desktop_key", "Send one allowed key to the target window.", [window, Field(name: "key", choices: keys.keys.sorted()),
                Field(name: "confirmedElementId", optional: true, numeric: true)]),
            ("desktop_scroll", "Scroll the target window or an element.", [window, Field(name: "elementId", optional: true, numeric: true), Field(name: "direction", choices: ["up", "down", "left", "right"])]),
            ("desktop_list_apps", "List available macOS apps.", []),
            ("desktop_launch", "Launch an available macOS app.", [Field(name: "appId", max: 512)])
        ]
    }()

    static func isWindowMutation(_ name: String) -> Bool {
        ["desktop_focus", "desktop_invoke", "desktop_select", "desktop_type", "desktop_key", "desktop_scroll", "desktop_window", "desktop_shortcut", "desktop_clipboard"].contains(name)
    }

    static var list: JSON { list(enabled: nil) }

    static func list(enabled: Set<String>?) -> JSON {
        let schemas: [JSON] = tools.compactMap { name, description, fields in
            guard enabled?.contains(name) != false else { return nil }
            let readOnly = !isWindowMutation(name) && name != "desktop_launch"
            let annotations = [
                "readOnlyHint": readOnly,
                "destructiveHint": !readOnly && !["desktop_focus", "desktop_scroll", "desktop_launch"].contains(name),
                "idempotentHint": readOnly || name == "desktop_focus",
                "openWorldHint": true
            ]
            return ["name": name, "description": description, "annotations": annotations, "inputSchema": [
                "type": "object",
                "properties": Dictionary(uniqueKeysWithValues: fields.map { ($0.name, $0.schema) }),
                "required": fields.filter { $0.optional == false }.map(\.name),
                "additionalProperties": false
            ] as JSON]
        }
        return ["tools": schemas]
    }

    static func validate(_ name: String?, _ args: Any?, liveCheck: Bool = false) throws -> (String, JSON) {
        guard let name, let tool = tools.first(where: { $0.0 == name }) else {
            throw Refusal("unknown-tool", "Choose one of the desktop tools returned by tools/list.")
        }
        let fields = tool.2
        if fields.allSatisfy(\.optional), args == nil { return (name, [:]) }
        guard let args = args as? JSON,
              args.keys.allSatisfy({ key in fields.contains { $0.name == key } }),
              fields.allSatisfy({ field in
                  field.accepts(args[field.name]) || (liveCheck && name == "desktop_key" && field.name == "key" &&
                      args[field.name] as? String == liveCheckClose)
              }) else { throw Refusal.invalid }
        if name == "desktop_window", let action = args["action"] as? String { _ = try WindowManagement.bounds(args, action: action) }
        if name == "desktop_capture" { _ = try Capture.region(args) }
        if name == "desktop_clipboard" {
            let text = args["text"] as? String
            guard (args["action"] as? String == "write") == (text != nil),
                  text?.contains("\0") != true else { throw Refusal.invalid }
        }
        if name == "desktop_read", args["source"] as? String == "ocr", args["parentElementId"] != nil {
            throw Refusal.invalid
        }
        if ["desktop_find", "desktop_snapshot", "desktop_wait"].contains(name) {
            _ = try SnapshotQuery(args, find: name != "desktop_snapshot", wait: name == "desktop_wait")
        }
        return (name, args)
    }

    // Apply the same projection to full rows, diff patches and other nested results.
    private static func publicFields(_ data: JSON) -> JSON {
        func project(_ value: Any) -> Any {
            if let object = value as? JSON { return publicFields(object) }
            if let items = value as? [Any] { return items.map(project) }
            return value
        }
        return data.filter { $0.key != "itemPath" && $0.key != "explorerNavigation" }.mapValues(project)
    }

    static func toolResult(_ name: String, data: JSON, standalone: Bool = false) throws -> JSON {
        let data = standalone ? publicFields(data) : data
        if standalone, name == "desktop_capture", let png = data["png"] as? String,
           let width = integer(data["width"]), let height = integer(data["height"]) {
            let content = [
                ["type": "image", "data": png, "mimeType": "image/png"],
                ["type": "text", "text": "Captured window (\(width)x\(height) PNG)."]
            ]
            var metadata = data
            metadata.removeValue(forKey: "png")
            return ["content": content, "structuredContent": metadata]
        }
        let content: String
        if name == "desktop_capture" {
            content = "Window captured as PNG."
        } else {
            content = String(decoding: try JSONSerialization.data(withJSONObject: data), as: UTF8.self)
        }
        return ["content": [["type": "text", "text": content]], "structuredContent": data]
    }
}
