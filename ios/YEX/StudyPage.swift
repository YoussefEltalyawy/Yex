import SwiftUI

struct StudyPage: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.theme) private var theme
    @State private var view = "Subjects"
    @State private var addingSubject = false
    var body: some View {
        Page(eyebrow: "Study", title: "Study", subtitle: "\(model.records("subject").count) subjects · \(model.dueReviews.count) review\(model.dueReviews.count == 1 ? "" : "s") due") {
            Segments(options: ["Subjects", "Review"], selection: $view)
            if view == "Review" {
                ReviewDeck()
            } else {
                let subjects = model.records("subject").filter { !$0.data.flag("archived") }
                if subjects.isEmpty {
                    EmptyCard(title: "No subjects yet", detail: "Pair with YEX on Windows to bring your curriculum, or tap + to add one.", icon: "books.vertical", color: "sky")
                }
                LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)], spacing: 12) {
                    ForEach(subjects) { s in
                        NavigationLink(value: s.id) { SubjectCard(subject: s) }.buttonStyle(.plain)
                    }
                }
            }
        }
        .navigationDestination(for: String.self) { id in SubjectDetail(subjectID: id) }
        .toolbar {
            ToolbarItem(placement: .primaryAction) { Button { addingSubject = true } label: { Image(systemName: "plus") }.accessibilityLabel("New subject") }
        }
        .sheet(isPresented: $addingSubject) { SubjectSheet(subject: nil) }
    }
}

struct SubjectCard: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.theme) private var theme
    var subject: Row
    var body: some View {
        let lessons = model.records("lesson").filter { $0["subject_id"] == subject.id }
        let done = lessons.filter { ["done", "revised"].contains($0["status"]) }.count
        Card {
            Tile(icon: subjectIcon(subject["icon"]), color: subject["color"])
            RowText(value: subject["name"]).font(.headline).lineLimit(1)
            ProgressView(value: Double(done), total: Double(max(1, lessons.count))).tint(theme.tint(subject["color"]))
            Text("\(done)/\(lessons.count) lessons").font(.caption2).foregroundStyle(theme.muted)
        }
    }
}

struct SubjectDetail: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.theme) private var theme
    var subjectID: String
    @State private var newChapter = ""
    @State private var editing = false
    var body: some View {
        let subject = model.subject(subjectID)
        let chapters = model.records("chapter").filter { $0["subject_id"] == subjectID }
        Page(eyebrow: "Subject", title: subject?["name"] ?? "Subject", subtitle: "\(chapters.count) chapters") {
            ForEach(chapters) { c in
                let lessons = model.records("lesson").filter { $0["chapter_id"] == c.id }
                NavigationLink { ChapterDetail(chapterID: c.id) } label: {
                    Card {
                        HStack(spacing: 12) {
                            Tile(icon: "folder", color: subject?["color"] ?? "sky")
                            VStack(alignment: .leading, spacing: 3) {
                                RowText(value: c["name"]).font(.subheadline.weight(.semibold))
                                Text("\(lessons.count) lessons · \(pretty(c["status"]))").font(.caption).foregroundStyle(theme.muted)
                            }
                            Image(systemName: "chevron.right").font(.caption).foregroundStyle(theme.muted)
                        }
                    }
                }.buttonStyle(.plain)
                .contextMenu { Button("Delete chapter", systemImage: "trash", role: .destructive) { model.remove("chapter", c.id) } }
            }
            Card {
                HStack {
                    Image(systemName: "plus").foregroundStyle(theme.muted)
                    TextField("New chapter", text: $newChapter).onSubmit {
                        let n = newChapter.trimmingCharacters(in: .whitespaces)
                        if !n.isEmpty, model.save("chapter", nil, ["subject_id": .text(subjectID), "name": .text(n), "position": .real(Double(chapters.count))]) { newChapter = "" }
                    }
                }
            }
        }
        .toolbar { ToolbarItem(placement: .primaryAction) { Button("Edit") { editing = true } } }
        .sheet(isPresented: $editing) { SubjectSheet(subject: subject) }
    }
}

