import SwiftUI

/// Cloze helpers, mirroring src/modules/study/cloze.ts.
enum Cloze {
    enum Part: Equatable { case text(String), blank(answer: String, index: Int) }
    private static let re = /\{\{([^}]+)\}\}/

    static func parse(_ src: String) -> [Part] {
        var parts: [Part] = []
        var rest = src[...]
        var index = 0
        while let m = rest.firstMatch(of: re) {
            if m.range.lowerBound > rest.startIndex { parts.append(.text(String(rest[rest.startIndex..<m.range.lowerBound]))) }
            parts.append(.blank(answer: m.1.trimmingCharacters(in: .whitespacesAndNewlines), index: index))
            index += 1
            rest = rest[m.range.upperBound...]
        }
        if !rest.isEmpty { parts.append(.text(String(rest))) }
        return parts
    }
    static func blanks(_ src: String) -> [String] {
        parse(src).compactMap { if case .blank(let a, _) = $0 { a } else { nil } }
    }
    /// Case-insensitive, whitespace-normalized match; empty answers never match.
    /// Fully correct (score 1). Mirrors desktop `matchClozeAnswer`.
    static func match(_ typed: String, _ expected: String) -> Bool { score(typed, expected) >= 1 }

    /// Folds away case, Arabic harakat and letter variants, Arabic-Indic digits, Latin accents and punctuation (desktop `normalizeAnswer`).
    static func normalize(_ s: String) -> String {
        let marks: [ClosedRange<UInt32>] = [0x0610...0x061A, 0x064B...0x065F, 0x0670...0x0670, 0x06D6...0x06ED, 0x0640...0x0640]
        let letters: [Character: String] = ["أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ى": "ي", "ؤ": "و", "ئ": "ي", "ة": "ه", "٫": ".", "٬": ""]
        var out = ""
        for ch in s.precomposedStringWithCompatibilityMapping.lowercased() {
            if let mapped = letters[ch] { out += mapped; continue }
            for u in String(ch).unicodeScalars {
                if marks.contains(where: { $0.contains(u.value) }) { continue }
                if (0x0660...0x0669).contains(u.value) { out += String(u.value - 0x0660); continue }
                if (0x06F0...0x06F9).contains(u.value) { out += String(u.value - 0x06F0); continue }
                out.unicodeScalars.append(u)
            }
        }
        out = out.decomposedStringWithCanonicalMapping
        out.unicodeScalars.removeAll { (0x0300...0x036F).contains($0.value) }
        out = out.replacing(#/(\d)[.,](?=\d)/#) { "\($0.1)\u{E000}" }
        var cleaned = String.UnicodeScalarView()
        for u in out.unicodeScalars {
            switch u.properties.generalCategory {
            case .uppercaseLetter, .lowercaseLetter, .titlecaseLetter, .modifierLetter, .otherLetter, .decimalNumber, .letterNumber, .otherNumber:
                cleaned.append(u)
            default: cleaned.append(u.value == 0xE000 ? "." : " ")
            }
        }
        return String(cleaned).split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }

    private static func items(_ raw: String) -> [String] {
        raw.split(separator: #/(?i)[,،;؛\/\n|]+|\s+(?:and|or|&|و|او|أو)\s+/#).map { normalize(String($0)) }.filter { !$0.isEmpty }
    }

    private static func distance(_ a: [Character], _ b: [Character]) -> Int {
        if a == b { return 0 }
        var prev = Array(0...b.count)
        for i in 1...max(a.count, 1) where !a.isEmpty {
            var diag = prev[0]
            prev[0] = i
            for j in stride(from: 1, through: b.count, by: 1) {
                let tmp = prev[j]
                prev[j] = min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] == b[j - 1] ? 0 : 1))
                diag = tmp
            }
        }
        return a.isEmpty ? b.count : prev[b.count]
    }

    /// Small typos allowed on longer words (none up to 3 letters, 1 up to 7, then 2), plus a leading "و".
    private static func close(_ typed: String, _ expected: String) -> Bool {
        let t = Array(typed.filter { !$0.isWhitespace }), e = Array(expected.filter { !$0.isWhitespace })
        guard !t.isEmpty, !e.isEmpty else { return false }
        let tol = e.count <= 3 ? 0 : e.count <= 7 ? 1 : 2
        if distance(t, e) <= tol { return true }
        return t.count > 2 && t.first == "و" && distance(Array(t.dropFirst()), e) <= tol
    }

    private static func coverage(_ typed: [String], _ expected: [String]) -> Double {
        guard !expected.isEmpty else { return 0 }
        var left = typed, hit = 0
        for e in expected {
            if let i = left.firstIndex(where: { close($0, e) }) { hit += 1; left.remove(at: i) }
        }
        return Double(hit) / Double(expected.count)
    }

    /// 0...1 score for a typed blank, forgiving about diacritics, separators, item order and small typos;
    /// half an answer earns half the marks. Port of desktop `scoreClozeAnswer`.
    static func score(_ typed: String, _ expected: String) -> Double {
        let t = normalize(typed), e = normalize(expected)
        guard !t.isEmpty, !e.isEmpty else { return 0 }
        if t == e || close(t, e) { return 1 }
        var best = 0.0
        let expItems = items(expected)
        if expItems.count > 1 { best = coverage(items(typed), expItems) }
        let expWords = e.split(separator: " ").map(String.init)
        if expWords.count > 1 {
            let typedWords = t.split(separator: " ").map(String.init).flatMap { $0.count > 2 && $0.hasPrefix("و") ? [$0, String($0.dropFirst())] : [$0] }
            best = max(best, coverage(typedWords, expWords))
        }
        return (best * 100).rounded() / 100
    }
    /// `{{answer}}` → `==answer==` for card previews and revealed answers.
    static func previewMarkdown(_ src: String) -> String { src.replacing(re) { "==\($0.1.trimmingCharacters(in: .whitespaces))==" } }
    /// `{{answer}}` → a numbered gap for the question side.
    static func promptMarkdown(_ src: String) -> String {
        var n = 0
        return src.replacing(re) { _ in n += 1; return "<mark data-tint=\"lilac\">\u{2003}\(n)\u{2003}</mark>" }
    }
}

