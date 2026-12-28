import XCTest
@testable import YEX

/// The same cases as src/lib/memory.test.ts.
final class CardMemoryTests: XCTestCase {
    private func row(_ status: String, _ count: Int, seen days: Double? = 0) -> Row {
        var data: Record = ["id": .text("a"), "status": .text(status), "review_count": .int(count)]
        if let days { data["last_reviewed_at"] = .text(Dates.stamp(Date().addingTimeInterval(-days * 86_400))) }
        return Row(data: data)
    }
    func testWordsFollowTheLadder() {
        XCTAssertEqual(CardMemory(row("open", 0, seen: nil)).word, "New")
        XCTAssertEqual(CardMemory(row("reviewing", 0)).word, "Not yet")
        XCTAssertEqual([1, 2, 3, 9].map { CardMemory(row("learning", $0)).word }, ["Faint", "Forming", "Clear", "Clear"])
        XCTAssertEqual(CardMemory(row("mastered", 4)), CardMemory(word: "By heart", lit: 1))
        XCTAssertEqual(CardMemory(row("mastered", 0, seen: nil)).word, "By heart", "mastered by hand")
    }
    func testAMasteredCardFadesWithTime() {
        XCTAssertEqual(CardMemory(row("mastered", 4, seen: 29)).word, "By heart")
        let moons = [31.0, 61, 200].map { CardMemory(row("mastered", 4, seen: $0)) }
        XCTAssertEqual(moons.map(\.word), ["Fading", "Fading", "Fading"])
        XCTAssertEqual(moons.map(\.lit), [0.78, 0.5, 0.22])
        XCTAssertTrue(moons.allSatisfy(\.waning))
    }
    func testMoonShapeCoversItsShare() {
        let box = CGRect(x: 0, y: 0, width: 100, height: 100)
        XCTAssertTrue(MoonShape(lit: 1).path(in: box).contains(CGPoint(x: 10, y: 50)))
        XCTAssertFalse(MoonShape(lit: 0.5).path(in: box).contains(CGPoint(x: 40, y: 50)))
        XCTAssertTrue(MoonShape(lit: 0.5).path(in: box).contains(CGPoint(x: 60, y: 50)))
        XCTAssertFalse(MoonShape(lit: 0).path(in: box).contains(CGPoint(x: 90, y: 50)))
    }
    func testPracticeTakesOnlyWhatIsMastered() {
        let rows = [row("mastered", 4), row("learning", 1)].enumerated().map { i, r in
            Row(data: r.data.merging(["id": .text("\(i)"), "lesson_id": .text("l"), "next_review_at": .text("2999-01-01")]) { _, new in new })
        }
        XCTAssertEqual(ReviewQueue.build(.practising(lesson: "l"), cards: rows, mistakes: [], today: "2026-12-28").map(\.id), ["0"])
        XCTAssertEqual(ReviewQueue.build(.lesson("l", all: true), cards: rows, mistakes: [], today: "2026-12-28").map(\.id), ["1"])
        XCTAssertEqual(ReviewQueue.build(.practising(lesson: "other"), cards: rows, mistakes: [], today: "2026-12-28"), [])
    }
}

/// The same cases as src/modules/study/nextStep.test.ts.
final class StudyStepTests: XCTestCase {
    func testDueThenOpenThenPractice() {
        XCTAssertEqual(StudyStep.next(DeckCounts(due: 3, open: 12, mastered: 16)), .review)
        XCTAssertEqual(StudyStep.next(DeckCounts(due: 0, open: 12, mastered: 16)), .all)
        XCTAssertEqual(StudyStep.next(DeckCounts(due: 0, open: 0, mastered: 16)), .practice)
        XCTAssertNil(StudyStep.next(DeckCounts()))
        XCTAssertEqual(StudyStep.next(DeckCounts(due: 3, open: 12, mastered: 1), onMastered: true), .practice)
        XCTAssertEqual(StudyStep.all.label(DeckCounts(due: 0, open: 12, mastered: 16)), "Study all 12")
    }
}

/// The same rules as src/lib/usual.ts.
final class UsualTimesTests: XCTestCase {
    private func task(_ id: String, _ title: String, done: Bool = true) -> Row {
        Row(data: ["id": .text(id), "title": .text(title), "subject_id": .text("p"), "done": .bool(done),
                   "subtasks": .array([.object(["id": .text("v\(id)"), "title": .text("Video"), "done": .bool(done)])])])
    }
    private func session(_ id: String, _ minutes: Int) -> Row {
        Row(data: ["id": .text("s\(id)"), "kind": .text("focus"), "task_id": .text(id), "started_at": .text("2026-12-0\(id)T10:00:00.000Z"), "duration_sec": .int(minutes * 60),
                   "parts": .array([.object(["id": .text("v\(id)"), "title": .text("Video"), "sec": .int(minutes * 30)])])])
    }
    func testSaysNothingUnderThree() {
        let usual = UsualTimes(tasks: [task("1", "Lecture 1"), task("2", "Lecture 2")], sessions: [session("1", 100), session("2", 110)])
        XCTAssertNil(usual.task(subject: "p", title: "Lecture 3"))
    }
    func testMedianOfTheSameKind() {
        let tasks = [task("1", "Lecture 1"), task("2", "Lecture 2"), task("3", "Lecture 3: waves"), task("4", "Lecture 4", done: false)]
        let usual = UsualTimes(tasks: tasks, sessions: [session("1", 100), session("2", 108), session("3", 180), session("4", 5)])
        let hit = usual.task(id: "4", subject: "p", title: "Lecture 4")
        XCTAssertEqual(hit?.times, 3)
        XCTAssertEqual(hit?.text, "1h 50m")
        XCTAssertEqual(usual.part("video", subject: "p", title: "Lecture 4")?.min, 54)
        XCTAssertEqual(usual.part("Video", subject: "p", title: "Something else")?.times, 3, "falls back to the subject")
        XCTAssertNil(usual.task(subject: "q", title: "Lecture 4"))
    }
    func testSeriesIsWhatComesBeforeTheNumber() {
        XCTAssertEqual(UsualTimes.series("Physics  Lecture 12: Induction"), "physics lecture")
        XCTAssertEqual(UsualTimes.series("محاضرة ١٢"), "محاضرة")
        XCTAssertEqual(UsualTimes.series("12 problems"), "# problems")
        XCTAssertEqual(UsualTimes.series("Homework"), "homework")
    }
}

