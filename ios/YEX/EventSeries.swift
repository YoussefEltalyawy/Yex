import Foundation

/// Days as plain numbers (days since 1970), so walking through a long series is cheap.
enum DayNumber {
    static func of(_ day: String) -> Int? {
        let parts = day.prefix(10).split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3, (1...12).contains(parts[1]), (1...31).contains(parts[2]) else { return nil }
        let month = parts[1]
        let year = month <= 2 ? parts[0] - 1 : parts[0]
        let era = year / 400
        let yearOfEra = year - era * 400
        let dayOfYear = (153 * (month > 2 ? month - 3 : month + 9) + 2) / 5 + parts[2] - 1
        let dayOfEra = yearOfEra * 365 + yearOfEra / 4 - yearOfEra / 100 + dayOfYear
        return era * 146_097 + dayOfEra - 719_468
    }
    static func text(_ number: Int) -> String {
        let z = number + 719_468
        let era = z / 146_097
        let dayOfEra = z - era * 146_097
        let yearOfEra = (dayOfEra - dayOfEra / 1460 + dayOfEra / 36_524 - dayOfEra / 146_096) / 365
        let dayOfYear = dayOfEra - (365 * yearOfEra + yearOfEra / 4 - yearOfEra / 100)
        let mp = (5 * dayOfYear + 2) / 153
        let day = dayOfYear - (153 * mp + 2) / 5 + 1
        let month = mp < 10 ? mp + 3 : mp - 9
        return String(format: "%04d-%02d-%02d", yearOfEra + era * 400 + (month <= 2 ? 1 : 0), month, day)
    }
    /// 1 = Sunday … 7 = Saturday, like Calendar.
    static func weekday(_ number: Int) -> Int { ((number + 4) % 7 + 7) % 7 + 1 }

    static func shift(_ day: String, _ count: Int) -> String { of(day).map { text($0 + count) } ?? day }
    /// The Saturday this day's week starts on.
    static func weekStart(_ day: String) -> String { of(day).map { text($0 - weekday($0) % 7) } ?? day }
    static func weekdayKey(_ day: String) -> String {
        let n = of(day).map(weekday)
        return RepeatRule.week.first { $0.weekday == n }?.key ?? ""
    }
}

/// One time a session happens.
struct Occurrence: Identifiable, Equatable {
    var event: Row
    /// The day the series puts it on: its identity, even after it was moved.
    var on: String
    var date: String
    /// "HH:MM"; empty = all day.
    var time: String
    var minutes: Int
    var title: String
    var id: String { "\(event.id)@\(on)" }
    var start: Int? { DayTime.minutes(time) }
}

/// How a session repeats and what changing one of them does. Mirrors src/lib/calendar.ts and yex-core's calendar.rs:
/// keep all three, and their tests, in step.
enum EventSeries {
    static func days(of event: Row) -> [String] {
        RepeatRule.days(rule: event["repeat"], stored: event.data.values("repeat_days").compactMap(\.string), due: event["date"])
    }
    static func minutes(of event: Row) -> Int { event.data["duration_min"]?.int ?? 60 }

