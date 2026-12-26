import SwiftUI
import UserNotifications

/// Local reminders, rebuilt from current data whenever exams, sessions, tasks or reviews change.
enum Reminders {
    static let prefix = "yex."
    /// How long before a session its reminder comes, until the setting says otherwise. Enough to get to a centre.
    static let sessionLead = 30
    static func enabled(_ key: String) -> Bool { UserDefaults.standard.object(forKey: key) as? Bool ?? true }
    static func minutes(_ key: String, _ fallback: Int) -> Int { UserDefaults.standard.object(forKey: key) as? Int ?? fallback }

    final class Delegate: NSObject, UNUserNotificationCenterDelegate {
        func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
            [.banner, .list, .sound]
        }
    }
    static let delegate = Delegate()

    @MainActor static func requests(_ model: AppModel, now: Date = Date()) -> [UNNotificationRequest] {
        var out: [UNNotificationRequest] = []
        func add(_ id: String, _ day: String, _ minute: Int, _ title: String, _ body: String) {
            guard let date = Dates.parseDay(day) else { return }
            var c = Dates.calendar.dateComponents([.year, .month, .day], from: date)
            c.hour = minute / 60; c.minute = minute % 60
            guard let fire = Dates.calendar.date(from: c), fire > now else { return }
            let content = UNMutableNotificationContent()
            content.title = title; content.body = body; content.sound = .default
            content.threadIdentifier = id.components(separatedBy: ".").dropFirst().first ?? "yex"
            out.append(UNNotificationRequest(identifier: prefix + id, content: content, trigger: UNCalendarNotificationTrigger(dateMatching: c, repeats: false)))
        }
        let days = (0..<7).map { Dates.day(Dates.add($0, to: now)) }
        if enabled("notify.exams") {
            let tomorrowEnd = Dates.day(Dates.add(8, to: now))
            for e in model.records("exam") where e["status"] == "upcoming" && e.data["remind"]?.bool != false && e["date"] >= days[0] && e["date"] <= tomorrowEnd {
                let kind = pretty(e["kind"].isEmpty ? "exam" : e["kind"])
                let body = kind + (e["time"].isEmpty ? "" : " at \(model.time(e["time"]))") + ". " + (e["scope"].isEmpty ? "Good luck!" : "Covers: \(e["scope"])")
                let before = Dates.day(Dates.add(-1, to: Dates.parseDay(e["date"]) ?? now))
                add("exam.\(e.id).before", before, 18 * 60, "Tomorrow: \(e["title"])", body)
                add("exam.\(e.id).day", e["date"], 7 * 60, "Today: \(e["title"])", body)
            }
        }
        if enabled("notify.sessions") {
            let lead = minutes("notify.sessionLead", sessionLead)
            // One day further: just after midnight is still reminded the evening before.
            let end = Dates.day(Dates.add(days.count, to: now))
            for event in model.records("event") {
                let subject = model.title("subject", event["subject_id"])
                for o in EventSeries.occurrences(event, from: days[0], to: end) {
                    guard let start = o.start else { continue }
                    let early = start < lead
                    let details = ["Starts at \(model.time(o.time))", o.title.localizedCaseInsensitiveContains(subject) ? "" : subject, event["location"]]
                    add("session.\(o.id)", early ? DayNumber.shift(o.date, -1) : o.date, early ? start - lead + 24 * 60 : start - lead,
                        o.title, details.filter { !$0.isEmpty }.joined(separator: " · "))
                }
            }
        }
        if enabled("notify.reviews") {
            let open = (model.records("mistake") + model.records("flashcard")).filter { $0["status"] != "mastered" && !$0["next_review_at"].isEmpty }
            let at = minutes("notify.reviewTime", 20 * 60)
            for d in days {
                let n = open.filter { $0["next_review_at"] <= d }.count
                if n > 0 { add("review.\(d)", d, at, "\(n) item\(n == 1 ? "" : "s") to review", "A few minutes now keeps them from coming back.") }
            }
        }
        if enabled("notify.tasks") {
            let open = model.records("task").filter { !$0.data.flag("done") && !$0["due_date"].isEmpty }
            let at = minutes("notify.taskTime", 8 * 60)
            for d in days {
                let due = open.filter { d == days[0] ? $0["due_date"] <= d : $0["due_date"] == d }
                guard !due.isEmpty else { continue }
                let titles = due.prefix(3).map { $0["title"] }.joined(separator: ", ") + (due.count > 3 ? " and \(due.count - 3) more" : "")
                add("tasks.\(d)", d, at, "\(due.count) task\(due.count == 1 ? "" : "s") for today", titles)
            }
        }
        return Array(out.sorted { ($0.trigger as? UNCalendarNotificationTrigger)?.nextTriggerDate() ?? .distantFuture < ($1.trigger as? UNCalendarNotificationTrigger)?.nextTriggerDate() ?? .distantFuture }.prefix(60))
    }

    @MainActor static func reschedule(_ model: AppModel) async {
        let center = UNUserNotificationCenter.current()
        var status = await center.notificationSettings().authorizationStatus
        if status == .notDetermined {
            _ = try? await center.requestAuthorization(options: [.alert, .sound, .badge])
            status = await center.notificationSettings().authorizationStatus
        }
        let pending = await center.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix(prefix) }
        center.removePendingNotificationRequests(withIdentifiers: pending)
        guard status == .authorized || status == .provisional || status == .ephemeral else { return }
        for r in requests(model) { try? await center.add(r) }
    }
}

