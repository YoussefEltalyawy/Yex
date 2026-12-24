import SwiftUI

/// The desktop Markdown dialect (src/ui/Markdown.tsx, src/ui/editor/dir.ts, src/ui/editor/math.ts).
enum MD {
    static let tintKeys = ["sky", "mint", "butter", "peach", "lilac", "rose", "sand", "teal"]
    static let textColors = ["default", "muted", "sky", "mint", "butter", "peach", "lilac", "rose", "teal"]
    static let highlightColors = ["butter", "mint", "sky", "peach", "lilac", "rose"]
    static let calloutTags: [String: String] = [
        "note": "sky", "info": "sky", "abstract": "sky", "summary": "sky", "tldr": "sky", "todo": "sky",
        "tip": "mint", "hint": "mint", "success": "mint", "check": "mint", "done": "mint",
        "example": "lilac", "important": "lilac",
        "question": "peach", "help": "peach", "faq": "peach",
        "warning": "butter", "warn": "butter", "attention": "butter", "highlight": "butter",
        "caution": "rose", "danger": "rose", "error": "rose", "bug": "rose", "failure": "rose", "fail": "rose",
        "quote": "sand", "cite": "sand",
    ]
    /// Callout tag (tint key, GFM alert or Obsidian type) → tint; unknown tags fall back to sky.
    static func normalizeTint(_ raw: String?) -> String {
        guard let k = raw?.lowercased(), !k.isEmpty else { return "sky" }
        return tintKeys.contains(k) ? k : calloutTags[k] ?? "sky"
    }
    static func isHex(_ s: String) -> Bool { s.wholeMatch(of: #/#[0-9a-fA-F]{6}/#) != nil }
    static func hex(_ s: String) -> Color? {
        guard isHex(s), let v = UInt32(s.dropFirst(), radix: 16) else { return nil }
        return Color(hex: v)
    }
    /// Highlighter strength per tint, mirroring `--mark-k` in index.css.
    static func markStrength(_ tint: String, dark: Bool) -> Double {
        let k: Double = ([String: Double](uniqueKeysWithValues: [("butter", 1), ("mint", 0.62), ("sky", 0.55), ("peach", 0.66), ("lilac", 0.55), ("rose", 0.55), ("teal", 0.55), ("sand", 0.6)]))[tint] ?? 0.6
        return dark ? (tint == "butter" ? 0.8 : 0.72) : k
    }
}

/// Parsed Markdown block. Unknown HTML stays in paragraphs and renders as text.
indirect enum MDBlock: Hashable {
    case heading(Int, String)
    case paragraph(String)
    case bullet(Int, String)
    case numbered(Int, String, String)
    case task(Int, Bool, String)
    case quote([MDBlock])
    case callout(String, [MDBlock])
    case toggle(Bool, String, [MDBlock])
    case math(String)
    case code(String)
    case image(String)
    case rule
    case table([[String]])

    /// First text in the block, used to pick its reading direction.
    var leadText: String {
        switch self {
        case .heading(_, let s), .paragraph(let s), .bullet(_, let s), .numbered(_, _, let s), .task(_, _, let s): s
        case .quote(let b), .callout(_, let b): b.first?.leadText ?? ""
        case .toggle(_, let s, let b): s.isEmpty ? b.first?.leadText ?? "" : s
        case .table(let rows): rows.first?.first ?? ""
        default: ""
        }
    }
}

enum MDParser {
    /// GFM table row: `| a | b |` → ["a", "b"]; escaped `\|` stays in the cell.
    static func cells(_ line: String) -> [String] {
        var body = Substring(line)
        if body.hasPrefix("|") { body = body.dropFirst() }
        if body.hasSuffix("|") && !body.hasSuffix("\\|") { body = body.dropLast() }
        var out: [String] = [], cell = "", escaped = false
        for ch in body {
            if escaped { cell.append(ch == "|" ? "|" : "\\\(ch)"); escaped = false }
            else if ch == "\\" { escaped = true }
            else if ch == "|" { out.append(cell.trimmingCharacters(in: .whitespaces)); cell = "" }
            else { cell.append(ch) }
        }
        if escaped { cell.append("\\") }
        out.append(cell.trimmingCharacters(in: .whitespaces))
        return out
    }
    static func isDelimiter(_ line: String) -> Bool {
        let c = cells(line)
        return line.contains("-") && !c.isEmpty && c.allSatisfy { $0.wholeMatch(of: /:?-+:?/) != nil }
    }
    private static func depth(_ line: String) -> Int {
        var n = 0
        for ch in line { if ch == " " { n += 1 } else if ch == "\t" { n += 2 } else { break } }
        return min(n / 2, 6)
    }

    static func parse(_ text: String) -> [MDBlock] {
        parse(lines: text.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n"))
    }

    static func parse(lines: [String]) -> [MDBlock] { spans(lines: lines).map(\.block) }

    struct Span { var block: MDBlock; var lines: Range<Int> }

    /// Top-level blocks of `lines[range]` with the source line range each one came from (blank lines belong to none).
    static func spans(_ lines: [String], in range: Range<Int>) -> [Span] {
        let r = range.clamped(to: 0..<lines.count)
        return spans(lines: Array(lines[r])).map { Span(block: $0.block, lines: ($0.lines.lowerBound + r.lowerBound)..<($0.lines.upperBound + r.lowerBound)) }
    }

    static func spans(lines: [String]) -> [Span] {
        var out: [Span] = []
        var paragraph: [String] = []
        var pStart = 0
        func flush() {
            if !paragraph.isEmpty { out.append(Span(block: .paragraph(paragraph.joined(separator: "\n")), lines: pStart..<(pStart + paragraph.count))); paragraph = [] }
        }
        var i = 0
        while i < lines.count {
            let start = i
            func emit(_ b: MDBlock) { out.append(Span(block: b, lines: start..<min(i, lines.count))) }
            let raw = lines[i]
            let line = raw.trimmingCharacters(in: .whitespaces)
            i += 1
            if line.hasPrefix("```") {
                flush()
                var body: [String] = []
                while i < lines.count, !lines[i].trimmingCharacters(in: .whitespaces).hasPrefix("```") { body.append(lines[i]); i += 1 }
                i += 1
                emit(.code(body.joined(separator: "\n")))
                continue
            }
            if line.hasPrefix("$$") {
                if line.count > 4, line.hasSuffix("$$") {
                    flush(); emit(.math(String(line.dropFirst(2).dropLast(2)).trimmingCharacters(in: .whitespaces))); continue
                }
                if line == "$$", let end = lines[i...].firstIndex(where: { $0.trimmingCharacters(in: .whitespaces) == "$$" }) {
                    flush()
                    let latex = lines[i..<end].joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
                    i = end + 1
                    emit(.math(latex))
                    continue
                }
            }
            if let m = line.prefixMatch(of: /(?i)<details(\s+open)?\s*>/), let (toggle, next) = details(lines, from: i - 1, open: m.1 != nil) {
                flush(); i = next; emit(toggle); continue
            }
            if line.contains("|"), i < lines.count, isDelimiter(lines[i].trimmingCharacters(in: .whitespaces)), cells(lines[i]).count == cells(line).count {
                flush()
                let width = cells(line).count
                var rows = [cells(line)]
                i += 1
                while i < lines.count, case let l = lines[i].trimmingCharacters(in: .whitespaces), !l.isEmpty, l.contains("|") {
                    let r = cells(l)
                    rows.append(Array((r + Array(repeating: "", count: width)).prefix(width)))
                    i += 1
                }
                emit(.table(rows))
                continue
            }
            if line.isEmpty { flush(); continue }
            if line.hasPrefix(">") {
                flush()
                var quoted = [line]
                while i < lines.count, case let l = lines[i].trimmingCharacters(in: .whitespaces), l.hasPrefix(">") { quoted.append(l); i += 1 }
                emit(quote(quoted))
                continue
            }
            if let m = line.wholeMatch(of: /!\[[^\]]*\]\(([^)\s]+)\)/) { flush(); emit(.image(String(m.1))); continue }
            if let m = line.wholeMatch(of: #/(#{1,6})\s+(.+)/#) { flush(); emit(.heading(m.1.count, String(m.2))); continue }
            if let m = line.wholeMatch(of: #/[-*+]\s+\[([ xX])\]\s*(.*)/#) { flush(); emit(.task(depth(raw), m.1 != " ", String(m.2))); continue }
            if line == "---" || line == "***" || line == "___" { flush(); emit(.rule); continue }
            if let m = line.wholeMatch(of: /[-*+]\s+(.+)/) { flush(); emit(.bullet(depth(raw), String(m.1))); continue }
            if let m = line.wholeMatch(of: /(\d+)[.)]\s+(.+)/) { flush(); emit(.numbered(depth(raw), String(m.1), String(m.2))); continue }
            if paragraph.isEmpty { pStart = start }
            paragraph.append(line)
        }
        flush()
        return out
    }

    /// `> [!tag] Title` callouts (with Obsidian `-`/`+` fold markers) or plain block quotes.
    private static func quote(_ lines: [String]) -> MDBlock {
        let body = lines.map { $0.replacing(#/^>[ \t]?/#, with: "") }
        if let h = lines[0].wholeMatch(of: #/(?i)>[ \t]*\[!([a-z][\w-]*)\][+-]?[ \t]*(.*?)[ \t]*/#) {
            var title = String(h.2)
            if let b = title.wholeMatch(of: /\*\*(.*)\*\*/) { title = String(b.1) }
            let rest = Array(body.dropFirst())
            return .callout(MD.normalizeTint(String(h.1)), parse(lines: (title.isEmpty ? [] : ["**\(title)**"]) + rest))
        }
        return .quote(parse(lines: body))
    }

    /// `<details open><summary>Title</summary>…</details>`, possibly spanning lines and nesting.
    private static func details(_ lines: [String], from start: Int, open: Bool) -> (MDBlock, Int)? {
        var depth = 0, end = start
        var collected: [String] = []
        while end < lines.count {
            let l = lines[end]
            depth += l.matches(of: /(?i)<details[\s>]/).count - l.matches(of: /(?i)<\/details>/).count
            collected.append(l)
            end += 1
            if depth <= 0 { break }
        }
        guard depth <= 0 else { return nil }
        guard let parts = detailsParts(collected.joined(separator: "\n")) else { return nil }
        return (.toggle(open, parts.summary, parse(parts.body)), end)
    }

    /// `<details>` source → open flag, summary and the raw Markdown body.
    static func detailsParts(_ src: String) -> (open: Bool, summary: String, body: String)? {
        guard let head = src.prefixMatch(of: /(?i)\s*<details(\s+open)?\s*>\s*/),
              let tail = src.range(of: "</details>", options: [.caseInsensitive, .backwards]) else { return nil }
        guard src[tail.upperBound...].trimmingCharacters(in: .whitespaces).isEmpty, head.range.upperBound <= tail.lowerBound else { return nil }
        var inner = String(src[head.range.upperBound..<tail.lowerBound])
        var summary = ""
        if let s = inner.prefixMatch(of: /(?i)<summary>([\s\S]*?)<\/summary>/) {
            summary = s.1.trimmingCharacters(in: .whitespacesAndNewlines)
            inner = String(inner[s.range.upperBound...])
        }
        return (head.1 != nil, summary, inner.trimmingCharacters(in: .newlines))
    }
}

// MARK: - Inline

/// Highlighter run drawn by `HighlighterRenderer`.
struct MarkHighlight: TextAttribute { var color: Color }

/// Draws `==highlights==` as a soft highlighter stroke behind the text instead of a flat box.
struct HighlighterRenderer: TextRenderer {
    func draw(layout: Text.Layout, in ctx: inout GraphicsContext) {
        for line in layout {
            var current: (rect: CGRect, color: Color)?
            func paint() {
                guard let c = current else { return }
                let r = c.rect.insetBy(dx: -2.5, dy: 0)
                let h = r.height
                let stroke = CGRect(x: r.minX, y: r.minY + h * 0.18, width: r.width, height: h * 0.74)
                let shape = UnevenRoundedRectangle(topLeadingRadius: 5, bottomLeadingRadius: 2.5, bottomTrailingRadius: 5, topTrailingRadius: 2.5, style: .continuous)
                ctx.fill(shape.path(in: stroke), with: .linearGradient(
                    Gradient(stops: [.init(color: c.color.opacity(0.75), location: 0), .init(color: c.color, location: 0.04),
                                     .init(color: c.color.opacity(0.82), location: 0.5), .init(color: c.color, location: 0.96),
                                     .init(color: c.color.opacity(0.7), location: 1)]),
                    startPoint: CGPoint(x: stroke.minX, y: stroke.midY), endPoint: CGPoint(x: stroke.maxX, y: stroke.midY)))
                current = nil
            }
            for run in line {
                guard let mark = run[MarkHighlight.self] else { paint(); continue }
                let r = run.typographicBounds.rect
                if let c = current, c.color == mark.color, abs(c.rect.maxX - r.minX) < 1 || abs(r.maxX - c.rect.minX) < 1 {
                    current = (c.rect.union(r), c.color)
                } else { paint(); current = (r, mark.color) }
            }
            paint()
        }
        for line in layout { ctx.draw(line) }
    }
}

enum MDInline {
    struct Segment { var text: AttributedString; var mark: Color? }

    private static let highlight = #/==(?![\s=])([^\n]*?[^\s=])==(?!=)/#
    private static let markTag = #/(?i)<mark(?:\s+data-tint=["'](#[0-9a-f]{6}|[a-z]+)["'])?[^>]*>([\s\S]+?)<\/mark>/#
    private static let colorTag = #/(?i)<span\s+data-color=["'](#[0-9a-f]{6}|[a-z]+)["']>([\s\S]+?)<\/span>/#
    private static let simpleTag = /(?i)<(u|sub|sup|small)>([\s\S]+?)<\/(?:u|sub|sup|small)>/
    /// Bold/italic wrapping inline HTML, highlights or math, which the system Markdown parser would see split apart.
    private static let emphasis = #/(\*\*|__|\*(?!\*)|_(?!_))(?=\S)([^\n]*?\S)\1(?![*_])/#
    /// A space before the closing `$` is fine when the content is clearly math (`$\cos 2\theta = $`); mirrors desktop INLINE_MATH_RE.
    private static let math = #/\$(?!\$)(?!\s)([^$\n]*?(?:[^\s\\]|[\\^_=][^$\n]*?\s+))\$(?!\d)/#
    private static let inlineDisplayMath = #/\$\$([^$\n]+?)\$\$/#

    static func text(_ s: String, theme: Theme) -> Text {
        let segments = segments(s, theme: theme)
        var out = Text(verbatim: "")
        for seg in segments {
            var t = Text(seg.text)
            if let mark = seg.mark { t = t.customAttribute(MarkHighlight(color: mark)) }
            out = Text("\(out)\(t)")
        }
        return out
    }

    /// Plain-text projection (used for search, tests and accessibility).
    static func plain(_ s: String) -> String {
        String(segments(s, theme: Theme()).map { String($0.text.characters) }.joined())
    }

    static func segments(_ s: String, theme: Theme) -> [Segment] {
        var out: [Segment] = []
        var plain = ""
        func flush() {
            guard !plain.isEmpty else { return }
            out.append(Segment(text: markdown(plain), mark: nil))
            plain = ""
        }
        var i = s.startIndex
        while i < s.endIndex {
            let ch = s[i]
            if ch == "\\", s.index(after: i) < s.endIndex {
                plain.append(ch); plain.append(s[s.index(after: i)]); i = s.index(i, offsetBy: 2); continue
            }
            if ch == "`", let close = s[s.index(after: i)...].firstIndex(of: "`") {
                plain += s[i...close]; i = s.index(after: close); continue
            }
            let rest = s[i...]
            if ch == "*" || ch == "_" {
                // An underscore inside a word (`v_max`) is not emphasis.
                let inWord = ch == "_" && i > s.startIndex && (s[s.index(before: i)].isLetter || s[s.index(before: i)].isNumber)
                guard !inWord, let m = rest.prefixMatch(of: emphasis) else {
                    // Take the whole run, or its second star would open emphasis of its own.
                    let run = rest.prefix { $0 == ch }
                    plain += run
                    i = run.endIndex; continue
                }
                guard m.2.contains(where: { "<=$".contains($0) }) else {
                    // The system parser handles it; stepping over it whole keeps its closing stars from opening the next one.
                    plain += m.0
                    i = m.range.upperBound; continue
                }
                flush()
                var inner = segments(String(m.2), theme: theme)
                let intent: InlinePresentationIntent = m.1.count == 2 ? .stronglyEmphasized : .emphasized
                for k in inner.indices {
                    for run in inner[k].text.runs {
                        let current: InlinePresentationIntent = run.inlinePresentationIntent ?? []
                        inner[k].text[run.range].inlinePresentationIntent = current.union(intent)
                    }
                }
                out += inner
                i = m.range.upperBound; continue
            }
            if ch == "=", let m = rest.prefixMatch(of: highlight) {
                flush()
                out += styled(String(m.1), theme: theme, mark: markColor("butter", theme))
                i = m.range.upperBound; continue
            }
            if ch == "<" {
                if let m = rest.prefixMatch(of: markTag) {
                    flush()
                    out += styled(String(m.2), theme: theme, mark: markColor(m.1.map(String.init) ?? "butter", theme))
                    i = m.range.upperBound; continue
                }
                if let m = rest.prefixMatch(of: colorTag) {
                    flush()
                    let key = String(m.1).lowercased()
                    let color: Color? = key == "muted" ? theme.ink.opacity(0.52) : MD.hex(key) ?? (MD.tintKeys.contains(key) ? theme.tintInk(key) : nil)
                    var inner = segments(String(m.2), theme: theme)
                    if let color { for k in inner.indices { inner[k].text.foregroundColor = color } }
                    out += inner
                    i = m.range.upperBound; continue
                }
                if let m = rest.prefixMatch(of: simpleTag), m.0.lowercased().hasSuffix("</\(m.1.lowercased())>") {
                    flush()
                    var inner = segments(String(m.2), theme: theme)
                    for k in inner.indices {
                        switch m.1.lowercased() {
                        case "u": inner[k].text.underlineStyle = Text.LineStyle.single
                        case "small": inner[k].text.baselineOffset = 2; inner[k].text.font = Font.footnote.weight(.semibold)
                        case "sub": inner[k].text.baselineOffset = -3; inner[k].text.font = .caption
                        default: inner[k].text.baselineOffset = 6; inner[k].text.font = .caption
                        }
                    }
                    out += inner
                    i = m.range.upperBound; continue
                }
            }
            if ch == "$", let m = rest.prefixMatch(of: inlineDisplayMath) {
                flush()
                out.append(Segment(text: MathText.attributed(String(m.1).trimmingCharacters(in: .whitespaces), theme: theme), mark: nil))
                i = m.range.upperBound; continue
            }
            if ch == "$", let m = rest.prefixMatch(of: math), String(m.1).wholeMatch(of: /(?i)\d+(?:[.,]\d+)?\s+[a-z]+\s*/) == nil {
                flush()
                out.append(Segment(text: MathText.attributed(String(m.1).trimmingCharacters(in: .whitespaces), theme: theme), mark: nil))
                i = m.range.upperBound; continue
            }
            plain.append(ch)
            i = s.index(after: i)
        }
        flush()
        return out
    }

    private static func styled(_ s: String, theme: Theme, mark: Color) -> [Segment] {
        segments(s, theme: theme).map { Segment(text: $0.text, mark: $0.mark ?? mark) }
    }
    static func markColor(_ key: String, _ theme: Theme) -> Color {
        if let hex = MD.hex(key) { return hex.opacity(theme.dark ? 0.34 : 0.4) }
        let tint = MD.tintKeys.contains(key.lowercased()) ? key.lowercased() : "butter"
        return theme.tint(tint).opacity((theme.dark ? 0.42 : 0.5) * MD.markStrength(tint, dark: theme.dark))
    }
    private static func markdown(_ s: String) -> AttributedString {
        let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
        var attributed = (try? AttributedString(markdown: s, options: options)) ?? AttributedString(s)
        for run in attributed.runs {
            if let link = run.link, !["https", "http", "mailto"].contains(link.scheme?.lowercased() ?? "") { attributed[run.range].link = nil }
        }
        return attributed
    }
}

// MARK: - Math

/// Lightweight LaTeX → Unicode for phones (no KaTeX): fractions, roots, scripts, Greek, operators and `\ce{}` chemistry.
/// Anything unknown is kept as readable text so content is never dropped.
enum MathText {
    struct Piece: Equatable { var text: String; var shift = 0 }

    static let symbols: [String: String] = [
        "alpha": "α", "beta": "β", "gamma": "γ", "delta": "δ", "epsilon": "ε", "varepsilon": "ε", "zeta": "ζ", "eta": "η", "theta": "θ",
        "vartheta": "ϑ", "iota": "ι", "kappa": "κ", "lambda": "λ", "mu": "μ", "nu": "ν", "xi": "ξ", "pi": "π", "rho": "ρ", "sigma": "σ",
        "tau": "τ", "upsilon": "υ", "phi": "φ", "varphi": "φ", "chi": "χ", "psi": "ψ", "omega": "ω",
        "Gamma": "Γ", "Delta": "Δ", "Theta": "Θ", "Lambda": "Λ", "Xi": "Ξ", "Pi": "Π", "Sigma": "Σ", "Phi": "Φ", "Psi": "Ψ", "Omega": "Ω",
        "to": "→", "rightarrow": "→", "leftarrow": "←", "Rightarrow": "⇒", "Leftarrow": "⇐", "leftrightarrow": "↔", "Leftrightarrow": "⇔",
        "implies": "⇒", "iff": "⇔", "rightleftharpoons": "⇌", "uparrow": "↑", "downarrow": "↓", "mapsto": "↦",
        "infty": "∞", "times": "×", "cdot": "·", "div": "÷", "pm": "±", "mp": "∓", "le": "≤", "leq": "≤", "ge": "≥", "geq": "≥",
        "ne": "≠", "neq": "≠", "approx": "≈", "sim": "∼", "simeq": "≃", "equiv": "≡", "propto": "∝", "circ": "∘", "degree": "°",
        "sum": "∑", "prod": "∏", "int": "∫", "oint": "∮", "partial": "∂", "nabla": "∇", "in": "∈", "notin": "∉", "subset": "⊂",
        "subseteq": "⊆", "cup": "∪", "cap": "∩", "emptyset": "∅", "forall": "∀", "exists": "∃", "neg": "¬", "land": "∧", "lor": "∨",
        "angle": "∠", "triangle": "△", "perp": "⊥", "parallel": "∥", "cdots": "⋯", "ldots": "…", "dots": "…", "prime": "′",
        "therefore": "∴", "because": "∵", "hbar": "ℏ", "ell": "ℓ", "quad": "  ", "qquad": "    ", "%": "%", "{": "{", "}": "}",
        "$": "$", "#": "#", "&": "&", "_": "_", ",": " ", ";": " ", ":": " ", "!": "", " ": " ", "\\": "\n", "lbrace": "{", "rbrace": "}",
        "langle": "⟨", "rangle": "⟩", "lvert": "|", "rvert": "|", "vert": "|", "mid": "|",
    ]
    static let operators: Set<String> = ["sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh",
                                         "log", "ln", "lg", "exp", "lim", "max", "min", "sup", "inf", "det", "gcd", "deg", "arg"]
    static let textual: Set<String> = ["text", "mathrm", "mathbf", "mathit", "mathsf", "mathtt", "operatorname", "textbf", "textit", "boldsymbol", "mathbb", "mathcal"]
    static let accents: [String: String] = ["overline": "\u{0305}", "bar": "\u{0304}", "vec": "\u{20D7}", "hat": "\u{0302}", "dot": "\u{0307}", "tilde": "\u{0303}", "overrightarrow": "\u{20D7}"]

    static func render(_ latex: String) -> [Piece] {
        var p = Parser(chars: Array(latex))
        return merge(p.sequence(stopAtBrace: false))
    }
    static func plain(_ latex: String) -> String { render(latex).map(\.text).joined() }

    static func attributed(_ latex: String, theme: Theme, size: CGFloat? = nil) -> AttributedString {
        var out = AttributedString()
        for piece in render(latex) {
            var a = AttributedString(piece.text)
            if let size { a.font = .system(size: piece.shift == 0 ? size : size * 0.7, design: .serif) }
            else if piece.shift != 0 { a.font = .system(.caption, design: .serif) }
            else { a.font = .system(.body, design: .serif) }
            if piece.shift != 0 { a.baselineOffset = piece.shift > 0 ? (size ?? 17) * 0.38 : -(size ?? 17) * 0.2 }
            out += a
        }
        return out
    }

    private static func merge(_ pieces: [Piece]) -> [Piece] {
        var out: [Piece] = []
        for p in pieces where !p.text.isEmpty {
            if let last = out.last, last.shift == p.shift { out[out.count - 1].text += p.text } else { out.append(p) }
        }
        return out
    }

    private struct Parser {
        var chars: [Character]
        var i = 0
        mutating func sequence(stopAtBrace: Bool) -> [Piece] {
            var out: [Piece] = []
            while i < chars.count {
                let c = chars[i]
                if c == "}" { if stopAtBrace { i += 1; return out }; i += 1; continue }
                if c == "^" || c == "_" {
                    i += 1
                    let arg = atom()
                    let text = arg.map(\.text).joined()
                    out.append(Piece(text: text == "∘" ? "°" : text, shift: text == "∘" ? 0 : (c == "^" ? 1 : -1)))
                    continue
                }
                if c.isWhitespace {
                    i += 1
                    if let last = out.last?.text.last, last != " " { out.append(Piece(text: " ")) }
                    continue
                }
                out += atom()
            }
            return out
        }
        mutating func group() -> String { atom().map(\.text).joined() }
        mutating func rawGroup() -> String {
            while i < chars.count, chars[i].isWhitespace { i += 1 }
            guard i < chars.count else { return "" }
            guard chars[i] == "{" else { let c = chars[i]; i += 1; return String(c) }
            var depth = 0, out = ""
            while i < chars.count {
                let c = chars[i]; i += 1
                if c == "{" { depth += 1; if depth == 1 { continue } }
                if c == "}" { depth -= 1; if depth == 0 { break } }
                out.append(c)
            }
            return out
        }
        mutating func atom() -> [Piece] {
            while i < chars.count, chars[i].isWhitespace { i += 1 }
            guard i < chars.count else { return [] }
            let c = chars[i]
            if c == "{" { i += 1; return sequence(stopAtBrace: true) }
            if c != "\\" { i += 1; return [Piece(text: String(c))] }
            i += 1
            guard i < chars.count else { return [Piece(text: "\\")] }
            var name = ""
            if chars[i].isLetter { while i < chars.count, chars[i].isLetter { name.append(chars[i]); i += 1 } }
            else { name = String(chars[i]); i += 1 }
            switch name {
            case "frac", "dfrac", "tfrac", "cfrac":
                let a = atom(), b = atom()
                func wrap(_ p: [Piece]) -> [Piece] {
                    let base = p.filter { $0.shift == 0 }
                    let simple = base.count <= 1 && base.allSatisfy { $0.text.count <= 1 || $0.text.allSatisfy { $0.isLetter || $0.isNumber } }
                    return simple ? p : [Piece(text: "(")] + p + [Piece(text: ")")]
                }
                return wrap(a) + [Piece(text: "/")] + wrap(b)
            case "sqrt":
                var index = ""
                if i < chars.count, chars[i] == "[" { i += 1; while i < chars.count, chars[i] != "]" { index.append(chars[i]); i += 1 }; i += 1 }
                let x = atom()
                let root = index == "3" ? "∛" : index == "4" ? "∜" : "√"
                let prefix = [Piece(text: (index.isEmpty || root != "√" ? "" : index) + root)]
                let plainLen = x.reduce(0) { $0 + $1.text.count }
                return plainLen > 1 ? prefix + [Piece(text: "(")] + x + [Piece(text: ")")] : prefix + x
            case "ce", "pu": return Chem.render(rawGroup())
            case "left", "right", "big", "Big", "bigg", "Bigg", "bigl", "bigr", "Bigl", "Bigr", "displaystyle", "textstyle", "limits", "nolimits":
                if ["left", "right"].contains(name), i < chars.count, chars[i] == "." { i += 1 }
                return []
            default:
                if MathText.textual.contains(name) { return [Piece(text: rawGroup())] }
                if let accent = MathText.accents[name] { return [Piece(text: group().map { "\($0)\(accent)" }.joined())] }
                if MathText.operators.contains(name) { return [Piece(text: name)] }
                if let s = MathText.symbols[name] { return [Piece(text: s)] }
                return [Piece(text: name)]
            }
        }
    }

    /// mhchem subset: arrows (with conditions), subscripted counts, superscript charges and degrees.
    enum Chem {
        static func render(_ src: String) -> [Piece] {
            var out: [Piece] = []
            let s = Array(src)
            var i = 0
            func emit(_ t: String, _ shift: Int = 0) { out.append(Piece(text: t, shift: shift)) }
            while i < s.count {
                let rest = String(s[i...])
                if let m = rest.prefixMatch(of: /(<=>|<->|->|<-|=)(?:\[([^\]]*)\])?(?:\[([^\]]*)\])?/), m.1 != "=" || m.2 != nil {
                    let arrow = ["<=>": "⇌", "<->": "↔", "->": "→", "<-": "←", "=": "="][String(m.1)] ?? "→"
                    emit(" \(arrow)")
                    let cond = [m.2, m.3].compactMap { $0.map { MathText.plain(String($0)) } }.filter { !$0.isEmpty }.joined(separator: ", ")
                    if !cond.isEmpty { emit(cond, 1) }
                    emit(" ")
                    i += m.0.count
                    continue
                }
                let c = s[i]
                if c == "^" {
                    i += 1
                    var t = ""
                    if i < s.count, s[i] == "{" {
                        i += 1; while i < s.count, s[i] != "}" { t.append(s[i]); i += 1 }; i += 1
                    } else if i < s.count, s[i] == "\\" {
                        var name = ""; i += 1; while i < s.count, s[i].isLetter { name.append(s[i]); i += 1 }
                        t = name == "circ" ? "°" : name
                    } else { while i < s.count, s[i].isNumber || s[i] == "+" || s[i] == "-" { t.append(s[i]); i += 1 } }
                    if t == "°" { emit("°") } else { emit(t, 1) }
                    continue
                }
                if c == "_" {
                    i += 1
                    var t = ""
                    if i < s.count, s[i] == "{" { i += 1; while i < s.count, s[i] != "}" { t.append(s[i]); i += 1 }; i += 1 }
                    else if i < s.count { t = String(s[i]); i += 1 }
                    emit(t, -1)
                    continue
                }
                if c == "\\" {
                    var name = ""; i += 1; while i < s.count, s[i].isLetter { name.append(s[i]); i += 1 }
                    emit(MathText.symbols[name] ?? name)
                    continue
                }
                if c.isNumber, i > 0, s[i - 1].isLetter || s[i - 1] == ")" || s[i - 1] == "]" || (out.last?.shift == -1 && s[i - 1].isNumber) {
                    emit(String(c), -1); i += 1; continue
                }
                if (c == "+" || c == "-"), i > 0, s[i - 1].isLetter || s[i - 1].isNumber, i + 1 == s.count || s[i + 1] == " " {
                    emit(c == "-" ? "−" : "+", 1); i += 1; continue
                }
                emit(String(c)); i += 1
            }
            return out
        }
    }
}

// MARK: - Views

/// Read-only renderer for the desktop Markdown dialect.
struct MarkdownView: View {
    @Environment(\.theme) private var theme
    var text: String
    var compact = false
    @State private var zoomed: URL?

    private final class Parsed { let blocks: [MDBlock]; init(_ b: [MDBlock]) { blocks = b } }
    private static let cache = NSCache<NSString, Parsed>()
    static func cachedBlocks(_ text: String) -> [MDBlock] {
        if let hit = cache.object(forKey: text as NSString) { return hit.blocks }
        let parsed = blocks(text)
        cache.setObject(Parsed(parsed), forKey: text as NSString)
        return parsed
    }
    static func blocks(_ text: String) -> [MDBlock] { MDParser.parse(text) }

    var body: some View {
        MDBlocksView(blocks: Self.cachedBlocks(text), spacing: compact ? 6 : 10, zoomed: $zoomed)
            .fullScreenCover(item: $zoomed) { url in ZoomImage(url: url) }
    }
}

struct MDBlocksView: View {
    var blocks: [MDBlock]
    var spacing: CGFloat = 10
    @Binding var zoomed: URL?
    var body: some View {
        VStack(alignment: .leading, spacing: spacing) {
            ForEach(Array(blocks.enumerated()), id: \.offset) { _, block in
                MDBlockView(block: block, zoomed: $zoomed)
            }
        }
    }
}

struct MDBlockView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.theme) private var theme
    var block: MDBlock
    @Binding var zoomed: URL?

