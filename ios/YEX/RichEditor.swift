import SwiftUI
import UIKit

/// Text edits for the formatting bar, kept pure so they are testable.
/// Each returns the range to replace, its replacement, and the selection afterwards (all UTF-16 based).
enum MDEdit {
    struct Change: Equatable { var range: NSRange; var text: String; var selection: NSRange }

    /// Wraps the selection in `prefix…suffix`, or unwraps it when it already is.
    static func wrap(_ source: String, _ sel: NSRange, _ prefix: String, _ suffix: String) -> Change {
        let ns = source as NSString
        let p = (prefix as NSString).length, s = (suffix as NSString).length
        let inner = ns.substring(with: sel)
        if sel.location >= p, sel.location + sel.length + s <= ns.length,
           ns.substring(with: NSRange(location: sel.location - p, length: p)) == prefix,
           ns.substring(with: NSRange(location: sel.location + sel.length, length: s)) == suffix {
            return Change(range: NSRange(location: sel.location - p, length: sel.length + p + s), text: inner,
                          selection: NSRange(location: sel.location - p, length: sel.length))
        }
        if inner.hasPrefix(prefix), inner.hasSuffix(suffix), (inner as NSString).length >= p + s, sel.length > 0 {
            let stripped = (inner as NSString).substring(with: NSRange(location: p, length: sel.length - p - s))
            return Change(range: sel, text: stripped, selection: NSRange(location: sel.location, length: (stripped as NSString).length))
        }
        return Change(range: sel, text: prefix + inner + suffix, selection: NSRange(location: sel.location + p, length: sel.length))
    }

    static let blockPrefix = #/^(#{1,6} |[-*+] \[[ xX]\] |[-*+] |\d+[.)] |> \[![\w-]+\][+-]? ?|> )/#

    /// Range of the whole lines touched by the selection.
    static func lineRange(_ source: String, _ sel: NSRange) -> NSRange { (source as NSString).lineRange(for: sel) }

    /// Toggles a line prefix (`- `, `- [ ] `, `1. `, `## `, `> [!tip] `) on every selected line, replacing other block prefixes.
    static func linePrefix(_ source: String, _ sel: NSRange, _ prefix: String) -> Change {
        let ns = source as NSString
        let range = lineRange(source, sel)
        let block = ns.substring(with: range)
        var lines = block.components(separatedBy: "\n")
        let trailing = block.hasSuffix("\n")
        if trailing { lines.removeLast() }
        let all = !lines.isEmpty && lines.allSatisfy { $0.hasPrefix(prefix) }
        var delta = 0
        let rewritten = lines.enumerated().map { idx, line -> String in
            var body = line
            var removed = 0
            if let m = line.prefixMatch(of: blockPrefix) {
                body = String(line[m.range.upperBound...])
                removed = (String(m.0) as NSString).length
            }
            let out = all ? body : prefix + body
            if idx == 0 { delta = (out as NSString).length - (line as NSString).length; _ = removed }
            return out
        }
        let text = rewritten.joined(separator: "\n") + (trailing ? "\n" : "")
        let newLength = (text as NSString).length
        let caret = max(range.location, min(sel.location + delta, range.location + newLength))
        let selection = sel.length == 0 ? NSRange(location: caret, length: 0)
            : NSRange(location: range.location, length: max(0, newLength - (trailing ? 1 : 0)))
        return Change(range: range, text: text, selection: selection)
    }

    /// Cycles the current line through #, ##, ###, plain.
    static func heading(_ source: String, _ sel: NSRange) -> Change {
        let line = (source as NSString).substring(with: lineRange(source, sel))
        let next = line.hasPrefix("# ") ? "## " : line.hasPrefix("## ") ? "### " : line.hasPrefix("### ") ? nil : "# "
        guard let next else {
            let current = line.prefixMatch(of: #/#{1,6} /#).map { String($0.0) } ?? "### "
            return linePrefix(source, sel, current)
        }
        return linePrefix(source, sel, next)
    }

    /// Inserts a block on its own line(s) at the caret, selecting `placeholder` inside it.
    static func insertBlock(_ source: String, _ sel: NSRange, _ block: String, placeholder: String) -> Change {
        let ns = source as NSString
        let line = ns.lineRange(for: NSRange(location: sel.location, length: 0))
        let lineText = ns.substring(with: line).trimmingCharacters(in: .newlines)
        let at = lineText.isEmpty ? line.location : line.location + line.length
        let needsBreak = at > 0 && at == ns.length && !source.hasSuffix("\n")
        let lead = needsBreak ? "\n" : ""
        let tail = at < ns.length || lineText.isEmpty ? "" : "\n"
        let text = lead + block + "\n" + tail
        let replace = NSRange(location: at, length: lineText.isEmpty ? line.length : 0)
        let local = (block as NSString).range(of: placeholder)
        let selection = local.location == NSNotFound ? NSRange(location: at + (text as NSString).length, length: 0)
            : NSRange(location: at + (lead as NSString).length + local.location, length: local.length)
        return Change(range: replace, text: text, selection: selection)
    }

    static func toggle(_ source: String, _ sel: NSRange) -> Change {
        insertBlock(source, sel, "<details open><summary>Toggle</summary>\n\nHidden content\n\n</details>", placeholder: "Toggle")
    }
    static func math(_ source: String, _ sel: NSRange) -> Change { wrap(source, sel, "$", "$") }
    static func highlight(_ source: String, _ sel: NSRange, tint: String) -> Change {
        tint == "butter" ? wrap(source, sel, "==", "==") : wrap(source, sel, "<mark data-tint=\"\(tint)\">", "</mark>")
    }
    static func color(_ source: String, _ sel: NSRange, _ key: String) -> Change { wrap(source, sel, "<span data-color=\"\(key)\">", "</span>") }
    static func callout(_ source: String, _ sel: NSRange, tag: String) -> Change { linePrefix(source, sel, "> [!\(tag)] ") }
}

extension NSAttributedString.Key {
    /// A `Decoration` drawn in the space reserved by a run of hidden syntax (bullets, checkboxes, rendered math).
    static let yexDecoration = NSAttributedString.Key("yexDecoration")
    static let yexCallout = NSAttributedString.Key("yexCallout")
    static let yexQuote = NSAttributedString.Key("yexQuote")
    static let yexRule = NSAttributedString.Key("yexRule")
    static let yexMark = NSAttributedString.Key("yexMark")
    static let yexHidden = NSAttributedString.Key("yexHidden")
    static let yexDecoratedTail = NSAttributedString.Key("yexDecoratedTail")
    static let yexMath = NSAttributedString.Key("yexMath")
    /// UTF-16 offset of the `[ ]` state character of a checklist item.
    static let yexCheckbox = NSAttributedString.Key("yexCheckbox")
}

final class Decoration: NSObject {
    let content: Any
    let width: CGFloat
    let rtl: Bool
    init(_ content: Any, width: CGFloat, rtl: Bool) { self.content = content; self.width = width; self.rtl = rtl }
}

/// Draws callout boxes, quote bars, rules, bullets, checkboxes and rendered math for the formatted editor.
final class DecoratingLayoutManager: NSLayoutManager, NSLayoutManagerDelegate {
    override init() {
        super.init()
        delegate = self
    }
    required init?(coder: NSCoder) {
        super.init(coder: coder)
        delegate = self
    }

