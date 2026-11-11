import SwiftUI

@main
struct NotesApp: App {
    @StateObject private var session = Session()

    var body: some Scene {
        WindowGroup {
            if session.isSignedIn {
                ContentView()
                    .overlay { ToastOverlay() }
            } else {
                NavigationStack {
                    SignInView()
                }
            }
        }
    }
}

final class Session: ObservableObject {
    @Published var isSignedIn = false
}
