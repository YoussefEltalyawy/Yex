import Foundation

let defaultExamDate = "2027-06-05"
let defaultStartDate = "2026-09-26"
let countdownLines = [
    "Do it for future you.",
    "Do it for younger you.",
    "Do it for your mom.",
    "Do it for your dad.",
    "It's always darkest before dawn.",
    "Per aspera ad astra.",
    "One page at a time.",
    "The pain of discipline, or the pain of regret.",
    "Nobody is coming. It's on you — and you can.",
    "Someday, these will be the good old days.",
    "The dawn is already on its way.",
]

/// Shared container between the app and its widget extension.
enum AppGroup {
    static let base = "group.app.yex.companion"
    /// SideStore/AltStore append the team ID to group IDs and list the real ones in `ALTAppGroups`.
    static var identifiers: [String] {
        let alt = (Bundle.main.object(forInfoDictionaryKey: "ALTAppGroups") as? [String]) ?? []
        return alt.filter { $0.hasPrefix(base) } + alt.filter { !$0.hasPrefix(base) } + [base]
    }
    static var container: URL? {
        for id in identifiers {
            if let url = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: id) { return url }
        }
        return nil
    }
}

/// Local-day math for widgets (Saturday-first Gregorian, like the app).
enum DayMath {
    static let calendar: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.firstWeekday = 7
        return c
    }()
    private static let format: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.calendar = Calendar(identifier: .gregorian)
        f.timeZone = .autoupdatingCurrent
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()
    static func day(_ date: Date) -> String { format.string(from: date) }
    static func parse(_ day: String) -> Date? { format.date(from: String(day.prefix(10))) }
    static func distance(_ a: Date, _ b: Date) -> Int {
        calendar.dateComponents([.day], from: calendar.startOfDay(for: a), to: calendar.startOfDay(for: b)).day ?? 0
    }
    static func relative(_ day: String, from now: Date) -> String {
        guard let d = parse(day) else { return "" }
        let n = distance(now, d)
        switch n {
        case 0: return "Today"
        case 1: return "Tomorrow"
        case -1: return "Yesterday"
        case 2...: return "in \(n) days"
        default: return "\(-n) days ago"
        }
    }
}

/// Small, read-only copy of what the widgets show. Written by the app, read by the widget extension.
struct WidgetSnapshot: Codable, Equatable {
    struct TaskItem: Codable, Equatable, Identifiable {
        var id: String
        var title: String
        var due: String
        var priority: String
        var subject: String
        var color: String
    }
    struct ExamItem: Codable, Equatable, Identifiable {
        var id: String
        var title: String
        var kind: String
        var subject: String
        var color: String
        var date: String
        var time: String
    }
    struct Countdown: Equatable {
        var daysLeft: Int
        var progress: Double
        var over: Bool
        var line: String
    }

    var name = ""
    var examDate = defaultExamDate
    var startDate = defaultStartDate
    var palette = "Navy & Cream"
    /// Open tasks that have a due date, earliest first.
    var tasks: [TaskItem] = []
    /// Tasks completed per local day (recent days only).
    var doneByDay: [String: Int] = [:]
    /// Upcoming exams, earliest first.
    var exams: [ExamItem] = []
    /// Unmastered mistakes keyed by their next review day.
    var reviewsByDay: [String: Int] = [:]

    func tasks(on day: String) -> [TaskItem] { tasks.filter { !$0.due.isEmpty && $0.due <= day } }
    func exams(from day: String) -> [ExamItem] { exams.filter { $0.date >= day } }
    func reviewsDue(on day: String) -> Int { reviewsByDay.reduce(0) { $1.key <= day ? $0 + $1.value : $0 } }
    func countdown(at date: Date) -> Countdown {
        let exam = DayMath.parse(examDate) ?? DayMath.parse(defaultExamDate) ?? date
        let start = DayMath.parse(startDate) ?? DayMath.parse(defaultStartDate) ?? date
        let left = DayMath.distance(date, exam)
        let total = max(1, DayMath.distance(start, exam))
        let progress = Double(min(total, max(0, DayMath.distance(start, date)))) / Double(total)
        let hours = Int(date.timeIntervalSince1970 / 3600)
        return Countdown(daysLeft: left, progress: progress, over: left < 0,
                         line: left < 0 ? "Go write the ending you want." : countdownLines[((hours % countdownLines.count) + countdownLines.count) % countdownLines.count])
    }

    static let fileName = "widget-snapshot.json"
    static func load(from container: URL? = AppGroup.container) -> WidgetSnapshot? {
        guard let url = container?.appendingPathComponent(fileName), let data = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(WidgetSnapshot.self, from: data)
    }
    @discardableResult func save(to container: URL? = AppGroup.container) -> Bool {
        guard let url = container?.appendingPathComponent(Self.fileName), let data = try? JSONEncoder().encode(self) else { return false }
        return (try? data.write(to: url, options: .atomic)) != nil
    }
}
