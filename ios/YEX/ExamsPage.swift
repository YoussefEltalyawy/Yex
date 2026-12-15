import SwiftUI

struct DateTile: View {
    @Environment(\.theme) private var theme
    var day: String
    var body: some View {
        let d = Dates.parseDay(day)
        let f: (String) -> String = { fmt in
            guard let d else { return "--" }
            let x = DateFormatter(); x.locale = Locale(identifier: "en_US_POSIX"); x.dateFormat = fmt
            return x.string(from: d)
        }
        VStack(spacing: 0) {
            Text(f("MMM").uppercased()).font(.system(size: 10, weight: .bold)).tracking(1).foregroundStyle(.white)
                .frame(maxWidth: .infinity).padding(.vertical, 3).background(theme.tint("rose"))
            Text(f("dd")).font(.system(size: 22, weight: .semibold, design: .serif)).monospacedDigit().padding(.top, 2)
            Text(f("EEE")).font(.system(size: 10, weight: .medium)).foregroundStyle(theme.muted).padding(.bottom, 4)
        }
        .frame(width: 54)
        .background(theme.surface)
        .clipShape(RoundedRectangle(cornerRadius: 11))
        .overlay(RoundedRectangle(cornerRadius: 11).strokeBorder(theme.ink.opacity(0.08)))
        .overlay(alignment: .top) { // tear-off perforation
            HStack(spacing: 5) { ForEach(0..<5, id: \.self) { _ in Circle().fill(theme.canvas).frame(width: 3, height: 3) } }.offset(y: 17.5)
        }
        .shadow(color: .black.opacity(0.06), radius: 3, y: 2)
        .accessibilityLabel(d.map { $0.formatted(date: .complete, time: .omitted) } ?? "No date")
    }
}

struct DayPill: View {
    var day: String
    var body: some View {
        let n = Dates.parseDay(day).map { Dates.distance(Date(), $0) } ?? 99
        Badge(title: relativeDay(day), color: n == 0 ? "rose" : n == 1 ? "peach" : n <= 7 ? "butter" : "sky")
    }
}

