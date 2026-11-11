import SwiftUI

enum AppTab { case notes, search }

struct ContentView: View {
    @State private var tab: AppTab = .notes

    var body: some View {
        VStack(spacing: 0) {
            switch tab {
            case .notes:
                NotesList()
            case .search:
                SearchPane()
            }
            CustomTabBar(selection: $tab)
        }
    }
}

struct NotesList: View {
    @State private var isLoading = false
    var body: some View {
        if isLoading {
            LoadingRow()
        } else {
            List { Text("Groceries") }
        }
    }
}

struct SearchPane: View {
    var body: some View { TextField("Search notes", text: .constant("")) }
}

struct CustomTabBar: View {
    @Binding var selection: AppTab
    var body: some View { HStack { Button("Notes") { selection = .notes }; Button("Search") { selection = .search } } }
}

struct LoadingRow: View {
    var body: some View { ProgressView() }
}

struct ToastOverlay: View {
    var body: some View { Text("Saved") }
}

struct SignInView: View {
    var body: some View { SignInWithAppleButton(.signIn) { _ in } onCompletion: { _ in } }
}
