import SwiftUI

struct BookDetailView: View {
    @Bindable var book: Book
    @Environment(\.dismiss) private var dismiss
    @Environment(\.modelContext) private var context
    @State private var showingAddLog = false
    @State private var showingNoteEditor = false
    @State private var showingTimer = false
    @State private var confirmingDelete = false

    var body: some View {
        List {
            Section {
                HStack(spacing: 16) {
                    ProgressRing(progress: book.progress)
                        .frame(width: 72, height: 72)
                    VStack(alignment: .leading) {
                        Text(book.title).font(.title3.bold())
                        Text(book.author).foregroundStyle(.secondary)
                        Text("\(book.currentPage) / \(book.totalPages) ページ")
                            .font(.footnote)
                    }
                }
                Picker("ステータス", selection: $book.status) {
                    ForEach(ReadingStatus.allCases) { status in
                        Text(status.label).tag(status)
                    }
                }
                RatingStars(rating: $book.rating)
            }

            Section("読書") {
                Button("タイマーで読む", systemImage: "timer") {
                    showingTimer = true
                }
                Button("読書ログを追加", systemImage: "square.and.pencil") {
                    showingAddLog = true
                }
            }

            Section("読書ログ") {
                ForEach(book.logs.sorted { $0.date > $1.date }) { log in
                    VStack(alignment: .leading) {
                        Text(log.date, style: .date)
                        Text("\(log.pagesRead) ページ・\(log.minutes) 分")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                }
                .onDelete { offsets in
                    book.logs.remove(atOffsets: offsets)
                }
            }

            Section("メモ") {
                ForEach(book.notes) { note in
                    Text(note.text)
                }
                Button("メモを書く", systemImage: "note.text.badge.plus") {
                    showingNoteEditor = true
                }
            }
        }
        .navigationTitle("本の詳細")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                ShareLink(item: "\(book.title)（\(book.author)）を読んでいます")
                Button("削除", systemImage: "trash", role: .destructive) {
                    confirmingDelete = true
                }
            }
        }
        .sheet(isPresented: $showingAddLog) {
            AddLogSheet(book: book)
        }
        .sheet(isPresented: $showingNoteEditor) {
            NoteEditorSheet(book: book)
        }
        .fullScreenCover(isPresented: $showingTimer) {
            ReadingTimerView(book: book)
        }
        .confirmationDialog("この本を削除しますか？", isPresented: $confirmingDelete) {
            Button("削除する", role: .destructive) {
                context.delete(book)
                dismiss()
            }
        }
    }
}

struct RatingStars: View {
    @Binding var rating: Int

    var body: some View {
        HStack {
            Text("評価")
            Spacer()
            ForEach(1...5, id: \.self) { star in
                Image(systemName: star <= rating ? "star.fill" : "star")
                    .foregroundStyle(.yellow)
                    .onTapGesture { rating = star }
            }
        }
    }
}