struct ExamsPage: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.theme) private var theme
    @State private var editing: Row?
    @State private var adding = false
    @State private var scoring: Row?
    private var today: String { Dates.day() }
    var body: some View {
        let exams = model.records("exam")
        let weekEnd = Dates.day(Dates.add(7))
        let upcoming = exams.filter { $0["status"] == "upcoming" && $0["date"] >= today }.sorted { $0["date"] < $1["date"] }
        let thisWeek = upcoming.filter { $0["date"] <= weekEnd }
        let later = upcoming.filter { $0["date"] > weekEnd }
        let awaiting = exams.filter { $0["status"] == "upcoming" && !$0["date"].isEmpty && $0["date"] < today }.sorted { $0["date"] > $1["date"] }
        let scored = exams.filter { $0["status"] == "done" && $0.data["score"]?.number != nil }.sorted { $0["date"] > $1["date"] }
        let pcts = scored.compactMap { e -> Double? in
            guard let s = e.data["score"]?.number, let m = e.data["max_score"]?.number, m > 0 else { return nil }
            return s / m * 100
        }
        Page(eyebrow: "Exams", title: "Exams", subtitle: "Quizzes, trials and the big ones.") {
            Card {
                Grid(horizontalSpacing: 12, verticalSpacing: 14) {
                    GridRow {
                        stat("\(thisWeek.count)", "This week", "calendar.badge.clock", "rose")
                        stat("\(upcoming.count)", "Upcoming", "calendar", "sky")
                    }
                    GridRow {
                        stat(pcts.isEmpty ? "—" : "\(Int((pcts.reduce(0, +) / Double(pcts.count)).rounded()))%", "Average", "chart.line.uptrend.xyaxis", "mint")
                        stat("\(awaiting.count)", "Awaiting score", "hourglass", "butter")
                    }
                }
            }
            if exams.isEmpty {
                EmptyCard(title: "No exams yet", detail: "Tap + to add a quiz, trial or exam.", icon: "calendar", color: "peach")
            }
            section("This week", thisWeek)
            section("Upcoming", later)
            section("Awaiting score", awaiting)
            if !scored.isEmpty {
                VStack(alignment: .leading, spacing: 10) {
                    SectionTitle(title: "Past scores", icon: "checkmark.seal")
                    Card {
                        ForEach(scored) { e in
                            HStack(spacing: 12) {
                                DateTile(day: e["date"])
                                VStack(alignment: .leading, spacing: 3) {
                                    RowText(value: e["title"]).font(.subheadline.weight(.semibold))
                                    Text(model.subject(e["subject_id"])?["name"] ?? pretty(e["kind"])).font(.caption).foregroundStyle(theme.muted)
                                }
                                Spacer()
                                let s = e.data["score"]?.number ?? 0, m = e.data["max_score"]?.number ?? 0
                                VStack(alignment: .trailing) {
                                    Text(m > 0 ? "\(fmtScore(s))/\(fmtScore(m))" : fmtScore(s)).font(.system(.headline, design: .serif)).monospacedDigit()
                                    if m > 0 { Text("\(Int((s / m * 100).rounded()))%").font(.caption).foregroundStyle(theme.muted) }
                                }
                            }.contentShape(Rectangle()).onTapGesture { editing = e }
                            if e.id != scored.last?.id { Divider() }
                        }
                    }
                }
            }
        }
        .toolbar {
            ToolbarItem(placement: .primaryAction) { Button { adding = true } label: { Image(systemName: "plus") }.accessibilityLabel("New exam") }
        }
        .sheet(isPresented: $adding) { ExamSheet(exam: nil) }
        .sheet(item: $editing) { ExamSheet(exam: $0) }
        .sheet(item: $scoring) { ScoreSheet(exam: $0).presentationDetents([.medium]) }
    }
    private func stat(_ value: String, _ label: String, _ icon: String, _ color: String) -> some View {
        HStack(spacing: 10) {
            Tile(icon: icon, color: color)
            VStack(alignment: .leading, spacing: 1) {
                Text(value).font(.system(.title3, design: .serif).weight(.semibold)).monospacedDigit()
                Text(label).font(.caption2).foregroundStyle(theme.muted)
            }
            Spacer(minLength: 0)
        }
    }
    @ViewBuilder private func section(_ title: String, _ rows: [Row]) -> some View {
        if !rows.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                SectionTitle(title: title, icon: title == "Awaiting score" ? "hourglass" : "calendar")
                ForEach(rows) { e in ExamCard(exam: e, onEdit: { editing = e }, onScore: { scoring = e }) }
            }
        }
    }
}

struct ExamCard: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.theme) private var theme
    var exam: Row
    var onEdit: () -> Void
    var onScore: () -> Void
    @State private var newItem = ""
    var body: some View {
        let prep = model.records("task").filter { $0["exam_id"] == exam.id }
        Card {
            HStack(alignment: .top, spacing: 12) {
                DateTile(day: exam["date"])
                VStack(alignment: .leading, spacing: 5) {
                    RowText(value: exam["title"]).font(.headline)
                    HStack(spacing: 6) {
                        DayPill(day: exam["date"])
                        Badge(title: pretty(exam["kind"]), color: "lilac")
                        if let s = model.subject(exam["subject_id"]) { Badge(title: s["name"], color: s["color"]) }
                    }
                    if !exam["time"].isEmpty || !exam["scope"].isEmpty {
                        Text([exam["time"], exam["scope"]].filter { !$0.isEmpty }.joined(separator: " · ")).font(.caption).foregroundStyle(theme.muted).lineLimit(2)
                    }
                }
                Spacer(minLength: 0)
                Menu {
                    Button("Log score", systemImage: "checkmark.seal") { onScore() }
                    Button("Edit", systemImage: "pencil") { onEdit() }
                    Button("Mark missed", systemImage: "xmark.circle") { model.save("exam", exam.id, ["status": .text("missed")]) }
                    Button("Delete", systemImage: "trash", role: .destructive) { model.remove("exam", exam.id) }
                } label: { Image(systemName: "ellipsis").frame(width: 32, height: 32) }.accessibilityLabel("Exam actions")
            }
            if !prep.isEmpty {
                let done = prep.filter { $0.data.flag("done") }.count
                ProgressView(value: Double(done), total: Double(prep.count)) {
                    Text("Prep \(done)/\(prep.count)").font(.caption2.weight(.semibold)).foregroundStyle(theme.muted)
                }.tint(theme.tint("mint"))
                ForEach(prep) { TaskRow(task: $0, compact: true) }
            }
            HStack {
                Image(systemName: "plus").foregroundStyle(theme.muted)
                TextField("Add prep item", text: $newItem).font(.subheadline).submitLabel(.done).onSubmit(addPrep)
            }
            if exam["date"] <= Dates.day() {
                Button("Log score", systemImage: "checkmark.seal", action: onScore).yexButton(prominent: true)
            }
        }
    }
    private func addPrep() {
        let t = newItem.trimmingCharacters(in: .whitespaces)
        guard !t.isEmpty else { return }
        if model.save("task", nil, ["title": .text(t), "exam_id": .text(exam.id), "subject_id": .optional(exam["subject_id"].isEmpty ? nil : exam["subject_id"]),
                                    "due_date": exam["date"].isEmpty ? .null : .text(exam["date"])]) { newItem = "" }
    }
}

