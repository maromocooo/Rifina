import SwiftUI

struct TrailDetailView<Footer: View>: View where Footer: Sendable {
    let trailID: String
    @ViewBuilder var footer: () -> Footer
    @State private var confirmDelete = false

    var body: some View {
        ScrollView {
            Text("Elevation")
            ShareLink(item: URL(string: "https://example.com")!)
            Button("Start hike") { }
            Button("Remove", role: .destructive) { confirmDelete = true }
            footer()
        }
        .navigationTitle(Text("Trail"))
        .confirmationDialog("Remove this trail?", isPresented: $confirmDelete) {
            Button("Remove", role: .destructive) { }
        }
    }
}

struct PhotoViewer: View {
    let url: URL
    var body: some View {
        AsyncImage(url: url)
    }
}

struct FullMapView: View {
    var body: some View {
        Map()
            .navigationTitle("Map")
    }
}

struct FilterSheet: View {
    var body: some View {
        Form {
            Toggle("Dog friendly", isOn: .constant(true))
            Picker("Difficulty", selection: .constant(0)) { Text("Easy").tag(0) }
        }
    }
}
