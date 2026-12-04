import ApplicationServices
import Darwin
import Foundation
import XCTest
@testable import OaosMacosMcp

final class HelperTests: XCTestCase {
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
        XCTAssertEqual(Catalog.tools.count, 11)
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
