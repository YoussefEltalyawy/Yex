import SwiftUI

/// Which weekdays a task repeats on. Mirrors src/lib/repeat.ts on desktop.
enum RepeatRule {
    struct Day {
        let key: String
        /// Calendar weekday number (1 = Sunday … 7 = Saturday).
        let weekday: Int
        let letters: String
        let short: String
        let long: String
    }
    /// Saturday first, like every calendar in the app.
    static let week: [Day] = [
        Day(key: "sat", weekday: 7, letters: "Sa", short: "Sat", long: "Saturday"),
        Day(key: "sun", weekday: 1, letters: "Su", short: "Sun", long: "Sunday"),
        Day(key: "mon", weekday: 2, letters: "Mo", short: "Mon", long: "Monday"),
        Day(key: "tue", weekday: 3, letters: "Tu", short: "Tue", long: "Tuesday"),
        Day(key: "wed", weekday: 4, letters: "We", short: "Wed", long: "Wednesday"),
        Day(key: "thu", weekday: 5, letters: "Th", short: "Thu", long: "Thursday"),
        Day(key: "fri", weekday: 6, letters: "Fr", short: "Fri", long: "Friday")
    ]

    /// The days a stored rule means. A plain "weekly" follows its due day.
    static func days(rule: String, stored: [String], due: String) -> [String] {
        switch rule {
        case "daily": return week.map(\.key)
        case "weekdays": return week.map(\.key).filter { $0 != "fri" }
        case "weekly":
            let known = ordered(stored)
            if !known.isEmpty { return known }
            let weekday = Dates.calendar.component(.weekday, from: Dates.parseDay(due) ?? Date())
            return week.filter { $0.weekday == weekday }.map(\.key)
        default: return []
        }
    }
    static func days(of task: Row) -> [String] {
        days(rule: task["repeat"], stored: task.data.values("repeat_days").compactMap(\.string), due: task["due_date"])
    }
    /// The rule to store for a set of days: none, every day, or weekly on those days.
    static func rule(for days: [String]) -> (rule: String, stored: [String]) {
        if days.isEmpty { return ("none", []) }
        if days.count == 7 { return ("daily", []) }
        return ("weekly", ordered(days))
    }
    static func label(_ days: [String]) -> String {
        let on = week.filter { days.contains($0.key) }
        switch on.count {
        case 0: return "Never"
        case 1: return "Every \(on[0].long)"
        case 6: return "Every day except \(week.first { !days.contains($0.key) }?.short ?? "")"
        case 7: return "Every day"
        default: return on.dropLast().map(\.short).joined(separator: ", ") + " and " + on[on.count - 1].short
        }
    }
    /// First chosen day after `day`, or `day` itself when `inclusive`.
    static func next(_ days: [String], after day: Date, inclusive: Bool = false) -> Date? {
        let weekdays = week.filter { days.contains($0.key) }.map(\.weekday)
        return ((inclusive ? 0 : 1)...7).lazy.map { Dates.add($0, to: day) }
            .first { weekdays.contains(Dates.calendar.component(.weekday, from: $0)) }
    }
    private static func ordered(_ days: [String]) -> [String] { week.map(\.key).filter { days.contains($0) } }
}

/// Seven day buttons; none selected means the task doesn't repeat.
struct RepeatDaysField: View {
    @Environment(\.theme) private var theme
    @Binding var days: [String]
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("Repeat")
                Spacer()
                Text(RepeatRule.label(days)).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.8)
            }
            HStack(spacing: 6) {
                ForEach(RepeatRule.week, id: \.key) { day in
                    let on = days.contains(day.key)
                    Button {
                        Feedback.play(.tick)
                        withAnimation(.snappy(duration: 0.2)) {
                            if on { days.removeAll { $0 == day.key } } else { days.append(day.key) }
                        }
                    } label: {
                        Text(day.letters).font(.footnote.weight(.semibold))
                            .foregroundStyle(on ? AnyShapeStyle(theme.canvas) : AnyShapeStyle(.secondary))
                            .frame(maxWidth: .infinity).frame(height: 38)
                            .background(on ? AnyShapeStyle(theme.ink) : AnyShapeStyle(.quaternary), in: Capsule())
                            .contentShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(day.long)
                    .accessibilityAddTraits(on ? .isSelected : [])
                }
            }
            Button(days.count == 7 ? "Clear" : "Every day") {
                withAnimation(.snappy(duration: 0.2)) { days = days.count == 7 ? [] : RepeatRule.week.map(\.key) }
            }
            .font(.footnote.weight(.medium)).buttonStyle(.borderless)
        }
        .padding(.vertical, 4)
    }
}
