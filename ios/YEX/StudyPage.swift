import SwiftUI

let progressOptions = ["not_started", "in_progress", "done", "revised"]
let progressLabel = ["not_started": "Not started", "in_progress": "In progress", "done": "Done", "revised": "Revised"]
let progressTint = ["not_started": "sand", "in_progress": "butter", "done": "mint", "revised": "sky"]
let kindLabel = ["concept": "Concept", "careless": "Careless", "calculation": "Calculation", "misread": "Misread", "memory": "Memory", "time": "Time pressure", "other": "Other"]
let kindTint = ["concept": "lilac", "careless": "peach", "calculation": "sky", "misread": "butter", "memory": "teal", "time": "rose", "other": "sand"]
let statusMeta: [String: (label: String, tint: String)] = ["open": ("New", "rose"), "reviewing": ("Reviewing", "butter"), "mastered": ("Mastered", "mint")]
func letter(_ i: Int) -> String { String(UnicodeScalar(65 + i)!) }
private func isDone(_ lesson: Row) -> Bool { lesson["status"] == "done" || lesson["status"] == "revised" }

// MARK: - Study home

struct StudyPage: View {
    @Environment(AppModel.self) private var model
    @Environment(Router.self) private var router
    @Environment(\.theme) private var theme
    @State private var addingSubject = false
    var body: some View {
        let subjects = model.records("subject").filter { !$0.data.flag("archived") }
        let lessons = Dictionary(grouping: model.records("lesson")) { $0["subject_id"] }
        let open = Dictionary(grouping: model.records("mistake").filter { $0["status"] != "mastered" }) { $0["subject_id"] }
        let due = model.dueReviews.count
        Page(title: "Study", subtitle: "\(subjects.count) subject\(subjects.count == 1 ? "" : "s")") {
            HeaderButton(icon: "plus", label: "New subject") { addingSubject = true }
        } content: {
            if due > 0 {
                Button { router.review = .due } label: {
                    HStack(spacing: 12) {
                        Tile(icon: "brain.head.profile", color: "lilac", size: 34)
                        VStack(alignment: .leading, spacing: 1) {
                            Text("\(due) mistake\(due == 1 ? "" : "s") due").font(.subheadline.weight(.semibold))
                            Text("Review them one at a time").font(.caption).foregroundStyle(theme.muted)
                        }
                        Spacer()
                        Text("Review").font(.subheadline.weight(.semibold)).foregroundStyle(theme.accent)
                    }
                    .padding(14).cardSurface()
                }.buttonStyle(.plain)
            }
            if subjects.isEmpty {
                EmptyLine(text: "No subjects yet. Pair with YEX on Windows or tap +.", icon: "books.vertical")
            } else {
                ListCard(items: subjects) { s in
                    NavigationLink(value: Route.subject(s.id)) {
                        SubjectRow(subject: s, lessons: lessons[s.id] ?? [], open: open[s.id]?.count ?? 0)
                    }.buttonStyle(.plain)
                }
            }
        }
        .sheet(isPresented: $addingSubject) { SubjectSheet(subject: nil) }
    }
}

struct SubjectRow: View {
    @Environment(\.theme) private var theme
    var subject: Row
    var lessons: [Row]
    var open: Int
    var body: some View {
        let done = lessons.filter(isDone).count
        let pct = lessons.isEmpty ? 0 : Double(done) / Double(lessons.count)
        HStack(spacing: 12) {
            Tile(icon: subjectIcon(subject["icon"]), color: subject["color"], size: 40)
            VStack(alignment: .leading, spacing: 5) {
                RowText(value: subject["name"]).font(.body.weight(.semibold)).lineLimit(1)
                HStack(spacing: 8) {
                    ProgressView(value: pct).tint(theme.tint(subject["color"])).frame(maxWidth: 90)
                    Text("\(done)/\(lessons.count) lessons").font(.caption).monospacedDigit().foregroundStyle(theme.muted)
                    if open > 0 { Text("· \(open) open").font(.caption).foregroundStyle(theme.tintInk("rose")) }
                }
            }
            Image(systemName: "chevron.forward").font(.caption.weight(.semibold)).foregroundStyle(theme.muted.opacity(0.6))
        }
        .contentShape(Rectangle())
        .textDirection(subject["name"])
    }
}

/// Soft subject-colored wash behind the top of subject and lesson pages.
struct TintCover: View {
    @Environment(\.theme) private var theme
    var color: String
    var body: some View {
        LinearGradient(colors: [theme.tint(color).opacity(theme.dark ? 0.22 : 0.16), theme.canvas.opacity(0)], startPoint: .top, endPoint: .bottom)
            .frame(height: 280).frame(maxHeight: .infinity, alignment: .top).ignoresSafeArea().allowsHitTesting(false)
    }
}

// MARK: - Subject

