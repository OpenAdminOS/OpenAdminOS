import AppKit
import CoreFoundation
import CoreGraphics
import Darwin
import Foundation

@MainActor
protocol WireDesktop: AnyObject {
    var permissions: JSON { get }
    func reviewPending(_ pending: Bool)
    func pick(timeoutMs: Int) async throws -> JSON
    func overlay(_ key: String?) throws
    func call(_ name: String, args: JSON, expectedImage: String?) async throws -> JSON
}

@MainActor
final class WireProtocol {
    typealias Event = (String, String?) -> Void
    typealias Start = (Hello, @escaping Event) -> any WireDesktop

    private static let logLevels: [String: Int] = [
        "debug": 0, "info": 1, "notice": 2, "warning": 3,
        "error": 4, "critical": 5, "alert": 6, "emergency": 7
    ]

    private let options: CliOptions
    private let output: @MainActor (JSON) -> Void
    private let start: Start
    private let audit: AuditLog?
    private var auditFailed = false
    private var minLogLevel = 0
    private var closed = false
    private var hello: Hello?
    private var desktop: (any WireDesktop)?
    private var parentWatch: DispatchSourceProcess?
    private var initialized = false
    private var ready = false
    private var activePick: Task<Void, Never>?

    init(options: CliOptions, output: (@MainActor (JSON) -> Void)? = nil, start: Start? = nil) {
        self.options = options
        self.output = output ?? { Self.write($0) }
        self.start = start ?? { Desktop(hello: $0, emit: $1) }
        audit = options.auditLogPath.flatMap {
            $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : AuditLog(path: $0)
        }
    }

    func run(_ lines: AsyncStream<Data>) async {
        for await line in lines {
            await receive(line)
            if closed { break }
        }
    }

    func receive(_ line: Data) async {
        guard closed == false else { return }
        let id: Any?
        let root: JSON
        do {
            let decoded = try JSONSerialization.jsonObject(with: line, options: [.fragmentsAllowed])
            root = decoded as? JSON ?? [:]
            if let number = root["id"] as? NSNumber, boolean(number) == nil {
                id = number
            } else {
                id = root["id"] as? String
            }
        } catch {
            sendError(nil, -32700, Refusal("invalid-json", "Send one valid JSON object per line."))
            if hello == nil, options.requireHost { closed = true }
            return
        }

        do {
            try await handle(root, id: id)
        } catch let refusal as Refusal {
            let invalid = refusal.code == "unknown-tool" || (hello?.standalone == true && refusal.code == "invalid-arguments")
            sendError(id, invalid ? -32602 : -32000, refusal)
            if hello == nil, options.requireHost { closed = true }
        } catch {
            sendError(id, -32000, .unavailable)
        }
    }

