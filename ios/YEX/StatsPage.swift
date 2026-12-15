import Charts
import SwiftUI

private let weekdayNames = ["Sat", "Sun", "Mon", "Tue", "Wed", "Thu", "Fri"]
private let noSubject = "_none"
private let monthDayFormat = Dates.formatter("MMM d")
private let clockFormat = Dates.formatter("h:mm a")
private let ranges = ["Today", "7 days", "30 days", "90 days"]
private func rangeDays(_ range: String) -> Int { range == "Today" ? 1 : Int(range.prefix { $0.isNumber }) ?? 30 }

func fmtMinutes(_ m: Double) -> String {
    guard m.isFinite, m > 0 else { return "0m" }
    let total = Int(m.rounded())
    if total < 60 { return "\(total)m" }
    return total % 60 == 0 ? "\(total / 60)h" : "\(total / 60)h \(total % 60)m"
}

/// Analytics for the selected range, mirroring the desktop Analytics page.
/// The rows Stats reads.
private struct StatsInput {
    let tables: [String: [Row]]
    @MainActor init(_ model: AppModel) {
        tables = Dictionary(uniqueKeysWithValues: ["focus_session", "exam", "subject", "mistake", "task"].map { ($0, model.records($0)) })
    }
    func records(_ name: String) -> [Row] { tables[name] ?? [] }
}

private struct StatsData {
    struct Day: Identifiable { var date: String; var total = 0.0; var count = 0; var bySubject: [String: Double] = [:]; var id: String { date } }
    var days: [Day] = []
    var start = ""
    var total = 0.0, prev = 0.0
    var count = 0
    var best: Day?
    var slices: [(key: String, value: Double)] = []
    var rhythm: [Double] = []
    var active = 0
    var heat: [String] = []
    var heatMap: [String: Double] = [:]
    var streak = 0, longest = 0
    var examAvg: Int?, examDelta: Int?
    var trends: [(subject: String, points: [(date: Date, pct: Double)], latest: Int, delta: Int?)] = []
    var recentExams: [(exam: Row, pct: Int)] = []
    var mistakeTotal = 0
    var status: [String: Int] = [:]
    var kinds: [(String, Int)] = []
    var mistakeSubjects: [(String, Int)] = []
    var due = 0, reviews = 0, newMistakes = 0
    var planned = 0, done = 0, onTime = 0, overdue = 0
    var completions: [Int] = []
    var hours = Array(repeating: 0.0, count: 24)
    var sessions: [(start: Date, minutes: Double, subject: String)] = []

