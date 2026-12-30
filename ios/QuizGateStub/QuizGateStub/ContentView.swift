import FamilyControls
import LocalAuthentication
import QuizGateCore
import SwiftUI

struct ContentView: View {
    @StateObject private var model = QuizModel()
    @Environment(\.scenePhase) private var scenePhase
    @State private var settings = false
    @State private var parentRecovery = false
    @State private var selection = FamilyActivitySelection()
    private let cadence = Timer.publish(every: 1, on: .main, in: .common).autoconnect()

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 24) {
                    if let ask = model.ask {
                        AskView(ask: ask, model: model) { requestParentAccess(recovery: true) }
                    } else {
                        home
                    }
                }
                .frame(maxWidth: 720)
                .padding(24)
                .frame(maxWidth: .infinity)
            }
            .navigationTitle(model.ask == nil ? "QuizGate" : "")
            .toolbar {
                if model.ask == nil {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button("Parents") { requestParentAccess(recovery: false) }
                    }
                }
            }
        }
        .sheet(isPresented: $settings) { parentSettings }
        .onChange(of: scenePhase) { phase in if phase == .active { model.refresh() } }
        .onReceive(cadence) { _ in if scenePhase == .active { model.refresh() } }
        .alert("QuizGate", isPresented: Binding(
            get: { model.errorMessage != nil },
            set: { if !$0 { model.errorMessage = nil } }
        )) {
            Button("OK", role: .cancel) { model.errorMessage = nil }
        } message: { Text(model.errorMessage ?? "") }
    }

    private var home: some View {
        VStack(alignment: .leading, spacing: 20) {
            Text("Today").font(.title2.bold()).accessibilityAddTraits(.isHeader)
            HStack(spacing: 20) {
                stat("Right", model.stats.right)
                stat("Wrong", model.stats.wrong)
                stat("Skipped", model.stats.skipped)
            }
            Divider()
            if let date = model.due {
                Text("Next quiz at \(date.formatted(date: .abbreviated, time: .shortened))")
            }
            Button("Practice") { model.begin(.practice) }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .disabled(!model.canPractice)
                .accessibilityIdentifier("quizgate.practice")
        }
    }

    private func stat(_ label: String, _ count: Int) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(count.formatted()).font(.title.bold()).monospacedDigit()
            Text(label).font(.subheadline)
        }
        .accessibilityElement(children: .combine)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func requestParentAccess(recovery: Bool) {
        #if targetEnvironment(simulator)
        parentRecovery = recovery
        settings = true
        #else
        let context = LAContext()
        Task { @MainActor in
            do {
                guard try await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Manage QuizGate settings") else { return }
                parentRecovery = recovery
                settings = true
            } catch {
                model.errorMessage = "Device authentication is required to open Parents."
            }
        }
        #endif
    }

    private var parentSettings: some View {
        NavigationStack {
            Form {
                if parentRecovery {
                    Section("Active quiz") {
                        Button("Clear active quiz", role: .destructive) {
                            model.clearSchedule()
                            settings = false
                        }
                    }
                } else {
                    Section("Setup") {
                        Picker("Curriculum", selection: $model.packID) {
                            ForEach(model.catalog) { pack in Text(pack.title).tag(pack.id) }
                        }
                    }
                    Section(model.lockLabel) {
                        if !model.canSchedule {
                            Text("Choose a supported text pack to schedule an unlock quiz. Picture packs are available in Practice.")
                                .accessibilityIdentifier("quizgate.practiceOnly")
                        }
                        if let provider = model.screenTime {
                            Button("Authorize Family Controls") {
                                Task {
                                    do { try await provider.authorize() }
                                    catch { model.errorMessage = error.localizedDescription }
                                }
                            }
                            FamilyActivityPicker(selection: $selection)
                                .frame(minHeight: 260)
                                .onAppear { selection = provider.selection }
                                .onChange(of: selection) { provider.selection = $0 }
                        } else {
                            Text("Simulates the question and allows you to test unlocking inside QuizGate.")
                            #if targetEnvironment(simulator)
                            Button("Start simulated lock") {
                                settings = false
                                model.simulateNow()
                            }
                            .disabled(!model.canSchedule)
                            .accessibilityIdentifier("quizgate.simulate")
                            #endif
                        }
                        Button("Schedule next quiz") {
                            Task {
                                if model.screenTime == nil { await model.requestReminderPermission() }
                                model.arm()
                            }
                        }
                        .disabled(!model.canSchedule)
                        if model.due != nil {
                            Button("Clear schedule", role: .destructive) { model.clearSchedule() }
                        }
                    }
                }
            }
            .navigationTitle("Parents")
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { settings = false }
                }
            }
        }
    }
}

private struct AskView: View {
    let ask: Ask
    @ObservedObject var model: QuizModel
    let parentAccess: () -> Void
    @State private var answer = ""
    @State private var time = Date()
    @AccessibilityFocusState private var feedbackFocused: Bool
    private let cadence = Timer.publish(every: 0.15, on: .main, in: .common).autoconnect()

