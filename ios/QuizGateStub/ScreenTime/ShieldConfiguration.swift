import ManagedSettings
import ManagedSettingsUI
import UIKit

final class QuizGateShieldConfiguration: ShieldConfigurationDataSource {
    override func configuration(shielding application: Application) -> ShieldConfiguration { shield }
    override func configuration(shielding application: Application, in category: ActivityCategory) -> ShieldConfiguration { shield }
    override func configuration(shielding webDomain: WebDomain) -> ShieldConfiguration { shield }
    override func configuration(shielding webDomain: WebDomain, in category: ActivityCategory) -> ShieldConfiguration { shield }

    private var shield: ShieldConfiguration {
        #if QUIZGATE_SHIELD_OPEN
        let handoff = if #available(iOS 26.5, *) { true } else { false }
        #else
        let handoff = false
        #endif
        return ShieldConfiguration(
            backgroundBlurStyle: .systemMaterial,
            title: .init(text: "Time for a question", color: .label),
            subtitle: .init(text: handoff ? "Answer a question in QuizGate to continue." : "Return to Home, then open QuizGate to answer a question.", color: .secondaryLabel),
            primaryButtonLabel: .init(text: handoff ? "Open QuizGate" : "Return to Home", color: .white),
            primaryButtonBackgroundColor: .systemBlue
        )
    }
}
