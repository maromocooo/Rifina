import SwiftUI

struct BookCandidate: Identifiable, Hashable {
    let id = UUID()
    let title: String
    let author: String
    let isbn: String?
    let pages: Int
}

struct AddBookSheet: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.modelContext) private var context
    @State private var query = ""
    @State private var results: [BookCandidate] = []
    @State private var showingScanner = false

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Button("バーコードで追加", systemImage: "barcode.viewfinder") {
                        showingScanner = true
                    }
                    NavigationLink {
                        ManualEntryView(onSave: { dismiss() })
                    } label: {
                        Label("手動で入力", systemImage: "keyboard")
                    }
                }

                Section("検索結果") {
                    ForEach(results) { candidate in
                        Button {
                            add(candidate)
                        } label: {
                            VStack(alignment: .leading) {
                                Text(candidate.title)
                                Text(candidate.author).font(.footnote).foregroundStyle(.secondary)
                            }
                        }
                    }
                }
            }
            .navigationTitle("本を追加")
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $query, prompt: "タイトル・著者で検索")
            .onSubmit(of: .search) {
                Task { results = await BookSearchService.shared.search(query) }
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("閉じる") { dismiss() }
                }
            }
            .fullScreenCover(isPresented: $showingScanner) {
                BarcodeScannerView { isbn in
                    Task {
                        if let found = await BookSearchService.shared.lookup(isbn: isbn) {
                            add(found)
                        }
                    }
                }
            }
        }
    }

    private func add(_ candidate: BookCandidate) {
        context.insert(Book(title: candidate.title, author: candidate.author, isbn: candidate.isbn, totalPages: candidate.pages))
        dismiss()
    }
}
