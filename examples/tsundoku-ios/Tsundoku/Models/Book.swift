import Foundation
import SwiftData

enum ReadingStatus: String, Codable, CaseIterable, Identifiable {
    case backlog   // 積読
    case reading   // 読書中
    case finished  // 読了

    var id: String { rawValue }

    var label: String {
        switch self {
        case .backlog: "積読"
        case .reading: "読書中"
        case .finished: "読了"
        }
    }
}

@Model
final class Book {
    var title: String
    var author: String
    var isbn: String?
    var totalPages: Int
    var currentPage: Int
    var status: ReadingStatus
    var rating: Int
    var addedAt: Date
    var finishedAt: Date?
    var backlogOrder: Int
    @Relationship(deleteRule: .cascade) var logs: [ReadingLog] = []
    @Relationship(deleteRule: .cascade) var notes: [BookNote] = []

    init(title: String, author: String, isbn: String? = nil, totalPages: Int) {
        self.title = title
        self.author = author
        self.isbn = isbn
        self.totalPages = totalPages
        self.currentPage = 0
        self.status = .backlog
        self.rating = 0
        self.addedAt = .now
        self.backlogOrder = 0
    }

    var progress: Double {
        totalPages == 0 ? 0 : Double(currentPage) / Double(totalPages)
    }
}

@Model
final class ReadingLog {
    var date: Date
    var pagesRead: Int
    var minutes: Int
    var memo: String

    init(date: Date = .now, pagesRead: Int, minutes: Int = 0, memo: String = "") {
        self.date = date
        self.pagesRead = pagesRead
        self.minutes = minutes
        self.memo = memo
    }
}

@Model
final class BookNote {
    var page: Int?
    var text: String
    var createdAt: Date

    init(page: Int? = nil, text: String) {
        self.page = page
        self.text = text
        self.createdAt = .now
    }
}
