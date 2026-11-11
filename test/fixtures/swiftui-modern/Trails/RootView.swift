import SwiftUI

struct RootView: View {
    @AppStorage("hasOnboarded") private var hasOnboarded = false

    var body: some View {
        // "TabView" in a comment and a string must not confuse the scanner: TabView { FakeView() }
        TabView {
            Tab("Explore", systemImage: "map") {
                ExploreView()
            }
            Tab("Saved", systemImage: "bookmark") {
                SavedView()
            }
            Tab("Profile", systemImage: "person") {
                NavigationStack { ProfileView() }
            }
        }
        .fullScreenCover(isPresented: .constant(!hasOnboarded)) {
            WelcomeView()
        }
    }
}
