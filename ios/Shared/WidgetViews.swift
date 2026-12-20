import SwiftUI
import WidgetKit

struct YEXEntry: TimelineEntry {
    var date: Date
    var snapshot: WidgetSnapshot?
}

enum YEXKind: String, CaseIterable {
    case countdown = "YEXCountdown", today = "YEXToday", exam = "YEXNextExam", reviews = "YEXReviews", focus = "YEXStudyTime"
    var url: URL {
        switch self {
        case .countdown: URL(string: "yex://home")!
        case .today: URL(string: "yex://tasks")!
        case .exam: URL(string: "yex://exams")!
        case .reviews: URL(string: "yex://review")!
        case .focus: URL(string: "yex://stats")!
        }
    }
    var families: [WidgetFamily] {
        switch self {
        case .countdown: [.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular, .accessoryInline]
        case .today: [.systemMedium, .systemLarge]
        case .exam: [.systemSmall, .accessoryRectangular]
        case .reviews: [.systemSmall, .accessoryCircular]
        case .focus: [.systemSmall, .systemMedium, .systemLarge, .accessoryCircular, .accessoryRectangular, .accessoryInline]
        }
    }
}

extension WidgetFamily {
    var isAccessory: Bool { [.accessoryCircular, .accessoryRectangular, .accessoryInline].contains(self) }
}

private let cream = Color(hex: 0xF2EED8)
private let gold = Color(red: 240/255, green: 196/255, blue: 120/255)
private let monthFormat: DateFormatter = { let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "MMM"; return f }()
private let dayNumberFormat: DateFormatter = { let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "d"; return f }()

private func rtl(_ text: String) -> LayoutDirection { isRTL(text) ? .rightToLeft : .leftToRight }
private func dayColor(_ day: String, from now: Date) -> String {
    let n = DayMath.parse(day).map { DayMath.distance(now, $0) } ?? 99
    return n <= 0 ? "rose" : n == 1 ? "peach" : n <= 7 ? "butter" : "sky"
}
private func examMeta(_ e: WidgetSnapshot.ExamItem) -> String {
    [e.subject, e.kind.replacingOccurrences(of: "_", with: " ").capitalized, e.time].filter { !$0.isEmpty }.joined(separator: " · ")
}

/// The widget body for any kind and size; the container background is supplied separately.
struct YEXWidgetView: View {
    var kind: YEXKind
    var family: WidgetFamily
    var entry: YEXEntry
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        Group {
            if let s = entry.snapshot {
                let day = DayMath.day(entry.date)
                switch kind {
                case .countdown: CountdownWidgetView(family: family, countdown: s.countdown(at: entry.date))
                case .today: TodayWidgetView(family: family, snapshot: s, date: entry.date)
                case .exam: NextExamWidgetView(family: family, exam: s.exams(from: day).first, date: entry.date)
                case .reviews: ReviewsWidgetView(family: family, due: s.reviewsDue(on: day))
                case .focus: StudyTimeWidgetView(family: family, snapshot: s, date: entry.date)
                }
            } else {
                SetupWidgetView(family: family, kind: kind)
            }
        }
        .environment(\.theme, Theme(dark: scheme == .dark, palette: entry.snapshot?.palette ?? "Navy & Cream"))
    }
}

struct YEXWidgetBackground: View {
    var kind: YEXKind
    var family: WidgetFamily
    var entry: YEXEntry
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        if family.isAccessory {
            Color.clear
        } else if kind == .countdown {
            StarrySky(progress: entry.snapshot?.countdown(at: entry.date).progress ?? 0.5)
        } else {
            Theme(dark: scheme == .dark, palette: entry.snapshot?.palette ?? "Navy & Cream").surface
        }
    }
}