    private func inline(_ s: String) -> some View {
        MDInline.text(s, theme: theme).textRenderer(HighlighterRenderer()).tint(theme.accent)
    }
    var body: some View {
        content
            .frame(maxWidth: .infinity, alignment: .leading)
            .textDirection(block.leadText)
    }
    @ViewBuilder private var content: some View {
        switch block {
        case .heading(let level, let s):
            inline(s).font(level == 1 ? .title2.weight(.bold) : level == 2 ? .title3.weight(.semibold) : .headline)
                .padding(.top, level <= 2 ? 4 : 0)
        case .paragraph(let s):
            inline(s)
        case .bullet(let depth, let s):
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(depth % 2 == 0 ? "•" : "◦").foregroundStyle(theme.muted)
                inline(s)
            }.padding(.leading, CGFloat(depth) * 18)
        case .numbered(let depth, let n, let s):
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text("\(n).").monospacedDigit().foregroundStyle(theme.muted)
                inline(s)
            }.padding(.leading, CGFloat(depth) * 18)
        case .task(let depth, let done, let s):
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Image(systemName: done ? "checkmark.square.fill" : "square")
                    .foregroundStyle(done ? theme.tintInk("mint") : theme.muted)
                    .accessibilityLabel(done ? "Done" : "Not done")
                inline(s).strikethrough(done, color: theme.muted).foregroundStyle(done ? theme.muted : theme.ink)
            }.padding(.leading, CGFloat(depth) * 18)
        case .quote(let blocks):
            HStack(alignment: .top, spacing: 10) {
                Capsule().fill(theme.accent.opacity(0.45)).frame(width: 3)
                MDBlocksView(blocks: blocks, spacing: 6, zoomed: $zoomed).foregroundStyle(theme.ink.opacity(0.82))
            }
            .fixedSize(horizontal: false, vertical: true)
        case .callout(let tint, let blocks):
            MDBlocksView(blocks: blocks, spacing: 6, zoomed: $zoomed)
                .padding(.horizontal, 14).padding(.vertical, 11)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(theme.tint(tint).opacity(theme.dark ? 0.14 : 0.09), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(theme.tint(tint).opacity(0.18)))
        case .toggle(let open, let summary, let blocks):
            ToggleBlock(open: open, summary: summary, blocks: blocks, zoomed: $zoomed)
        case .math(let latex):
            ScrollView(.horizontal, showsIndicators: false) {
                Text(MathText.attributed(latex, theme: theme, size: 19)).padding(.horizontal, 14).padding(.vertical, 10)
            }
            .frame(maxWidth: .infinity)
            .background(theme.ink.opacity(0.04), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .environment(\.layoutDirection, .leftToRight)
            .accessibilityLabel(MathText.plain(latex))
        case .code(let s):
            ScrollView(.horizontal, showsIndicators: false) {
                Text(verbatim: s).font(.system(.footnote, design: .monospaced)).padding(12)
            }
            .background(theme.ink.opacity(0.05), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            .environment(\.layoutDirection, .leftToRight)
        case .image(let path):
            if let url = Attachments.url(path, in: model.db.attachments) {
                AttachmentImage(url: url, version: model.attachmentsVersion).onTapGesture { zoomed = url }
            }
        case .rule:
            Rectangle().fill(theme.ink.opacity(0.1)).frame(height: 1).padding(.vertical, 6)
        case .table(let rows):
            TableBlock(rows: rows) { inline($0) }
        }
    }
}

