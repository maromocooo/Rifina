import SwiftUI

struct ManualEntryView: View {
    var onSave: () -> Void
    @Environment(\.modelContext) private var context
    @State private var title = ""
    @State private var author = ""
    @State private var pages = 200
    @State private var startReading = false

    var body: some View {
        Form {
            TextField("タイトル", text: $title)
            TextField("著者", text: $author)
            Stepper("ページ数: \(pages)", value: $pages, in: 1...3000, step: 10)
            Toggle("すぐに読み始める", isOn: $startReading)
        }
        .navigationTitle("手動で入力")
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("追加") {
                    let book = Book(title: title, author: author, totalPages: pages)
                    book.status = startReading ? .reading : .backlog
                    context.insert(book)
                    onSave()
                }
                .disabled(title.isEmpty)
            }
        }
    }
}
