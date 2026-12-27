import ApplicationServices
import Carbon.HIToolbox
import Darwin
import Foundation
import XCTest
@testable import OaosMacosMcp

final class HelperTests: XCTestCase {
    func testSingleClippedSourceMarksDocumentTextIncompleteBelowOverallLimit() throws {
        let prefix = String(repeating: "x", count: 256)
        let fields: [(String, String?, Bool)] = [("", prefix + "x", true), (prefix + "x", nil, true),
                                                  (prefix + "x", "complete", false), ("", prefix, false)]
        for source in ["article", "accessibility"] {
            for (name, value, expected) in fields {
                let node = SnapshotNode(node: AXUIElementCreateSystemWide(), id: 1, parent: nil, role: "document",
                                        name: name, value: value, states: [:], bounds: nil, secure: false, item: nil)
                let result = try WindowReads.text([node.wire], truncated: false, source: source)
                XCTAssertEqual(result["truncated"] as? Bool, expected)
                XCTAssertLessThan(try XCTUnwrap(result["text"] as? String).utf16.count, WindowReads.textLimit)
            }
        }
    }

    func testArticleReadContainsOnlyUnmaskedDocumentText() throws {
        let rows: [JSON] = [
            ["id": 1, "name": "Toolbar", "secure": false],
            ["id": 2, "role": "document", "name": "Article", "secure": false],
            ["id": 3, "parentId": 2, "name": "Body text", "secure": false],
            ["id": 4, "parentId": 2, "value": "Hidden", "secure": true]
        ]
        let result = try WindowReads.text(rows, truncated: true, source: "article")
        XCTAssertEqual(result["text"] as? String, "Article\nBody text")
        XCTAssertEqual(result["truncated"] as? Bool, true)
        XCTAssertThrowsError(try Catalog.validate("desktop_read", ["windowId": "1", "source": "ocr", "parentElementId": 2]))
    }

    @MainActor
    func testClippedTextCannotConfirmAbsenceOrMatchAnArtificialEnd() async throws {
        let prefix = String(repeating: "a", count: 256)
        func row(_ name: String, _ value: String) -> SnapshotNode {
            SnapshotNode(node: AXUIElementCreateSystemWide(), id: 1, parent: nil, role: "document", name: name,
                         value: value, states: [:], bounds: nil, secure: false, item: nil)
        }
        let query = try SnapshotQuery(["text": "needle", "condition": "absent"], find: true, wait: true)
        for node in [row("", prefix + "needle"), row(prefix + "needle", "")] {
            let (rows, incomplete) = try query.select([node])
            XCTAssertTrue(rows.isEmpty)
            XCTAssertTrue(incomplete)
            var retried = false
            do {
                _ = try await SnapshotQuery.waitFor(absent: true, checkTime: {
                    if retried { throw Refusal("wait-timeout", "test deadline") }
                }) {
                    ["elements": rows, "truncated": incomplete]
                } pause: { retried = true }
                XCTFail("Clipped absence succeeded")
            } catch let refusal as Refusal {
                XCTAssertEqual(refusal.code, "wait-timeout")
            }
            let regex = try SnapshotQuery(["text": "a$", "match": "regex"], find: true)
            XCTAssertTrue(try regex.select([node]).rows.isEmpty)
        }
        XCTAssertFalse(try query.select([row(prefix, prefix)]).textClipped)
        let scoped = try SnapshotQuery(["role": "button", "text": "needle"], find: true)
        XCTAssertFalse(try scoped.select([row("", prefix + "needle")]).textClipped)
    }

    @MainActor
    func testWaitToleratesStaleAndRequiresCompleteAbsence() async throws {
        var reads = 0
        var pauses = 0
        let absent = try await SnapshotQuery.waitFor(absent: true, checkTime: {}) {
            reads += 1
            if reads == 1 { throw Refusal.stale }
            return ["elements": [] as [JSON], "truncated": reads == 2]
        } pause: { pauses += 1 }
        XCTAssertEqual(pauses, 2)
        XCTAssertEqual(absent["truncated"] as? Bool, false)
        let found = try await SnapshotQuery.waitFor(absent: false, checkTime: {}) {
            ["elements": [["id": 7]] as [JSON], "truncated": true]
        } pause: { XCTFail("Unexpected retry") }
        XCTAssertEqual((found["elements"] as? [JSON])?.count, 1)
        do {
            _ = try await SnapshotQuery.waitFor(absent: true, checkTime: {
                if pauses == 3 { throw Refusal("wait-timeout", "test deadline") }
            }) {
                ["elements": [] as [JSON], "truncated": true]
            } pause: { pauses += 1 }
            XCTFail("Incomplete absence succeeded")
        } catch let refusal as Refusal {
            XCTAssertEqual(refusal.code, "wait-timeout")
        }
    }

    func testSelectionAndReplacementRequirePositiveReadback() throws {
        XCTAssertNoThrow(try Desktop.verifySelection(true))
        XCTAssertThrowsError(try Desktop.verifySelection(false)) {
            XCTAssertEqual(($0 as? Refusal)?.code, "selection-unverified")
        }
        XCTAssertNoThrow(try Desktop.verifyReplacement(AX.valueText(NSNumber(value: 42)), "42"))
        XCTAssertThrowsError(try Desktop.verifyReplacement("app value", "App value")) {
            XCTAssertEqual(($0 as? Refusal)?.code, "replacement-unverified")
        }
    }

