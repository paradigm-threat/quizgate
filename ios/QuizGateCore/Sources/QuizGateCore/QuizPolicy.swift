import Foundation

public struct Pack: Decodable, Identifiable {
    public let id: String
    public let title: String
    public let difficultyRank: Int?
}

public struct Catalog: Decodable {
    public let packs: [Pack]
}

public struct AskList: Decodable {
    public let asks: [Ask]
}

public struct Ask: Decodable, Identifiable {
    private let configID: String
    private let questionID: String
    public let level: Int
    public let format: String
    public let spoken: String
    public let symbolic: String
    public let correct: String
    public let choices: [String]
    public let promptMedia: String?
    public let choiceMedia: [String]?

    public var media: [String] { [promptMedia].compactMap { $0 } + (choiceMedia ?? []) }

    public func media(for choice: String) -> String? {
        guard let choiceMedia, choiceMedia.count == choices.count,
              let index = choices.firstIndex(of: choice) else { return nil }
        return choiceMedia[index]
    }

    public var id: String { configID }
    public var questionKey: String { questionID }

    enum CodingKeys: String, CodingKey {
        case configID = "config_id", questionID = "question_id"
        case level, format, spoken, symbolic = "display_symbolic", correct = "correct_choice", choices
        case promptMedia = "prompt_media", choiceMedia = "choice_media"
    }

    public var isTextPlayable: Bool {
        let tokens = [spoken, symbolic, correct] + choices
        return !correct.isEmpty && !tokens.contains { $0.contains("{learner_name}") || $0.contains("{home_place}") }
            && (!choices.isEmpty || format == "equation" || format == "digit")
    }
}

public struct Attempt: Equatable {
    public enum Result: Equatable { case ignored, wrong, consolation, correct }
    public private(set) var misses = 0
    public private(set) var disabled: Set<String> = []
    public private(set) var nextTry = Date.distantPast
    public private(set) var finished = false

    public init() {}

    public mutating func answer(_ answer: String, ask: Ask, now: Date) -> Result {
        guard !finished, now >= nextTry, !answer.isEmpty, !disabled.contains(answer) else { return .ignored }
        let matches = answer.trimmingCharacters(in: .whitespacesAndNewlines)
            .caseInsensitiveCompare(ask.correct) == .orderedSame
        if matches {
            finished = true
            return .correct
        }
        misses += 1
        if !ask.choices.isEmpty { disabled.insert(answer) }
        nextTry = now.addingTimeInterval(1.6)
        if misses >= 3 {
            finished = true
            return .consolation
        }
        return .wrong
    }
}

public enum QuizPolicy {
    public static let earnCap = 120

    public static func minutesEarned(seconds: TimeInterval, alreadyEarned: Int) -> Int {
        let earned = seconds < 3 ? 5 : seconds <= 10 ? 2 : 1
        return max(0, min(earned, earnCap - alreadyEarned))
    }

    public static func canOfferEarn(until due: Date, now: Date) -> Bool {
        let seconds = due.timeIntervalSince(now)
        return seconds > 0 && seconds < Double(earnCap * 60)
    }

    public static func isQuiet(_ date: Date, calendar: Calendar = .current) -> Bool {
        let hour = calendar.component(.hour, from: date)
        return hour >= 20 || hour < 7
    }

    public static func nextDue(after now: Date, intervalMinutes: Int, bonus: Int = 0, calendar: Calendar = .current) -> Date {
        let minutes = min(50, max(30, intervalMinutes)) + max(0, bonus)
        let candidate = now.addingTimeInterval(Double(minutes) * 60)
        guard !isQuiet(candidate, calendar: calendar) else {
            return calendar.nextDate(after: candidate, matching: DateComponents(hour: 7, minute: 0, second: 0),
                                     matchingPolicy: .nextTime) ?? candidate
        }
        return candidate
    }

    public static func statsDay(for date: Date, calendar: Calendar = .current) -> Date {
        let day = calendar.startOfDay(for: date)
        let barrier = calendar.date(bySettingHour: 5, minute: 0, second: 0, of: date) ?? day
        return date < barrier ? calendar.date(byAdding: .day, value: -1, to: day) ?? day : day
    }
}
