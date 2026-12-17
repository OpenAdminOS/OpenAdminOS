import XCTest
@testable import OaosMacosMcp

final class ElementInspectorTests: XCTestCase {
    func testInspectionToolsAreReadOnlyAndPickerIsPrivate() throws {
        let tools = try XCTUnwrap(Catalog.list["tools"] as? [JSON])
        XCTAssertFalse(tools.contains { $0["name"] as? String == "oaos/pick" })
        XCTAssertThrowsError(try Catalog.validate("oaos/pick", [:]))
        for name in ["desktop_element_at_point", "desktop_get_selection"] {
            let tool = try XCTUnwrap(tools.first { $0["name"] as? String == name })
            XCTAssertEqual((tool["annotations"] as? JSON)?["readOnlyHint"] as? Bool, true)
        }
    }

    func testInspectionArguments() throws {
        XCTAssertNoThrow(try Catalog.validate("desktop_element_at_point", ["x": -675.25, "y": 0]))
        XCTAssertThrowsError(try Catalog.validate("desktop_element_at_point", ["x": true, "y": 0]))
        XCTAssertThrowsError(try Catalog.validate("desktop_element_at_point", ["x": 1]))
        XCTAssertNoThrow(try Catalog.validate("desktop_get_selection", nil))
    }
}
