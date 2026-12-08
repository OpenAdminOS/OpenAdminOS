import CryptoKit
import Darwin
import Foundation

struct AuditLog {
    let path: String

    static let unavailable = Refusal("audit-log-unavailable", "The desktop audit log could not be written. Check the target and the log path and permissions, then restart the helper.")

    func openFile() throws -> FileHandle {
        let url = URL(fileURLWithPath: path)
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        let descriptor = url.path.withCString {
            Darwin.open($0, O_WRONLY | O_APPEND | O_CREAT | O_CLOEXEC | O_NONBLOCK, 0o600)
        }
        guard descriptor >= 0 else { throw Self.unavailable }
        var info = stat()
        guard fstat(descriptor, &info) == 0, info.st_mode & mode_t(S_IFMT) == mode_t(S_IFREG) else {
            _ = Darwin.close(descriptor)
            throw Self.unavailable
        }
        return FileHandle(fileDescriptor: descriptor, closeOnDealloc: true)
    }

    static func write(_ file: FileHandle, tool: String, started: TimeInterval, args: JSON, data: JSON?, code: String?) throws {
        let clock = ISO8601DateFormatter()
        clock.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        var entry: JSON = [
            "ts": clock.string(from: Date()), "mode": "standalone", "tool": tool,
            "ok": code == nil, "durationMs": Int((ProcessInfo.processInfo.systemUptime - started) * 1000)
        ]
        entry["code"] = code
        if let key = args["windowId"] as? String, UInt32(key) != nil { entry["windowId"] = key }
        if code == nil { entry["appId"] = args["appId"] as? String }
        if tool == "desktop_window", let action = args["action"] as? String, WindowManagement.actions.contains(action) {
            entry["windowAction"] = action
        }
        if tool == "desktop_capture", let png = data?["png"] as? String, let bytes = Data(base64Encoded: png) {
            entry["captureSha256"] = SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined()
        }
        var line = try JSONSerialization.data(withJSONObject: entry)
        line.append(10)
        try file.write(contentsOf: line)
        try file.close()
    }
}
