import SwiftUI

struct ReviewItem: Hashable { var entity: String; var id: String }

enum ReviewQueue {
    /// Frozen at session start: flashcards first, then mistakes, oldest due first (mirrors desktop ReviewPage).
    static func build(_ scope: ReviewScope, cards: [Row], mistakes: [Row], today: String) -> [ReviewItem] {
        let multi = scope.isMulti
        let lessonSet = Set(scope.lessons)
        let chapterSet = Set(scope.chapters)
        let dueOnly = !scope.all && (multi || scope.lesson == nil)
        func keep(_ r: Row) -> Bool {
            guard r["status"] != "mastered" else { return false }
            if multi {
                let inLesson = !r["lesson_id"].isEmpty && lessonSet.contains(r["lesson_id"])
                let inChapter = !r["chapter_id"].isEmpty && chapterSet.contains(r["chapter_id"])
                guard inLesson || inChapter else { return false }
            } else {
                if let l = scope.lesson, r["lesson_id"] != l { return false }
                if let s = scope.subject, r["subject_id"] != s { return false }
            }
            return !dueOnly || isReviewDue(r, today: today)
        }
        func order(_ rows: [Row]) -> [Row] {
            rows.filter(keep).sorted { ($0["next_review_at"], $0["created_at"]) < ($1["next_review_at"], $1["created_at"]) }
        }
        var out: [ReviewItem] = []
        if scope.source != .mistakes { out += order(cards).map { ReviewItem(entity: "flashcard", id: $0.id) } }
        if scope.source != .flashcards { out += order(mistakes).map { ReviewItem(entity: "mistake", id: $0.id) } }
        return out
    }
    /// Fisher–Yates shuffle (once at session start).
    static func shuffle<R: RandomNumberGenerator>(_ items: [ReviewItem], using rng: inout R) -> [ReviewItem] {
        var a = items
        guard a.count > 1 else { return a }
        for i in stride(from: a.count - 1, through: 1, by: -1) {
            let j = Int.random(in: 0...i, using: &rng)
            a.swapAt(i, j)
        }
        return a
    }
    static func shuffle(_ items: [ReviewItem]) -> [ReviewItem] {
        var rng = SystemRandomNumberGenerator()
        return shuffle(items, using: &rng)
    }
    static let ladder = [1, 3, 7, 14, 30, 60]
    static func days(reviewCount n: Int, grade: String) -> Int {
        let stage = { (k: Int) in ladder[min(max(k, 0), ladder.count - 1)] }
        switch grade { case "again": return 1; case "hard": return min(stage(n), 3); case "good": return stage(n); default: return stage(n + 1) }
    }
}

/// Full-screen spaced review over flashcards and mistakes, one item at a time.
struct ReviewSession: View {
    @Environment(AppModel.self) private var model
    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss
    @AppStorage("review.shuffle") private var shuffle = true
    var scope: ReviewScope
    @State private var baseOrder: [ReviewItem] = []
    @State private var queue: [ReviewItem]?
    @State private var index = 0
    @State private var revealed = false
    @State private var hintShown = false
    @State private var picked: Int?
    @State private var pickedBool: Bool?
    @State private var clozeInputs: [String] = []
    @State private var clozeChecked = false
    @State private var attempt = ""
    @State private var covered: [Bool] = []
    @State private var tally: [String: Int] = [:]
    @State private var streak = 0
    @State private var wrongs: CGFloat = 0
    @State private var rights = 0
    private let grades: [(id: String, tint: String)] = [("again", "rose"), ("hard", "peach"), ("good", "sky"), ("easy", "mint")]