    /// What an event looks like between two days. Numbering skips cancelled ones, so next week still gets the lecture
    /// that didn't happen.
    static func occurrences(_ event: Row, from: String, to: String) -> [Occurrence] {
        guard let first = DayNumber.of(event["date"]), let lower = DayNumber.of(from), let upper = DayNumber.of(to), lower <= upper else { return [] }
        let length = minutes(of: event)
        let keys = days(of: event)
        if keys.isEmpty {
            guard first >= lower, first <= upper else { return [] }
            return [Occurrence(event: event, on: event["date"], date: event["date"], time: event["time"], minutes: length, title: event["title"])]
        }
        let weekdays = Set(RepeatRule.week.filter { keys.contains($0.key) }.map(\.weekday))
        var changes: [Int: Record] = [:]
        for value in event.data.values("exceptions") {
            let change = value.object
            if let on = DayNumber.of(change.text("on")) { changes[on] = change }
        }
        // One moved earlier can come from a day after the range.
        var last = max(upper, changes.keys.max() ?? upper)
        if let until = DayNumber.of(event["repeat_until"]) { last = min(last, until) }
        guard first <= last else { return [] }
        let counting = event.data.flag("increment")
        var title = event["title"]
        var out: [Occurrence] = []
        for number in first...last where weekdays.contains(DayNumber.weekday(number)) {
            let change = changes[number] ?? [:]
            if change.flag("skip") { continue }
            let date = DayNumber.of(change.text("date")) ?? number
            if date >= lower && date <= upper {
                let time = change["time"].map { $0.string ?? "" } ?? event["time"]
                out.append(Occurrence(event: event, on: DayNumber.text(number), date: DayNumber.text(date), time: time,
                                      minutes: change["duration_min"]?.int ?? length, title: change["title"]?.string ?? title))
            }
            if counting { title = Database.bumpLastNumber(title) }
        }
        return out
    }

    /// The occurrence of `on`, or the closest one after it when the series no longer has it.
    static func find(_ event: Row, on: String) -> Occurrence? {
        let near = occurrences(event, from: DayNumber.shift(on, -400), to: DayNumber.shift(on, 400))
        return near.first { $0.on == on } ?? near.first { $0.on > on } ?? near.last
    }

    /// Changes one occurrence only, keeping what was already changed about it.
    static func exceptions(_ event: Row, on: String, _ change: Record) -> Value {
        let list = event.data.values("exceptions")
        let old = list.first { $0.object.text("on") == on }?.object ?? [:]
        var merged = old.merging(change) { _, new in new }
        merged["on"] = .text(on)
        return .array(list.filter { $0.object.text("on") != on } + [.object(merged)])
    }

    /// Changes an occurrence and every one after it, leaving the past as it was: the series ends the day before and a
    /// new one starts here. When nothing comes before it, `start` is a patch for the same row and `end` is nil.
    static func changeFrom(_ o: Occurrence, _ change: Record = [:]) -> (end: Record?, start: Record) {
        let event = o.event
        let date = change["date"]?.string ?? o.date
        let was = DayNumber.weekdayKey(o.on), now = DayNumber.weekdayKey(date)
        let listed = event["repeat"] == "weekly" ? event.data.values("repeat_days").compactMap(\.string) : []
        var days: [String] = []
        if let given = change["repeat_days"] {
            days = given.array.compactMap(\.string)
        } else {
            for key in listed.map({ $0 == was ? now : $0 }) where !days.contains(key) { days.append(key) }
        }
        let exceptions = event.data.values("exceptions")
        let kept = exceptions.filter { x in
            let on = x.object.text("on"), key = DayNumber.weekdayKey(on)
            return on > o.on && (listed.isEmpty || (days.contains(key) && key != was))
        }
        var start: Record = ["title": .text(o.title), "time": o.time.isEmpty ? .null : .text(o.time), "duration_min": .int(o.minutes)]
        start.merge(change) { _, new in new }
        start["date"] = .text(date)
        start["repeat_days"] = .array(days.map { .text($0) })
        start["exceptions"] = .array(kept)
        let before = DayNumber.shift(o.on, -1)
        if occurrences(event, from: event["date"], to: before).isEmpty && !exceptions.contains(where: { $0.object.text("on") < o.on }) {
            return (nil, start)
        }
        var copy = event.data
        for key in ["id", "created_at", "updated_at", "deleted_at"] { copy[key] = nil }
        copy.merge(start) { _, new in new }
        return (["repeat_until": .text(before), "exceptions": .array(exceptions.filter { $0.object.text("on") < o.on })], copy)
    }