let flashcardFormatLabel = ["basic": "Basic", "cloze": "Fill in blank", "mcq": "MCQ", "tf": "True / False"]
let flashcardFormatTint = ["basic": "sky", "cloze": "lilac", "mcq": "peach", "tf": "teal"]
let flashcardStatus: [String: (label: String, tint: String)] = ["new": ("New", "sand"), "learning": ("Learning", "butter"), "mastered": ("Mastered", "mint")]

/// Due (or never-scheduled) open item.
func isReviewDue(_ row: Row, today: String = Dates.day()) -> Bool {
    let d = row["next_review_at"]
    return d.isEmpty || String(d.prefix(10)) <= today
}

// MARK: - Card list row

struct FlashcardCard: View {
    @Environment(AppModel.self) private var model
    @Environment(\.theme) private var theme
    var card: Row
    var showContext = false
    @State private var editing = false
    var body: some View {
        let c = card
        let format = c["format"].isEmpty ? "basic" : c["format"]
        let status = flashcardStatus[c["status"]] ?? flashcardStatus["new"]!
        let choices = c.data.values("choices").map { $0.string ?? "" }
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 6) {
                Badge(title: flashcardFormatLabel[format] ?? format, color: flashcardFormatTint[format] ?? "sky")
                Badge(title: status.label, color: status.tint)
                if showContext, let s = model.subject(c["subject_id"]) { Text(s["name"]).font(.caption).foregroundStyle(theme.muted).lineLimit(1) }
                Spacer(minLength: 0)
                if !c["next_review_at"].isEmpty && c["status"] != "mastered" {
                    Text("Due \(relativeDay(String(c["next_review_at"].prefix(10))))").font(.caption2).foregroundStyle(theme.muted)
                }
                Menu {
                    Button("Edit", systemImage: "pencil") { editing = true }
                    Divider()
                    Button("Delete", systemImage: "trash", role: .destructive) { model.remove("flashcard", c.id) }
                } label: { Image(systemName: "ellipsis").font(.subheadline.weight(.semibold)).foregroundStyle(theme.muted).frame(width: 28, height: 24) }
                .accessibilityLabel("Card options")
            }
            MarkdownView(text: format == "cloze" ? Cloze.previewMarkdown(c["front"]) : c["front"], compact: true)
            if format == "basic" && !c["back"].isEmpty {
                Divider()
                MarkdownView(text: c["back"], compact: true).foregroundStyle(theme.ink.opacity(0.75)).font(.subheadline)
            }
            if format == "mcq" && !choices.isEmpty {
                ChoiceList(choices: choices, correct: c.data["correct_choice"]?.int, mine: nil, revealed: true)
            }
            if format == "tf" {
                let truth = c.data["correct_bool"]?.bool != false
                Badge(title: "Answer: \(truth ? "True" : "False")", color: truth ? "mint" : "rose", icon: truth ? "checkmark" : "xmark")
            }
            if !c["hint"].isEmpty || !c["explanation"].isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    if !c["hint"].isEmpty { RowText(value: "Hint: \(c["hint"])") }
                    if !c["explanation"].isEmpty { MarkdownView(text: c["explanation"], compact: true) }
                }
                .font(.caption).foregroundStyle(theme.muted)
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .cardSurface(radius: 18)
        .contentShape(Rectangle())
        .onTapGesture { editing = true }
        .textDirection(c["front"])
        .sheet(isPresented: $editing) { FlashcardSheet(card: c) }
    }
}

