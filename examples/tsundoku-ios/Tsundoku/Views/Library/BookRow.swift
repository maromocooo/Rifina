import SwiftUI

/// One row in the library and backlog lists.
struct BookRow: View {
    let book: Book

    var body: some View {
        HStack(spacing: 12) {
            RoundedRectangle(cornerRadius: 4)
                .fill(.quaternary)
                .frame(width: 44, height: 62)
            VStack(alignment: .leading, spacing: 4) {
                Text(book.title).font(.headline)
                Text(book.author).font(.subheadline).foregroundStyle(.secondary)
                if book.status == .reading {
                    ProgressView(value: book.progress)
                }
            }
            Spacer()
            if book.status == .reading {
                Text("\(Int(book.progress * 100))%")
                    .font(.footnote.monospacedDigit())
                    .foregroundStyle(.secondary)
            }
        }
    }
}