    func layoutManager(_ layoutManager: NSLayoutManager, shouldGenerateGlyphs glyphs: UnsafePointer<CGGlyph>,
                       properties props: UnsafePointer<NSLayoutManager.GlyphProperty>, characterIndexes charIndexes: UnsafePointer<Int>,
                       font aFont: UIFont, forGlyphRange glyphRange: NSRange) -> Int {
        guard let storage = layoutManager.textStorage, glyphRange.length > 0 else { return 0 }
        var changed = false
        for i in 0..<glyphRange.length {
            let idx = charIndexes[i]
            if idx < storage.length, storage.attribute(.yexDecoratedTail, at: idx, effectiveRange: nil) != nil {
                changed = true
                break
            }
        }
        guard changed else { return 0 }
        var newProps = Array(UnsafeBufferPointer(start: props, count: glyphRange.length))
        for i in 0..<glyphRange.length {
            let idx = charIndexes[i]
            if idx < storage.length, storage.attribute(.yexDecoratedTail, at: idx, effectiveRange: nil) != nil {
                newProps[i] = .null
            }
        }
        layoutManager.setGlyphs(glyphs, properties: &newProps, characterIndexes: charIndexes, font: aFont, forGlyphRange: glyphRange)
        return glyphRange.length
    }

    func layoutManager(_ layoutManager: NSLayoutManager, shouldBreakLineByWordBeforeCharacterAt charIndex: Int) -> Bool {
        guard let storage = layoutManager.textStorage, charIndex > 0, charIndex < storage.length else { return true }
        if storage.attribute(.yexDecoratedTail, at: charIndex, effectiveRange: nil) != nil { return false }
        if storage.attribute(.yexHidden, at: charIndex, effectiveRange: nil) != nil,
           storage.attribute(.yexHidden, at: charIndex - 1, effectiveRange: nil) != nil { return false }
        return true
    }
    override func drawBackground(forGlyphRange glyphsToShow: NSRange, at origin: CGPoint) {
        super.drawBackground(forGlyphRange: glyphsToShow, at: origin)
        guard let storage = textStorage, storage.length > 0 else { return }
        let full = NSRange(location: 0, length: storage.length)
        let chars = characterRange(forGlyphRange: glyphsToShow, actualGlyphRange: nil)
        for key in [NSAttributedString.Key.yexCallout, .yexQuote, .yexRule] {
            var seen = Set<Int>()
            storage.enumerateAttribute(key, in: chars) { value, range, _ in
                guard let color = value as? UIColor else { return }
                var whole = NSRange()
                _ = storage.attribute(key, at: range.location, longestEffectiveRange: &whole, in: full)
                guard seen.insert(whole.location).inserted else { return }
                var rect = CGRect.null
                enumerateLineFragments(forGlyphRange: glyphRange(forCharacterRange: whole, actualCharacterRange: nil)) { r, _, _, _, _ in
                    rect = rect.union(r)
                }
                guard !rect.isNull else { return }
                rect = rect.offsetBy(dx: origin.x, dy: origin.y)
                color.setFill()
                switch key {
                case .yexCallout:
                    UIBezierPath(roundedRect: rect.insetBy(dx: 0, dy: 1), cornerRadius: 12).fill()
                case .yexQuote:
                    UIBezierPath(roundedRect: CGRect(x: rect.minX + 1, y: rect.minY + 3, width: 3, height: max(rect.height - 6, 4)), cornerRadius: 1.5).fill()
                default:
                    UIBezierPath(rect: CGRect(x: rect.minX, y: rect.midY - 0.5, width: rect.width, height: 1)).fill()
                }
            }
        }
        drawMarks(in: chars, at: origin)
    }

    /// Highlights as marker strokes, one for each line they run over. Measured from the baseline, so the space around a
    /// paragraph is never coloured.
    private func drawMarks(in chars: NSRange, at origin: CGPoint) {
        guard let storage = textStorage, let container = textContainers.first, let ctx = UIGraphicsGetCurrentContext() else { return }
        let full = NSRange(location: 0, length: storage.length)
        var seen = Set<Int>()
        storage.enumerateAttribute(.yexMark, in: chars) { value, range, _ in
            guard let color = value as? UIColor else { return }
            var whole = NSRange()
            _ = storage.attribute(.yexMark, at: range.location, longestEffectiveRange: &whole, in: full)
            guard seen.insert(whole.location).inserted else { return }
            var em: CGFloat = 0
            storage.enumerateAttribute(.font, in: whole) { font, _, _ in
                if let font = font as? UIFont { em = max(em, font.pointSize) }
            }
            guard em > 1 else { return }
            let over = MarkerStroke.overhang * em
            let marked = self.glyphRange(forCharacterRange: whole, actualCharacterRange: nil)
            self.enumerateLineFragments(forGlyphRange: marked) { fragment, _, _, line, _ in
                let part = NSIntersectionRange(line, marked)
                guard part.length > 0 else { return }
                let baseline = fragment.minY + self.location(forGlyphAt: part.location).y
                let none = NSRange(location: NSNotFound, length: 0)
                self.enumerateEnclosingRects(forGlyphRange: part, withinSelectedGlyphRange: none, in: container) { words, _ in
                    guard words.width > 1 else { return }
                    // The view cuts off what leaves it, so a stroke at the edge ends there with its shape intact.
                    let left = max(0, words.minX - over)
                    let right = min(container.size.width, words.maxX + over)
                    guard right > left else { return }
                    let stroke = CGRect(x: left + origin.x, y: baseline - em * 0.92 + origin.y, width: right - left, height: em * 1.2)
                    MarkerStroke.draw(stroke, em: em, color: color, in: ctx)
                }
            }
        }
    }

