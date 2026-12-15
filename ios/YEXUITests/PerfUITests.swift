import XCTest

/// Interaction latency with a large data set (`-yex-stress`). Prints PERFUI lines.
final class PerfUITests: XCTestCase {
    var app: XCUIApplication!

    func launch(_ args: [String]) {
        app = XCUIApplication()
        app.launchArguments = ["-yex-demo", "-yex-stress", "-yex-hitch"] + args
        app.launch()
    }
    func time(_ label: String, runs: Int = 6, _ action: () -> Void) {
        var samples: [Double] = []
        for _ in 0..<runs {
            let t = CFAbsoluteTimeGetCurrent()
            action()
            samples.append((CFAbsoluteTimeGetCurrent() - t) * 1000)
        }
        let sorted = samples.sorted()
        print(String(format: "PERFUI %@: median %.0f ms, max %.0f ms", label, sorted[sorted.count / 2], sorted.last!))
    }

    func testShowAnswer() {
        launch(["-yex-open", "mistakes"])
        let show = app.buttons["Show answer"].firstMatch
        XCTAssertTrue(show.waitForExistence(timeout: 30))
        time("show answer") {
            app.buttons["Show answer"].firstMatch.tap()
            XCTAssertTrue(app.buttons["Hide answer"].firstMatch.waitForExistence(timeout: 5))
            app.buttons["Hide answer"].firstMatch.tap()
            XCTAssertTrue(app.buttons["Show answer"].firstMatch.waitForExistence(timeout: 5))
        }
    }

    func testTabsAndNavigation() {
        launch([])
        XCTAssertTrue(app.tabBars.buttons["Study"].waitForExistence(timeout: 30))
        time("tab switch round") {
            for tab in ["Plan", "Study", "Stats", "More", "Home"] {
                app.tabBars.buttons[tab].tap()
                XCTAssertTrue(app.staticTexts[tab == "Home" ? "Today" : tab].firstMatch.waitForExistence(timeout: 5))
            }
        }
        app.tabBars.buttons["Study"].tap()
        time("open subject + back") {
            app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Physics'")).firstMatch.tap()
            XCTAssertTrue(app.staticTexts["Electric current"].waitForExistence(timeout: 5))
            app.navigationBars.buttons.firstMatch.tap()
            XCTAssertTrue(app.staticTexts["Study"].waitForExistence(timeout: 5))
        }
        time("stats range switch", runs: 3) {
            app.tabBars.buttons["Stats"].tap()
            for r in ["90 days", "7 days", "30 days"] {
                app.buttons[r].tap()
            }
            XCTAssertTrue(app.staticTexts["Focus time"].firstMatch.exists)
        }
        app.tabBars.buttons["Home"].tap()
        XCTAssertTrue(app.buttons["Mark done"].firstMatch.waitForExistence(timeout: 5))
    }
}
