import SwiftUI

private let monthFormat = Dates.formatter("MMM"), dayNumberFormat = Dates.formatter("dd"), weekdayFormat = Dates.formatter("EEE")

struct DateTile: View {
    @Environment(\.theme) private var theme
    var day: String
    var compact = false
    var body: some View {
        let d = Dates.parseDay(day)
        VStack(spacing: 0) {
            Text(d.map { monthFormat.string(from: $0).uppercased() } ?? "--").font(.system(size: compact ? 9 : 10, weight: .bold)).tracking(1).foregroundStyle(.white)
                .frame(maxWidth: .infinity).padding(.vertical, compact ? 2 : 3).background(theme.tint("rose"))
            Text(d.map { dayNumberFormat.string(from: $0) } ?? "--").font(.system(size: compact ? 18 : 22, weight: .bold)).monospacedDigit().padding(.top, 1)
            if !compact { Text(d.map { weekdayFormat.string(from: $0) } ?? "").font(.system(size: 10, weight: .medium)).foregroundStyle(theme.muted).padding(.bottom, 4) }
        }
        .padding(.bottom, compact ? 3 : 0)
        .frame(width: compact ? 42 : 54)
        .background(theme.canvas)
        .clipShape(RoundedRectangle(cornerRadius: compact ? 9 : 11, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: compact ? 9 : 11, style: .continuous).strokeBorder(theme.ink.opacity(0.08)))
        .environment(\.layoutDirection, .leftToRight)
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

struct ExamsContent: View {
    @Environment(AppModel.self) private var model
    @Environment(\.theme) private var theme
    @State private var editing: Row?
    @State private var scoring: Row?
    var body: some View {
        let today = Dates.day()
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
        VStack(alignment: .leading, spacing: 22) {
            HStack(spacing: 0) {
                metric("\(thisWeek.count)", "This week")
                Divider().frame(height: 30)
                metric("\(upcoming.count)", "Upcoming")
                Divider().frame(height: 30)
                metric(pcts.isEmpty ? "—" : "\(Int((pcts.reduce(0, +) / Double(pcts.count)).rounded()))%", "Average")
            }
            .padding(.vertical, 12).cardSurface()
            if exams.isEmpty { EmptyLine(text: "No exams yet. Tap + to add a quiz, trial or exam.", icon: "calendar") }
            section("Awaiting score", awaiting)
            section("This week", thisWeek)
            section("Later", later)
            if !scored.isEmpty {
                SectionHeader(title: "Past scores")
                ListCard(items: scored) { e in
                    HStack(spacing: 12) {
                        ExamLineTitle(exam: e)
                        let s = e.data["score"]?.number ?? 0, m = e.data["max_score"]?.number ?? 0
                        VStack(alignment: .trailing, spacing: 1) {
                            Text(m > 0 ? "\(Int((s / m * 100).rounded()))%" : fmtScore(s)).font(.system(.headline).weight(.semibold)).monospacedDigit()
                                .foregroundStyle(theme.tintInk(m > 0 ? scoreTint(s / m * 100) : "sand"))
                            if m > 0 { Text("\(fmtScore(s))/\(fmtScore(m))").font(.caption2).monospacedDigit().foregroundStyle(theme.muted) }
                        }
                    }.contentShape(Rectangle()).onTapGesture { editing = e }
                }
            }
        }
        .sheet(item: $editing) { ExamSheet(exam: $0) }
        .sheet(item: $scoring) { ScoreSheet(exam: $0).presentationDetents([.medium]) }
    }
    private func metric(_ value: String, _ label: String) -> some View {
        VStack(spacing: 2) {
            Text(value).font(.system(.title3).weight(.bold)).monospacedDigit()
            Text(label).font(.caption2).foregroundStyle(theme.muted)
        }.frame(maxWidth: .infinity)
    }
    @ViewBuilder private func section(_ title: String, _ rows: [Row]) -> some View {
        if !rows.isEmpty {
            SectionHeader(title: title, detail: "\(rows.count)")
            VStack(spacing: 10) {
                ForEach(rows) { e in ExamCard(exam: e, onEdit: { editing = e }, onScore: { scoring = e }) }
            }
        }
    }
}

func scoreTint(_ p: Double) -> String { p >= 85 ? "mint" : p >= 70 ? "butter" : p >= 55 ? "peach" : "rose" }

struct ExamLineTitle: View {
    @Environment(AppModel.self) private var model
    @Environment(\.theme) private var theme
    var exam: Row
    var body: some View {
        HStack(spacing: 12) {
            DateTile(day: exam["date"], compact: true)
            VStack(alignment: .leading, spacing: 2) {
                RowText(value: exam["title"]).font(.subheadline.weight(.semibold)).lineLimit(1)
                HStack(spacing: 4) {
                    ForEach(Array([model.subject(exam["subject_id"])?["name"] ?? "", pretty(exam["kind"]), model.time(exam["time"])].filter { !$0.isEmpty }.enumerated()), id: \.offset) { i, part in
                        if i > 0 { Text("·") }
                        Text(part)
                    }
                }.font(.caption).foregroundStyle(theme.muted).lineLimit(1)
            }
        }.textDirection(exam["title"])
    }
}

struct ExamCard: View {
    @Environment(AppModel.self) private var model
    @Environment(\.theme) private var theme
    var exam: Row
    var onEdit: () -> Void
    var onScore: () -> Void
    @State private var expanded = false
    @State private var newItem = ""
    var body: some View {
        let prep = model.records("task").filter { $0["exam_id"] == exam.id }
        let done = prep.filter { $0.data.flag("done") }.count
        let past = exam["date"] < Dates.day()
        Card(padding: 14, spacing: 10) {
            HStack(spacing: 12) {
                ExamLineTitle(exam: exam)
                if past {
                    Button("Log score", action: onScore).font(.caption.weight(.semibold)).yexButton(prominent: true)
                } else { DayPill(day: exam["date"]) }
                Menu {
                    Button("Log score", systemImage: "checkmark.seal") { onScore() }
                    Button("Edit", systemImage: "pencil") { onEdit() }
                    Button("Mark missed", systemImage: "xmark.circle") { model.save("exam", exam.id, ["status": .text("missed")]) }
                    Button("Delete", systemImage: "trash", role: .destructive) { model.remove("exam", exam.id) }
                } label: { Image(systemName: "ellipsis").font(.subheadline.weight(.semibold)).foregroundStyle(theme.muted).frame(width: 28, height: 32) }
                .accessibilityLabel("Exam actions")
            }
            if !exam["scope"].isEmpty {
                RowText(value: exam["scope"]).font(.caption).foregroundStyle(theme.muted).lineLimit(2)
            }
            Button { withAnimation(.snappy) { expanded.toggle() } } label: {
                HStack(spacing: 8) {
                    if prep.isEmpty {
                        Label("Add prep", systemImage: "plus").font(.caption.weight(.semibold))
                    } else {
                        Text("Prep \(done)/\(prep.count)").font(.caption.weight(.semibold)).monospacedDigit()
                        ProgressView(value: Double(done), total: Double(prep.count)).tint(theme.tint("mint"))
                    }
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.down").font(.caption2.weight(.bold)).rotationEffect(.degrees(expanded ? 180 : 0))
                }.foregroundStyle(theme.muted).contentShape(Rectangle())
            }.buttonStyle(.plain)
            if expanded {
                ForEach(prep) { TaskRow(task: $0) }
                HStack(spacing: 12) {
                    Image(systemName: "plus").foregroundStyle(theme.muted).frame(width: 22)
                    TextField("Add prep item", text: $newItem).font(.subheadline).submitLabel(.done).onSubmit(addPrep).textDirection(newItem)
                }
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
    @Environment(AppModel.self) private var model
    var exam: Row
    @State private var score = ""
    @State private var max = ""
    var body: some View {
        Sheet(title: "Log score", save: {
            guard let s = Double(score.replacingOccurrences(of: ",", with: ".")) else { model.error = "Enter a score."; return false }
            var data: Record = ["score": .real(s), "status": .text("done")]
            if let m = Double(max.replacingOccurrences(of: ",", with: ".")), m > 0 { data["max_score"] = .real(m) }
            guard model.save("exam", exam.id, data) else { return false }
            Feedback.play(.chime)
            return true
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
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    var exam: Row?
    @State private var title = ""
    @State private var kind = "exam"
    @State private var subject = ""
    @State private var date = Dates.day(Dates.add(7))
    @State private var timed = false
    @State private var time = 9 * 60
    @State private var length = 120
    /// Older versions let anything be typed as a time; words stay until a real one is set.
    @State private var words = ""
    @State private var scope = ""
    @State private var notes = ""
    @State private var remind = true
    @State private var status = "upcoming"
    @State private var loaded = false
    var body: some View {
        Sheet(title: exam == nil ? "New exam" : "Edit exam", save: save) {
            Section {
                TextField("Title", text: $title).textDirection(title)
                Picker("Kind", selection: $kind) { ForEach(["quiz", "trial", "exam", "homework", "other"], id: \.self) { Text(pretty($0)).tag($0) } }
                SubjectPicker(selection: $subject)
            }
            Section {
                DateField(title: "Date", value: $date)
                Toggle(words.isEmpty || timed ? "Set a time" : "Set a time (now “\(words)”)", isOn: $timed.animation())
                if timed {
                    TimeField(title: "Starts", minutes: $time)
                    LengthPicker(minutes: $length)
                }
                TextField("Scope / chapters", text: $scope, axis: .vertical)
                Toggle("Remind me", isOn: $remind)
                if exam != nil { Picker("Status", selection: $status) { ForEach(["upcoming", "done", "missed", "cancelled"], id: \.self) { Text(pretty($0)).tag($0) } } }
            }
            Section("Notes") { TextField("Notes", text: $notes, axis: .vertical).lineLimit(3...10) }
            if let exam { Section { Button("Delete exam", role: .destructive) { model.remove("exam", exam.id); dismiss() } } }
        }
        .onAppear {
            guard !loaded, let e = exam else { return }
            loaded = true
            title = e["title"]; kind = e["kind"].isEmpty ? "exam" : e["kind"]; subject = e["subject_id"]
            date = e["date"].isEmpty ? Dates.day() : e["date"]; scope = e["scope"]; notes = e["notes"]
            length = AppModel.examMinutes(e)
            if let at = DayTime.minutes(e["time"]) { timed = true; time = at } else { words = e["time"] }
            remind = e.data.flag("remind"); status = e["status"].isEmpty ? "upcoming" : e["status"]
        }
    }
    private func save() -> Bool {
        let t = title.trimmingCharacters(in: .whitespaces)
        guard !t.isEmpty else { model.error = "Give the exam a title."; return false }
        var data: Record = ["title": .text(t), "kind": .text(kind), "subject_id": subject.isEmpty ? .null : .text(subject),
                            "date": .text(date), "time": timed ? .text(DayTime.store(time)) : words.isEmpty ? .null : .text(words), "scope": .text(scope), "notes": .text(notes), "remind": .bool(remind)]
        if timed && length != exam.map({ AppModel.examMinutes($0) }) { data["duration_min"] = .int(length) }
        if exam != nil { data["status"] = .text(status) }
        return model.save("exam", exam?.id, data)
    }
}