// MARK: - Editor

struct FlashcardSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.theme) private var theme
    var card: Row?
    var lessonID: String?
    var subjectID: String?
    @State private var format = "basic"
    @State private var front = ""
    @State private var back = ""
    @State private var hint = ""
    @State private var explanation = ""
    @State private var choices = ["", "", "", ""]
    @State private var correct = 0
    @State private var truth = true
    @State private var subject = ""
    @State private var lesson = ""
    @State private var loaded = false
    var body: some View {
        let blanks = Cloze.blanks(front)
        Sheet(title: card == nil ? "New flashcard" : "Edit flashcard", save: save) {
            Section {
                Picker("Format", selection: $format) {
                    Text("Basic").tag("basic"); Text("Blanks").tag("cloze"); Text("MCQ").tag("mcq"); Text("T / F").tag("tf")
                }.pickerStyle(.segmented)
            }
            if lessonID == nil {
                Section("Deck") {
                    SubjectPicker(selection: $subject).onChange(of: subject) { _, s in
                        if !lesson.isEmpty, model.row("lesson", lesson)?["subject_id"] != s { lesson = "" }
                    }
                    Picker("Lesson", selection: $lesson) {
                        Text("None").tag("")
                        ForEach(model.records("lesson").filter { subject.isEmpty || $0["subject_id"] == subject }) { l in Text(l["name"]).tag(l.id) }
                    }
                }
            }
            Section {
                MarkdownEditor(text: $front, placeholder: format == "cloze" ? "The catalyst in the Haber process is {{Fe}}." : format == "tf" ? "KVL follows conservation of energy." : "Write the prompt… math with $…$", minHeight: 80)
                if format == "cloze" {
                    if blanks.isEmpty {
                        Text("Wrap any word or formula in {{double braces}} to turn it into a blank.").font(.caption).foregroundStyle(theme.muted)
                    } else {
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 6) {
                                ForEach(Array(blanks.enumerated()), id: \.offset) { i, b in Badge(title: "Blank \(i + 1): \(b)", color: "lilac") }
                            }
                        }
                    }
                }
            } header: { Text(format == "basic" ? "Front" : format == "cloze" ? "Sentence" : format == "mcq" ? "Question" : "Statement") }
            if format == "basic" {
                Section("Back (answer)") { MarkdownEditor(text: $back, placeholder: "The answer to memorize…", minHeight: 70) }
            }
            if format == "mcq" {
                Section("Choices · tap a letter to mark the answer") {
                    ForEach(choices.indices, id: \.self) { i in
                        HStack(spacing: 10) {
                            Button { correct = i } label: {
                                Text(letter(i)).font(.caption.weight(.bold)).frame(width: 28, height: 28)
                                    .foregroundStyle(correct == i ? .white : theme.ink.opacity(0.7))
                                    .background(correct == i ? theme.tint("mint") : theme.ink.opacity(0.07), in: RoundedRectangle(cornerRadius: 8))
                            }.buttonStyle(.plain).accessibilityLabel("Mark \(letter(i)) correct").accessibilityAddTraits(correct == i ? .isSelected : [])
                            TextField("Option \(letter(i))", text: $choices[i]).textDirection(choices[i])
                            if choices.count > 2 {
                                Button { removeChoice(i) } label: { Image(systemName: "minus.circle.fill").foregroundStyle(theme.muted) }
                                    .buttonStyle(.plain).accessibilityLabel("Remove option \(letter(i))")
                            }
                        }
                    }
                    if choices.count < 6 { Button("Add option", systemImage: "plus") { choices.append("") } }
                }
            }
            if format == "tf" {
                Section("Correct answer") {
                    Picker("Answer", selection: $truth) { Text("True").tag(true); Text("False").tag(false) }.pickerStyle(.segmented)
                }
            }
            Section("Hint (optional)") { TextField("A short nudge before revealing", text: $hint).textDirection(hint) }
            Section("Explanation (optional)") { MarkdownEditor(text: $explanation, placeholder: "Why this is the answer…", minHeight: 60) }
            if let card {
                Section { Button("Delete flashcard", role: .destructive) { model.remove("flashcard", card.id) } }
            }
        }
        .onAppear(perform: load)
    }
    private func removeChoice(_ i: Int) {
        choices.remove(at: i)
        if correct >= choices.count { correct = 0 }
    }
    private func load() {
        guard !loaded else { return }
        loaded = true
        subject = subjectID ?? ""
        lesson = lessonID ?? ""
        guard let c = card else { return }
        format = c["format"].isEmpty ? "basic" : c["format"]
        front = c["front"]; back = c["back"]; hint = c["hint"]; explanation = c["explanation"]
        let saved = c.data.values("choices").map { $0.string ?? "" }
        choices = saved.isEmpty ? ["", "", "", ""] : saved
        correct = c.data["correct_choice"]?.int ?? 0
        truth = c.data["correct_bool"]?.bool != false
        subject = c["subject_id"]; lesson = c["lesson_id"]
    }
    private func save() -> Bool {
        let f = front.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !f.isEmpty else { model.error = "Write a prompt for the card first."; return false }
        if format == "cloze" && Cloze.blanks(f).isEmpty { model.error = "Wrap at least one word to hide in {{double braces}}."; return false }
        let clean = format == "mcq" ? choices.map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty } : []
        if format == "mcq" && clean.count < 2 { model.error = "Add at least two answer choices."; return false }
        func opt(_ s: String) -> Value { let t = s.trimmingCharacters(in: .whitespacesAndNewlines); return t.isEmpty ? .null : .text(t) }
        var data: Record = [
            "format": .text(format), "front": .text(f),
            "back": format == "basic" ? opt(back) : .null,
            "hint": opt(hint), "explanation": opt(explanation),
            "choices": .array(clean.map(Value.text)),
            "correct_choice": format == "mcq" ? .int(min(correct, max(0, clean.count - 1))) : .null,
            "correct_bool": .bool(format == "tf" ? truth : true),
        ]
        let lessonValue = lessonID ?? lesson
        if !lessonValue.isEmpty {
            data["lesson_id"] = .text(lessonValue)
            if lessonValue != card?["lesson_id"] { data["chapter_id"] = .null; data["subject_id"] = .null }
        } else {
            data["lesson_id"] = .null
            data["chapter_id"] = .null
            data["subject_id"] = subject.isEmpty ? .null : .text(subject)
        }
        return model.save("flashcard", card?.id, data)
    }
}

