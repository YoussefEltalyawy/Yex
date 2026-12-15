import XCTest

/// Taps every Stats range like a user would; the app must stay alive.
final class StatsRangeUITests: XCTestCase {
    func testEveryRangeKeepsAppAlive() {
        let app = XCUIApplication()
        app.launch()
        XCTAssertTrue(app.tabBars.buttons["Stats"].waitForExistence(timeout: 30))
        app.tabBars.buttons["Stats"].tap()
        for range in ["7 days", "Today", "90 days", "7 days", "30 days", "Today", "7 days"] {
            let b = app.buttons[range].firstMatch
            XCTAssertTrue(b.waitForExistence(timeout: 10), range)
            b.tap()
            sleep(2)
            XCTAssertEqual(app.state, .runningForeground, "crashed after \(range)")
        }
    }
}
