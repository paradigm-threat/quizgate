import DeviceActivity
import FamilyControls
import Foundation
import ManagedSettings

final class QuizGateMonitor: DeviceActivityMonitor {
    override func intervalDidStart(for activity: DeviceActivityName) {
        super.intervalDidStart(for: activity)
        let now = Date()
        let hour = Calendar.current.component(.hour, from: now)
        guard activity == ScreenTimePolicy.activity, hour >= 7 && hour < 20,
              AuthorizationCenter.shared.authorizationStatus == .approved,
              let defaults = UserDefaults(suiteName: ScreenTimePolicy.group),
              let due = defaults.object(forKey: ScreenTimePolicy.dueKey) as? Date,
              now >= due, now.timeIntervalSince(due) < 3600,
              let data = defaults.data(forKey: ScreenTimePolicy.selectionKey),
              let selection = try? JSONDecoder().decode(FamilyActivitySelection.self, from: data)
        else { return }

        let settings = ManagedSettingsStore(named: ScreenTimePolicy.store)
        defaults.set(true, forKey: ScreenTimePolicy.pendingKey)
        settings.shield.applications = selection.applicationTokens
        settings.shield.applicationCategories = selection.categoryTokens.isEmpty ? nil : .specific(selection.categoryTokens)
        settings.shield.webDomains = selection.webDomainTokens
        settings.shield.webDomainCategories = selection.categoryTokens.isEmpty ? nil : .specific(selection.categoryTokens)
    }

    override func intervalDidEnd(for activity: DeviceActivityName) {
        super.intervalDidEnd(for: activity)
        guard activity == ScreenTimePolicy.activity,
              let defaults = UserDefaults(suiteName: ScreenTimePolicy.group),
              let due = defaults.object(forKey: ScreenTimePolicy.dueKey) as? Date,
              Date().timeIntervalSince(due) >= 3600
        else { return }
        ManagedSettingsStore(named: ScreenTimePolicy.store).clearAllSettings()
        defaults.removeObject(forKey: ScreenTimePolicy.pendingKey)
        defaults.removeObject(forKey: ScreenTimePolicy.dueKey)
    }
}
