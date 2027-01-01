import Foundation

let defaultExamDate = "2027-06-05"
let defaultStartDate = "2026-09-26"
let countdownLines = [
    "It's always darkest before dawn.",
    "Per aspera ad astra.",
    "Aim where nobody thinks you can reach.",
    "The summit is taken, never given.",
    "Make this the year they tell stories about.",
    "You were not built for average.",
    "Outwork every doubt they ever had.",
    "Burn now. Shine for a lifetime.",
    "Let your result do the talking.",
    "Someone has to be first. Why not you?",
    "Leave nothing on the page but greatness.",
]

func fmtMinutes(_ m: Double) -> String {
    guard m.isFinite, m > 0 else { return "0m" }
    let total = Int(m.rounded())
    if total < 60 { return "\(total)m" }
    return total % 60 == 0 ? "\(total / 60)h" : "\(total / 60)h \(total % 60)m"
}

/// Shared container between the app and its widget extension.
enum AppGroup {
    static let base = "group.app.yex.companion"
    /// Whoever signs the app renames the group. The app and its widgets must try the names in the same order.
    static let identifiers: [String] = {
        let alt = (Bundle.main.object(forInfoDictionaryKey: "ALTAppGroups") as? [String]) ?? []
        let profile = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision").flatMap { try? Data(contentsOf: $0) }
        return AppGroup.names(alt: alt, bundleID: Bundle.main.bundleIdentifier, profile: profile)
    }()
    /// SideStore and AltStore list the real names in `ALTAppGroups`. iLoader only names the group after the app's
    /// new bundle ID ("app.yex.companion.TEAMID"). Any other signer's names are in the profile it signed with.
    static func names(alt: [String], bundleID: String?, profile: Data?) -> [String] {
        var ids = alt.filter { $0.hasPrefix(base) } + alt.filter { !$0.hasPrefix(base) }
        if let bundleID {
            let widgets = ".widgets"
            ids.append("group." + (bundleID.hasSuffix(widgets) ? String(bundleID.dropLast(widgets.count)) : bundleID))
        }
        ids += profile.map(groups(inProfile:)) ?? []
        ids.append(base)
        var seen = Set<String>()
        return ids.filter { seen.insert($0).inserted }
    }
    /// A provisioning profile is a property list inside a signed envelope.
    static func groups(inProfile data: Data) -> [String] {
        guard let start = data.range(of: Data("<?xml".utf8)),
              let end = data.range(of: Data("</plist>".utf8), in: start.lowerBound..<data.endIndex),
              let plist = try? PropertyListSerialization.propertyList(from: data.subdata(in: start.lowerBound..<end.upperBound), format: nil) as? [String: Any],
              let entitlements = plist["Entitlements"] as? [String: Any],
              let groups = entitlements["com.apple.security.application-groups"] as? [String] else { return [] }
        return groups.sorted()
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
    struct FocusSlice: Codable, Equatable {
        var subject: String
        var color: String
        var minutes: Double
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
    /// Focus minutes (breaks excluded) per local day, last 60 days. Logged on the PC and synced.
    var focusByDay: [String: Double] = [:]
    var sessionsByDay: [String: Int] = [:]
    /// Today's focus split by subject, largest first.
    var focusSubjectsByDay: [String: [FocusSlice]] = [:]

    func tasks(on day: String) -> [TaskItem] { tasks.filter { !$0.due.isEmpty && $0.due <= day } }
    func exams(from day: String) -> [ExamItem] { exams.filter { $0.date >= day } }
    func reviewsDue(on day: String) -> Int { reviewsByDay.reduce(0) { $1.key <= day ? $0 + $1.value : $0 } }
    func focusMinutes(on day: String) -> Double { focusByDay[day] ?? 0 }
    /// The 7 days ending on `date`, oldest first.
    func focusWeek(endingAt date: Date) -> [(day: String, minutes: Double)] {
        (0..<7).map { i in
            let d = DayMath.day(DayMath.calendar.date(byAdding: .day, value: i - 6, to: date) ?? date)
            return (d, focusMinutes(on: d))
        }
    }
    /// Consecutive days with focus, counting from today (or yesterday if nothing yet today), like Stats.
    func focusStreak(at date: Date) -> Int {
        func day(_ n: Int) -> String { DayMath.day(DayMath.calendar.date(byAdding: .day, value: n, to: date) ?? date) }
        var n = focusMinutes(on: day(0)) > 0 ? 0 : -1, streak = 0
        while focusMinutes(on: day(n)) > 0 { streak += 1; n -= 1 }
        return streak
    }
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
