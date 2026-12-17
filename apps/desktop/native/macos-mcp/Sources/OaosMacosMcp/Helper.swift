import AppKit
import CoreFoundation
import CoreGraphics
import Darwin
import Foundation

@MainActor
final class WireProtocol {
    private var hello: Hello?
    private var desktop: Desktop?
    private var parentWatch: DispatchSourceProcess?
    private var initialized = false
    private var ready = false
    private var activePick: Task<Void, Never>?

    func run(_ lines: AsyncStream<Data>) async {
        for await line in lines {
            await receive(line)
        }
    }

    private func receive(_ line: Data) async {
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
            return
        }

        do {
            try await handle(root, id: id)
        } catch let refusal as Refusal {
            sendError(id, refusal.code == "unknown-tool" ? -32602 : -32000, refusal)
        } catch {
            sendError(id, -32000, .unavailable)
        }
    }

    private func handle(_ root: JSON, id: Any?) async throws {
        guard let hello, let desktop else {
            let connection = try Hello(root)
            guard ProcessInfo.processInfo.operatingSystemVersion.majorVersion >= 14 else {
                throw Refusal("macos-too-old", "macOS MCP needs macOS 14 or later.")
            }
            try watchParent(connection.parentPid)
            self.hello = connection
            self.desktop = Desktop(hello: connection) { [weak self] in self?.event($0, $1) }
            if connection.liveCheck {
                notification(["type": "log", "level": "info", "code": "live-check",
                              "message": "Live check mode is on. The close-window key is allowed for applications this helper launched."])
            }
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

    private func event(_ type: String, _ detail: String?) {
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
        let (lines, writer) = AsyncStream<Data>.makeStream(bufferingPolicy: .bufferingOldest(16))
        let wire = WireProtocol()
        Task { await wire.run(lines) }
        DispatchQueue.global(qos: .userInitiated).async {
            var buffer = RequestLines()
            while true {
                let chunk = FileHandle.standardInput.availableData
                if chunk.isEmpty { exit(0) }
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