    func testCLIOptionsValidateFlagsAndPreferCLIValues() throws {
        let environment = [
            "OAOS_MCP_TOOLS": "Desktop_List_Windows, desktop_capture",
            "OAOS_MCP_EXCLUDE_TOOLS": "DESKTOP_CAPTURE",
            "OAOS_MCP_AUDIT_LOG": "audit.jsonl"
        ]
        let defaults = try CliOptions.parse([], environment: environment)
        XCTAssertEqual(defaults.enabledTools, ["desktop_list_windows"])
        XCTAssertEqual(defaults.auditLogPath, "audit.jsonl")
        let cli = try CliOptions.parse(["serve", "--tools", "DESKTOP_CAPTURE, Desktop_Find",
                                       "--exclude-tools", "desktop_find", "--audit-log", "other.jsonl"], environment: environment)
        XCTAssertEqual(cli.enabledTools, ["desktop_capture"])
        XCTAssertEqual(cli.auditLogPath, "other.jsonl")
        XCTAssertTrue(try CliOptions.parse(["--host"], environment: [:]).requireHost)
        XCTAssertTrue(try CliOptions.parse(["--help"], environment: [:]).showHelp)
        XCTAssertTrue(try CliOptions.parse(["--version"], environment: [:]).showVersion)
        XCTAssertTrue(CliOptions.usage.contains("OAOS_MCP_TOOLS"))
        XCTAssertTrue(try CliOptions.parse(["--host"], environment: environment).requireHost)
        XCTAssertTrue(try CliOptions.parse(["serve", "-v"], environment: environment).showVersion)
        XCTAssertTrue(try CliOptions.parse(["--version"], environment: environment).showVersion)
        XCTAssertTrue(try CliOptions.parse(["-h"], environment: environment).showHelp)
        XCTAssertTrue(try CliOptions.parse(["--help"], environment: environment).showHelp)
        for args in [["--bad"], ["--tools"], ["--host", "--audit-log", "audit.jsonl"],
                     ["--tools", "unknown"], ["--exclude-tools", "unknown"]] {
            XCTAssertThrowsError(try CliOptions.parse(args, environment: environment)) {
                if args.contains("unknown") {
                    XCTAssertTrue(($0 as? Refusal)?.message.contains("desktop_list_windows") == true)
                }
            }
        }
    }

    func testStandaloneRequiresToolsAfterExclusionsAndAuditPath() {
        func refused(_ flags: [String], _ expected: String, tools: String? = nil, path: String? = nil) {
            var env: [String: String] = [:]
            env["OAOS_MCP_TOOLS"] = tools
            env["OAOS_MCP_AUDIT_LOG"] = path
            XCTAssertThrowsError(try CliOptions.parse(flags, environment: env)) {
                XCTAssertTrue(($0 as? Refusal)?.message.contains(expected) == true)
            }
        }
        refused([], "--tools")
        refused(["serve", "--audit-log", "audit.jsonl"], "--tools")
        refused(["--exclude-tools", "desktop_capture"], "--tools", path: "audit.jsonl")
        refused(["--tools", " , , "], "--tools", path: "audit.jsonl")
        refused([], "--tools", tools: "   ", path: "audit.jsonl")
        refused(["--exclude-tools", "desktop_find"], "--tools", tools: "DESKTOP_FIND", path: "audit.jsonl")
        refused(["--tools", "desktop_find"], "--audit-log")
        refused([], "--audit-log", tools: "desktop_find", path: "  ")
    }

    @MainActor
    func testStandaloneCannotStartWithIncompleteInternalOptions() async throws {
        for options in [CliOptions(), CliOptions(enabledTools: ["desktop_find"]), CliOptions(auditLogPath: "audit.jsonl")] {
            let client = ProtocolFixture(options: options)
            try await client.initialize()
            XCTAssertEqual(client.errorCode(at: 0), "invalid-option")
            XCTAssertNil(client.connection)
        }
    }

    @MainActor
    func testOnlyExplicitHostAcceptsHelloAndRequiresNonce() async throws {
        let strict = ProtocolFixture(options: CliOptions(requireHost: true))
        try await strict.send("initialize", id: 1)
        XCTAssertEqual(strict.errorCode(at: 0), "hello-required")
        XCTAssertNil(strict.connection)

        let host = ProtocolFixture(options: CliOptions(requireHost: true))
        let hello: JSON = ["oaos": "hello", "nonce": String(repeating: "A", count: 43),
                           "parentPid": getppid(), "blockedApps": [String]()]
        try await host.send(hello)
        try await host.send("initialize", id: 1)
        try await host.send("notifications/initialized")
        try await host.send("tools/call", id: 2, ["name": "desktop_list_windows"])
        try await host.send("tools/call", id: 3, [
            "name": "desktop_capture", "arguments": ["windowId": "1"], "_meta": ["oaosNonce": hello["nonce"]!]
        ])
        XCTAssertEqual(host.connection?.standalone, false)
        XCTAssertEqual(host.result(at: 0)["protocolVersion"] as? String, "2025-06-18")
        XCTAssertNotNil(host.result(at: 0)["_meta"])
        XCTAssertEqual(host.errorCode(at: 1), "bad-nonce")
        let capture = host.result(at: 2)
        XCTAssertEqual(capture["content"] as? [[String: String]], [["type": "text", "text": "Window captured as PNG."]])
        XCTAssertEqual((capture["structuredContent"] as? JSON)?["png"] as? String, ProtocolDesktop.png)
    }