struct SubjectPage: View {
    @Environment(AppModel.self) private var model
    @Environment(Router.self) private var router
    @Environment(\.theme) private var theme
    var subjectID: String
    @State private var newChapter = ""
    @State private var editing = false
    var body: some View {
        let subject = model.subject(subjectID)
        let color = subject?["color"] ?? "sky"
        let chapters = model.records("chapter").filter { $0["subject_id"] == subjectID }
        let lessons = model.records("lesson").filter { $0["subject_id"] == subjectID }
        let mistakes = model.records("mistake").filter { $0["subject_id"] == subjectID }
        let byChapter = Dictionary(grouping: lessons) { $0["chapter_id"] }
        let byLesson = Dictionary(grouping: mistakes) { $0["lesson_id"] }
        let open = mistakes.filter { $0["status"] != "mastered" }.count
        let done = lessons.filter(isDone).count
        let today = Dates.day()
        let exams = model.records("exam").filter { $0["subject_id"] == subjectID && $0["status"] == "upcoming" && $0["date"] >= today }.sorted { $0["date"] < $1["date"] }
        ZStack(alignment: .top) {
            theme.canvas.ignoresSafeArea()
            TintCover(color: color)
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    HStack(spacing: 14) {
                        Tile(icon: subjectIcon(subject?["icon"] ?? ""), color: color, size: 58)
                        VStack(alignment: .leading, spacing: 4) {
                            RowText(value: subject?["name"] ?? "Subject").font(.system(size: 28, weight: .bold, design: .serif))
                            Text("\(chapters.count) chapters · \(done)/\(lessons.count) lessons · \(open) open mistakes")
                                .font(.caption).foregroundStyle(theme.muted)
                        }
                    }
                    .textDirection(subject?["name"] ?? "")
                    HStack(spacing: 10) {
                        ProgressView(value: lessons.isEmpty ? 0 : Double(done) / Double(lessons.count)).tint(theme.tint(color))
                        Text("\(lessons.isEmpty ? 0 : Int((Double(done) / Double(lessons.count) * 100).rounded()))%")
                            .font(.caption.weight(.semibold)).monospacedDigit().foregroundStyle(theme.tintInk(color))
                        if open > 0 {
                            Button("Review \(open)", systemImage: "brain.head.profile") { router.review = .subject(subjectID) }
                                .font(.caption.weight(.semibold)).yexButton()
                        }
                    }
                    ForEach(chapters) { c in
                        ChapterCard(chapter: c, lessons: byChapter[c.id] ?? [], mistakes: byLesson)
                    }
                    if chapters.isEmpty {
                        EmptyLine(text: "Add the chapters from your syllabus, then the lessons inside each.", icon: "list.bullet.indent")
                    }
                    HStack(spacing: 10) {
                        Image(systemName: "plus").foregroundStyle(theme.muted)
                        TextField("New chapter", text: $newChapter).submitLabel(.done).onSubmit(addChapter).textDirection(newChapter)
                    }
                    .padding(.horizontal, 14).frame(height: 46)
                    .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(theme.ink.opacity(0.1)))
                    if !exams.isEmpty {
                        SectionHeader(title: "Upcoming")
                        ListCard(items: Array(exams.prefix(4))) { e in ExamLine(exam: e) }
                    }
                }
                .frame(maxWidth: 685, alignment: .leading).padding(.horizontal, 18).padding(.bottom, 32).frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .foregroundStyle(theme.ink)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .primaryAction) { Button("Edit") { editing = true } } }
        .sheet(isPresented: $editing) { SubjectSheet(subject: subject) }
    }
    private func addChapter() {
        let n = newChapter.trimmingCharacters(in: .whitespaces)
        let count = model.records("chapter").filter { $0["subject_id"] == subjectID }.count
        if !n.isEmpty, model.save("chapter", nil, ["subject_id": .text(subjectID), "name": .text(n), "position": .real(Double(count))]) { newChapter = "" }
    }
}

struct ChapterCard: View {
    @Environment(AppModel.self) private var model
    @Environment(\.theme) private var theme
    var chapter: Row
    var lessons: [Row]
    var mistakes: [String: [Row]]
    @State private var collapsed = false
    @State private var adding = false
    @State private var newLesson = ""
    @State private var renaming = false
    @State private var name = ""
    @FocusState private var focused: Bool
    var body: some View {
        let done = lessons.filter(isDone).count
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                Button { withAnimation(.snappy) { collapsed.toggle() } } label: {
                    HStack(spacing: 10) {
                        Image(systemName: "chevron.down").font(.caption.weight(.bold)).foregroundStyle(theme.muted)
                            .rotationEffect(.degrees(collapsed ? -90 : 0))
                        VStack(alignment: .leading, spacing: 2) {
                            RowText(value: chapter["name"]).font(.body.weight(.semibold))
                            Text(lessons.isEmpty ? "No lessons yet" : "\(done) of \(lessons.count) lessons done").font(.caption).foregroundStyle(theme.muted)
                        }
                    }.contentShape(Rectangle())
                }.buttonStyle(.plain)
                Menu {
                    Picker("Status", selection: Binding(get: { chapter["status"].isEmpty ? "not_started" : chapter["status"] },
                                                        set: { model.save("chapter", chapter.id, ["status": .text($0)]) })) {
                        ForEach(progressOptions, id: \.self) { Text(progressLabel[$0] ?? $0).tag($0) }
                    }
                    Button("Rename", systemImage: "pencil") { name = chapter["name"]; renaming = true }
                    Button("Add lesson", systemImage: "plus") { collapsed = false; adding = true; focused = true }
                    Divider()
                    Button("Delete chapter", systemImage: "trash", role: .destructive) { model.remove("chapter", chapter.id) }
                } label: {
                    Image(systemName: "ellipsis").font(.subheadline.weight(.semibold)).foregroundStyle(theme.muted).frame(width: 32, height: 32)
                }.accessibilityLabel("Chapter options")
            }
            .padding(.horizontal, 14).padding(.top, 12).padding(.bottom, lessons.isEmpty || collapsed ? 12 : 8)
            if !lessons.isEmpty && !collapsed {
                ProgressView(value: Double(done), total: Double(lessons.count)).tint(theme.accent.opacity(0.7)).padding(.horizontal, 14).padding(.bottom, 4)
            }
            if !collapsed {
                ForEach(lessons) { l in
                    LessonRow(lesson: l, mistakes: mistakes[l.id] ?? [])
                    Divider().padding(.leading, 44)
                }
                HStack(spacing: 12) {
                    Image(systemName: "plus").font(.caption.weight(.bold)).foregroundStyle(theme.muted).frame(width: 18)
                    TextField("Add lesson", text: $newLesson).font(.subheadline).focused($focused).submitLabel(.done)
                        .onSubmit(addLesson).textDirection(newLesson)
                }
                .padding(.horizontal, 14).padding(.vertical, 12)
            }
        }
        .cardSurface()
        .textDirection(chapter["name"])
        .alert("Rename chapter", isPresented: $renaming) {
            TextField("Name", text: $name)
            Button("Cancel", role: .cancel) {}
            Button("Save") { let n = name.trimmingCharacters(in: .whitespaces); if !n.isEmpty { model.save("chapter", chapter.id, ["name": .text(n)]) } }
        }
    }
    private func addLesson() {
        let n = newLesson.trimmingCharacters(in: .whitespaces)
        guard !n.isEmpty else { return }
        if model.save("lesson", nil, ["chapter_id": .text(chapter.id), "name": .text(n), "position": .real(Double(lessons.count))]) {
            newLesson = ""; focused = true
        }
    }
}

struct StatusDot: View {
    @Environment(\.theme) private var theme
    var status: String
    var size: CGFloat = 14
    var body: some View {
        ZStack {
            switch status {
            case "in_progress":
                Circle().strokeBorder(theme.tint("butter"), lineWidth: 1.5)
                Circle().trim(from: 0.5, to: 1).fill(theme.tint("butter")).rotationEffect(.degrees(90))
            case "done": Circle().fill(theme.tint("mint"))
            case "revised": Circle().fill(theme.tint("sky"))
            default: Circle().strokeBorder(theme.ink.opacity(0.3), lineWidth: 1.5)
            }
        }.frame(width: size, height: size)
    }
}

