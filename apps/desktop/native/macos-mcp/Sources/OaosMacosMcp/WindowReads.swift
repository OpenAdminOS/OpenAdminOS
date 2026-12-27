import ApplicationServices
import Foundation
import Vision

enum WindowReads {
    struct Table: Sendable {
        let rows: [[String?]]
        let truncated: Bool

        var wire: JSON {
            ["rows": rows.map { row in row.map { value -> Any in value.map { $0 as Any } ?? NSNull() } },
             "truncated": truncated]
        }
    }

    static let textLimit = 6_000
    static let rowLimit = 12
    static let columnLimit = 8
    static let cellLimit = 120

    static func text(_ elements: [JSON], truncated: Bool, source: String) throws -> JSON {
        let document = source == "article" ? elements.first(where: { $0["role"] as? String == "document" }).flatMap { integer($0["id"]) } : nil
        if source == "article", document == nil {
            throw Refusal("document-unavailable", "This window did not expose a readable accessibility document.")
        }
        var incomplete = truncated
        var included: Set<Int> = []
        var lines: [String] = []
        var length = 0
        for row in elements {
            guard let id = integer(row["id"]) else { continue }
            if let document, id != document {
                guard let parent = integer(row["parentId"]), included.contains(parent) else { continue }
            }
            included.insert(id)
            guard row["secure"] as? Bool == false else { continue }
            let value = row["value"] as? String
            if row[value == nil ? "nameClipped" : "valueClipped"] as? Bool == true { incomplete = true }
            guard let line = (value ?? row["name"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
                  !line.isEmpty, line != lines.last else { continue }
            length += line.utf16.count + (lines.isEmpty ? 0 : 1)
            if length > textLimit { return textResult(lines.joined(separator: "\n"), source: source, truncated: true) }
            lines.append(line)
        }
        return textResult(lines.joined(separator: "\n"), source: source, truncated: incomplete)
    }

    static func textResult(_ text: String, source: String, truncated: Bool = false) -> JSON {
        ["source": source, "text": cap(text, textLimit), "truncated": truncated || text.utf16.count > textLimit]
    }

    @MainActor private static var recognizing = false

    @MainActor
    static func recognize(_ image: CGImage) async throws -> String {
        guard !recognizing else {
            throw Refusal("ocr-busy", "Apple Vision is still finishing its previous read. Try again or use accessibility text.")
        }
        recognizing = true
        let operation = Recognition()
        let (stream, continuation) = AsyncThrowingStream<String, Error>.makeStream()
        Task.detached {
            defer { Task { @MainActor in Self.recognizing = false } }
            do {
                continuation.yield(try operation.read(image))
                continuation.finish()
            } catch {
                continuation.finish(throwing: Refusal("ocr-unavailable", "Apple Vision could not read this window. Try accessibility text instead."))
            }
        }
        let timer = Task.detached {
            do { try await Task.sleep(for: .seconds(5)) }
            catch { return }
            continuation.finish(throwing: Refusal("ocr-timeout", "Apple Vision could not read this window in time. Try accessibility text instead."))
            operation.cancel()
        }
        defer { timer.cancel() }
        var result = stream.makeAsyncIterator()
        guard let text = try await result.next() else { throw CancellationError() }
        return text
    }

    // The worker alone reads the request's results. The deadline only calls Vision's cancel API.
    private final class Recognition: @unchecked Sendable {
        private let request = VNRecognizeTextRequest()

        init() {
            request.recognitionLevel = .fast
        }

        func read(_ image: CGImage) throws -> String {
            try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
            return (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
        }

        func cancel() { request.cancel() }
    }

    static func table(_ table: AXUIElement, root: AXUIElement, pid: pid_t) throws -> Table {
        try AX.requireWithin(table, root: root, pid: pid)
        let unavailable = Refusal("table-unavailable", "Choose a table or outline that exposes rows through macOS Accessibility.")
        guard let (nativeRows, moreRows) = boundedChildren(table, kAXRowsAttribute, limit: rowLimit) else { throw unavailable }
        var rows: [[String?]] = []
        var truncated = moreRows
        let deadline = ProcessInfo.processInfo.systemUptime + 3
        for row in nativeRows {
            try AX.requireWithin(row, root: table, pid: pid)
            guard let (children, moreCells) = boundedChildren(row, kAXChildrenAttribute, limit: columnLimit) else {
                truncated = true
                rows.append([])
                continue
            }
            truncated = truncated || moreCells
            rows.append(try children.map { cell -> String? in
                if ProcessInfo.processInfo.systemUptime >= deadline {
                    throw Refusal("table-timeout", "The table read timed out. Use an accessibility snapshot or try again.")
                }
                do {
                    try AX.requireWithin(cell, root: row, pid: pid)
                    let (value, moreText) = try cellText(cell, pid: pid)
                    try AX.requireWithin(cell, root: row, pid: pid)
                    if moreText || value.utf16.count > cellLimit { truncated = true }
                    return cap(value, cellLimit)
                } catch let error as Refusal where error.code == "secure-field" { return nil }
            })
        }
        return Table(rows: rows, truncated: truncated)
    }

    private static func cellText(_ cell: AXUIElement, pid: pid_t) throws -> (String, Bool) {
        let value = AX.valueText(AX.attribute(cell, kAXValueAttribute)) ?? AX.name(cell)
        if !value.isEmpty { return (value, false) }
        guard let (children, more) = boundedChildren(cell, kAXChildrenAttribute, limit: 4) else { return ("", false) }
        let parts = try children.compactMap { child -> String? in
            do { try AX.requireWithin(child, root: cell, pid: pid) }
            catch let error as Refusal where error.code == "secure-field" { return nil }
            return AX.valueText(AX.attribute(child, kAXValueAttribute)) ?? AX.name(child)
        }
        return (parts.joined(separator: " "), more)
    }

    private static func boundedChildren(_ node: AXUIElement, _ attribute: String, limit: Int) -> ([AXUIElement], Bool)? {
        let key = attribute as CFString
        var count: CFIndex = 0
        guard AXUIElementGetAttributeValueCount(node, key, &count) == .success, count >= 0 else { return nil }
        if count == 0 { return ([], false) }
        var values: CFArray?
        guard AXUIElementCopyAttributeValues(node, key, 0, min(count, limit), &values) == .success,
              let elements = values as? [AXUIElement] else { return nil }
        return (elements, count != elements.count)
    }
}
