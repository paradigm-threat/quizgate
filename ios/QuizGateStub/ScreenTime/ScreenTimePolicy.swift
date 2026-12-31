import Darwin
import DeviceActivity
import Foundation
import ManagedSettings
import QuizGateCore

/// Coordinates the app and monitor through a single record in the app group.
enum ScreenTimePolicy {
    private static let group = "group.net.clevertree.quizgate"
    private static let legacyActivity = "quizgate.question.due"
    static let store = ManagedSettingsStore.Name("quizgate.challenge")

    struct Schedule: Codable {
        var window: ShieldWindow
        let selection: Data

        var activity: DeviceActivityName { .init(window.id) }
    }

    struct Storage {
        let url: URL

        func read() throws -> Schedule? {
            if FileManager.default.fileExists(atPath: url.path) {
                return try JSONDecoder().decode(Schedule?.self, from: Data(contentsOf: url))
            }
            let defaults = UserDefaults(suiteName: group)
            guard let due = defaults?.object(forKey: "shieldDue") as? Date,
                  let selection = defaults?.data(forKey: "shieldSelection")
            else { return nil }
            return Schedule(window: .init(id: legacyActivity, due: due,
                                          pending: defaults?.bool(forKey: "shieldPending") == true),
                            selection: selection)
        }

        func write(_ schedule: Schedule?) throws {
            try JSONEncoder().encode(schedule).write(to: url, options: .atomic)
        }

        func clear() throws {
            ManagedSettingsStore(named: store).clearAllSettings()
            try write(nil)
        }
    }

    static func withStorage<T>(_ body: (Storage) throws -> T) throws -> T {
        guard let directory = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) else {
            throw StorageError.unavailable
        }
        let lockPath = directory.appendingPathComponent("screen-time.lock").path
        let descriptor = open(lockPath, O_CREAT | O_RDWR | O_CLOEXEC, S_IRUSR | S_IWUSR)
        guard descriptor >= 0 else { throw StorageError.unavailable }
        defer { close(descriptor) }
        guard flock(descriptor, LOCK_EX) == 0 else { throw StorageError.unavailable }
        // Closing the descriptor releases the lock on success, error, and process exit.
        return try body(Storage(url: directory.appendingPathComponent("screen-time.json")))
    }

    enum StorageError: LocalizedError {
        case unavailable

        var errorDescription: String? { "The Screen Time app group is unavailable." }
    }
}
