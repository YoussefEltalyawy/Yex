import SwiftUI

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

struct HomePage: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.theme) private var theme
    var onTab: (String) -> Void
    private var today: String { Dates.day() }
    private var greeting: String {
        let h = Calendar.current.component(.hour, from: Date())
        let base = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"
        let name = model.stringSetting("profile.name", "")
        return name.isEmpty ? base : "\(base), \(name)"
    }
    var body: some View {
        let todays = model.records("task").filter { !$0.data.flag("done") && !$0["due_date"].isEmpty && $0["due_date"] <= today }
        let exams = model.records("exam").filter { $0["status"] == "upcoming" && $0["date"] >= today }.sorted { $0["date"] < $1["date"] }
        let focusMin = model.records("focus_session").filter { Dates.activityDay($0["started_at"]) == today && $0["kind"] != "break" }
            .reduce(0) { $0 + $1.data.int("duration_sec") } / 60
        Page(eyebrow: Date().formatted(.dateTime.weekday(.wide).month(.wide).day().locale(Locale(identifier: "en_US_POSIX"))), title: greeting, subtitle: "Here's your day at a glance.") {
            CountdownCard().onTapGesture { onTab("settings") }
            HStack(spacing: 12) {
                StatTile(value: "\(focusMin)", label: "Focus min today", icon: "timer", color: "teal").onTapGesture { onTab("focus") }
                StatTile(value: "\(model.dueReviews.count)", label: "Reviews due", icon: "arrow.triangle.2.circlepath", color: "lilac").onTapGesture { onTab("study") }
            }
            Card {
                HStack { SectionTitle(title: "Today", icon: "checkmark.circle"); Spacer(); Button("All tasks") { onTab("tasks") }.font(.caption.weight(.semibold)) }
                if todays.isEmpty {
                    Text("Nothing due today. Add a task or enjoy the calm.").font(.subheadline).foregroundStyle(theme.muted)
                } else {
                    ForEach(todays.prefix(6)) { t in TaskRow(task: t, compact: true) }
                }
            }
            VStack(alignment: .leading, spacing: 10) {
                HStack { SectionTitle(title: "Upcoming exams", icon: "calendar"); Spacer(); Button("Exams") { onTab("exams") }.font(.caption.weight(.semibold)) }
                if exams.isEmpty {
                    EmptyCard(title: "No upcoming exams", detail: "Add quizzes, trials and exams in the Exams tab.", icon: "calendar", color: "peach")
                } else {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 12) {
                            ForEach(exams.prefix(8)) { e in
                                Card {
                                    HStack(spacing: 12) {
                                        DateTile(day: e["date"])
                                        VStack(alignment: .leading, spacing: 4) {
                                            RowText(value: e["title"]).font(.subheadline.weight(.semibold)).lineLimit(2)
                                            Text(model.subject(e["subject_id"])?["name"] ?? pretty(e["kind"])).font(.caption).foregroundStyle(theme.muted)
                                            DayPill(day: e["date"])
                                        }
                                    }
                                }.frame(width: 250)
                            }
                        }.padding(.vertical, 4)
                    }.scrollClipDisabled()
                }
            }
            Card {
                HStack(spacing: 12) {
                    Tile(icon: "arrow.triangle.2.circlepath", color: "lilac")
                    VStack(alignment: .leading, spacing: 3) {
                        Text("Spaced review").font(.subheadline.weight(.semibold))
                        Text(model.dueReviews.isEmpty ? "All caught up. Mistakes come back on 1, 3, 7, 14, 30, 60 days." : "\(model.dueReviews.count) mistake\(model.dueReviews.count == 1 ? "" : "s") ready to review.")
                            .font(.caption).foregroundStyle(theme.muted)
                    }
                    Spacer()
                    if !model.dueReviews.isEmpty { Button("Review") { onTab("study") }.yexButton(prominent: true) }
                }
            }
        }
    }
}

struct StatTile: View {
    @Environment(\.theme) private var theme
    var value: String
    var label: String
    var icon: String
    var color: String
    var body: some View {
        Card {
            Tile(icon: icon, color: color)
            Text(value).font(.system(size: 30, weight: .semibold, design: .serif)).monospacedDigit().contentTransition(.numericText())
            Text(label).font(.caption).foregroundStyle(theme.muted)
        }
    }
}