struct ChapterDetail: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.theme) private var theme
    var chapterID: String
    @State private var newLesson = ""
    var body: some View {
        let chapter = model.records("chapter").first { $0.id == chapterID }
        let lessons = model.records("lesson").filter { $0["chapter_id"] == chapterID }
        Page(eyebrow: model.subject(chapter?["subject_id"] ?? "")?["name"] ?? "Chapter", title: chapter?["name"] ?? "Chapter", subtitle: "\(lessons.count) lessons") {
            Card {
                ForEach(lessons) { l in
                    NavigationLink { LessonDetail(lessonID: l.id) } label: {
                        HStack(spacing: 10) {
                            statusIcon(l["status"])
                            RowText(value: l["name"]).font(.subheadline)
                            let m = model.records("mistake").filter { $0["lesson_id"] == l.id }.count
                            if m > 0 { Badge(title: "\(m) mistakes", color: "rose") }
                            Image(systemName: "chevron.right").font(.caption).foregroundStyle(theme.muted)
                        }.contentShape(Rectangle())
                    }.buttonStyle(.plain)
                    Divider()
                }
                HStack {
                    Image(systemName: "plus").foregroundStyle(theme.muted)
                    TextField("New lesson", text: $newLesson).onSubmit {
                        let n = newLesson.trimmingCharacters(in: .whitespaces)
                        if !n.isEmpty, model.save("lesson", nil, ["chapter_id": .text(chapterID), "name": .text(n), "position": .real(Double(lessons.count))]) { newLesson = "" }
                    }
                }
            }
        }
    }
    private func statusIcon(_ s: String) -> some View {
        let (icon, color): (String, String) = switch s {
        case "done": ("checkmark.circle.fill", "mint")
        case "revised": ("checkmark.seal.fill", "teal")
        case "in_progress": ("circle.lefthalf.filled", "butter")
        default: ("circle", "sand")
        }
        return Image(systemName: icon).foregroundStyle(theme.tint(color))
    }
}

struct LessonDetail: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.theme) private var theme
    var lessonID: String
    @State private var editingNotes = false
    @State private var notes = ""
    @State private var logging = false
    @State private var editingMistake: Row?
    var body: some View {
        let lesson = model.records("lesson").first { $0.id == lessonID }
        let mistakes = model.records("mistake").filter { $0["lesson_id"] == lessonID }
        Page(eyebrow: model.title("chapter", lesson?["chapter_id"] ?? ""), title: lesson?["name"] ?? "Lesson", subtitle: "\(mistakes.count) mistakes logged") {
            Picker("Status", selection: Binding(get: { lesson?["status"].isEmpty == false ? lesson!["status"] : "not_started" },
                                                set: { model.save("lesson", lessonID, ["status": .text($0)]) })) {
                ForEach(["not_started", "in_progress", "done", "revised"], id: \.self) { Text(pretty($0)).tag($0) }
            }.pickerStyle(.segmented)
            Card {
                HStack {
                    SectionTitle(title: "Notes", icon: "note.text")
                    Spacer()
                    Button(editingNotes ? "Save" : "Edit") {
                        if editingNotes { model.save("lesson", lessonID, ["notes": .text(notes)]) } else { notes = lesson?["notes"] ?? "" }
                        withAnimation { editingNotes.toggle() }
                    }.yexButton(prominent: editingNotes)
                }
                if editingNotes { MarkdownEditor(text: $notes) }
                else if let n = lesson?["notes"], !n.isEmpty { MarkdownView(text: n) }
                else { Text("No notes yet.").font(.subheadline).foregroundStyle(theme.muted) }
            }
            HStack { SectionTitle(title: "Mistakes", icon: "exclamationmark.bubble"); Spacer(); Button("Log mistake", systemImage: "plus") { logging = true }.yexButton(prominent: true) }
            ForEach(mistakes) { m in
                Card {
                    HStack(spacing: 6) {
                        Badge(title: m["format"] == "essay" ? "Essay" : "MCQ", color: "lilac")
                        Badge(title: pretty(m["kind"].isEmpty ? "concept" : m["kind"]), color: "peach")
                        Badge(title: pretty(m["status"].isEmpty ? "open" : m["status"]), color: m["status"] == "mastered" ? "mint" : "sand")
                        Spacer()
                        if !m["next_review_at"].isEmpty { Text("Review \(relativeDay(m["next_review_at"]))").font(.caption2).foregroundStyle(theme.muted) }
                    }
                    if !m["title"].isEmpty { RowText(value: m["title"]).font(.subheadline.weight(.semibold)) }
                    if !m["question"].isEmpty { MarkdownView(text: m["question"]).lineLimit(6) }
                }
                .onTapGesture { editingMistake = m }
                .contextMenu { Button("Delete", systemImage: "trash", role: .destructive) { model.remove("mistake", m.id) } }
            }
        }
        .sheet(isPresented: $logging) { MistakeSheet(mistake: nil, lessonID: lessonID) }
        .sheet(item: $editingMistake) { MistakeSheet(mistake: $0, lessonID: lessonID) }
    }
}

