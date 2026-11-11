import SwiftUI

/// Full-screen focus timer. Finishing a session writes a reading log.
struct ReadingTimerView: View {
    @Bindable var book: Book
    @Environment(\.dismiss) private var dismiss
    @State private var elapsed: TimeInterval = 0
    @State private var isRunning = true
    @State private var reachedPage = 0
    private let ticker = Timer.publish(every: 1, on: .main, in: .common).autoconnect()

    var body: some View {
        VStack(spacing: 32) {
            Text(book.title).font(.headline)
            Text(Duration.seconds(elapsed).formatted(.time(pattern: .minuteSecond)))
                .font(.system(size: 72, weight: .light, design: .rounded).monospacedDigit())

            Button(isRunning ? "一時停止" : "再開", systemImage: isRunning ? "pause.fill" : "play.fill") {
                isRunning.toggle()
            }
            .buttonStyle(.bordered)

            Stepper("いま \(reachedPage) ページ", value: $reachedPage, in: book.currentPage...book.totalPages)
                .padding(.horizontal, 48)

            Button("読書を終える") {
                let log = ReadingLog(pagesRead: reachedPage - book.currentPage, minutes: Int(elapsed / 60))
                book.logs.append(log)
                book.currentPage = reachedPage
                dismiss()
            }
            .buttonStyle(.borderedProminent)

            Button("記録せずに閉じる", role: .cancel) { dismiss() }
        }
        .onReceive(ticker) { _ in
            if isRunning { elapsed += 1 }
        }
        .onAppear { reachedPage = book.currentPage }
    }
}
