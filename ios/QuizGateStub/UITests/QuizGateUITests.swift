import XCTest

final class QuizGateUITests: XCTestCase {
    func testWrongAnswerThenCorrectAnswerReleasesSimulatedLock() {
        let app = XCUIApplication()
        app.launchArguments = ["--ui-test", "--test-gate"]
        app.launch()
        let state = app.staticTexts["quizgate.lockState"]
        XCTAssertTrue(state.waitForExistence(timeout: 8))
        XCTAssertEqual(state.label, "Question to unlock")
        XCTAssertTrue(app.staticTexts["quizgate.question"].exists)

        let wrong = app.buttons["quizgate.answer.1"]
        let correct = app.buttons["quizgate.answer.2"]
        XCTAssertTrue(wrong.isEnabled)
        wrong.tap()
        XCTAssertTrue(app.staticTexts["Try again"].exists)
        XCTAssertFalse(wrong.isEnabled)
        let accessible = XCTNSPredicateExpectation(predicate: NSPredicate(format: "enabled == true"), object: correct)
        XCTAssertEqual(XCTWaiter.wait(for: [accessible], timeout: 5), .completed)
        XCTAssertFalse(wrong.isEnabled)
        correct.tap()

        XCTAssertTrue(app.buttons["quizgate.done"].waitForExistence(timeout: 5))
        XCTAssertEqual(state.label, "Unlocked")
        let screenshot = XCTAttachment(screenshot: app.screenshot())
        screenshot.name = "QuizGate unlocked on iPad"
        screenshot.lifetime = .keepAlways
        add(screenshot)
        app.buttons["quizgate.done"].tap()
        XCTAssertTrue(app.buttons["quizgate.practice"].exists)
    }
}