struct LessonRow: View {
    @Environment(AppModel.self) private var model
    @Environment(\.theme) private var theme
    var lesson: Row
    var mistakes: [Row]
    var body: some View {
        let open = mistakes.filter { $0["status"] != "mastered" }.count
        let status = lesson["status"].isEmpty ? "not_started" : lesson["status"]
        HStack(spacing: 12) {
            Button {
                let next = ["not_started": "in_progress", "in_progress": "done", "done": "revised", "revised": "not_started"][status] ?? "in_progress"
                if model.save("lesson", lesson.id, ["status": .text(next)]) { Feedback.play(next == "done" || next == "revised" ? .chime : .pop) }
            } label: {
                StatusDot(status: status).frame(width: 18, height: 30).contentShape(Rectangle())
                    .keyframeAnimator(initialValue: 1.0, trigger: status) { v, s in v.scaleEffect(s) } keyframes: { _ in
                        SpringKeyframe(1.35, duration: 0.12); SpringKeyframe(1.0, duration: 0.3, spring: .bouncy)
                    }
            }
            .buttonStyle(.plain)
            .accessibilityLabel("\(progressLabel[status] ?? status). Tap to advance")
            NavigationLink(value: Route.lesson(lesson.id, mistakes: false)) {
                HStack(spacing: 8) {
                    RowText(value: lesson["name"]).font(.subheadline).lineLimit(2)
                    if !lesson["notes"].isEmpty { Image(systemName: "doc.text").font(.caption2).foregroundStyle(theme.muted) }
                    if !mistakes.isEmpty {
                        Badge(title: "\(open > 0 ? open : mistakes.count)", color: open > 0 ? "rose" : "sand", icon: "exclamationmark")
                    }
                    Image(systemName: "chevron.forward").font(.caption2.weight(.semibold)).foregroundStyle(theme.muted.opacity(0.5))
                }.contentShape(Rectangle())
            }.buttonStyle(.plain)
        }
        .padding(.horizontal, 14).padding(.vertical, 5)
        .textDirection(lesson["name"])
    }
}

// MARK: - Lesson

struct LessonPage: View {
    @Environment(AppModel.self) private var model
    @Environment(Router.self) private var router
    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss
    var lessonID: String
    var startOnMistakes = false
    @State private var tab = "notes"
    @State private var name = ""
    @State private var filter = "all"
    @State private var format = "all"
    @State private var logging = false
    @State private var confirmDelete = false
    @State private var editingNotes = false
    @FocusState private var titleFocused: Bool
    var body: some View {
        let lesson = model.row("lesson", lessonID)
        let subject = model.subject(lesson?["subject_id"] ?? "")
        let chapter = model.row("chapter", lesson?["chapter_id"] ?? "")
        let mistakes = model.records("mistake").filter { $0["lesson_id"] == lessonID }
        let status = lesson?["status"].isEmpty == false ? lesson!["status"] : "not_started"
        ZStack(alignment: .top) {
            theme.canvas.ignoresSafeArea()
            TintCover(color: subject?["color"] ?? "sky")
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text([subject?["name"] ?? "", chapter?["name"] ?? ""].filter { !$0.isEmpty }.joined(separator: "  ›  "))
                            .font(.caption.weight(.medium)).foregroundStyle(theme.muted).lineLimit(1)
                        TextField("Lesson name", text: $name, axis: .vertical)
                            .font(.system(size: 28, weight: .bold, design: .serif)).focused($titleFocused).submitLabel(.done)
                            .onChange(of: titleFocused) { _, f in if !f { saveName() } }
                            .onSubmit { titleFocused = false }
                            .textDirection(name)
                        HStack(spacing: 8) {
                            Menu {
                                Picker("Status", selection: Binding(get: { status }, set: { model.save("lesson", lessonID, ["status": .text($0)]) })) {
                                    ForEach(progressOptions, id: \.self) { Text(progressLabel[$0] ?? $0).tag($0) }
                                }
                            } label: {
                                HStack(spacing: 6) {
                                    StatusDot(status: status, size: 10)
                                    Text(progressLabel[status] ?? status)
                                    Image(systemName: "chevron.up.chevron.down").font(.system(size: 8, weight: .bold))
                                }
                                .font(.caption.weight(.semibold)).padding(.horizontal, 10).frame(height: 26)
                                .foregroundStyle(theme.tintInk(progressTint[status] ?? "sand"))
                                .background(theme.tint(progressTint[status] ?? "sand").opacity(0.14), in: Capsule())
                            }
                            if let edited = lesson?["notes_updated_at"], !edited.isEmpty {
                                Text("Edited \(timeAgo(edited))").font(.caption).foregroundStyle(theme.muted)
                            }
                        }
                    }
                    UnderlineTabs(tabs: [("notes", "Notes", nil), ("mistakes", "Mistakes", mistakes.count)], selection: $tab)
                    if tab == "notes" {
                        NotesTab(lessonID: lessonID, notes: lesson?["notes"] ?? "", editing: $editingNotes)
                    } else {
                        mistakesTab(mistakes)
                    }
                }
                .frame(maxWidth: 685, alignment: .leading).padding(.horizontal, 18).padding(.bottom, 32).frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .foregroundStyle(theme.ink)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if editingNotes && tab == "notes" {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { editingNotes = false }.fontWeight(.semibold) }
            } else {
                ToolbarItem(placement: .primaryAction) {
                    Menu {
                        Button("Delete lesson", systemImage: "trash", role: .destructive) { confirmDelete = true }
                    } label: { Image(systemName: "ellipsis") }.accessibilityLabel("Lesson options")
                }
            }
        }
        .confirmationDialog("Delete this lesson and its mistakes?", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("Delete lesson", role: .destructive) { model.remove("lesson", lessonID); dismiss() }
        }
        .sheet(isPresented: $logging) { MistakeSheet(mistake: nil, lessonID: lessonID) }
        .onAppear {
            if name.isEmpty { name = lesson?["name"] ?? "" }
            if startOnMistakes { tab = "mistakes" }
        }
    }
    private func saveName() {
        let n = name.trimmingCharacters(in: .whitespacesAndNewlines)
        if !n.isEmpty, n != model.row("lesson", lessonID)?["name"] { model.save("lesson", lessonID, ["name": .text(n)]) }
    }
    @ViewBuilder private func mistakesTab(_ mistakes: [Row]) -> some View {
        let shown = mistakes.filter { (filter == "all" || $0["status"] == filter) && (format == "all" || $0["format"] == format) }
        let open = mistakes.filter { $0["status"] != "mastered" }.count
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                Chip(title: "All", count: mistakes.count, selected: filter == "all") { filter = "all" }
                ForEach(["open", "reviewing", "mastered"], id: \.self) { s in
                    Chip(title: statusMeta[s]!.label, selected: filter == s) { filter = filter == s ? "all" : s }
                }
                Rectangle().fill(theme.ink.opacity(0.12)).frame(width: 1, height: 20)
                Chip(title: "MCQ", count: mistakes.filter { $0["format"] != "essay" }.count, selected: format == "mcq") { format = format == "mcq" ? "all" : "mcq" }
                Chip(title: "Essay", count: mistakes.filter { $0["format"] == "essay" }.count, selected: format == "essay") { format = format == "essay" ? "all" : "essay" }
            }
        }
        HStack(spacing: 10) {
            if open > 0 { Button("Review \(open)", systemImage: "brain.head.profile") { router.review = .lesson(lessonID) }.yexButton() }
            Spacer()
            Button("Log mistake", systemImage: "plus") { logging = true }.yexButton(prominent: true)
        }
        .font(.subheadline.weight(.semibold))
        if shown.isEmpty {
            EmptyLine(text: mistakes.isEmpty ? "No mistakes logged for this lesson." : "Nothing matches these filters.", icon: "checkmark.seal")
        }
        LazyVStack(spacing: 12) {
            ForEach(shown) { m in MistakeCard(mistake: m) }
        }
    }
}

