import CryptoKit
import SwiftUI
import UIKit
import XCTest
@testable import YEX

/// LIMITS_NOTES / ARABIC_NOTES from src/lib/demo-seed.ts, plus every construct the desktop editor writes.
enum Fixtures {
    static let limits = """
    # Limits

    The limit describes what **f(x)** approaches as x gets close to a value — not what f(a) *is*.

    ## Key results
    - lim (sin x / x) = 1 as x → 0
    - lim (xⁿ − aⁿ)/(x − a) = n·aⁿ⁻¹ as x → a
    - Direct substitution first; if you get 0/0, factorise or use the identities above.

    ## Watch out
    > If substitution gives k/0 (k ≠ 0), the limit **does not exist**.

    - [x] Revise the factorisation tricks
    - [ ] Solve exercise 3 from the book
    - [ ] Ask about limits at infinity
    """
    static let arabic = """
    # الحال

    الحال: اسم نكرة منصوب يبيّن هيئة صاحبه وقت وقوع الفعل.

    ## أنواع الحال
    - **مفردة**: جاء الطالبُ مسرورًا.
    - **جملة**: جاء الطالبُ وهو يبتسم.
    - **شبه جملة**: رأيت الهلالَ بين السحاب.

    > ملاحظة: صاحب الحال يكون معرفة غالبًا.
    """
    static let rich = """
    # Iron ==oxides== and <mark data-tint="mint">colours</mark>

    Ferric oxide is <span data-color="rose">reddish-brown</span>, <u>not</u> black: $\\ce{Fe2O3}$ vs H<sub>2</sub>O and x<sup>2</sup>.

    > [!tip] Key idea
    > Colour tells you the **oxidation state**.

    > [!warning]- Folded warning
    > Don't confuse <mark data-tint="#ff8800">FeO</mark> and Fe3O4.

    <details open><summary>Why does it rust?</summary>

    Water and oxygen together.

    </details>

    $$
    \\lim_{x \\to 0} \\frac{\\sin(ax)}{x} = a
    $$

    | Oxide | Colour |
    | --- | --- |
    | FeO | Black |
    | Fe2O3 | Reddish-brown |

    - [ ] Learn the colours
    - [x] Revise the Haber process

    Unknown <blink>html</blink> stays as text.
    """
}

final class RichMarkdownTests: XCTestCase {
    private func plain(_ s: String) -> String { MDInline.plain(s) }
    private func blocksText(_ blocks: [MDBlock]) -> String { "\(blocks)" }