    struct Span {
        var id: String
        var start: Int
        var minutes: Int
    }
    /// Side-by-side places for things that overlap: `column` of `columns`, equal within each group that touches.
    static func layout(_ spans: [Span], shortest: Int = 24) -> [String: (column: Int, columns: Int)] {
        var out: [String: (column: Int, columns: Int)] = [:]
        var group: [String] = [], lanes: [Int] = [], until = -1
        func close() {
            for id in group { out[id]?.columns = lanes.count }
            group = []
            lanes = []
        }
        for span in spans.sorted(by: { ($0.start, -$0.minutes, $0.id) < ($1.start, -$1.minutes, $1.id) }) {
            if span.start >= until { close() }
            let end = span.start + max(shortest, span.minutes)
            let column = lanes.firstIndex { $0 <= span.start } ?? lanes.count
            if column == lanes.count { lanes.append(end) } else { lanes[column] = end }
            until = max(until, end)
            group.append(span.id)
            out[span.id] = (column, 1)
        }
        close()
        return out
    }
}

extension AppModel {
    /// Changes one occurrence. `whole` holds what belongs to every one of them: subject, place, notes.
    @discardableResult func changeOne(_ o: Occurrence, _ change: Record, whole: Record = [:]) -> Bool {
        var patch = whole
        patch["exceptions"] = EventSeries.exceptions(o.event, on: o.on, change)
        return save("event", o.event.id, patch)
    }
    /// Changes this occurrence and all after it.
    @discardableResult func changeRest(_ o: Occurrence, _ change: Record, whole: Record = [:]) -> Bool {
        let split = EventSeries.changeFrom(o, change)
        let start = split.start.merging(whole) { _, new in new }
        let end = split.end.map { $0.merging(whole) { _, new in new } }
        return perform(["event"]) {
            if let end {
                try db.saveEach("event", [(id: nil, patch: start), (id: o.event.id, patch: end)])
            } else {
                _ = try db.save("event", id: o.event.id, start)
            }
        }
    }
    @discardableResult func removeRest(_ o: Occurrence) -> Bool {
        if let end = EventSeries.changeFrom(o).end { return save("event", o.event.id, end) }
        return perform(["event"]) { try db.delete("event", id: o.event.id) }
    }
    /// Sessions on one day, earliest first.
    func sessions(on day: String) -> [Occurrence] {
        records("event").flatMap { EventSeries.occurrences($0, from: day, to: day) }.sorted { ($0.start ?? -1, $0.id) < ($1.start ?? -1, $1.id) }
    }
}

/// Anything that shows on the calendar. Only sessions are stored for it; the rest is drawn from its own rows.
struct CalendarItem: Identifiable, Equatable {
    enum Kind: Int { case exam, session, task, goal }
    var id: String
    var kind: Kind
    var row: Row
    var date: String
    /// Minutes from midnight; nil = no set time.
    var start: Int?
    var minutes: Int
    var title: String
    var color: String
    var occurrence: Occurrence?
    /// A repeat of an open task that doesn't exist yet.
    var later = false
    var done = false
}

/// Focus on the timer, one band per sitting.
struct FocusBand: Identifiable, Equatable {
    var id: String
    var start: Int
    var minutes: Int
    var subject: String
    var task: String
    var color: String
}

extension AppModel {
    /// An hour for a quiz, two for the rest, until the exam says otherwise.
    static func examMinutes(_ exam: Row) -> Int { exam.data["duration_min"]?.int ?? (exam["kind"] == "quiz" ? 60 : 120) }