struct NotificationSettings: View {
    @Environment(AppModel.self) private var model
    @Environment(\.theme) private var theme
    @Environment(\.scenePhase) private var phase
    @AppStorage("notify.exams") private var exams = true
    @AppStorage("notify.sessions") private var sessions = true
    @AppStorage("notify.sessionLead") private var sessionLead = Reminders.sessionLead
    @AppStorage("notify.reviews") private var reviews = true
    @AppStorage("notify.tasks") private var tasks = true
    @AppStorage("notify.reviewTime") private var reviewTime = 20 * 60
    @AppStorage("notify.taskTime") private var taskTime = 8 * 60
    @State private var status: UNAuthorizationStatus?
    @State private var pending = 0
    var body: some View {
        SubPage(title: "Notifications") {
            if status == .denied {
                Card {
                    Label("Notifications are off for YEX", systemImage: "bell.slash").font(.subheadline.weight(.semibold))
                    Text("Turn them on in iOS Settings to get reminders.").font(.caption).foregroundStyle(theme.muted)
                    Button("Open Settings") { if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) } }.yexButton(prominent: true)
                }
            }
            Card {
                Toggle(isOn: $exams) { label("Exams", "Day before at \(DayTime.hour(18, twelve: model.twelveHour)) and the morning of at \(DayTime.hour(7, twelve: model.twelveHour))", "calendar", "rose") }
                Divider()
                Toggle(isOn: $sessions) { label("Sessions", "Before each session or event with a set time", "clock", "sky") }
                if sessions {
                    LabeledContent("Remind me") {
                        Picker("Remind me", selection: $sessionLead) {
                            ForEach([0, 5, 10, 15, 30, 45, 60, 90, 120], id: \.self) { Text($0 == 0 ? "At the start" : "\(fmtMinutes(Double($0))) before").tag($0) }
                        }
                        .labelsHidden()
                    }
                    .font(.subheadline).padding(.leading, 44)
                }
                Divider()
                Toggle(isOn: $reviews) { label("Due reviews", "When flashcards or mistakes are due", "brain.head.profile", "lilac") }
                if reviews { time("Remind at", $reviewTime) }
                Divider()
                Toggle(isOn: $tasks) { label("Today's tasks", "Morning list of tasks due", "checklist", "mint") }
                if tasks { time("Remind at", $taskTime) }
            }
            .animation(.snappy(duration: 0.3), value: [sessions, reviews, tasks])
            Text(pending == 0 ? "No reminders scheduled." : "\(pending) reminder\(pending == 1 ? "" : "s") scheduled for the next week.")
                .font(.caption).foregroundStyle(theme.muted).frame(maxWidth: .infinity)
        }
        .task(id: "\(exams)\(sessions)\(sessionLead)\(reviews)\(tasks)\(reviewTime)\(taskTime)\(phase == .active)") {
            await Reminders.reschedule(model)
            status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
            pending = await UNUserNotificationCenter.current().pendingNotificationRequests().filter { $0.identifier.hasPrefix(Reminders.prefix) }.count
        }
    }
    private func label(_ title: String, _ detail: String, _ icon: String, _ color: String) -> some View {
        HStack(spacing: 12) {
            Tile(icon: icon, color: color, size: 32)
            VStack(alignment: .leading, spacing: 1) {
                Text(title).font(.subheadline.weight(.medium))
                Text(detail).font(.caption).foregroundStyle(theme.muted)
            }
        }
    }
    private func time(_ title: String, _ minutes: Binding<Int>) -> some View {
        TimeField(title: title, minutes: minutes).font(.subheadline).padding(.leading, 44)
    }
}