/// `<details>` toggle: chevron + summary, collapsible body.
private struct ToggleBlock: View {
    @Environment(\.theme) private var theme
    var summary: String
    var blocks: [MDBlock]
    @Binding var zoomed: URL?
    @State private var expanded: Bool
    init(open: Bool, summary: String, blocks: [MDBlock], zoomed: Binding<URL?>) {
        self.summary = summary
        self.blocks = blocks
        _zoomed = zoomed
        _expanded = State(initialValue: open)
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Button {
                withAnimation(.snappy(duration: 0.25)) { expanded.toggle() }
            } label: {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Image(systemName: "chevron.right").font(.caption.weight(.bold)).foregroundStyle(theme.muted)
                        .rotationEffect(.degrees(expanded ? 90 : 0))
                        .flipsForRightToLeftLayoutDirection(true)
                    MDInline.text(summary.isEmpty ? "Toggle" : summary, theme: theme).fontWeight(.semibold)
                        .textRenderer(HighlighterRenderer())
                    Spacer(minLength: 0)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityValue(expanded ? "Expanded" : "Collapsed")
            if expanded {
                MDBlocksView(blocks: blocks, spacing: 6, zoomed: $zoomed)
                    .padding(.leading, 22)
                    .transition(.opacity.combined(with: .move(edge: .top)))
            }
        }
    }
}