/// Lesson notes: rendered Markdown; tap to edit with auto-save.
struct NotesTab: View {
    @Environment(AppModel.self) private var model
    @Environment(\.theme) private var theme
    var lessonID: String
    var notes: String
    @Binding var editing: Bool
    @State private var draft = ""
    @State private var saved = false
    @FocusState private var focused: Bool
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if editing {
                HStack(spacing: 6) {
                    format("H", "Heading") { insertLine("## ") }
                    format("list.bullet", "Bullet") { insertLine("- ") }
                    format("list.number", "Numbered") { insertLine("1. ") }
                    format("text.quote", "Quote") { insertLine("> ") }
                    format("bold", "Bold") { draft += "****" }
                    Spacer()
                    if saved { Text("Saved").font(.caption).foregroundStyle(theme.muted).transition(.opacity) }
                }
                TextField("Start your lesson notes… Use # for headings and - for lists.", text: $draft, axis: .vertical)
                    .lineLimit(14...)
                    .focused($focused)
                    .textDirection(draft)
                PhotoAttachButtons { path in draft += (draft.isEmpty || draft.hasSuffix("\n") ? "" : "\n") + "![](\(path))\n" }
                    .font(.subheadline)
            } else if notes.isEmpty {
                Button { startEditing() } label: {
                    Label("Tap to start your lesson notes", systemImage: "square.and.pencil").font(.subheadline).foregroundStyle(theme.muted)
                        .frame(maxWidth: .infinity, minHeight: 120)
                        .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(theme.ink.opacity(0.1), style: StrokeStyle(lineWidth: 1, dash: [4, 4])))
                }.buttonStyle(.plain)
            } else {
                MarkdownView(text: notes)
                    .contentShape(Rectangle())
                    .onTapGesture { startEditing() }
                Button("Edit notes", systemImage: "square.and.pencil") { startEditing() }.font(.subheadline).yexButton()
            }
        }
        .task(id: draft) {
            guard editing, draft != notes else { return }
            try? await Task.sleep(for: .milliseconds(900))
            persist()
        }
        .onChange(of: editing) { _, now in if !now { persist(); focused = false } }
        .onDisappear { if editing { persist() } }
    }
    private func startEditing() { draft = notes; editing = true; focused = true }
    private func persist() {
        guard draft != notes else { return }
        if model.save("lesson", lessonID, ["notes": .text(draft)]) {
            withAnimation { saved = true }
            Task { try? await Task.sleep(for: .seconds(2)); withAnimation { saved = false } }
        }
    }
    private func insertLine(_ prefix: String) { draft += (draft.isEmpty || draft.hasSuffix("\n") ? "" : "\n") + prefix }
    private func format(_ icon: String, _ label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Group { if icon == "H" { Text("H").font(.system(size: 15, weight: .bold, design: .serif)) } else { Image(systemName: icon) } }
                .frame(width: 34, height: 32).background(theme.ink.opacity(0.06), in: RoundedRectangle(cornerRadius: 9))
        }.buttonStyle(.plain).accessibilityLabel(label)
    }
}

// MARK: - Mistakes

struct ChoiceList: View {
    @Environment(\.theme) private var theme
    var choices: [String]
    var correct: Int?
    var mine: Int?
    var revealed: Bool
    var large = false
    var onPick: ((Int) -> Void)? = nil
    var body: some View {
        let lettersOnly = choices.allSatisfy { $0.trimmingCharacters(in: .whitespaces).isEmpty }
        if lettersOnly {
            HStack(spacing: 10) {
                ForEach(choices.indices, id: \.self) { i in
                    Button { onPick?(i) } label: {
                        Text(letter(i)).font(.system(size: large ? 19 : 15, weight: .semibold))
                            .frame(width: large ? 52 : 38, height: large ? 52 : 38)
                            .foregroundStyle(fg(i)).background(bg(i), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    }.buttonStyle(.plain).allowsHitTesting(onPick != nil && !revealed)
                }
            }
        } else {
            VStack(spacing: 6) {
                ForEach(choices.indices, id: \.self) { i in
                    Button { onPick?(i) } label: {
                        HStack(spacing: 10) {
                            ZStack {
                                Circle().fill(state(i) == "correct" ? theme.tint("mint") : state(i) == "wrong" ? theme.tint("rose") : theme.surface)
                                    .shadow(color: .black.opacity(state(i) == "idle" || state(i) == "dim" ? 0.12 : 0), radius: 1.5, y: 0.5)
                                if state(i) == "correct" { Image(systemName: "checkmark").font(.system(size: 11, weight: .heavy)).foregroundStyle(.white) }
                                else if state(i) == "wrong" { Image(systemName: "xmark").font(.system(size: 10, weight: .heavy)).foregroundStyle(.white) }
                                else { Text(letter(i)).font(.caption.weight(.bold)).foregroundStyle(theme.ink.opacity(0.7)) }
                            }.frame(width: 24, height: 24)
                            RowText(value: choices[i]).font(large ? .body : .subheadline).foregroundStyle(state(i) == "dim" ? theme.muted : theme.ink)
                            if revealed && i == mine { Text(i == correct ? "You · correct" : "Your pick").font(.caption2.weight(.medium)).foregroundStyle(theme.muted) }
                        }
                        .padding(.horizontal, 12).padding(.vertical, large ? 12 : 9)
                        .background(bg(i), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .textDirection(choices[i])
                    }.buttonStyle(.plain).allowsHitTesting(onPick != nil && !revealed)
                }
            }
        }
    }
    private func state(_ i: Int) -> String { !revealed ? "idle" : i == correct ? "correct" : i == mine ? "wrong" : "dim" }
    private func bg(_ i: Int) -> Color {
        switch state(i) {
        case "correct": theme.tint("mint").opacity(0.16)
        case "wrong": theme.tint("rose").opacity(0.14)
        case "dim": theme.ink.opacity(0.03)
        default: theme.ink.opacity(theme.dark ? 0.07 : 0.045)
        }
    }
    private func fg(_ i: Int) -> Color {
        switch state(i) {
        case "correct": theme.tintInk("mint")
        case "wrong": theme.tintInk("rose")
        case "dim": theme.muted
        default: theme.ink
        }
    }
}

struct AnswerBox<Content: View>: View {
    @Environment(\.theme) private var theme
    var label: String
    var tint: String
    @ViewBuilder var content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label.uppercased()).font(.system(size: 10, weight: .bold)).tracking(1).foregroundStyle(theme.tintInk(tint))
            content
        }
        .padding(.horizontal, 14).padding(.vertical, 11).frame(maxWidth: .infinity, alignment: .leading)
        .background(theme.tint(tint).opacity(theme.dark ? 0.14 : 0.10), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }
}