    var body: some View {
        VStack(spacing: 24) {
            if model.mode == .gate {
                Text(model.didUnlock ? "Unlocked" : "Question to unlock")
                    .font(.title2.bold())
                    .accessibilityIdentifier("quizgate.lockState")
                    .accessibilityAddTraits(.isHeader)
            }
            Text(ask.spoken).font(.title.bold()).multilineTextAlignment(.center)
                .accessibilityIdentifier("quizgate.question")
                .accessibilityAddTraits(.isHeader)
            if !ask.media.isEmpty {
                Button { model.speakPrompt() } label: {
                    Label("Read question", systemImage: "speaker.wave.2")
                }
            }
            if let reference = ask.promptMedia, let image = model.image(for: reference) {
                Image(uiImage: image)
                    .resizable().scaledToFit().frame(maxWidth: 240, maxHeight: 144)
                    .accessibilityLabel(mediaDescription(reference))
                    .accessibilityIdentifier("quizgate.promptImage")
            }
            if !ask.symbolic.isEmpty {
                Text(ask.symbolic).font(.title.monospacedDigit()).multilineTextAlignment(.center)
            }
            if let feedback = model.feedback {
                Text(feedback).font(.headline)
                    .accessibilityFocused($feedbackFocused)
            }
            if model.didUnlock {
                Button("Done") { model.endPractice() }
                    .buttonStyle(.borderedProminent).controlSize(.large)
                    .accessibilityIdentifier("quizgate.done")
            } else if model.attempt.finished {
                Button("Ask another") { model.showNext() }
                    .buttonStyle(.borderedProminent).controlSize(.large)
                if model.canEarn {
                    Button("Earn more time") { model.earnMore() }
                        .buttonStyle(.borderedProminent).controlSize(.large)
                }
            } else if !model.choices.isEmpty {
                ViewThatFits {
                    HStack { choices }
                    VStack { choices }
                }
            } else {
                digitPad
            }
            actions
        }
        .onReceive(cadence) { time = $0 }
        .onChange(of: ask.id) { _ in answer = "" }
        .onChange(of: model.feedback) { text in if text != nil { feedbackFocused = true } }
        .gesture(DragGesture(minimumDistance: 60).onEnded { drag in
            guard abs(drag.translation.width) > abs(drag.translation.height) * 2 else { return }
            if drag.translation.width < -100 { model.skip() }
            if drag.translation.width > 100 { model.back() }
        })
    }

    private func yesNoTint(_ choice: String) -> Color? {
        guard ask.format == "true_false" else { return nil }
        // Matches Android tf_yes / tf_no: white labels stay readable.
        return choice == "true"
            ? Color(red: 0.122, green: 0.478, blue: 0.251)
            : Color(red: 0.753, green: 0.224, blue: 0.169)
    }

    private var locked: Bool { time < model.attempt.nextTry }

    private var choices: some View {
        ForEach(Array(model.choices.enumerated()), id: \.offset) { _, choice in
            Button {
                model.answer(choice)
                time = Date()
            } label: {
                if let reference = ask.media(for: choice), let image = model.image(for: reference) {
                    Image(uiImage: image)
                        .resizable().scaledToFit().frame(width: 76, height: 76)
                        .accessibilityLabel(display(choice))
                        .accessibilityIdentifier("quizgate.choiceImage.\(choice)")
                } else {
                    Text(display(choice))
                        .font(ask.format == "true_false" ? .title.bold() : .body)
                        .frame(minWidth: 48, maxWidth: .infinity,
                               minHeight: ask.format == "true_false" ? 72 : 48)
                }
            }
            .buttonStyle(.borderedProminent)
            .tint(yesNoTint(choice))
            .disabled(locked || model.attempt.disabled.contains(choice))
            .accessibilityIdentifier("quizgate.answer.\(choice)")
        }
    }

    private func mediaDescription(_ reference: String) -> String {
        let name = reference.split(separator: ":").last.map(String.init) ?? reference
        let asset = (name as NSString).deletingPathExtension
        switch asset {
        case "ft_count_1": return "One dot"
        case "ft_count_2": return "Two dots"
        case "ft_count_3": return "Three dots"
        case "ft_size_big": return "Big circle"
        case "ft_size_little": return "Little circle"
        default:
            return asset.replacingOccurrences(of: "^(ft_(shape_|animal_)?)", with: "", options: .regularExpression)
                .replacingOccurrences(of: "[-_]", with: " ", options: .regularExpression)
        }
    }

    private func display(_ choice: String) -> String {
        guard ask.format == "true_false" else { return choice }
        return choice == "true" ? "Yes" : "No"
    }

    private var digitPad: some View {
        VStack(spacing: 12) {
            TextField("Your answer", text: $answer)
                .textFieldStyle(.roundedBorder)
                .multilineTextAlignment(.center)
                .font(.title2.monospacedDigit())
                .onSubmit { submit() }
            LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 3)) {
                ForEach(["1", "2", "3", "4", "5", "6", "7", "8", "9", "−", "0", "."], id: \.self) { digit in
                    Button(digit) { answer += digit == "−" ? "-" : digit }
                        .frame(minHeight: 44)
                }
            }
            HStack {
                Button("Clear") { answer = "" }
                Button("Submit") { submit() }.buttonStyle(.borderedProminent)
            }
        }
        .disabled(locked)
    }

    private func submit() {
        model.answer(answer)
        time = Date()
        answer = ""
    }

    private var actions: some View {
        HStack {
            if !model.attempt.finished {
                Button("Previous question") { model.back() }
                Button("Next question") { model.skip() }
            }
            Spacer()
            if model.mode == .gate && !model.didUnlock {
                Button("Parents", action: parentAccess)
            } else if model.mode == .practice {
                Button("Quit") { model.endPractice() }
            }
        }
        .buttonStyle(.bordered)
        .controlSize(.large)
    }
}
