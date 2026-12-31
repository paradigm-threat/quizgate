import Foundation
import XCTest
@testable import QuizGateCore

final class QuizPolicyTests: XCTestCase {
    func testAnswerLockAndConsolation() throws {
        let ask = try JSONDecoder().decode(Ask.self, from: Data("""
            {"config_id":"one","question_id":"math","level":0,"format":"choice","spoken":"What is two plus two?",
             "display_symbolic":"2 + 2 = _","correct_choice":"4","choices":["1","2","3","4"]}
            """.utf8))
        let now = Date()
        var attempt = Attempt()
        XCTAssertEqual(attempt.answer("1", ask: ask, now: now), .wrong)
        XCTAssertEqual(attempt.answer("4", ask: ask, now: now.addingTimeInterval(1.59)), .ignored)
        XCTAssertEqual(attempt.answer("1", ask: ask, now: now.addingTimeInterval(1.6)), .ignored)
        XCTAssertEqual(attempt.answer("2", ask: ask, now: now.addingTimeInterval(2)), .wrong)
        XCTAssertEqual(attempt.answer("3", ask: ask, now: now.addingTimeInterval(4)), .consolation)
        XCTAssertEqual(attempt.answer("4", ask: ask, now: now.addingTimeInterval(6)), .ignored)
        var fresh = Attempt()
        XCTAssertEqual(fresh.answer("4", ask: ask, now: now), .correct)
        XCTAssertEqual(fresh.answer("4", ask: ask, now: now), .ignored)
    }

    func testEarnBandsAndSessionCap() {
        XCTAssertEqual(QuizPolicy.minutesEarned(seconds: 2.99, alreadyEarned: 0), 5)
        XCTAssertEqual(QuizPolicy.minutesEarned(seconds: 3, alreadyEarned: 0), 2)
        XCTAssertEqual(QuizPolicy.minutesEarned(seconds: 10, alreadyEarned: 0), 2)
        XCTAssertEqual(QuizPolicy.minutesEarned(seconds: 10.01, alreadyEarned: 0), 1)
        XCTAssertEqual(QuizPolicy.minutesEarned(seconds: 0, alreadyEarned: 119), 1)
        XCTAssertEqual(QuizPolicy.minutesEarned(seconds: 0, alreadyEarned: 120), 0)
    }

    func testShieldWindowRejectsStaleDuplicateAndQuietHoursCallbacks() throws {
        let calendar = Calendar.current
        let today = Date()
        let due = try XCTUnwrap(calendar.date(bySettingHour: 12, minute: 0, second: 0, of: today))
        var window = ShieldWindow(id: "current", due: due)
        XCTAssertFalse(window.canStart(callback: "replaced", at: due, calendar: calendar))
        XCTAssertFalse(window.canStart(callback: "current", at: due.addingTimeInterval(-1), calendar: calendar))
        XCTAssertTrue(window.canStart(callback: "current", at: due, calendar: calendar))
        window.pending = true
        XCTAssertFalse(window.canStart(callback: "current", at: due, calendar: calendar))
        XCTAssertFalse(window.canEnd(callback: "replaced", at: window.expires))
        XCTAssertFalse(window.canEnd(callback: "current", at: window.expires.addingTimeInterval(-1)))
        XCTAssertTrue(window.canEnd(callback: "current", at: window.expires))
        let night = try XCTUnwrap(calendar.date(bySettingHour: 20, minute: 0, second: 0, of: today))
        let quietWindow = ShieldWindow(id: "quiet", due: night)
        XCTAssertFalse(quietWindow.canStart(callback: "quiet", at: night, calendar: calendar))
    }

    func testScheduleCrossesQuietHoursAndUsesLocalStatsBoundary() throws {
        let calendar = Calendar.current
        let now = Date()
        let evening = try XCTUnwrap(calendar.date(bySettingHour: 19, minute: 40, second: 0, of: now))
        let morning = QuizPolicy.nextDue(after: evening, intervalMinutes: 40, calendar: calendar)
        XCTAssertEqual(calendar.component(.hour, from: morning), 7)
        XCTAssertEqual(calendar.component(.day, from: morning), calendar.component(.day, from: calendar.date(byAdding: .day, value: 1, to: evening)!))
        let day = calendar.startOfDay(for: morning)
        let barrier = try XCTUnwrap(calendar.date(bySettingHour: 5, minute: 0, second: 0, of: day))
        XCTAssertEqual(QuizPolicy.statsDay(for: barrier, calendar: calendar), day)
        XCTAssertEqual(QuizPolicy.statsDay(for: barrier.addingTimeInterval(-1), calendar: calendar),
                       calendar.date(byAdding: .day, value: -1, to: day))
    }
}
