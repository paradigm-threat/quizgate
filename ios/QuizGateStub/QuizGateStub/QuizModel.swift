import AVFoundation
import FamilyControls
import Foundation
import QuizGateCore
import SwiftUI
import UIKit
import UserNotifications

@MainActor
final class QuizModel: ObservableObject {
    enum Mode { case practice, gate }

    struct Stats: Codable {
        var day: Date
        var right = 0
        var wrong = 0
        var skipped = 0
    }

    @Published private(set) var catalog: [Pack] = []
    @Published private(set) var ask: Ask?
    @Published private(set) var choices: [String] = []
    @Published private(set) var attempt = Attempt()
    @Published private(set) var mode: Mode = .practice
    @Published private(set) var stats: Stats
    @Published private(set) var earned = 0
    @Published private(set) var due: Date?
    @Published private(set) var feedback: String?
    @Published private(set) var didUnlock = false
    @Published private(set) var canEarn = false
    @Published var errorMessage: String?
    @Published var packID: String {
        didSet {
            defaults.set(packID, forKey: "quizgatePack")
            loadAsks()
        }
    }

    private let defaults: UserDefaults
    private let provider: any LockProvider
    private var deck: [Ask] = []
    private var images: [String: UIImage] = [:]
    private let speaker = AVSpeechSynthesizer()
    private(set) var canSchedule = false
    var canPractice: Bool { !deck.isEmpty }
    private var visited: [Ask] = []
    private var skipped: Set<String> = []
    private var start = Date()
    private var awardSeconds = 0.0
    private var answerAwarded = false
    private var rapid = false

    var lockLabel: String { provider.label }
    var screenTime: ScreenTimeLock? { provider as? ScreenTimeLock }

    init() {
        #if DEBUG
        let uiTest = ProcessInfo.processInfo.arguments.contains("--ui-test")
        #else
        let uiTest = false
        #endif
        if uiTest {
            let test = UserDefaults(suiteName: "QuizGateUITest")!
            test.removePersistentDomain(forName: "QuizGateUITest")
            defaults = test
        } else {
            defaults = .standard
        }
        #if targetEnvironment(simulator)
        provider = SimulatedLock(defaults: defaults)
        #else
        if Bundle.main.object(forInfoDictionaryKey: "QuizGateScreenTimeEnabled") as? String == "YES",
           Bundle.main.builtInPlugInsURL.map({ FileManager.default.fileExists(atPath: $0.appendingPathComponent("QuizGateMonitor.appex").path) }) == true {
            provider = ScreenTimeLock()
        } else {
            provider = SimulatedLock(defaults: defaults)
        }
        #endif
        #if DEBUG
        let uiTestPack = uiTest && ProcessInfo.processInfo.arguments.contains("--test-first-touch") ? "first-touch" : nil
        #else
        let uiTestPack: String? = nil
        #endif
        packID = uiTestPack ?? defaults.string(forKey: "quizgatePack") ?? "basic-math"
        let day = QuizPolicy.statsDay(for: Date())
        let previous = defaults.data(forKey: "quizgateStats").flatMap { try? JSONDecoder().decode(Stats.self, from: $0) }
        stats = previous?.day == day ? previous ?? Stats(day: day) : Stats(day: day)
        due = provider.due
        do {
            catalog = try decode(Catalog.self, path: "catalog.json").packs.sorted {
                ($0.difficultyRank ?? Int.max, $0.title) < ($1.difficultyRank ?? Int.max, $1.title)
            }
        } catch {
            errorMessage = "Could not load the quiz catalog."
        }
        loadAsks()
        if uiTest && ProcessInfo.processInfo.arguments.contains("--test-gate") {
            try? provider.arm(for: Date())
        }
        refresh()
    }

    private func decode<T: Decodable>(_ type: T.Type, path: String) throws -> T {
        guard let root = Bundle.main.resourceURL?.appendingPathComponent("curricula") else {
            throw CocoaError(.fileNoSuchFile)
        }
        return try JSONDecoder().decode(T.self, from: Data(contentsOf: root.appendingPathComponent(path)))
    }

    private func loadAsks() {
        images = [:]
        deck = []
        canSchedule = false
        do {
            let all = try decode(AskList.self, path: "\(packID)/asks.json").asks
            for ref in Set(all.flatMap(\.media)) { images[ref] = loadImage(ref) }
            let playable = all.filter { ask in
                ask.isTextPlayable &&
                    (ask.choiceMedia == nil || ask.choiceMedia?.count == ask.choices.count) &&
                    ask.media.allSatisfy { images[$0] != nil }
            }
            let levels = Set(Set(playable.map(\.level)).sorted().prefix(2))
            deck = playable.filter { levels.contains($0.level) }
            // Keep picture packs in practice until their unlock interaction is reviewed.
            canSchedule = !deck.isEmpty && all.allSatisfy { $0.media.isEmpty }
            if deck.isEmpty { errorMessage = "No playable questions were found in this pack." }
        } catch {
            errorMessage = "Could not load this quiz pack."
        }
        if !canSchedule && provider.due != nil {
            clearSchedule()
        }
    }

    private func loadImage(_ reference: String) -> UIImage? {
        var filename: String
        if reference.hasPrefix("media:") {
            filename = String(reference.dropFirst(6))
            if filename.hasSuffix(".svg") { filename = String(filename.dropLast(4)) + ".webp" }
        } else {
            let name = reference.hasPrefix("drawable:") ? String(reference.dropFirst(9)) : reference
            guard packID == "first-touch", name.hasPrefix("ft_") else { return nil }
            filename = name + ".png"
        }
        guard !filename.contains("/"), !filename.contains("\\"), !filename.contains(".."),
              let url = Bundle.main.resourceURL?.appendingPathComponent("curricula/\(packID)/media/\(filename)")
        else { return nil }
        return UIImage(contentsOfFile: url.path)
    }