    private func handle(_ root: JSON, id: Any?) async throws {
        if hello == nil {
            let connection: Hello
            if options.requireHost {
                connection = try Hello(root)
            } else {
                guard root["oaos"] as? String != "hello", root["jsonrpc"] as? String == "2.0",
                      root["method"] as? String == "initialize", id != nil else {
                    sendError(id, -32600, Refusal("not-initialized", "Send a JSON-RPC 2.0 initialize request first."))
                    closed = true
                    return
                }
                guard options.enabledTools?.isEmpty == false, audit != nil else {
                    sendError(id, -32600, Refusal("invalid-option", "Set --tools and --audit-log before starting the standalone helper."))
                    closed = true
                    return
                }
                connection = Hello.standaloneConnection()
            }
            guard ProcessInfo.processInfo.operatingSystemVersion.majorVersion >= 14 else {
                throw Refusal("macos-too-old", "macOS MCP needs macOS 14 or later.")
            }
            if connection.parentPid > 0 { try watchParent(connection.parentPid) }
            hello = connection
            desktop = start(connection) { [weak self] in self?.event($0, $1) }
            if connection.liveCheck {
                notification(["type": "log", "level": "info", "code": "live-check",
                              "message": "Live check mode is on. The close-window key is allowed for applications this helper launched."])
            }
            if !connection.standalone { return }
        }
        guard let hello, let desktop else { throw Refusal.unavailable }
        if hello.standalone {
            try await handleStandalone(root, id: id, desktop: desktop)
            return
        }

        guard root["jsonrpc"] as? String == "2.0", let method = root["method"] as? String else {
            sendError(id, -32600, Refusal("invalid-request", "Send a JSON-RPC 2.0 request or notification."))
            return
        }

        let params = root["params"] as? JSON ?? [:]
        guard let id else {
            switch method {
            case "notifications/oaos/stop": exit(0)
            case "notifications/initialized": ready = initialized
            case "notifications/oaos/pick-cancel":
                guard ready, (try? hello.requireNonce(params["_meta"] as? JSON ?? [:])) != nil else { return }
                activePick?.cancel()
            case "notifications/oaos/overlay", "notifications/oaos/overlay-clear":
                guard ready else { return }
                do {
                    if method == "notifications/oaos/overlay" {
                        guard let key = boundedText(params["windowId"], 80) else { throw Refusal.invalid }
                        try desktop.overlay(key)
                    } else {
                        try desktop.overlay(nil)
                    }
                } catch let refusal as Refusal {
                    notification(["type": "log", "level": "error", "code": refusal.code, "message": refusal.message])
                }
            default: break
            }
            return
        }

        let result: JSON
        if method == "initialize", initialized == false {
            initialized = true
            var meta: JSON = ["oaosPermissions": desktop.permissions]
            if hello.liveCheck { meta["oaosLiveCheck"] = true }
            result = [
                "protocolVersion": "2025-06-18", "capabilities": ["tools": JSON()],
                "serverInfo": ["name": "oaos-macos-mcp", "version": "1"],
                "_meta": meta
            ]
        } else {
            guard ready else {
                throw Refusal("not-initialized", "Initialize the helper before requesting its tools.")
            }
            let meta = params["_meta"] as? JSON ?? [:]
            guard activePick == nil else {
                throw Refusal("picker-busy", "Finish element selection or press Escape before starting another request.")
            }
            switch method {
            case "tools/list": result = Catalog.list
            case "oaos/permissions":
                try hello.requireNonce(meta)
                result = ["_meta": ["oaosPermissions": desktop.permissions]]
            case "oaos/review-pending":
                try hello.requireNonce(meta)
                guard let pending = boolean(params["pending"]) else { throw Refusal.invalid }
                desktop.reviewPending(pending)
                result = ["ok": true]
            case "oaos/pick":
                try hello.requireNonce(meta)
                let timeout = try Picker.timeout(params)
                // Leave the wire reader free to receive a cancellation while the picker is active.
                activePick = Task {
                    defer { activePick = nil }
                    do {
                        let picked = try await desktop.pick(timeoutMs: timeout)
                        send(["id": id, "result": picked])
                    } catch let refusal as Refusal {
                        sendError(id, -32000, refusal)
                    } catch {
                        sendError(id, -32000, .unavailable)
                    }
                }
                return
            case "tools/call":
                try hello.requireNonce(meta)
                let (name, args) = try Catalog.validate(params["name"] as? String, params["arguments"], liveCheck: hello.liveCheck)
                let expected: String?
                if let value = meta["expectedImage"] {
                    guard let text = boundedText(value, 260) else { throw Refusal.invalid }
                    expected = text
                } else {
                    expected = nil
                }
                let data = try await desktop.call(name, args: args, expectedImage: expected)
                result = try Catalog.toolResult(name, data: data)
            default:
                sendError(id, -32601, Refusal("unknown-method", "Use initialize, tools/list or tools/call."))
                return
            }
        }
        send(["id": id, "result": result])
    }

