import XCTest
@testable import OaosMacosMcp

final class CaptureRectTests: XCTestCase {
    func testCaptureRectUsesGlobalCoordinatesAndClipsAtWindowEdge() throws {
        let args: JSON = ["windowId": "123", "rect": ["x": -60, "y": 45, "width": 20, "height": 25]]
        XCTAssertNoThrow(try Catalog.validate("desktop_capture", args))
        let rect = try XCTUnwrap(Capture.requestedRect(args["rect"]))
        let window = CGRect(x: -50, y: 40, width: 100, height: 80)
        XCTAssertEqual(Capture.outline(rect, in: window, width: 200, height: 160),
                       CGRect(x: 0, y: 10, width: 20, height: 50))
        XCTAssertNil(Capture.outline(rect.offsetBy(dx: -50, dy: 0), in: window, width: 200, height: 160))
        XCTAssertNil(Capture.requestedRect(["x": 0, "y": 0, "width": -1, "height": 2]))
        XCTAssertNil(Capture.requestedRect(["x": 0, "y": 0, "width": 2, "height": 2, "unexpected": true]))
    }
}