    func image(for reference: String) -> UIImage? { images[reference] }

    func speakPrompt() {
        guard let ask else { return }
        speaker.stopSpeaking(at: .immediate)
        let utterance = AVSpeechUtterance(string: ask.spoken)
        utterance.voice = AVSpeechSynthesisVoice(language: "en")
        speaker.speak(utterance)
    }

    func refresh(now: Date = Date()) {
        resetStatsIfNeeded()
        due = provider.due
        guard provider.shouldPresent(at: now), !QuizPolicy.isQuiet(now) || isUITest else { return }
        if ask == nil || mode != .gate { begin(.gate) }
    }

    private var isUITest: Bool {
        #if DEBUG
        ProcessInfo.processInfo.arguments.contains("--ui-test")
        #else
        false
        #endif
    }

    func arm() {
        guard canSchedule else { return }
        do {
            let time = QuizPolicy.nextDue(after: Date(), intervalMinutes: Int.random(in: 30...50), bonus: defaults.integer(forKey: "minuteJar"))
            try provider.arm(for: time)
            defaults.removeObject(forKey: "minuteJar")
            due = provider.due
        } catch { errorMessage = error.localizedDescription }
    }

    func simulateNow() {
        guard provider is SimulatedLock, canSchedule else { return }
        do {
            try provider.arm(for: Date())
            due = provider.due
            begin(.gate)
        } catch { errorMessage = error.localizedDescription }
    }

    func clearSchedule() {
        provider.clear()
        due = nil
        if mode == .gate { endPractice() }
    }

    func begin(_ mode: Mode) {
        if mode == .gate && !canSchedule {
            clearSchedule()
            return
        }
        guard canPractice else { return }
        self.mode = mode
        visited = []
        skipped = []
        earned = 0
        rapid = false
        didUnlock = false
        showNext()
    }

    func endPractice() {
        speaker.stopSpeaking(at: .immediate)
        ask = nil
        feedback = nil
        canEarn = false
        didUnlock = false
    }

    func showNext() {
        guard !deck.isEmpty else { return }
        let candidates = deck.filter { candidate in !visited.suffix(6).contains { $0.questionKey == candidate.questionKey } }
        let fixture = packID == "first-touch" ? deck.first { $0.promptMedia != nil } : deck.first
        let next = isUITest ? fixture : (candidates.isEmpty ? deck : candidates).randomElement()
        guard let next else { return }
        visited.append(next)
        if visited.count > 24 { visited.removeFirst() }
        show(next)
    }

    func back() {
        guard visited.count > 1, !attempt.finished else { return }
        visited.removeLast()
        if let last = visited.last { show(last) }
    }

    func skip() {
        guard let ask else { return }
        if !attempt.finished && skipped.insert(ask.questionKey).inserted {
            resetStatsIfNeeded()
            stats.skipped += 1
            saveStats()
        }
        showNext()
    }

    private func show(_ ask: Ask) {
        self.ask = ask
        choices = isUITest ? ask.choices : ask.choices.shuffled()
        attempt = Attempt()
        feedback = nil
        answerAwarded = false
        canEarn = false
        didUnlock = false
        start = Date()
        speaker.stopSpeaking(at: .immediate)
        if !ask.media.isEmpty && !isUITest && !UIAccessibility.isVoiceOverRunning { speakPrompt() }
    }

    func answer(_ value: String) {
        guard let ask else { return }
        let now = Date()
        let result = attempt.answer(value, ask: ask, now: now)
        guard result != .ignored else { return }
        resetStatsIfNeeded()
        switch result {
        case .ignored: return
        case .wrong:
            stats.wrong += 1
            feedback = "Try again"
        case .consolation:
            stats.wrong += 1
            feedback = "Good effort. Let’s try another question."
        case .correct:
            stats.right += 1
            feedback = "Correct!"
            if mode == .gate { unlock() }
            else {
                awardSeconds = max(0, now.timeIntervalSince(start))
                canEarn = due.map { QuizPolicy.canOfferEarn(until: $0, now: now) } == true && earned < QuizPolicy.earnCap
                if rapid && canEarn { award() }
            }
        }
        saveStats()
    }

    private func unlock() {
        provider.clear()
        due = nil
        didUnlock = true
        arm()
    }

    func earnMore() {
        guard canEarn else { return }
        rapid = true
        award()
        showNext()
    }

    private func award() {
        guard !answerAwarded else { return }
        answerAwarded = true
        let minutes = QuizPolicy.minutesEarned(seconds: awardSeconds, alreadyEarned: earned)
        earned += minutes
        if let planned = provider.due, provider is SimulatedLock {
            // This turn's reward extends the existing schedule rather than starting a new one.
            try? provider.arm(for: planned.addingTimeInterval(Double(minutes) * 60))
            due = provider.due
        } else {
            defaults.set(defaults.integer(forKey: "minuteJar") + minutes, forKey: "minuteJar")
        }
    }

    func requestReminderPermission() async {
        _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
    }

    private func resetStatsIfNeeded() {
        let day = QuizPolicy.statsDay(for: Date())
        if stats.day != day { stats = Stats(day: day); saveStats() }
    }

    private func saveStats() {
        defaults.set(try? JSONEncoder().encode(stats), forKey: "quizgateStats")
    }
}
