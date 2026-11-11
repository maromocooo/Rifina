import SwiftUI

enum Route: Hashable {
    case trail(id: String)
    case photo(URL)
    case editProfile
}

@Observable
final class Router {
    var path = NavigationPath()
    func open(_ route: Route) { path.append(route) }
}
