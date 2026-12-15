import SwiftUI

struct TasksPage: View {
    @EnvironmentObject private var model: AppModel
    @State private var filter = "Today"
    @State private var editing: Row?
    @State private var adding = false
    private var today: String { Dates.day() }
    var body: some View {
        let all = model.records("task")
        let shown: [Row] = {
            switch filter {
            case "Today": return all.filter { !$0.data.flag("done") && (!$0["due_date"].isEmpty && $0["due_date"] <= today) }
            case "Upcoming": return all.filter { !$0.data.flag("done") && $0["due_date"] > today }.sorted { $0["due_date"] < $1["due_date"] }
            case "Done": return all.filter { $0.data.flag("done") }.sorted { $0["done_at"] > $1["done_at"] }
            default: return all.filter { !$0.data.flag("done") }
            }
        }()
        Page(eyebrow: "Tasks", title: "Tasks", subtitle: "\(all.filter { !$0.data.flag("done") }.count) open · \(all.filter { $0.data.flag("done") && Dates.activityDay($0["done_at"]) == today }.count) done today") {
            Segments(options: ["Today", "Upcoming", "All", "Done"], selection: $filter)
            if shown.isEmpty {
                EmptyCard(title: filter == "Done" ? "Nothing completed yet" : "All clear", detail: "Tap + to add a task.", icon: "checkmark.circle", color: "mint")
            } else {
                Card {
                    ForEach(shown) { t in
                        TaskRow(task: t).contentShape(Rectangle()).onTapGesture { editing = t }
                            .contextMenu {
                                Button("Edit", systemImage: "pencil") { editing = t }
                                Button("Delete", systemImage: "trash", role: .destructive) { model.remove("task", t.id) }
                            }
                        if t.id != shown.last?.id { Divider() }
                    }
                }
            }
        }
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button { adding = true } label: { Image(systemName: "plus") }.accessibilityLabel("New task")
            }
        }
        .sheet(isPresented: $adding) { TaskSheet(task: nil, defaultDue: filter == "Today" ? today : "") }
        .sheet(item: $editing) { t in TaskSheet(task: t) }
    }
}

struct TaskRow: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.theme) private var theme
    var task: Row
    var compact = false
    @State private var bump = false
    var body: some View {
        let done = task.data.flag("done")
        HStack(alignment: .top, spacing: 12) {
            Button {
                withAnimation(.spring(response: 0.3, dampingFraction: 0.55)) { bump.toggle() }
                model.save("task", task.id, ["done": .bool(!done)])
            } label: {
                Image(systemName: done ? "checkmark.circle.fill" : "circle")
                    .font(.system(size: 22)).foregroundStyle(done ? theme.tint("mint") : theme.muted)
                    .scaleEffect(bump ? 1.0 : 1.0).symbolEffect(.bounce, value: bump)
            }
            .buttonStyle(.plain)
            .sensoryFeedback(.success, trigger: bump)
            .accessibilityLabel(done ? "Mark not done" : "Mark done")
            VStack(alignment: .leading, spacing: 5) {
                RowText(value: task["title"]).font(.subheadline.weight(.medium))
                    .strikethrough(done).foregroundStyle(done ? theme.muted : theme.ink)
                if !compact || !task["subject_id"].isEmpty {
                    HStack(spacing: 6) {
                        if task["priority"] != "none", !task["priority"].isEmpty {
                            Badge(title: pretty(task["priority"]), color: task["priority"] == "high" ? "rose" : task["priority"] == "medium" ? "butter" : "sky")
                        }
                        if let s = model.subject(task["subject_id"]) { Badge(title: s["name"], color: s["color"]) }
                        if !task["due_date"].isEmpty && !compact {
                            Badge(title: relativeDay(task["due_date"]), color: task["due_date"] < Dates.day() && !done ? "rose" : "sand")
                        }
                        if !task["repeat"].isEmpty, task["repeat"] != "none" {
                            Image(systemName: "repeat").font(.caption2).foregroundStyle(theme.muted).accessibilityLabel("Repeats \(task["repeat"])")
                        }
                    }
                }
            }
            Spacer(minLength: 0)
        }.padding(.vertical, 3)
    }
}

struct TaskSheet: View {
    @EnvironmentObject private var model: AppModel
    var task: Row?
    var defaultDue = ""
    var examID = ""
    @State private var title = ""
    @State private var notes = ""
    @State private var priority = "none"
    @State private var hasDue = false
    @State private var due = Dates.day()
    @State private var repeatRule = "none"
    @State private var subject = ""
    @State private var loaded = false
    var body: some View {
        Sheet(title: task == nil ? "New task" : "Edit task", save: save) {
            Section {
                TextField("What needs doing?", text: $title).environment(\.layoutDirection, isRTL(title) ? .rightToLeft : .leftToRight)
                TextField("Notes", text: $notes, axis: .vertical).lineLimit(2...6)
            }
            Section {
                Picker("Priority", selection: $priority) { ForEach(["none", "low", "medium", "high"], id: \.self) { Text(pretty($0)).tag($0) } }
                    .pickerStyle(.segmented)
                Toggle("Due date", isOn: $hasDue.animation())
                if hasDue { DateField(title: "Due", value: $due) }
                Picker("Repeat", selection: $repeatRule) {
                    Text("Never").tag("none"); Text("Daily").tag("daily"); Text("Weekdays (Sat–Thu)").tag("weekdays"); Text("Weekly").tag("weekly")
                }
                SubjectPicker(selection: $subject)
            }
            if let task {
                Section { Button("Delete task", role: .destructive) { model.remove("task", task.id) } }
            }
        }
        .onAppear {
            guard !loaded else { return }
            loaded = true
            if let t = task {
                title = t["title"]; notes = t["notes"]; priority = t["priority"].isEmpty ? "none" : t["priority"]
                hasDue = !t["due_date"].isEmpty; due = hasDue ? t["due_date"] : Dates.day()
                repeatRule = t["repeat"].isEmpty ? "none" : t["repeat"]; subject = t["subject_id"]
            } else if !defaultDue.isEmpty { hasDue = true; due = defaultDue }
        }
    }
    private func save() -> Bool {
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { model.error = "Give the task a title."; return false }
        var data: Record = ["title": .text(trimmed), "notes": .text(notes), "priority": .text(priority),
                            "due_date": hasDue ? .text(due) : .null, "repeat": .text(repeatRule),
                            "subject_id": subject.isEmpty ? .null : .text(subject)]
        if task == nil, !examID.isEmpty { data["exam_id"] = .text(examID) }
        return model.save("task", task?.id, data)
    }
}