    private func handleStandalone(_ root: JSON, id: Any?, desktop: any WireDesktop) async throws {
        guard root["oaos"] as? String != "hello", root["jsonrpc"] as? String == "2.0",
              let method = root["method"] as? String, id != nil || root["id"] == nil else {
            sendError(id, -32600, Refusal("invalid-request", "Send a JSON-RPC 2.0 request or notification."))
            return
        }
        guard let id else {
            if method == "notifications/initialized", initialized { ready = true }
            return
        }

        let params = root["params"] as? JSON ?? [:]
        let result: JSON
        switch method {
        case "initialize" where !initialized:
            initialized = true
            let versions = ["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25"]
            let version = params["protocolVersion"] as? String ?? ""
            result = [
                "protocolVersion": versions.contains(version) ? version : "2025-06-18",
                "capabilities": ["tools": JSON(), "logging": JSON()],
                "serverInfo": ["name": CliOptions.name, "version": CliOptions.version],
                "instructions": "Use tools/list to check which tools are enabled. Physical input, screen lock, Stop, or a closed target pauses desktop input." +
                    (options.enabledTools?.contains("desktop_focus") == true
                        ? " Confirm with the user before calling desktop_focus to resume." : "")
            ]
        case "initialize":
            sendError(id, -32600, Refusal("already-initialized", "The helper is already initialized."))
            return
        case "ping":
            result = [:]
        case "logging/setLevel" where ready:
            guard let level = params["level"] as? String, let severity = Self.logLevels[level] else {
                throw Refusal.invalid
            }
            minLogLevel = severity
            result = [:]
        case "logging/setLevel":
            throw Refusal("not-initialized", "Initialize the helper before setting the log level.")
        case "tools/list" where ready:
            result = Catalog.list(enabled: options.enabledTools)
        case "tools/call":
            result = try await standaloneCall(params, desktop: desktop)
        case "tools/list":
            throw Refusal("not-initialized", "Initialize the helper before requesting its tools.")
        default:
            sendError(id, -32601, Refusal("unknown-method", "Use initialize, ping, logging/setLevel, tools/list or tools/call."))
            return
        }
        send(["id": id, "result": result])
    }

    private func standaloneCall(_ params: JSON, desktop: any WireDesktop) async throws -> JSON {
        guard !auditFailed, let audit else { throw AuditLog.unavailable }
        let name = params["name"] as? String
        let tool = Catalog.tools.first { $0.0 == name }?.0 ?? "unknown"
        let started = ProcessInfo.processInfo.systemUptime
        let file: FileHandle
        do {
            file = try audit.openFile()
        } catch {
            auditFailed = true
            throw AuditLog.unavailable
        }

        var args: JSON = [:]
        var data: JSON?
        var validated = false
        let outcome: Result<JSON, Refusal>
        do {
            guard ready else {
                throw Refusal("not-initialized", "Initialize the helper before requesting its tools.")
            }
            guard options.enabledTools?.contains(tool) == true else {
                throw Refusal("unknown-tool", "Choose one of the desktop tools returned by tools/list.")
            }
            (_, args) = try Catalog.validate(name, params["arguments"])
            if tool == "desktop_batch", let enabled = options.enabledTools {
                let tools = ["snapshot": "desktop_snapshot", "text": "desktop_read", "dialog": "desktop_file_dialog"]
                guard let views = args["reads"] as? [String],
                      views.allSatisfy({ tools[$0].map(enabled.contains) == true }) else {
                    throw Refusal("unknown-tool", "Choose batch views whose individual tools are enabled.")
                }
            }
            validated = true
            let reply = try await desktop.call(tool, args: args, expectedImage: nil)
            data = reply
            outcome = .success(try Catalog.toolResult(tool, data: reply, standalone: true))
        } catch let refusal as Refusal {
            outcome = .failure(refusal)
        } catch {
            outcome = .failure(.unavailable)
        }

        let refusal: Refusal?
        switch outcome {
        case .success: refusal = nil
        case .failure(let error): refusal = error
        }
        do {
            try AuditLog.write(file, tool: tool, started: started, args: args, data: data, code: refusal?.code)
        } catch {
            auditFailed = true
            if !validated { throw AuditLog.unavailable }
            throw Refusal("audit-log-unavailable", "The tool may have run, but its result was withheld because the audit log could not be written. Check the target and log permissions, then restart the helper.")
        }
        let reply: JSON
        if let refusal, validated {
            let message: String
            switch refusal.code {
            case "accessibility-denied":
                message = "Grant Accessibility to the responsible app in System Settings, Privacy and Security, then try again."
            case "screen-recording-denied":
                message = "Grant Screen Recording to the responsible app in System Settings, Privacy and Security, then try again."
            default:
                message = refusal.message
            }
            reply = ["isError": true, "content": [["type": "text", "text": "\(message) (\(refusal.code))"]]]
        } else {
            reply = try outcome.get()
        }
        return reply
    }

    private func watchParent(_ pid: pid_t) throws {
        guard pid == getppid(), kill(pid, 0) == 0 else {
            throw Refusal("not-allowed", "The parent process is unavailable. Restart OpenAdminOS.")
        }
        let watch = DispatchSource.makeProcessSource(identifier: pid, eventMask: .exit, queue: .global())
        watch.setEventHandler { exit(0) }
        parentWatch = watch
        watch.resume()
        if pid != getppid() { exit(0) }
    }