// MARK: - Review hub

/// Pick-what-to-study hub: due totals, then decks per subject and lesson (mirrors desktop ReviewHome).
struct ReviewHome: View {
    @Environment(AppModel.self) private var model
    @Environment(Router.self) private var router
    @Environment(\.theme) private var theme
    @State private var expanded: String?
    @State private var adding = false

    struct Tally { var cardsDue = 0, cards = 0, mistakesDue = 0, mistakes = 0; var due: Int { cardsDue + mistakesDue } }
    struct Tallies { var total = Tally(), general = Tally(); var bySubject: [String: Tally] = [:], byLesson: [String: Tally] = [:] }

    static func tally(cards: [Row], mistakes: [Row], today: String) -> Tallies {
        var t = Tallies()
        func add(_ r: Row, card: Bool) {
            let due = isReviewDue(r, today: today)
            func bump(_ x: inout Tally) {
                if card { x.cards += 1; if due { x.cardsDue += 1 } } else { x.mistakes += 1; if due { x.mistakesDue += 1 } }
            }
            bump(&t.total)
            if r["subject_id"].isEmpty { bump(&t.general) } else { bump(&t.bySubject[r["subject_id"], default: Tally()]) }
            if !r["lesson_id"].isEmpty { bump(&t.byLesson[r["lesson_id"], default: Tally()]) }
        }
        cards.filter { $0["status"] != "mastered" }.forEach { add($0, card: true) }
        mistakes.filter { $0["status"] != "mastered" }.forEach { add($0, card: false) }
        return t
    }

