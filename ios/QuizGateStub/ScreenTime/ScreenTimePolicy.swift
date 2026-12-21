import DeviceActivity
import ManagedSettings

/// Shared names and state used by the app and the Device Activity extension.
enum ScreenTimePolicy {
    static let group = "group.net.clevertree.quizgate"
    static let activity = DeviceActivityName("quizgate.question.due")
    static let store = ManagedSettingsStore.Name("quizgate.challenge")
    static let selectionKey = "shieldSelection"
    static let dueKey = "shieldDue"
    static let pendingKey = "shieldPending"
}
