import SwiftUI
import SwiftData
import Charts

struct StatsView: View {
    @Query private var books: [Book]
    @AppStorage("yearlyGoal") private var yearlyGoal = 24
    @State private var showingGoalEditor = false

    private var finishedThisYear: Int {
        books.filter { $0.status == .finished && Calendar.current.isDate($0.finishedAt ?? .distantPast, equalTo: .now, toGranularity: .year) }.count
    }

    var body: some View {
        List {
            Section("年間目標") {
                HStack(spacing: 16) {
                    ProgressRing(progress: Double(finishedThisYear) / Double(max(yearlyGoal, 1)))
                        .frame(width: 64, height: 64)
                    VStack(alignment: .leading) {
                        Text("\(finishedThisYear) / \(yearlyGoal) 冊").font(.title2.bold())
                        Button("目標を変更") { showingGoalEditor = true }
                    }
                }
            }

            Section("月ごとの読了数") {
                Chart(StatsCalculator.monthlyFinished(books)) { month in
                    BarMark(x: .value("月", month.label), y: .value("冊", month.count))
                }
                .frame(height: 180)
            }

            Section("読書習慣") {
                LabeledContent("連続読書日数", value: "\(StatsCalculator.streak(books)) 日")
                LabeledContent("今月の読書時間", value: "\(StatsCalculator.minutesThisMonth(books) / 60) 時間")
                LabeledContent("積読", value: "\(books.filter { $0.status == .backlog }.count) 冊")
            }
        }
        .navigationTitle("統計")
        .sheet(isPresented: $showingGoalEditor) {
            GoalEditorSheet(goal: $yearlyGoal)
                .presentationDetents([.medium])
        }
    }
}

struct MonthCount: Identifiable {
    let id = UUID()
    let label: String
    let count: Int
}

enum StatsCalculator {
    static func monthlyFinished(_ books: [Book]) -> [MonthCount] { [] }
    static func streak(_ books: [Book]) -> Int { 0 }
    static func minutesThisMonth(_ books: [Book]) -> Int { 0 }
}