    init(input: StatsInput, range: Int) {
        let today = Dates.day()
        let now = Date()
        let dates = (0..<range).map { Dates.day(Dates.add($0 - range + 1, to: now)) }
        start = dates[0]
        var map: [String: Day] = [:]
        for s in input.records("focus_session") where s["kind"] != "break" {
            let d = Dates.activityDay(s["started_at"])
            guard !d.isEmpty else { continue }
            let minutes = Double(max(0, s.data.int("duration_sec"))) / 60
            let key = s["subject_id"].isEmpty ? noSubject : s["subject_id"]
            if d == today, let begin = Dates.parseStamp(s["started_at"]) {
                sessions.append((begin, minutes, key))
                var t = begin, left = minutes * 60
                while left > 0 {
                    let hour = Dates.calendar.component(.hour, from: t)
                    let hourEnd = Dates.calendar.dateInterval(of: .hour, for: t)?.end ?? t.addingTimeInterval(3600)
                    let chunk = min(left, max(1, hourEnd.timeIntervalSince(t)))
                    hours[hour] += chunk / 60
                    left -= chunk
                    t = t.addingTimeInterval(chunk)
                    if hour == 23 && left > 0 && Dates.calendar.component(.hour, from: t) == 0 { break }
                }
            }
            map[d, default: Day(date: d)].total += minutes
            map[d, default: Day(date: d)].count += 1
            map[d, default: Day(date: d)].bySubject[key, default: 0] += minutes
        }
        heatMap = map.mapValues(\.total)
        days = dates.map { map[$0] ?? Day(date: $0) }
        total = days.reduce(0) { $0 + $1.total }
        count = days.reduce(0) { $0 + $1.count }
        prev = (0..<range).map { Dates.day(Dates.add($0 - 2 * range + 1, to: now)) }.reduce(0) { $0 + (map[$1]?.total ?? 0) }
        best = days.max { $0.total < $1.total }.flatMap { $0.total > 0 ? $0 : nil }
        var per: [String: Double] = [:]
        for d in days { for (k, m) in d.bySubject { per[k, default: 0] += m } }
        sessions.sort { $0.start < $1.start }
        slices = per.filter { $0.value > 0 }.map { ($0.key, $0.value) }.sorted { $0.value > $1.value }
        var wd = Array(repeating: (sum: 0.0, n: 0), count: 7)
        for d in days {
            guard let date = Dates.parseDay(d.date) else { continue }
            let i = Dates.calendar.component(.weekday, from: date) % 7
            wd[i].sum += d.total; wd[i].n += 1
        }
        rhythm = wd.map { $0.n > 0 ? $0.sum / Double($0.n) : 0 }
        active = days.filter { $0.total > 0 }.count
        let weekStart = Dates.calendar.dateInterval(of: .weekOfYear, for: now)?.start ?? now
        heat = (0..<(20 * 7)).map { Dates.day(Dates.add($0 - 19 * 7, to: weekStart)) }
        var day = now
        if (map[Dates.day(day)]?.total ?? 0) == 0 { day = Dates.add(-1, to: day) }
        while (map[Dates.day(day)]?.total ?? 0) > 0 { streak += 1; day = Dates.add(-1, to: day) }
        var run = 0
        for i in 0..<182 {
            run = (map[Dates.day(Dates.add(i - 181, to: now))]?.total ?? 0) > 0 ? run + 1 : 0
            longest = max(longest, run)
        }

        let scored = input.records("exam").compactMap { e -> (Row, Double)? in
            guard e["status"] == "done", let s = e.data["score"]?.number, let m = e.data["max_score"]?.number, m > 0 else { return nil }
            return (e, (s / m * 100).rounded())
        }.sorted { $0.0["date"] < $1.0["date"] }
        let prevStart = Dates.day(Dates.add(-range, to: Dates.parseDay(start) ?? now))
        func avg(_ xs: [(Row, Double)]) -> Int? { xs.isEmpty ? nil : Int((xs.reduce(0) { $0 + $1.1 } / Double(xs.count)).rounded()) }
        examAvg = avg(scored.filter { $0.0["date"] >= start })
        if let cur = examAvg, let p = avg(scored.filter { $0.0["date"] >= prevStart && $0.0["date"] < start }) { examDelta = cur - p }
        let order = input.records("subject").map(\.id) + [noSubject]
        trends = Dictionary(grouping: scored) { $0.0["subject_id"].isEmpty ? noSubject : $0.0["subject_id"] }
            .sorted { (order.firstIndex(of: $0.key) ?? 99) < (order.firstIndex(of: $1.key) ?? 99) }
            .map { key, xs in
                (key, xs.compactMap { x in Dates.parseDay(x.0["date"]).map { ($0, x.1) } }, Int(xs.last!.1),
                 xs.count > 1 ? Int(xs[xs.count - 1].1 - xs[xs.count - 2].1) : nil)
            }
        recentExams = scored.suffix(4).reversed().map { ($0.0, Int($0.1)) }

        let mistakes = input.records("mistake")
        mistakeTotal = mistakes.count
        status = Dictionary(grouping: mistakes) { $0["status"].isEmpty ? "open" : $0["status"] }.mapValues(\.count)
        kinds = Dictionary(grouping: mistakes) { $0["kind"].isEmpty ? "concept" : $0["kind"] }.mapValues(\.count).sorted { $0.value > $1.value }
        mistakeSubjects = Dictionary(grouping: mistakes) { $0["subject_id"].isEmpty ? noSubject : $0["subject_id"] }.mapValues(\.count).sorted { $0.value > $1.value }
        due = mistakes.filter { $0["status"] != "mastered" && !$0["next_review_at"].isEmpty && $0["next_review_at"] <= today }.count
        reviews = mistakes.reduce(0) { $0 + $1.data.int("review_count") }
        newMistakes = mistakes.filter { String($0["created_at"].prefix(10)) >= start }.count

        let tasks = input.records("task")
        let plannedTasks = tasks.filter { !$0["due_date"].isEmpty && $0["due_date"] >= start && $0["due_date"] <= today }
        let doneTasks = plannedTasks.filter { $0.data.flag("done") }
        planned = plannedTasks.count
        done = doneTasks.count
        onTime = doneTasks.filter { !$0["done_at"].isEmpty && Dates.activityDay($0["done_at"]) <= $0["due_date"] }.count
        overdue = tasks.filter { !$0.data.flag("done") && !$0["due_date"].isEmpty && $0["due_date"] < today }.count
        let perDay = Dictionary(grouping: tasks.filter { $0.data.flag("done") && !$0["done_at"].isEmpty }) { Dates.activityDay($0["done_at"]) }.mapValues(\.count)
        completions = dates.map { perDay[$0] ?? 0 }
    }
}