    override func drawGlyphs(forGlyphRange glyphsToShow: NSRange, at origin: CGPoint) {
        super.drawGlyphs(forGlyphRange: glyphsToShow, at: origin)
        guard let storage = textStorage, storage.length > 0 else { return }
        let chars = characterRange(forGlyphRange: glyphsToShow, actualGlyphRange: nil)
        storage.enumerateAttribute(.yexDecoration, in: chars) { value, range, _ in
            guard let deco = value as? Decoration else { return }
            let glyph = glyphIndexForCharacter(at: range.location)
            let fragment = lineFragmentRect(forGlyphAt: glyph, effectiveRange: nil)
            let pos = location(forGlyphAt: glyph)
            let baseline = origin.y + fragment.minY + pos.y
            let x = origin.x + fragment.minX + pos.x
            let body = MarkdownStyler.baseFont()
            if let s = deco.content as? NSAttributedString {
                let font = s.length > 0 ? s.attribute(.font, at: 0, effectiveRange: nil) as? UIFont : nil
                s.draw(at: CGPoint(x: deco.rtl ? x + deco.width - s.size().width : x, y: baseline - (font ?? body).ascender))
            } else if let img = deco.content as? UIImage {
                let ix = deco.rtl ? x + deco.width - img.size.width : x
                img.draw(at: CGPoint(x: ix, y: baseline - body.capHeight / 2 - img.size.height / 2))
            }
        }
    }
}

/// Live Markdown styling for the editor. Only attributes change; the characters are never touched, so saving is lossless.
/// With `formatted`, Markdown syntax is hidden and bullets, checkboxes, callouts and math are drawn instead (Craft-style).
enum MarkdownStyler {
    struct Palette {
        var ink: UIColor, muted: UIColor, marker: UIColor, accent: UIColor
        var dark: Bool
        var tint: (String) -> UIColor
        var tintInk: (String) -> UIColor
        init(theme: Theme) {
            ink = UIColor(theme.ink)
            muted = UIColor(theme.ink.opacity(0.55))
            marker = UIColor(theme.ink.opacity(0.3))
            accent = UIColor(theme.accent)
            dark = theme.dark
            tint = { UIColor(theme.tint($0)) }
            tintInk = { UIColor(theme.tintInk($0)) }
        }
    }
    private static func rx(_ p: String, _ o: NSRegularExpression.Options = []) -> NSRegularExpression { try! NSRegularExpression(pattern: p, options: o) }
    private static let bold = rx(#"\*\*(?=\S)(.+?)(?<=\S)\*\*"#)
    private static let italic = rx(#"(?<![*\w])\*(?=[^\s*])(.+?)(?<=[^\s*])\*(?![*\w])|(?<![_\w])_(?=\S)(.+?)(?<=\S)_(?![_\w])"#)
    private static let highlight = rx(#"==(?![\s=])([^\n]*?[^\s=])==(?!=)"#)
    private static let mark = rx(#"(<mark(?:\s+data-tint=["'](#[0-9a-fA-F]{6}|[a-zA-Z]+)["'])?[^>]*>)(.+?)(</mark>)"#, [.caseInsensitive])
    private static let color = rx(#"(<span\s+data-color=["'](#[0-9a-fA-F]{6}|[a-zA-Z]+)["']>)(.+?)(</span>)"#, [.caseInsensitive])
    private static let simple = rx(#"(<(u|sub|sup)>)(.+?)(</\2>)"#, [.caseInsensitive])
    private static let code = rx(#"`[^`\n]+`"#)
    private static let math = rx(#"\$(?!\$)(?!\s)[^$\n]*?(?:[^\s\\]|[\\^_=][^$\n]*?\s+)\$(?!\d)"#)
    private static let cloze = rx(#"\{\{(?:[^{}]|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})+\}\}"#)
    private static let link = rx(#"\[([^\]\n]+)\]\(([^)\s]+)\)"#)
    private static let tags = rx(#"</?(details|summary)[^>]*>"#, [.caseInsensitive])
    /// Formatting left with nothing inside after a deletion, removed so no invisible syntax lingers.
    static let emptyPairs = rx(#"(?<!\*)\*\*\*\*(?!\*)|(?<!=)====(?!=)|<mark[^>]*></mark>|<span[^>]*></span>|<(u|sub|sup)></\1>"#, [.caseInsensitive])
    static let hiddenFont = UIFont.systemFont(ofSize: 0.01)

    static func baseFont(_ size: CGFloat? = nil) -> UIFont {
        let body = UIFont.preferredFont(forTextStyle: .body)
        return size.map { body.withSize($0) } ?? body
    }
    private static func font(_ base: UIFont, adding traits: UIFontDescriptor.SymbolicTraits) -> UIFont {
        guard let d = base.fontDescriptor.withSymbolicTraits(base.fontDescriptor.symbolicTraits.union(traits)) else { return base }
        return UIFont(descriptor: d, size: base.pointSize)
    }
    /// Same sizes as the rendered note headings (title2 / title3 / headline).
    static func headingFont(_ level: Int, base: UIFont) -> UIFont {
        let scale = base.pointSize / baseFont().pointSize
        switch level {
        case 1: return font(UIFont.preferredFont(forTextStyle: .title2).withSize(UIFont.preferredFont(forTextStyle: .title2).pointSize * scale), adding: .traitBold)
        case 2: return UIFont.systemFont(ofSize: UIFont.preferredFont(forTextStyle: .title3).pointSize * scale, weight: .semibold)
        default: return UIFont.systemFont(ofSize: base.pointSize, weight: .semibold)
        }
    }
    static func renderedMath(_ latex: String, size: CGFloat, color: UIColor) -> NSAttributedString {
        let out = NSMutableAttributedString()
        let serif = UIFont.systemFont(ofSize: size).fontDescriptor.withDesign(.serif)
        for piece in MathText.render(latex) {
            let s = piece.shift == 0 ? size : size * 0.7
            var attrs: [NSAttributedString.Key: Any] = [.font: serif.map { UIFont(descriptor: $0, size: s) } ?? UIFont.systemFont(ofSize: s), .foregroundColor: color]
            if piece.shift != 0 { attrs[.baselineOffset] = piece.shift > 0 ? size * 0.38 : -size * 0.2 }
            out.append(NSAttributedString(string: piece.text, attributes: attrs))
        }
        return out
    }

    static func style(_ storage: NSMutableAttributedString, palette p: Palette, active: NSRange? = nil, formatted: Bool = false, base: UIFont = baseFont(), maxWidth: CGFloat = 350) {
        let ns = storage.string as NSString
        let full = NSRange(location: 0, length: ns.length)
        let para = NSMutableParagraphStyle()
        para.baseWritingDirection = .leftToRight
        para.alignment = .left
        para.lineSpacing = 3
        para.paragraphSpacing = formatted ? 6 : 4
        let paraRTL = NSMutableParagraphStyle()
        paraRTL.setParagraphStyle(para)
        paraRTL.baseWritingDirection = .rightToLeft
        paraRTL.alignment = .right
        storage.setAttributes([.font: base, .foregroundColor: p.ink, .paragraphStyle: para], range: full)
        var hidden: [NSRange] = []
        func dim(_ r: NSRange) {
            guard r.location != NSNotFound, r.length > 0 else { return }
            if formatted { hidden.append(r); return }
            let isActive = active.map { NSIntersectionRange(ns.lineRange(for: $0), r).length > 0 } ?? false
            storage.addAttribute(.foregroundColor, value: isActive ? p.muted : p.marker, range: r)
        }
        func decorate(_ r: NSRange, _ content: Any, width: CGFloat) {
            guard r.length > 0 else { return }
            hidden.append(r)
            let rtl = isRTL(ns.substring(with: ns.lineRange(for: r)))
            let head = NSRange(location: r.location, length: 1)
            storage.addAttribute(.yexDecoration, value: Decoration(content, width: width, rtl: rtl), range: head)
            storage.addAttribute(.kern, value: width, range: head)
            if r.length > 1 {
                storage.addAttribute(.yexDecoratedTail, value: true, range: NSRange(location: r.location + 1, length: r.length - 1))
            }
        }
        func addTrait(_ traits: UIFontDescriptor.SymbolicTraits, _ r: NSRange) {
            storage.enumerateAttribute(.font, in: r) { value, sub, _ in
                storage.addAttribute(.font, value: font((value as? UIFont) ?? base, adding: traits), range: sub)
            }
        }
        func caretInside(_ r: NSRange) -> Bool {
            guard let a = active else { return false }
            return a.length == 0 ? (a.location > r.location && a.location < NSMaxRange(r)) : NSIntersectionRange(a, r).length > 0
        }

        var calloutTint: String?
        var inMath = false
        ns.enumerateSubstrings(in: full, options: [.byLines, .substringNotRequired]) { _, line, enclosing, _ in
            let text = ns.substring(with: line)
            let trimmed = text.trimmingCharacters(in: .whitespaces)
            let rtl = isRTL(text)
            if rtl { storage.addAttribute(.paragraphStyle, value: paraRTL, range: enclosing) }
            if trimmed == "$$" || (trimmed.hasPrefix("$$") && trimmed.hasSuffix("$$") && trimmed.count > 4) || inMath {
                if trimmed == "$$" { inMath.toggle() }
                storage.addAttributes([.font: UIFont.monospacedSystemFont(ofSize: base.pointSize * 0.92, weight: .regular),
                                       .foregroundColor: p.tintInk("teal")], range: line)
                return
            }
            if formatted && trimmed.isEmpty {
                let gap = NSMutableParagraphStyle()
                gap.minimumLineHeight = 6
                gap.maximumLineHeight = 6
                storage.addAttributes([.font: base.withSize(5), .paragraphStyle: gap], range: enclosing)
                calloutTint = nil
                return
            }
            if let m = text.prefixMatch(of: #/(#{1,6}) /#) {
                let level = m.1.count
                let size = base.pointSize * (level == 1 ? 1.5 : level == 2 ? 1.28 : level == 3 ? 1.12 : 1)
                storage.addAttribute(.font, value: formatted ? headingFont(level, base: base) : font(base.withSize(size), adding: .traitBold), range: line)
                dim(NSRange(location: line.location, length: level + 1))
            }
            if trimmed.hasPrefix(">") {
                var header = false
                if let m = trimmed.prefixMatch(of: #/(?i)>[ \t]*\[!([a-z][\w-]*)\]/#) { calloutTint = MD.normalizeTint(String(m.1)); header = true }
                let tint = calloutTint ?? "sand"
                var prefix = 0
                if let m = text.prefixMatch(of: #/\s*>[ \t]*(\[![\w-]+\][+-]?)?[ \t]*/#) {
                    let r = NSRange(m.range, in: text)
                    prefix = r.location + r.length
                    dim(NSRange(location: line.location + r.location, length: r.length))
                }
                if formatted {
                    let ps = NSMutableParagraphStyle()
                    ps.setParagraphStyle(rtl ? paraRTL : para)
                    ps.firstLineHeadIndent = 14
                    ps.headIndent = 14
                    ps.tailIndent = -14
                    ps.paragraphSpacing = 2
                    storage.addAttribute(.paragraphStyle, value: ps, range: enclosing)
                    if calloutTint != nil {
                        storage.addAttribute(.yexCallout, value: p.tint(tint).withAlphaComponent(p.dark ? 0.16 : 0.13), range: enclosing)
                        if header { addTrait(.traitBold, NSRange(location: line.location + prefix, length: line.length - prefix)) }
                    } else {
                        storage.addAttribute(.yexQuote, value: p.ink.withAlphaComponent(0.18), range: enclosing)
                        storage.addAttribute(.foregroundColor, value: p.muted, range: line)
                    }
                } else {
                    storage.addAttribute(.backgroundColor, value: p.tint(tint).withAlphaComponent(calloutTint == nil ? 0.08 : 0.13), range: line)
                    if calloutTint == nil { storage.addAttribute(.foregroundColor, value: p.muted, range: line) }
                }
            } else { calloutTint = nil }
            if let m = text.prefixMatch(of: #/(\s*)([-*+]) \[([ xX])\] /#) {
                let r = NSRange(m.range, in: text)
                let indent = (String(m.1) as NSString).length
                let marker = NSRange(location: line.location + indent, length: r.length - indent)
                let done = m.3 != " "
                if formatted {
                    let cfg = UIImage.SymbolConfiguration(pointSize: base.pointSize * 0.95, weight: .regular)
                    if let img = UIImage(systemName: done ? "checkmark.square.fill" : "square", withConfiguration: cfg)?
                        .withTintColor(done ? p.accent : p.muted, renderingMode: .alwaysOriginal) {
                        decorate(marker, img, width: img.size.width + 8)
                    }
                    storage.addAttribute(.yexCheckbox, value: marker.location + 3, range: marker)
                } else {
                    storage.addAttribute(.foregroundColor, value: p.accent, range: NSRange(location: line.location + r.location, length: r.length))
                }
                if done {
                    let body = NSRange(location: line.location + r.length, length: line.length - r.length)
                    storage.addAttributes([.strikethroughStyle: NSUnderlineStyle.single.rawValue, .foregroundColor: p.muted], range: body)
                }
            } else if formatted, let m = text.prefixMatch(of: #/(\s*)([-*+]) /#) {
                let indent = (String(m.1) as NSString).length
                let marker = NSRange(location: line.location + indent, length: 2)
                let glyph = NSAttributedString(string: (indent / 2) % 2 == 0 ? "•" : "◦", attributes: [.font: base, .foregroundColor: p.muted])
                decorate(marker, glyph, width: 18)
            } else if let m = text.prefixMatch(of: #/\s*([-*+]|\d+[.)]) /#) {
                let r = NSRange(m.range, in: text)
                storage.addAttribute(.foregroundColor, value: formatted ? p.muted : p.accent, range: NSRange(location: line.location + r.location, length: r.length))
            }
            if trimmed == "---" || trimmed == "***" || trimmed == "___" {
                dim(line)
                if formatted {
                    let ps = NSMutableParagraphStyle()
                    ps.minimumLineHeight = 18
                    storage.addAttributes([.yexRule: p.ink.withAlphaComponent(0.12), .paragraphStyle: ps], range: enclosing)
                }
            }
        }

        bold.enumerateMatches(in: storage.string, range: full) { m, _, _ in
            guard let r = m?.range else { return }
            addTrait(.traitBold, r)
            dim(NSRange(location: r.location, length: 2)); dim(NSRange(location: r.location + r.length - 2, length: 2))
        }
        italic.enumerateMatches(in: storage.string, range: full) { m, _, _ in
            guard let r = m?.range else { return }
            addTrait(.traitItalic, r)
            dim(NSRange(location: r.location, length: 1)); dim(NSRange(location: r.location + r.length - 1, length: 1))
        }
        /// Formatted notes draw a marker stroke (`drawMarks`); Markdown source keeps a plain background.
        func highlightWords(_ key: String, _ r: NSRange) {
            let color: UIColor
            if MD.isHex(key), let v = UInt32(key.dropFirst(), radix: 16) {
                color = UIColor(Color(hex: v)).withAlphaComponent(formatted ? (p.dark ? 0.46 : 0.55) : 0.35)
            } else {
                let k = MD.tintKeys.contains(key.lowercased()) ? key.lowercased() : "butter"
                let strength: Double = formatted ? MarkerStroke.fullest * MD.markStrength(k, dark: p.dark) : 0.42 * MD.markStrength(k, dark: false)
                color = p.tint(k).withAlphaComponent(CGFloat(strength))
            }
            storage.addAttribute(formatted ? .yexMark : .backgroundColor, value: color, range: r)
        }
        highlight.enumerateMatches(in: storage.string, range: full) { m, _, _ in
            guard let m else { return }
            highlightWords("butter", m.range(at: 1))
            dim(NSRange(location: m.range.location, length: 2)); dim(NSRange(location: m.range.location + m.range.length - 2, length: 2))
        }
        mark.enumerateMatches(in: storage.string, range: full) { m, _, _ in
            guard let m else { return }
            let key = m.range(at: 2).location == NSNotFound ? "butter" : ns.substring(with: m.range(at: 2))
            highlightWords(key, m.range(at: 3))
            dim(m.range(at: 1)); dim(m.range(at: 4))
        }
        color.enumerateMatches(in: storage.string, range: full) { m, _, _ in
            guard let m else { return }
            let key = ns.substring(with: m.range(at: 2)).lowercased()
            let c: UIColor = key == "muted" ? p.muted : MD.isHex(key) ? UIColor(MD.hex(key) ?? .primary) : p.tintInk(key)
            storage.addAttribute(.foregroundColor, value: c, range: m.range(at: 3))
            dim(m.range(at: 1)); dim(m.range(at: 4))
        }
        simple.enumerateMatches(in: storage.string, range: full) { m, _, _ in
            guard let m else { return }
            switch ns.substring(with: m.range(at: 2)).lowercased() {
            case "u": storage.addAttribute(.underlineStyle, value: NSUnderlineStyle.single.rawValue, range: m.range(at: 3))
            case "sub": storage.addAttribute(.baselineOffset, value: -3, range: m.range(at: 3))
            default: storage.addAttribute(.baselineOffset, value: 5, range: m.range(at: 3))
            }
            dim(m.range(at: 1)); dim(m.range(at: 4))
        }
        tags.enumerateMatches(in: storage.string, range: full) { m, _, _ in if let r = m?.range { dim(r) } }
        link.enumerateMatches(in: storage.string, range: full) { m, _, _ in
            guard let m else { return }
            storage.addAttribute(.foregroundColor, value: p.accent, range: m.range(at: 1))
            if formatted {
                storage.addAttribute(.underlineStyle, value: NSUnderlineStyle.single.rawValue, range: m.range(at: 1))
                dim(NSRange(location: m.range.location, length: 1))
                let end = NSMaxRange(m.range(at: 1))
                dim(NSRange(location: end, length: NSMaxRange(m.range) - end))
            } else {
                dim(m.range(at: 2))
            }
        }
        math.enumerateMatches(in: storage.string, range: full) { m, _, _ in
            guard let r = m?.range else { return }
            if formatted && !caretInside(r) {
                let currentFont = (storage.attribute(.font, at: r.location, effectiveRange: nil) as? UIFont) ?? base
                let currentColor = (storage.attribute(.foregroundColor, at: r.location, effectiveRange: nil) as? UIColor) ?? p.ink
                let latex = ns.substring(with: NSRange(location: r.location + 1, length: r.length - 2))
                var fontSize = currentFont.pointSize
                var shown = renderedMath(latex, size: fontSize, color: currentColor)
                let ps = storage.attribute(.paragraphStyle, at: r.location, effectiveRange: nil) as? NSParagraphStyle
                let inset = (ps?.firstLineHeadIndent ?? 0) + abs(ps?.tailIndent ?? 0)
                let limit = max(80, maxWidth - inset - 14)
                if shown.size().width + 2 > limit {
                    fontSize = max(11, fontSize * (limit / (shown.size().width + 2)))
                    shown = renderedMath(latex, size: fontSize, color: currentColor)
                }
                decorate(r, shown, width: ceil(shown.size().width) + 2)
                storage.addAttribute(.yexMath, value: true, range: r)
            } else {
                storage.addAttributes([.font: UIFont.monospacedSystemFont(ofSize: base.pointSize * 0.92, weight: .regular),
                                       .foregroundColor: p.tintInk("teal")], range: r)
                if formatted { storage.addAttribute(.backgroundColor, value: p.tint("teal").withAlphaComponent(0.12), range: r) }
            }
        }
        cloze.enumerateMatches(in: storage.string, range: full) { m, _, _ in
            guard let r = m?.range else { return }
            storage.addAttribute(.backgroundColor, value: p.tint("lilac").withAlphaComponent(0.16), range: r)
        }
        code.enumerateMatches(in: storage.string, range: full) { m, _, _ in
            guard let r = m?.range else { return }
            storage.addAttributes([.font: UIFont.monospacedSystemFont(ofSize: base.pointSize * 0.9, weight: .regular),
                                   .backgroundColor: p.ink.withAlphaComponent(0.06)], range: r)
            if formatted { dim(NSRange(location: r.location, length: 1)); dim(NSRange(location: NSMaxRange(r) - 1, length: 1)) }
        }
        if formatted {
            // Pad the first and last line of each callout/quote so the box has breathing room.
            for key in [NSAttributedString.Key.yexCallout, .yexQuote] {
                storage.enumerateAttribute(key, in: full) { value, r, _ in
                    guard value != nil else { return }
                    let first = ns.paragraphRange(for: NSRange(location: r.location, length: 0))
                    let last = ns.paragraphRange(for: NSRange(location: max(r.location, NSMaxRange(r) - 1), length: 0))
                    for (pr, before) in [(first, true), (last, false)] {
                        guard let cur = storage.attribute(.paragraphStyle, at: pr.location, effectiveRange: nil) as? NSParagraphStyle,
                              let ps = cur.mutableCopy() as? NSMutableParagraphStyle else { continue }
                        if before { ps.paragraphSpacingBefore = 8 } else { ps.paragraphSpacing = 8 }
                        storage.addAttribute(.paragraphStyle, value: ps, range: pr)
                    }
                }
            }
        }
        for r in hidden where NSMaxRange(r) <= ns.length {
            storage.addAttributes([.font: hiddenFont, .foregroundColor: UIColor.clear, .yexHidden: true], range: r)
            storage.removeAttribute(.backgroundColor, range: r)
            storage.removeAttribute(.underlineStyle, range: r)
            storage.removeAttribute(.strikethroughStyle, range: r)
        }
    }
}

/// Craft-style editor. The note stays Markdown underneath (every byte round-trips), but with `formatted` the syntax is hidden:
/// you edit bold, highlights, headings, lists, checklists, callouts and math as they look, with a formatting bar above the keyboard.
struct RichTextEditor: View {
    @Binding var text: String
    var placeholder = "Start writing…"
    var minHeight: CGFloat = 120
    var focusOnAppear = false
    var formatted = false
    var base: UIFont = MarkdownStyler.baseFont()
    /// Bump to move the cursor to the end and show the keyboard.
    var focusToken = 0
    var onFocus: ((Bool) -> Void)? = nil
    @Environment(\.theme) private var theme
    var body: some View {
        RichTextView(text: $text, palette: .init(theme: theme), theme: theme, focusOnAppear: focusOnAppear, minHeight: minHeight,
                     formatted: formatted, base: base, focusToken: focusToken, onFocus: onFocus)
            .overlay(alignment: .topLeading) {
                if text.isEmpty {
                    Text(placeholder).font(Font(base)).foregroundStyle(theme.muted)
                        .padding(.top, formatted ? 2 : 8).padding(.leading, formatted ? 0 : 5).allowsHitTesting(false)
                }
            }
    }
}

private final class YEXTextView: UITextView {
    var onWidthChange: ((CGFloat) -> Void)?
    private var lastWidth: CGFloat = 0
    override var intrinsicContentSize: CGSize {
        let fit = sizeThatFits(CGSize(width: bounds.width > 0 ? bounds.width : 320, height: .greatestFiniteMagnitude))
        return CGSize(width: UIView.noIntrinsicMetric, height: fit.height)
    }
    override func layoutSubviews() {
        super.layoutSubviews()
        if bounds.width > 0, abs(bounds.width - lastWidth) > 1 {
            lastWidth = bounds.width
            onWidthChange?(bounds.width)
        }
        invalidateIntrinsicContentSize()
    }
}

private struct RichTextView: UIViewRepresentable {
    @Binding var text: String
    var palette: MarkdownStyler.Palette
    var theme: Theme
    var focusOnAppear: Bool
    var minHeight: CGFloat = 0
    var formatted = false
    var base: UIFont = MarkdownStyler.baseFont()
    var focusToken = 0
    var onFocus: ((Bool) -> Void)?

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> UITextView {
        let view: YEXTextView
        if formatted {
            let storage = NSTextStorage()
            let layout = DecoratingLayoutManager()
            storage.addLayoutManager(layout)
            let container = NSTextContainer(size: CGSize(width: 0, height: CGFloat.greatestFiniteMagnitude))
            container.widthTracksTextView = true
            container.lineFragmentPadding = 0
            layout.addTextContainer(container)
            view = YEXTextView(frame: .zero, textContainer: container)
            view.textContainerInset = UIEdgeInsets(top: 2, left: 0, bottom: 2, right: 0)
            let tap = UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.tapped(_:)))
            tap.delegate = context.coordinator
            view.addGestureRecognizer(tap)
        } else {
            view = YEXTextView()
            view.textContainerInset = UIEdgeInsets(top: 8, left: 0, bottom: 8, right: 0)
        }
        view.delegate = context.coordinator
        view.isScrollEnabled = false
        view.backgroundColor = .clear
        view.smartQuotesType = .no
        view.smartDashesType = .no
        view.smartInsertDeleteType = .no
        view.adjustsFontForContentSizeCategory = true
        view.keyboardDismissMode = .interactive
        view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        view.text = text
        context.coordinator.view = view
        view.onWidthChange = { [weak c = context.coordinator] _ in c?.restyle() }
        context.coordinator.restyle()
        view.inputAccessoryView = context.coordinator.makeBar()
        if focusOnAppear { DispatchQueue.main.async { view.becomeFirstResponder() } }
        return view
    }

    func updateUIView(_ view: UITextView, context: Context) {
        let c = context.coordinator
        c.parent = self
        // A binding read during the same runloop as a keystroke can still return an earlier value; never echo it back.
        let echo = view.isFirstResponder && (c.emitted.contains(text)
            || text.trimmingCharacters(in: .whitespaces) == (view.text ?? "").trimmingCharacters(in: .whitespaces))
        if view.text != text, !echo {
            let sel = view.selectedRange
            view.text = text
            let len = (text as NSString).length
            view.selectedRange = NSRange(location: min(sel.location, len), length: 0)
            c.restyle()
            view.invalidateIntrinsicContentSize()
        } else if c.styledDark != theme.dark {
            c.restyle()
        }
        if focusToken != c.focusToken {
            c.focusToken = focusToken
            if focusToken > 0 {
                DispatchQueue.main.async {
                    view.becomeFirstResponder()
                    view.selectedRange = NSRange(location: (view.text as NSString).length, length: 0)
                }
            }
        }
        c.host?.rootView = c.barView()
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: UITextView, context: Context) -> CGSize? {
        let width = proposal.width ?? 320
        let fit = uiView.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude))
        return CGSize(width: width, height: max(fit.height, minHeight))
    }

    @MainActor final class Coordinator: NSObject, UITextViewDelegate, UIGestureRecognizerDelegate {
        var parent: RichTextView
        weak var view: UITextView?
        var host: UIHostingController<FormatBar>?
        var styledDark: Bool?
        var focusToken = 0
        var emitted: [String] = []
        private var styling = false
        private var snapping = false
        init(_ parent: RichTextView) { self.parent = parent }

        func restyle() {
            guard let view, !styling else { return }
            styling = true
            let sel = view.selectedRange
            view.textStorage.beginEditing()
            let width = view.bounds.width > 0 ? view.bounds.width : 350
            MarkdownStyler.style(view.textStorage, palette: parent.palette, active: view.isFirstResponder ? sel : nil,
                                 formatted: parent.formatted, base: parent.base, maxWidth: width)
            view.textStorage.endEditing()
            view.selectedRange = sel
            view.typingAttributes = [.font: parent.base, .foregroundColor: parent.palette.ink]
            styledDark = parent.theme.dark
            styling = false
        }
        func textViewDidChange(_ textView: UITextView) {
            if parent.formatted, textView.markedTextRange == nil { removeEmptyFormatting(textView) }
            if textView.markedTextRange == nil { restyle() }
            let now = textView.text ?? ""
            if parent.text != now {
                emitted.append(now)
                if emitted.count > 12 { emitted.removeFirst() }
                parent.text = now
            }
            textView.invalidateIntrinsicContentSize()
        }
        func textViewDidChangeSelection(_ textView: UITextView) {
            guard textView.markedTextRange == nil, !styling, !snapping else { return }
            restyle()
            if parent.formatted { snapOutOfHiddenSyntax(textView) }
        }
        func textViewDidBeginEditing(_ textView: UITextView) { restyle(); parent.onFocus?(true) }
        func textViewDidEndEditing(_ textView: UITextView) { restyle(); parent.onFocus?(false) }

        /// Keeps the cursor out of hidden syntax so typing never lands between `*` or before a list marker.
        private func snapOutOfHiddenSyntax(_ tv: UITextView) {
            let st = tv.textStorage, loc = tv.selectedRange.location
            guard tv.selectedRange.length == 0, loc < st.length,
                  st.attribute(.yexHidden, at: loc, effectiveRange: nil) != nil,
                  st.attribute(.yexMath, at: loc, effectiveRange: nil) == nil else { return }
            let ns = st.string as NSString
            let atLineStart = loc == 0 || ns.character(at: loc - 1) == 10
            guard atLineStart || st.attribute(.yexHidden, at: loc - 1, effectiveRange: nil) != nil else { return }
            var run = NSRange()
            _ = st.attribute(.yexHidden, at: loc, longestEffectiveRange: &run, in: NSRange(location: 0, length: st.length))
            snapping = true
            tv.selectedRange = NSRange(location: NSMaxRange(run), length: 0)
            snapping = false
            restyle()
        }

        private func removeEmptyFormatting(_ tv: UITextView) {
            let text = tv.text ?? ""
            let ns = text as NSString
            let matches = MarkdownStyler.emptyPairs.matches(in: text, range: NSRange(location: 0, length: ns.length))
            guard !matches.isEmpty else { return }
            var caret = tv.selectedRange.location
            for m in matches where m.range.location < caret { caret -= min(m.range.length, caret - m.range.location) }
            tv.text = MarkdownStyler.emptyPairs.stringByReplacingMatches(in: text, range: NSRange(location: 0, length: ns.length), withTemplate: "")
            tv.selectedRange = NSRange(location: min(caret, (tv.text as NSString).length), length: 0)
        }

        func textView(_ tv: UITextView, shouldChangeTextIn range: NSRange, replacementText text: String) -> Bool {
            guard parent.formatted, tv.markedTextRange == nil else { return true }
            let st = tv.textStorage
            let ns = st.string as NSString
            if text.isEmpty, range.length == 1, st.attribute(.yexHidden, at: range.location, effectiveRange: nil) != nil,
               st.attribute(.yexMath, at: range.location, effectiveRange: nil) == nil {
                var run = NSRange()
                _ = st.attribute(.yexHidden, at: range.location, longestEffectiveRange: &run, in: NSRange(location: 0, length: st.length))
                let lineStart = ns.lineRange(for: NSRange(location: run.location, length: 0)).location
                let lead = ns.substring(with: NSRange(location: lineStart, length: run.location - lineStart))
                if lead.allSatisfy(\.isWhitespace) {
                    replace(NSRange(location: lineStart, length: NSMaxRange(run) - lineStart), with: "")
                } else if run.location > 0 {
                    replace(NSRange(location: run.location - 1, length: 1), with: "")
                }
                return false
            }
            if text == "\n" {
                let line = ns.lineRange(for: NSRange(location: range.location, length: 0))
                let lineText = ns.substring(with: line).trimmingCharacters(in: .newlines)
                guard let m = lineText.prefixMatch(of: #/(\s*)([-*+] \[[ xX]\] |[-*+] |(\d+)([.)]) |>[ \t]?(\[![\w-]+\][+-]?[ \t]?)?)/#) else { return true }
                let prefix = String(m.0)
                let rest = lineText.dropFirst(prefix.count).trimmingCharacters(in: .whitespaces)
                let header = m.5 != nil
                if rest.isEmpty && !header {
                    replace(NSRange(location: line.location, length: (prefix as NSString).length), with: "")
                    return false
                }
                var next = prefix
                if header { next = "> " }
                else if let n = m.3.flatMap({ Int($0) }) { next = "\(m.1)\(n + 1)\(m.4 ?? ".") " }
                else if prefix.contains("[") { next = "\(m.1)\(m.2.first ?? "-") [ ] " }
                replace(range, with: "\n" + next)
                return false
            }
            return true
        }

        func replace(_ r: NSRange, with s: String) {
            guard let view, let start = view.position(from: view.beginningOfDocument, offset: r.location),
                  let end = view.position(from: start, offset: r.length),
                  let range = view.textRange(from: start, to: end) else { return }
            view.replace(range, withText: s)
            textViewDidChange(view)
        }

        func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }

        /// Taps on a checkbox toggle it; taps on rendered math reveal its LaTeX for editing.
        @objc func tapped(_ g: UITapGestureRecognizer) {
            guard let view, view.textStorage.length > 0 else { return }
            var point = g.location(in: view)
            point.x -= view.textContainerInset.left
            point.y -= view.textContainerInset.top
            let lm = view.layoutManager
            let glyph = lm.glyphIndex(for: point, in: view.textContainer)
            let rect = lm.boundingRect(forGlyphRange: NSRange(location: glyph, length: 1), in: view.textContainer)
            let st = view.textStorage
            var candidates = [lm.characterIndexForGlyph(at: glyph)]
            if point.x > rect.maxX { candidates.append(candidates[0] + 1) }
            for i in candidates where i < st.length {
                if let box = st.attribute(.yexCheckbox, at: i, effectiveRange: nil) as? Int, box < st.length {
                    let state = (st.string as NSString).substring(with: NSRange(location: box, length: 1))
                    replace(NSRange(location: box, length: 1), with: state == " " ? "x" : " ")
                    if Feedback.hapticsOn { UIImpactFeedbackGenerator(style: .light).impactOccurred() }
                    return
                }
                if st.attribute(.yexMath, at: i, effectiveRange: nil) != nil {
                    var run = NSRange()
                    _ = st.attribute(.yexMath, at: i, longestEffectiveRange: &run, in: NSRange(location: 0, length: st.length))
                    DispatchQueue.main.async {
                        if !view.isFirstResponder { view.becomeFirstResponder() }
                        view.selectedRange = NSRange(location: NSMaxRange(run) - 1, length: 0)
                    }
                    return
                }
            }
        }

        func apply(_ make: (String, NSRange) -> MDEdit.Change) {
            guard let view else { return }
            let change = make(view.text ?? "", view.selectedRange)
            guard let start = view.position(from: view.beginningOfDocument, offset: change.range.location),
                  let end = view.position(from: start, offset: change.range.length),
                  let range = view.textRange(from: start, to: end) else { return }
            view.replace(range, withText: change.text)
            view.selectedRange = change.selection
            textViewDidChange(view)
            if Feedback.hapticsOn { UISelectionFeedbackGenerator().selectionChanged() }
        }

        func barView() -> FormatBar {
            FormatBar(theme: parent.theme) { [weak self] action in self?.perform(action) }
        }
        func makeBar() -> UIView {
            let host = UIHostingController(rootView: barView())
            host.view.backgroundColor = .clear
            host.sizingOptions = [.intrinsicContentSize]
            self.host = host
            let container = UIInputView(frame: CGRect(x: 0, y: 0, width: 0, height: 58), inputViewStyle: .default)
            container.allowsSelfSizing = true
            container.backgroundColor = .clear
            host.view.translatesAutoresizingMaskIntoConstraints = false
            container.addSubview(host.view)
            NSLayoutConstraint.activate([
                host.view.leadingAnchor.constraint(equalTo: container.leadingAnchor),
                host.view.trailingAnchor.constraint(equalTo: container.trailingAnchor),
                host.view.topAnchor.constraint(equalTo: container.topAnchor),
                host.view.bottomAnchor.constraint(equalTo: container.bottomAnchor),
                host.view.heightAnchor.constraint(equalToConstant: 58),
            ])
            return container
        }
        func perform(_ action: FormatAction) {
            switch action {
            case .bold: apply { MDEdit.wrap($0, $1, "**", "**") }
            case .italic: apply { MDEdit.wrap($0, $1, "*", "*") }
            case .underline: apply { MDEdit.wrap($0, $1, "<u>", "</u>") }
            case .highlight(let tint): apply { MDEdit.highlight($0, $1, tint: tint) }
            case .color(let key): apply { MDEdit.color($0, $1, key) }
            case .heading: apply { MDEdit.heading($0, $1) }
            case .bullet: apply { MDEdit.linePrefix($0, $1, "- ") }
            case .numbered: apply { MDEdit.linePrefix($0, $1, "1. ") }
            case .checklist: apply { MDEdit.linePrefix($0, $1, "- [ ] ") }
            case .callout(let tag): apply { MDEdit.callout($0, $1, tag: tag) }
            case .toggle: apply { MDEdit.toggle($0, $1) }
            case .math: apply { MDEdit.math($0, $1) }
            case .dismiss: view?.resignFirstResponder()
            }
        }
    }
}

enum FormatAction: Equatable {
    case bold, italic, underline, heading, bullet, numbered, checklist, toggle, math, dismiss
    case highlight(String), color(String), callout(String)
}

/// Floating formatting bar shown above the keyboard (Liquid Glass on iOS 26).
struct FormatBar: View {
    var theme: Theme
    var action: (FormatAction) -> Void
    static let callouts: [(tag: String, label: String, tint: String)] = [
        ("note", "Note", "sky"), ("tip", "Tip", "mint"), ("warning", "Warning", "butter"),
        ("danger", "Important", "rose"), ("example", "Example", "lilac"), ("question", "Question", "peach"),
    ]
    var body: some View {
        HStack(spacing: 6) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 2) {
                    button("textformat.size", "Heading", .heading)
                    button("bold", "Bold", .bold)
                    button("italic", "Italic", .italic)
                    button("underline", "Underline", .underline)
                    Menu {
                        ForEach(MD.highlightColors, id: \.self) { t in
                            Button { action(.highlight(t)) } label: { Label(t.capitalized, systemImage: "circle.fill") }.tint(theme.tint(t))
                        }
                    } label: { icon("highlighter") }
                    .accessibilityLabel("Highlight")
                    Menu {
                        ForEach(MD.textColors.filter { $0 != "default" }, id: \.self) { c in
                            Button { action(.color(c)) } label: { Label(c.capitalized, systemImage: "textformat") }
                        }
                    } label: { icon("paintpalette") }
                    .accessibilityLabel("Text color")
                    divider
                    button("list.bullet", "Bullet list", .bullet)
                    button("list.number", "Numbered list", .numbered)
                    button("checklist", "Checklist", .checklist)
                    Menu {
                        ForEach(Self.callouts, id: \.tag) { c in Button(c.label) { action(.callout(c.tag)) } }
                    } label: { icon("text.bubble") }
                    .accessibilityLabel("Callout")
                    button("chevron.right.square", "Toggle", .toggle)
                    button("function", "Math", .math)
                }
                .padding(.horizontal, 6)
            }
            Button { action(.dismiss) } label: { icon("keyboard.chevron.compact.down") }
                .buttonStyle(.plain).accessibilityLabel("Hide keyboard").padding(.trailing, 6)
        }
        .frame(height: 46)
        .modifier(GlassBar(theme: theme))
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .environment(\.theme, theme)
    }
    private var divider: some View { Rectangle().fill(theme.ink.opacity(0.12)).frame(width: 1, height: 22).padding(.horizontal, 4) }
    private func icon(_ name: String) -> some View {
        Image(systemName: name).font(.system(size: 16, weight: .medium)).foregroundStyle(theme.ink)
            .frame(width: 38, height: 38).contentShape(Rectangle())
    }
    private func button(_ name: String, _ label: String, _ a: FormatAction) -> some View {
        Button { action(a) } label: { icon(name) }.buttonStyle(.plain).accessibilityLabel(label)
    }
}

private struct GlassBar: ViewModifier {
    var theme: Theme
    func body(content: Content) -> some View {
        if #available(iOS 26, *) {
            content.glassEffect(.regular.interactive(), in: Capsule())
        } else {
            content.background(.regularMaterial, in: Capsule())
                .overlay(Capsule().strokeBorder(theme.ink.opacity(0.08)))
                .shadow(color: .black.opacity(0.08), radius: 10, y: 3)
        }
    }
}
