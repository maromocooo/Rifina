import SwiftUI
import SwiftData

@main
struct TsundokuApp: App {
    @AppStorage("hasSeenOnboarding") private var hasSeenOnboarding = false

    var body: some Scene {
        WindowGroup {
            RootTabView()
                .fullScreenCover(isPresented: .constant(!hasSeenOnboarding)) {
                    OnboardingView(onFinish: { hasSeenOnboarding = true })
                }
        }
        .modelContainer(for: [Book.self, ReadingLog.self, BookNote.self])
    }
}