/// Static version of the app's starry countdown background.
struct StarrySky: View {
    var progress: Double
    var body: some View {
        ZStack {
            LinearGradient(colors: [Color(hex: 0x060B18), Color(hex: 0x0A1122), Color(hex: 0x101A33)], startPoint: .top, endPoint: .bottom)
            Canvas { ctx, size in
                var seed: UInt64 = 0x9E37_79B9_7F4A_7C15
                func next() -> Double {
                    seed = seed &* 6_364_136_223_846_793_005 &+ 1_442_695_040_888_963_407
                    return Double(seed >> 11) / Double(UInt64(1) << 53)
                }
                for _ in 0..<48 {
                    let x = next() * size.width, y = next() * size.height, r = 0.3 + next(), a = 0.25 + next() * 0.55
                    ctx.fill(Path(ellipseIn: CGRect(x: x - r, y: y - r, width: r * 2, height: r * 2)), with: .color(cream.opacity(a)))
                }
            }
            RadialGradient(colors: [gold.opacity(0.5), Color(red: 214/255, green: 150/255, blue: 90/255).opacity(0.22), .clear],
                           center: UnitPoint(x: 0.85, y: 1.2), startRadius: 0, endRadius: 200)
                .opacity(0.08 + progress * 0.55)
        }
    }
}

struct CountdownProgress: View {
    var progress: Double
    var body: some View {
        HStack(spacing: 8) {
            GeometryReader { g in
                ZStack(alignment: .leading) {
                    Capsule().fill(Color.white.opacity(0.12)).frame(height: 4)
                    Capsule().fill(LinearGradient(colors: [cream.opacity(0.5), gold], startPoint: .leading, endPoint: .trailing))
                        .frame(width: max(6, g.size.width * progress), height: 4)
                    Circle().fill(cream).frame(width: 8, height: 8).shadow(color: gold, radius: 4)
                        .offset(x: max(0, g.size.width * progress - 4))
                }
                .frame(maxHeight: .infinity)
            }
            .frame(height: 10)
            Text("\(Int((progress * 100).rounded()))%").font(.system(size: 10, weight: .semibold)).monospacedDigit().foregroundStyle(cream.opacity(0.6))
        }
        .environment(\.layoutDirection, .leftToRight)
    }
}

struct CountdownWidgetView: View {
    var family: WidgetFamily
    var countdown: WidgetSnapshot.Countdown
    var body: some View {
        let c = countdown, left = max(0, c.daysLeft)
        switch family {
        case .accessoryCircular:
            Gauge(value: c.progress) {
                Image(systemName: "hourglass")
            } currentValueLabel: {
                Text("\(left)").font(.yexSerif(size: 18)).monospacedDigit()
            }
            .gaugeStyle(.accessoryCircularCapacity)
            .widgetAccentable()
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    Text("\(left)").font(.yexSerif(size: 24)).monospacedDigit().widgetAccentable()
                    Text(left == 1 ? "day left" : "days left").font(.yexSerif(size: 14, weight: .regular, italic: true))
                }
                Gauge(value: c.progress) { EmptyView() }.gaugeStyle(.accessoryLinearCapacity)
                Text(c.line).font(.system(size: 11)).lineLimit(1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        case .accessoryInline:
            Label(c.over ? "The dawn is here" : "\(left) days to Thanaweya", systemImage: "hourglass")
        case .systemMedium:
            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    days(c, size: 50)
                    Spacer(minLength: 0)
                    label
                }
                Text(c.line).font(.yexSerif(size: 15, weight: .regular, italic: true)).foregroundStyle(cream.opacity(0.85)).lineLimit(2)
                Spacer(minLength: 0)
                CountdownProgress(progress: c.progress)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        default:
            VStack(alignment: .leading, spacing: 0) {
                label
                Spacer(minLength: 0)
                days(c, size: 48)
                Spacer(minLength: 8)
                CountdownProgress(progress: c.progress)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
    }
    private var label: some View {
        Text("THANAWEYA AMMA").font(.system(size: 8.5, weight: .semibold)).tracking(1.4).foregroundStyle(cream.opacity(0.5)).lineLimit(1)
    }
    @ViewBuilder private func days(_ c: WidgetSnapshot.Countdown, size: CGFloat) -> some View {
        if c.over {
            Text("The dawn is here.").font(.yexSerif(size: size * 0.5)).serifTracking().foregroundStyle(cream)
        } else {
            let stack = family == .systemSmall
            let layout = stack ? AnyLayout(VStackLayout(alignment: .leading, spacing: 0)) : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 6))
            layout {
                Text("\(c.daysLeft)").font(.yexSerif(size: size, weight: .regular)).serifTracking(-1).monospacedDigit()
                    .foregroundStyle(cream).lineLimit(1).minimumScaleFactor(0.6).widgetAccentable()
                Text(c.daysLeft == 1 ? "day left" : "days left").font(.yexSerif(size: stack ? 15 : 18, weight: .regular, italic: true))
                    .foregroundStyle(cream.opacity(0.75))
            }
        }
    }
}