struct SubjectSheet: View {
    @EnvironmentObject private var model: AppModel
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
            Section { TextField("Name", text: $name) }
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
    @EnvironmentObject private var model: AppModel
    var mistake: Row?
    var lessonID: String
    @State private var title = ""
    @State private var format = "mcq"
    @State private var question = ""
    @State private var choices = ["", "", "", ""]
    @State private var correct = 0
    @State private var mine = -1
    @State private var myAnswer = ""
    @State private var model_answer = ""
    @State private var keyPoints = ""
    @State private var explanation = ""
    @State private var kind = "concept"
    @State private var source = ""
    @State private var loaded = false
    var body: some View {
        Sheet(title: mistake == nil ? "Log mistake" : "Edit mistake", save: save) {
            Section {
                TextField("Short title", text: $title)
                Picker("Format", selection: $format) { Text("MCQ").tag("mcq"); Text("Essay").tag("essay") }.pickerStyle(.segmented)
            }
            Section("Question") {
                MarkdownEditor(text: $question, placeholder: "Type or snap the question…")
            }
            if format == "mcq" {
                Section("Choices") {
                    ForEach(0..<4, id: \.self) { i in
                        HStack {
                            Text(String(UnicodeScalar(65 + i)!)).font(.headline).frame(width: 22)
                            TextField("Choice (optional if in photo)", text: $choices[i])
                        }
                    }
                    Picker("Correct answer", selection: $correct) { ForEach(0..<4, id: \.self) { Text(String(UnicodeScalar(65 + $0)!)).tag($0) } }.pickerStyle(.segmented)
                    Picker("My answer", selection: $mine) {
                        Text("—").tag(-1)
                        ForEach(0..<4, id: \.self) { Text(String(UnicodeScalar(65 + $0)!)).tag($0) }
                    }.pickerStyle(.segmented)
                }
            } else {
                Section("Answers") {
                    TextField("My answer", text: $myAnswer, axis: .vertical).lineLimit(2...8)
                    TextField("Model answer", text: $model_answer, axis: .vertical).lineLimit(2...8)
                    TextField("Key points (one per line)", text: $keyPoints, axis: .vertical).lineLimit(2...8)
                }
            }
            Section {
                Picker("Kind", selection: $kind) { ForEach(["concept", "careless", "calculation", "misread", "memory", "time", "other"], id: \.self) { Text(pretty($0)).tag($0) } }
                TextField("Source (book, trial…)", text: $source)
                TextField("Explanation / why", text: $explanation, axis: .vertical).lineLimit(2...8)
            }
        }
        .onAppear {
            guard !loaded, let m = mistake else { return }
            loaded = true
            title = m["title"]; format = m["format"].isEmpty ? "mcq" : m["format"]; question = m["question"]
            let c = m.data.values("choices").map { $0.string ?? "" }
            for i in 0..<min(4, c.count) { choices[i] = c[i] }
            correct = m.data["correct_choice"]?.int ?? 0; mine = m.data["my_choice"]?.int ?? -1
            myAnswer = m["my_answer"]; model_answer = m["correct_answer"]
            keyPoints = m.data.values("key_points").compactMap(\.string).joined(separator: "\n")
            explanation = m["explanation"]; kind = m["kind"].isEmpty ? "concept" : m["kind"]; source = m["source"]
        }
    }
    private func save() -> Bool {
        guard !question.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !title.isEmpty else { model.error = "Add the question or a title."; return false }
        var data: Record = ["title": .text(title.isEmpty ? String(question.prefix(60)) : title), "format": .text(format), "question": .text(question),
                            "explanation": .text(explanation), "kind": .text(kind), "source": .text(source), "lesson_id": .text(lessonID)]
        if format == "mcq" {
            data["choices"] = .array(choices.map(Value.text))
            data["correct_choice"] = .int(correct)
            data["my_choice"] = mine >= 0 ? .int(mine) : .null
        } else {
            data["my_answer"] = .text(myAnswer)
            data["correct_answer"] = .text(model_answer)
            data["key_points"] = .array(keyPoints.split(separator: "\n").map { .text($0.trimmingCharacters(in: .whitespaces)) }.filter { $0 != .text("") })
        }
        if mistake == nil { data["status"] = .text("open") }
        return model.save("mistake", mistake?.id, data)
    }
}

