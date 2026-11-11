import SwiftUI

struct AddLogSheet: View {
    @Bindable var book: Book
    @Environment(\.dismiss) private var dismiss
    @State private var date = Date.now
    @State private var reachedPage = 0
    @State private var minutes = 30
    @State private var memo = ""

    var body: some View {
        NavigationStack {
            Form {
                DatePicker("日付", selection: $date, displayedComponents: .date)
                Stepper("読んだページ: \(reachedPage)", value: $reachedPage, in: book.currentPage...book.totalPages)
                Stepper("読書時間: \(minutes) 分", value: $minutes, in: 0...600, step: 5)
                TextField("ひとことメモ", text: $memo, axis: .vertical)
            }
            .navigationTitle("読書ログを追加")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("キャンセル") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存") {
                        let log = ReadingLog(date: date, pagesRead: reachedPage - book.currentPage, minutes: minutes, memo: memo)
                        book.logs.append(log)
                        book.currentPage = reachedPage
                        dismiss()
                    }
                }
            }
            .onAppear { reachedPage = book.currentPage }
        }
    }
}