struct StatsPage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.theme) private var theme
    @AppStorage("stats.range") private var range = "30 days"
    @State private var bySubject = false
    @State private var cached: (key: String, data: StatsData)?
    var body: some View {
        let r = rangeDays(range)
        content(cached?.data ?? StatsData(input: StatsInput(model), range: r), r)
            .background { StatsRefresher(range: r, cached: $cached) }
            .debugDrive("stats") {
                #if DEBUG || YEX_DEMO
                let next = ranges[((ranges.firstIndex(of: range) ?? 0) + 1) % ranges.count]
                withAnimation(.snappy(duration: 0.25)) { range = next }
                HitchMonitor.mark("stats \(range)")
                #endif
            }
    }
    @ViewBuilder private func content(_ data: StatsData, _ r: Int) -> some View {
        let subjects = Dictionary(uniqueKeysWithValues: model.records("subject").map { ($0.id, $0) })
        let mastered = data.status["mastered"] ?? 0
        let today = r == 1
        let span = today ? "Today, \(fmtDay(Dates.day()))" : "\(fmtDay(data.start)) – \(fmtDay(Dates.day()))"
        let focus = data.total > 0 ? (today ? "\(fmtMinutes(data.total)) focus" : "\(fmtMinutes(data.total)) focus over \(data.active) day\(data.active == 1 ? "" : "s")") : "no focus logged"
        Page(title: "Stats", subtitle: "\(span) · \(focus)") {
            Segments(options: ranges, selection: $range)

            LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)], spacing: 12) {
                stat("Focus time", "timer", fmtMinutes(data.total), delta: percentDelta(data.total, data.prev), unit: "%", sub: today ? "vs yesterday" : "\(data.count) sessions")
                if today {
                    stat("Sessions", "clock", "\(data.count)", sub: data.sessions.map(\.minutes).max().map { "Longest \(fmtMinutes($0))" } ?? "None yet")
                } else {
                    stat("Daily average", "clock", fmtMinutes(data.total / Double(r)), sub: data.best.map { "Best \(fmtMinutes($0.total)) · \(fmtDay($0.date))" } ?? "No sessions yet")
                }
                stat("Exam average", "target", data.examAvg.map { "\($0)%" } ?? "—", delta: data.examDelta, unit: " pts", sub: data.examAvg == nil ? "No graded exams" : "")
                stat("Mastered", "brain.head.profile", "\(mastered)/\(data.mistakeTotal)", sub: data.newMistakes > 0 ? "+\(data.newMistakes) logged in range" : "\(data.status["open"] ?? 0) still open")
            }

            Card {
                HStack {
                    Label("Focus time", systemImage: "chart.bar.fill").font(.headline)
                    Spacer()
                    if !today { Picker("Split", selection: $bySubject) { Text("Total").tag(false); Text("Subject").tag(true) }.pickerStyle(.segmented).frame(width: 150) }
                }
                if today && data.total > 0 {
                    Chart(Array(data.hours.enumerated()), id: \.offset) { h, m in
                        BarMark(x: .value("Hour", h), y: .value("Minutes", m)).foregroundStyle(theme.accent.gradient).cornerRadius(2)
                    }
                    .chartXScale(domain: 0...23)
                    .chartXAxis { AxisMarks(values: [0, 6, 12, 18]) { v in AxisGridLine(); AxisValueLabel { if let h = v.as(Int.self) { Text(h == 0 ? "12a" : h == 12 ? "12p" : h < 12 ? "\(h)a" : "\(h - 12)p") } } } }
                    .chartYAxis { AxisMarks(position: .leading) { v in AxisGridLine(); AxisValueLabel { if let m = v.as(Double.self) { Text(fmtMinutes(m)) } } } }
                    .frame(height: 140)
                    VStack(spacing: 8) {
                        ForEach(Array(data.sessions.enumerated()), id: \.offset) { _, s in
                            HStack(spacing: 8) {
                                Circle().fill(theme.tint(subjects[s.subject]?["color"] ?? "sand")).frame(width: 8, height: 8)
                                Text(clockFormat.string(from: s.start)).font(.caption).monospacedDigit().foregroundStyle(theme.muted).frame(width: 64, alignment: .leading)
                                RowText(value: subjects[s.subject]?["name"] ?? "No subject").font(.caption.weight(.medium)).lineLimit(1)
                                Spacer(minLength: 4)
                                Text(fmtMinutes(s.minutes)).font(.caption).monospacedDigit().foregroundStyle(theme.muted)
                            }
                        }
                    }
                } else if data.total > 0 {
                    Chart {
                        ForEach(data.days) { d in
                            if bySubject {
                                ForEach(d.bySubject.sorted { $0.key < $1.key }, id: \.key) { k, m in
                                    BarMark(x: .value("Day", Dates.parseDay(d.date) ?? Date(), unit: .day), y: .value("Minutes", m))
                                        .foregroundStyle(theme.tint(subjects[k]?["color"] ?? "sand"))
                                }
                            } else {
                                BarMark(x: .value("Day", Dates.parseDay(d.date) ?? Date(), unit: .day), y: .value("Minutes", d.total))
                                    .foregroundStyle(theme.accent.gradient).cornerRadius(3)
                            }
                        }
                    }
                    .chartYAxis { AxisMarks(position: .leading) { v in AxisGridLine(); AxisValueLabel { if let m = v.as(Double.self) { Text(fmtMinutes(m)) } } } }
                    .frame(height: 170)
                } else {
                    Text("Focus sessions from YEX on your PC show up here.").font(.subheadline).foregroundStyle(theme.muted)
                }
            }

            if !data.slices.isEmpty {
                Card {
                    Label("By subject", systemImage: "chart.pie.fill").font(.headline)
                    HStack(spacing: 18) {
                        Chart(data.slices, id: \.key) { s in
                            SectorMark(angle: .value("Minutes", s.value), innerRadius: .ratio(0.62), angularInset: 1.5)
                                .foregroundStyle(theme.tint(subjects[s.key]?["color"] ?? "sand")).cornerRadius(3)
                        }
                        .chartBackground { _ in
                            VStack(spacing: 0) {
                                Text(fmtMinutes(data.total)).font(.system(.headline, design: .serif)).monospacedDigit()
                                Text("focused").font(.caption2).foregroundStyle(theme.muted)
                            }
                        }
                        .frame(width: 120, height: 120)
                        VStack(spacing: 8) {
                            ForEach(data.slices.prefix(6), id: \.key) { s in
                                HStack(spacing: 8) {
                                    Circle().fill(theme.tint(subjects[s.key]?["color"] ?? "sand")).frame(width: 8, height: 8)
                                    Text(subjects[s.key]?["name"] ?? "No subject").font(.caption.weight(.medium)).lineLimit(1)
                                    Spacer(minLength: 4)
                                    Text(fmtMinutes(s.value)).font(.caption).monospacedDigit().foregroundStyle(theme.muted)
                                }
                            }
                        }
                    }
                }
            }

            Card {
                Label("Consistency", systemImage: "calendar").font(.headline)
                Heatmap(dates: data.heat, values: data.heatMap)
                HStack(spacing: 0) {
                    metric("\(data.streak)d", "Current streak")
                    metric("\(data.longest)d", "Longest streak")
                    if !today { metric("\(data.active)/\(r)", "Active days") }
                }
                if !today {
                    Text("WEEKLY RHYTHM · AVG PER DAY").font(.system(size: 10, weight: .bold)).tracking(1).foregroundStyle(theme.muted)
                    let bestDay = data.rhythm.indices.max { data.rhythm[$0] < data.rhythm[$1] }
                    Chart(Array(data.rhythm.enumerated()), id: \.offset) { i, v in
                        BarMark(x: .value("Day", weekdayNames[i]), y: .value("Minutes", v))
                            .foregroundStyle(i == bestDay && v > 0 ? theme.accent : theme.ink.opacity(0.18)).cornerRadius(3)
                    }
                    .chartYAxis(.hidden).frame(height: 70)
                }
            }

            Card {
                Label("Tasks", systemImage: "checklist").font(.headline)
                HStack(alignment: .lastTextBaseline) {
                    Text(data.planned > 0 ? "\(Int((Double(data.done) / Double(data.planned) * 100).rounded()))%" : "—")
                        .font(.system(size: 34, weight: .bold, design: .serif)).monospacedDigit()
                    Spacer()
                    Text(data.planned > 0 ? "\(data.done) of \(data.planned) tasks done" : "Nothing was due").font(.subheadline).foregroundStyle(theme.muted)
                }
                ProgressView(value: Double(data.done), total: Double(max(1, data.planned))).tint(theme.tint("mint"))
                HStack(spacing: 0) {
                    metric("\(data.onTime)", "On time")
                    metric("\(data.done - data.onTime)", "Late")
                    metric("\(data.overdue)", "Overdue", color: data.overdue > 0 ? theme.tintInk("rose") : nil)
                }
                if !today {
                    Text("COMPLETED PER DAY · \(data.completions.reduce(0, +))").font(.system(size: 10, weight: .bold)).tracking(1).foregroundStyle(theme.muted)
                    Chart(Array(data.completions.enumerated()), id: \.offset) { i, v in
                        BarMark(x: .value("Day", i), y: .value("Tasks", v)).foregroundStyle(theme.tint("mint")).cornerRadius(2)
                    }
                    .chartXAxis(.hidden).chartYAxis(.hidden).frame(height: 50)
                }
            }

            Card {
                Label("Mistakes", systemImage: "brain.head.profile").font(.headline)
                if data.mistakeTotal > 0 {
                    HStack(alignment: .lastTextBaseline, spacing: 8) {
                        Text("\(Int((Double(mastered) / Double(data.mistakeTotal) * 100).rounded()))%").font(.system(size: 34, weight: .bold, design: .serif)).monospacedDigit()
                        Text("mastered").font(.subheadline).foregroundStyle(theme.muted)
                    }
                    GeometryReader { g in
                        HStack(spacing: 2) {
                            ForEach(["open", "reviewing", "mastered"], id: \.self) { s in
                                let n = data.status[s] ?? 0
                                if n > 0 { Rectangle().fill(theme.tint(statusMeta[s]!.tint)).frame(width: max(4, g.size.width * Double(n) / Double(data.mistakeTotal) - 2)) }
                            }
                        }.clipShape(Capsule())
                    }.frame(height: 8)
                    HStack(spacing: 14) {
                        ForEach(["open", "reviewing", "mastered"], id: \.self) { s in
                            HStack(spacing: 5) {
                                Circle().fill(theme.tint(statusMeta[s]!.tint)).frame(width: 7, height: 7)
                                Text(s == "open" ? "Open" : statusMeta[s]!.label).foregroundStyle(theme.muted)
                                Text("\(data.status[s] ?? 0)").monospacedDigit()
                            }
                        }
                    }.font(.caption)
                    HStack(alignment: .top, spacing: 18) {
                        bars("BY KIND", data.kinds.map { (kindLabel[$0.0] ?? pretty($0.0), $0.1, theme.ink.opacity(0.4)) })
                        bars("BY SUBJECT", data.mistakeSubjects.map { (subjects[$0.0]?["name"] ?? "Unsorted", $0.1, theme.tint(subjects[$0.0]?["color"] ?? "sand")) })
                    }
                    Divider()
                    HStack(spacing: 0) {
                        metric("\(data.due)", "Due for review", color: data.due > 0 ? theme.accent : nil)
                        metric("\(data.reviews)", "Reviews done")
                        metric(String(format: "%.1f", Double(data.reviews) / Double(data.mistakeTotal)), "Avg per mistake")
                    }
                } else {
                    Text("Log wrong answers from lessons and exams. Patterns show up here.").font(.subheadline).foregroundStyle(theme.muted)
                }
            }

            Card {
                Label("Exam scores", systemImage: "chart.line.uptrend.xyaxis").font(.headline)
                if data.trends.isEmpty {
                    Text("Log a score on a finished quiz or trial to track how you're improving.").font(.subheadline).foregroundStyle(theme.muted)
                }
                ForEach(data.trends, id: \.subject) { t in
                    let s = subjects[t.subject]
                    HStack(spacing: 10) {
                        Tile(icon: subjectIcon(s?["icon"] ?? ""), color: s?["color"] ?? "sand", size: 26)
                        Text(s?["name"] ?? "Other").font(.caption.weight(.medium)).lineLimit(1).frame(width: 78, alignment: .leading)
                        Chart(t.points, id: \.date) { p in
                            LineMark(x: .value("Date", p.date), y: .value("Score", p.pct)).foregroundStyle(theme.tintInk(s?["color"] ?? "sand")).interpolationMethod(.monotone)
                            PointMark(x: .value("Date", p.date), y: .value("Score", p.pct)).foregroundStyle(theme.tintInk(s?["color"] ?? "sand")).symbolSize(16)
                        }
                        .chartXAxis(.hidden).chartYAxis(.hidden).chartYScale(domain: 0...100).frame(height: 30)
                        Text("\(t.latest)%").font(.system(.subheadline, design: .serif).weight(.bold)).monospacedDigit().frame(width: 42, alignment: .trailing)
                        DeltaText(value: t.delta, unit: "").frame(width: 34, alignment: .trailing)
                    }
                }
                if !data.recentExams.isEmpty {
                    Divider()
                    ForEach(data.recentExams, id: \.exam.id) { item in
                        HStack(spacing: 10) {
                            ExamLineTitle(exam: item.exam)
                            Text("\(item.pct)%").font(.caption.weight(.semibold)).monospacedDigit().padding(.horizontal, 7).padding(.vertical, 3)
                                .foregroundStyle(theme.tintInk(scoreTint(Double(item.pct)))).background(theme.tint(scoreTint(Double(item.pct))).opacity(0.15), in: RoundedRectangle(cornerRadius: 6))
                        }
                    }
                }
            }
        }
    }
    private func fmtDay(_ day: String) -> String { Dates.parseDay(day).map { monthDayFormat.string(from: $0) } ?? day }
    private func percentDelta(_ cur: Double, _ prev: Double) -> Int? {
        let pct = (cur - prev) / prev * 100
        return prev > 0 && pct.isFinite ? Int(min(9999, max(-9999, pct)).rounded()) : nil
    }
    private func stat(_ label: String, _ icon: String, _ value: String, delta: Int? = nil, unit: String = "", sub: String) -> some View {
        Card(padding: 14, spacing: 6) {
            Label(label, systemImage: icon).font(.caption.weight(.medium)).foregroundStyle(theme.muted).lineLimit(1)
            Text(value).font(.system(size: 24, weight: .bold, design: .serif)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.7)
            HStack(spacing: 4) {
                if delta != nil { DeltaText(value: delta, unit: unit) }
                if !sub.isEmpty { Text(sub).foregroundStyle(theme.muted).lineLimit(1) }
            }.font(.caption2).frame(minHeight: 14)
        }
    }
    private func metric(_ value: String, _ label: String, color: Color? = nil) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(value).font(.system(.title3, design: .serif).weight(.bold)).monospacedDigit().foregroundStyle(color ?? theme.ink)
            Text(label).font(.caption2).foregroundStyle(theme.muted).lineLimit(1)
        }.frame(maxWidth: .infinity, alignment: .leading)
    }
    private func bars(_ title: String, _ rows: [(String, Int, Color)]) -> some View {
        let top = max(1, rows.first?.1 ?? 1)
        return VStack(alignment: .leading, spacing: 8) {
            Text(title).font(.system(size: 10, weight: .bold)).tracking(1).foregroundStyle(theme.muted)
            ForEach(rows.prefix(5), id: \.0) { r in
                VStack(alignment: .leading, spacing: 3) {
                    HStack { Text(r.0).lineLimit(1); Spacer(minLength: 2); Text("\(r.1)").monospacedDigit().foregroundStyle(theme.muted) }.font(.caption2)
                    GeometryReader { g in Capsule().fill(r.2).frame(width: max(4, g.size.width * Double(r.1) / Double(top))) }.frame(height: 5)
                }
            }
        }.frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct DeltaText: View {
    @Environment(\.theme) private var theme
    var value: Int?
    var unit: String
    var body: some View {
        if let v = value {
            HStack(spacing: 1) {
                if v != 0 { Image(systemName: v > 0 ? "arrow.up.right" : "arrow.down.right").font(.system(size: 8, weight: .bold)) }
                Text("\(v > 0 ? "+" : "")\(v)\(unit)").monospacedDigit()
            }
            .font(.caption2.weight(.semibold))
            .foregroundStyle(v == 0 ? theme.muted : v > 0 ? theme.tintInk("mint") : theme.tintInk("rose"))
        } else { Text("—").font(.caption2).foregroundStyle(theme.muted) }
    }
}

/// Recomputes stats after data changes while the tab is visible (a few ms on the stress seed).
/// Kept in its own view so tab switches and sync ticks don't redraw the charts.
private struct StatsRefresher: View {
    @Environment(AppModel.self) private var model
    @Environment(\.tabActive) private var active
    var range: Int
    @Binding var cached: (key: String, data: StatsData)?
    var body: some View {
        let key = active ? "\(range)|\(model.revision)" : ""
        Color.clear.task(id: key) {
            guard !key.isEmpty, cached?.key != key else { return }
            cached = (key, StatsData(input: StatsInput(model), range: range))
        }
    }
}

/// 20-week focus heatmap, Saturday-first columns.
struct Heatmap: View {
    @Environment(\.theme) private var theme
    var dates: [String]
    var values: [String: Double]
    var body: some View {
        let today = Dates.day()
        let peak = max(30, dates.compactMap { values[$0] }.max() ?? 0)
        let accent = theme.accent, empty = theme.ink.opacity(0.06)
        Canvas { ctx, size in
            let cell = (size.width - 19 * 3) / 20
            guard cell > 1 else { return }
            for w in 0..<20 {
                for d in 0..<7 {
                    let date = dates[w * 7 + d]
                    guard date <= today else { continue }
                    let v = values[date] ?? 0
                    let rect = CGRect(x: CGFloat(w) * (cell + 3), y: CGFloat(d) * (cell + 3), width: cell, height: cell)
                    ctx.fill(Path(roundedRect: rect, cornerRadius: min(2.5, cell / 2), style: .continuous),
                             with: .color(v > 0 ? accent.opacity(0.25 + 0.75 * min(1, v / peak)) : empty))
                }
            }
        }
        .aspectRatio(20.0 / 7.0, contentMode: .fit)
        .environment(\.layoutDirection, .leftToRight)
        .accessibilityLabel("Focus heatmap for the last 20 weeks")
    }
}
