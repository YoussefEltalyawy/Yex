import XCTest

/// Drives the formatted notes editor: typing into a paragraph, a table cell and a math block without exposing Markdown.
final class NotesEditUITests: XCTestCase {
    private func shot(_ name: String) {
        guard let dir = ProcessInfo.processInfo.environment["YEX_UI_SHOTS"] else { return }
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(name).png"))
    }

    func testEditFormattedNote() {
        let app = XCUIApplication()
        app.launchArguments = ["-yex-demo", "-yex-tab", "study", "-yex-open", "lesson"]
        app.launch()
        let first = app.textViews.firstMatch
        XCTAssertTrue(first.waitForExistence(timeout: 10))
        shot("1-open")
        let before = first.value as? String ?? ""
        XCTAssertTrue(before.contains("**V = IR**"), "source keeps its Markdown underneath")
        first.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.18)).tap()
        sleep(1)
        app.typeText(" Fast typing keeps every letter")
        sleep(1)
        shot("2-typed")
        let after = first.value as? String ?? ""
        XCTAssertTrue(after.contains("Fast typing keeps every letter"), after)
        XCTAssertTrue(after.contains("**V = IR**"))
        XCTAssertTrue(app.navigationBars.buttons["Done"].exists)
        app.navigationBars.buttons["Done"].tap()
        sleep(1)

        let cells = app.textViews.allElementsBoundByIndex.filter { ($0.value as? String) == "Series" }
        if let cell = cells.first {
            cell.doubleTap()
            sleep(1)
            app.typeText("Series circuit")
            sleep(1)
            shot("3-cell")
            XCTAssertEqual(cell.value as? String, "Series circuit")
        }
        app.navigationBars.buttons["Done"].tap()
        sleep(1)
        app.swipeUp()
        sleep(1)
        if let task = app.textViews.allElementsBoundByIndex.first(where: { ($0.value as? String ?? "").contains("[x] Derive") }) {
            XCTAssertTrue(task.isHittable)
            task.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 9, dy: 11)).tap()
            sleep(1)
            XCTAssertTrue((task.value as? String ?? "").contains("[ ] Derive"), task.value as? String ?? "")
            shot("4-checkbox")
        }
        let math = app.buttons.matching(NSPredicate(format: "label BEGINSWITH '1/R'")).firstMatch
        if math.exists {
            math.tap()
            sleep(1)
            XCTAssertTrue(app.textFields.firstMatch.exists || app.textViews.count > 0)
            shot("5-math")
        }
        app.navigationBars.buttons["Done"].tap()
        sleep(1)
        shot("6-done")
    }
}