    var body: some View {
        NavigationStack {
            ZStack {
                theme.canvas.ignoresSafeArea()
                if let queue {
                    if index < queue.count {
                        let item = queue[index]
                        if let row = model.row(item.entity, item.id) {
                            ScrollView { card(item, row).padding(18).padding(.bottom, 24) }
                                .scrollDismissesKeyboard(.interactively)
                                .safeAreaInset(edge: .bottom) { VStack(spacing: 8) { bottomBar(item, row) }.padding(.horizontal, 18).padding(.bottom, 8) }
                                .id("\(index)-\(item.id)")
                                .transition(.asymmetric(insertion: .move(edge: .trailing).combined(with: .opacity), removal: .move(edge: .leading).combined(with: .opacity)))
                        } else {
                            Color.clear.onAppear { index += 1 }
                        }
                    } else { summary(queue.count) }
                }
            }
            .foregroundStyle(theme.ink)
            .navigationTitle(queue.map { index < $0.count ? "\(index + 1) of \($0.count)" : "Done" } ?? "Review")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button { dismiss() } label: { Image(systemName: "xmark") }.accessibilityLabel("Close") }
                if let queue, index < queue.count {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button { toggleShuffle() } label: {
                            Image(systemName: shuffle ? "shuffle" : "list.number")
                                .foregroundStyle(shuffle ? theme.accent : theme.muted)
                        }
                        .accessibilityLabel(shuffle ? "Shuffled order (tap for original order)" : "Original order (tap to shuffle)")
                    }
                    if streak >= 2 {
                        ToolbarItem(placement: .topBarTrailing) {
                            HStack(spacing: 4) {
                                Image(systemName: "flame.fill").font(.caption.weight(.bold))
                                Text("\(streak)").font(.subheadline.weight(.semibold)).monospacedDigit()
                            }
                            .foregroundStyle(theme.tintInk("peach"))
                            .padding(.horizontal, 10).padding(.vertical, 5)
                            .yexGlass(tint: Color.orange.opacity(0.28))
                            .fixedSize()
                            .contentTransition(.numericText())
                            .accessibilityLabel("\(streak) in a row")
                        }
                        .yexHideToolbarBackground()
                    }
                }
            }
            .safeAreaInset(edge: .top, spacing: 0) {
                if let queue, !queue.isEmpty {
                    ProgressView(value: Double(min(index, queue.count)), total: Double(queue.count)).tint(theme.accent).padding(.horizontal, 18).padding(.top, 4)
                }
            }
        }
        .onAppear {
            guard queue == nil else { return }
            let ordered = ReviewQueue.build(scope, cards: model.records("flashcard"), mistakes: model.records("mistake"), today: Dates.day())
            baseOrder = ordered
            queue = shuffle ? ReviewQueue.shuffle(ordered) : ordered
        }
    }

    private func toggleShuffle() {
        shuffle.toggle()
        Feedback.play(.tick)
        guard let q = queue, index < q.count else { return }
        let head = Array(q.prefix(index + 1))
        let keep = Set(head)
        let rest = baseOrder.filter { !keep.contains($0) }
        queue = head + (shuffle ? ReviewQueue.shuffle(rest) : rest)
    }

    // MARK: Card

    @ViewBuilder private func card(_ item: ReviewItem, _ row: Row) -> some View {
        let subject = model.subject(row["subject_id"])
        let lesson = model.row("lesson", row["lesson_id"])
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 8) {
                if let subject { Tile(icon: subjectIcon(subject["icon"]), color: subject["color"], size: 26) }
                Text([subject?["name"] ?? "", lesson?["name"] ?? ""].filter { !$0.isEmpty }.joined(separator: " · ")).font(.caption.weight(.medium)).foregroundStyle(theme.muted).lineLimit(1)
                Spacer(minLength: 0)
                if item.entity == "flashcard" {
                    let f = format(row)
                    if anyOrder(row) { Badge(title: "Any order", color: "lilac") }
                    Badge(title: flashcardFormatLabel[f] ?? f, color: flashcardFormatTint[f] ?? "sky", icon: "rectangle.on.rectangle.angled")
                } else {
                    let kind = row["kind"].isEmpty ? "concept" : row["kind"]
                    Badge(title: kindLabel[kind] ?? pretty(kind), color: kindTint[kind] ?? "sand")
                }
            }
            if item.entity == "flashcard" { flashcard(row) } else { mistake(row) }
        }
        .textDirection(item.entity == "flashcard" ? row["front"] : row["title"] + row["question"])
    }

    private func anyOrder(_ c: Row) -> Bool { format(c) == "cloze" && c.data.flag("any_order") && Cloze.blanks(c["front"]).count > 1 }
    private func format(_ c: Row) -> String { c["format"].isEmpty ? "basic" : c["format"] }

    @ViewBuilder private func flashcard(_ c: Row) -> some View {
        let f = format(c)
        let choices = c.data.values("choices").map { $0.string ?? "" }
        let blanks = Cloze.blanks(c["front"])
        switch f {
        case "cloze":
            MarkdownView(text: revealed ? Cloze.previewMarkdown(c["front"], order: clozeChecked ? clozeOrder(c) : nil) : Cloze.promptMarkdown(c["front"])).font(.title3)
            if !blanks.isEmpty {
                VStack(spacing: 8) {
                    let order = clozeChecked ? clozeOrder(c) : Array(blanks.indices)
                    let scores = clozeChecked ? clozeScores(c) : []
                    ForEach(blanks.indices, id: \.self) { i in
                        let score = clozeChecked ? scores[i] : 0
                        let answer = blanks[order[i]]
                        let ok = score >= 1
                        let tint = ok ? "mint" : score > 0 ? "butter" : "rose"
                        HStack(spacing: 10) {
                            Text("\(i + 1)").font(.caption.weight(.bold)).frame(width: 24, height: 24)
                                .foregroundStyle(theme.tintInk("lilac")).background(theme.tint("lilac").opacity(0.16), in: Circle())
                            TextField("Blank \(i + 1)", text: Binding(get: { input(i) }, set: { setInput(i, $0) }))
                                .textInputAutocapitalization(.never).autocorrectionDisabled().submitLabel(i == blanks.count - 1 ? .done : .next)
                                .onSubmit { if i == blanks.count - 1 { checkCloze(c) } }
                                .disabled(revealed).textDirection(blanks[i])
                            if clozeChecked {
                                Image(systemName: ok ? "checkmark.circle.fill" : score > 0 ? "circle.lefthalf.filled" : "xmark.circle.fill").foregroundStyle(theme.tintInk(tint))
                            }
                        }
                        .padding(.horizontal, 12).padding(.vertical, 10)
                        .background(clozeChecked ? theme.tint(tint).opacity(0.12) : theme.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        if clozeChecked && !ok {
                            Text("Answer: \(MDInline.text(answer, theme: theme))\(score > 0 ? " · \(Int((score * 100).rounded()))%" : "")").font(.caption.weight(.semibold)).foregroundStyle(theme.tintInk("mint"))
                                .frame(maxWidth: .infinity, alignment: .leading).padding(.leading, 34).textDirection(answer)
                        }
                    }
                    if clozeChecked {
                        let total = scores.reduce(0, +), ratio = total / Double(blanks.count)
                        let tint = ratio >= 1 ? "mint" : ratio > 0 ? "butter" : "rose"
                        Text(ratio >= 1 ? (blanks.count > 1 ? "All \(blanks.count) correct" : "Correct")
                             : ratio > 0 ? "Partly right — \(total.formatted(.number.precision(.fractionLength(0...1)))) / \(blanks.count)"
                             : "0 / \(blanks.count) correct")
                            .font(.subheadline.weight(.semibold)).foregroundStyle(theme.tintInk(tint))
                            .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 14).padding(.vertical, 10)
                            .background(theme.tint(tint).opacity(0.14), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    }
                }
                .modifier(Shake(animatableData: wrongs))
            }
        case "mcq":
            MarkdownView(text: c["front"]).font(.title3)
            if !choices.isEmpty {
                ChoiceList(choices: choices, correct: c.data["correct_choice"]?.int, mine: picked, revealed: revealed, large: true,
                           onPick: c.data["correct_choice"]?.int != nil ? { i in pick(i, correct: c.data["correct_choice"]?.int) } : nil)
                    .modifier(Shake(animatableData: wrongs))
                    .keyframeAnimator(initialValue: 1.0, trigger: rights) { v, s in v.scaleEffect(s) } keyframes: { _ in
                        SpringKeyframe(1.025, duration: 0.12); SpringKeyframe(1.0, duration: 0.3, spring: .bouncy)
                    }
                if !revealed { Text("Tap your answer").font(.caption).foregroundStyle(theme.muted) }
            }
        case "tf":
            MarkdownView(text: c["front"]).font(.title3)
            let truth = c.data["correct_bool"]?.bool != false
            HStack(spacing: 10) {
                ForEach([true, false], id: \.self) { v in
                    let state = !revealed ? "idle" : v == truth ? "correct" : v == pickedBool ? "wrong" : "dim"
                    Button { pickTf(v, truth: truth) } label: {
                        Label(v ? "True" : "False", systemImage: v ? "checkmark.circle" : "xmark.circle")
                            .font(.headline).frame(maxWidth: .infinity).frame(height: 56)
                            .foregroundStyle(state == "correct" ? theme.tintInk("mint") : state == "wrong" ? theme.tintInk("rose") : state == "dim" ? theme.muted : theme.ink)
                            .background(state == "correct" ? theme.tint("mint").opacity(0.18) : state == "wrong" ? theme.tint("rose").opacity(0.16) : theme.ink.opacity(theme.dark ? 0.07 : 0.045),
                                        in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    }
                    .buttonStyle(.plain).allowsHitTesting(!revealed)
                }
            }
            .modifier(Shake(animatableData: wrongs))
            .keyframeAnimator(initialValue: 1.0, trigger: rights) { v, s in v.scaleEffect(s) } keyframes: { _ in
                SpringKeyframe(1.025, duration: 0.12); SpringKeyframe(1.0, duration: 0.3, spring: .bouncy)
            }
        default:
            MarkdownView(text: c["front"]).font(.title3)
            if revealed && !c["back"].isEmpty { AnswerBox(label: "Answer", tint: "mint") { MarkdownView(text: c["back"]) } }
        }
        if !c["hint"].isEmpty {
            if hintShown || revealed {
                AnswerBox(label: "Hint", tint: "butter") { InlineRow(value: c["hint"]) }
            } else {
                Button("Show hint", systemImage: "lightbulb") { withAnimation(.snappy) { hintShown = true } }.font(.subheadline).yexButton()
            }
        }
        if revealed {
            if f != "basic" && !c["back"].isEmpty { AnswerBox(label: "Note", tint: "sand") { MarkdownView(text: c["back"]) } }
            if !c["explanation"].isEmpty { AnswerBox(label: "Why", tint: "sky") { MarkdownView(text: c["explanation"]) } }
        }
    }

    @ViewBuilder private func mistake(_ m: Row) -> some View {
        let isMcq = m["format"] != "essay"
        let choices = m.data.values("choices").map { $0.string ?? "" }
        let points = m.data.values("key_points").compactMap(\.string)
        if !m["title"].isEmpty { InlineRow(value: m["title"]).font(.yexSerif(.title3, weight: .semibold)) }
        if !m["question"].isEmpty { MarkdownView(text: m["question"]).font(.body) }
        if isMcq && !choices.isEmpty {
            ChoiceList(choices: choices, correct: m.data["correct_choice"]?.int, mine: picked, revealed: revealed, large: true,
                       onPick: interactiveMistake(m) ? { i in pick(i, correct: m.data["correct_choice"]?.int) } : nil)
                .modifier(Shake(animatableData: wrongs))
                .keyframeAnimator(initialValue: 1.0, trigger: rights) { v, s in v.scaleEffect(s) } keyframes: { _ in
                    SpringKeyframe(1.025, duration: 0.12); SpringKeyframe(1.0, duration: 0.3, spring: .bouncy)
                }
            if interactiveMistake(m) && !revealed { Text("Tap your answer").font(.caption).foregroundStyle(theme.muted) }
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

    // MARK: Interaction

    private func interactiveMistake(_ m: Row) -> Bool { m["format"] != "essay" && m.data["correct_choice"]?.int != nil && !m.data.values("choices").isEmpty }
    /// Items answered by tapping (MCQ / True-False) reveal themselves; others need a button.
    private func needsButton(_ item: ReviewItem, _ row: Row) -> Bool {
        guard item.entity == "flashcard" else { return !interactiveMistake(row) }
        switch format(row) {
        case "mcq": return row.data["correct_choice"]?.int == nil || row.data.values("choices").isEmpty
        case "tf": return false
        default: return true
        }
    }
    private func input(_ i: Int) -> String { i < clozeInputs.count ? clozeInputs[i] : "" }
    private func setInput(_ i: Int, _ v: String) {
        if clozeInputs.count <= i { clozeInputs += Array(repeating: "", count: i + 1 - clozeInputs.count) }
        clozeInputs[i] = v
    }

    private func suggested(_ item: ReviewItem, _ row: Row) -> String? {
        guard revealed else { return nil }
        if item.entity == "mistake" {
            if interactiveMistake(row), let p = picked { return p == row.data["correct_choice"]?.int ? "good" : "again" }
            let points = row.data.values("key_points")
            if row["format"] == "essay", !points.isEmpty {
                let r = Double(covered.filter { $0 }.count) / Double(points.count)
                if r == 0 { return nil }
                return r == 1 ? "easy" : r >= 0.75 ? "good" : r >= 0.4 ? "hard" : "again"
            }
            return nil
        }
        switch format(row) {
        case "mcq": return picked.map { $0 == row.data["correct_choice"]?.int ? "good" : "again" }
        case "tf": return pickedBool.map { $0 == (row.data["correct_bool"]?.bool != false) ? "good" : "again" }
        case "cloze":
            let blanks = Cloze.blanks(row["front"])
            guard clozeChecked, !blanks.isEmpty else { return nil }
            let ratio = clozeScores(row).reduce(0, +) / Double(blanks.count)
            return ratio >= 1 ? "good" : ratio >= 0.5 ? "hard" : "again"
        default: return nil
        }
    }

    @ViewBuilder private func bottomBar(_ item: ReviewItem, _ row: Row) -> some View {
        if revealed {
            let s = suggested(item, row)
            // An answer that was only opened can be closed again; a picked or checked one counts.
            if picked == nil && pickedBool == nil && !clozeChecked {
                Button {
                    Feedback.play(.tick)
                    withAnimation(.snappy) { revealed = false; covered = [] }
                } label: {
                    Label("Hide answer", systemImage: "eye.slash").font(.subheadline.weight(.medium)).foregroundStyle(theme.ink)
                        .padding(.horizontal, 16).frame(height: 44).yexGlass()
                }
                .buttonStyle(.plain)
                .transition(.opacity)
            }
            HStack(spacing: 6) {
                ForEach(grades, id: \.id) { g in
                    let d = ReviewQueue.days(reviewCount: row.data.int("review_count"), grade: g.id)
                    Button { grade(item, g.id) } label: {
                        VStack(spacing: 2) {
                            Text(pretty(g.id)).font(.subheadline.weight(.semibold))
                            Text(d == 1 ? "1 day" : "\(d) days").font(.caption2).opacity(0.75)
                        }
                        .frame(maxWidth: .infinity).frame(height: 54)
                        .foregroundStyle(s == g.id ? Color.white : theme.tintInk(g.tint))
                        .background(s == g.id ? theme.tintInk(g.tint) : theme.tint(g.tint).opacity(0.15), in: Capsule())
                    }.buttonStyle(.plain)
                }
            }
            .padding(6).yexGlass()
        } else if item.entity == "flashcard" && format(row) == "cloze" && !Cloze.blanks(row["front"]).isEmpty {
            Button { checkCloze(row) } label: { Text("Check").font(.headline).frame(maxWidth: .infinity).frame(height: 34) }.yexButton(prominent: true)
        } else if needsButton(item, row) {
            Button {
                Feedback.play(.tick)
                withAnimation(.snappy) { revealed = true; covered = Array(repeating: false, count: row.data.values("key_points").count) }
            } label: {
                Text("Show answer").font(.headline).frame(maxWidth: .infinity).frame(height: 34)
            }.yexButton(prominent: true)
        }
    }

    private func feedback(_ right: Bool) {
        Feedback.play(right ? .correct : .wrong)
        if right { rights += 1 } else { withAnimation(.linear(duration: 0.4)) { wrongs += 1 } }
    }
    private func pick(_ i: Int, correct: Int?) {
        guard !revealed else { return }
        withAnimation(.snappy(duration: 0.25)) { picked = i; revealed = true }
        feedback(i == correct)
    }
    private func pickTf(_ v: Bool, truth: Bool) {
        guard !revealed else { return }
        withAnimation(.snappy(duration: 0.25)) { pickedBool = v; revealed = true }
        feedback(v == truth)
    }
    private func checkCloze(_ c: Row) {
        guard !revealed else { return }
        let blanks = Cloze.blanks(c["front"])
        withAnimation(.snappy(duration: 0.25)) { clozeChecked = true; revealed = true }
        feedback(clozeScores(c).reduce(0, +) / Double(max(blanks.count, 1)) >= 0.5)
    }
    private func clozeScores(_ c: Row) -> [Double] {
        let blanks = Cloze.blanks(c["front"])
        return clozeOrder(c).enumerated().map { Cloze.score(input($0.offset), blanks[$0.element]) }
    }
    /// The answer each blank is marked against; differs from its own only on "any order" cards.
    private func clozeOrder(_ c: Row) -> [Int] {
        let blanks = Cloze.blanks(c["front"])
        return Cloze.order(blanks.indices.map(input), blanks, anyOrder: anyOrder(c))
    }
    private func grade(_ item: ReviewItem, _ g: String) {
        guard model.review(item.id, g, entity: item.entity) else { return }
        Feedback.play(.swish)
        tally[g, default: 0] += 1
        streak = g == "again" ? 0 : (g == "good" || g == "easy") ? streak + 1 : streak
        if g == "again" { queue?.append(item) }
        withAnimation(.snappy) {
            index += 1; revealed = false; hintShown = false; picked = nil; pickedBool = nil
            clozeInputs = []; clozeChecked = false; attempt = ""; covered = []
        }
    }

    private func summary(_ count: Int) -> some View {
        let reviewed = tally.values.reduce(0, +)
        return VStack(spacing: 20) {
            Spacer(minLength: 0)
            Image(systemName: count == 0 ? "checkmark.seal" : "sparkles")
                .font(.system(size: 62, weight: .medium))
                .foregroundStyle(theme.accent)
            Text(count == 0 ? "Nothing to review" : "Deck cleared")
                .font(.yexSerif(size: 30, weight: .semibold)).serifTracking(-0.5)
            if reviewed > 0 {
                HStack(spacing: 10) {
                    ForEach(grades, id: \.id) { g in
                        VStack(spacing: 4) {
                            Text("\(tally[g.id] ?? 0)")
                                .font(.title2.weight(.bold)).monospacedDigit()
                                .foregroundStyle(theme.tintInk(g.tint))
                            Text(pretty(g.id))
                                .font(.caption.weight(.medium))
                                .foregroundStyle(theme.tintInk(g.tint).opacity(0.8))
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 12)
                        .background(theme.tint(g.tint).opacity(theme.dark ? 0.20 : 0.14), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                    }
                }
                .padding(.top, 4)
            }
            Text("Items return on a 1, 3, 7, 14, 30, and 60 day ladder.")
                .font(.subheadline).foregroundStyle(theme.muted)
                .multilineTextAlignment(.center)
                .frame(maxWidth: 260)
            Spacer(minLength: 0)
            Button { dismiss() } label: {
                Text("Done").font(.headline).frame(maxWidth: .infinity).frame(height: 34)
            }
            .yexButton(prominent: true)
        }
        .padding(.horizontal, 24).padding(.vertical, 28)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .overlay { if reviewed > 0 { Confetti() } }
        .onAppear { if reviewed > 0 { Feedback.play(.success) } }
    }
}