    /// Everything with a date between two days, by day: untimed first, then by time.
    func calendar(from: String, to: String, today: String = Dates.day()) -> [String: [CalendarItem]] {
        let colors = Dictionary(records("subject").map { ($0.id, $0["color"]) }, uniquingKeysWith: { a, _ in a })
        func color(_ row: Row) -> String { colors[row["subject_id"]] ?? "sand" }
        var out: [CalendarItem] = []
        for event in records("event") {
            for o in EventSeries.occurrences(event, from: from, to: to) {
                out.append(CalendarItem(id: o.id, kind: .session, row: event, date: o.date, start: o.start, minutes: o.minutes, title: o.title, color: color(event), occurrence: o))
            }
        }
        for task in records("task") where !task["due_date"].isEmpty && task["due_date"] <= to {
            let due = task["due_date"], done = task.data.flag("done")
            let length = max(task.data.int("estimate_min"), 0) == 0 ? 30 : task.data.int("estimate_min")
            func add(_ id: String, _ day: String, _ title: String, later: Bool) {
                out.append(CalendarItem(id: id, kind: .task, row: task, date: day, start: DayTime.minutes(task["due_time"]), minutes: length,
                                        title: title, color: color(task), later: later, done: done && !later))
            }
            if due >= from { add(task.id, due, task["title"], later: false) }
            let keys = done ? [] : RepeatRule.days(of: task)
            let weekdays: Set<Int> = Set(RepeatRule.week.filter { keys.contains($0.key) }.map(\.weekday))
            guard !weekdays.isEmpty, let start = DayNumber.of(due), let end = DayNumber.of(to), let now = DayNumber.of(today), start < end else { continue }
            var title = task["title"]
            // Completing a late task skips the days already missed, without counting them.
            for number in (start + 1)...end where number >= now && weekdays.contains(DayNumber.weekday(number)) {
                if task.data.flag("increment") { title = Database.bumpLastNumber(title) }
                let day = DayNumber.text(number)
                if day >= from { add("\(task.id)@\(day)", day, title, later: true) }
            }
        }
        for exam in records("exam") where exam["date"] >= from && exam["date"] <= to && exam["status"] != "cancelled" {
            out.append(CalendarItem(id: exam.id, kind: .exam, row: exam, date: exam["date"], start: DayTime.minutes(exam["time"]), minutes: Self.examMinutes(exam),
                                    title: exam["title"], color: color(exam), done: exam["status"] != "upcoming"))
        }
        for goal in records("goal") where goal["target_date"] >= from && goal["target_date"] <= to {
            out.append(CalendarItem(id: goal.id, kind: .goal, row: goal, date: goal["target_date"], minutes: 0, title: goal["title"], color: "butter", done: goal["status"] == "achieved"))
        }
        out.sort { ($0.start ?? -1, $0.done ? 1 : 0, $0.kind.rawValue, $0.id) < ($1.start ?? -1, $1.done ? 1 : 0, $1.kind.rawValue, $1.id) }
        return Dictionary(grouping: out, by: \.date)
    }

    /// Reviews waiting on a day. What is overdue waits today.
    func reviews(on day: String, today: String = Dates.day()) -> Int {
        if day < today { return 0 }
        if day == today { return dueTotal }
        return (records("mistake") + records("flashcard")).filter { $0["status"] != "mastered" && $0["next_review_at"].prefix(10) == day }.count
    }

    /// The same work with a short break in between belongs together.
    func focusBands(on day: String, gap: Int = 12) -> [FocusBand] {
        var out: [FocusBand] = []
        let sessions = records("focus_session").filter { $0["kind"] != "break" && Dates.activityDay($0["started_at"]) == day }.sorted { $0["started_at"] < $1["started_at"] }
        for s in sessions {
            guard let at = Dates.parseStamp(s["started_at"]) else { continue }
            let clock = Dates.calendar.dateComponents([.hour, .minute], from: at)
            let start = (clock.hour ?? 0) * 60 + (clock.minute ?? 0)
            let length = min(24 * 60 - start, s.data.int("duration_sec") / 60)
            if let last = out.last, last.subject == s["subject_id"], last.task == s["task_id"], start - (last.start + last.minutes) <= gap {
                out[out.count - 1].minutes = max(last.minutes, start + length - last.start)
            } else {
                out.append(FocusBand(id: s.id, start: start, minutes: length, subject: s["subject_id"], task: s["task_id"], color: subject(s["subject_id"])?["color"] ?? "sand"))
            }
        }
        return out
    }
}