/// Slim navy strip used at the top of the large Today widget.
struct CountdownStrip: View {
    var countdown: WidgetSnapshot.Countdown
    var body: some View {
        let c = countdown
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                if c.over {
                    Text("The dawn is here.").font(.yexSerif(size: 20)).foregroundStyle(cream)
                } else {
                    Text("\(c.daysLeft)").font(.yexSerif(size: 30, weight: .regular)).serifTracking(-0.8).monospacedDigit().foregroundStyle(cream).widgetAccentable()
                    Text(c.daysLeft == 1 ? "day left" : "days left").font(.yexSerif(size: 14, weight: .regular, italic: true)).foregroundStyle(cream.opacity(0.75))
                }
                Spacer(minLength: 0)
                Text("THANAWEYA AMMA").font(.system(size: 8, weight: .semibold)).tracking(1.3).foregroundStyle(cream.opacity(0.5))
            }
            CountdownProgress(progress: c.progress)
        }
        .padding(.horizontal, 14).padding(.vertical, 10)
        .background(StarrySky(progress: c.progress))
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .environment(\.layoutDirection, .leftToRight)
    }
}

struct TodayWidgetView: View {
    var family: WidgetFamily
    var snapshot: WidgetSnapshot
    var date: Date
    @Environment(\.theme) private var theme
    var body: some View {
        let day = DayMath.day(date)
        let tasks = snapshot.tasks(on: day)
        let exams = snapshot.exams(from: day)
        let due = snapshot.reviewsDue(on: day)
        let done = snapshot.doneByDay[day] ?? 0
        let large = family == .systemLarge
        // Medium fits three task lines plus the footer; the header already shows the total, so no "+N more" line there.
        let limit = large ? 5 : 3
        VStack(alignment: .leading, spacing: large ? 9 : 6) {
            if large {
                Link(destination: YEXKind.countdown.url) { CountdownStrip(countdown: snapshot.countdown(at: date)) }
            }
            HStack(alignment: .firstTextBaseline) {
                Text("Today").font(.yexSerif(size: 18)).serifTracking(-0.4).foregroundStyle(theme.ink)
                Spacer()
                Text(tasks.isEmpty ? (done > 0 ? "\(done) done" : "") : "\(tasks.count) left")
                    .font(.caption.weight(.medium)).foregroundStyle(theme.muted)
            }
            if tasks.isEmpty {
                HStack(spacing: 8) {
                    Image(systemName: "checkmark.circle.fill").foregroundStyle(theme.tint("mint"))
                    Text("Nothing due today").font(.subheadline).foregroundStyle(theme.muted)
                }
            } else {
                ForEach(tasks.prefix(limit)) { TaskLine(task: $0, day: day, date: date) }
                if large && tasks.count > limit {
                    Text("+\(tasks.count - limit) more").font(.caption).foregroundStyle(theme.muted).padding(.leading, 24)
                }
            }
            Spacer(minLength: 0)
            if large {
                if !exams.isEmpty {
                    Link(destination: YEXKind.exam.url) {
                        VStack(alignment: .leading, spacing: 7) {
                            Text("Upcoming exams").font(.yexSerif(size: 15)).serifTracking(-0.3).foregroundStyle(theme.ink)
                            ForEach(exams.prefix(2)) { WidgetExamLine(exam: $0, date: date) }
                        }
                    }
                }
                if due > 0 {
                    Link(destination: YEXKind.reviews.url) { ReviewChip(due: due, wide: true) }
                }
            } else {
                HStack(spacing: 8) {
                    if let e = exams.first {
                        Link(destination: YEXKind.exam.url) {
                            HStack(spacing: 5) {
                                Image(systemName: "calendar").foregroundStyle(theme.tintInk(dayColor(e.date, from: date)))
                                Text(e.title).foregroundStyle(theme.ink).lineLimit(1)
                                Text(DayMath.relative(e.date, from: date)).foregroundStyle(theme.muted).lineLimit(1).layoutPriority(1)
                            }
                            .font(.caption.weight(.medium))
                        }
                    }
                    Spacer(minLength: 0)
                    if due > 0 { Link(destination: YEXKind.reviews.url) { ReviewChip(due: due, wide: false) } }
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

struct TaskLine: View {
    var task: WidgetSnapshot.TaskItem
    var day: String
    var date: Date
    @Environment(\.theme) private var theme
    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "circle").font(.system(size: 15))
                .foregroundStyle(task.priority == "high" ? theme.tint("rose") : theme.muted)
            Text(task.title).font(.subheadline.weight(.medium)).foregroundStyle(theme.ink).lineLimit(1)
            Spacer(minLength: 4)
            if task.due < day {
                Text(DayMath.relative(task.due, from: date)).font(.caption2.weight(.semibold)).foregroundStyle(theme.tintInk("rose"))
            } else if !task.color.isEmpty {
                Circle().fill(theme.tint(task.color)).frame(width: 6, height: 6)
            }
        }
        .environment(\.layoutDirection, rtl(task.title))
    }
}

struct WidgetExamLine: View {
    var exam: WidgetSnapshot.ExamItem
    var date: Date
    @Environment(\.theme) private var theme
    var body: some View {
        HStack(spacing: 10) {
            MiniDateTile(day: exam.date)
            VStack(alignment: .leading, spacing: 1) {
                Text(exam.title).font(.subheadline.weight(.semibold)).foregroundStyle(theme.ink).lineLimit(1)
                Text(examMeta(exam)).font(.caption).foregroundStyle(theme.muted).lineLimit(1)
            }
            .environment(\.layoutDirection, rtl(exam.title))
            Spacer(minLength: 4)
            DayBadge(day: exam.date, date: date)
        }
    }
}

struct DayBadge: View {
    var day: String
    var date: Date
    @Environment(\.theme) private var theme
    var body: some View {
        let color = dayColor(day, from: date)
        Text(DayMath.relative(day, from: date)).font(.caption2.weight(.semibold)).lineLimit(1)
            .foregroundStyle(theme.tintInk(color))
            .padding(.horizontal, 7).padding(.vertical, 3)
            .background(theme.tint(color).opacity(theme.dark ? 0.18 : 0.13), in: Capsule())
    }
}

struct MiniDateTile: View {
    var day: String
    var large = false
    @Environment(\.theme) private var theme
    var body: some View {
        let d = DayMath.parse(day)
        VStack(spacing: 0) {
            Text(d.map { monthFormat.string(from: $0).uppercased() } ?? "--").font(.system(size: large ? 9 : 8, weight: .bold)).tracking(0.8)
                .foregroundStyle(.white).frame(maxWidth: .infinity).padding(.vertical, 2).background(theme.tint("rose"))
            Text(d.map { dayNumberFormat.string(from: $0) } ?? "--").font(.system(size: large ? 20 : 15, weight: .bold)).monospacedDigit()
                .foregroundStyle(theme.ink).padding(.vertical, large ? 3 : 2)
        }
        .frame(width: large ? 44 : 34)
        .background(theme.canvas)
        .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous).strokeBorder(theme.ink.opacity(0.08)))
        .environment(\.layoutDirection, .leftToRight)
    }
}