struct KeyPoints: View {
    @Environment(\.theme) private var theme
    var points: [String]
    var checked: [Bool]? = nil
    var onToggle: ((Int) -> Void)? = nil
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(points.indices, id: \.self) { i in
                Button { onToggle?(i) } label: {
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        if onToggle != nil {
                            Image(systemName: checked?[i] == true ? "checkmark.square.fill" : "square").foregroundStyle(checked?[i] == true ? theme.accent : theme.muted)
                        } else { Circle().fill(theme.accent).frame(width: 5, height: 5).offset(y: -3) }
                        RowText(value: points[i]).font(.subheadline)
                    }.textDirection(points[i]).contentShape(Rectangle())
                }.buttonStyle(.plain).disabled(onToggle == nil)
            }
        }
    }
}

func marksText(_ v: Double) -> String { v.rounded() == v ? String(Int(v)) : String(format: "%.1f", v) }

struct MistakeCard: View {
    @Environment(AppModel.self) private var model
    @Environment(\.theme) private var theme
    var mistake: Row
    var context: String = ""
    @State private var open = false
    @State private var editing = false
    var body: some View {
        let m = mistake
        let isMcq = m["format"] != "essay"
        let choices = m.data.values("choices").map { $0.string ?? "" }
        let points = m.data.values("key_points").compactMap(\.string)
        let correct = m.data["correct_choice"]?.int
        let hasAnswer = isMcq ? correct != nil || !m["explanation"].isEmpty || !m["my_answer"].isEmpty
            : !(m["correct_answer"].isEmpty && m["my_answer"].isEmpty && m["explanation"].isEmpty && points.isEmpty)
        let status = statusMeta[m["status"]] ?? statusMeta["open"]!
        let kind = m["kind"].isEmpty ? "concept" : m["kind"]
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 6) {
                    Badge(title: isMcq ? "MCQ" : "Essay", color: "sand", icon: isMcq ? "list.bullet" : "text.alignleft")
                    Badge(title: kindLabel[kind] ?? pretty(kind), color: kindTint[kind] ?? "sand")
                    if !isMcq, let max = m.data["max_marks"]?.number {
                        let got = m.data["marks"]?.number ?? 0
                        Badge(title: "\(marksText(got))/\(marksText(max))", color: got / Swift.max(max, 1) >= 0.85 ? "mint" : got / Swift.max(max, 1) >= 0.5 ? "butter" : "rose")
                    }
                    HStack(spacing: 4) { Circle().fill(theme.tint(status.tint)).frame(width: 6, height: 6); Text(status.label).contentTransition(.interpolate) }
                        .animation(.snappy, value: m["status"])
                        .font(.caption2.weight(.medium)).foregroundStyle(theme.muted)
                    Spacer(minLength: 0)
                    Menu {
                        Button("Edit", systemImage: "pencil") { editing = true }
                        if m["status"] == "mastered" {
                            Button("Mark as reviewing", systemImage: "eye") { model.save("mistake", m.id, ["status": .text("reviewing")]) }
                        } else {
                            Button("Mark as mastered", systemImage: "checkmark") { if model.save("mistake", m.id, ["status": .text("mastered")]) { Feedback.play(.chime) } }
                        }
                        Divider()
                        Button("Delete", systemImage: "trash", role: .destructive) { model.remove("mistake", m.id) }
                    } label: { Image(systemName: "ellipsis").font(.subheadline.weight(.semibold)).foregroundStyle(theme.muted).frame(width: 28, height: 24) }
                    .accessibilityLabel("Mistake options")
                }
                if !context.isEmpty { Text(context).font(.caption).foregroundStyle(theme.muted).lineLimit(1) }
                if !m["title"].isEmpty { RowText(value: m["title"]).font(.body.weight(.semibold)) }
                if !m["question"].isEmpty { MarkdownView(text: m["question"]) }
                if isMcq && !choices.isEmpty {
                    ChoiceList(choices: choices, correct: correct, mine: m.data["my_choice"]?.int, revealed: open)
                }
                if hasAnswer {
                    Button {
                        #if DEBUG || YEX_DEMO
                        HitchMonitor.mark(open ? "hide answer" : "show answer")
                        #endif
                        open.toggle()
                    } label: {
                        Label(open ? "Hide answer" : "Show answer", systemImage: open ? "eye.slash" : "eye").font(.subheadline.weight(.medium)).foregroundStyle(theme.muted)
                    }.buttonStyle(.plain)
                }
                if open && hasAnswer {
                    if isMcq {
                        if let c = correct, choices.isEmpty {
                            AnswerBox(label: "Answer", tint: "mint") {
                                Text(letter(c)).fontWeight(.semibold) + Text(m.data["my_choice"]?.int.map { " · you picked \(letter($0))" } ?? "").foregroundStyle(theme.muted)
                            }
                        }
                        if !m["my_answer"].isEmpty { AnswerBox(label: "Why I picked it", tint: "sand") { MarkdownView(text: m["my_answer"]) } }
                    } else {
                        if !m["my_answer"].isEmpty { AnswerBox(label: "What I wrote", tint: "rose") { MarkdownView(text: m["my_answer"]) } }
                        if !m["correct_answer"].isEmpty { AnswerBox(label: "Model answer", tint: "mint") { MarkdownView(text: m["correct_answer"]) } }
                        if !points.isEmpty { AnswerBox(label: "Points for full marks", tint: "sand") { KeyPoints(points: points) } }
                    }
                    if !m["explanation"].isEmpty { AnswerBox(label: "Key idea", tint: "sky") { MarkdownView(text: m["explanation"]) } }
                }
            }
            .padding(16)
            Divider()
            HStack(spacing: 10) {
                if !m["source"].isEmpty { Text(m["source"]).lineLimit(1) }
                Text("Added \(timeAgo(m["created_at"]))")
                if m.data.int("review_count") > 0 { Text("Reviewed \(m.data.int("review_count"))×") }
                Spacer(minLength: 0)
                if m["status"] != "mastered", !m["next_review_at"].isEmpty { Text("Review \(relativeDay(m["next_review_at"]).lowercased())") }
            }
            .font(.caption2).foregroundStyle(theme.muted).padding(.horizontal, 16).padding(.vertical, 10)
        }
        .cardSurface()
        .textDirection(m["title"] + m["question"])
        .debugDrive("answer") {
            #if DEBUG || YEX_DEMO
            if DebugDrive.claimed == nil { DebugDrive.claimed = m.id }
            guard DebugDrive.claimed == m.id, hasAnswer else { return }
            HitchMonitor.mark(open ? "hide answer" : "show answer")
            open.toggle()
            #endif
        }
        .sheet(isPresented: $editing) { MistakeSheet(mistake: m, lessonID: m["lesson_id"]) }
    }
}