struct ReviewDeck: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.theme) private var theme
    @State private var picked: Int?
    @State private var revealed = false
    @State private var attempt = ""
    @State private var reviewed = 0
    var body: some View {
        let due = model.dueReviews
        if let m = due.first {
            VStack(alignment: .leading, spacing: 14) {
                HStack {
                    Text("\(reviewed) reviewed · \(due.count) left").font(.caption.weight(.semibold)).foregroundStyle(theme.muted)
                    Spacer()
                    if let s = model.subject(m["subject_id"]) { Badge(title: s["name"], color: s["color"]) }
                }
                Card {
                    if !m["title"].isEmpty { RowText(value: m["title"]).font(.headline) }
                    MarkdownView(text: m["question"])
                    if m["format"] == "essay" { essay(m) } else { mcq(m) }
                    if revealed && !m["explanation"].isEmpty {
                        Divider()
                        Label("Why", systemImage: "lightbulb").font(.caption.weight(.semibold)).foregroundStyle(theme.muted)
                        MarkdownView(text: m["explanation"])
                    }
                }
                .id(m.id)
                .transition(.asymmetric(insertion: .move(edge: .trailing).combined(with: .opacity), removal: .move(edge: .leading).combined(with: .opacity)))
                if revealed {
                    GlassGroup {
                        HStack(spacing: 8) {
                            ForEach(grades(m), id: \.0) { g in
                                Button { grade(m, g.0) } label: {
                                    VStack(spacing: 2) { Text(pretty(g.0)).font(.subheadline.weight(.semibold)); Text(g.1).font(.caption2).opacity(0.7) }
                                        .frame(maxWidth: .infinity).padding(.vertical, 4)
                                }.yexButton(prominent: g.0 == suggested(m))
                            }
                        }
                    }
                } else if m["format"] == "essay" {
                    Button("Show model answer") { withAnimation(.spring) { revealed = true } }.yexButton(prominent: true).frame(maxWidth: .infinity)
                }
            }
        } else {
            EmptyCard(title: reviewed > 0 ? "Deck cleared — \(reviewed) reviewed" : "No reviews due", detail: "Mistakes return on a 1, 3, 7, 14, 30, 60 day ladder.", icon: "checkmark.seal", color: "mint")
        }
    }
    private func suggested(_ m: Row) -> String {
        if m["format"] == "essay" { return "good" }
        guard let p = picked else { return "good" }
        return p == (m.data["correct_choice"]?.int ?? -1) ? "good" : "again"
    }
    private func grades(_ m: Row) -> [(String, String)] {
        let ladder = [1, 3, 7, 14, 30, 60]
        let n = m.data.int("review_count")
        let st: (Int) -> Int = { ladder[min(max($0, 0), ladder.count - 1)] }
        return [("again", "1d"), ("hard", "\(min(st(n), 3))d"), ("good", "\(st(n))d"), ("easy", "\(st(n + 1))d")]
    }
    private func grade(_ m: Row, _ g: String) {
        guard model.review(m.id, g) else { return }
        withAnimation(.spring(response: 0.4, dampingFraction: 0.8)) { picked = nil; revealed = false; attempt = ""; reviewed += 1 }
    }
    @ViewBuilder private func mcq(_ m: Row) -> some View {
        let choices = m.data.values("choices").map { $0.string ?? "" }
        let correct = m.data["correct_choice"]?.int ?? -1
        VStack(spacing: 8) {
            ForEach(0..<max(choices.count, 4), id: \.self) { i in
                let text = i < choices.count ? choices[i] : ""
                Button {
                    guard !revealed else { return }
                    withAnimation(.spring) { picked = i; revealed = true }
                } label: {
                    HStack(spacing: 10) {
                        Text(String(UnicodeScalar(65 + i)!)).font(.subheadline.weight(.bold)).frame(width: 28, height: 28)
                            .background(Circle().fill(theme.ink.opacity(0.07)))
                        RowText(value: text.isEmpty ? "Option \(String(UnicodeScalar(65 + i)!))" : text).font(.subheadline)
                        if revealed && i == correct { Image(systemName: "checkmark.circle.fill").foregroundStyle(theme.tint("mint")) }
                        else if revealed && i == picked { Image(systemName: "xmark.circle.fill").foregroundStyle(theme.tint("rose")) }
                    }
                    .padding(10)
                    .background(RoundedRectangle(cornerRadius: 12).fill(revealed && i == correct ? theme.tint("mint").opacity(0.14) : revealed && i == picked ? theme.tint("rose").opacity(0.12) : theme.ink.opacity(0.035)))
                }.buttonStyle(.plain)
                .sensoryFeedback(i == correct ? .success : .error, trigger: picked == i && revealed)
            }
        }
    }
    @ViewBuilder private func essay(_ m: Row) -> some View {
        TextField("Try answering first…", text: $attempt, axis: .vertical).lineLimit(3...10)
            .padding(10).background(RoundedRectangle(cornerRadius: 12).fill(theme.ink.opacity(0.035)))
        if revealed {
            if !m["correct_answer"].isEmpty {
                Label("Model answer", systemImage: "text.book.closed").font(.caption.weight(.semibold)).foregroundStyle(theme.muted)
                MarkdownView(text: m["correct_answer"])
            }
            let points = m.data.values("key_points").compactMap(\.string)
            if !points.isEmpty {
                Label("Key points", systemImage: "checklist").font(.caption.weight(.semibold)).foregroundStyle(theme.muted)
                ForEach(points, id: \.self) { p in Label { RowText(value: p) } icon: { Image(systemName: "checkmark").foregroundStyle(theme.tint("mint")) }.font(.subheadline) }
            }
        }
    }
}