    func event(_ type: String, _ detail: String?) {
        if !options.requireHost {
            guard ready, minLogLevel <= (Self.logLevels["warning"] ?? 3) else { return }
            let message: String
            switch type {
            case "real-input": message = "Physical input paused desktop control."
            case "overlay-stop": message = "Stop paused desktop control."
            case "session-locked": message = "Screen lock paused desktop control."
            case "target-closed": message = "The target window closed and desktop control paused."
            default: return
            }
            let params: JSON = ["level": "warning", "logger": CliOptions.name,
                                "data": ["type": type, "message": message]]
            send(["method": "notifications/message", "params": params])
            return
        }
        var params: JSON = ["type": type]
        if type == "real-input" { params["device"] = detail }
        if type == "target-closed" { params["windowId"] = detail }
        notification(params)
    }

    private func notification(_ params: JSON) {
        send(["method": "notifications/oaos/event", "params": params])
    }

    private func sendError(_ id: Any?, _ code: Int, _ refusal: Refusal) {
        send(["id": id ?? NSNull(), "error": ["code": code, "message": refusal.message, "data": ["code": refusal.code]] as JSON])
    }

    private func send(_ body: JSON) {
        var reply = body
        reply["jsonrpc"] = "2.0"
        output(reply)
    }

    private static func write(_ reply: JSON) {
        do {
            var data = try JSONSerialization.data(withJSONObject: reply)
            data.append(10)
            try FileHandle.standardOutput.write(contentsOf: data)
        } catch {
            try? FileHandle.standardError.write(contentsOf: Data("The desktop helper could not send a reply. Restart OpenAdminOS.\n".utf8))
            exit(1)
        }
    }
}

struct RequestLines {
    static let maxBytes = 64 * 1024
    private var line = Data()
    private var overflow = false

    mutating func append(_ byte: UInt8) -> Data? {
        if byte == 10 {
            let result = overflow ? Data() : line
            line.removeAll(keepingCapacity: true)
            overflow = false
            return result
        }
        if line.count < Self.maxBytes { line.append(byte) }
        else { overflow = true }
        return nil
    }
}

@main
struct Helper {
    @MainActor
    static func main() {
        let options: CliOptions
        do {
            options = try CliOptions.parse(Array(CommandLine.arguments.dropFirst()))
        } catch {
            let message = (error as? Refusal)?.message ?? "Invalid helper arguments."
            try? FileHandle.standardError.write(contentsOf: Data((message + "\n" + CliOptions.usage + "\n").utf8))
            exit(2)
        }
        if options.showHelp || options.showVersion {
            print(options.showHelp ? CliOptions.usage : "\(CliOptions.name) \(CliOptions.version)")
            return
        }

        if let path = options.auditLogPath {
            do { try AuditLog(path: path).openFile().close() }
            catch {
                try? FileHandle.standardError.write(contentsOf: Data((AuditLog.unavailable.message + "\n").utf8))
                exit(2)
            }
        }

        let (lines, writer) = AsyncStream<Data>.makeStream(bufferingPolicy: .bufferingOldest(16))
        let wire = WireProtocol(options: options)
        Task {
            await wire.run(lines)
            exit(0)
        }
        let requireHost = options.requireHost
        DispatchQueue.global(qos: .userInitiated).async {
            var buffer = RequestLines()
            while true {
                let chunk = FileHandle.standardInput.availableData
                if chunk.isEmpty {
                    if requireHost { exit(0) }
                    writer.finish()
                    // Drain complete requests at EOF while still bounding a hung native provider call.
                    DispatchQueue.global().asyncAfter(deadline: .now() + 2) { exit(0) }
                    return
                }
                for byte in chunk {
                    guard let line = buffer.append(byte) else { continue }
                    if case .dropped = writer.yield(line) {
                        try? FileHandle.standardError.write(contentsOf: Data("Too many desktop helper requests are queued. Start a new session and send one request at a time.\n".utf8))
                        exit(1)
                    }
                }
            }
        }
        // The permission and catalog smoke also runs in sessions without a WindowServer connection.
        if CGSessionCopyCurrentDictionary() != nil {
            let app = NSApplication.shared
            app.setActivationPolicy(.accessory)
            app.run()
        } else {
            dispatchMain()
        }
    }
}
