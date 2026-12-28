import SwiftUI

/// Tasks, the calendar and exams on one screen behind a switch.
struct PlanPage: View {
    @Environment(AppModel.self) private var model
    @Environment(Router.self) private var router
    @State private var addingTask = false
    @State private var addingExam = false
    @State private var addingSession = false
    var body: some View {
        @Bindable var router = router
        let today = Dates.day()
        let open = model.records("task").filter { !$0.data.flag("done") }.count
        let upcoming = model.records("exam").filter { $0["status"] == "upcoming" && $0["date"] >= today }.count
        Page(title: "Plan", subtitle: "\(open) open task\(open == 1 ? "" : "s") · \(upcoming) upcoming exam\(upcoming == 1 ? "" : "s")") {
            HeaderButton(icon: "plus", label: router.plan == "Tasks" ? "New task" : router.plan == "Calendar" ? "New session" : "New exam") {
                switch router.plan {
                case "Tasks": addingTask = true
                case "Calendar": addingSession = true
                default: addingExam = true
                }
            }
        } content: {
            Segments(options: ["Tasks", "Calendar", "Exams"], selection: $router.plan)
            switch router.plan {
            case "Tasks": TasksContent()
            case "Calendar": CalendarContent()
            default: ExamsContent()
            }
        }
        .sheet(isPresented: $addingTask) { TaskSheet(task: nil, defaultDue: today) }
        .sheet(isPresented: $addingExam) { ExamSheet(exam: nil) }
        .sheet(isPresented: $addingSession) { EventSheet(day: router.day, start: router.day == today ? min(22, Dates.calendar.component(.hour, from: Date()) + 1) * 60 : 17 * 60) }
    }
}

struct TasksContent: View {
    @Environment(AppModel.self) private var model
    @State private var filter = "Today"
    @State private var editing: Row?
    var body: some View {
        let today = Dates.day()
        let all = model.records("task")
        let open = all.filter { !$0.data.flag("done") }
        let groups: [(String, [Row])] = {
            switch filter {
            case "Today":
                return [("Overdue", open.filter { !$0["due_date"].isEmpty && $0["due_date"] < today }),
                        ("Today", open.filter { $0["due_date"] == today })]
            case "Upcoming":
                let later = open.filter { $0["due_date"] > today }.sorted { $0["due_date"] < $1["due_date"] }
                return Dictionary(grouping: later) { $0["due_date"] }.sorted { $0.key < $1.key }.map { (relativeDay($0.key) == "Tomorrow" ? "Tomorrow" : shortDate($0.key), $0.value) }
            case "Done":
                return [("Completed", all.filter { $0.data.flag("done") }.sorted { $0["done_at"] > $1["done_at"] })]
            default:
                return [("Dated", open.filter { !$0["due_date"].isEmpty }.sorted { $0["due_date"] < $1["due_date"] }),
                        ("Someday", open.filter { $0["due_date"].isEmpty })]
            }
        }().filter { !$0.1.isEmpty }
        VStack(alignment: .leading, spacing: 18) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(["Today", "Upcoming", "All", "Done"], id: \.self) { f in
                        Chip(title: f, count: f == "Today" ? open.filter { !$0["due_date"].isEmpty && $0["due_date"] <= today }.count : nil, selected: filter == f) {
                            withAnimation(.snappy) { filter = f }
                        }
                    }
                }
            }
            if groups.isEmpty {
                EmptyLine(text: filter == "Done" ? "Nothing completed yet." : "All clear. Tap + to add a task.", icon: "checkmark.circle")
            }
            ForEach(groups, id: \.0) { group in
                VStack(alignment: .leading, spacing: 8) {
                    if groups.count > 1 || filter == "Upcoming" {
                        Text(group.0.uppercased()).font(.caption2.weight(.bold)).tracking(1.2).foregroundStyle(.secondary).padding(.horizontal, 4)
                    }
                    ListCard(items: group.1) { t in
                        TaskRow(task: t, showDue: filter != "Today").contentShape(Rectangle()).onTapGesture { editing = t }
                            .contextMenu {
                                Button("Edit", systemImage: "pencil") { editing = t }
                                Button("Delete", systemImage: "trash", role: .destructive) { model.remove("task", t.id) }
                            }
                    }
                }
            }
        }
        .sheet(item: $editing) { t in TaskSheet(task: t) }
    }
}

