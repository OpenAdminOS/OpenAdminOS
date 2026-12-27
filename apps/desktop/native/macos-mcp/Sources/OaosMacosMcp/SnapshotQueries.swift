import Foundation

struct SnapshotQuery {
    let parent: Int?
    let depth: Int?
    let mode: String?
    let baseID: String?
    let deadline: TimeInterval?
    private let text: String?
    private let role: String?
    private let match: String?
    private let expression: NSRegularExpression?
    private let wait: Bool

    var incremental: Bool { Self.isIncremental(mode) }

    private static func isIncremental(_ mode: String?) -> Bool { mode == "auto" || mode == "diff" }

    init(_ args: JSON, find: Bool, wait: Bool = false) throws {
        self.wait = wait
        parent = integer(args["parentElementId"])
        depth = integer(args["maxDepth"])
        mode = find ? nil : args["mode"] as? String
        baseID = find ? nil : args["baseSnapshotId"] as? String
        text = find ? args["text"] as? String : nil
        role = find ? args["role"] as? String : nil
        match = find ? args["match"] as? String : nil
        let milliseconds = find ? integer(args["timeoutMs"]) ?? (wait || match == "regex" ? 2_000 : nil) : nil
        deadline = milliseconds.map { ProcessInfo.processInfo.systemUptime + Double($0) / 1_000 }
        let incremental = Self.isIncremental(mode)
        guard (depth ?? 0) <= Snapshot.maxDepth, (milliseconds ?? 0) <= 3_000,
              !wait || [text, role].compactMap({ $0 }).contains(where: { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }),
              match == nil || text != nil, baseID == nil || incremental,
              !incremental || (parent == nil && depth == nil) else { throw Refusal.invalid }
        if match == "regex", let text {
            do { expression = try NSRegularExpression(pattern: text, options: [.caseInsensitive]) }
            catch { throw Refusal("invalid-regex", "Use a valid regular expression in desktop_find.") }
        } else {
            expression = nil
        }
    }

    static let timedOut = Refusal("find-timeout", "The accessibility search timed out. Use a smaller subtree, lower depth or a simpler search.")

    func checkTime() throws {
        if let deadline, ProcessInfo.processInfo.systemUptime >= deadline {
            if wait { throw Refusal("wait-timeout", "The requested element state was not confirmed in time. Check the window or take a fresh snapshot before trying again.") }
            throw Self.timedOut
        }
    }

    @MainActor
    static func waitFor(absent: Bool, checkTime: () throws -> Void, read: @MainActor () async throws -> JSON,
                        pause: @MainActor () async throws -> Void) async throws -> JSON {
        while true {
            try checkTime()
            do {
                let result = try await read()
                let found = (result["elements"] as? [JSON])?.isEmpty == false
                if absent ? !found && result["truncated"] as? Bool == false : found { return result }
            } catch let refusal as Refusal where refusal.code == "stale-element" { }
            try await pause()
        }
    }

    func select(_ nodes: [SnapshotNode]) throws -> (rows: [JSON], textClipped: Bool) {
        var clipped = false
        var selected: [JSON] = []
        for node in nodes {
            try checkTime()
            if let role, role.caseInsensitiveCompare(node.role) != .orderedSame { continue }
            if let text {
                // Even a filtered-out row can hide the only match after the field cap.
                clipped = clipped || node.nameClipped || node.valueClipped
                if try !matches(node.name, text, shortened: node.nameClipped) {
                    if let value = node.value {
                        if try !matches(value, text, shortened: node.valueClipped) { continue }
                    } else { continue }
                }
            }
            selected.append(node.wire)
        }
        try checkTime()
        return (selected, clipped)

        func matches(_ value: String, _ query: String, shortened: Bool) throws -> Bool {
            if shortened && (match == "exact" || match == "regex") { return false }
            guard let expression else {
                if match == "exact" { return value.caseInsensitiveCompare(query) == .orderedSame }
                return query.isEmpty || value.range(of: query, options: .caseInsensitive) != nil
            }
            var found = false
            var failed = false
            expression.enumerateMatches(in: value, options: [.reportProgress, .reportCompletion], range: NSRange(value.startIndex..<value.endIndex, in: value)) {
                result, flags, stop in
                if result != nil { found = true }
                if flags.contains(.internalError) { failed = true }
                if found || (deadline.map { ProcessInfo.processInfo.systemUptime >= $0 } ?? false) { stop.pointee = true }
            }
            if failed { throw Self.timedOut }
            try checkTime()
            return found
        }
    }
}

struct SnapshotBaseline {
    let windowID: String
    let id: String
    let rows: [JSON]

    func diff(baseID: String, current: [JSON]) -> JSON? {
        guard baseID == id, let oldID = integer(rows.first?["id"]), let newID = integer(current.first?["id"]) else { return nil }
        let offset = newID - oldID
        var patches: [JSON] = []
        for (index, row) in current.enumerated() {
            if index < rows.count {
                var previous = rows[index]
                if let id = integer(previous["id"]) { previous["id"] = id + offset }
                if let parentID = integer(previous["parentId"]) { previous["parentId"] = parentID + offset }
                if NSDictionary(dictionary: previous).isEqual(to: row) { continue }
            }
            patches.append(["index": index, "element": row])
        }
        return ["baseSnapshotId": id, "idOffset": offset, "elementCount": current.count, "patches": patches]
    }
}