struct ReviewChip: View {
    var due: Int
    var wide: Bool
    @Environment(\.theme) private var theme
    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: "brain.head.profile").font(.system(size: wide ? 13 : 11, weight: .semibold))
            Text(wide ? "\(due) to review" : "\(due)").font(.caption.weight(.semibold)).monospacedDigit()
            if wide { Spacer(minLength: 0); Text("Review").font(.caption.weight(.semibold)).foregroundStyle(theme.accent) }
        }
        .foregroundStyle(theme.tintInk("lilac"))
        .padding(.horizontal, wide ? 12 : 8).padding(.vertical, wide ? 8 : 4)
        .background(theme.tint("lilac").opacity(theme.dark ? 0.16 : 0.12), in: RoundedRectangle(cornerRadius: wide ? 12 : 8, style: .continuous))
    }
}

struct NextExamWidgetView: View {
    var family: WidgetFamily
    var exam: WidgetSnapshot.ExamItem?
    var date: Date
    @Environment(\.theme) private var theme
    var body: some View {
        if family == .accessoryRectangular {
            VStack(alignment: .leading, spacing: 1) {
                Label("Next exam", systemImage: "calendar").font(.caption2.weight(.semibold)).widgetAccentable()
                if let exam {
                    Text(exam.title).font(.headline).lineLimit(1)
                    Text([DayMath.relative(exam.date, from: date), exam.time].filter { !$0.isEmpty }.joined(separator: " · ")).font(.caption).lineLimit(1)
                } else {
                    Text("None coming up").font(.headline)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        } else if let exam {
            VStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .top) {
                    MiniDateTile(day: exam.date, large: true)
                    Spacer(minLength: 4)
                    DayBadge(day: exam.date, date: date)
                }
                Spacer(minLength: 6)
                Group {
                    Text(exam.title).font(.yexSerif(size: 17)).serifTracking(-0.3).foregroundStyle(theme.ink).lineLimit(2)
                    Text(examMeta(exam)).font(.caption).foregroundStyle(theme.muted).lineLimit(1).padding(.top, 2)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .environment(\.layoutDirection, rtl(exam.title))
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        } else {
            EmptyState(icon: "calendar", text: "No upcoming exams")
        }
    }
}

struct ReviewsWidgetView: View {
    var family: WidgetFamily
    var due: Int
    @Environment(\.theme) private var theme
    var body: some View {
        if family == .accessoryCircular {
            ZStack {
                AccessoryWidgetBackground()
                VStack(spacing: 0) {
                    Image(systemName: "brain.head.profile").font(.system(size: 13, weight: .semibold)).widgetAccentable()
                    Text("\(due)").font(.system(size: 18, weight: .bold)).monospacedDigit()
                }
            }
        } else {
            let color = due == 0 ? "mint" : "lilac"
            VStack(alignment: .leading, spacing: 0) {
                Image(systemName: due == 0 ? "checkmark" : "brain.head.profile").font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(theme.tintInk(color)).frame(width: 34, height: 34)
                    .background(theme.tint(color).opacity(theme.dark ? 0.16 : 0.12), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                Spacer(minLength: 0)
                Text("\(due)").font(.system(size: 40, weight: .bold)).monospacedDigit().foregroundStyle(theme.ink).widgetAccentable()
                Text(due == 0 ? "All caught up" : due == 1 ? "card or mistake due" : "cards and mistakes due")
                    .font(.caption.weight(.medium)).foregroundStyle(theme.muted)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
    }
}

private let weekdayLetter: DateFormatter = { let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "EEEEE"; return f }()

/// Hours studied today (focus sessions synced from the PC), the last 7 days and the streak.
struct StudyTimeWidgetView: View {
    var family: WidgetFamily
    var snapshot: WidgetSnapshot
    var date: Date
    @Environment(\.theme) private var theme
    var body: some View {
        let day = DayMath.day(date)
        let today = snapshot.focusMinutes(on: day)
        let yesterday = snapshot.focusMinutes(on: DayMath.day(DayMath.calendar.date(byAdding: .day, value: -1, to: date) ?? date))
        let streak = snapshot.focusStreak(at: date)
        let week = snapshot.focusWeek(endingAt: date)
        switch family {
        case .accessoryCircular:
            ZStack {
                AccessoryWidgetBackground()
                VStack(spacing: 0) {
                    Image(systemName: "book.closed.fill").font(.system(size: 12, weight: .semibold)).widgetAccentable()
                    Text(compact(today)).font(.system(size: 15, weight: .bold)).monospacedDigit().minimumScaleFactor(0.7)
                }
            }
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 1) {
                Label("Studied today", systemImage: "book.closed.fill").font(.caption2.weight(.semibold)).widgetAccentable()
                Text(fmtMinutes(today)).font(.system(size: 20, weight: .bold)).monospacedDigit()
                Text(streak > 0 ? "\(streak)-day streak" : delta(today, yesterday)).font(.caption).lineLimit(1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        case .accessoryInline:
            Label("\(fmtMinutes(today)) studied today", systemImage: "book.closed.fill")
        case .systemMedium:
            HStack(spacing: 18) {
                VStack(alignment: .leading, spacing: 0) {
                    Label("Study time", systemImage: "book.closed.fill")
                        .font(.yexSerif(size: 15)).serifTracking(-0.3).foregroundStyle(theme.ink).labelStyle(TintedIconLabel())
                    Spacer(minLength: 4)
                    Text(fmtMinutes(today)).font(.system(size: 30, weight: .bold)).monospacedDigit().foregroundStyle(theme.ink)
                        .lineLimit(1).minimumScaleFactor(0.6).widgetAccentable()
                    Text(delta(today, yesterday)).font(.caption2.weight(.semibold)).lineLimit(1)
                        .foregroundStyle(today > yesterday ? theme.tintInk("mint") : today < yesterday ? theme.tintInk("rose") : theme.muted)
                    Spacer(minLength: 6)
                    StreakPill(streak: streak)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                VStack(alignment: .leading, spacing: 6) {
                    HStack(alignment: .firstTextBaseline) {
                        Text("Last 7 days").font(.caption.weight(.medium)).foregroundStyle(theme.muted)
                        Spacer(minLength: 4)
                        Text(fmtMinutes(week.reduce(0) { $0 + $1.minutes })).font(.caption.weight(.semibold)).monospacedDigit().foregroundStyle(theme.ink)
                    }
                    WeekBars(week: week, today: day, labels: true)
                }
            }
        case .systemLarge:
            VStack(alignment: .leading, spacing: 12) {
                HStack(alignment: .firstTextBaseline) {
                    Text("Study time").font(.yexSerif(size: 18)).serifTracking(-0.4).foregroundStyle(theme.ink)
                    Spacer()
                    StreakBadge(streak: streak)
                }
                HStack(spacing: 10) {
                    figure("Today", fmtMinutes(today), sub: "Yesterday \(fmtMinutes(yesterday))")
                    figure("This week", fmtMinutes(week.reduce(0) { $0 + $1.minutes }), sub: "\(week.filter { $0.minutes > 0 }.count) of 7 days")
                    figure("Sessions", "\(snapshot.sessionsByDay[day] ?? 0)", sub: "today")
                }
                WeekBars(week: week, today: day, labels: true).frame(height: 96)
                Text("Today by subject").font(.yexSerif(size: 15)).serifTracking(-0.3).foregroundStyle(theme.ink)
                let slices = snapshot.focusSubjectsByDay[day] ?? []
                if slices.isEmpty {
                    Text("No focus logged yet today.").font(.subheadline).foregroundStyle(theme.muted)
                } else {
                    ForEach(Array(slices.prefix(4).enumerated()), id: \.offset) { _, s in SubjectBar(slice: s, total: today) }
                }
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        default:
            summary(today: today, yesterday: yesterday, streak: streak, icon: true)
        }
    }
    private func compact(_ m: Double) -> String {
        let total = Int(m.rounded())
        return total < 60 ? "\(total)m" : String(format: total % 60 == 0 ? "%.0fh" : "%.1fh", Double(total) / 60)
    }
    private func delta(_ today: Double, _ yesterday: Double) -> String {
        let d = Int((today - yesterday).rounded())
        if today == 0 && yesterday == 0 { return "Nothing yet" }
        if d == 0 { return "Same as yesterday" }
        return "\(d > 0 ? "+" : "−")\(fmtMinutes(Double(abs(d)))) vs yesterday"
    }
    private func summary(today: Double, yesterday: Double, streak: Int, icon: Bool) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Image(systemName: "book.closed.fill").font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(theme.tintInk("teal")).frame(width: 32, height: 32)
                    .background(theme.tint("teal").opacity(theme.dark ? 0.16 : 0.12), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                Spacer(minLength: 4)
                StreakBadge(streak: streak)
            }
            Spacer(minLength: 4)
            Text(fmtMinutes(today)).font(.system(size: 30, weight: .bold)).monospacedDigit().foregroundStyle(theme.ink)
                .lineLimit(1).minimumScaleFactor(0.6).widgetAccentable()
            Text("studied today").font(.caption.weight(.medium)).foregroundStyle(theme.muted)
            Text(delta(today, yesterday)).font(.caption2.weight(.semibold)).lineLimit(1)
                .foregroundStyle(today > yesterday ? theme.tintInk("mint") : today < yesterday ? theme.tintInk("rose") : theme.muted)
                .padding(.top, 2)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
    private func figure(_ title: String, _ value: String, sub: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.caption.weight(.medium)).foregroundStyle(theme.muted)
            Text(value).font(.system(size: 20, weight: .bold)).monospacedDigit().foregroundStyle(theme.ink).lineLimit(1).minimumScaleFactor(0.7)
            Text(sub).font(.caption2).foregroundStyle(theme.muted).lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(10)
        .background(theme.canvas, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }
}

/// Streak as a labelled pill ("4-day streak"); a quiet "Start a streak" when there is none.
struct StreakPill: View {
    var streak: Int
    @Environment(\.theme) private var theme
    var body: some View {
        HStack(spacing: 4) {
            Image(systemName: streak > 0 ? "flame.fill" : "flame")
            Text(streak > 0 ? "\(streak)-day streak" : "Start a streak").lineLimit(1)
        }
        .font(.caption2.weight(.semibold))
        .foregroundStyle(streak > 0 ? theme.tintInk("peach") : theme.muted)
        .padding(.horizontal, 8).padding(.vertical, 4)
        .background((streak > 0 ? theme.tint("peach") : theme.ink).opacity(theme.dark ? 0.16 : 0.1), in: Capsule())
    }
}

struct TintedIconLabel: LabelStyle {
    @Environment(\.theme) private var theme
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 6) {
            configuration.icon.font(.system(size: 12, weight: .semibold)).foregroundStyle(theme.tintInk("teal"))
            configuration.title
        }
    }
}

struct StreakBadge: View {
    var streak: Int
    @Environment(\.theme) private var theme
    var body: some View {
        if streak > 0 {
            HStack(spacing: 3) {
                Image(systemName: "flame.fill")
                Text("\(streak)").monospacedDigit()
            }
            .font(.caption.weight(.semibold))
            .foregroundStyle(theme.tintInk("peach"))
        }
    }
}

/// Seven daily focus bars, oldest first; today is solid.
struct WeekBars: View {
    var week: [(day: String, minutes: Double)]
    var today: String
    var labels: Bool
    @Environment(\.theme) private var theme
    var body: some View {
        let top = max(60, week.map(\.minutes).max() ?? 0)
        HStack(alignment: .bottom, spacing: 6) {
            ForEach(week, id: \.day) { d in
                VStack(spacing: 4) {
                    GeometryReader { g in
                        VStack(spacing: 0) {
                            Spacer(minLength: 0)
                            RoundedRectangle(cornerRadius: 4, style: .continuous)
                                .fill(d.day == today ? theme.accent : theme.accent.opacity(theme.dark ? 0.32 : 0.22))
                                .frame(height: d.minutes > 0 ? max(4, g.size.height * d.minutes / top) : 3)
                        }
                    }
                    if labels {
                        Text(DayMath.parse(d.day).map { weekdayLetter.string(from: $0) } ?? "")
                            .font(.system(size: 10, weight: d.day == today ? .bold : .medium))
                            .foregroundStyle(d.day == today ? theme.ink : theme.muted)
                    }
                }
                .frame(maxWidth: .infinity)
            }
        }
        .environment(\.layoutDirection, .leftToRight)
    }
}

struct SubjectBar: View {
    var slice: WidgetSnapshot.FocusSlice
    var total: Double
    @Environment(\.theme) private var theme
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Circle().fill(theme.tint(slice.color)).frame(width: 7, height: 7)
                Text(slice.subject).font(.subheadline.weight(.medium)).foregroundStyle(theme.ink).lineLimit(1)
                Spacer(minLength: 4)
                Text(fmtMinutes(slice.minutes)).font(.caption.weight(.semibold)).monospacedDigit().foregroundStyle(theme.muted)
            }
            .environment(\.layoutDirection, rtl(slice.subject))
            GeometryReader { g in
                ZStack(alignment: .leading) {
                    Capsule().fill(theme.ink.opacity(0.07))
                    Capsule().fill(theme.tint(slice.color)).frame(width: max(4, g.size.width * min(1, slice.minutes / max(1, total))))
                }
            }
            .frame(height: 5)
        }
    }
}

struct EmptyState: View {
    var icon: String
    var text: String
    @Environment(\.theme) private var theme
    var body: some View {
        VStack(spacing: 6) {
            Image(systemName: icon).font(.system(size: 20, weight: .medium)).foregroundStyle(theme.muted)
            Text(text).font(.caption.weight(.medium)).foregroundStyle(theme.muted).multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// Shown before the app has written its first snapshot (or if the App Group is unavailable).
struct SetupWidgetView: View {
    var family: WidgetFamily
    var kind: YEXKind
    var body: some View {
        if family.isAccessory {
            Text("Open YEX").font(.caption.weight(.semibold))
        } else if kind == .countdown {
            VStack(spacing: 6) {
                Image(systemName: "hourglass").font(.system(size: 20))
                Text("Open YEX to load your countdown").font(.caption.weight(.medium)).multilineTextAlignment(.center)
            }
            .foregroundStyle(cream.opacity(0.8)).frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            EmptyState(icon: "arrow.clockwise", text: "Open YEX to load your data")
        }
    }
}

extension WidgetSnapshot {
    /// Gallery placeholder.
    static func sample(now: Date = Date()) -> WidgetSnapshot {
        let today = DayMath.day(now)
        func day(_ n: Int) -> String { DayMath.day(DayMath.calendar.date(byAdding: .day, value: n, to: now) ?? now) }
        var s = WidgetSnapshot()
        s.tasks = [
            TaskItem(id: "1", title: "Physics: chapter 3 problems", due: today, priority: "high", subject: "Physics", color: "sky"),
            TaskItem(id: "2", title: "مراجعة النحو", due: today, priority: "none", subject: "Arabic", color: "peach"),
            TaskItem(id: "3", title: "Chemistry past paper", due: today, priority: "none", subject: "Chemistry", color: "mint"),
            TaskItem(id: "4", title: "Math: integration drills", due: today, priority: "none", subject: "Math", color: "lilac"),
            TaskItem(id: "5", title: "Biology flashcards", due: today, priority: "none", subject: "Biology", color: "teal"),
            TaskItem(id: "6", title: "English essay outline", due: today, priority: "none", subject: "English", color: "rose"),
        ]
        s.exams = [
            ExamItem(id: "1", title: "Physics quiz", kind: "quiz", subject: "Physics", color: "sky", date: day(1), time: "09:00"),
            ExamItem(id: "2", title: "Chemistry trial", kind: "trial", subject: "Chemistry", color: "mint", date: day(4), time: ""),
        ]
        s.reviewsByDay = [today: 7]
        let week: [Double] = [95, 140, 0, 160, 120, 75, 155]
        for (i, m) in week.enumerated() where m > 0 {
            s.focusByDay[day(i - 6)] = m
            s.sessionsByDay[day(i - 6)] = Int(m / 30)
        }
        s.focusSubjectsByDay = [today: [FocusSlice(subject: "Physics", color: "sky", minutes: 70), FocusSlice(subject: "الكيمياء", color: "mint", minutes: 50),
                                        FocusSlice(subject: "Math", color: "lilac", minutes: 35)]]
        return s
    }
}