// MARK: - Review session

struct ReviewSession: View {
    @Environment(AppModel.self) private var model
    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss
    var scope: ReviewScope
    @State private var queue: [Row]?
    @State private var index = 0
    @State private var revealed = false
    @State private var picked: Int?
    @State private var attempt = ""
    @State private var covered: [Bool] = []
    @State private var tally: [String: Int] = [:]
    @State private var wrongs: CGFloat = 0
    @State private var rights = 0
    private let ladder = [1, 3, 7, 14, 30, 60]
    private let grades: [(id: String, tint: String)] = [("again", "rose"), ("hard", "peach"), ("good", "sky"), ("easy", "mint")]
    var body: some View {
        NavigationStack {
            ZStack {
                theme.canvas.ignoresSafeArea()
                if let queue {
                    if index < queue.count, let m = model.row("mistake", queue[index].id) ?? Optional(queue[index]) {
                        ScrollView { card(m).padding(18).padding(.bottom, 24) }
                            .safeAreaInset(edge: .bottom) { bottomBar(m).padding(.horizontal, 18).padding(.bottom, 8) }
                            .id(m.id)
                            .transition(.asymmetric(insertion: .move(edge: .trailing).combined(with: .opacity), removal: .move(edge: .leading).combined(with: .opacity)))
                    } else { summary(queue.count) }
                }
            }
            .foregroundStyle(theme.ink)
            .navigationTitle(queue.map { index < $0.count ? "\(index + 1) of \($0.count)" : "Done" } ?? "Review")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button { dismiss() } label: { Image(systemName: "xmark") }.accessibilityLabel("Close") }
            }
            .safeAreaInset(edge: .top, spacing: 0) {
                if let queue, !queue.isEmpty {
                    ProgressView(value: Double(min(index, queue.count)), total: Double(queue.count)).tint(theme.accent).padding(.horizontal, 18).padding(.top, 4)
                }
            }
        }
        .onAppear {
            guard queue == nil else { return }
            let today = Dates.day()
            let all = model.records("mistake").filter { $0["status"] != "mastered" }
            let list: [Row] = switch scope {
            case .due: all.filter { !$0["next_review_at"].isEmpty && $0["next_review_at"] <= today }
            case .subject(let id): all.filter { $0["subject_id"] == id }
            case .lesson(let id): all.filter { $0["lesson_id"] == id }
            }
            queue = list.sorted { ($0["next_review_at"], $0["created_at"]) < ($1["next_review_at"], $1["created_at"]) }
        }
    }
    private func interactive(_ m: Row) -> Bool { m["format"] != "essay" && m.data["correct_choice"]?.int != nil && !m.data.values("choices").isEmpty }
    private func suggested(_ m: Row) -> String? {
        guard revealed else { return nil }
        if interactive(m), let p = picked { return p == m.data["correct_choice"]?.int ? "good" : "again" }
        let points = m.data.values("key_points")
        if m["format"] == "essay", !points.isEmpty {
            let r = Double(covered.filter { $0 }.count) / Double(points.count)
            return r == 1 ? "easy" : r >= 0.75 ? "good" : r >= 0.4 ? "hard" : "again"
        }
        return nil
    }
    private func days(_ m: Row, _ g: String) -> Int {
        let n = m.data.int("review_count")
        let stage = { (k: Int) in ladder[min(max(k, 0), ladder.count - 1)] }
        switch g { case "again": return 1; case "hard": return min(stage(n), 3); case "good": return stage(n); default: return stage(n + 1) }
    }
    @ViewBuilder private func card(_ m: Row) -> some View {
        let subject = model.subject(m["subject_id"])
        let lesson = model.row("lesson", m["lesson_id"])
        let isMcq = m["format"] != "essay"
        let choices = m.data.values("choices").map { $0.string ?? "" }
        let points = m.data.values("key_points").compactMap(\.string)
        let kind = m["kind"].isEmpty ? "concept" : m["kind"]
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 8) {
                if let subject { Tile(icon: subjectIcon(subject["icon"]), color: subject["color"], size: 26) }
                Text([subject?["name"] ?? "", lesson?["name"] ?? ""].filter { !$0.isEmpty }.joined(separator: " · ")).font(.caption.weight(.medium)).foregroundStyle(theme.muted).lineLimit(1)
                Spacer(minLength: 0)
                Badge(title: kindLabel[kind] ?? pretty(kind), color: kindTint[kind] ?? "sand")
            }
            if !m["title"].isEmpty { RowText(value: m["title"]).font(.system(.title3, design: .serif).weight(.semibold)) }
            if !m["question"].isEmpty { MarkdownView(text: m["question"]).font(.body) }
            if isMcq && !choices.isEmpty {
                ChoiceList(choices: choices, correct: m.data["correct_choice"]?.int, mine: picked, revealed: revealed, large: true,
                           onPick: interactive(m) ? { i in pick(m, i) } : nil)
                    .modifier(Shake(animatableData: wrongs))
                    .keyframeAnimator(initialValue: 1.0, trigger: rights) { v, s in v.scaleEffect(s) } keyframes: { _ in
                        SpringKeyframe(1.025, duration: 0.12); SpringKeyframe(1.0, duration: 0.3, spring: .bouncy)
                    }
                if interactive(m) && !revealed { Text("Tap your answer").font(.caption).foregroundStyle(theme.muted) }
            }
            if !isMcq {
                TextField("Try answering from memory first…", text: $attempt, axis: .vertical).lineLimit(4...12)
                    .padding(12).background(theme.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .disabled(revealed).textDirection(attempt)
            }
            if revealed {
                if isMcq, choices.isEmpty, let c = m.data["correct_choice"]?.int {
                    AnswerBox(label: "Answer", tint: "mint") { Text(letter(c)).fontWeight(.semibold) }
                }
                if !isMcq {
                    if !m["correct_answer"].isEmpty { AnswerBox(label: "Model answer", tint: "mint") { MarkdownView(text: m["correct_answer"]) } }
                    if !points.isEmpty {
                        AnswerBox(label: "Tick the points you covered", tint: "sand") {
                            KeyPoints(points: points, checked: covered) { i in covered[i].toggle() }
                        }
                    }
                }
                if !m["explanation"].isEmpty { AnswerBox(label: "Key idea", tint: "sky") { MarkdownView(text: m["explanation"]) } }
            }
        }
        .textDirection(m["title"] + m["question"])
    }
    @ViewBuilder private func bottomBar(_ m: Row) -> some View {
        if revealed {
            let s = suggested(m)
            HStack(spacing: 8) {
                ForEach(grades, id: \.id) { g in
                    Button { grade(m, g.id) } label: {
                        VStack(spacing: 2) {
                            Text(pretty(g.id)).font(.subheadline.weight(.semibold))
                            Text(days(m, g.id) == 1 ? "1 day" : "\(days(m, g.id)) days").font(.caption2).opacity(0.75)
                        }
                        .frame(maxWidth: .infinity).frame(height: 54)
                        .foregroundStyle(s == g.id ? Color.white : theme.tintInk(g.tint))
                        .background(s == g.id ? theme.tintInk(g.tint) : theme.tint(g.tint).opacity(0.15), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    }.buttonStyle(.plain)
                }
            }
            .padding(6).yexGlass()
        } else if !interactive(m) {
            Button { withAnimation(.snappy) { revealed = true; covered = Array(repeating: false, count: m.data.values("key_points").count) } } label: {
                Text("Show answer").font(.headline).frame(maxWidth: .infinity).frame(height: 50)
            }.yexButton(prominent: true)
        }
    }
    private func pick(_ m: Row, _ i: Int) {
        let right = i == m.data["correct_choice"]?.int
        Feedback.play(right ? .correct : .wrong)
        withAnimation(.snappy(duration: 0.25)) { picked = i; revealed = true }
        if right { rights += 1 } else { withAnimation(.linear(duration: 0.4)) { wrongs += 1 } }
    }
    private func grade(_ m: Row, _ g: String) {
        guard model.review(m.id, g) else { return }
        Feedback.play(.swish)
        tally[g, default: 0] += 1
        withAnimation(.snappy) { index += 1; revealed = false; picked = nil; attempt = ""; covered = [] }
    }
    private func summary(_ count: Int) -> some View {
        VStack(spacing: 16) {
            Image(systemName: count == 0 ? "checkmark.seal" : "sparkles").font(.system(size: 44)).foregroundStyle(theme.tint("mint"))
            Text(count == 0 ? "Nothing to review" : "Deck cleared").font(.system(.title, design: .serif).weight(.semibold))
            if count > 0 {
                HStack(spacing: 14) {
                    ForEach(grades, id: \.id) { g in
                        VStack(spacing: 2) {
                            Text("\(tally[g.id] ?? 0)").font(.system(.title3, design: .serif).weight(.semibold)).monospacedDigit().foregroundStyle(theme.tintInk(g.tint))
                            Text(pretty(g.id)).font(.caption).foregroundStyle(theme.muted)
                        }
                    }
                }
            }
            Text("Mistakes come back on a 1, 3, 7, 14, 30, 60 day ladder.").font(.footnote).foregroundStyle(theme.muted).multilineTextAlignment(.center)
            Button("Done") { dismiss() }.font(.headline).yexButton(prominent: true).padding(.top, 8)
        }.padding(32)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .overlay { if count > 0 { Confetti() } }
        .onAppear { if count > 0 { Feedback.play(.success) } }
    }
}

