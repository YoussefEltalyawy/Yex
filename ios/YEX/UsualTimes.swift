import Foundation

/// What similar work took before, from focus sessions; mirrors src/lib/usual.ts. Silent until there are three finished examples.
struct UsualTimes {
    struct Usual: Equatable {
        var min: Double
        var times: Int
        /// Round numbers: "1h 50m", never a false "1h 48m".
        var text: String { fmtMinutes(min >= 20 ? (min / 5).rounded() * 5 : Swift.max(1, min)) }
    }
    private struct Sample { var task: String; var min: Double; var at: String }
    private struct Spent { var sec = 0.0; var at = ""; var parts: [String: Double] = [:] }

    static let least = 3
    /// Older ones are left out, so the answer follows how the student works now.
    static let recent = 10
    private var buckets: [String: [Sample]] = [:]

    init(tasks: [Row], sessions: [Row]) {
        let byID = Dictionary(tasks.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        var spent: [String: Spent] = [:]
        for s in sessions where s["kind"] == "focus" {
            let id = s["task_id"]
            guard !id.isEmpty, byID[id] != nil else { continue }
            var row = spent[id] ?? Spent()
            row.sec += s.data["duration_sec"]?.number ?? 0
            row.at = Swift.max(row.at, s["started_at"])
            for part in s.data.values("parts").map(\.object) {
                row.parts[part.text("id"), default: 0] += part["sec"]?.number ?? 0
            }
            spent[id] = row
        }
        for (id, row) in spent {
            guard let task = byID[id] else { continue }
            let done = task.data.flag("done")
            if done, row.sec >= 120 { buckets[Self.taskKey(task["subject_id"], task["title"]), default: []].append(Sample(task: id, min: row.sec / 60, at: row.at)) }
            for sub in Subtask.list(task.data.values("subtasks")) {
                let sec = row.parts[sub.id] ?? 0
                // An unfinished part says nothing about how long it takes.
                guard sub.done || done, sec >= 120 else { continue }
                let sample = Sample(task: id, min: sec / 60, at: row.at)
                buckets[Self.partKey(task["subject_id"], sub.title, series: Self.series(task["title"])), default: []].append(sample)
                buckets[Self.partKey(task["subject_id"], sub.title, series: ""), default: []].append(sample)
            }
        }
    }

    func task(id: String = "", subject: String, title: String) -> Usual? {
        summary(Self.taskKey(subject, title), except: id)
    }
    /// The same part of the same kind of task, or else of anything in the subject.
    func part(_ part: String, id: String = "", subject: String, title: String) -> Usual? {
        summary(Self.partKey(subject, part, series: Self.series(title)), except: id) ?? summary(Self.partKey(subject, part, series: ""), except: id)
    }

    private func summary(_ key: String, except id: String) -> Usual? {
        let samples = (buckets[key] ?? []).filter { $0.task != id }.sorted { $0.at < $1.at }.suffix(Self.recent)
        guard samples.count >= Self.least else { return nil }
        let sorted = samples.map(\.min).sorted()
        let mid = sorted.count / 2
        return Usual(min: sorted.count % 2 == 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2, times: sorted.count)
    }

    private static func taskKey(_ subject: String, _ title: String) -> String { "task|\(subject)|\(series(title))" }
    private static func partKey(_ subject: String, _ part: String, series: String) -> String { "part|\(subject)|\(series)|\(clean(part))" }
    private static func clean(_ s: String) -> String {
        s.precomposedStringWithCompatibilityMapping.lowercased().split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }
    private static func isDigit(_ c: Character) -> Bool { c.unicodeScalars.first?.properties.generalCategory == .decimalNumber }

    /// "Physics lecture 12: Induction" and "Physics lecture 13" are the same kind of work: what comes before the number.
    static func series(_ title: String) -> String {
        let t = clean(title)
        guard let at = t.firstIndex(where: isDigit) else { return t }
        var head = t[..<at]
        while let last = head.last, last.isWhitespace || "-–—:#.,(".contains(last) { head = head.dropLast() }
        if !head.isEmpty { return String(head) }
        var out = "", inNumber = false
        for c in t {
            if !isDigit(c) { out.append(c); inNumber = false }
            else if !inNumber { out.append("#"); inNumber = true }
        }
        return out
    }
}