struct TaskRow: View {
    @Environment(AppModel.self) private var model
    @Environment(\.theme) private var theme
    var task: Row
    var showDue = false
    @State private var completing = false
    var body: some View {
        let done = task.data.flag("done") || completing
        let subject = model.subject(task["subject_id"])
        let priority = task["priority"]
        let overdue = !done && !task["due_date"].isEmpty && task["due_date"] < Dates.day()
        HStack(alignment: .center, spacing: 12) {
            Button(action: toggle) {
                Image(systemName: done ? "checkmark.circle.fill" : "circle")
                    .font(.system(size: 22)).foregroundStyle(done ? theme.tint("mint") : priority == "high" ? theme.tint("rose") : theme.muted)
                    .contentTransition(.symbolEffect(.replace))
                    .symbolEffect(.bounce, value: done)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(done ? "Mark not done" : "Mark done")
            VStack(alignment: .leading, spacing: 3) {
                RowText(value: task["title"]).font(.subheadline.weight(.medium))
                    .foregroundStyle(done ? theme.muted : theme.ink)
                    .strike(done, color: theme.muted)
                let repeatDays = RepeatRule.days(of: task)
                let subtasks = Subtask.list(task.data.values("subtasks"))
                let progress = subtasks.isEmpty ? "" : "\(subtasks.filter(\.done).count)/\(subtasks.count)"
                let meta = [subject?["name"] ?? "", progress, showDue || overdue ? relativeDay(task["due_date"]) : "", model.time(task["due_time"]),
                            repeatDays.isEmpty ? "" : RepeatRule.label(repeatDays), usually(done)].filter { !$0.isEmpty }
                if !meta.isEmpty {
                    HStack(spacing: 5) {
                        if let subject { Circle().fill(theme.tint(subject["color"])).frame(width: 6, height: 6) }
                        ForEach(Array(meta.enumerated()), id: \.offset) { i, part in
                            if i > 0 { Text("·") }
                            Text(part).foregroundStyle(overdue && part == relativeDay(task["due_date"]) ? theme.tint("rose") : theme.muted)
                        }
                    }.font(.caption).lineLimit(1)
                }
            }
            if priority == "high" || priority == "medium" {
                Image(systemName: priority == "high" ? "flag.fill" : "flag").font(.caption).foregroundStyle(theme.tint(priority == "high" ? "rose" : "butter"))
                    .accessibilityLabel("\(priority) priority")
            }
        }
        .textDirection(task["title"])
    }
    private func usually(_ done: Bool) -> String {
        guard !done, task.data["estimate_min"]?.number == nil else { return "" }
        return model.usual.task(id: task.id, subject: task["subject_id"], title: task["title"]).map { "usually \($0.text)" } ?? ""
    }
    /// Completing plays the tick and draws the strike first, then saves so the row can leave.
    private func toggle() {
        if task.data.flag("done") {
            Feedback.play(.tick)
            model.save("task", task.id, ["done": .bool(false)])
        } else if !completing {
            Feedback.play(.tick)
            withAnimation(.snappy(duration: 0.2)) { completing = true }
            Task {
                try? await Task.sleep(for: .milliseconds(500))
                withAnimation(.easeOut(duration: 0.25)) { _ = model.save("task", task.id, ["done": .bool(true)]) }
                completing = false
            }
        }
    }
}

struct TaskSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    var task: Row?
    var defaultDue = ""
    var examID = ""
    @State private var title = ""
    @State private var notes = ""
    @State private var priority = "none"
    @State private var hasDue = false
    @State private var due = Dates.day()
    @State private var timed = false
    @State private var time = 17 * 60
    @State private var repeatDays: [String] = []
    @State private var increment = false
    @State private var subject = ""
    @State private var subtasks: [Subtask] = []
    @State private var newSubtask = ""
    @State private var loaded = false
    var body: some View {
        Sheet(title: task == nil ? "New task" : "Edit task", save: save) {
            let usual = model.usual
            Section {
                TextField("What needs doing?", text: $title).textDirection(title)
                TextField("Notes", text: $notes, axis: .vertical).lineLimit(2...6).textDirection(notes)
            } footer: {
                if let u = usual.task(id: task?.id ?? "", subject: subject, title: title) {
                    Text("Usually takes you \(u.text), from the last \(u.times) like it.")
                }
            }
            SubtasksSection(items: $subtasks, draft: $newSubtask) { part in
                usual.part(part, id: task?.id ?? "", subject: subject, title: title)?.text
            }
            Section {
                Picker("Priority", selection: $priority) { ForEach(["none", "low", "medium", "high"], id: \.self) { Text(pretty($0)).tag($0) } }
                    .pickerStyle(.segmented)
                Toggle("Due date", isOn: $hasDue.animation())
                if hasDue {
                    DateField(title: "Due", value: $due)
                    Toggle("Set a time", isOn: $timed.animation())
                    if timed { TimeField(title: "Time", minutes: $time) }
                }
                RepeatDaysField(days: $repeatDays)
                    .onChange(of: repeatDays) { _, days in
                        // A repeating task needs a day to start from.
                        guard !hasDue, days != (task.map { RepeatRule.days(of: $0) } ?? []), let first = RepeatRule.next(days, after: Date(), inclusive: true) else { return }
                        withAnimation { hasDue = true; due = Dates.day(first) }
                    }
                if !repeatDays.isEmpty {
                    let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
                    let bumped = Database.bumpLastNumber(trimmed)
                    Toggle(isOn: $increment) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Numbering")
                            Text(increment
                                 ? (bumped != trimmed ? "Next: \(bumped)" : "Add a number to the title (e.g. Lecture 53)")
                                 : "Auto-number each repeat")
                                .font(.caption).foregroundStyle(.secondary).lineLimit(1)
                                .textDirection(trimmed)
                        }
                    }
                }
                SubjectPicker(selection: $subject)
            }
            if let task {
                Section { Button("Delete task", role: .destructive) { model.remove("task", task.id); dismiss() } }
            }
        }
        .onAppear {
            guard !loaded else { return }
            loaded = true
            if let t = task {
                title = t["title"]; notes = t["notes"]; priority = t["priority"].isEmpty ? "none" : t["priority"]
                hasDue = !t["due_date"].isEmpty; due = hasDue ? t["due_date"] : Dates.day()
                if let at = DayTime.minutes(t["due_time"]) { timed = true; time = at }
                subtasks = Subtask.list(t.data.values("subtasks"))
                repeatDays = RepeatRule.days(of: t); increment = t.data.flag("increment"); subject = t["subject_id"]
            } else if !defaultDue.isEmpty { hasDue = true; due = defaultDue }
        }
    }
    private func save() -> Bool {
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { model.error = "Give the task a title."; return false }
        let rule = RepeatRule.rule(for: repeatDays)
        // Text still in the add field counts too.
        let parts = (subtasks + [Subtask(title: newSubtask)]).filter { !$0.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
        var data: Record = ["title": .text(trimmed), "notes": .text(notes), "priority": .text(priority),
                            "due_date": hasDue ? .text(due) : .null, "due_time": hasDue && timed ? .text(DayTime.store(time)) : .null, "repeat": .text(rule.rule),
                            "repeat_days": .array(rule.stored.map { .text($0) }),
                            "subtasks": Subtask.values(parts),
                            "increment": .bool(!repeatDays.isEmpty && increment),
                            "subject_id": subject.isEmpty ? .null : .text(subject)]
        if task == nil, !examID.isEmpty { data["exam_id"] = .text(examID) }
        return model.save("task", task?.id, data)
    }
}
