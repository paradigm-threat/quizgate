# QuizGate on iPad

Run the standalone policy tests from the repo root with `swift test --package-path ios/QuizGateCore --scratch-path build/swift-core`. Select the **QuizGate** scheme and an iPad in Xcode to run, or invoke `xcodebuild test` with the project at `ios/QuizGateStub/QuizGateStub.xcodeproj`. The app loads the existing curriculum folder. SwiftUI exposes the test lock through Parents on Simulator. Answer one question correctly to release it. The simulator’s cover only affects QuizGate.

The `project.yml` describes the app, extensions, and UI tests. Regenerate the checked-in Xcode project using `xcodegen generate --spec ios/QuizGateStub/project.yml` after changing target settings. To run GitLab iPad CI manually, use the `QUIZGATE_IOS_CI=1` pipeline variable and a project with an eligible macOS hosted runner.

## Screen Time pilot

The separate ScreenTime configuration is for a supervised test by the developer on an authorized spare iPad. Select your development team and provision the app, Device Activity monitor, shield configuration, and shield action with Family Controls and the `group.net.clevertree.quizgate` App Group. The app has a guardian-authorized selection flow in Parents. It schedules Device Activity, the monitor shields the selected categories or apps, and the app clears its own named store on a correct answer or authenticated recovery. The pilot's monitoring window expires after one hour during the next system callback. Record the actual delay and verify the recovery path before selecting broad categories. Apple authorization status and shields must be verified on hardware.

On iPadOS 26.5 and later, build the two shield extensions with `QUIZGATE_SHIELD_OPEN` in `SWIFT_ACTIVE_COMPILATION_CONDITIONS` using an SDK that exposes `ShieldActionResponse.openParentalControlsApp`. Earlier systems use the shield's instruction to return Home and open QuizGate. The signed device pilot also needs a guardian account and selected device activities. Recovery uses the device owner's authentication in this pilot. Use guardian-managed recovery before a family rollout.

[Apple Family Controls entitlement](https://developer.apple.com/documentation/familycontrols/requesting-the-family-controls-entitlement) · [Shield-to-app action](https://developer.apple.com/documentation/managedsettings/shieldactionresponse/openparentalcontrolsapp)