    @MainActor
    func testStandaloneRejectsHelloAndKeepsFiltersAndAudit() async throws {
        let path = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: path) }
        let options = try CliOptions.parse(["--tools", "desktop_list_windows", "--audit-log", path.path], environment: [:])
        let hello: JSON = ["oaos": "hello", "nonce": String(repeating: "A", count: 43),
                           "parentPid": getppid(), "blockedApps": [String](), "allowBrowserPicks": true]
        let first = ProtocolFixture(options: options)
        try await first.send(hello)
        try await first.initialize()
        XCTAssertEqual(first.errorCode(at: 0), "not-initialized")
        XCTAssertNil(first.connection)

        let client = ProtocolFixture(options: options)
        try await client.initialize()
        try await client.send(hello)
        try await client.send("tools/call", id: 2, ["name": "desktop_list_apps", "_meta": ["oaosNonce": hello["nonce"]!]])
        try await client.tool("desktop_list_windows", id: 3)
        XCTAssertEqual(client.errorCode(at: 1), "invalid-request")
        XCTAssertEqual(client.errorCode(at: 2), "unknown-tool")
        XCTAssertEqual(client.connection?.allowBrowserPicks, false)
        XCTAssertEqual(client.desktop.calls, ["desktop_list_windows"])
        let entries = try Data(contentsOf: path).split(separator: 10).map {
            try XCTUnwrap(JSONSerialization.jsonObject(with: Data($0)) as? JSON)
        }
        XCTAssertEqual(entries.count, 2)
        XCTAssertEqual(entries.first?["code"] as? String, "unknown-tool")
        XCTAssertEqual(entries.last?["ok"] as? Bool, true)
    }

    @MainActor
    func testStandaloneNegotiatesVersionsAndListsFilteredTools() async throws {
        for version in ["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25", "unsupported"] {
            let path = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
            defer { try? FileManager.default.removeItem(at: path) }
            let client = ProtocolFixture(options: CliOptions(enabledTools: ["desktop_list_windows"], auditLogPath: path.path))
            try await client.initialize(version)
            try await client.send("notifications/cancelled")
            try await client.send("notifications/oaos/stop")
            try await client.send("ping", id: "ping")
            try await client.send("tools/list", id: 2)

            let result = client.result(at: 0)
            XCTAssertEqual(result["protocolVersion"] as? String, version == "unsupported" ? "2025-06-18" : version)
            XCTAssertEqual((result["instructions"] as? String)?.contains("desktop_focus"), false)
            XCTAssertNotNil((result["capabilities"] as? JSON)?["logging"])
            XCTAssertEqual((result["serverInfo"] as? JSON)?["version"] as? String, "0.1.0")
            XCTAssertEqual(client.connection?.parentPid, 0)
            XCTAssertEqual(client.connection?.nonce, "")
            XCTAssertEqual(client.connection?.blockedApps, [])
            XCTAssertEqual(client.connection?.liveCheck, false)
            XCTAssertEqual(client.connection?.standalone, true)
            XCTAssertEqual(client.replies.count, 3)
            XCTAssertEqual(client.replies.dropFirst().first?["id"] as? String, "ping")
            XCTAssertTrue(client.result(at: 1).isEmpty)
            let tools = try XCTUnwrap(client.result(at: 2)["tools"] as? [JSON])
            XCTAssertEqual(tools.compactMap { $0["name"] as? String }, ["desktop_list_windows"])
            XCTAssertEqual(tools.first?["annotations"] as? [String: Bool],
                           ["readOnlyHint": true, "destructiveHint": false, "idempotentHint": true, "openWorldHint": true])
        }
    }

    @MainActor
    func testStandaloneCallsUseImagesAndToolErrorsAndSendStandardWarnings() async throws {
        let path = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: path) }
        let client = ProtocolFixture(options: CliOptions(enabledTools: ["desktop_capture", "desktop_type"], auditLogPath: path.path))
        try await client.initialize()
        try await client.tool("desktop_capture", id: 2, ["windowId": "1"])
        try await client.tool("desktop_type", id: 3, ["windowId": "1", "elementId": 1, "text": "fixture"])
        try await client.tool("desktop_capture", id: 4, [:])
        try await client.tool("desktop_list_apps", id: 5)
        try await client.send("oaos/review-pending", id: 6)
        try await client.send("oaos/permissions", id: 7)
        try await client.send("initialize", id: 8)
        try await client.send("logging/setLevel", id: 9, ["level": "verbose"])

        let capture = client.result(at: 1)
        let content = try XCTUnwrap(capture["content"] as? [[String: String]])
        XCTAssertEqual(content.first, ["type": "image", "data": ProtocolDesktop.png, "mimeType": "image/png"])
        XCTAssertEqual(content.last?["text"], "Captured window (1x2 PNG).")
        XCTAssertNil((capture["structuredContent"] as? JSON)?["png"])
        XCTAssertEqual((capture["structuredContent"] as? JSON)?["width"] as? Int, 1)
        let refusal = client.result(at: 2)
        XCTAssertEqual(refusal["isError"] as? Bool, true)
        XCTAssertTrue((refusal["content"] as? [[String: String]])?.first?["text"]?.contains("(secure-field)") == true)
        XCTAssertEqual(client.errorCode(at: 3), "invalid-arguments")
        XCTAssertEqual(client.error(at: 3)["code"] as? Int, -32602)
        XCTAssertEqual(client.errorCode(at: 4), "unknown-tool")
        XCTAssertEqual(client.error(at: 4)["code"] as? Int, -32602)
        XCTAssertEqual(client.error(at: 5)["code"] as? Int, -32601)
        XCTAssertEqual(client.error(at: 6)["code"] as? Int, -32601)
        XCTAssertEqual(client.errorCode(at: 7), "already-initialized")
        XCTAssertEqual(client.error(at: 7)["code"] as? Int, -32600)
        XCTAssertEqual(client.errorCode(at: 8), "invalid-arguments")
        XCTAssertEqual(client.error(at: 8)["code"] as? Int, -32602)
        XCTAssertEqual(client.desktop.calls, ["desktop_capture", "desktop_type"])

        for type in ["real-input", "overlay-stop", "session-locked", "target-closed"] {
            client.wire.event(type, nil)
            XCTAssertEqual(client.replies.last?["method"] as? String, "notifications/message")
            let params = client.replies.last?["params"] as? JSON
            XCTAssertEqual(params?["level"] as? String, "warning")
            XCTAssertEqual(params?["logger"] as? String, "oaos-macos-mcp")
            XCTAssertEqual((params?["data"] as? JSON)?["type"] as? String, type)
        }

        try await client.send("logging/setLevel", id: 10, ["level": "error"])
        let countAfterSetLevel = client.replies.count
        XCTAssertTrue(client.result(at: countAfterSetLevel - 1).isEmpty)
        client.wire.event("real-input", nil)
        XCTAssertEqual(client.replies.count, countAfterSetLevel)
    }

    @MainActor
    func testStandaloneAncestorsCollectClientBundlesAndStopAtFinder() {
        let parents: [pid_t: pid_t] = [300: 250, 250: 200, 200: 100, 100: 1]
        let bundles: [pid_t: String] = [200: "com.anthropic.claudefordesktop", 100: "com.apple.finder"]
        let ancestors = Desktop.standaloneAncestors(pid: 300, parentOf: { parents[$0] }, bundleOf: { bundles[$0] })
        XCTAssertEqual(ancestors.pids, [250, 200])
        XCTAssertEqual(ancestors.bundles, ["com.anthropic.claudefordesktop"])
        let policy = AppPolicy(ancestors.bundles)
        XCTAssertTrue(policy.blocks("com.anthropic.claudefordesktop", "Claude"))
        XCTAssertFalse(policy.blocks("com.apple.finder", "Finder"))
    }

    @MainActor
    func testStandaloneAuditRedactsTextAndCaptureAndFailsClosed() async throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let log = directory.appendingPathComponent("nested/audit.jsonl")
        defer { try? FileManager.default.removeItem(at: directory) }
        let client = ProtocolFixture(options: CliOptions(enabledTools: ["desktop_type", "desktop_capture"], auditLogPath: log.path))
        try await client.initialize()
        try await client.tool("desktop_type", id: 2, ["windowId": "1", "elementId": 1, "text": "private-fixture"])
        try await client.tool("desktop_capture", id: 3, ["windowId": "1"])
        try await client.tool("desktop_capture", id: 4, [:])

        let contents = try String(contentsOf: log, encoding: .utf8)
        XCTAssertTrue(contents.hasSuffix("\n"))
        XCTAssertFalse(contents.contains("private-fixture"))
        XCTAssertFalse(contents.contains(ProtocolDesktop.png))
        let entries = try contents.split(separator: "\n").map {
            try XCTUnwrap(JSONSerialization.jsonObject(with: Data($0.utf8)) as? JSON)
        }
        XCTAssertEqual(entries.count, 3)
        XCTAssertEqual(entries.first?["mode"] as? String, "standalone")
        XCTAssertEqual(entries.first?["tool"] as? String, "desktop_type")
        XCTAssertEqual(entries.first?["ok"] as? Bool, false)
        XCTAssertEqual(entries.first?["code"] as? String, "secure-field")
        XCTAssertEqual(entries.dropFirst().first?["ok"] as? Bool, true)
        XCTAssertEqual(entries.dropFirst().first?["windowId"] as? String, "1")
        XCTAssertEqual(entries.dropFirst().first?["captureSha256"] as? String,
                       "039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81")
        XCTAssertEqual(entries.last?["code"] as? String, "invalid-arguments")

        let refused = ProtocolFixture(options: CliOptions(enabledTools: ["desktop_capture"], auditLogPath: directory.path))
        try await refused.initialize()
        try await refused.tool("desktop_capture", id: 2, ["windowId": "1"])
        XCTAssertEqual(refused.errorCode(at: 1), "audit-log-unavailable")
        try FileManager.default.removeItem(at: directory)
        try await refused.tool("desktop_capture", id: 3, ["windowId": "1"])
        XCTAssertEqual(refused.errorCode(at: 2), "audit-log-unavailable")
        XCTAssertTrue(refused.desktop.calls.isEmpty)
    }

    func testTopWindowIgnoresNonNormalLayerOverlays() {
        let point = CGPoint(x: 50, y: 50)
        let screen = CGRect(x: 0, y: 0, width: 1920, height: 1080)
        func row(_ id: Int, layer: Int?, pid: Int, bounds: CGRect) -> JSON {
            var row: JSON = [kCGWindowNumber as String: id, kCGWindowOwnerPID as String: pid,
                             kCGWindowBounds as String: bounds.dictionaryRepresentation]
            row[kCGWindowLayer as String] = layer
            return row
        }

        let target = row(1, layer: 0, pid: 10, bounds: CGRect(x: 20, y: 20, width: 200, height: 200))
        let overlays = [row(2, layer: 23, pid: 11, bounds: screen), row(3, layer: 20, pid: 12, bounds: screen),
                        row(4, layer: 0, pid: 42, bounds: screen), row(5, layer: nil, pid: 13, bounds: screen),
                        row(6, layer: -1, pid: 13, bounds: screen),
                        row(7, layer: 0, pid: 14, bounds: CGRect(x: 100, y: 100, width: 200, height: 200))]
        XCTAssertEqual(Windows.topWindowID(in: overlays + [target], at: point, ignoringPID: 42), 1)
        let covering = row(8, layer: 0, pid: 14, bounds: screen)
        XCTAssertEqual(Windows.topWindowID(in: overlays + [covering, target], at: point, ignoringPID: 42), 8)
    }

    func testWindowListingMatchesAccessibilityGeometryAndTitle() {
        let frame = CGRect(x: 213, y: 77, width: 603, height: 505)
        let nearbyFrame = CGRect(x: 215, y: 76, width: 602, height: 507)
        let strip = CGRect(x: 0, y: 0, width: 1920, height: 30)
        let axWindows: [(bounds: CGRect, title: String?)] = [(frame, "Untitled")]

        XCTAssertTrue(AX.sameGeometry(frame, CGRect(x: 212, y: 76, width: 605, height: 507)))
        XCTAssertFalse(AX.sameGeometry(frame, CGRect(x: 210, y: 76, width: 605, height: 507)))
        XCTAssertFalse(Windows.isAppWindow(bounds: strip, title: "", axWindows: axWindows))
        XCTAssertTrue(Windows.isAppWindow(bounds: strip, title: "", axWindows: nil))
        XCTAssertFalse(Windows.isAppWindow(bounds: CGRect(x: 0, y: 0, width: 720, height: 64),
                                           title: "Save Panel Accessory View", axWindows: axWindows))
        XCTAssertFalse(Windows.isAppWindow(bounds: CGRect(x: 320, y: 170, width: 390, height: 318),
                                           title: "Save", axWindows: axWindows))
        XCTAssertTrue(Windows.isAppWindow(bounds: nearbyFrame, title: "Untitled", axWindows: axWindows))
        XCTAssertTrue(Windows.isAppWindow(bounds: frame, title: "", axWindows: axWindows))
        XCTAssertFalse(Windows.isAppWindow(bounds: frame, title: "Open", axWindows: axWindows))
    }

    func testTextEndRangeUsesUTF16Offsets() {
        for (text, length) in [("abc", 3), ("😀", 2), ("", 0)] {
            let range = textEndRange(text)
            XCTAssertEqual(range.location, length)
            XCTAssertEqual(range.length, 0)
        }
    }

    func testLiveCheckRequiresBothOptInsAndTheExactLaunchTargetAndKey() throws {
        let nonce = String(repeating: "A", count: 43)
        var fields: JSON = ["oaos": "hello", "nonce": nonce, "parentPid": 1234, "blockedApps": [String]()]
        let key = "Command+W"
        let bundle = "com.apple.TextEdit"
        let noFlag = try Hello(fields, liveCheckEnvironment: "1")
        fields["liveCheck"] = true
        let noEnvironment = try Hello(fields, liveCheckEnvironment: nil)
        let enabled = try Hello(fields, liveCheckEnvironment: "1")
        fields["liveCheck"] = 1
        XCTAssertFalse(try Hello(fields, liveCheckEnvironment: "1").liveCheck)

        XCTAssertTrue(Catalog.allowsLiveCheckClose(key, liveCheck: enabled.liveCheck, bundle: bundle, launchedHere: true))
        XCTAssertFalse(Catalog.allowsLiveCheckClose(key, liveCheck: noEnvironment.liveCheck, bundle: bundle, launchedHere: true))
        XCTAssertFalse(Catalog.allowsLiveCheckClose(key, liveCheck: noFlag.liveCheck, bundle: bundle, launchedHere: true))
        XCTAssertFalse(Catalog.allowsLiveCheckClose(key, liveCheck: true, bundle: "com.example.TextEdit", launchedHere: true))
        XCTAssertFalse(Catalog.allowsLiveCheckClose(key, liveCheck: true, bundle: bundle, launchedHere: false))
        XCTAssertFalse(Catalog.allowsLiveCheckClose("Shift+Command+W", liveCheck: true, bundle: bundle, launchedHere: true))
        XCTAssertNil(Catalog.keys[key])

        let args: JSON = ["windowId": "window", "key": key]
        XCTAssertThrowsError(try Catalog.validate("desktop_key", args)) {
            XCTAssertEqual(($0 as? Refusal)?.code, "invalid-arguments")
        }
        XCTAssertNoThrow(try Catalog.validate("desktop_key", args, liveCheck: true))
        XCTAssertThrowsError(try Catalog.validate("desktop_key", ["windowId": "window", "key": "Shift+Command+W"], liveCheck: true)) {
            XCTAssertEqual(($0 as? Refusal)?.code, "invalid-arguments")
        }
    }

    func testHelloAndNonce() throws {
        let nonce = String(repeating: "A", count: 43)
        let fields: JSON = ["oaos": "hello", "nonce": nonce, "parentPid": 1234, "blockedApps": ["Example"]]
        let hello = try Hello(fields)
        XCTAssertEqual(hello.parentPid, 1234)
        XCTAssertEqual(hello.blockedApps, ["Example"])
        XCTAssertNoThrow(try hello.requireNonce(["oaosNonce": nonce]))
        XCTAssertThrowsError(try hello.requireNonce(["oaosNonce": "wrong"])) {
            XCTAssertEqual(($0 as? Refusal)?.code, "bad-nonce")
        }
        XCTAssertFalse(Hello.validNonce(String(nonce.dropLast()) + "B"))
        XCTAssertFalse(Hello.validNonce(nonce + "="))
        XCTAssertThrowsError(try Hello(fields.merging(["parentPid": true]) { _, new in new }))
    }

    func testRequestSizeAndRecovery() {
        var lines = RequestLines()
        for _ in 0...RequestLines.maxBytes { _ = lines.append(65) }
        XCTAssertEqual(lines.append(10), Data())
        XCTAssertNil(lines.append(65))
        XCTAssertEqual(lines.append(10), Data([65]))
    }

    @MainActor
    func testStandaloneBatchRequiresEachViewPermission() async throws {
        let path = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: path) }
        let client = ProtocolFixture(options: CliOptions(enabledTools: ["desktop_batch", "desktop_read"], auditLogPath: path.path))
        try await client.initialize()
        try await client.tool("desktop_batch", id: 2, ["windowId": "1", "reads": ["text", "snapshot"]])
        try await client.tool("desktop_batch", id: 3, ["windowId": "1", "reads": ["text"]])
        XCTAssertEqual(client.errorCode(at: 1), "unknown-tool")
        XCTAssertEqual(client.desktop.calls, ["desktop_batch"])
        XCTAssertNotNil(client.result(at: 2)["structuredContent"])
    }

    func testStandaloneKeepsReviewMetadataOffBothMCPEncodings() throws {
        let row: JSON = ["id": 1, "name": "report", "itemPath": "private-fixture", "explorerNavigation": true]
        let baseline = SnapshotBaseline(windowID: "1", id: "base", rows: [["id": 1]])
        let diff = try XCTUnwrap(baseline.diff(baseID: "base", current: [row]))
        for tool in ["desktop_snapshot", "desktop_find"] {
            var data: JSON = ["elements": [row]]
            if tool == "desktop_snapshot" { data["diff"] = diff }
            let batch = try Catalog.toolResult("desktop_batch", data: ["snapshot": data], standalone: true)
            let encodedBatch = String(decoding: try JSONSerialization.data(withJSONObject: batch), as: UTF8.self)
            XCTAssertFalse(encodedBatch.contains("private-fixture") || encodedBatch.contains("explorerNavigation"))
            let result = try Catalog.toolResult(tool, data: data, standalone: true)
            let structured = try XCTUnwrap(result["structuredContent"] as? JSON)
            let text = try XCTUnwrap((result["content"] as? [JSON])?.first?["text"] as? String)
            let decoded = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(text.utf8)) as? JSON)
            XCTAssertTrue(NSDictionary(dictionary: structured).isEqual(to: decoded))
            XCTAssertTrue(text.contains("report"))
            for key in ["private-fixture", "itemPath", "explorerNavigation"] { XCTAssertFalse(text.contains(key)) }
            let host = try Catalog.toolResult(tool, data: data)
            let rows = (host["structuredContent"] as? JSON)?["elements"] as? [JSON]
            XCTAssertEqual(rows?.first?["itemPath"] as? String, "private-fixture")
        }
    }

    func testGenericActivationRefusesWindowCloseButtons() throws {
        XCTAssertThrowsError(try AX.requireGenericActivation(isCloseButton: true, subrole: nil, role: "button", name: ""))
        XCTAssertThrowsError(try AX.requireGenericActivation(isCloseButton: false, subrole: "AXCloseButton", role: "button", name: "Fermer"))
        XCTAssertThrowsError(try AX.requireGenericActivation(isCloseButton: false, subrole: nil, role: "button", name: "Close Window"))
        XCTAssertNoThrow(try AX.requireGenericActivation(isCloseButton: false, subrole: nil, role: "edit", name: "Close"))
        XCTAssertNoThrow(try AX.requireGenericActivation(isCloseButton: false, subrole: nil, role: "button", name: "Open"))
    }

    func testToolSchemaAndArguments() throws {
        XCTAssertEqual(Catalog.tools.count, 24)
        XCTAssertEqual(Catalog.keys.count, 15)
        XCTAssertEqual(Catalog.keys["Delete"], 117)
        XCTAssertEqual(Catalog.keys["Backspace"], 51)
        XCTAssertThrowsError(try Catalog.validate("desktop_key", ["windowId": "1", "key": "Command+Q"]))
        XCTAssertThrowsError(try Catalog.validate("desktop_capture", ["windowId": "1", "outline": true]))
        XCTAssertThrowsError(try Catalog.validate("desktop_list_apps", ["ignored": true]))
        XCTAssertNoThrow(try Catalog.validate("desktop_find", ["windowId": "1"]))
        XCTAssertNoThrow(try Catalog.validate("desktop_wait", ["windowId": "1", "role": "button", "condition": "absent", "timeoutMs": 3000]))
        XCTAssertThrowsError(try Catalog.validate("desktop_wait", ["windowId": "1", "text": " "]))
        XCTAssertNoThrow(try Catalog.validate("desktop_type", ["windowId": "1", "elementId": 1, "text": "", "clearFirst": true]))
        XCTAssertThrowsError(try Catalog.validate("desktop_type", ["windowId": "1", "elementId": 1, "text": "", "clearFirst": 1]))
        XCTAssertThrowsError(try Catalog.validate("desktop_select", ["windowId": "1"]))
        XCTAssertNoThrow(try Catalog.validate("desktop_find",
            ["windowId": "1", "parentElementId": 2, "text": "^Save", "match": "regex", "timeoutMs": 1500, "maxDepth": 3]))
        XCTAssertThrowsError(try Catalog.validate("desktop_find", ["windowId": "1", "text": "[", "match": "regex"])) {
            XCTAssertEqual(($0 as? Refusal)?.code, "invalid-regex")
        }
        XCTAssertThrowsError(try Catalog.validate("desktop_snapshot", ["windowId": "1", "mode": "auto", "maxDepth": 2]))
        XCTAssertNoThrow(try Catalog.validate("desktop_window",
            ["windowId": "1", "action": "set-bounds", "x": -1280, "y": 0, "width": 1000, "height": 700]))
        XCTAssertThrowsError(try Catalog.validate("desktop_window", ["windowId": "1", "action": "close", "width": 1]))
        let text = String(repeating: "a", count: 19) + "😀"
        XCTAssertEqual(unicodeChunks(text), [String(repeating: "a", count: 19), "😀"])
        let data = try Catalog.toolResult("desktop_capture", data: ["png": "test"])
        XCTAssertEqual((data["content"] as? [JSON])?.first?["text"] as? String, "Window captured as PNG.")
    }

    func testSnapshotDiffRebasesUnchangedRows() throws {
        let previous: [JSON] = [
            ["id": 3, "name": "root"], ["id": 4, "parentId": 3, "name": "old"], ["id": 5, "parentId": 3, "name": "removed"]
        ]
        let current: [JSON] = [["id": 10, "name": "root"], ["id": 11, "parentId": 10, "name": "new"]]
        let baseline = SnapshotBaseline(windowID: "window", id: "base", rows: previous)
        XCTAssertNil(baseline.diff(baseID: "unknown", current: current))
        let diff = try XCTUnwrap(baseline.diff(baseID: "base", current: current))
        XCTAssertEqual(integer(diff["idOffset"]), 7)
        XCTAssertEqual(integer(diff["elementCount"]), 2)
        let patches = try XCTUnwrap(diff["patches"] as? [JSON])
        XCTAssertEqual(patches.count, 1)
        XCTAssertEqual(integer(patches.first?["index"]), 1)
        XCTAssertEqual((patches.first?["element"] as? JSON)?["name"] as? String, "new")
    }

    func testBlockListOnlyExtendsBuiltIns() {
        let policy = AppPolicy([" Example Writer ", "com.example.blocked"])
        XCTAssertTrue(policy.blocks("COM.APPLE.TERMINAL", "Renamed"))
        XCTAssertTrue(policy.blocks("com.googlecode.iterm2", "Renamed"))
        XCTAssertTrue(policy.blocks("com.openadminos.desktop.helper", "Renamed"))
        XCTAssertTrue(policy.blocks("com.example.editor", "EXAMPLE WRITER"))
        XCTAssertTrue(policy.blocks("COM.EXAMPLE.BLOCKED", "Other"))
        XCTAssertTrue(policy.blocks("com.apple.systempreferences", "Renamed"))
        XCTAssertTrue(policy.blocks("com.apple.passwords", "Renamed"))
        XCTAssertTrue(policy.blocks("com.microsoft.vscode", "Renamed"))
        XCTAssertTrue(policy.blocks("com.bitwarden.desktop", "Renamed"))
        for browser in ["com.apple.safari", "com.apple.safaritechnologypreview", "com.google.chrome", "com.microsoft.edgemac",
                        "org.mozilla.firefox", "company.thebrowser.browser", "com.brave.browser", "com.operasoftware.opera",
                        "com.vivaldi.vivaldi", "org.chromium.chromium"] {
            XCTAssertTrue(policy.blocks(browser, "Browser"))
            XCTAssertTrue(AppPolicy([browser.uppercased()]).blocks(browser, "Browser"))
        }
        XCTAssertFalse(policy.blocks("com.example.editor", "Other"))
    }

    func testBrowserOptInOnlyAllowsReadOnlyInspection() throws {
        let chrome = "com.google.Chrome"
        let name = "Google Chrome"
        let fields: JSON = ["oaos": "hello", "nonce": String(repeating: "A", count: 43),
                            "parentPid": 1234, "blockedApps": [String]()]
        for value in [nil, false, 1, "true"] as [Any?] {
            var hello = fields
            hello["allowBrowserPicks"] = value
            let policy = AppPolicy([], allowBrowserPicks: try Hello(hello).allowBrowserPicks)
            XCTAssertTrue(policy.blocks(chrome, name, readOnly: true))
            XCTAssertTrue(policy.blocks(chrome, name))
        }
        let hello = try Hello(fields.merging(["allowBrowserPicks": true]) { _, new in new })
        let policy = AppPolicy([], allowBrowserPicks: hello.allowBrowserPicks)
        XCTAssertFalse(policy.blocks(chrome, name, readOnly: true))
        XCTAssertTrue(policy.blocks(chrome, name))
        XCTAssertTrue(policy.blocks("com.apple.Terminal", "Terminal", readOnly: true))
        for addition in [chrome, name] {
            XCTAssertTrue(AppPolicy([addition], allowBrowserPicks: true).blocks(chrome, name, readOnly: true))
        }
    }

    func testBrowserChannelOptInOnlyAllowsReadOnlyInspection() {
        let bundleIDs = [
            "com.google.Chrome.canary",
            "com.microsoft.edgemac.Beta",
            "org.mozilla.firefoxdeveloperedition",
            "com.brave.Browser.nightly",
            "com.operasoftware.OperaNext",
            "com.vivaldi.Vivaldi.snapshot",
            "com.google.chrome.for.testing",
        ]
        let name = "Renamed"
        let defaultPolicy = AppPolicy([])
        let optedInPolicy = AppPolicy([], allowBrowserPicks: true)
        for bundleID in bundleIDs {
            XCTAssertTrue(defaultPolicy.blocks(bundleID, name, readOnly: true), bundleID)
            XCTAssertTrue(defaultPolicy.blocks(bundleID, name), bundleID)
            XCTAssertFalse(optedInPolicy.blocks(bundleID, name, readOnly: true), bundleID)
            XCTAssertTrue(optedInPolicy.blocks(bundleID, name), bundleID)
        }
    }

    func testFinderRefusesScriptsAndSymlinks() throws {
        let fm = FileManager.default
        let folder = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try fm.createDirectory(at: folder, withIntermediateDirectories: false)
        defer { try? fm.removeItem(at: folder) }

        let script = folder.appendingPathComponent("Hidden.command")
        let installer = folder.appendingPathComponent("Installer.pkg")
        let link = folder.appendingPathComponent("Shortcut.txt")
        try Data().write(to: script)
        try Data().write(to: installer)
        try fm.createSymbolicLink(at: link, withDestinationURL: installer)

        XCTAssertThrowsError(try FinderItem.requireOpenable(FinderItem.resolve(script))) {
            XCTAssertEqual(($0 as? Refusal)?.code, "script-blocked")
        }
        XCTAssertThrowsError(try FinderItem.requireOpenable(FinderItem.resolve(link))) {
            XCTAssertEqual(($0 as? Refusal)?.code, "shortcut-blocked")
        }
        let item = try XCTUnwrap(FinderItem.resolve(installer))
        XCTAssertEqual(item.fileExtension, ".pkg")
        XCTAssertEqual(item.kind, "file")
        XCTAssertNoThrow(try FinderItem.requireOpenable(item))
        XCTAssertEqual(FinderItem.resolve(folder)?.kind, "folder")
    }

    func testFinderOpenAllowlist() throws {
        func item(_ suffix: String, kind: String = "file") -> FinderItem {
            FinderItem(url: URL(fileURLWithPath: "/sample/file" + suffix),
                       fileName: "file" + suffix, fileExtension: suffix,
                       kind: kind, itemType: kind, identity: NSObject())
        }
        for suffix in [".pdf", ".docx", ".heic", ".zip", ".app", ".appinstaller", ".msixbundle", ".appxbundle"] {
            XCTAssertNoThrow(try FinderItem.requireOpenable(item(suffix)))
        }
        XCTAssertNoThrow(try FinderItem.requireOpenable(item("", kind: "folder")))
        for suffix in ["", ".unknown"] {
            XCTAssertThrowsError(try FinderItem.requireOpenable(item(suffix))) {
                XCTAssertEqual(($0 as? Refusal)?.code, "file-type-blocked")
            }
        }
        for suffix in [".terminal", ".webloc", ".prefpane"] {
            XCTAssertThrowsError(try FinderItem.requireOpenable(item(suffix))) {
                XCTAssertEqual(($0 as? Refusal)?.code, "script-blocked")
            }
        }
    }

    func testFinderBrowsesZIPWithoutExtracting() throws {
        let fm = FileManager.default
        let folder = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try fm.createDirectory(at: folder, withIntermediateDirectories: false)
        defer { try? fm.removeItem(at: folder) }
        let entry = folder.appendingPathComponent("hello.txt")
        let archive = folder.appendingPathComponent("sample.zip")
        try Data().write(to: entry)
        let zip = Process()
        zip.executableURL = URL(fileURLWithPath: "/usr/bin/zip")
        zip.currentDirectoryURL = folder
        zip.arguments = ["-q", archive.path, entry.lastPathComponent]
        try zip.run()
        zip.waitUntilExit()
        XCTAssertEqual(zip.terminationStatus, 0)
        try fm.removeItem(at: entry)

        let item = try XCTUnwrap(FinderItem.resolve(archive))
        let result = try item.browseArchive()
        XCTAssertEqual(result["archiveEntries"] as? [String], ["hello.txt"])
        XCTAssertFalse(fm.fileExists(atPath: entry.path))
    }

    func testStatefulControlsAndCaptureRefusals() {
        for role in ["radio-button", "slider", "combobox", "spinner", "tab"] {
            XCTAssertThrowsError(try DesktopInputPolicy.requireKeyConfirmation("Right", role: role, confirmed: false)) {
                XCTAssertEqual(($0 as? Refusal)?.code, "confirmation-required")
            }
            XCTAssertNoThrow(try DesktopInputPolicy.requireKeyConfirmation("Right", role: role, confirmed: true))
            XCTAssertThrowsError(try DesktopInputPolicy.requireWheelAllowed(role)) {
                XCTAssertEqual(($0 as? Refusal)?.code, "not-allowed")
            }
        }
        XCTAssertNoThrow(try DesktopInputPolicy.requireKeyConfirmation("Right", role: "edit", confirmed: false))
        XCTAssertThrowsError(try DesktopInputPolicy.requireCaptureSafe(secure: true, truncated: false)) {
            XCTAssertEqual(($0 as? Refusal)?.code, "secure-capture")
        }
        XCTAssertThrowsError(try DesktopInputPolicy.requireCaptureSafe(secure: false, truncated: true)) {
            XCTAssertEqual(($0 as? Refusal)?.code, "capture-truncated")
        }
    }

    func testCommandKeysResolveAZERTYAndRefuseUnsupportedMappings() throws {
        let azerty: [UInt16: String] = [0: "q", 12: "a", 3: "f", 13: "z", 6: "w"]
        XCTAssertEqual(try ShortcutKey.resolve("a") { code, _ in azerty[code] }, 12)
        XCTAssertEqual(try ShortcutKey.resolve("f") { code, _ in azerty[code] }, 3)
        XCTAssertEqual(try ShortcutKey.resolve("w") { code, _ in azerty[code] }, 6)
        XCTAssertThrowsError(try ShortcutKey.resolve("a") { _, _ in nil })
        XCTAssertThrowsError(try ShortcutKey.resolve("a") { _, _ in "a" })
        XCTAssertThrowsError(try ShortcutKey.resolve("a") { code, command in command ? azerty[code] : "q" })
    }

    @MainActor
    func testFrenchLayoutResolvesFindAndSelectAllWithoutChangingTheUsersLayout() throws {
        let filter = [kTISPropertyInputSourceID as String: "com.apple.keylayout.French"] as CFDictionary
        guard let sources = TISCreateInputSourceList(filter, true)?.takeRetainedValue() as? [TISInputSource],
              let french = sources.first else { throw XCTSkip("French keyboard layout is unavailable.") }
        XCTAssertEqual(try ShortcutKey.key("a", source: french), 12)
        XCTAssertEqual(try ShortcutKey.key("f", source: french), 3)
    }

    func testCaptureBatchClipboardAndShortcutArguments() throws {
        let region: JSON = ["windowId": "window", "x": 0, "y": 1, "width": 20, "height": 10]
        _ = try Catalog.validate("desktop_capture", region)
        let rect: JSON = ["x": -20.5, "y": 2, "width": 100, "height": 80]
        XCTAssertNoThrow(try Catalog.validate("desktop_capture", ["windowId": "1", "rect": rect]))
        XCTAssertThrowsError(try Catalog.validate("desktop_capture", region.merging(["rect": rect]) { _, new in new }))
        XCTAssertEqual(try Capture.region(region), CGRect(x: 0, y: 1, width: 20, height: 10))
        let invalid: [(String, JSON)] = [
            ("desktop_capture", ["windowId": "window", "x": 0, "y": 1, "width": 20]),
            ("desktop_batch", ["windowId": "window", "reads": ["text", "text"]]),
            ("desktop_batch", ["windowId": "window", "reads": ["snapshot", "invoke"]]),
            ("desktop_clipboard", ["windowId": "window", "action": "read", "text": "unexpected"]),
            ("desktop_shortcut", ["windowId": "window", "action": "Command+W"])
        ]
        for (tool, args) in invalid {
            XCTAssertThrowsError(try Catalog.validate(tool, args))
        }
    }

    func testCaptureDimensionsAndClippedOutline() {
        let size = Capture.dimensions(width: 2000, height: 1000, pointScale: 2)
        XCTAssertEqual(size.0, 1600)
        XCTAssertEqual(size.1, 800)
        let window = CGRect(x: 100, y: 200, width: 100, height: 100)
        XCTAssertEqual(Capture.outline(CGRect(x: 50, y: 225, width: 100, height: 100), in: window, width: 200, height: 200),
                       CGRect(x: 0, y: 50, width: 100, height: 150))
        XCTAssertNil(Capture.outline(CGRect(x: 0, y: 0, width: 10, height: 10), in: window, width: 200, height: 200))
    }

    func testIdleIgnoresOwnEventAndDetectsRealInput() {
        var tracker = IdleTracker<String>()
        XCTAssertFalse(tracker.reset("key", now: 10, idle: 5))
        XCTAssertFalse(tracker.reset("mouse", now: 10, idle: 5))
        tracker.posted(["key"], at: 10.1)
        XCTAssertFalse(tracker.reset("key", now: 10.2, idle: 0.1))
        XCTAssertTrue(tracker.reset("mouse", now: 10.2, idle: 0.1))
        XCTAssertFalse(tracker.reset("mouse", now: 10.3, idle: 0.2))
        XCTAssertTrue(tracker.reset("key", now: 10.4, idle: 0.01))
    }

    func testPrivateKeyboardEventDoesNotResetHIDIdle() throws {
        guard ProcessInfo.processInfo.environment["OPENADMINOS_TEST_MACOS_HID"] == "1" else {
            throw XCTSkip("Set OPENADMINOS_TEST_MACOS_HID=1 in an unlocked GUI session to run this probe.")
        }
        guard let session = CGSessionCopyCurrentDictionary() as? JSON,
              session[kCGSessionOnConsoleKey] as? Bool == true,
              session["CGSSessionScreenIsLocked"] as? Bool != true else { throw XCTSkip("No unlocked GUI session.") }
        guard CGPreflightPostEventAccess() else { throw XCTSkip("The test process lacks permission to post input.") }
        let source = try XCTUnwrap(CGEventSource(stateID: .privateState))
        let down = try XCTUnwrap(CGEvent(keyboardEventSource: source, virtualKey: 80, keyDown: true))
        let up = try XCTUnwrap(CGEvent(keyboardEventSource: source, virtualKey: 80, keyDown: false))
        for _ in 0..<3 {
            let before = CGEventSource.secondsSinceLastEventType(.hidSystemState, eventType: .keyDown)
            guard before.isFinite, before > 0.5 else { throw XCTSkip("Keep physical input idle during the probe.") }
            down.postToPid(getpid())
            up.postToPid(getpid())
            Thread.sleep(forTimeInterval: 0.1)
            let after = CGEventSource.secondsSinceLastEventType(.hidSystemState, eventType: .keyDown)
            XCTAssertGreaterThanOrEqual(after, before - 0.02, "Private-source events reset the HID idle counter.")
        }
    }
}

