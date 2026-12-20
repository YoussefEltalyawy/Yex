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

/// Live Markdown styling for the editor. Only attributes change; the characters are never touched, so saving is lossless.
enum MarkdownStyler {
    struct Palette {
        var ink: UIColor, muted: UIColor, marker: UIColor, accent: UIColor
        var tint: (String) -> UIColor
        var tintInk: (String) -> UIColor
        init(theme: Theme) {
            ink = UIColor(theme.ink)
            muted = UIColor(theme.ink.opacity(0.55))
            marker = UIColor(theme.ink.opacity(0.3))
            accent = UIColor(theme.accent)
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
    private static let math = rx(#"\$(?!\$)(?!\s)[^$\n]*?[^\s\\]\$(?!\d)"#)
    private static let cloze = rx(#"\{\{[^}]+\}\}"#)
    private static let link = rx(#"\[([^\]\n]+)\]\(([^)\s]+)\)"#)
    private static let tags = rx(#"</?(details|summary)[^>]*>"#, [.caseInsensitive])

    static func baseFont(_ size: CGFloat? = nil) -> UIFont {
        let body = UIFont.preferredFont(forTextStyle: .body)
        return size.map { body.withSize($0) } ?? body
    }
    private static func font(_ base: UIFont, adding traits: UIFontDescriptor.SymbolicTraits) -> UIFont {
        guard let d = base.fontDescriptor.withSymbolicTraits(base.fontDescriptor.symbolicTraits.union(traits)) else { return base }
        return UIFont(descriptor: d, size: base.pointSize)
    }

    static func style(_ storage: NSMutableAttributedString, palette p: Palette, active: NSRange? = nil) {
        let ns = storage.string as NSString
        let full = NSRange(location: 0, length: ns.length)
        let para = NSMutableParagraphStyle()
        para.baseWritingDirection = .natural
        para.alignment = .natural
        para.lineSpacing = 3
        para.paragraphSpacing = 4
        storage.setAttributes([.font: baseFont(), .foregroundColor: p.ink, .paragraphStyle: para], range: full)
        func dim(_ r: NSRange) {
            guard r.location != NSNotFound, r.length > 0 else { return }
            let isActive = active.map { NSIntersectionRange(ns.lineRange(for: $0), r).length > 0 } ?? false
            storage.addAttribute(.foregroundColor, value: isActive ? p.muted : p.marker, range: r)
        }
        func addTrait(_ traits: UIFontDescriptor.SymbolicTraits, _ r: NSRange) {
            storage.enumerateAttribute(.font, in: r) { value, sub, _ in
                storage.addAttribute(.font, value: font((value as? UIFont) ?? baseFont(), adding: traits), range: sub)
            }
        }

        var calloutTint: String?
        var inMath = false
        ns.enumerateSubstrings(in: full, options: [.byLines, .substringNotRequired]) { _, line, _, _ in
            let text = ns.substring(with: line)
            let trimmed = text.trimmingCharacters(in: .whitespaces)
            if trimmed == "$$" || (trimmed.hasPrefix("$$") && trimmed.hasSuffix("$$") && trimmed.count > 4) || inMath {
                if trimmed == "$$" { inMath.toggle() }
                storage.addAttributes([.font: UIFont.monospacedSystemFont(ofSize: baseFont().pointSize * 0.92, weight: .regular),
                                       .foregroundColor: p.tintInk("teal")], range: line)
                return
            }
            if let m = text.prefixMatch(of: #/(#{1,6}) /#) {
                let level = m.1.count
                let size = baseFont().pointSize * (level == 1 ? 1.5 : level == 2 ? 1.28 : level == 3 ? 1.12 : 1)
                storage.addAttribute(.font, value: font(baseFont(size), adding: .traitBold), range: line)
                dim(NSRange(location: line.location, length: level + 1))
            }
            if trimmed.hasPrefix(">") {
                if let m = trimmed.prefixMatch(of: #/(?i)>[ \t]*\[!([a-z][\w-]*)\]/#) { calloutTint = MD.normalizeTint(String(m.1)) }
                let tint = calloutTint ?? "sand"
                storage.addAttribute(.backgroundColor, value: p.tint(tint).withAlphaComponent(calloutTint == nil ? 0.08 : 0.13), range: line)
                if let m = text.prefixMatch(of: #/\s*>[ \t]*(\[![\w-]+\][+-]?)?[ \t]*/#) {
                    let r = NSRange(m.range, in: text)
                    dim(NSRange(location: line.location + r.location, length: r.length))
                }
                if calloutTint == nil { storage.addAttribute(.foregroundColor, value: p.muted, range: line) }
            } else { calloutTint = nil }
            if let m = text.prefixMatch(of: #/\s*([-*+]) \[([ xX])\] /#) {
                let r = NSRange(m.range, in: text)
                storage.addAttribute(.foregroundColor, value: p.accent, range: NSRange(location: line.location + r.location, length: r.length))
                if m.2 != " " {
                    let body = NSRange(location: line.location + r.length, length: line.length - r.length)
                    storage.addAttributes([.strikethroughStyle: NSUnderlineStyle.single.rawValue, .foregroundColor: p.muted], range: body)
                }
            } else if let m = text.prefixMatch(of: #/\s*([-*+]|\d+[.)]) /#) {
                let r = NSRange(m.range, in: text)
                storage.addAttribute(.foregroundColor, value: p.accent, range: NSRange(location: line.location + r.location, length: r.length))
            }
            if trimmed == "---" || trimmed == "***" || trimmed == "___" { dim(line) }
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
        func markColor(_ key: String) -> UIColor {
            if MD.isHex(key), let v = UInt32(key.dropFirst(), radix: 16) { return UIColor(Color(hex: v)).withAlphaComponent(0.35) }
            let k = MD.tintKeys.contains(key.lowercased()) ? key.lowercased() : "butter"
            return p.tint(k).withAlphaComponent(0.42 * MD.markStrength(k, dark: false))
        }
        highlight.enumerateMatches(in: storage.string, range: full) { m, _, _ in
            guard let m else { return }
            storage.addAttribute(.backgroundColor, value: markColor("butter"), range: m.range(at: 1))
            dim(NSRange(location: m.range.location, length: 2)); dim(NSRange(location: m.range.location + m.range.length - 2, length: 2))
        }
        mark.enumerateMatches(in: storage.string, range: full) { m, _, _ in
            guard let m else { return }
            let key = m.range(at: 2).location == NSNotFound ? "butter" : ns.substring(with: m.range(at: 2))
            storage.addAttribute(.backgroundColor, value: markColor(key), range: m.range(at: 3))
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
            dim(m.range(at: 2))
        }
        math.enumerateMatches(in: storage.string, range: full) { m, _, _ in
            guard let r = m?.range else { return }
            storage.addAttributes([.font: UIFont.monospacedSystemFont(ofSize: baseFont().pointSize * 0.92, weight: .regular),
                                   .foregroundColor: p.tintInk("teal")], range: r)
        }
        cloze.enumerateMatches(in: storage.string, range: full) { m, _, _ in
            guard let r = m?.range else { return }
            storage.addAttribute(.backgroundColor, value: p.tint("lilac").withAlphaComponent(0.16), range: r)
        }
        code.enumerateMatches(in: storage.string, range: full) { m, _, _ in
            guard let r = m?.range else { return }
            storage.addAttributes([.font: UIFont.monospacedSystemFont(ofSize: baseFont().pointSize * 0.9, weight: .regular),
                                   .backgroundColor: p.ink.withAlphaComponent(0.06)], range: r)
        }
    }
}

/// Craft-style Markdown editor: the note is edited as its Markdown source (so every byte round-trips),
/// styled live, with a floating formatting bar above the keyboard.
struct RichTextEditor: View {
    @Binding var text: String
    var placeholder = "Start writing…"
    var minHeight: CGFloat = 120
    var focusOnAppear = false
    @Environment(\.theme) private var theme
    var body: some View {
        RichTextView(text: $text, palette: .init(theme: theme), theme: theme, focusOnAppear: focusOnAppear, minHeight: minHeight)
            .overlay(alignment: .topLeading) {
                if text.isEmpty {
                    Text(placeholder).foregroundStyle(theme.muted).padding(.top, 8).padding(.leading, 5).allowsHitTesting(false)
                }
            }
    }
}

private final class YEXTextView: UITextView {
    override var intrinsicContentSize: CGSize {
        let fit = sizeThatFits(CGSize(width: bounds.width > 0 ? bounds.width : 320, height: .greatestFiniteMagnitude))
        return CGSize(width: UIView.noIntrinsicMetric, height: fit.height)
    }
    override func layoutSubviews() {
        super.layoutSubviews()
        invalidateIntrinsicContentSize()
    }
}

private struct RichTextView: UIViewRepresentable {
    @Binding var text: String
    var palette: MarkdownStyler.Palette
    var theme: Theme
    var focusOnAppear: Bool
    var minHeight: CGFloat = 0

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> UITextView {
        let view = YEXTextView()
        view.delegate = context.coordinator
        view.isScrollEnabled = false
        view.backgroundColor = .clear
        view.textContainerInset = UIEdgeInsets(top: 8, left: 0, bottom: 8, right: 0)
        view.smartQuotesType = .no
        view.smartDashesType = .no
        view.smartInsertDeleteType = .no
        view.adjustsFontForContentSizeCategory = true
        view.keyboardDismissMode = .interactive
        view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        view.text = text
        context.coordinator.view = view
        context.coordinator.restyle()
        view.inputAccessoryView = context.coordinator.makeBar()
        if focusOnAppear { DispatchQueue.main.async { view.becomeFirstResponder() } }
        return view
    }

    func updateUIView(_ view: UITextView, context: Context) {
        context.coordinator.parent = self
        if view.text != text {
            let sel = view.selectedRange
            view.text = text
            let len = (text as NSString).length
            view.selectedRange = NSRange(location: min(sel.location, len), length: 0)
            context.coordinator.restyle()
        } else if context.coordinator.styledDark != theme.dark {
            context.coordinator.restyle()
        }
        context.coordinator.host?.rootView = context.coordinator.barView()
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: UITextView, context: Context) -> CGSize? {
        let width = proposal.width ?? 320
        let fit = uiView.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude))
        return CGSize(width: width, height: max(fit.height, minHeight))
    }

    @MainActor final class Coordinator: NSObject, UITextViewDelegate {
        var parent: RichTextView
        weak var view: UITextView?
        var host: UIHostingController<FormatBar>?
        var styledDark: Bool?
        private var styling = false
        init(_ parent: RichTextView) { self.parent = parent }

        func restyle() {
            guard let view, !styling else { return }
            styling = true
            let sel = view.selectedRange
            view.textStorage.beginEditing()
            MarkdownStyler.style(view.textStorage, palette: parent.palette, active: view.isFirstResponder ? sel : nil)
            view.textStorage.endEditing()
            view.selectedRange = sel
            view.typingAttributes = [.font: MarkdownStyler.baseFont(), .foregroundColor: parent.palette.ink]
            styledDark = parent.theme.dark
            styling = false
        }
        func textViewDidChange(_ textView: UITextView) {
            if textView.markedTextRange == nil { restyle() }
            if parent.text != textView.text { parent.text = textView.text }
            textView.invalidateIntrinsicContentSize()
        }
        func textViewDidChangeSelection(_ textView: UITextView) {
            guard textView.markedTextRange == nil, !styling else { return }
            restyle()
        }
        func textViewDidEndEditing(_ textView: UITextView) { restyle() }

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
