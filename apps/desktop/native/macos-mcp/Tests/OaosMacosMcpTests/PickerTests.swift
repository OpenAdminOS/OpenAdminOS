import XCTest
@testable import OaosMacosMcp

final class PickerTests: XCTestCase {
    @MainActor
    func testPickerTimeoutValidation() throws {
        XCTAssertEqual(try Picker.timeout([:]), 15_000)
        XCTAssertEqual(try Picker.timeout(["timeoutMs": 500]), 500)
        XCTAssertThrowsError(try Picker.timeout(["timeoutMs": -1]))
        XCTAssertThrowsError(try Picker.timeout(["timeoutMs": 150_000]))
    }
}
