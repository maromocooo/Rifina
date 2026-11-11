import SwiftUI
import SwiftData

struct BacklogView: View {
    @Query(filter: #Predicate<Book> { $0.status.rawValue == "backlog" }, sort: \Book.backlogOrder)
    private var backlog: [Book]
    @State private var picked: Book?

    var body: some View {
        List {
            Section {
                Button("次に読む本をえらぶ", systemImage: "shuffle") {
                    picked = backlog.randomElement()
                }
                .disabled(backlog.isEmpty)
            } footer: {
                Text("積読は \(backlog.count) 冊。迷ったらシャッフルで決めましょう。")
            }

            Section("積読リスト") {
                ForEach(backlog) { book in
                    NavigationLink(value: book) {
                        BookRow(book: book)
                    }
                    .swipeActions(edge: .leading) {
                        Button("読み始める", systemImage: "book") {
                            book.status = .reading
                        }
                        .tint(.green)
                    }
                }
                .onMove { source, destination in
                    reorder(from: source, to: destination)
                }
            }
        }
        .navigationTitle("積読")
        .navigationDestination(for: Book.self) { book in
            BookDetailView(book: book)
        }
        .toolbar { EditButton() }
        .alert("次はこれ！", isPresented: .constant(picked != nil), presenting: picked) { book in
            Button("読み始める") {
                book.status = .reading
                picked = nil
            }
            Button("もう一度", role: .cancel) {
                picked = backlog.randomElement()
            }
        } message: { book in
            Text(book.title)
        }
    }

    private func reorder(from source: IndexSet, to destination: Int) {
        var ordered = backlog
        ordered.move(fromOffsets: source, toOffset: destination)
        for (index, book) in ordered.enumerated() {
            book.backlogOrder = index
        }
    }
}
