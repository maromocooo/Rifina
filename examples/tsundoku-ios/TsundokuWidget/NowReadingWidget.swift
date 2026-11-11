import WidgetKit
import SwiftUI

struct NowReadingEntry: TimelineEntry {
    let date: Date
    let title: String
    let progress: Double
}

struct NowReadingProvider: TimelineProvider {
    func placeholder(in context: Context) -> NowReadingEntry {
        NowReadingEntry(date: .now, title: "読書中の本", progress: 0.4)
    }

    func getSnapshot(in context: Context, completion: @escaping (NowReadingEntry) -> Void) {
        completion(placeholder(in: context))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<NowReadingEntry>) -> Void) {
        completion(Timeline(entries: [placeholder(in: context)], policy: .after(.now.addingTimeInterval(3600))))
    }
}

/// Home-screen widget showing the book currently being read.
struct NowReadingWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "NowReadingWidget", provider: NowReadingProvider()) { entry in
            VStack(alignment: .leading) {
                Text("いま読んでいる本").font(.caption2)
                Text(entry.title).font(.headline)
                ProgressView(value: entry.progress)
            }
            .containerBackground(.fill.tertiary, for: .widget)
        }
        .configurationDisplayName("いま読んでいる本")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}