// MARK: - Sheets

struct SubjectSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.theme) private var theme
    var subject: Row?
    @State private var name = ""
    @State private var icon = "book"
    @State private var color = "sky"
    @State private var loaded = false
    private let icons = ["function", "pi", "sigma", "calculator", "ruler", "compass", "triangle", "atom", "magnet", "flash", "microscope", "flask",
                         "test-tube", "dna", "leaf", "book", "book-open", "notebook", "quill", "pen", "language", "translate", "arabic", "quran",
                         "globe", "landmark", "pyramid", "code", "laptop", "palette", "music", "dumbbell", "brain", "idea", "target", "star",
                         "fire", "coins", "stethoscope", "graduation", "mic", "award", "crown", "heart"]
    private let colors = ["sky", "mint", "butter", "peach", "lilac", "rose", "sand", "teal"]
    var body: some View {
        Sheet(title: subject == nil ? "New subject" : "Edit subject", save: {
            let n = name.trimmingCharacters(in: .whitespaces)
            guard !n.isEmpty else { model.error = "Name the subject."; return false }
            return model.save("subject", subject?.id, ["name": .text(n), "icon": .text(icon), "color": .text(color)])
        }) {
            Section { TextField("Name", text: $name).textDirection(name) }
            Section("Color") {
                HStack { ForEach(colors, id: \.self) { c in
                    Circle().fill(theme.tint(c)).frame(width: 30, height: 30)
                        .overlay { if c == color { Image(systemName: "checkmark").font(.caption.bold()).foregroundStyle(.white) } }
                        .onTapGesture { color = c }.accessibilityLabel(c).accessibilityAddTraits(c == color ? .isSelected : [])
                } }
            }
            Section("Icon") {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 6), spacing: 10) {
                    ForEach(icons, id: \.self) { k in
                        Image(systemName: subjectIcon(k)).frame(width: 40, height: 40)
                            .foregroundStyle(k == icon ? theme.tintInk(color) : .secondary)
                            .background(k == icon ? theme.tint(color).opacity(0.18) : .clear, in: RoundedRectangle(cornerRadius: 10))
                            .onTapGesture { icon = k }.accessibilityLabel(k)
                    }
                }
            }
            if let subject { Section { Button("Delete subject", role: .destructive) { model.remove("subject", subject.id) } } }
        }
        .onAppear {
            guard !loaded, let s = subject else { return }
            loaded = true; name = s["name"]; icon = s["icon"].isEmpty ? "book" : s["icon"]; color = s["color"].isEmpty ? "sky" : s["color"]
        }
    }
}

