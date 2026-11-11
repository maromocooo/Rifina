import SwiftUI
import SwiftData

struct LibraryView: View {
    @Query(sort: \Book.addedAt, order: .reverse) private var books: [Book]
    @State private var searchText = ""
    @State private var filter: ReadingStatus = .reading
    @State private var sortByTitle = false
    @State private var showingAddBook = false

    private var visibleBooks: [Book] {
        books
            .filter { $0.status == filter }
            .filter { searchText.isEmpty || $0.title.localizedCaseInsensitiveContains(searchText) }
            .sorted { sortByTitle ? $0.title < $1.title : $0.addedAt > $1.addedAt }
    }

    var body: some View {
        List {
            Picker("ステータス", selection: $filter) {
                ForEach(ReadingStatus.allCases) { status in
                    Text(status.label).tag(status)
                }
            }
            .pickerStyle(.segmented)
            .listRowSeparator(.hidden)

            ForEach(visibleBooks) { book in
                NavigationLink(value: book) {
                    BookRow(book: book)
                }
            }
        }
        .navigationTitle("本棚")
        .navigationDestination(for: Book.self) { book in
            BookDetailView(book: book)
        }
        .searchable(text: $searchText, prompt: "タイトルで検索")
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                Menu {
                    Toggle("タイトル順", isOn: $sortByTitle)
                } label: {
                    Label("並び替え", systemImage: "arrow.up.arrow.down")
                }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    showingAddBook = true
                } label: {
                    Label("本を追加", systemImage: "plus")
                }
            }
        }
        .sheet(isPresented: $showingAddBook) {
            AddBookSheet()
        }
    }
}
