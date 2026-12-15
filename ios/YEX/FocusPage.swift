import SwiftUI

struct FocusPage: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.theme) private var theme
    private let modes = [("stopwatch", "Stopwatch"), ("pomodoro", "Pomodoro"), ("countdown", "Countdown"), ("flow", "Flow")]
    var body: some View {
        let t = model.timer
        let today = Dates.day()
        let sessions = model.records("focus_session").filter { Dates.activityDay($0["started_at"]) == today && $0["kind"] != "break" }
        let minutes = sessions.reduce(0) { $0 + $1.data.int("duration_sec") } / 60
        Page(eyebrow: "Focus", title: "Focus", subtitle: "\(minutes) min focused today · \(sessions.count) session\(sessions.count == 1 ? "" : "s")") {
            Segments(options: modes.map(\.1), selection: Binding(
                get: { modes.first { $0.0 == t.mode }?.1 ?? "Stopwatch" },
                set: { label in if let key = modes.first(where: { $0.1 == label })?.0, t.status == "idle" { model.focus("mode", mode: key) } }
            ))
            .disabled(t.status != "idle").opacity(t.status == "idle" ? 1 : 0.55)

            VStack(spacing: 10) {
                Text(phaseLabel(t)).font(.caption.weight(.semibold)).tracking(2).foregroundStyle(theme.muted)
                TimelineView(.periodic(from: .now, by: 0.25)) { _ in
                    Text(clock(t))
                        .font(.system(size: 84, weight: .regular, design: .serif)).monospacedDigit()
                        .contentTransition(.numericText(countsDown: t.limit != nil))
                        .lineLimit(1).minimumScaleFactor(0.5)
                        .accessibilityLabel("Timer \(clock(t))")
                }
                if t.mirrored && t.status != "idle" {
                    Label("Running on your PC", systemImage: "desktopcomputer").font(.caption).foregroundStyle(theme.muted)
                }
                if t.mode == "countdown" && t.status == "idle" {
                    Stepper("\(t.countdownMinutes) minutes", value: Binding(get: { model.timer.countdownMinutes }, set: { model.timer.countdownMinutes = $0 }), in: 1...180, step: 5)
                        .font(.subheadline).frame(maxWidth: 260)
                }
            }
            .frame(maxWidth: .infinity).padding(.vertical, 28)

            GlassGroup {
                HStack(spacing: 12) {
                    switch t.status {
                    case "running":
                        control("Pause", "pause.fill", prominent: true) { model.focus("pause") }
                        control("Finish", "flag.checkered") { model.focus("finish") }
                    case "paused":
                        control("Resume", "play.fill", prominent: true) { model.focus("resume") }
                        control("Finish", "flag.checkered") { model.focus("finish") }
                        control("Reset", "arrow.counterclockwise") { model.focus("reset") }
                    default:
                        control("Start", "play.fill", prominent: true) { model.focus("start", mode: t.mode) }
                    }
                }
            }
            .frame(maxWidth: .infinity)
            .animation(.spring(response: 0.38, dampingFraction: 0.78), value: t.status)

            Card {
                SectionTitle(title: "Working on", icon: "scope")
                Menu {
                    Button("Nothing in particular") { model.focus("set_task", task: nil, subject: t.subject) }
                    ForEach(model.records("task").filter { !$0.data.flag("done") }.prefix(30)) { task in
                        Button(task["title"]) { model.focus("set_task", task: task.id, subject: task["subject_id"].isEmpty ? t.subject : task["subject_id"]) }
                    }
                } label: { pickerRow("Task", t.task.map { model.title("task", $0) } ?? "None", "checkmark.circle") }
                Divider()
                Menu {
                    Button("No subject") { model.focus("set_task", task: t.task, subject: nil) }
                    ForEach(model.records("subject")) { s in Button(s["name"]) { model.focus("set_task", task: t.task, subject: s.id) } }
                } label: { pickerRow("Subject", t.subject.map { model.title("subject", $0) } ?? "None", "books.vertical") }
            }

            if !sessions.isEmpty {
                Card {
                    SectionTitle(title: "Today's sessions", icon: "clock")
                    ForEach(sessions.sorted { $0["started_at"] > $1["started_at"] }) { s in
                        HStack {
                            Text(Dates.parseStamp(s["started_at"])?.formatted(date: .omitted, time: .shortened) ?? "").monospacedDigit()
                            Text(pretty(s["mode"])).foregroundStyle(theme.muted)
                            if let sub = model.subject(s["subject_id"]) { Badge(title: sub["name"], color: sub["color"]) }
                            Spacer()
                            Text("\(max(1, s.data.int("duration_sec") / 60)) min").monospacedDigit()
                        }.font(.subheadline)
                    }
                }
            }
            Text("Per aspera ad astra").font(.system(.footnote, design: .serif)).italic().foregroundStyle(theme.muted).frame(maxWidth: .infinity).padding(.top, 8)
        }
    }
    private func pickerRow(_ title: String, _ value: String, _ icon: String) -> some View {
        HStack {
            Label(title, systemImage: icon).foregroundStyle(theme.ink)
            Spacer()
            Text(value.isEmpty ? "None" : value).foregroundStyle(theme.muted).lineLimit(1)
            Image(systemName: "chevron.up.chevron.down").font(.caption).foregroundStyle(theme.muted)
        }.font(.subheadline)
    }
    private func control(_ title: String, _ icon: String, prominent: Bool = false, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Label(title, systemImage: icon).font(.headline).padding(.horizontal, 10).padding(.vertical, 8)
        }
        .yexButton(prominent: prominent)
        .sensoryFeedback(.impact(weight: .medium), trigger: model.timer.status)
    }
    private func phaseLabel(_ t: FocusClock) -> String {
        switch t.mode {
        case "pomodoro": return (t.phase == "focus" ? "FOCUS" : t.phase == "long_break" ? "LONG BREAK" : "SHORT BREAK") + " · CYCLE \(t.cycle + 1)"
        case "countdown": return "COUNTDOWN"
        case "flow": return "FLOW"
        default: return "STOPWATCH"
        }
    }
    private func clock(_ t: FocusClock) -> String {
        let seconds = Int((t.limit.map { max(0, $0 - t.elapsed) } ?? t.elapsed).rounded(.down))
        let h = seconds / 3600, m = (seconds % 3600) / 60, s = seconds % 60
        return h > 0 ? String(format: "%d:%02d:%02d", h, m, s) : String(format: "%02d:%02d", m, s)
    }
}
