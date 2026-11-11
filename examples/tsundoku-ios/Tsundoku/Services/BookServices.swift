import Foundation

/// Looks up book metadata by title or ISBN.
final class BookSearchService {
    static let shared = BookSearchService()

    func search(_ query: String) async -> [BookCandidate] {
        // Network lookup omitted in this sample.
        []
    }

    func lookup(isbn: String) async -> BookCandidate? {
        nil
    }
}

enum ExportService {
    /// Writes every book and its logs to a CSV file in the temporary directory.
    static func writeCSV(_ books: [Book]) -> URL? {
        let header = "title,author,status,currentPage,totalPages,rating\n"
        let rows = books.map { "\($0.title),\($0.author),\($0.status.rawValue),\($0.currentPage),\($0.totalPages),\($0.rating)" }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("tsundoku-export.csv")
        try? (header + rows.joined(separator: "\n")).write(to: url, atomically: true, encoding: .utf8)
        return url
    }
}
