import SwiftUI

@main
struct TrailsApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var delegate
    @State private var router = Router()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(router)
        }
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate {}
