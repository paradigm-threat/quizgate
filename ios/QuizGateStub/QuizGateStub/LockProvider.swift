import DeviceActivity
import FamilyControls
import Foundation
import ManagedSettings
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
    private let defaults = UserDefaults(suiteName: ScreenTimePolicy.group)
    private let center = DeviceActivityCenter()
    var selection = FamilyActivitySelection()

    init() {
        if let data = defaults?.data(forKey: ScreenTimePolicy.selectionKey),
           let saved = try? JSONDecoder().decode(FamilyActivitySelection.self, from: data) {
            selection = saved
        }
    }

    var due: Date? { defaults?.object(forKey: ScreenTimePolicy.dueKey) as? Date }
    func shouldPresent(at time: Date) -> Bool {
        AuthorizationCenter.shared.authorizationStatus == .approved
            && defaults?.bool(forKey: ScreenTimePolicy.pendingKey) == true
    }

    func authorize() async throws {
        try await AuthorizationCenter.shared.requestAuthorization(for: .child)
    }

    func arm(for time: Date) throws {
        guard AuthorizationCenter.shared.authorizationStatus == .approved else { throw SetupError.guardianApproval }
        guard !selection.applicationTokens.isEmpty || !selection.categoryTokens.isEmpty || !selection.webDomainTokens.isEmpty else {
            throw SetupError.emptySelection
        }
        guard let defaults else { throw SetupError.sharedStorage }
        let calendar = Calendar.current
        let fields: Set<Calendar.Component> = [.year, .month, .day, .hour, .minute, .second]
        let schedule = DeviceActivitySchedule(
            intervalStart: calendar.dateComponents(fields, from: time),
            intervalEnd: calendar.dateComponents(fields, from: time.addingTimeInterval(60 * 60)),
            repeats: false
        )
        let encoded = try JSONEncoder().encode(selection)
        defaults.set(encoded, forKey: ScreenTimePolicy.selectionKey)
        defaults.set(time, forKey: ScreenTimePolicy.dueKey)
        do {
            try center.startMonitoring(ScreenTimePolicy.activity, during: schedule)
        } catch {
            defaults.removeObject(forKey: ScreenTimePolicy.dueKey)
            throw error
        }
    }

    func clear() {
        defaults?.removeObject(forKey: ScreenTimePolicy.dueKey)
        defaults?.removeObject(forKey: ScreenTimePolicy.pendingKey)
        center.stopMonitoring([ScreenTimePolicy.activity])
        ManagedSettingsStore(named: ScreenTimePolicy.store).clearAllSettings()
    }

    enum SetupError: LocalizedError {
        case guardianApproval, emptySelection, sharedStorage

        var errorDescription: String? {
            switch self {
            case .guardianApproval: return "Approve Family Controls before scheduling a quiz."
            case .emptySelection: return "Choose at least one app, category, or website."
            case .sharedStorage: return "The Screen Time app group is unavailable."
            }
        }
    }
}