struct MistakeSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.theme) private var theme
    var mistake: Row?
    var lessonID: String
    @State private var title = ""
    @State private var format = "mcq"
    @State private var question = ""
    @State private var choices = ["", "", "", ""]
    @State private var correct = 0
    @State private var mine = -1
    @State private var myAnswer = ""
    @State private var modelAnswer = ""
    @State private var keyPoints = ""
    @State private var marks = ""
    @State private var maxMarks = ""
    @State private var explanation = ""
    @State private var kind = "concept"
    @State private var source = ""
    @State private var loaded = false
    var body: some View {
        Sheet(title: mistake == nil ? "Log mistake" : "Edit mistake", save: save) {
            Section {
                Picker("Format", selection: $format) { Text("Multiple choice").tag("mcq"); Text("Essay").tag("essay") }.pickerStyle(.segmented)
                TextField("Short title (optional)", text: $title).textDirection(title)
            }
            Section("Question") { MarkdownEditor(text: $question, placeholder: "Type the question or snap a photo…") }
            if format == "mcq" {
                Section {
                    ForEach(choices.indices, id: \.self) { i in
                        HStack(spacing: 10) {
                            Button { correct = i } label: {
                                ZStack {
                                    Circle().fill(correct == i ? theme.tint("mint") : theme.ink.opacity(0.07))
                                    if correct == i { Image(systemName: "checkmark").font(.caption.weight(.heavy)).foregroundStyle(.white) }
                                    else { Text(letter(i)).font(.caption.weight(.bold)) }
                                }.frame(width: 28, height: 28)
                            }.buttonStyle(.plain).accessibilityLabel("Mark \(letter(i)) correct")
                            TextField("Option \(letter(i)) (optional if in photo)", text: $choices[i]).textDirection(choices[i])
                        }
                    }
                    .onDelete { set in if choices.count > 2 { choices.remove(atOffsets: set); correct = min(correct, choices.count - 1); if mine >= choices.count { mine = -1 } } }
                    if choices.count < 6 { Button("Add option", systemImage: "plus") { choices.append("") } }
                    Picker("I picked", selection: $mine) {
                        Text("—").tag(-1)
                        ForEach(choices.indices, id: \.self) { Text(letter($0)).tag($0) }
                    }.pickerStyle(.segmented)
                } header: { Text("Choices") } footer: { Text("Tap a letter to mark the correct answer.") }
                Section("Why I picked it") { TextField("Optional", text: $myAnswer, axis: .vertical).lineLimit(2...6).textDirection(myAnswer) }
            } else {
                Section("Answers") {
                    TextField("What I wrote", text: $myAnswer, axis: .vertical).lineLimit(2...8).textDirection(myAnswer)
                    TextField("Model answer", text: $modelAnswer, axis: .vertical).lineLimit(2...8).textDirection(modelAnswer)
                    TextField("Points for full marks (one per line)", text: $keyPoints, axis: .vertical).lineLimit(2...8).textDirection(keyPoints)
                    HStack {
                        TextField("Marks", text: $marks).keyboardType(.decimalPad)
                        Text("/").foregroundStyle(.secondary)
                        TextField("Out of", text: $maxMarks).keyboardType(.decimalPad)
                    }
                }
            }
            Section {
                Picker("Kind", selection: $kind) { ForEach(["concept", "careless", "calculation", "misread", "memory", "time", "other"], id: \.self) { Text(kindLabel[$0] ?? $0).tag($0) } }
                TextField("Key idea / why", text: $explanation, axis: .vertical).lineLimit(2...8).textDirection(explanation)
                TextField("Source (book, trial…)", text: $source).textDirection(source)
            }
            if let mistake { Section { Button("Delete mistake", role: .destructive) { model.remove("mistake", mistake.id) } } }
        }
        .onAppear {
            guard !loaded, let m = mistake else { return }
            loaded = true
            title = m["title"]; format = m["format"].isEmpty ? "mcq" : m["format"]; question = m["question"]
            let c = m.data.values("choices").map { $0.string ?? "" }
            if !c.isEmpty { choices = c.count >= 2 ? c : c + Array(repeating: "", count: 2 - c.count) }
            correct = m.data["correct_choice"]?.int ?? 0; mine = m.data["my_choice"]?.int ?? -1
            myAnswer = m["my_answer"]; modelAnswer = m["correct_answer"]
            keyPoints = m.data.values("key_points").compactMap(\.string).joined(separator: "\n")
            marks = m.data["marks"]?.number.map(marksText) ?? ""; maxMarks = m.data["max_marks"]?.number.map(marksText) ?? ""
            explanation = m["explanation"]; kind = m["kind"].isEmpty ? "concept" : m["kind"]; source = m["source"]
        }
    }
    private func save() -> Bool {
        guard !question.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { model.error = "Add the question (text or photo)."; return false }
        let number = { (s: String) -> Value in Double(s.replacingOccurrences(of: ",", with: ".")).map(Value.real) ?? .null }
        var data: Record = ["title": .text(title), "format": .text(format), "question": .text(question), "my_answer": .text(myAnswer),
                            "explanation": .text(explanation), "kind": .text(kind), "source": .text(source)]
        if !lessonID.isEmpty { data["lesson_id"] = .text(lessonID) }
        if format == "mcq" {
            data["choices"] = .array(choices.map(Value.text))
            data["correct_choice"] = .int(min(correct, choices.count - 1))
            data["my_choice"] = mine >= 0 && mine < choices.count ? .int(mine) : .null
        } else {
            data["correct_answer"] = .text(modelAnswer)
            data["key_points"] = .array(keyPoints.split(separator: "\n").map { .text($0.trimmingCharacters(in: .whitespaces)) }.filter { $0 != .text("") })
            data["marks"] = number(marks); data["max_marks"] = number(maxMarks)
        }
        if mistake == nil { data["status"] = .text("open") }
        return model.save("mistake", mistake?.id, data)
    }
}