/// GFM table: bordered grid with a bold header row. Up to 3 columns wrap to the screen width; wider tables scroll sideways.
private struct TableBlock<Cell: View>: View {
    @Environment(\.theme) private var theme
    var rows: [[String]]
    var cell: (String) -> Cell
    var body: some View {
        let rtl = rows.first?.first.map(isRTL) ?? false
        let fit = (rows.first?.count ?? 0) <= 3
        Group {
            if fit { grid(fit: true) }
            else { ScrollView(.horizontal, showsIndicators: false) { grid(fit: false) } }
        }
        .environment(\.layoutDirection, rtl ? .rightToLeft : .leftToRight)
    }
    private func grid(fit: Bool) -> some View {
        Grid(alignment: .topLeading, horizontalSpacing: 0, verticalSpacing: 0) {
            ForEach(Array(rows.enumerated()), id: \.offset) { r, row in
                if r > 0 { Divider() }
                GridRow {
                    ForEach(Array(row.enumerated()), id: \.offset) { c, text in
                        cell(text)
                            .font(r == 0 ? .subheadline.weight(.semibold) : .subheadline)
                            .frame(minWidth: fit ? 0 : 110, maxWidth: fit ? .infinity : 220, alignment: .leading)
                            .fixedSize(horizontal: false, vertical: true)
                            .padding(.horizontal, 10).padding(.vertical, 8)
                            .frame(maxWidth: fit ? .infinity : nil, maxHeight: .infinity, alignment: .topLeading)
                            .background(r == 0 ? theme.ink.opacity(0.05) : .clear)
                            .overlay(alignment: .leading) { if c > 0 { Rectangle().fill(theme.ink.opacity(0.08)).frame(width: 1) } }
                            .textDirection(text)
                    }
                }
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).stroke(theme.ink.opacity(0.1)))
        .padding(1)
    }
}
