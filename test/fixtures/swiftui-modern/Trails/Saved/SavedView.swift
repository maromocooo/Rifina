import SwiftUI

struct SavedView: View {
    var body: some View {
        NavigationSplitView {
            List { Text("Weekend loop") }
                .navigationTitle("Saved")
        } detail: {
            SavedDetailPane()
        }
    }
}

struct SavedDetailPane: View {
    var body: some View { Text("Pick a trail") }
}
