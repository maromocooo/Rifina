import SwiftUI

struct NoteEditorSheet: View {
    @Bindable var book: Book
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var page: Int?

    var body: some View {
        NavigationStack {
            Form {
                TextField("ページ番号（任意）", value: $page, format: .number)
                    .keyboardType(.numberPad)
                TextEditor(text: $text)
                    .frame(minHeight: 200)
            }
            .navigationTitle("メモ")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("キャンセル") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存") {
                        book.notes.append(BookNote(page: page, text: text))
                        dismiss()
                    }
                    .disabled(text.isEmpty)
                }
            }
        }
    }
}
