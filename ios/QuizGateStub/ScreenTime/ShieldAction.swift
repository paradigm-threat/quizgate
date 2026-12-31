import ManagedSettings

final class QuizGateShieldAction: ShieldActionDelegate {
    override func handle(action: ShieldAction, for application: ApplicationToken, completionHandler: @escaping (ShieldActionResponse) -> Void) {
        complete(action, using: completionHandler)
    }

    override func handle(action: ShieldAction, for webDomain: WebDomainToken, completionHandler: @escaping (ShieldActionResponse) -> Void) {
        complete(action, using: completionHandler)
    }

    override func handle(action: ShieldAction, for category: ActivityCategoryToken, completionHandler: @escaping (ShieldActionResponse) -> Void) {
        complete(action, using: completionHandler)
    }

    private func complete(_ action: ShieldAction, using completion: (ShieldActionResponse) -> Void) {
        #if QUIZGATE_SHIELD_OPEN
        if #available(iOS 26.5, *), action == .primaryButtonPressed {
            completion(.openParentalControlsApp)
            return
        }
        #endif
        completion(.close)
    }
}
