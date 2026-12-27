import ApplicationServices
import Darwin
import Foundation
import XCTest
@testable import OaosMacosMcp

final class HelperTests: XCTestCase {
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

    func testToolSchemaAndArguments() throws {
        XCTAssertEqual(Catalog.tools.count, 13)
        XCTAssertEqual(Catalog.keys.count, 15)
        XCTAssertEqual(Catalog.keys["Delete"], 117)
        XCTAssertEqual(Catalog.keys["Backspace"], 51)
        XCTAssertThrowsError(try Catalog.validate("desktop_key", ["windowId": "1", "key": "Command+Q"]))
        XCTAssertThrowsError(try Catalog.validate("desktop_capture", ["windowId": "1", "outline": true]))
        XCTAssertThrowsError(try Catalog.validate("desktop_list_apps", ["ignored": true]))
        XCTAssertNoThrow(try Catalog.validate("desktop_find", ["windowId": "1"]))
        let text = String(repeating: "a", count: 19) + "😀"
        XCTAssertEqual(unicodeChunks(text), [String(repeating: "a", count: 19), "😀"])
        let data = try Catalog.toolResult("desktop_capture", data: ["png": "test"])
        XCTAssertEqual((data["content"] as? [JSON])?.first?["text"] as? String, "Window captured as PNG.")
    }

    func testBlockListOnlyExtendsBuiltIns() {
        let policy = AppPolicy([" Example Writer ", "com.example.blocked"])
        XCTAssertTrue(policy.blocks("COM.APPLE.TERMINAL", "Renamed"))
        XCTAssertTrue(policy.blocks("com.googlecode.iterm2", "Renamed"))
        XCTAssertTrue(policy.blocks("com.openadminos.desktop.helper", "Renamed"))
        XCTAssertTrue(policy.blocks("com.example.editor", "EXAMPLE WRITER"))
        XCTAssertTrue(policy.blocks("COM.EXAMPLE.BLOCKED", "Other"))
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
