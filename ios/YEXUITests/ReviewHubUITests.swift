import XCTest

final class ReviewHubUITests: XCTestCase {
    @MainActor
    func testReviewHubAndTaskNumbering() {
        let app = XCUIApplication()
        app.launchArguments = ["-demo"]
        app.launch()

        // 1. Open Study → Review hub
        let studyTab = app.tabBars.buttons["Study"]
        XCTAssertTrue(studyTab.waitForExistence(timeout: 8))
        studyTab.tap()

        let reviewCard = app.staticTexts["Review"].firstMatch
        XCTAssertTrue(reviewCard.waitForExistence(timeout: 5))
        reviewCard.tap()

        XCTAssertTrue(app.staticTexts["DUE TODAY"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["Next 7 days"].exists)

        // Expand first subject (Physics in demo seed) and tick its checkbox
        let physics = app.staticTexts["Physics"].firstMatch
        if physics.waitForExistence(timeout: 4) {
            physics.tap()
            sleep(1)
        }
        let notSelected = app.buttons["Not selected"].firstMatch
        if notSelected.waitForExistence(timeout: 3) {
            notSelected.tap()
            sleep(1)
            XCTAssertTrue(app.buttons["Save preset"].waitForExistence(timeout: 3))
        }
        saveShot(app, name: "review-hub")

        // 2. Open Plan → New task → Repeat: Daily → Numbering preview
        app.tabBars.buttons["Plan"].tap()
        let newTask = app.buttons["New task"].firstMatch
        if newTask.waitForExistence(timeout: 5) {
            newTask.tap()
            let titleField = app.textFields["What needs doing?"].firstMatch
            XCTAssertTrue(titleField.waitForExistence(timeout: 4))
            titleField.tap()
            titleField.typeText("Lecture 53")

            let repeatPicker = app.buttons["Repeat"].firstMatch
            if repeatPicker.waitForExistence(timeout: 3) {
                repeatPicker.tap()
                let daily = app.buttons["Daily"].firstMatch
                if daily.waitForExistence(timeout: 3) { daily.tap() }
            }
            let numbering = app.switches["Numbering"].firstMatch
            if numbering.waitForExistence(timeout: 4) {
                numbering.tap()
                XCTAssertTrue(app.staticTexts["Next: Lecture 54"].waitForExistence(timeout: 3))
                saveShot(app, name: "task-numbering")
            }
        }
    }

    private func saveShot(_ app: XCUIApplication, name: String) {
        let data = app.screenshot().pngRepresentation
        try? data.write(to: URL(fileURLWithPath: "/tmp/yex-150-\(name).png"))
    }
}
