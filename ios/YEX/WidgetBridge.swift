import Foundation
import WidgetKit

/// Publishes a small snapshot to the App Group so the widget extension can render without opening the database.
@MainActor
enum WidgetBridge {
    private static var pending: Task<Void, Never>?
    private static var last: WidgetSnapshot?

    static func schedule(_ model: AppModel) {
        pending?.cancel()
        pending = Task { [weak model] in
            do { try await Task.sleep(for: .seconds(1)) } catch { return }
            if let model { publish(model) }
        }
    }

    static func publish(_ model: AppModel) {
        pending?.cancel()
        let snapshot = WidgetSnapshot(model: model)
        guard snapshot != last, snapshot.save() else { return }
        last = snapshot
        WidgetCenter.shared.reloadAllTimelines()
    }
}

extension WidgetSnapshot {
    @MainActor init(model: AppModel, now: Date = Date()) {
        let today = Dates.day(now)
        let horizon = Dates.day(Dates.add(7, to: now))
        let subjects = Dictionary(model.records("subject").map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        func subject(_ id: String) -> (String, String) {
            guard let s = subjects[id] else { return ("", "") }
            return (s["name"], s["color"])
        }
        name = model.stringSetting("profile.name", "")
        examDate = model.stringSetting("thanaweya.exam_date", defaultExamDate)
        startDate = model.stringSetting("thanaweya.start_date", defaultStartDate)
        palette = UserDefaults.standard.string(forKey: "palette") ?? "Navy & Cream"
        let allTasks = model.records("task")
        tasks = allTasks
            .filter { !$0.data.flag("done") && !$0["due_date"].isEmpty && $0["due_date"] <= horizon }
            .prefix(60)
            .map { t in
                let (name, color) = subject(t["subject_id"])
                return TaskItem(id: t.id, title: t["title"], due: t["due_date"], priority: t["priority"], subject: name, color: color)
            }
        let done = allTasks.filter { $0.data.flag("done") && Dates.activityDay($0["done_at"]) == today }.count
        doneByDay = done > 0 ? [today: done] : [:]
        exams = model.records("exam")
            .filter { $0["status"] == "upcoming" && $0["date"] >= today }
            .sorted { $0["date"] == $1["date"] ? $0["time"] < $1["time"] : $0["date"] < $1["date"] }
            .prefix(8)
            .map { e in
                let (name, color) = subject(e["subject_id"])
                return ExamItem(id: e.id, title: e["title"], kind: e["kind"], subject: name, color: color, date: e["date"], time: model.time(e["time"]))
            }
        var reviews: [String: Int] = [:]
        for m in model.records("mistake") + model.records("flashcard") where m["status"] != "mastered" && !m["next_review_at"].isEmpty {
            reviews[String(m["next_review_at"].prefix(10)), default: 0] += 1
        }
        reviewsByDay = reviews
        let since = Dates.day(Dates.add(-60, to: now))
        var focus: [String: Double] = [:], sessions: [String: Int] = [:], bySubject: [String: Double] = [:]
        for f in model.records("focus_session") where f["kind"] != "break" {
            let d = Dates.activityDay(f["started_at"])
            guard !d.isEmpty, d >= since else { continue }
            let minutes = Double(max(0, f.data.int("duration_sec"))) / 60
            focus[d, default: 0] += minutes
            sessions[d, default: 0] += 1
            if d == today { bySubject[f["subject_id"], default: 0] += minutes }
        }
        focusByDay = focus
        sessionsByDay = sessions
        let slices = bySubject.filter { $0.value > 0 }.sorted { $0.value > $1.value }.map { id, minutes in
            let (name, color) = subject(id)
            return FocusSlice(subject: name.isEmpty ? "No subject" : name, color: color.isEmpty ? "sand" : color, minutes: minutes)
        }
        focusSubjectsByDay = slices.isEmpty ? [:] : [today: slices]
    }
}