    func testHighlightsMarksAndHexTints() {
        let segs = MDInline.segments(##"a ==hl== b <mark data-tint="mint">m</mark> <mark data-tint="#ff8800">h</mark> <mark>d</mark>"##, theme: Theme())
        XCTAssertEqual(segs.map { String($0.text.characters) }.joined(), "a hl b m h d")
        XCTAssertEqual(segs.filter { $0.mark != nil }.count, 4)
        XCTAssertEqual(plain("x == y and a==b"), "x == y and a==b", "not highlights without a closing pair")
        XCTAssertTrue(MD.isHex("#A1b2C3"))
        XCTAssertFalse(MD.isHex("#abc"))
    }

    func testTextColorUnderlineSubSup() {
        let segs = MDInline.segments(#"<span data-color="rose">r</span> <u>u</u> H<sub>2</sub>O x<sup>2</sup> <span data-color="muted">m</span>"#, theme: Theme())
        XCTAssertEqual(segs.map { String($0.text.characters) }.joined(), "r u H2O x2 m")
        let joined = segs.reduce(AttributedString()) { $0 + $1.text }
        func run(_ s: String) -> AttributedString.Runs.Run? { joined.runs.first { String(joined[$0.range].characters) == s } }
        XCTAssertNotNil(run("r")?.foregroundColor)
        XCTAssertNotNil(run("u")?.underlineStyle)
        XCTAssertEqual(joined.runs.filter { ($0.baselineOffset ?? 0) < 0 }.count, 1)
        XCTAssertEqual(joined.runs.filter { ($0.baselineOffset ?? 0) > 0 }.count, 1)
    }

    func testRawHTMLRendersAsTextAndLinksAreSanitised() {
        XCTAssertEqual(plain("<b>x</b> <script>y</script> <img src=x>"), "<b>x</b> <script>y</script> <img src=x>")
        let segs = MDInline.segments("[a](javascript:alert(1)) [b](https://yex.app) [c](mailto:a@b.c)", theme: Theme())
        let links = segs.flatMap { s in s.text.runs.compactMap(\.link) }
        XCTAssertEqual(links.map(\.absoluteString), ["https://yex.app", "mailto:a@b.c"])
    }

    func testInlineMathAndCurrency() {
        XCTAssertEqual(plain("$x^2$ costs $5 and $6"), "x2 costs $5 and $6")
        XCTAssertEqual(plain("pay $5 apples$ now"), "pay $5 apples$ now", "desktop skips amount-like spans")
        XCTAssertEqual(MathText.plain(#"\frac{a}{b}"#), "a/b")
        XCTAssertEqual(MathText.render(#"\frac{1}{R_{eq}}"#), [.init(text: "1/R"), .init(text: "eq", shift: -1)])
        XCTAssertEqual(MathText.plain(#"\frac{a+b}{2}"#), "(a+b)/2")
        XCTAssertEqual(MDInline.plain(#"**<mark data-tint="mint">bold</mark>** and *==it==*"#), "bold and it")
        let lim = MathText.plain(#"\lim_{x \to 0} \frac{\sin(ax)}{x} = a"#)
        XCTAssertTrue(lim.contains("lim") && lim.contains("→") && lim.contains("sin"), lim)
        XCTAssertEqual(MathText.plain(#"\alpha + \beta \leq \sqrt{2}"#), "α + β ≤ √2")
        let ce = MathText.render(#"\ce{N2 + 3H2 <=>[Fe, 500^\circ C] 2NH3}"#)
        XCTAssertTrue(ce.map(\.text).joined().contains("⇌"))
        XCTAssertTrue(ce.contains { $0.shift == -1 && $0.text == "2" })
        XCTAssertTrue(ce.contains { $0.text.contains("°") })
        XCTAssertEqual(MathText.plain(#"\ce{Fe2O3}"#), "Fe2O3")
        XCTAssertEqual(MathText.render(#"\ce{Fe2O3}"#).filter { $0.shift == -1 }.map(\.text), ["2", "3"])
        XCTAssertFalse(MathText.plain(#"\unknowncmd{x} \badly{"#).isEmpty, "never drops content")
    }

    func testCalloutsSameLineTitleFoldMarkersAndAliases() {
        XCTAssertEqual(MDParser.parse("> [!tip] Key idea\n> Body"), [.callout("mint", [.paragraph("**Key idea**\nBody")])])
        XCTAssertEqual(MDParser.parse("> [!note]- Folded\n> x"), [.callout("sky", [.paragraph("**Folded**\nx")])])
        XCTAssertEqual(MDParser.parse("> [!WARNING]+\n> careful"), [.callout("butter", [.paragraph("careful")])])
        XCTAssertEqual(MDParser.parse("> [!custom-thing] T"), [.callout("sky", [.paragraph("**T**")])])
        XCTAssertEqual(MDParser.parse("> [!lilac]\n> - a\n> - b"), [.callout("lilac", [.bullet(0, "a"), .bullet(0, "b")])])
        XCTAssertEqual(MDParser.parse("> [!quote] **Bold title**"), [.callout("sand", [.paragraph("**Bold title**")])])
        XCTAssertEqual(MDParser.parse("> just a quote"), [.quote([.paragraph("just a quote")])])
        for (tag, tint) in ["info": "sky", "success": "mint", "important": "lilac", "faq": "peach", "attention": "butter", "bug": "rose", "cite": "sand"] {
            XCTAssertEqual(MD.normalizeTint(tag), tint)
        }
    }

    func testTogglesChecklistsMathAndCode() {
        XCTAssertEqual(MDParser.parse("<details open><summary>Title</summary>\n\nBody **b**\n\n</details>"),
                       [.toggle(true, "Title", [.paragraph("Body **b**")])])
        XCTAssertEqual(MDParser.parse("<details><summary>S</summary>x</details>"), [.toggle(false, "S", [.paragraph("x")])])
        XCTAssertEqual(MDParser.parse("<details><summary>Outer</summary>\n<details open><summary>Inner</summary>\ny\n</details>\n</details>"),
                       [.toggle(false, "Outer", [.toggle(true, "Inner", [.paragraph("y")])])])
        XCTAssertEqual(MDParser.parse("<details><summary>never closed"), [.paragraph("<details><summary>never closed")])
        XCTAssertEqual(MDParser.parse("- [ ] a\n- [x] b\n  - [X] nested"), [.task(0, false, "a"), .task(0, true, "b"), .task(1, true, "nested")])
        XCTAssertEqual(MDParser.parse("$$\n\\frac{1}{2}\n$$"), [.math("\\frac{1}{2}")])
        XCTAssertEqual(MDParser.parse("$$x^2$$"), [.math("x^2")])
        XCTAssertEqual(MDParser.parse("```\n# not a heading\n```"), [.code("# not a heading")])
    }

    func testRichFixtureParsesEveryConstruct() {
        let blocks = MDParser.parse(Fixtures.rich)
        let kinds = blocks.map { b -> String in
            switch b {
            case .heading: "h"; case .paragraph: "p"; case .callout: "callout"; case .toggle: "toggle"; case .math: "math"
            case .table: "table"; case .task: "task"; default: "other"
            }
        }
        XCTAssertEqual(kinds, ["h", "p", "callout", "callout", "toggle", "math", "table", "task", "task", "p"])
        XCTAssertFalse(blocksText(blocks).contains("[!"), "callout markers never render raw")
        if case .callout(let tint, let body) = blocks[3] { XCTAssertEqual(tint, "butter"); XCTAssertEqual(body.first, .paragraph("**Folded warning**\nDon't confuse <mark data-tint=\"#ff8800\">FeO</mark> and Fe3O4.")) }
        XCTAssertEqual(plain("Unknown <blink>html</blink> stays as text."), "Unknown <blink>html</blink> stays as text.")
        let limits = MDParser.parse(Fixtures.limits)
        XCTAssertEqual(limits.first, .heading(1, "Limits"))
        XCTAssertTrue(limits.contains(.task(0, true, "Revise the factorisation tricks")))
        XCTAssertTrue(limits.contains(.quote([.paragraph("If substitution gives k/0 (k ≠ 0), the limit **does not exist**.")])))
    }

    func testArabicBlocksReadRightToLeft() {
        let blocks = MDParser.parse(Fixtures.arabic)
        XCTAssertEqual(blocks.first, .heading(1, "الحال"))
        for b in blocks { XCTAssertTrue(isRTL(b.leadText), "\(b)") }
        XCTAssertTrue(isRTL(MDParser.parse("> [!tip] فكرة\n> نص").first!.leadText))
    }

    @MainActor func testRenderingEveryConstructDoesNotCrash() {
        let host = UIHostingController(rootView: ScrollView { MarkdownView(text: Fixtures.rich + "\n\n" + Fixtures.arabic) }
            .environment(try! AppModel(db: Database(directory: FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)))))
        host.view.frame = CGRect(x: 0, y: 0, width: 390, height: 2000)
        host.view.layoutIfNeeded()
        XCTAssertGreaterThan(host.view.intrinsicContentSize.height + 1, 0)
    }
}

@MainActor
final class RichEditorTests: XCTestCase {
    private let all = [Fixtures.limits, Fixtures.arabic, Fixtures.rich, "a\r\nb\twith  spaces  \n\n\n", "| t | x |\n|---|---|\n| 1 | 2 |"]

    func testStylingNeverChangesTheSourceBytes() {
        for source in all {
            let storage = NSTextStorage(string: source)
            MarkdownStyler.style(storage, palette: .init(theme: Theme()), active: NSRange(location: 0, length: 0))
            MarkdownStyler.style(storage, palette: .init(theme: Theme(dark: true)))
            XCTAssertEqual(Data(storage.string.utf8), Data(source.utf8))
        }
    }

    func testTextViewRoundTripIsLossless() {
        for source in all {
            let view = UITextView()
            view.text = source
            MarkdownStyler.style(view.textStorage, palette: .init(theme: Theme()))
            XCTAssertEqual(Data((view.text ?? "").utf8), Data(source.utf8))
        }
    }

    private func apply(_ s: String, _ c: MDEdit.Change) -> String { (s as NSString).replacingCharacters(in: c.range, with: c.text) }

    func testWrapAndUnwrap() {
        let s = "make this bold"
        let sel = NSRange(location: 10, length: 4)
        let c = MDEdit.wrap(s, sel, "**", "**")
        let wrapped = apply(s, c)
        XCTAssertEqual(wrapped, "make this **bold**")
        XCTAssertEqual((wrapped as NSString).substring(with: c.selection), "bold")
        XCTAssertEqual(apply(wrapped, MDEdit.wrap(wrapped, c.selection, "**", "**")), s)
        XCTAssertEqual(apply(s, MDEdit.highlight(s, sel, tint: "mint")), #"make this <mark data-tint="mint">bold</mark>"#)
        XCTAssertEqual(apply(s, MDEdit.highlight(s, sel, tint: "butter")), "make this ==bold==")
        XCTAssertEqual(apply(s, MDEdit.color(s, sel, "rose")), #"make this <span data-color="rose">bold</span>"#)
        let marked = apply(wrapped, MDEdit.highlight(wrapped, c.selection, tint: "mint"))
        XCTAssertEqual(marked, #"make this **<mark data-tint="mint">bold</mark>**"#)
        let empty = MDEdit.wrap("ab", NSRange(location: 1, length: 0), "<u>", "</u>")
        XCTAssertEqual(apply("ab", empty), "a<u></u>b")
        XCTAssertEqual(empty.selection, NSRange(location: 4, length: 0))
    }

    func testLinePrefixesHeadingsAndCallouts() {
        let s = "one\ntwo\nthree"
        let both = NSRange(location: 0, length: 7)
        let bulleted = apply(s, MDEdit.linePrefix(s, both, "- "))
        XCTAssertEqual(bulleted, "- one\n- two\nthree")
        XCTAssertEqual(apply(bulleted, MDEdit.linePrefix(bulleted, NSRange(location: 0, length: 9), "- ")), s)
        XCTAssertEqual(apply(bulleted, MDEdit.linePrefix(bulleted, NSRange(location: 0, length: 0), "- [ ] ")), "- [ ] one\n- two\nthree")
        var h = "Title"
        for expected in ["# Title", "## Title", "### Title", "Title"] {
            h = apply(h, MDEdit.heading(h, NSRange(location: h.utf16.count, length: 0)))
            XCTAssertEqual(h, expected)
        }
        XCTAssertEqual(apply("idea", MDEdit.callout("idea", NSRange(location: 0, length: 0), tag: "tip")), "> [!tip] idea")
        XCTAssertEqual(apply("> [!tip] idea", MDEdit.callout("> [!tip] idea", NSRange(location: 3, length: 0), tag: "warning")), "> [!warning] idea")
        XCTAssertEqual(MDParser.parse(apply("idea", MDEdit.callout("idea", NSRange(location: 0, length: 0), tag: "tip"))), [.callout("mint", [.paragraph("**idea**")])])
    }

    func testToggleInsertionParses() {
        let s = "Intro"
        let c = MDEdit.toggle(s, NSRange(location: 5, length: 0))
        let out = apply(s, c)
        XCTAssertEqual((out as NSString).substring(with: c.selection), "Toggle")
        XCTAssertEqual(MDParser.parse(out), [.paragraph("Intro"), .toggle(true, "Toggle", [.paragraph("Hidden content")])])
    }
}

final class FlashcardTests: XCTestCase {
    private var dirs: [URL] = []
    private func makeDB() throws -> Database {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        dirs.append(dir)
        return try Database(directory: dir)
    }
    override func tearDown() { dirs.forEach { try? FileManager.default.removeItem(at: $0) } }

    private func lesson(_ db: Database) throws -> (subject: Row, chapter: Row, lesson: Row) {
        let s = try db.save("subject", ["name": .text("Chemistry"), "icon": .text("flask")])
        let c = try db.save("chapter", ["name": .text("Transition elements"), "subject_id": .text(s.id)])
        let l = try db.save("lesson", ["name": .text("Iron"), "chapter_id": .text(c.id)])
        return (s, c, l)
    }

    func testDefaultsInheritanceAndValidation() throws {
        let db = try makeDB()
        let (s, c, l) = try lesson(db)
        let card = try db.save("flashcard", ["front": .text("Catalyst is {{Fe}}"), "format": .text("cloze"), "lesson_id": .text(l.id)])
        XCTAssertEqual(card["subject_id"], s.id)
        XCTAssertEqual(card["chapter_id"], c.id)
        XCTAssertEqual(card["status"], "new")
        XCTAssertEqual(card["next_review_at"], Dates.day())
        XCTAssertEqual(card.data.int("review_count"), 0)
        XCTAssertThrowsError(try db.save("flashcard", ["front": .text("Q"), "format": .text("mcq"), "choices": .array([.text("a"), .text("b")]), "correct_choice": .int(2)]))
        XCTAssertThrowsError(try db.save("flashcard", ["front": .text("Q"), "format": .text("essay")]))
        XCTAssertThrowsError(try db.save("flashcard", ["format": .text("basic")]))
        XCTAssertNoThrow(try db.save("flashcard", ["front": .text("Q"), "format": .text("mcq"), "choices": .array([.text("a"), .text("b")]), "correct_choice": .int(1)]))
    }

    func testReviewLadderMatchesDesktop() throws {
        let db = try makeDB()
        let today = Dates.parseDay("2026-12-20")!
        let id = try db.save("flashcard", ["front": .text("Q")]).id
        func review(_ g: String) throws -> Row { try db.review(id, grade: g, entity: "flashcard", today: today) }
        func after(_ days: Int) -> String { Dates.day(Dates.add(days, to: today)) }
        var r = try review("good")
        XCTAssertEqual([r.data.int("review_count")], [1]); XCTAssertEqual(r["next_review_at"], after(1)); XCTAssertEqual(r["status"], "learning")
        r = try review("hard")
        XCTAssertEqual(r.data.int("review_count"), 1); XCTAssertEqual(r["next_review_at"], after(3))
        r = try review("easy")
        XCTAssertEqual(r.data.int("review_count"), 3); XCTAssertEqual(r["next_review_at"], after(7)); XCTAssertEqual(r["status"], "learning")
        r = try review("good")
        XCTAssertEqual(r.data.int("review_count"), 4); XCTAssertEqual(r["next_review_at"], after(14)); XCTAssertEqual(r["status"], "mastered")
        r = try review("again")
        XCTAssertEqual(r.data.int("review_count"), 0); XCTAssertEqual(r["next_review_at"], after(1)); XCTAssertEqual(r["status"], "learning")
        XCTAssertFalse(r["last_reviewed_at"].isEmpty)
        XCTAssertThrowsError(try review("meh"))
        XCTAssertEqual(ReviewQueue.days(reviewCount: 9, grade: "easy"), 60)
        XCTAssertEqual(ReviewQueue.days(reviewCount: 4, grade: "hard"), 3)
        let m = try db.save("mistake", ["question": .text("Q")])
        XCTAssertEqual(try db.review(m.id, grade: "good")["status"], "reviewing", "mistakes keep their own status names")
    }

    func testCloze() {
        XCTAssertEqual(Cloze.parse("a {{ x }} b {{y}}"), [.text("a "), .blank(answer: "x", index: 0), .text(" b "), .blank(answer: "y", index: 1)])
        XCTAssertEqual(Cloze.blanks("الحال {{منصوب}} و {{معرفة}}"), ["منصوب", "معرفة"])
        XCTAssertTrue(Cloze.match("  fe2O3 ", "Fe2O3"))
        XCTAssertTrue(Cloze.match("iron   oxide", "Iron oxide"))
        XCTAssertTrue(Cloze.match("منصوب", "منصوب"))
        XCTAssertFalse(Cloze.match("", ""))
        XCTAssertFalse(Cloze.match("Fe", "Fe2O3"))
        // Forgiving scoring, same cases as desktop cloze.test.ts.
        let exp = "جَعَلَ، اتَّخَذَ"
        for typed in ["جعل و اتخذ", "جعل، اتخذ", "جعل,اتخذ", "جعل واتخذ", "اتخذ و جعل"] { XCTAssertEqual(Cloze.score(typed, exp), 1, typed) }
        XCTAssertEqual(Cloze.score("جعل", exp), 0.5)
        XCTAssertGreaterThan(Cloze.score("the mitochondria", "the mitochondria of the cell"), 0)
        XCTAssertEqual(Cloze.score("Fe, Cu", "Fe, Cu, Zn, Ni"), 0.5)
        for (typed, expected) in [("photosynthesys", "photosynthesis"), ("اسماء", "أسماء"), ("مدرسه", "مدرسة"), ("مستشفى", "مستشفي"), ("٣٫٥", "3.5")] {
            XCTAssertEqual(Cloze.score(typed, expected), 1, typed)
        }
        XCTAssertEqual(Cloze.score("Cu", "Fe"), 0)
        XCTAssertEqual(Cloze.score("", "Fe"), 0)
        XCTAssertEqual(Cloze.score("ظن", exp), 0)
        XCTAssertEqual(Cloze.score("3.6", "3.5"), 0)
        XCTAssertEqual(Cloze.previewMarkdown("is {{ Fe }}."), "is ==Fe==.")
        XCTAssertFalse(Cloze.promptMarkdown("is {{Fe}}.").contains("Fe}"))
        let theme = Theme()
        let number = MDInline.segments(Cloze.promptMarkdown("is {{Fe}}."), theme: theme).first { String($0.text.characters) == "1" }
        XCTAssertEqual(number?.text.foregroundColor, theme.tintInk("lilac"), "the blank's number uses the highlighter's ink")
        XCTAssertNotNil(number?.mark)
    }

    func testEmphasisAroundMath() {
        let card = "The rod acts like a **battery/emf source** with $emf = Blv$. Its own resistance is the **internal resistance** in series."
        XCTAssertEqual(MDInline.plain(card), "The rod acts like a battery/emf source with emf = Blv. Its own resistance is the internal resistance in series.")
        let segments = MDInline.segments(card, theme: Theme())
        let bold = segments.flatMap { s in s.text.runs.filter { $0.inlinePresentationIntent?.contains(.stronglyEmphasized) == true }.map { String(s.text[$0.range].characters) } }
        XCTAssertEqual(bold, ["battery/emf source", "internal resistance"])
        XCTAssertFalse(segments.contains { $0.text.runs.contains { $0.inlinePresentationIntent?.contains(.emphasized) == true } })
        XCTAssertEqual(MDInline.plain("**Slope $m$** and *then* $x$, **end**"), "Slope m and then x, end")
        XCTAssertEqual(MDInline.plain("***both*** then $x$ and **b**"), "both then x and b")
        XCTAssertEqual(MDInline.plain("v_max = 2 and v_min"), "v_max = 2 and v_min")
    }

    func testClozePhrasesAndEquations() {
        // Same cases as desktop cloze.test.ts.
        let both = "$X_L = X_C$, thus $Z = R$"
        let cases: [(String, String, Double)] = [
            ("impedance is minimum", "the impedance is minimum", 1), ("phase angle zero", "the phase angle is zero", 1),
            ("impedance is minimum", "the current is maximum", 0), ("Vrms", "$V_{rms}$", 1), ("1/2x", #"$\frac{1}{2x}$"#, 0),
            ("XL = XC", "$X_L = X_C$", 1), ("XC=XL", "$X_L = X_C$", 1), ("XL = R", "$X_L = X_C$", 0),
            ("XL = XC, thus Z = R", both, 1), ("Z=R and XC = XL", both, 1), ("XL = XC", both, 0.5), ("y = 2x", "$y = x + x$", 1),
            ("impedance Z is minimum", "the impedance $Z$ is minimum", 1), ("slope is x", "slope is $-x$", 0),
        ]
        for (typed, expected, score) in cases { XCTAssertEqual(Cloze.score(typed, expected), score, "\(typed) for \(expected)") }
    }

    func testClozeAnyOrder() {
        // Same cases as desktop cloze.test.ts.
        let exp = ["maximum current", "minimum impedance", "$X_L = X_C$", "in phase"]
        let typed = ["in phase", "maximum current", "minimum impedance", "X_L = X_C"]
        XCTAssertEqual(Cloze.order(typed, exp, anyOrder: false), [0, 1, 2, 3])
        XCTAssertEqual(Cloze.order(typed, exp, anyOrder: true), [3, 0, 1, 2])
        XCTAssertEqual(Cloze.order(["Zn", "", ""], ["Cu", "Fe", "Zn"], anyOrder: true), [2, 1, 0])
        XCTAssertEqual(Cloze.order(["Fe", "", "Fe"], ["Fe", "Cu", "Fe"], anyOrder: true), [0, 1, 2])
        func total(_ typed: [String], _ e: [String]) -> Double {
            Cloze.order(typed, e, anyOrder: true).enumerated().reduce(0) { $0 + Cloze.score(typed[$1.offset], e[$1.element]) }
        }
        XCTAssertEqual(total(typed, exp), 4)
        XCTAssertEqual(total(["Fe", "Fe", ""], ["Cu", "Fe", "Zn"]), 1, "a repeated answer counts once")
        XCTAssertEqual(total(["a, b", "a"], ["a, b", "a, c"]), 1.5)
        XCTAssertEqual(Cloze.previewMarkdown("{{a}} and {{b}}", order: [1, 0]), "==b== and ==a==")
    }

    func testClozeMathAnswers() {
        let half = #"$\frac{1}{2}\sin 2\theta$"#
        XCTAssertEqual(Cloze.blanks(#"$\sin\theta\cos\theta = $ {{$\frac{1}{2}\sin 2\theta$}}"#), [half])
        XCTAssertEqual(Cloze.previewMarkdown("Then $x = {{2}}$ cm"), "Then $x =$ ==$2$== cm")
        // Same cases as desktop mathAnswer.test.ts.
        let right = [("1/2 sin 2θ", half), ("0.5sin(2theta)", half), ("(sin 2θ)/2", half), ("csc²θ", #"$\csc^2\theta$"#), ("1/cosθ", #"$\frac{1}{\cos\theta}$"#),
                     ("c + tan x", #"$\tan x + c$"#), ("-cos(ax)/a + c", #"$-\frac{1}{a}\cos(ax) + c$"#), ("ln|sin x| + C", #"$\ln|\sin x| + c$"#),
                     ("1/a ln|sec ax + tan ax| + c", #"$\frac{1}{a}\ln|\sec(ax) + \tan(ax)| + c$"#), ("√3/2", #"$\frac{\sqrt{3}}{2}$"#), ("H2O", #"$\ce{H2O}$"#)]
        for (typed, expected) in right { XCTAssertEqual(Cloze.score(typed, expected), 1, typed) }
        XCTAssertEqual(Cloze.score("1/2 cos 2θ", half), 0)
        XCTAssertEqual(Cloze.score("1/a cos(ax) + c", #"$-\frac{1}{a}\cos(ax) + c$"#), 0)
        XCTAssertEqual(Cloze.score("tan x", #"$\tan x + c$"#), 0.5)
        XCTAssertEqual(Cloze.score("ln(sin x) + c", #"$\ln|\sin x| + c$"#), 0.5)
        XCTAssertEqual(Cloze.score("((", half), 0)
        XCTAssertEqual(MDInline.plain(#"$\alpha = $ x"#), "α = x", "a space before the closing dollar still renders")
        XCTAssertEqual(MDInline.plain(#"so $$\beta$$ here"#), "so β here")
        XCTAssertEqual(MDInline.plain("costs $5 and $6"), "costs $5 and $6")
    }

    func testQueueScopesAndTallies() throws {
        let db = try makeDB()
        let (s, _, l) = try lesson(db)
        let tomorrow = Dates.day(Dates.add(1))
        _ = try db.save("flashcard", ["front": .text("due"), "lesson_id": .text(l.id)])
        _ = try db.save("flashcard", ["front": .text("later"), "lesson_id": .text(l.id), "next_review_at": .text(tomorrow)])
        _ = try db.save("flashcard", ["front": .text("done"), "lesson_id": .text(l.id), "status": .text("mastered")])
        _ = try db.save("flashcard", ["front": .text("general")])
        _ = try db.save("mistake", ["question": .text("m due"), "lesson_id": .text(l.id), "next_review_at": .text(Dates.day())])
        let cards = try db.list("flashcard"), mistakes = try db.list("mistake")
        let today = Dates.day()
        let due = ReviewQueue.build(.due, cards: cards, mistakes: mistakes, today: today)
        XCTAssertEqual(due.map(\.entity), ["flashcard", "flashcard", "mistake"], "cards first, then mistakes")
        XCTAssertEqual(ReviewQueue.build(.lesson(l.id), cards: cards, mistakes: mistakes, today: today).count, 2, "a lesson reviews what is due, as every deck does")
        XCTAssertEqual(ReviewQueue.build(.lesson(l.id, all: true), cards: cards, mistakes: mistakes, today: today).count, 3)
        XCTAssertEqual(ReviewQueue.build(.lesson(l.id, all: true, source: .flashcards), cards: cards, mistakes: mistakes, today: today).count, 2)
        XCTAssertEqual(ReviewQueue.build(.subject(s.id, all: false), cards: cards, mistakes: mistakes, today: today).count, 2)
        XCTAssertEqual(ReviewQueue.build(.subject(s.id, all: true), cards: cards, mistakes: mistakes, today: today).count, 3)
        XCTAssertEqual(ReviewQueue.build(ReviewScope(source: .mistakes), cards: cards, mistakes: mistakes, today: today).count, 1)
        let t = ReviewHome.tally(cards: cards, mistakes: mistakes, today: today)
        XCTAssertEqual([t.total.cardsDue, t.total.cards, t.total.mistakesDue, t.total.mistakes], [2, 3, 1, 1])
        XCTAssertEqual(t.general.cards, 1)
        XCTAssertEqual(t.bySubject[s.id]?.due, 2)
        XCTAssertEqual(t.byLesson[l.id]?.cards, 2)
        // The Review page, the lesson page and the session count the same cards.
        let counts = DeckCounts((cards + mistakes).filter { $0["lesson_id"] == l.id }, today: today)
        XCTAssertEqual(counts, DeckCounts(due: 2, open: 3, mastered: 1))
        XCTAssertEqual(t.byLesson[l.id]?.counts(), counts)
        let holds: [(StudyStep, Int)] = [(.review, 2), (.all, 3), (.practice, 1)]
        for (step, n) in holds {
            XCTAssertEqual(ReviewQueue.build(ReviewScope.lesson(l.id).step(step), cards: cards, mistakes: mistakes, today: today).count, n)
            XCTAssertEqual(ReviewQueue.build(ReviewScope.multi(lessons: [l.id], chapters: []).step(step), cards: cards, mistakes: mistakes, today: today).count, n)
        }
    }

    func testFlashcardsSyncBetweenDevices() throws {
        let key = SymmetricKey(size: .bits256)
        let a = try makeDB(), b = try makeDB()
        let card = try a.save("flashcard", ["front": .text("KVL is energy"), "format": .text("tf"), "correct_bool": .bool(false)])
        let push = try a.pushBatch(key: key)
        try b.applyPage(push, cursor: push.count, key: key)
        let pulled = try b.raw("flashcard", id: card.id)
        XCTAssertEqual(pulled?.text("front"), "KVL is energy")
        XCTAssertEqual(pulled?.flag("correct_bool"), false)
    }

    func testBlockSpansCoverSourceLines() {
        let src = "# Title\n\nline one\nline two\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n> [!tip] Idea\n> body\n\n$$\nx^2\n$$\n- item"
        let lines = src.components(separatedBy: "\n")
        let spans = MDParser.spans(lines, in: 0..<lines.count)
        XCTAssertEqual(spans.map(\.lines), [0..<1, 2..<4, 5..<8, 9..<11, 12..<15, 15..<16])
        XCTAssertEqual(MDParser.spans(lines, in: 5..<lines.count).first?.lines, 5..<8)
        XCTAssertEqual(MDParser.parse(src).count, spans.count)
    }

    // MARK: - v1.5.0 (desktop v0.4.0 parity)

    func testBumpLastNumberASCIIAndArabicIndic() {
        XCTAssertEqual(Database.bumpLastNumber("Lecture 53"), "Lecture 54")
        XCTAssertEqual(Database.bumpLastNumber("Lecture 53 — limits"), "Lecture 54 — limits")
        XCTAssertEqual(Database.bumpLastNumber("Ep 09"), "Ep 10")
        XCTAssertEqual(Database.bumpLastNumber("Ep 008"), "Ep 009")
        XCTAssertEqual(Database.bumpLastNumber("99"), "100")
        XCTAssertEqual(Database.bumpLastNumber("Ch 2 Lecture 53"), "Ch 2 Lecture 54")
        XCTAssertEqual(Database.bumpLastNumber("محاضرة ٥٣"), "محاضرة ٥٤")
        XCTAssertEqual(Database.bumpLastNumber("درس ٠٩"), "درس ١٠")
        XCTAssertEqual(Database.bumpLastNumber("درس ٠٠٨"), "درس ٠٠٩")
        XCTAssertEqual(Database.bumpLastNumber("٩٩"), "١٠٠")
        XCTAssertEqual(Database.bumpLastNumber("Review notes"), "Review notes")
        XCTAssertEqual(Database.bumpLastNumber(""), "")
    }

    func testRepeatingTaskIncrementHook() throws {
        let db = try makeDB()
        let day = Dates.parseDay("2026-12-20")!
        let t1 = try db.save("task", ["title": .text("Lecture 53"), "due_date": .text("2026-12-20"), "repeat": .text("daily"), "increment": .bool(true)], today: day)
        _ = try db.save("task", id: t1.id, ["done": .bool(true)], today: day)
        let tasks = try db.list("task")
        let next = tasks.first { $0.id != t1.id }
        XCTAssertEqual(next?["title"], "Lecture 54")
        XCTAssertEqual(next?.data.flag("increment"), true)
        XCTAssertEqual(next?["due_date"], "2026-12-21")

        // When increment is false, title stays identical.
        let t2 = try db.save("task", ["title": .text("Drill 10"), "due_date": .text("2026-12-20"), "repeat": .text("daily"), "increment": .bool(false)], today: day)
        _ = try db.save("task", id: t2.id, ["done": .bool(true)], today: day)
        let next2 = try db.list("task").first { $0["title"] == "Drill 10" && $0.id != t2.id }
        XCTAssertNotNil(next2)
        XCTAssertEqual(next2?.data.flag("increment"), false)
    }

    func testReviewPresetsSyncRoundTrip() throws {
        let key = SymmetricKey(size: .bits256)
        let a = try makeDB(), b = try makeDB()
        let presets = [
            ReviewPreset(id: "p1", name: "Organic Ch.1-2", lessons: ["l1", "l2"], chapters: ["c1"], source: nil),
            ReviewPreset(id: "p2", name: "Physics mistakes", lessons: [], chapters: ["c2"], source: .mistakes),
        ]
        try a.setSetting(ReviewPreset.settingKey, ReviewPreset.encode(presets))
        let push = try a.pushBatch(key: key)
        try b.applyPage(push, cursor: push.count, key: key)
        let decoded = ReviewPreset.decode(from: try b.setting(ReviewPreset.settingKey))
        XCTAssertEqual(decoded, presets)
    }

    func testMultiDeckReviewQueueAndShuffleAndForecast() throws {
        let db = try makeDB()
        let today = "2026-12-20"
        let todayDate = Dates.parseDay(today)!
        let s = try db.save("subject", ["name": .text("Physics")])
        let c1 = try db.save("chapter", ["name": .text("Ch 1"), "subject_id": .text(s.id)])
        let c2 = try db.save("chapter", ["name": .text("Ch 2"), "subject_id": .text(s.id)])
        let l1 = try db.save("lesson", ["name": .text("L1"), "chapter_id": .text(c1.id)])
        let l2 = try db.save("lesson", ["name": .text("L2"), "chapter_id": .text(c2.id)])

        let fc1 = try db.save("flashcard", ["front": .text("Due L1"), "lesson_id": .text(l1.id), "next_review_at": .text("2026-12-19")])
        let fc2 = try db.save("flashcard", ["front": .text("Future L1"), "lesson_id": .text(l1.id), "next_review_at": .text("2026-12-22")])
        let fc3 = try db.save("flashcard", ["front": .text("Chapter-only C1"), "chapter_id": .text(c1.id), "subject_id": .text(s.id), "next_review_at": .text("2026-12-20")])
        let m1 = try db.save("mistake", ["question": .text("Due L2"), "lesson_id": .text(l2.id), "next_review_at": .text("2026-12-20"), "last_reviewed_at": .text("2026-12-20T10:00:00Z")])

        let cards = try db.list("flashcard"), mistakes = try db.list("mistake")
        // Multi-deck: whole chapter c1 + lesson l2, due only -> fc1, fc3, m1 (not future fc2).
        let multiDue = ReviewQueue.build(.multi(lessons: [l2.id], chapters: [c1.id], all: false), cards: cards, mistakes: mistakes, today: today)
        XCTAssertEqual(Set(multiDue.map(\.id)), Set([fc1.id, fc3.id, m1.id]))
        // Study all includes future fc2.
        let multiAll = ReviewQueue.build(.multi(lessons: [l2.id], chapters: [c1.id], all: true), cards: cards, mistakes: mistakes, today: today)
        XCTAssertEqual(Set(multiAll.map(\.id)), Set([fc1.id, fc2.id, fc3.id, m1.id]))
        // Source filter works with multi-deck.
        let cardsOnly = ReviewQueue.build(.multi(lessons: [l2.id], chapters: [c1.id], all: true, source: .flashcards), cards: cards, mistakes: mistakes, today: today)
        XCTAssertEqual(cardsOnly.count, 3)

        // Fisher–Yates shuffle preserves exact multiset.
        let shuffled = ReviewQueue.shuffle(multiAll)
        XCTAssertEqual(Set(shuffled), Set(multiAll))
        XCTAssertEqual(shuffled.count, multiAll.count)

        // Tallies: chapter, chapterOnly, reviewedToday, 7-day forecast.
        let t = ReviewHome.tally(cards: cards, mistakes: mistakes, today: today, todayDate: todayDate)
        XCTAssertEqual(t.byChapter[c1.id]?.cards, 3)
        XCTAssertEqual(t.byChapter[c1.id]?.cardsDue, 2)
        XCTAssertEqual(t.chapterOnly[c1.id]?.cards, 1)
        XCTAssertEqual(t.reviewedToday, 1)
        XCTAssertEqual(t.forecast.count, 7)
        XCTAssertEqual(t.forecast[0].count, 3) // due today
        XCTAssertEqual(t.forecast[2].count, 1) // 2026-12-22
    }
}

@MainActor
final class NoteDocTests: XCTestCase {
    private let src = "# Title\n\nPara **bold**\n- item\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n$$\nx^2\n$$\n\nAfter"

    func testSegmentsGroupTextAndIsolateSpecialBlocks() {
        let segs = NoteDoc.segments(src)
        XCTAssertEqual(segs.map(\.kind), [.text, .table, .math, .text])
        XCTAssertEqual(NoteDoc.text(src, segs[0].lines), "# Title\n\nPara **bold**\n- item\n")
        XCTAssertEqual(NoteDoc.text(src, segs[3].lines), "After")
        XCTAssertEqual(NoteDoc.segments("| a |\n| - |\n| 1 |").last, .init(kind: .text, lines: 3..<3))
    }

    func testEditingOneSegmentKeepsEveryOtherByte() {
        let segs = NoteDoc.segments(src)
        let edited = NoteDoc.splice(src, segs[0].lines, "# Title\n\nPara **bold** more\n- item\n")
        XCTAssertEqual(edited, src.replacingOccurrences(of: "**bold**", with: "**bold** more"))
        XCTAssertEqual(NoteDoc.splice(src, segs[0].lines, NoteDoc.text(src, segs[0].lines)), src)
        XCTAssertEqual(NoteDoc.splice("| a |\n| - |", 2..<2, "New"), "| a |\n| - |\n\nNew")
        XCTAssertEqual(NoteDoc.splice("", 1..<1, "First"), "First")
    }

    func testTableCellEditRewritesOnlyThatRow() {
        let table = "| Factor   | Value |\n| -------- | ----- |\n| a \\| b | $x_1$ |\n| keep  |  me |"
        let out = NoteDoc.setCell(table, row: 1, column: 1, to: "y|z")
        let lines = out.components(separatedBy: "\n")
        XCTAssertEqual(lines[2], "| a \\| b | y\\|z |")
        XCTAssertEqual(MDParser.cells(lines[2]), ["a | b", "y|z"])
        XCTAssertEqual(Array(lines[0...1]) + [lines[3]], ["| Factor   | Value |", "| -------- | ----- |", "| keep  |  me |"])
        XCTAssertEqual(NoteDoc.setCell(table, row: 0, column: 0, to: "Factor"), table)
    }

    func testToggleMathAndCodeRoundTrip() {
        let toggle = "<details open>\n<summary>Why?</summary>\n\nBody **b**\n</details>"
        let p = MDParser.detailsParts(toggle)
        XCTAssertEqual(p?.open, true); XCTAssertEqual(p?.summary, "Why?"); XCTAssertEqual(p?.body, "Body **b**")
        XCTAssertEqual(NoteDoc.details(open: true, summary: "Why?", body: "Body **b**"), toggle)
        XCTAssertEqual(NoteDoc.latex("$$\n\\frac{1}{R}\n$$"), "\\frac{1}{R}")
        let c = NoteDoc.code("```swift\nlet a = 1\n```")
        XCTAssertEqual(c.open, "```swift"); XCTAssertEqual(c.body, "let a = 1"); XCTAssertEqual(c.close, "```")
    }

    func testFormattedStylingHidesSyntaxButKeepsBytes() {
        let source = "## Head\n- [ ] task **b** $x^2$\n> [!tip] Idea\n> body ==hi=="
        let storage = NSTextStorage(string: source)
        MarkdownStyler.style(storage, palette: .init(theme: Theme()), formatted: true)
        XCTAssertEqual(storage.string, source)
        let ns = source as NSString
        for marker in ["## ", "- [ ] ", "**", "> [!tip] ", "=="] {
            let r = ns.range(of: marker)
            XCTAssertNotNil(storage.attribute(.yexHidden, at: r.location, effectiveRange: nil), marker)
        }
        XCTAssertNotNil(storage.attribute(.yexMath, at: ns.range(of: "$x^2$").location, effectiveRange: nil))
        XCTAssertNil(storage.attribute(.yexHidden, at: ns.range(of: "task").location, effectiveRange: nil))
        XCTAssertNotNil(storage.attribute(.yexCallout, at: ns.range(of: "body").location, effectiveRange: nil))
    }

    func testInlineMathNeverSplitsOrOverflowsLine() {
        let note = """
        ## Rule 1: Power rule

        > [!note] **Rule:** $\\int x^n\\,dx = \\frac{x^{n+1}}{n+1} + c$, for $n \\ne -1$.

        **Trap:** $n=-1$ breaks the rule because the denominator becomes zero. In that case, $\\int x^{-1}\\,dx = \\ln|x| + c$. Always add $+c$ for an indefinite integral.

        **Why:** write $k = kx^0$, then Rule 1 gives $\\frac{kx^1}{1} + c = kx + c$. Differentiating $kx + c$ returns $k$.

        - **After integrating without limits:** $\\int f(x)\\,dx = F(x) + c$. The $dx$ is used up.

        ## Taking $x^2$ outside a square root: the $\\pm$ sign

        > [!danger] **Key rule:** $\\sqrt{x^2}=|x|$, not $x$. When $x^2$ comes outside a square root and is divided by $x$, the factor is $\\frac{|x|}{x}$.

        The real domain is $1-3x \\ge 0$ and $x \\ne 0$, so $x \\le \\frac{1}{3}$ and $x \\ne 0$.

        > [!tip] **Rule:** For $a \\ne 0$, $\\int \\sin(ax)\\,dx = -\\frac{\\cos(ax)}{a} + c$.

        **Why:** differentiating $-\\frac{\\cos(ax)}{a} + c$ gives $\\frac{a\\sin(ax)}{a} = \\sin(ax)$.
        """
        let width: CGFloat = 354
        let storage = NSTextStorage(string: note)
        let layout = DecoratingLayoutManager()
        storage.addLayoutManager(layout)
        let container = NSTextContainer(size: CGSize(width: width, height: .greatestFiniteMagnitude))
        container.lineFragmentPadding = 0
        layout.addTextContainer(container)
        MarkdownStyler.style(storage, palette: .init(theme: Theme()), formatted: true, maxWidth: width)
        layout.ensureLayout(for: container)

        let full = NSRange(location: 0, length: storage.length)
        storage.enumerateAttribute(.yexDecoration, in: full) { value, range, _ in
            guard let deco = value as? Decoration else { return }
            let glyph = layout.glyphIndexForCharacter(at: range.location)
            let frag = layout.lineFragmentRect(forGlyphAt: glyph, effectiveRange: nil)
            let pos = layout.location(forGlyphAt: glyph)
            XCTAssertLessThanOrEqual(frag.minX + pos.x + deco.width, width + 1, "decoration overflows right edge at \(range.location)")
        }

        // Verify sqrt preserves superscripts
        let pieces = MathText.render(#"\sqrt{x^2-3x^3}"#)
        XCTAssertTrue(pieces.contains { $0.text == "2" && $0.shift == 1 }, "sqrt must keep superscript 2: \(pieces)")
        XCTAssertTrue(pieces.contains { $0.text == "3" && $0.shift == 1 }, "sqrt must keep superscript 3: \(pieces)")

        if let dir = ProcessInfo.processInfo.environment["YEX_NOTE_SHOT"] {
            let tv = UITextView(frame: CGRect(x: 0, y: 0, width: width, height: 2000), textContainer: container)
            tv.backgroundColor = UIColor(Theme().canvas)
            tv.textContainerInset = UIEdgeInsets(top: 12, left: 0, bottom: 12, right: 0)
            let h = ceil(tv.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude)).height)
            tv.frame = CGRect(x: 0, y: 0, width: width + 36, height: h)
            tv.textContainerInset = UIEdgeInsets(top: 12, left: 18, bottom: 12, right: 18)
            tv.layoutIfNeeded()
            let img = UIGraphicsImageRenderer(size: tv.bounds.size).image { ctx in tv.layer.render(in: ctx.cgContext) }
            try? img.pngData()?.write(to: URL(fileURLWithPath: dir).appendingPathComponent("integration-note.png"))
        }
    }

    func testArabicParagraphsAlignRight() {
        let note = """
        الاختصاص بيُعرب مفعول به لفعل محذوف (محاضرة ١٢) لكن الدرس نفسه لسه.

        ## محاضرة ١٤

        - محتوى المحاضرة: المفعول به + الفعل اللازم والمتعدي.
        - «الفعل اللازم والمتعدي» مش درس مستقل في قائمة الدروس؛ اتسجل هنا كأقرب درس.

        ## قاعدة من محاضرة ١٤: الفعل اللازم والمتعدي

        - **فعل بمعنى «يجب» ← فعل لازم** (لا ينصب مفعولاً به)؛ زي: وجب، لزم، حقّ، تعيّن.
        """
        let width: CGFloat = 354
        let storage = NSTextStorage(string: note)
        let layout = DecoratingLayoutManager()
        storage.addLayoutManager(layout)
        let container = NSTextContainer(size: CGSize(width: width, height: .greatestFiniteMagnitude))
        container.lineFragmentPadding = 0
        layout.addTextContainer(container)
        MarkdownStyler.style(storage, palette: .init(theme: Theme()), formatted: true, maxWidth: width)
        layout.ensureLayout(for: container)

        let ns = note as NSString
        for sample in ["الاختصاص", "محاضرة ١٤", "محتوى المحاضرة", "قاعدة من محاضرة"] {
            let loc = ns.range(of: sample).location
            let ps = storage.attribute(.paragraphStyle, at: loc, effectiveRange: nil) as? NSParagraphStyle
            XCTAssertEqual(ps?.baseWritingDirection, .rightToLeft, sample)
            XCTAssertEqual(ps?.alignment, .right, sample)
        }

        if let dir = ProcessInfo.processInfo.environment["YEX_NOTE_SHOT"] {
            let tv = UITextView(frame: CGRect(x: 0, y: 0, width: width, height: 2000), textContainer: container)
            tv.backgroundColor = UIColor(Theme().canvas)
            let h = ceil(tv.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude)).height) + 24
            tv.frame = CGRect(x: 0, y: 0, width: width + 36, height: h)
            tv.textContainerInset = UIEdgeInsets(top: 12, left: 18, bottom: 12, right: 18)
            tv.layoutIfNeeded()
            let img = UIGraphicsImageRenderer(size: tv.bounds.size).image { ctx in tv.layer.render(in: ctx.cgContext) }
            try? img.pngData()?.write(to: URL(fileURLWithPath: dir).appendingPathComponent("arabic-note.png"))
        }
    }
}