    var body: some View {
        let t = Self.tally(cards: model.records("flashcard"), mistakes: model.records("mistake"), today: Dates.day())
        let subjects = model.records("subject").filter { t.bySubject[$0.id] != nil }
        SubPage(title: "Review") {
            VStack(alignment: .leading, spacing: 14) {
                Text("DUE TODAY").font(.caption2.weight(.bold)).tracking(1.2).foregroundStyle(theme.muted)
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text("\(t.total.due)").font(.system(size: 44, weight: .semibold)).monospacedDigit().contentTransition(.numericText())
                    Text("\(t.total.cardsDue) flashcard\(t.total.cardsDue == 1 ? "" : "s") · \(t.total.mistakesDue) mistake\(t.total.mistakesDue == 1 ? "" : "s")")
                        .font(.subheadline).foregroundStyle(theme.muted)
                }
                HStack(spacing: 8) {
                    Button { router.review = ReviewScope(source: .flashcards) } label: { Label("Flashcards", systemImage: "rectangle.on.rectangle.angled").frame(maxWidth: .infinity) }
                        .yexButton().disabled(t.total.cardsDue == 0)
                    Button { router.review = ReviewScope(source: .mistakes) } label: { Label("Mistakes", systemImage: "exclamationmark.circle").frame(maxWidth: .infinity) }
                        .yexButton().disabled(t.total.mistakesDue == 0)
                }
                .font(.subheadline.weight(.semibold))
                Button { router.review = .due } label: { Label("Review all due", systemImage: "play.fill").frame(maxWidth: .infinity).frame(height: 30) }
                    .yexButton(prominent: true).font(.headline).disabled(t.total.due == 0)
            }
            .padding(18).frame(maxWidth: .infinity, alignment: .leading).cardSurface()

            SectionHeader(title: "Decks", detail: "due / open") {
                Button("New card", systemImage: "plus") { adding = true }.font(.subheadline)
            }
            if subjects.isEmpty && t.general.cards + t.general.mistakes == 0 {
                VStack(spacing: 12) {
                    EmptyLine(text: "No review material yet. Log mistakes from a lesson or create flashcards.", icon: "leaf")
                    Button("Add flashcard", systemImage: "plus") { adding = true }.yexButton(prominent: true)
                }
            } else {
                VStack(spacing: 0) {
                    ForEach(subjects) { s in
                        deckRow(s, t.bySubject[s.id] ?? Tally(), lessons: t)
                        Divider().padding(.leading, 56)
                    }
                    if t.general.cards + t.general.mistakes > 0 {
                        HStack(spacing: 12) {
                            Tile(icon: "rectangle.stack", color: "sand", size: 32)
                            VStack(alignment: .leading, spacing: 2) {
                                Text("General").font(.body.weight(.semibold))
                                Counts(t: t.general)
                            }
                            Spacer()
                            Text("In “Review all due”").font(.caption).foregroundStyle(theme.muted)
                        }
                        .padding(.horizontal, 14).padding(.vertical, 12)
                    }
                }
                .cardSurface()
            }
        }
        .sheet(isPresented: $adding) { FlashcardSheet(card: nil) }
    }

    @ViewBuilder private func deckRow(_ s: Row, _ t: Tally, lessons all: Tallies) -> some View {
        let open = expanded == s.id
        let lessons = model.records("lesson").filter { $0["subject_id"] == s.id && all.byLesson[$0.id] != nil }
            .sorted { $0.data.int("position") < $1.data.int("position") }
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 12) {
                Button { withAnimation(.snappy(duration: 0.25)) { expanded = open ? nil : s.id } } label: {
                    HStack(spacing: 10) {
                        Image(systemName: "chevron.right").font(.caption.weight(.bold)).foregroundStyle(theme.muted)
                            .rotationEffect(.degrees(open ? 90 : 0)).flipsForRightToLeftLayoutDirection(true)
                        Tile(icon: subjectIcon(s["icon"]), color: s["color"].isEmpty ? "sky" : s["color"], size: 32)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(s["name"]).font(.body.weight(.semibold)).lineLimit(1)
                            Counts(t: t)
                        }
                        Spacer(minLength: 0)
                    }.contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityValue(open ? "Expanded" : "Collapsed")
                Menu {
                    Button("Study all open items", systemImage: "books.vertical") { router.review = .subject(s.id, all: true) }
                    Button("Cards only", systemImage: "rectangle.on.rectangle.angled") { router.review = .subject(s.id, all: true, source: .flashcards) }
                        .disabled(t.cards == 0)
                } label: {
                    Text(t.due > 0 ? "Review \(t.due)" : "Done").font(.subheadline.weight(.semibold)).monospacedDigit()
                } primaryAction: {
                    router.review = t.due > 0 ? .subject(s.id, all: false) : .subject(s.id, all: true)
                }
                .yexButton(prominent: t.due > 0)
            }
            .padding(.horizontal, 14).padding(.vertical, 12)
            .textDirection(s["name"])
            if open {
                VStack(alignment: .leading, spacing: 0) {
                    if lessons.isEmpty {
                        Text("Items here aren't linked to a lesson.").font(.caption).foregroundStyle(theme.muted).padding(.vertical, 8)
                    }
                    ForEach(lessons) { l in
                        let lt = all.byLesson[l.id] ?? Tally()
                        HStack(spacing: 10) {
                            Button { router.paths[.study, default: []].append(.lesson(l.id, mistakes: false)) } label: {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(l["name"]).font(.subheadline.weight(.medium)).lineLimit(1)
                                    Counts(t: lt)
                                }.frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
                            }.buttonStyle(.plain)
                            if lt.cards > 0 {
                                Button { router.review = .lesson(l.id, source: .flashcards) } label: { Image(systemName: "rectangle.on.rectangle.angled") }
                                    .font(.subheadline).yexButton().accessibilityLabel("Cards only")
                            }
                            Button(lt.due > 0 ? "Review \(lt.due)" : "Practice") { router.review = .lesson(l.id) }
                                .font(.caption.weight(.semibold)).yexButton(prominent: lt.due > 0)
                        }
                        .padding(.vertical, 8)
                        .textDirection(l["name"])
                    }
                }
                .padding(.leading, 56).padding(.trailing, 14).padding(.bottom, 6)
                .transition(.opacity.combined(with: .move(edge: .top)))
            }
        }
    }

    struct Counts: View {
        @Environment(\.theme) private var theme
        var t: Tally
        var body: some View {
            HStack(spacing: 10) {
                part("rectangle.on.rectangle.angled", t.cardsDue, t.cards, "flashcards")
                part("exclamationmark.circle", t.mistakesDue, t.mistakes, "mistakes")
            }
            .font(.caption).monospacedDigit().foregroundStyle(theme.muted)
            .environment(\.layoutDirection, .leftToRight)
        }
        private func part(_ icon: String, _ due: Int, _ open: Int, _ label: String) -> some View {
            HStack(spacing: 3) {
                Image(systemName: icon).font(.system(size: 10, weight: .semibold))
                Text("\(due)").fontWeight(.semibold).foregroundStyle(due > 0 ? theme.ink : theme.muted)
                Text("/\(open)")
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(due) of \(open) \(label) due")
        }
    }
}