@MainActor
private final class ProtocolDesktop: WireDesktop {
    static let png = "AQID"
    var calls: [String] = []
    let permissions: JSON = ["accessibility": "denied"]
    func reviewPending(_ pending: Bool) {}
    func overlay(_ key: String?) throws {}
    func pick(timeoutMs: Int) async throws -> JSON { throw Refusal.invalid }

    func call(_ name: String, args: JSON, expectedImage: String?) async throws -> JSON {
        calls.append(name)
        XCTAssertNil(expectedImage)
        if name == "desktop_type" { throw Refusal.secure }
        if name == "desktop_capture" { return ["png": Self.png, "width": 1, "height": 2] }
        return ["ok": true]
    }
}

@MainActor
private final class ProtocolFixture {
    let desktop = ProtocolDesktop()
    var replies: [JSON] = []
    var connection: Hello?
    private let options: CliOptions
    lazy var wire = WireProtocol(options: options, output: { [unowned self] in replies.append($0) },
                                 start: { [unowned self] hello, _ in
                                     connection = hello
                                     return desktop
                                 })

    init(options: CliOptions) { self.options = options }

    func send(_ message: JSON) async throws {
        await wire.receive(try JSONSerialization.data(withJSONObject: message))
    }

    func send(_ method: String, id: Any? = nil, _ params: JSON = [:]) async throws {
        var request: JSON = ["jsonrpc": "2.0", "method": method, "params": params]
        request["id"] = id
        try await send(request)
    }

    func initialize(_ version: String = "2025-06-18") async throws {
        try await send("initialize", id: 1, ["protocolVersion": version])
        try await send("notifications/initialized")
    }

    func tool(_ name: String, id: Int, _ args: JSON? = nil) async throws {
        var params: JSON = ["name": name]
        params["arguments"] = args
        try await send("tools/call", id: id, params)
    }

    func result(at index: Int) -> JSON {
        guard replies.indices.contains(index) else { return [:] }
        return replies[index]["result"] as? JSON ?? [:]
    }
    func error(at index: Int) -> JSON {
        guard replies.indices.contains(index) else { return [:] }
        return replies[index]["error"] as? JSON ?? [:]
    }
    func errorCode(at index: Int) -> String? { (error(at: index)["data"] as? JSON)?["code"] as? String }
}