@MainActor
final class NoteBoxTests: XCTestCase {
    private let box = "> [!mint]\n> **جملة ذهبية**\n>\n> | المصدر | الفعل |\n> | --- | --- |\n> | **الإخلاص** | أخلص |"

    func testDirectionIgnoresHiddenFormatting() {
        XCTAssertTrue(isRTL(#"«<mark data-tint="sky">الإخلاص</mark> في"#))
        XCTAssertTrue(isRTL("> [!tip] فكرة"))
        XCTAssertTrue(isRTL("</u>نص"))
        XCTAssertFalse(isRTL(#"<mark data-tint="sky">Work</mark> في"#))
        XCTAssertFalse(isRTL("a < b"))
        XCTAssertFalse(isRTL("[link] نص"))
        XCTAssertFalse(isRTL("<"))
        XCTAssertFalse(isRTL(""))
    }
    func testATableInABoxGetsItsOwnEditor() {
        XCTAssertEqual(NoteDoc.segments("Intro\n\n\(box)\n\nAfter").map(\.kind), [.text, .box, .text])
        XCTAssertEqual(NoteDoc.segments("> [!tip] Idea\n> only words").map(\.kind), [.text])
        let b = NoteDoc.box(box)
        XCTAssertEqual(b.tag, "> [!mint]"); XCTAssertEqual(b.tint, "mint"); XCTAssertEqual(b.title, "")
        XCTAssertEqual(NoteDoc.segments(b.body).map(\.kind), [.text, .table, .text])
        XCTAssertEqual(NoteDoc.boxed(tag: b.tag, title: b.title, body: b.body), box, "nothing changes until something is edited")
    }
    func testBoxesKeepTitleAndQuotes() {
        let titled = "> [!warning]- Watch out\n> | a |\n> | - |"
        let b = NoteDoc.box(titled)
        XCTAssertEqual(b.title, "Watch out"); XCTAssertEqual(b.tint, "butter")
        XCTAssertEqual(NoteDoc.boxed(tag: b.tag, title: b.title, body: b.body), titled)
        let quote = "> | a |\n> | - |"
        let q = NoteDoc.box(quote)
        XCTAssertNil(q.tint)
        XCTAssertEqual(NoteDoc.boxed(tag: q.tag, title: q.title, body: q.body), quote)
    }
    func testHighlightsAreStrokesInFormattedNotes() {
        let source = #"«<mark data-tint="sky">الإخلاص</mark> في ==مساعدة=="#
        let ns = source as NSString
        let storage = NSTextStorage(string: source)
        let layout = DecoratingLayoutManager()
        storage.addLayoutManager(layout)
        let container = NSTextContainer(size: CGSize(width: 320, height: CGFloat.greatestFiniteMagnitude))
        container.lineFragmentPadding = 0
        layout.addTextContainer(container)
        MarkdownStyler.style(storage, palette: .init(theme: Theme()), formatted: true)
        for word in ["الإخلاص", "مساعدة"] {
            let at = ns.range(of: word).location
            XCTAssertNotNil(storage.attribute(.yexMark, at: at, effectiveRange: nil), word)
            XCTAssertNil(storage.attribute(.backgroundColor, at: at, effectiveRange: nil), word)
        }
        XCTAssertNil(storage.attribute(.yexMark, at: ns.range(of: "في").location, effectiveRange: nil))
        let style = storage.attribute(.paragraphStyle, at: 0, effectiveRange: nil) as? NSParagraphStyle
        XCTAssertEqual(style?.baseWritingDirection, .rightToLeft)

        // Draws, and leaves ink behind.
        layout.ensureLayout(for: container)
        let glyphs = layout.glyphRange(for: container)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let blank = UIGraphicsImageRenderer(size: CGSize(width: 320, height: 60), format: format).image { _ in }
        let drawn = UIGraphicsImageRenderer(size: CGSize(width: 320, height: 60), format: format).image { _ in layout.drawBackground(forGlyphRange: glyphs, at: .zero) }
        XCTAssertNotEqual(blank.pngData(), drawn.pngData())
    }
    func testStrokeStaysInsideItsBox() {
        let r = CGRect(x: 10, y: 20, width: 60, height: 20)
        for box in [r, CGRect(x: 0, y: 0, width: 4, height: 20)] {
            let path = MarkerStroke.path(box, em: 17)
            XCTAssertTrue(box.insetBy(dx: -0.01, dy: -0.01).contains(path.boundingBoxOfPath), "\(box)")
            XCTAssertTrue(path.contains(CGPoint(x: box.midX, y: box.midY)))
        }
    }
}
