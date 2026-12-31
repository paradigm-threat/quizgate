import DeviceActivity
import FamilyControls
import Foundation
import ManagedSettings
import QuizGateCore
import UserNotifications

@MainActor
protocol LockProvider {
    var label: String { get }
    var due: Date? { get }
    func shouldPresent(at time: Date) -> Bool
    func arm(for time: Date) throws
    func clear()
}

@MainActor
final class SimulatedLock: LockProvider {
    let label = "Simulated lock"
    private let defaults: UserDefaults
    private let key = "simulatedLockDue"

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    var due: Date? { defaults.object(forKey: key) as? Date }
    func shouldPresent(at time: Date) -> Bool { due.map { time >= $0 } ?? false }

    func arm(for time: Date) {
        defaults.set(time, forKey: key)
        let notification = UNMutableNotificationContent()
        notification.title = "QuizGate"
        notification.body = "Open QuizGate for your question."
        let timer = UNTimeIntervalNotificationTrigger(timeInterval: max(1, time.timeIntervalSinceNow), repeats: false)
        UNUserNotificationCenter.current().add(.init(identifier: key, content: notification, trigger: timer))
    }

    func clear() {
        defaults.removeObject(forKey: key)
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [key])
    }
}

@MainActor
final class ScreenTimeLock: LockProvider {
    let label = "Screen Time"
    private let center = DeviceActivityCenter()
    var selection = FamilyActivitySelection()

    init() {
        if let saved = try? ScreenTimePolicy.withStorage({ try $0.read() }),
           let decoded = try? JSONDecoder().decode(FamilyActivitySelection.self, from: saved.selection) {
            selection = decoded
        }
    }

    var due: Date? {
        (try? ScreenTimePolicy.withStorage { try $0.read() })?.window.due
    }

    func shouldPresent(at time: Date) -> Bool {
        let approved = AuthorizationCenter.shared.authorizationStatus == .approved
        var cancelled: DeviceActivityName?
        let pending = (try? ScreenTimePolicy.withStorage { storage in
            guard let current = try storage.read() else { return false }
            if !approved || time >= current.window.expires {
                cancelled = current.activity
                try storage.clear()
                return false
            }
            return current.window.pending
        }) ?? false
        if let cancelled { center.stopMonitoring([cancelled]) }
        return pending
    }

    func authorize() async throws {
        try await AuthorizationCenter.shared.requestAuthorization(for: .child)
    }

    func arm(for time: Date) throws {
        guard AuthorizationCenter.shared.authorizationStatus == .approved else { throw SetupError.guardianApproval }
        guard !selection.applicationTokens.isEmpty || !selection.categoryTokens.isEmpty || !selection.webDomainTokens.isEmpty else {
            throw SetupError.emptySelection
        }
        let earliest = Date().addingTimeInterval(5)
        let start = Date(timeIntervalSince1970: ceil(max(earliest, time).timeIntervalSince1970))
        let window = ShieldWindow(id: "quizgate.question." + UUID().uuidString, due: start)
        let replacement = ScreenTimePolicy.Schedule(window: window, selection: try JSONEncoder().encode(selection))
        let calendar = Calendar.current
        let fields: Set<Calendar.Component> = [.year, .month, .day, .hour, .minute, .second]
        let schedule = DeviceActivitySchedule(
            intervalStart: calendar.dateComponents(fields, from: start),
            intervalEnd: calendar.dateComponents(fields, from: window.expires),
            repeats: false
        )
        var registered = false
        do {
            let prior = try ScreenTimePolicy.withStorage { storage in
                let current = try storage.read()
                try center.startMonitoring(replacement.activity, during: schedule)
                registered = true
                try storage.write(replacement)
                ManagedSettingsStore(named: ScreenTimePolicy.store).clearAllSettings()
                return current?.activity
            }
            if let prior { center.stopMonitoring([prior]) }
        } catch {
            if registered { center.stopMonitoring([replacement.activity]) }
            throw error
        }
    }

    func clear() {
        var cancelled: DeviceActivityName?
        do {
            try ScreenTimePolicy.withStorage { storage in
                cancelled = (try? storage.read())?.activity
                try storage.clear()
            }
        } catch {
            // Still release our own shields if the app group is unavailable.
            ManagedSettingsStore(named: ScreenTimePolicy.store).clearAllSettings()
        }
        if let cancelled { center.stopMonitoring([cancelled]) }
    }

    enum SetupError: LocalizedError {
        case guardianApproval, emptySelection

        var errorDescription: String? {
            switch self {
            case .guardianApproval: return "Approve Family Controls before scheduling a quiz."
            case .emptySelection: return "Choose at least one app, category, or website."
            }
        }
    }
}