struct ScoreSheet: View {
    @EnvironmentObject private var model: AppModel
    var exam: Row
    @State private var score = ""
    @State private var max = ""
    var body: some View {
        Sheet(title: "Log score", save: {
            guard let s = Double(score.replacingOccurrences(of: ",", with: ".")) else { model.error = "Enter a score."; return false }
            var data: Record = ["score": .real(s), "status": .text("done")]
            if let m = Double(max.replacingOccurrences(of: ",", with: ".")), m > 0 { data["max_score"] = .real(m) }
            return model.save("exam", exam.id, data)
        }) {
            Section(exam["title"]) {
                TextField("Score", text: $score).keyboardType(.decimalPad)
                TextField("Out of", text: $max).keyboardType(.decimalPad)
            }
            Section { Text("Logging a score marks the exam as done.").font(.footnote).foregroundStyle(.secondary) }
        }
        .onAppear {
            if let s = exam.data["score"]?.number { score = fmtScore(s) }
            if let m = exam.data["max_score"]?.number { max = fmtScore(m) }
        }
    }
}

struct ExamSheet: View {
    @EnvironmentObject private var model: AppModel
    var exam: Row?
    @State private var title = ""
    @State private var kind = "exam"
    @State private var subject = ""
    @State private var date = Dates.day(Dates.add(7))
    @State private var time = ""
    @State private var scope = ""
    @State private var notes = ""
    @State private var remind = true
    @State private var status = "upcoming"
    @State private var loaded = false
    var body: some View {
        Sheet(title: exam == nil ? "New exam" : "Edit exam", save: save) {
            Section {
                TextField("Title", text: $title).environment(\.layoutDirection, isRTL(title) ? .rightToLeft : .leftToRight)
                Picker("Kind", selection: $kind) { ForEach(["quiz", "trial", "exam", "homework", "other"], id: \.self) { Text(pretty($0)).tag($0) } }
                SubjectPicker(selection: $subject)
            }
            Section {
                DateField(title: "Date", value: $date)
                TextField("Time (e.g. 9:00 AM)", text: $time)
                TextField("Scope / chapters", text: $scope, axis: .vertical)
                Toggle("Remind me", isOn: $remind)
                if exam != nil { Picker("Status", selection: $status) { ForEach(["upcoming", "done", "missed", "cancelled"], id: \.self) { Text(pretty($0)).tag($0) } } }
            }
            Section("Notes") { TextField("Notes", text: $notes, axis: .vertical).lineLimit(3...10) }
            if let exam { Section { Button("Delete exam", role: .destructive) { model.remove("exam", exam.id) } } }
        }
        .onAppear {
            guard !loaded, let e = exam else { return }
            loaded = true
            title = e["title"]; kind = e["kind"].isEmpty ? "exam" : e["kind"]; subject = e["subject_id"]
            date = e["date"].isEmpty ? Dates.day() : e["date"]; time = e["time"]; scope = e["scope"]; notes = e["notes"]
            remind = e.data.flag("remind"); status = e["status"].isEmpty ? "upcoming" : e["status"]
        }
    }
    private func save() -> Bool {
        let t = title.trimmingCharacters(in: .whitespaces)
        guard !t.isEmpty else { model.error = "Give the exam a title."; return false }
        var data: Record = ["title": .text(t), "kind": .text(kind), "subject_id": subject.isEmpty ? .null : .text(subject),
                            "date": .text(date), "time": .text(time), "scope": .text(scope), "notes": .text(notes), "remind": .bool(remind)]
        if exam != nil { data["status"] = .text(status) }
        return model.save("exam", exam?.id, data)
    }
}
