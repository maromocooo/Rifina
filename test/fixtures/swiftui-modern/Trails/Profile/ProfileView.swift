import SwiftUI

struct ProfileView: View {
    @Environment(Router.self) private var router
    var body: some View {
        Form {
            Section("Account") {
                Button("Edit profile") { router.open(.editProfile) }
                NavigationLink("Notifications", destination: NotificationSettingsView())
                NavigationLink(destination: AboutView()) { Text("About") }
            }
        }
        .navigationTitle(String(localized: "Profile"))
    }
}

struct EditProfileView: View {
    var body: some View { TextField("Name", text: .constant("")) }
}

struct NotificationSettingsView: View {
    var body: some View { Toggle("Weekly digest", isOn: .constant(true)).navigationTitle("Notifications") }
}

struct AboutView: View {
    var body: some View { Text("Version 1.0") }
}

struct WelcomeView: View {
    var body: some View {
        TabView {
            Text("Find trails")
            Text("Save them")
        }
        .tabViewStyle(.page)
    }
}
