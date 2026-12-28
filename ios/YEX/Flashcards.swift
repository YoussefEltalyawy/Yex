import SwiftUI

/// Cloze helpers, mirroring src/modules/study/cloze.ts.
enum Cloze {
    enum Part: Equatable { case text(String), blank(answer: String, index: Int) }
    /// Braces may nest inside an answer, as in {{$\frac{1}{2}$}}.
    private static let re = #/\{\{((?:[^{}]|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})+)\}\}/#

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
        MathAnswer.isMath(expected) ? formulas(typed, expected) : words(typed, expected)
    }

    /// Words that carry no knowledge, so leaving them out costs nothing.
    private static let filler: Set<String> = ["the", "a", "an", "is", "are", "was", "were"]
    private static let joiners: Set<String> = ["thus", "so", "and", "then", "hence", "therefore", "or", "و", "او"]
    private static func withoutThe(_ s: String) -> String { s.split(separator: " ").filter { $0 != "the" }.joined(separator: " ") }

    /// An answer with formulas in it: one formula, several joined ("X_L = X_C, thus Z = R"), or a phrase with symbols.
    private static func formulas(_ typed: String, _ expected: String) -> Double {
        let whole = MathAnswer.score(typed, expected)
        let found = expected.matches(of: #/\$[^$]+\$/#).map { String($0.output) }
        let rest = normalize(expected.replacing(#/\$[^$]+\$/#, with: " ")).split(separator: " ").map(String.init).filter { !joiners.contains($0) }
        if whole >= 1 || (rest.isEmpty && found.count < 2) { return whole }
        if rest.isEmpty {
            var left = typed.split(separator: #/(?i)[,;،؛\n]|=>|[⇒→∴]|\s+(?:thus|so|and|then|hence|therefore|or|و|او|أو)\s+/#).map(String.init)
            var sum = 0.0
            for f in found {
                let scores = left.map { MathAnswer.score($0, f) }
                guard let best = scores.max(), best > 0, let i = scores.firstIndex(of: best) else { continue }
                left.remove(at: i)
                sum += best
            }
            return max(whole, (sum / Double(found.count) * 100).rounded() / 100)
        }
        // Word matching ignores signs and operators, so it may only judge formulas that are plain symbols.
        func plain(_ s: String) -> String { MathAnswer.plain(s).replacingOccurrences(of: "_", with: "") }
        let operators = Set<Character>("-+*/^=<>|")
        if found.contains(where: { plain($0).contains(where: operators.contains) }) { return whole }
        return max(whole, words(plain(typed), plain(expected)))
    }

    private static func words(_ typed: String, _ expected: String) -> Double {
        let t = normalize(typed), e = normalize(expected)
        guard !t.isEmpty, !e.isEmpty else { return 0 }
        if t == e || close(t, e) || close(withoutThe(t), withoutThe(e)) { return 1 }
        var best = 0.0
        let expItems = items(expected)
        if expItems.count > 1 { best = coverage(items(typed), expItems) }
        let allWords = e.split(separator: " ").map(String.init)
        let content = allWords.filter { !filler.contains($0) }
        let expWords = content.count > 1 ? content : allWords
        if expWords.count > 1 {
            let typedWords = t.split(separator: " ").map(String.init).flatMap { $0.count > 2 && $0.hasPrefix("و") ? [$0, String($0.dropFirst())] : [$0] }
            best = max(best, coverage(typedWords, expWords))
        }
        return (best * 100).rounded() / 100
    }
    /// Which answer each blank is marked against: its own, or with `anyOrder` the pairing with the best total,
    /// each answer used once, staying in place on a tie. Port of desktop `clozeOrder`.
    static func order(_ typed: [String], _ expected: [String], anyOrder: Bool) -> [Int] {
        let own = Array(expected.indices)
        guard anyOrder, expected.count > 1 else { return own }
        let s: [[Double]] = own.map { i in expected.map { score(i < typed.count ? typed[i] : "", $0) } }
        var pairs: [(i: Int, j: Int)] = []
        for i in own { for j in own { pairs.append((i, j)) } }
        pairs.sort { a, b in
            let x = s[a.i][a.j], y = s[b.i][b.j]
            if x != y { return x > y }
            if (a.i == a.j) != (b.i == b.j) { return a.i == a.j }
            return a.i != b.i ? a.i < b.i : a.j < b.j
        }
        var order = Array(repeating: -1, count: own.count)
        var used = Set<Int>()
        for p in pairs where order[p.i] < 0 && !used.contains(p.j) {
            order[p.i] = p.j
            used.insert(p.j)
        }
        // The best single pair can cost a better total; trade answers while that helps.
        var better = true
        while better {
            better = false
            for a in own {
                for b in own where b > a {
                    let traded = s[a][order[b]] + s[b][order[a]]
                    let kept = s[a][order[a]] + s[b][order[b]]
                    if traded > kept + 1e-9 { order.swapAt(a, b); better = true }
                }
            }
        }
        return order
    }
    /// Replaces each blank; one inside a formula ("$x = {{2}}$") closes the formula first and reopens it after (desktop `fillCloze`).
    static func fill(_ src: String, _ replace: (String, Int) -> String) -> String {
        var out = ""
        var inMath = false
        for part in parse(src) {
            switch part {
            case .text(let value):
                let dollars = value.replacingOccurrences(of: "\\$", with: "").filter { $0 == "$" }.count
                var text = value
                if inMath {
                    let trimmed = text.drop { $0.isWhitespace }
                    text = trimmed.first == "$" ? String(trimmed.dropFirst()) : "$" + String(trimmed)
                }
                if dollars % 2 == 1 { inMath.toggle() }
                if inMath {
                    while text.last?.isWhitespace == true { text.removeLast() }
                    if text.last == "$" { text.removeLast() } else { text += "$ " }
                }
                out += text
            case .blank(let answer, let index):
                out += replace(inMath && !answer.contains("$") ? "$\(answer)$" : answer, index)
            }
        }
        return out
    }
    /// `{{answer}}` → `==answer==` for card previews and revealed answers.
    static func previewMarkdown(_ src: String, order: [Int]? = nil) -> String {
        guard let order else { return fill(src) { answer, _ in "==\(answer)==" } }
        var answers: [String] = []
        _ = fill(src) { answer, _ in answers.append(answer); return "" }
        return fill(src) { answer, i in "==\(i < order.count && order[i] < answers.count ? answers[order[i]] : answer)==" }
    }
    /// `{{answer}}` → a numbered gap for the question side.
    static func promptMarkdown(_ src: String) -> String {
        fill(src) { _, i in "<mark data-tint=\"lilac\">\u{2003}<span data-color=\"lilac\"><small>\(i + 1)</small></span>\u{2003}</mark>" }
    }
}

/// Typed math answers, compared by value instead of spelling ("1/2 sin 2θ" = \frac{1}{2}\sin 2\theta). Port of src/modules/study/mathAnswer.ts.
enum MathAnswer {
    typealias Fn = (Int) -> Double
    private static let funcs: [String: (Double) -> Double] = [
        "sin": { sin($0) }, "cos": { cos($0) }, "tan": { tan($0) }, "sec": { 1 / cos($0) }, "csc": { 1 / sin($0) }, "cosec": { 1 / sin($0) }, "cot": { 1 / tan($0) },
        "arcsin": { asin($0) }, "arccos": { acos($0) }, "arctan": { atan($0) }, "ln": { log($0) }, "log": { log10($0) }, "exp": { exp($0) }, "sqrt": { sqrt($0) },
    ]
    private static let inverse: [String: (Double) -> Double] = ["sin": { asin($0) }, "cos": { acos($0) }, "tan": { atan($0) }]
    private static let greek: [Character: String] = ["θ": "theta", "α": "alpha", "β": "beta", "γ": "gamma", "δ": "delta", "λ": "lambda", "μ": "mu", "π": "pi",
                                                     "ρ": "rho", "σ": "sigma", "φ": "phi", "ϕ": "phi", "ω": "omega", "ε": "epsilon", "τ": "tau"]
    private static let names: [String] = (Array(funcs.keys) + Array(Set(greek.values))).sorted { ($0.count, $0) > ($1.count, $1) }

    static func isMath(_ s: String) -> Bool { s.contains("$") || s.range(of: #"\\[a-zA-Z]"#, options: .regularExpression) != nil }

    /// LaTeX or typed text as one plain line.
    static func plain(_ src: String) -> String {
        func sub(_ s: String, _ pattern: String, _ template: String) -> String { s.replacingOccurrences(of: pattern, with: template, options: .regularExpression) }
        let supers = Array("⁰¹²³⁴⁵⁶⁷⁸⁹")
        var s = ""
        var raised = false
        for ch in src where ch != "$" {
            let up: String? = ch == "⁻" ? "-" : supers.firstIndex(of: ch).map { String($0) }
            if up != nil && !raised { s += "^(" }
            if up == nil && raised { s += ")" }
            raised = up != nil
            if let up { s += up }
            else if let g = greek[ch] { s += " \(g) " }
            else if let u = ch.unicodeScalars.first?.value, (0x0660...0x0669).contains(u) { s += String(u - 0x0660) }
            else { s.append(ch) }
        }
        if raised { s += ")" }
        s = s.replacingOccurrences(of: "٫", with: ".").replacingOccurrences(of: "÷", with: "/").replacingOccurrences(of: "√", with: "sqrt")
        s = sub(s, #"\\(?:left|right|[bB]igg?[lr]?|displaystyle|limits)(?![a-zA-Z])\.?"#, " ")
        s = sub(s, #"\\(?:quad|qquad)(?![a-zA-Z])|\\[,;:! ]"#, " ")
        s = sub(s, #"\\(?:cdot|times)(?![a-zA-Z])|[×·⋅∙]"#, "*")
        s = sub(s, "[−–]", "-")
        s = sub(s, #"\\[lr]?vert(?![a-zA-Z])"#, "|")
        s = sub(s, #"\\var(?=epsilon|phi|theta)"#, " ")
        s = sub(s, #"\^\s*(?:\{\s*\\circ\s*\}|\\circ(?![a-zA-Z]))"#, "°")
        s = sub(s, #"\\[dtc]?frac\s*(\d)\s*(\d)"#, "(($1)/($2))")
        var before = ""
        while before != s {
            before = s
            s = sub(s, #"\\[dtc]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}"#, "(($1)/($2))")
            s = sub(s, #"\\sqrt\s*\{([^{}]*)\}"#, "sqrt($1)")
            s = sub(s, #"\\(?:text|mathrm|operatorname|mathbf|ce)\s*\{([^{}]*)\}"#, " $1 ")
            s = sub(s, #"([\^_])\s*\{([^{}]*)\}"#, "$1($2)")
        }
        s = sub(s, #"[\\{}]"#, "")
        return sub(s, #"\s+"#, " ").trimmingCharacters(in: .whitespaces).lowercased()
    }

    /// A fixed pseudo-random value per variable; odd points are negative so |x| and x differ.
    private static func sample(_ name: String, _ k: Int) -> Double {
        var h = 7
        for u in name.unicodeScalars { h = (h * 31 + Int(u.value)) % 9973 }
        let r = abs(sin(Double(h) * 12.9898 + Double(k / 2) * 78.233) * 43758.5453).truncatingRemainder(dividingBy: 1)
        return (0.3 + r) * (k % 2 == 1 ? -1 : 1)
    }

    private static func tokens(_ src: String) -> [String]? {
        var out: [String] = []
        var rest = plain(src)[...]
        while let c = rest.first {
            if c.isWhitespace { rest = rest.dropFirst(); continue }
            if let m = rest.prefixMatch(of: #/[0-9]+(?:\.[0-9]+)?|\.[0-9]+/#) { out.append(String(m.0)); rest = rest[m.range.upperBound...]; continue }
            if "-+*/^_()|°".contains(c) { out.append(String(c)); rest = rest.dropFirst(); continue }
            if let n = names.first(where: { rest.hasPrefix($0) }) { out.append(n); rest = rest.dropFirst(n.count); continue }
            guard c.isASCII, c.isLetter else { return nil }
            out.append(String(c)); rest = rest.dropFirst()
        }
        return out
    }

    private struct NotMath: Error {}
    private struct Parser {
        var tokens: [String]
        var i = 0
        var inAbs = false
        var peek: String? { i < tokens.count ? tokens[i] : nil }
        func isFunc(_ t: String?) -> Bool { t.map { MathAnswer.funcs[$0] != nil } ?? false }
        func startsFactor(_ t: String?) -> Bool {
            guard let t, let c = t.first else { return false }
            return c.isLetter || c.isNumber || c == "." || c == "(" || c == "°" || (c == "|" && !inAbs)
        }
        mutating func take(_ t: String) -> Bool { if peek == t { i += 1; return true }; return false }

        mutating func expr() throws -> Fn {
            var negative = false
            if take("-") { negative = true } else { _ = take("+") }
            let first = try term()
            var a: Fn = first
            if negative { a = { -first($0) } }
            while peek == "+" || peek == "-" {
                let plus = peek == "+"
                i += 1
                let l = a, r = try term()
                if plus { a = { l($0) + r($0) } } else { a = { l($0) - r($0) } }
            }
            return a
        }
        mutating func term() throws -> Fn {
            var a = try factor()
            while true {
                let divide = peek == "/"
                if divide || peek == "*" { i += 1 } else if !startsFactor(peek) { return a }
                let l = a, r = try factor()
                if divide { a = { l($0) / r($0) } } else { a = { l($0) * r($0) } }
            }
        }
        mutating func factor() throws -> Fn {
            let base = try atom()
            let p = try exponent()
            return power(base, p)
        }
        func power(_ base: @escaping Fn, _ p: Fn?) -> Fn {
            guard let p else { return base }
            return { pow(base($0), p($0)) }
        }
        mutating func exponent() throws -> Fn? {
            guard take("^") else { return nil }
            let negative = take("-")
            let p = try atom()
            if negative { return { -p($0) } }
            return p
        }
        mutating func group(_ close: String) throws -> Fn {
            let outer = inAbs
            inAbs = close == "|"
            i += 1
            let e = try expr()
            guard take(close) else { throw NotMath() }
            inAbs = outer
            return e
        }
        mutating func atom() throws -> Fn {
            guard let t = peek, let c = t.first else { throw NotMath() }
            if t == "(" { return try group(")") }
            if t == "|" && !inAbs { let e = try group("|"); return { abs(e($0)) } }
            if isFunc(t) { return try function() }
            i += 1
            if let n = Double(t) { return { _ in n } }
            if t == "°" { return { _ in Double.pi / 180 } }
            guard c.isLetter else { throw NotMath() }
            var name = t
            if take("_") {
                let paren = take("(")
                guard let sub = peek else { throw NotMath() }
                i += 1
                if paren, !take(")") { throw NotMath() }
                name += "_" + sub
            }
            if name == "pi" { return { _ in Double.pi } }
            if name == "e" { return { _ in M_E } }
            let variable = name
            return { MathAnswer.sample(variable, $0) }
        }
        mutating func function() throws -> Fn {
            guard let name = peek, let plain = MathAnswer.funcs[name] else { throw NotMath() }
            i += 1
            let p = try exponent()
            var arg: Fn
            if peek == "(" || peek == "|" || isFunc(peek) { arg = try atom() }
            else {
                guard startsFactor(peek) else { throw NotMath() }
                arg = try factor()
                while name != "sqrt", startsFactor(peek), !isFunc(peek), peek != "(", peek != "|" {
                    let a = arg, b = try factor()
                    arg = { a($0) * b($0) }
                }
            }
            let x = arg
            if let p, p(0) == -1, let inv = MathAnswer.inverse[name] { return { inv(x($0)) } }
            guard let p else { return { plain(x($0)) } }
            return { pow(plain(x($0)), p($0)) }
        }
    }

    private static func parse(_ src: String) -> Fn? {
        guard let t = tokens(src), !t.isEmpty else { return nil }
        var p = Parser(tokens: t)
        guard let e = try? p.expr(), p.i == t.count else { return nil }
        return e
    }

    private static func same(_ a: Fn, _ b: Fn, positive: Bool = false) -> Bool {
        var hits = 0
        for k in 0..<12 where !positive || k % 2 == 0 {
            let x = a(k), y = b(k)
            if !x.isFinite && !y.isFinite { continue }
            guard abs(x - y) <= 1e-7 * max(1, abs(x), abs(y)) else { return false }
            hits += 1
        }
        return hits >= 3
    }

    /// 1 when equal in value; 0.5 when only the "+ c" or the absolute-value bars are missing.
    static func score(_ typed: String, _ expected: String) -> Double {
        guard !typed.trimmingCharacters(in: .whitespaces).isEmpty else { return 0 }
        // An equation matches side by side, either way round.
        let want = expected.components(separatedBy: "=")
        if want.count > 1 {
            let sides = typed.components(separatedBy: "=")
            guard sides.count == want.count else { return 0 }
            func sideScore(_ list: [String]) -> Double { zip(list, want).map { score($0, $1) }.min() ?? 0 }
            return max(sideScore(sides), sideScore(Array(sides.reversed())))
        }
        // Subscripts are typed without the underscore: "XL" is X_L.
        func spelled(_ s: String) -> String {
            plain(s).replacingOccurrences(of: #"_\(([^()]*)\)"#, with: "$1", options: .regularExpression).filter { !$0.isWhitespace && $0 != "_" }
        }
        if spelled(typed) == spelled(expected) { return 1 }
        func flat(_ s: String) -> String { plain(s).filter { !$0.isWhitespace && $0 != "(" && $0 != ")" && $0 != "_" } }
        guard let t = parse(typed), let e = parse(expected) else { return flat(typed) == flat(expected) ? 1 : 0 }
        if same(t, e) { return 1 }
        if same(t, e, positive: true) { return 0.5 }
        if flat(expected).hasSuffix("+c"), let withC = parse(typed + " + c"), same(withC, e, positive: true) { return 0.5 }
        return 0
    }
}

let flashcardFormatLabel = ["basic": "Basic", "cloze": "Fill in blank", "mcq": "MCQ", "tf": "True / False"]
let flashcardFormatTint = ["basic": "sky", "cloze": "lilac", "mcq": "peach", "tf": "teal"]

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
        let choices = c.data.values("choices").map { $0.string ?? "" }
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 6) {
                Badge(title: flashcardFormatLabel[format] ?? format, color: flashcardFormatTint[format] ?? "sky")
                if format == "cloze" && c.data.flag("any_order") { Badge(title: "Any order", color: "lilac") }
                MemoryMark(memory: CardMemory(c))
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
                    if !c["hint"].isEmpty { InlineRow(value: "Hint: \(c["hint"])") }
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
    @State private var anyOrder = false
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
                                ForEach(Array(blanks.enumerated()), id: \.offset) { i, b in Badge(title: "Blank \(i + 1): \(MDInline.plain(b))", color: "lilac") }
                            }
                        }
                    }
                }
                if format == "cloze" && blanks.count > 1 {
                    Toggle(isOn: $anyOrder) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Any order")
                            Text("For lists. An answer counts in whichever blank you type it.").font(.caption).foregroundStyle(theme.muted)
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
        anyOrder = c.data.flag("any_order")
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
            "any_order": .bool(format == "cloze" && anyOrder && Cloze.blanks(f).count > 1),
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

// MARK: - Review presets (synced with desktop via kv "review.presets")

struct ReviewPreset: Identifiable, Codable, Hashable {
    var id: String
    var name: String
    var lessons: [String]
    var chapters: [String]
    var source: ReviewScope.Source?

    static let settingKey = "review.presets"

    static func decode(from value: Value?) -> [ReviewPreset] {
        guard let value, case .array(let arr) = value else { return [] }
        return arr.compactMap { item -> ReviewPreset? in
            guard case .object(let o) = item else { return nil }
            let id = o.text("id")
            let name = o.text("name")
            guard !id.isEmpty, !name.isEmpty else { return nil }
            let lessons = (o["lessons"]?.array ?? []).compactMap(\.string)
            let chapters = (o["chapters"]?.array ?? []).compactMap(\.string)
            let source = o["source"]?.string.flatMap(ReviewScope.Source.init(rawValue:))
            return ReviewPreset(id: id, name: name, lessons: lessons, chapters: chapters, source: source)
        }
    }

    static func encode(_ presets: [ReviewPreset]) -> Value {
        .array(presets.map { p in
            var obj: Record = [
                "id": .text(p.id),
                "name": .text(p.name),
                "lessons": .array(p.lessons.map(Value.text)),
                "chapters": .array(p.chapters.map(Value.text)),
            ]
            if let s = p.source, s != .all { obj["source"] = .text(s.rawValue) }
            return .object(obj)
        })
    }
}

// MARK: - Review hub

/// Mobile-first pick-what-to-study hub inside Study → Review: today card + 7-day forecast,
/// synced presets, subject → chapter → lesson tree with tri-state checkboxes, and multi-deck sessions.
struct ReviewHome: View {
    @Environment(AppModel.self) private var model
    @Environment(Router.self) private var router
    @Environment(\.theme) private var theme
    @AppStorage("review.shuffle") private var shuffle = true

    @State private var expandedSubjects: Set<String> = []
    @State private var expandedChapters: Set<String> = []
    @State private var selLessons: Set<String> = []
    @State private var selChapters: Set<String> = []
    @State private var selSource: ReviewScope.Source = .all
    @State private var editingPresetID: String?
    @State private var presetSheet: PresetPrompt?
    @State private var adding = false

    enum CheckState { case off, on, mixed }
    enum PresetPrompt: Identifiable {
        case create(defaultName: String)
        case rename(ReviewPreset)
        var id: String {
            switch self {
            case .create: return "create"
            case .rename(let p): return "rename-\(p.id)"
            }
        }
    }

    struct Tally: Equatable {
        var cardsDue = 0, cards = 0, mistakesDue = 0, mistakes = 0
        var cardsMastered = 0, mistakesMastered = 0
        /// `cards` and `mistakes` are the ones not mastered yet.
        func counts(for source: ReviewScope.Source = .all) -> DeckCounts {
            let mastered = switch source { case .all: cardsMastered + mistakesMastered; case .flashcards: cardsMastered; case .mistakes: mistakesMastered }
            return DeckCounts(due: due(for: source), open: open(for: source), mastered: mastered)
        }
        mutating func add(card: Bool, due: Bool, mastered: Bool) {
            if mastered { if card { cardsMastered += 1 } else { mistakesMastered += 1 } }
            else if card { cards += 1; if due { cardsDue += 1 } }
            else { mistakes += 1; if due { mistakesDue += 1 } }
        }
        var due: Int { cardsDue + mistakesDue }
        var open: Int { cards + mistakes }
        func due(for source: ReviewScope.Source) -> Int {
            switch source { case .all: due; case .flashcards: cardsDue; case .mistakes: mistakesDue }
        }
        func open(for source: ReviewScope.Source) -> Int {
            switch source { case .all: open; case .flashcards: cards; case .mistakes: mistakes }
        }
        static func + (a: Tally, b: Tally) -> Tally {
            Tally(cardsDue: a.cardsDue + b.cardsDue, cards: a.cards + b.cards, mistakesDue: a.mistakesDue + b.mistakesDue, mistakes: a.mistakes + b.mistakes,
                  cardsMastered: a.cardsMastered + b.cardsMastered, mistakesMastered: a.mistakesMastered + b.mistakesMastered)
        }
    }

    struct ForecastDay: Identifiable, Equatable {
        var id: String { day }
        var day: String
        var label: String
        var count: Int
    }

    struct Tallies {
        var total = Tally(), general = Tally()
        var bySubject: [String: Tally] = [:]
        var byChapter: [String: Tally] = [:]
        var chapterOnly: [String: Tally] = [:]
        var byLesson: [String: Tally] = [:]
        var reviewedToday = 0
        var forecast: [ForecastDay] = []
    }

    static func tally(cards: [Row], mistakes: [Row], today: String, todayDate: Date = Date()) -> Tallies {
        var t = Tallies()
        var byDay: [String: Int] = [:]
        func add(_ r: Row, card: Bool) {
            if r["last_reviewed_at"].hasPrefix(today) { t.reviewedToday += 1 }
            let mastered = r["status"] == "mastered"
            let due = isReviewDue(r, today: today)
            func bump(_ x: inout Tally) { x.add(card: card, due: due, mastered: mastered) }
            bump(&t.total)
            if r["subject_id"].isEmpty { bump(&t.general) } else { bump(&t.bySubject[r["subject_id"], default: Tally()]) }
            if !r["chapter_id"].isEmpty {
                bump(&t.byChapter[r["chapter_id"], default: Tally()])
                if r["lesson_id"].isEmpty { bump(&t.chapterOnly[r["chapter_id"], default: Tally()]) }
            }
            if !r["lesson_id"].isEmpty { bump(&t.byLesson[r["lesson_id"], default: Tally()]) }
            if !due && !mastered {
                let d = String(r["next_review_at"].prefix(10))
                if !d.isEmpty { byDay[d, default: 0] += 1 }
            }
        }
        cards.forEach { add($0, card: true) }
        mistakes.forEach { add($0, card: false) }
        let df = DateFormatter()
        df.dateFormat = "EEEEE"
        t.forecast = (0..<7).map { offset in
            let date = Dates.add(offset, to: todayDate)
            let day = Dates.day(date)
            let label = df.string(from: date)
            let count = offset == 0 ? t.total.due : (byDay[day] ?? 0)
            return ForecastDay(day: day, label: label, count: count)
        }
        return t
    }

    /// Computes live due/open counts for a preset or selection scope.
    static func scopeTally(lessons: [String], chapters: [String], cards: [Row], mistakes: [Row], today: String) -> Tally {
        let lSet = Set(lessons)
        let cSet = Set(chapters)
        guard !lSet.isEmpty || !cSet.isEmpty else { return Tally() }
        var out = Tally()
        func add(_ r: Row, card: Bool) {
            let hit = (!r["lesson_id"].isEmpty && lSet.contains(r["lesson_id"]))
                || (!r["chapter_id"].isEmpty && cSet.contains(r["chapter_id"]))
            guard hit else { return }
            out.add(card: card, due: isReviewDue(r, today: today), mastered: r["status"] == "mastered")
        }
        cards.forEach { add($0, card: true) }
        mistakes.forEach { add($0, card: false) }
        return out
    }

    private var presets: [ReviewPreset] { ReviewPreset.decode(from: model.settings[ReviewPreset.settingKey]) }

    private func savePresets(_ list: [ReviewPreset]) {
        model.setting(ReviewPreset.settingKey, ReviewPreset.encode(list))
    }

    var body: some View {
        let today = Dates.day()
        let cards = model.records("flashcard")
        let mistakes = model.records("mistake")
        let t = Self.tally(cards: cards, mistakes: mistakes, today: today)
        let allSubjects = model.records("subject")
        let allChapters = model.records("chapter")
        let allLessons = model.records("lesson")
        let subjects = allSubjects.filter { t.bySubject[$0.id] != nil }
        let chaptersBySubject = Dictionary(grouping: allChapters.filter { t.byChapter[$0.id] != nil }) { $0["subject_id"] }
            .mapValues { $0.sorted { $0.data.int("position") < $1.data.int("position") } }
        let lessonsByChapter = Dictionary(grouping: allLessons.filter { t.byLesson[$0.id] != nil && !$0["chapter_id"].isEmpty }) { $0["chapter_id"] }
            .mapValues { $0.sorted { $0.data.int("position") < $1.data.int("position") } }
        let looseLessonsBySubject = Dictionary(grouping: allLessons.filter { t.byLesson[$0.id] != nil && $0["chapter_id"].isEmpty }) { $0["subject_id"] }
            .mapValues { $0.sorted { $0.data.int("position") < $1.data.int("position") } }

        let scope = selectionScope(chaptersBySubject: chaptersBySubject, lessonsByChapter: lessonsByChapter, tallies: t)
        let hasSelection = !scope.lessons.isEmpty || !scope.chapters.isEmpty
        let selTally = Self.scopeTally(lessons: scope.lessons, chapters: scope.chapters, cards: cards, mistakes: mistakes, today: today)

        SubPage(title: "Review") {
            todayCard(t)

            presetsSection(
                presets: presets,
                cards: cards, mistakes: mistakes, today: today,
                allSubjects: allSubjects, allChapters: allChapters, allLessons: allLessons,
                lessonsByChapter: lessonsByChapter
            )

            SectionHeader(title: "Decks", detail: "Select to combine") {
                Button("New card", systemImage: "plus") { adding = true }.font(.subheadline)
            }

            if subjects.isEmpty && t.general.open == 0 {
                VStack(spacing: 12) {
                    EmptyLine(text: "No review material yet. Log mistakes from a lesson or create flashcards.", icon: "leaf")
                    Button("Add flashcard", systemImage: "plus") { adding = true }.yexButton(prominent: true)
                }
            } else {
                VStack(spacing: 10) {
                    ForEach(subjects) { s in
                        subjectCard(
                            s, t.bySubject[s.id] ?? Tally(),
                            chapters: chaptersBySubject[s.id] ?? [],
                            looseLessons: looseLessonsBySubject[s.id] ?? [],
                            lessonsByChapter: lessonsByChapter,
                            tallies: t
                        )
                    }
                    if t.general.open > 0 {
                        HStack(spacing: 12) {
                            Tile(icon: "rectangle.stack", color: "sand", size: 32)
                            VStack(alignment: .leading, spacing: 2) {
                                Text("General").font(.body.weight(.semibold))
                                Counts(t: t.general)
                            }
                            Spacer()
                            Text("In “Review all due”").font(.caption).foregroundStyle(theme.muted)
                        }
                        .padding(14).cardSurface()
                    }
                }
                if hasSelection { Color.clear.frame(height: 118) }
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if hasSelection {
                selectionBar(scope: scope, tally: selTally, allChapters: allChapters, allLessons: allLessons)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(.snappy(duration: 0.25), value: hasSelection)
        .sheet(isPresented: $adding) { FlashcardSheet(card: nil) }
        .sheet(item: $presetSheet) { prompt in
            PresetNameSheet(prompt: prompt) { name in
                switch prompt {
                case .create:
                    let next = ReviewPreset(
                        id: uuid7(),
                        name: name,
                        lessons: scope.lessons,
                        chapters: scope.chapters,
                        source: selSource == .all ? nil : selSource
                    )
                    savePresets(presets + [next])
                    clearSelection()
                case .rename(let p):
                    savePresets(presets.map { $0.id == p.id ? ReviewPreset(id: $0.id, name: name, lessons: $0.lessons, chapters: $0.chapters, source: $0.source) : $0 })
                }
            }
        }
    }

    // MARK: Today card + 7-day forecast

    private func todayCard(_ t: Tallies) -> some View {
        let maxForecast = max(1, t.forecast.map(\.count).max() ?? 1)
        return VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text("DUE TODAY").font(.caption2.weight(.bold)).tracking(1.2).foregroundStyle(theme.muted)
                Spacer()
                Button {
                    shuffle.toggle()
                    Feedback.play(.tick)
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: shuffle ? "shuffle" : "list.number").font(.caption2.weight(.semibold))
                        Text(shuffle ? "Shuffle on" : "In order").font(.caption.weight(.medium))
                    }
                    .foregroundStyle(shuffle ? theme.accent : theme.muted)
                    .padding(.horizontal, 10).padding(.vertical, 5)
                    .background((shuffle ? theme.accent.opacity(0.12) : theme.ink.opacity(0.07)), in: Capsule())
                }
                .buttonStyle(.plain)
            }
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text("\(t.total.due)").font(.system(size: 42, weight: .semibold)).monospacedDigit().contentTransition(.numericText())
                Text("\(t.total.cardsDue) flashcard\(t.total.cardsDue == 1 ? "" : "s") · \(t.total.mistakesDue) mistake\(t.total.mistakesDue == 1 ? "" : "s")")
                    .font(.subheadline).foregroundStyle(theme.muted)
            }
            HStack(spacing: 8) {
                Button { router.review = ReviewScope(source: .flashcards) } label: {
                    Label("Flashcards", systemImage: "rectangle.on.rectangle.angled").frame(maxWidth: .infinity)
                }
                .yexButton().disabled(t.total.cardsDue == 0)
                Button { router.review = ReviewScope(source: .mistakes) } label: {
                    Label("Mistakes", systemImage: "exclamationmark.circle").frame(maxWidth: .infinity)
                }
                .yexButton().disabled(t.total.mistakesDue == 0)
            }
            .font(.subheadline.weight(.semibold))
            Button { router.review = .due } label: {
                Label("Review all due", systemImage: "play.fill").frame(maxWidth: .infinity).frame(height: 30)
            }
            .yexButton(prominent: true).font(.headline).disabled(t.total.due == 0)

            Divider()

            HStack(alignment: .bottom, spacing: 14) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Reviewed").font(.caption2).foregroundStyle(theme.muted)
                    Text("\(t.reviewedToday)").font(.title3.weight(.semibold)).monospacedDigit()
                    Text("today").font(.caption2).foregroundStyle(theme.muted)
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text("Open").font(.caption2).foregroundStyle(theme.muted)
                    Text("\(t.total.open)").font(.title3.weight(.semibold)).monospacedDigit()
                    Text("\(t.total.cards)c · \(t.total.mistakes)m").font(.caption2).monospacedDigit().foregroundStyle(theme.muted)
                }
                Spacer(minLength: 4)
                VStack(alignment: .trailing, spacing: 4) {
                    Text("Next 7 days").font(.caption2).foregroundStyle(theme.muted)
                    HStack(alignment: .bottom, spacing: 5) {
                        ForEach(Array(t.forecast.enumerated()), id: \.element.id) { idx, d in
                            VStack(spacing: 3) {
                                RoundedRectangle(cornerRadius: 3, style: .continuous)
                                    .fill(idx == 0 ? theme.accent : (d.count > 0 ? theme.accent.opacity(0.35) : theme.ink.opacity(0.08)))
                                    .frame(width: 14, height: d.count == 0 ? 4 : max(6, CGFloat(d.count) / CGFloat(maxForecast) * 30))
                                Text(d.label).font(.system(size: 10, weight: idx == 0 ? .bold : .regular))
                                    .foregroundStyle(idx == 0 ? theme.ink : theme.muted)
                            }
                            .frame(width: 16)
                            .accessibilityElement(children: .ignore)
                            .accessibilityLabel("\(d.label): \(d.count) due")
                        }
                    }
                    .frame(height: 46, alignment: .bottom)
                }
            }
        }
        .padding(18).frame(maxWidth: .infinity, alignment: .leading).cardSurface()
    }

    // MARK: Synced presets

    @ViewBuilder private func presetsSection(
        presets: [ReviewPreset],
        cards: [Row], mistakes: [Row], today: String,
        allSubjects: [Row], allChapters: [Row], allLessons: [Row],
        lessonsByChapter: [String: [Row]]
    ) -> some View {
        let subjectMap = Dictionary(uniqueKeysWithValues: allSubjects.map { ($0.id, $0) })
        let chapterMap = Dictionary(uniqueKeysWithValues: allChapters.map { ($0.id, $0) })
        let lessonMap = Dictionary(uniqueKeysWithValues: allLessons.map { ($0.id, $0) })

        SectionHeader(title: "Presets", detail: presets.isEmpty ? "Synced with desktop" : "\(presets.count) saved")
        if presets.isEmpty {
            HStack(spacing: 10) {
                Image(systemName: "bookmark").foregroundStyle(theme.muted)
                Text("Select chapters or lessons below, then tap Save preset to keep a study mix synced with desktop.")
                    .font(.caption).foregroundStyle(theme.muted)
            }
            .padding(14).frame(maxWidth: .infinity, alignment: .leading).cardSurface()
        } else {
            VStack(spacing: 0) {
                ForEach(Array(presets.enumerated()), id: \.element.id) { idx, p in
                    let pt = Self.scopeTally(lessons: p.lessons, chapters: p.chapters, cards: cards, mistakes: mistakes, today: today)
                    let src = p.source ?? .all
                    let due = pt.due(for: src)
                    let open = pt.open(for: src)
                    let counts = pt.counts(for: src)
                    let deck = ReviewScope.multi(lessons: p.lessons, chapters: p.chapters, source: src, label: p.name)
                    let firstSubject: Row? = {
                        if let lid = p.lessons.first, let l = lessonMap[lid] { return subjectMap[l["subject_id"]] }
                        if let cid = p.chapters.first, let c = chapterMap[cid] { return subjectMap[c["subject_id"]] }
                        return nil
                    }()
                    let isEditing = editingPresetID == p.id
                    VStack(alignment: .leading, spacing: 10) {
                        HStack(spacing: 12) {
                            Tile(icon: subjectIcon(firstSubject?["icon"] ?? ""), color: firstSubject?["color"] ?? "lilac", size: 36)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(p.name).font(.body.weight(.semibold)).lineLimit(2)
                                HStack(spacing: 6) {
                                    Text("\(presetSummary(p)) · \(due) due · \(open) open")
                                        .font(.caption).monospacedDigit().foregroundStyle(theme.muted)
                                        .fixedSize(horizontal: true, vertical: false)
                                }
                            }
                            Spacer(minLength: 4)
                            Menu {
                                Button("Study all \(open)", systemImage: "books.vertical") { router.review = deck.step(.all) }.disabled(open == 0)
                                Button("Practice again", systemImage: "moon.stars") { router.review = deck.step(.practice) }.disabled(counts.mastered == 0)
                                Button("Edit decks", systemImage: "checklist") {
                                    loadPresetForEdit(p, chapters: chapterMap, lessonsByChapter: lessonsByChapter)
                                }
                                Button("Rename", systemImage: "pencil") { presetSheet = .rename(p) }
                                Divider()
                                Button("Delete preset", systemImage: "trash", role: .destructive) {
                                    if editingPresetID == p.id { clearSelection() }
                                    savePresets(presets.filter { $0.id != p.id })
                                }
                            } label: {
                                Image(systemName: "ellipsis.circle").font(.title3).foregroundStyle(theme.muted)
                                    .frame(width: 30, height: 30).contentShape(Rectangle())
                            }
                        }
                        HStack(spacing: 8) {
                            if src != .all {
                                Text(src == .flashcards ? "Cards only" : "Mistakes only")
                                    .font(.caption.weight(.medium))
                                    .padding(.horizontal, 10).padding(.vertical, 5)
                                    .background(theme.ink.opacity(0.07), in: Capsule())
                                    .foregroundStyle(theme.muted)
                            }
                            Spacer(minLength: 4)
                            let step = StudyStep.next(counts)
                            Button(step?.label(counts) ?? "Nothing here") {
                                if let step { router.review = deck.step(step) }
                            }
                            .font(.subheadline.weight(.semibold)).monospacedDigit()
                            .yexButton(prominent: due > 0)
                            .disabled(step == nil)
                        }
                    }
                    .padding(14)
                    .background(isEditing ? theme.accent.opacity(0.08) : Color.clear)
                    .textDirection(p.name)
                    if idx < presets.count - 1 { Divider().padding(.leading, 14) }
                }
            }
            .cardSurface()
        }
    }

    private func presetSummary(_ p: ReviewPreset) -> String {
        var parts: [String] = []
        if !p.chapters.isEmpty { parts.append("\(p.chapters.count) ch") }
        if !p.lessons.isEmpty { parts.append("\(p.lessons.count) lesson\(p.lessons.count == 1 ? "" : "s")") }
        return parts.isEmpty ? "Empty" : parts.joined(separator: " + ")
    }

    private func loadPresetForEdit(_ p: ReviewPreset, chapters: [String: Row], lessonsByChapter: [String: [Row]]) {
        var ls = Set(p.lessons)
        var cs = Set(p.chapters)
        for cid in p.chapters {
            for l in lessonsByChapter[cid] ?? [] { ls.insert(l.id) }
            if let c = chapters[cid] { expandedSubjects.insert(c["subject_id"]) }
            expandedChapters.insert(cid)
        }
        selLessons = ls
        selChapters = cs
        selSource = p.source ?? .all
        editingPresetID = p.id
    }

    // MARK: Subject → Chapter → Lesson tree

    @ViewBuilder private func subjectCard(
        _ s: Row, _ st: Tally,
        chapters: [Row], looseLessons: [Row],
        lessonsByChapter: [String: [Row]],
        tallies: Tallies
    ) -> some View {
        let isOpen = expandedSubjects.contains(s.id)
        let state = subjectCheckState(chapters: chapters, looseLessons: looseLessons, lessonsByChapter: lessonsByChapter, tallies: tallies)
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                TickBox(state: state) {
                    toggleSubject(state: state, chapters: chapters, looseLessons: looseLessons, lessonsByChapter: lessonsByChapter)
                }
                Button {
                    withAnimation(.snappy(duration: 0.25)) {
                        if isOpen { expandedSubjects.remove(s.id) } else { expandedSubjects.insert(s.id) }
                    }
                } label: {
                    HStack(spacing: 10) {
                        Tile(icon: subjectIcon(s["icon"]), color: s["color"].isEmpty ? "sky" : s["color"], size: 32)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(s["name"]).font(.body.weight(.semibold)).lineLimit(1)
                            Counts(t: st)
                        }
                        Spacer(minLength: 4)
                        Image(systemName: "chevron.right").font(.caption.weight(.bold)).foregroundStyle(theme.muted)
                            .rotationEffect(.degrees(isOpen ? 90 : 0)).flipsForRightToLeftLayoutDirection(true)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityValue(isOpen ? "Expanded" : "Collapsed")
            }
            .padding(.horizontal, 12).padding(.vertical, 12)
            .textDirection(s["name"])

            if isOpen {
                Divider().padding(.leading, 44)
                VStack(alignment: .leading, spacing: 0) {
                    if chapters.isEmpty && looseLessons.isEmpty {
                        Text("Items here aren't linked to a chapter or lesson.")
                            .font(.caption).foregroundStyle(theme.muted).padding(.horizontal, 16).padding(.vertical, 10)
                    }
                    ForEach(chapters) { c in
                        chapterBranch(c, lessons: lessonsByChapter[c.id] ?? [], tallies: tallies)
                        if c.id != chapters.last?.id || !looseLessons.isEmpty { Divider().padding(.leading, 50) }
                    }
                    ForEach(looseLessons) { l in
                        lessonRow(l, tallies.byLesson[l.id] ?? Tally(), indent: 26)
                        if l.id != looseLessons.last?.id { Divider().padding(.leading, 56) }
                    }
                }
                .transition(.opacity.combined(with: .move(edge: .top)))
            }
        }
        .cardSurface()
    }

    @ViewBuilder private func chapterBranch(_ c: Row, lessons: [Row], tallies: Tallies) -> some View {
        let ct = tallies.byChapter[c.id] ?? Tally()
        let loose = tallies.chapterOnly[c.id]
        let isOpen = expandedChapters.contains(c.id)
        let state = chapterCheckState(c.id, lessons: lessons, hasLoose: loose != nil)
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                TickBox(state: state) { toggleChapter(c.id, state: state, lessons: lessons) }
                Button {
                    withAnimation(.snappy(duration: 0.22)) {
                        if isOpen { expandedChapters.remove(c.id) } else { expandedChapters.insert(c.id) }
                    }
                } label: {
                    HStack(spacing: 6) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(c["name"]).font(.subheadline.weight(.semibold)).lineLimit(1)
                            Counts(t: ct)
                        }
                        Spacer(minLength: 4)
                        Image(systemName: "chevron.right").font(.system(size: 11, weight: .bold)).foregroundStyle(theme.muted)
                            .rotationEffect(.degrees(isOpen ? 90 : 0)).flipsForRightToLeftLayoutDirection(true)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            .padding(.leading, 22).padding(.trailing, 14).padding(.vertical, 10)
            .textDirection(c["name"])

            if isOpen {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(lessons) { l in
                        lessonRow(l, tallies.byLesson[l.id] ?? Tally(), indent: 42)
                    }
                    if let loose {
                        HStack(spacing: 8) {
                            TickBox(state: selChapters.contains(c.id) ? .on : .off) {
                                if selChapters.contains(c.id) { selChapters.remove(c.id) } else { selChapters.insert(c.id) }
                                Feedback.play(.tick)
                            }
                            VStack(alignment: .leading, spacing: 1) {
                                Text("Chapter-level items").font(.caption.weight(.medium)).foregroundStyle(theme.muted)
                                Counts(t: loose)
                            }
                            Spacer()
                        }
                        .padding(.leading, 42).padding(.trailing, 12).padding(.vertical, 7)
                    }
                }
                .padding(.bottom, 4)
            }
        }
    }

    @ViewBuilder private func lessonRow(_ l: Row, _ lt: Tally, indent: CGFloat) -> some View {
        let on = selLessons.contains(l.id)
        HStack(spacing: 8) {
            TickBox(state: on ? .on : .off) {
                if on { selLessons.remove(l.id) } else { selLessons.insert(l.id) }
                Feedback.play(.tick)
            }
            Button { router.paths[.study, default: []].append(.lesson(l.id, mistakes: false)) } label: {
                VStack(alignment: .leading, spacing: 2) {
                    Text(l["name"]).font(.subheadline.weight(.medium)).lineLimit(1)
                    Counts(t: lt)
                }
                .frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
        .padding(.leading, indent).padding(.trailing, 14).padding(.vertical, 8)
        .textDirection(l["name"])
    }

    // MARK: Floating selection bar

    private func selectionBar(
        scope: (lessons: [String], chapters: [String]),
        tally: Tally,
        allChapters: [Row], allLessons: [Row]
    ) -> some View {
        let deckCount = scope.chapters.count + scope.lessons.count
        let due = tally.due(for: selSource)
        let open = tally.open(for: selSource)
        let editing = editingPresetID.flatMap { id in presets.first { $0.id == id } }
        let counts = tally.counts(for: selSource)
        let deck = ReviewScope.multi(lessons: scope.lessons, chapters: scope.chapters, source: selSource, label: editing?.name)
        let step = StudyStep.next(counts)
        let emptyLabel: String = {
            switch selSource {
            case .flashcards: return "No flashcards in this selection"
            case .mistakes: return "No mistakes in this selection"
            case .all: return "Nothing in this selection"
            }
        }()
        return VStack(spacing: 12) {
            HStack(spacing: 8) {
                VStack(alignment: .leading, spacing: 1) {
                    Text(editing.map { "Editing “\($0.name)”" } ?? "\(deckCount) deck\(deckCount == 1 ? "" : "s") selected")
                        .font(.subheadline.weight(.semibold)).lineLimit(1)
                    Text("\(due) due · \(open) open" + (counts.mastered > 0 ? " · \(counts.mastered) mastered" : ""))
                        .font(.caption).monospacedDigit().foregroundStyle(theme.muted).lineLimit(1).minimumScaleFactor(0.8)
                }
                Spacer(minLength: 4)
                if let editing {
                    Button {
                        savePresets(presets.map {
                            $0.id == editing.id
                                ? ReviewPreset(id: $0.id, name: $0.name, lessons: scope.lessons, chapters: scope.chapters, source: selSource == .all ? nil : selSource)
                                : $0
                        })
                        clearSelection()
                    } label: {
                        Label("Update", systemImage: "bookmark.fill").font(.caption.weight(.semibold)).lineLimit(1)
                            .padding(.horizontal, 10).padding(.vertical, 6)
                            .background(theme.ink.opacity(0.08), in: Capsule())
                            .foregroundStyle(theme.ink)
                    }
                    .buttonStyle(.plain)
                } else {
                    Button {
                        let defaultName = suggestedPresetName(scope: scope, chapters: allChapters, lessons: allLessons)
                        presetSheet = .create(defaultName: defaultName)
                    } label: {
                        Label("Save preset", systemImage: "bookmark").font(.caption.weight(.semibold)).lineLimit(1)
                            .padding(.horizontal, 10).padding(.vertical, 6)
                            .background(theme.ink.opacity(0.08), in: Capsule())
                            .foregroundStyle(theme.ink)
                    }
                    .buttonStyle(.plain)
                }
                Button { clearSelection() } label: {
                    Image(systemName: "xmark.circle.fill").font(.title3).foregroundStyle(theme.muted)
                }
                .buttonStyle(.plain).accessibilityLabel("Clear selection")
            }

            Picker("Source", selection: $selSource) {
                Text("All").tag(ReviewScope.Source.all)
                Text("Cards").tag(ReviewScope.Source.flashcards)
                Text("Mistakes").tag(ReviewScope.Source.mistakes)
            }
            .pickerStyle(.segmented)

            if let step {
                HStack(spacing: 10) {
                    if step == .review && counts.open > counts.due { startButton(.all, counts, deck) }
                    if step != .practice && counts.mastered > 0 { startButton(.practice, counts, deck) }
                    startButton(step, counts, deck, main: true)
                }
                .animation(.snappy(duration: 0.25), value: step)
            } else {
                Text(emptyLabel)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(theme.muted)
                    .frame(maxWidth: .infinity).frame(height: 44)
                    .background(theme.ink.opacity(0.06), in: Capsule())
            }
        }
        .padding(16)
        .background {
            RoundedRectangle(cornerRadius: 24, style: .continuous)
                .fill(.ultraThinMaterial)
                .overlay(RoundedRectangle(cornerRadius: 24, style: .continuous)
                    .fill(theme.surface.opacity(theme.dark ? 0.90 : 0.72)))
        }
        .overlay(RoundedRectangle(cornerRadius: 24, style: .continuous)
            .strokeBorder(theme.dark ? theme.accent.opacity(0.16) : theme.ink.opacity(0.10), lineWidth: 0.7))
        .shadow(color: .black.opacity(theme.dark ? 0.45 : 0.12), radius: 16, y: 6)
        .padding(.horizontal, 12).padding(.bottom, 8)
    }

    private func startButton(_ step: StudyStep, _ counts: DeckCounts, _ deck: ReviewScope, main: Bool = false) -> some View {
        Button { router.review = deck.step(step) } label: {
            Text(step.label(counts)).font(.subheadline.weight(.semibold)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.75)
                .frame(maxWidth: .infinity).frame(height: 30)
        }
        .yexButton(prominent: main)
        .transition(.opacity)
    }

    // MARK: Tri-state selection helpers

    private func chapterCheckState(_ cid: String, lessons: [Row], hasLoose: Bool) -> CheckState {
        let total = lessons.count + (hasLoose ? 1 : 0)
        if total == 0 { return selChapters.contains(cid) ? .on : .off }
        let picked = lessons.filter { selLessons.contains($0.id) }.count + (hasLoose && selChapters.contains(cid) ? 1 : 0)
        if picked == 0 { return .off }
        return picked == total ? .on : .mixed
    }

    private func subjectCheckState(chapters: [Row], looseLessons: [Row], lessonsByChapter: [String: [Row]], tallies: Tallies) -> CheckState {
        var states = chapters.map { chapterCheckState($0.id, lessons: lessonsByChapter[$0.id] ?? [], hasLoose: tallies.chapterOnly[$0.id] != nil) }
        states += looseLessons.map { selLessons.contains($0.id) ? CheckState.on : .off }
        if states.isEmpty { return .off }
        if states.allSatisfy({ $0 == .on }) { return .on }
        if states.allSatisfy({ $0 == .off }) { return .off }
        return .mixed
    }

    private func toggleChapter(_ cid: String, state: CheckState, lessons: [Row]) {
        let select = state != .on
        if select {
            selChapters.insert(cid)
            for l in lessons { selLessons.insert(l.id) }
        } else {
            selChapters.remove(cid)
            for l in lessons { selLessons.remove(l.id) }
        }
        Feedback.play(.tick)
    }

    private func toggleSubject(state: CheckState, chapters: [Row], looseLessons: [Row], lessonsByChapter: [String: [Row]]) {
        let select = state != .on
        for c in chapters {
            if select { selChapters.insert(c.id) } else { selChapters.remove(c.id) }
            for l in lessonsByChapter[c.id] ?? [] {
                if select { selLessons.insert(l.id) } else { selLessons.remove(l.id) }
            }
        }
        for l in looseLessons {
            if select { selLessons.insert(l.id) } else { selLessons.remove(l.id) }
        }
        Feedback.play(.tick)
    }

    /// Mirrors desktop `selectionScope`: fully selected chapters are stored as chapter IDs (removing
    /// their lesson IDs) so lessons added to that chapter later are automatically included.
    private func selectionScope(
        chaptersBySubject: [String: [Row]],
        lessonsByChapter: [String: [Row]],
        tallies: Tallies
    ) -> (lessons: [String], chapters: [String]) {
        var chapters: [String] = []
        var covered = Set<String>()
        for list in chaptersBySubject.values {
            for c in list {
                let ls = lessonsByChapter[c.id] ?? []
                let hasLoose = tallies.chapterOnly[c.id] != nil
                let full = chapterCheckState(c.id, lessons: ls, hasLoose: hasLoose) == .on
                if full || (hasLoose && selChapters.contains(c.id)) {
                    chapters.append(c.id)
                    if full { for l in ls { covered.insert(l.id) } }
                }
            }
        }
        let lessons = selLessons.filter { !covered.contains($0) }.sorted()
        return (lessons, chapters)
    }

    private func suggestedPresetName(scope: (lessons: [String], chapters: [String]), chapters: [Row], lessons: [Row]) -> String {
        if scope.chapters.count == 1, scope.lessons.isEmpty, let c = chapters.first(where: { $0.id == scope.chapters[0] }) { return c["name"] }
        if scope.lessons.count == 1, scope.chapters.isEmpty, let l = lessons.first(where: { $0.id == scope.lessons[0] }) { return l["name"] }
        return ""
    }

    private func clearSelection() {
        selLessons = []; selChapters = []; selSource = .all; editingPresetID = nil
    }

    // MARK: Small subviews

    private struct TickBox: View {
        @Environment(\.theme) private var theme
        var state: CheckState
        var action: () -> Void
        var body: some View {
            Button(action: action) {
                ZStack {
                    RoundedRectangle(cornerRadius: 6, style: .continuous)
                        .fill(state == .off ? Color.clear : theme.accent)
                        .overlay(RoundedRectangle(cornerRadius: 6, style: .continuous)
                            .strokeBorder(state == .off ? theme.muted.opacity(0.45) : theme.accent, lineWidth: 1.5))
                        .frame(width: 21, height: 21)
                    if state == .on {
                        Image(systemName: "checkmark").font(.system(size: 11, weight: .bold))
                            .foregroundStyle(theme.dark ? theme.canvas : .white)
                    } else if state == .mixed {
                        Image(systemName: "minus").font(.system(size: 11, weight: .bold))
                            .foregroundStyle(theme.dark ? theme.canvas : .white)
                    }
                }
                .frame(width: 32, height: 32)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(state == .on ? "Selected" : state == .mixed ? "Partially selected" : "Not selected")
        }
    }

    private struct PresetNameSheet: View {
        var prompt: PresetPrompt
        var onSave: (String) -> Void
        @State private var name = ""
        @State private var loaded = false
        var body: some View {
            Sheet(title: {
                switch prompt { case .create: return "Save preset"; case .rename: return "Rename preset" }
            }(), save: {
                let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
                guard !trimmed.isEmpty else { return false }
                onSave(trimmed)
                return true
            }) {
                Section {
                    TextField("e.g. Organic Ch.1–2", text: $name).textDirection(name)
                } footer: {
                    Text("Presets sync with YEX on desktop automatically.")
                }
            }
            .onAppear {
                guard !loaded else { return }
                loaded = true
                switch prompt {
                case .create(let def): name = def
                case .rename(let p): name = p.name
                }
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
                let mastered = t.cardsMastered + t.mistakesMastered
                if mastered > 0 {
                    HStack(spacing: 3) { Moon(lit: 1, size: 9); Text("\(mastered)") }
                        .lineLimit(1).fixedSize()
                        .accessibilityElement(children: .ignore)
                        .accessibilityLabel("\(mastered) mastered")
                }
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
            .lineLimit(1).fixedSize(horizontal: true, vertical: false)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(due) of \(open) \(label) due")
        }
    }
}
