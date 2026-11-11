import SwiftUI
import MapKit

struct ExploreView: View {
    @Environment(Router.self) private var router
    @State private var showFilters = false
    @State private var selected: Trail?

    var body: some View {
        @Bindable var router = router
        NavigationStack(path: $router.path) {
            List {
                mapSection
                ForEach(Trail.samples) { trail in
                    NavigationLink(value: Route.trail(id: trail.id)) {
                        TrailRow(trail: trail)
                    }
                }
            }
            .navigationTitle("Explore")
            .searchable(text: .constant(""))
            .toolbar {
                Button("Filters", systemImage: "line.3.horizontal.decrease") { showFilters = true }
            }
            .navigationDestination(for: Route.self) { route in
                switch route {
                case .trail(let id):
                    TrailDetailView(trailID: id)
                case .photo(let url):
                    PhotoViewer(url: url)
                case .editProfile:
                    EditProfileView()
                }
            }
            .sheet(isPresented: $showFilters) {
                FilterSheet()
                    .presentationDetents([.medium])
            }
            .popover(item: $selected) { trail in
                TrailPreviewCard(trail: trail)
            }
        }
    }
}

extension ExploreView {
    private var mapSection: some View {
        Section {
            NavigationLink {
                FullMapView()
            } label: {
                Label("Open the map", systemImage: "map")
            }
        }
    }
}

struct TrailRow: View {
    let trail: Trail
    var body: some View {
        Text(trail.name)
    }
}

struct TrailPreviewCard: View {
    let trail: Trail
    var body: some View { Text(trail.name) }
}

struct Trail: Identifiable {
    let id: String
    let name: String
    static let samples: [Trail] = []
}

#Preview {
    ExploreView()
}
