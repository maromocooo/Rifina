import SwiftUI

struct RootTabView: View {
    var body: some View {
        TabView {
            NavigationStack {
                LibraryView()
            }
            .tabItem { Label("本棚", systemImage: "books.vertical") }

            NavigationStack {
                BacklogView()
            }
            .tabItem { Label("積読", systemImage: "tray.full") }

            NavigationStack {
                StatsView()
            }
            .tabItem { Label("統計", systemImage: "chart.bar") }

            NavigationStack {
                SettingsView()
            }
            .tabItem { Label("設定", systemImage: "gearshape") }
        }
    }
}

#Preview {
    RootTabView()
}