struct CountdownCard: View {
    @EnvironmentObject private var model: AppModel
    @State private var line = Int.random(in: 0..<countdownLines.count)
    private let cream = Color(hex: 0xF2EED8)
    var body: some View {
        let exam = Dates.parseDay(model.stringSetting("thanaweya.exam_date", defaultExamDate)) ?? Date()
        let start = Dates.parseDay(model.stringSetting("thanaweya.start_date", defaultStartDate)) ?? Date()
        let left = Dates.distance(Date(), exam)
        let total = max(1, Dates.distance(start, exam))
        let elapsed = min(total, max(0, Dates.distance(start, Date())))
        let progress = Double(elapsed) / Double(total)
        let over = left < 0
        ZStack(alignment: .topLeading) {
            LinearGradient(colors: [Color(hex: 0x060B18), Color(hex: 0x0A1122), Color(hex: 0x101A33)], startPoint: .top, endPoint: .bottom)
            Starfield().allowsHitTesting(false)
            RadialGradient(colors: [Color(red: 240/255, green: 196/255, blue: 120/255).opacity(0.5), Color(red: 214/255, green: 150/255, blue: 90/255).opacity(0.22), .clear],
                           center: UnitPoint(x: 0.5, y: 1.08), startRadius: 0, endRadius: 260)
                .opacity(0.08 + progress * 0.55)
            VStack(alignment: .leading, spacing: 10) {
                Text("COUNTDOWN TO THANAWEYA AMMA").font(.caption2.weight(.semibold)).tracking(2).foregroundStyle(Color(hex: 0xECE9CB).opacity(0.55))
                if over {
                    Text("The dawn is here.").font(.system(size: 40, design: .serif)).foregroundStyle(cream)
                } else {
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Text("\(left)").font(.system(size: 64, design: .serif)).monospacedDigit().foregroundStyle(cream).contentTransition(.numericText())
                        Text(left == 1 ? "day left" : "days left").font(.system(size: 20, design: .serif)).italic().foregroundStyle(Color(hex: 0xECE9CB).opacity(0.75))
                    }
                }
                Text(over ? "Go write the ending you want." : countdownLines[line])
                    .font(.system(size: 15.5, design: .serif)).italic().foregroundStyle(Color(hex: 0xECE9CB).opacity(0.85))
                    .id(line).transition(.opacity.combined(with: .move(edge: .bottom)))
                Spacer(minLength: 6)
                GeometryReader { g in
                    ZStack(alignment: .leading) {
                        Capsule().fill(Color.white.opacity(0.10)).frame(height: 4)
                        Capsule().fill(LinearGradient(colors: [Color(hex: 0xECE9CB).opacity(0.5), Color(red: 240/255, green: 196/255, blue: 120/255)], startPoint: .leading, endPoint: .trailing))
                            .frame(width: max(6, g.size.width * progress), height: 4)
                        Circle().fill(cream).frame(width: 11, height: 11).shadow(color: Color(red: 240/255, green: 196/255, blue: 120/255), radius: 6)
                            .offset(x: max(0, g.size.width * progress - 5.5))
                    }
                }.frame(height: 12)
                HStack {
                    Text("\(Int((progress * 100).rounded()))% of the road behind you")
                    Spacer()
                    Text(over ? "You made it." : "\(100 - Int((progress * 100).rounded()))% to dawn")
                }.font(.caption2).foregroundStyle(Color(hex: 0xECE9CB).opacity(0.6))
            }.padding(22)
        }
        .frame(height: 270)
        .clipShape(RoundedRectangle(cornerRadius: 26))
        .shadow(color: .black.opacity(0.18), radius: 14, y: 6)
        .accessibilityElement(children: .combine)
        .task {
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(7))
                withAnimation(.easeInOut(duration: 0.6)) { line = (line + 1) % countdownLines.count }
            }
        }
    }
}

struct Starfield: View {
    private struct Star { var x, y, r, phase, speed: Double }
    @State private var stars: [Star] = (0..<90).map { _ in
        Star(x: .random(in: 0...1), y: .random(in: 0...0.82), r: .random(in: 0.3...1.4), phase: .random(in: 0...(2 * .pi)), speed: .random(in: 0.4...1.5))
    }
    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 20)) { context in
            let t = context.date.timeIntervalSinceReferenceDate
            Canvas { ctx, size in
                for s in stars {
                    let a = 0.25 + 0.55 * (0.5 + 0.5 * sin(s.phase + t * s.speed))
                    let rect = CGRect(x: s.x * size.width - s.r, y: s.y * size.height - s.r, width: s.r * 2, height: s.r * 2)
                    ctx.fill(Path(ellipseIn: rect), with: .color(Color(hex: 0xF2EED8).opacity(a)))
                }
            }
        }
    }
}
