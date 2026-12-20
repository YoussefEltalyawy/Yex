import SwiftUI
import WidgetKit

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> YEXEntry { YEXEntry(date: Date(), snapshot: .sample()) }
    func getSnapshot(in context: Context, completion: @escaping (YEXEntry) -> Void) {
        completion(YEXEntry(date: Date(), snapshot: WidgetSnapshot.load() ?? (context.isPreview ? .sample() : nil)))
    }
    /// Hourly entries for a day: the quote rotates hourly and day counts roll over at midnight.
    func getTimeline(in context: Context, completion: @escaping (Timeline<YEXEntry>) -> Void) {
        let snapshot = WidgetSnapshot.load()
        let now = Date()
        let hour = Calendar.current.dateInterval(of: .hour, for: now)?.start ?? now
        let entries = [YEXEntry(date: now, snapshot: snapshot)]
            + (1...24).map { YEXEntry(date: hour.addingTimeInterval(Double($0) * 3600), snapshot: snapshot) }
        completion(Timeline(entries: entries, policy: .atEnd))
    }
}

struct YEXWidgetEntryView: View {
    var kind: YEXKind
    var entry: YEXEntry
    @Environment(\.widgetFamily) private var family
    var body: some View {
        YEXWidgetView(kind: kind, family: family, entry: entry)
            .widgetURL(kind.url)
            .containerBackground(for: .widget) { YEXWidgetBackground(kind: kind, family: family, entry: entry) }
    }
}

private func configuration(_ kind: YEXKind, _ name: String, _ description: String) -> some WidgetConfiguration {
    StaticConfiguration(kind: kind.rawValue, provider: Provider()) { YEXWidgetEntryView(kind: kind, entry: $0) }
        .configurationDisplayName(name)
        .description(description)
        .supportedFamilies(kind.families)
}

struct CountdownWidget: Widget {
    var body: some WidgetConfiguration { configuration(.countdown, "Countdown", "Days left until Thanaweya Amma.") }
}
struct TodayWidget: Widget {
    var body: some WidgetConfiguration { configuration(.today, "Today", "Today's tasks, your next exam and reviews due.") }
}
struct NextExamWidget: Widget {
    var body: some WidgetConfiguration { configuration(.exam, "Next exam", "Your next upcoming exam.") }
}
struct ReviewsWidget: Widget {
    var body: some WidgetConfiguration { configuration(.reviews, "Reviews due", "Mistakes due for spaced review.") }
}

struct StudyTimeWidget: Widget {
    var body: some WidgetConfiguration { configuration(.focus, "Study stats", "Hours studied today, your week and streak.") }
}

@main
struct YEXWidgetBundle: WidgetBundle {
    var body: some Widget {
        CountdownWidget()
        TodayWidget()
        NextExamWidget()
        ReviewsWidget()
        StudyTimeWidget()
    }
}
