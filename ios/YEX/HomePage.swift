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
    @Environment(AppModel.self) private var model
    @Environment(Router.self) private var router
    @Environment(\.theme) private var theme
    @State private var newTask = ""
    @State private var editing: Row?
    var body: some View {
        let today = Dates.day()
        let tasks = model.records("task").filter { !$0.data.flag("done") && !$0["due_date"].isEmpty && $0["due_date"] <= today }
        let doneToday = model.records("task").filter { $0.data.flag("done") && Dates.activityDay($0["done_at"]) == today }.count
        let exams = model.records("exam").filter { $0["status"] == "upcoming" && $0["date"] >= today }.sorted { $0["date"] < $1["date"] }
        let due = model.dueReviews.count
        Page(title: greeting, subtitle: Date().formatted(.dateTime.weekday(.wide).month(.wide).day().locale(Locale(identifier: "en_US_POSIX")))) {
            CountdownCard()

            SectionHeader(title: "Today", detail: tasks.isEmpty ? (doneToday > 0 ? "\(doneToday) done" : "") : "\(tasks.count) left") {
                Button("Plan") { router.plan = "Tasks"; router.tab = .plan }
            }
            VStack(spacing: 0) {
                ForEach(tasks.prefix(6)) { t in
                    TaskRow(task: t).padding(.horizontal, 14).padding(.vertical, 10)
                        .contentShape(Rectangle()).onTapGesture { editing = t }
                    Divider().padding(.leading, 48)
                }
                if tasks.count > 6 {
                    Button("\(tasks.count - 6) more in Plan") { router.plan = "Tasks"; router.tab = .plan }
                        .font(.subheadline).padding(.vertical, 10)
                    Divider().padding(.leading, 48)
                }
                HStack(spacing: 12) {
                    Image(systemName: "plus").font(.system(size: 15, weight: .semibold)).foregroundStyle(theme.muted).frame(width: 22)
                    TextField(tasks.isEmpty ? "Nothing due today. Add a task…" : "Add a task for today", text: $newTask)
                        .font(.subheadline).submitLabel(.done).onSubmit(addTask).textDirection(newTask)
                }
                .padding(.horizontal, 14).padding(.vertical, 12)
            }
            .background(theme.surface, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            .shadow(color: .black.opacity(theme.dark ? 0.25 : 0.05), radius: 10, y: 3)

            SectionHeader(title: "Upcoming exams", detail: exams.isEmpty ? "" : "\(exams.count)") {
                Button("All") { router.plan = "Exams"; router.tab = .plan }
            }
            if exams.isEmpty {
                EmptyLine(text: "No upcoming exams.", icon: "calendar")
            } else {
                ListCard(items: Array(exams.prefix(4))) { e in ExamLine(exam: e) }
            }

            if due > 0 {
                Button { router.review = .due } label: {
                    HStack(spacing: 12) {
                        Tile(icon: "brain.head.profile", color: "lilac", size: 34)
                        VStack(alignment: .leading, spacing: 1) {
                            Text("\(due) mistake\(due == 1 ? "" : "s") to review").font(.subheadline.weight(.semibold))
                            Text("Spaced review · a few minutes").font(.caption).foregroundStyle(theme.muted)
                        }
                        Spacer()
                        Text("Review").font(.subheadline.weight(.semibold)).foregroundStyle(theme.accent)
                    }
                    .padding(14).background(theme.surface, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                    .shadow(color: .black.opacity(theme.dark ? 0.25 : 0.05), radius: 10, y: 3)
                }.buttonStyle(.plain)
            }
        }
        .sheet(item: $editing) { TaskSheet(task: $0) }
    }
    private var greeting: String {
        let h = Calendar.current.component(.hour, from: Date())
        let base = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"
        let name = model.stringSetting("profile.name", "")
        return name.isEmpty ? base : "\(base), \(name)"
    }
    private func addTask() {
        let t = newTask.trimmingCharacters(in: .whitespaces)
        guard !t.isEmpty else { return }
        if model.save("task", nil, ["title": .text(t), "due_date": .text(Dates.day())]) { newTask = "" }
    }
}

/// Compact exam row: date tile, title, subject and kind, relative day.
struct ExamLine: View {
    @Environment(AppModel.self) private var model
    @Environment(\.theme) private var theme
    var exam: Row
    var body: some View {
        let subject = model.subject(exam["subject_id"])
        HStack(spacing: 12) {
            DateTile(day: exam["date"], compact: true)
            VStack(alignment: .leading, spacing: 2) {
                RowText(value: exam["title"]).font(.subheadline.weight(.semibold)).lineLimit(1)
                HStack(spacing: 4) {
                    ForEach(Array([subject?["name"] ?? "", pretty(exam["kind"]), exam["time"]].filter { !$0.isEmpty }.enumerated()), id: \.offset) { i, part in
                        if i > 0 { Text("·") }
                        Text(part)
                    }
                }.font(.caption).foregroundStyle(theme.muted).lineLimit(1)
            }
            DayPill(day: exam["date"])
        }
        .textDirection(exam["title"])
    }
}

struct CountdownCard: View {
    @Environment(AppModel.self) private var model
    @State private var line = Int.random(in: 0..<countdownLines.count)
    private let cream = Color(hex: 0xF2EED8)
    private let gold = Color(red: 240/255, green: 196/255, blue: 120/255)
    var body: some View {
        let exam = Dates.parseDay(model.stringSetting("thanaweya.exam_date", defaultExamDate)) ?? Date()
        let start = Dates.parseDay(model.stringSetting("thanaweya.start_date", defaultStartDate)) ?? Date()
        let left = Dates.distance(Date(), exam)
        let total = max(1, Dates.distance(start, exam))
        let progress = Double(min(total, max(0, Dates.distance(start, Date())))) / Double(total)
        let over = left < 0
        ZStack {
            LinearGradient(colors: [Color(hex: 0x060B18), Color(hex: 0x0A1122), Color(hex: 0x101A33)], startPoint: .top, endPoint: .bottom)
            Starfield().allowsHitTesting(false)
            RadialGradient(colors: [gold.opacity(0.5), Color(red: 214/255, green: 150/255, blue: 90/255).opacity(0.22), .clear],
                           center: UnitPoint(x: 0.85, y: 1.2), startRadius: 0, endRadius: 200)
                .opacity(0.08 + progress * 0.55)
            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .firstTextBaseline) {
                    if over {
                        Text("The dawn is here.").font(.system(size: 30, design: .serif)).foregroundStyle(cream)
                    } else {
                        Text("\(left)").font(.system(size: 44, design: .serif)).monospacedDigit().foregroundStyle(cream).contentTransition(.numericText())
                        Text(left == 1 ? "day left" : "days left").font(.system(size: 17, design: .serif)).italic().foregroundStyle(cream.opacity(0.75))
                    }
                    Spacer()
                    Text("THANAWEYA AMMA").font(.system(size: 9.5, weight: .semibold)).tracking(1.6).foregroundStyle(cream.opacity(0.5))
                }
                Text(over ? "Go write the ending you want." : countdownLines[line])
                    .font(.system(size: 14.5, design: .serif)).italic().foregroundStyle(cream.opacity(0.85)).lineLimit(1)
                    .id(line).transition(.opacity)
                HStack(spacing: 10) {
                    GeometryReader { g in
                        ZStack(alignment: .leading) {
                            Capsule().fill(Color.white.opacity(0.10)).frame(height: 4)
                            Capsule().fill(LinearGradient(colors: [cream.opacity(0.5), gold], startPoint: .leading, endPoint: .trailing))
                                .frame(width: max(6, g.size.width * progress), height: 4)
                            Circle().fill(cream).frame(width: 9, height: 9).shadow(color: gold, radius: 5)
                                .offset(x: max(0, g.size.width * progress - 4.5))
                        }.frame(maxHeight: .infinity)
                    }.frame(height: 10)
                    Text("\(Int((progress * 100).rounded()))%").font(.caption2.weight(.semibold)).monospacedDigit().foregroundStyle(cream.opacity(0.6))
                }
                .padding(.top, 4)
            }
            .padding(.horizontal, 18).padding(.vertical, 14)
        }
        .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
        .shadow(color: .black.opacity(0.16), radius: 12, y: 5)
        .accessibilityElement(children: .combine)
        .task {
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(7))
                withAnimation(.easeInOut(duration: 0.6)) { line = (line + 1) % countdownLines.count }
            }
        }
    }
}

/// Twinkling stars. Paused when off screen or when the app is in the background.
struct Starfield: View {
    private struct Star { var x, y, r, phase, speed: Double }
    @Environment(\.scenePhase) private var phase
    @State private var visible = false
    @State private var stars: [Star] = (0..<55).map { _ in
        Star(x: .random(in: 0...1), y: .random(in: 0...1), r: .random(in: 0.3...1.3), phase: .random(in: 0...(2 * .pi)), speed: .random(in: 0.4...1.4))
    }
    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 12, paused: !visible || phase != .active)) { context in
            let t = context.date.timeIntervalSinceReferenceDate
            Canvas { ctx, size in
                for s in stars {
                    let a = 0.25 + 0.55 * (0.5 + 0.5 * sin(s.phase + t * s.speed))
                    let rect = CGRect(x: s.x * size.width - s.r, y: s.y * size.height - s.r, width: s.r * 2, height: s.r * 2)
                    ctx.fill(Path(ellipseIn: rect), with: .color(Color(hex: 0xF2EED8).opacity(a)))
                }
            }
        }
        .onAppear { visible = true }
        .onDisappear { visible = false }
    }
}
