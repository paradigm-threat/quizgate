import DeviceActivity
import FamilyControls
import Foundation
import ManagedSettings

final class QuizGateMonitor: DeviceActivityMonitor {
    override func intervalDidStart(for activity: DeviceActivityName) {
        super.intervalDidStart(for: activity)
        try? ScreenTimePolicy.withStorage { storage in
            guard var schedule = try storage.read(),
                  schedule.window.canStart(callback: activity.rawValue, at: Date()),
                  AuthorizationCenter.shared.authorizationStatus == .approved
            else { return }

            let selection = try JSONDecoder().decode(FamilyActivitySelection.self, from: schedule.selection)
            schedule.window.pending = true
            try storage.write(schedule)
            let settings = ManagedSettingsStore(named: ScreenTimePolicy.store)
            settings.shield.applications = selection.applicationTokens
            settings.shield.applicationCategories = selection.categoryTokens.isEmpty ? nil : .specific(selection.categoryTokens)
            settings.shield.webDomains = selection.webDomainTokens
            settings.shield.webDomainCategories = selection.categoryTokens.isEmpty ? nil : .specific(selection.categoryTokens)
        }
    }

    override func intervalDidEnd(for activity: DeviceActivityName) {
        super.intervalDidEnd(for: activity)
        try? ScreenTimePolicy.withStorage { storage in
            guard let schedule = try storage.read(),
                  schedule.window.canEnd(callback: activity.rawValue, at: Date())
            else { return }
            try storage.clear()
        }
    }
}
