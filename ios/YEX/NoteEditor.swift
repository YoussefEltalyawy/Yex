import SwiftUI
import UIKit

/// Splits a note into editable segments and writes edits back by line range, so untouched parts keep their exact bytes.
enum NoteDoc {
    enum Kind: Equatable { case text, table, math, toggle, code, image, box }
    struct Segment: Equatable { var kind: Kind; var lines: Range<Int> }

    static func lines(_ s: String) -> [String] { s.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n") }

    static func kind(_ b: MDBlock) -> Kind {
        switch b {
        case .table: .table
        case .math: .math
        case .toggle: .toggle
        case .code: .code
        case .image: .image
        // Words in a callout or quote are written with the text around them. Anything else in it needs its own editor.
        case .callout(_, let inside), .quote(let inside): inside.contains { kind($0) != .text } ? .box : .text
        default: .text
        }
    }

    /// The last few, since a note and what sits inside its toggles and boxes are read in turns.
    @MainActor private static var cache: [(source: String, segments: [Segment])] = []

    /// Consecutive text blocks (with the blank lines after them) form one editable run; tables, math, toggles, code and
    /// images are their own segments. The note always ends with a text run (empty if needed) so you can keep writing.
    @MainActor static func segments(_ source: String) -> [Segment] {
        if let hit = cache.first(where: { $0.source == source }) { return hit.segments }
        let all = lines(source)
        var out: [Segment] = []
        for span in MDParser.spans(all, in: 0..<all.count) {
            let k = kind(span.block)
            if k == .text, let last = out.last, last.kind == .text {
                out[out.count - 1].lines = last.lines.lowerBound..<span.lines.upperBound
            } else {
                out.append(Segment(kind: k, lines: span.lines))
            }
        }
        for i in out.indices where out[i].kind == .text {
            out[i].lines = out[i].lines.lowerBound..<(i + 1 < out.count ? out[i + 1].lines.lowerBound : all.count)
        }
        if out.last?.kind != .text { out.append(Segment(kind: .text, lines: all.count..<all.count)) }
        cache.insert((source: source, segments: out), at: 0)
        if cache.count > 8 { cache.removeLast() }
        return out
    }

    static func text(_ source: String, _ range: Range<Int>) -> String {
        let all = lines(source)
        let r = range.clamped(to: 0..<all.count)
        return r.isEmpty ? "" : all[r].joined(separator: "\n")
    }

    /// Replaces `range` with `text`; an empty range at the end appends a new block after a blank line.
    static func splice(_ source: String, _ range: Range<Int>, _ text: String) -> String {
        var all = lines(source)
        if range.isEmpty {
            guard !text.isEmpty else { return source }
            if source.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return text }
            while all.last?.trimmingCharacters(in: .whitespaces).isEmpty == true { all.removeLast() }
            return (all + [""] + lines(text)).joined(separator: "\n")
        }
        all.replaceSubrange(range.clamped(to: 0..<all.count), with: lines(text))
        return all.joined(separator: "\n")
    }

    static func tableRow(_ cells: [String]) -> String {
        "| " + cells.map { $0.replacingOccurrences(of: "\n", with: " ").replacingOccurrences(of: "|", with: "\\|") }.joined(separator: " | ") + " |"
    }

    /// Rewrites one cell of a GFM table; only that row's line changes.
    static func setCell(_ table: String, row: Int, column: Int, to value: String) -> String {
        var all = lines(table)
        let line = row == 0 ? 0 : row + 1
        guard line < all.count, line != 1 else { return table }
        var cells = MDParser.cells(all[line])
        while cells.count <= column { cells.append("") }
        guard cells[column] != value else { return table }
        cells[column] = value
        all[line] = tableRow(cells)
        return all.joined(separator: "\n")
    }

    static func details(open: Bool, summary: String, body: String) -> String {
        "<details\(open ? " open" : "")>\n<summary>\(summary)</summary>\n\n\(body)\n</details>"
    }

    /// Callout or quote → its tag line (`> [!tip]-`, empty for a quote), title, and body without the `>`.
    static func box(_ block: String) -> (tag: String, tint: String?, title: String, body: String) {
        let all = lines(block)
        func inner(_ ls: [String]) -> String { ls.map { $0.replacing(#/^\s*>[ \t]?/#, with: "") }.joined(separator: "\n") }
        guard let first = all.first, let m = first.wholeMatch(of: #/\s*(>[ \t]*\[!([A-Za-z][\w-]*)\][+-]?)[ \t]*(.*)/#) else {
            return ("", nil, "", inner(all))
        }
        return (String(m.1), MD.normalizeTint(String(m.2)), String(m.3), inner(Array(all.dropFirst())))
    }
    static func boxed(tag: String, title: String, body: String) -> String {
        let quoted = body.isEmpty && !tag.isEmpty ? [] : lines(body).map { $0.isEmpty ? ">" : "> " + $0 }
        let head = tag.isEmpty ? [] : [title.isEmpty ? tag : tag + " " + title]
        return (head + quoted).joined(separator: "\n")
    }

    static func latex(_ block: String) -> String {
        if case .math(let l) = MDParser.parse(block).first { return l }
        return ""
    }

    /// Fenced code block → (opening fence, body, closing fence).
    static func code(_ block: String) -> (open: String, body: String, close: String) {
        var all = lines(block)
        let open = all.isEmpty ? "```" : all.removeFirst()
        let close = all.last?.trimmingCharacters(in: .whitespaces).hasPrefix(String(open.trimmingCharacters(in: .whitespaces).prefix(3))) == true ? all.removeLast() : ""
        return (open, all.joined(separator: "\n"), close)
    }
}

/// Craft-style note editor: everything stays formatted and is edited in place. Text is typed straight into formatted
/// paragraphs, lists and callouts; table cells are edited inside the table; math and toggles have their own controls.
struct NoteDocumentEditor: View {
    @Binding var source: String
    var placeholder = "Start writing…"
    var focusLast = 0
    /// Inside a box there is no empty line to keep writing on after a table.
    var endsWithText = true
    var onFocus: (Bool) -> Void = { _ in }
    @Environment(AppModel.self) private var model
    @Environment(\.theme) private var theme
    @State private var zoomed: URL?

    var body: some View {
        let segs = NoteDoc.segments(source)
        VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(segs.enumerated()), id: \.offset) { i, seg in
                if endsWithText || segs.count == 1 || !seg.lines.isEmpty {
                    segment(i, seg, last: i == segs.count - 1)
                }
            }
        }
        .fullScreenCover(item: $zoomed) { url in ZoomImage(url: url) }
    }

    /// Reads and writes the live source at call time, so quick successive keystrokes never use a stale line range.
    private func binding(_ i: Int) -> Binding<String> {
        Binding(get: {
            let segs = NoteDoc.segments(source)
            return i < segs.count ? NoteDoc.text(source, segs[i].lines) : ""
        }, set: { new in
            let segs = NoteDoc.segments(source)
            guard i < segs.count, new != NoteDoc.text(source, segs[i].lines) else { return }
            source = NoteDoc.splice(source, segs[i].lines, new)
        })
    }

    @ViewBuilder private func segment(_ i: Int, _ seg: NoteDoc.Segment, last: Bool) -> some View {
        switch seg.kind {
        case .text:
            let empty = source.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            RichTextEditor(text: binding(i), placeholder: empty ? placeholder : "Write…", minHeight: seg.lines.isEmpty ? 40 : 0,
                           formatted: true, focusToken: last ? focusLast : 0, onFocus: onFocus)
        case .table:
            TableEditor(source: binding(i), onFocus: onFocus)
        case .math:
            MathBlockEditor(source: binding(i), onFocus: onFocus)
        case .toggle:
            ToggleEditor(source: binding(i), onFocus: onFocus)
        case .box:
            BoxEditor(source: binding(i), onFocus: onFocus)
        case .code:
            CodeBlockEditor(source: binding(i))
        case .image:
            if case .image(let path) = MDParser.parse(NoteDoc.text(source, seg.lines)).first,
               let url = Attachments.url(path, in: model.db.attachments) {
                AttachmentImage(url: url, version: model.attachmentsVersion)
                    .onTapGesture { zoomed = url }
                    .contextMenu {
                        Button("Remove image", systemImage: "trash", role: .destructive) { binding(i).wrappedValue = "" }
                    }
            }
        }
    }
}

/// GFM table edited cell by cell, styled like the rendered table.
private struct TableEditor: View {
    @Binding var source: String
    var onFocus: (Bool) -> Void
    @Environment(\.theme) private var theme

    var body: some View {
        let all = NoteDoc.lines(source)
        let rows = all.enumerated().filter { $0.offset != 1 }.map { MDParser.cells($0.element) }
        let width = rows.first?.count ?? 0
        let rtl = rows.first?.first.map(isRTL) ?? false
        let fit = width <= 3
        VStack(alignment: .leading, spacing: 6) {
            Group {
                if fit { grid(rows, width: width, fit: true) }
                else { ScrollView(.horizontal, showsIndicators: false) { grid(rows, width: width, fit: false) } }
            }
            .environment(\.layoutDirection, rtl ? .rightToLeft : .leftToRight)
            Button {
                source += "\n" + NoteDoc.tableRow(Array(repeating: "", count: max(width, 1)))
            } label: {
                Label("Row", systemImage: "plus").font(.caption.weight(.medium)).foregroundStyle(theme.muted)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Add table row")
        }
    }

    private func grid(_ rows: [[String]], width: Int, fit: Bool) -> some View {
        let header = UIFont.systemFont(ofSize: UIFont.preferredFont(forTextStyle: .subheadline).pointSize, weight: .semibold)
        let body = UIFont.preferredFont(forTextStyle: .subheadline)
        return Grid(alignment: .topLeading, horizontalSpacing: 0, verticalSpacing: 0) {
            ForEach(rows.indices, id: \.self) { r in
                if r > 0 { Divider() }
                GridRow {
                    ForEach(0..<width, id: \.self) { c in
                        RichTextEditor(text: cell(r, c), placeholder: "", minHeight: 0, formatted: true, base: r == 0 ? header : body, onFocus: onFocus)
                            .frame(width: fit ? nil : 160)
                            .frame(maxWidth: fit ? .infinity : nil, alignment: .leading)
                            .padding(.horizontal, 10).padding(.vertical, 6)
                            .frame(maxHeight: .infinity, alignment: .topLeading)
                            .background(r == 0 ? theme.ink.opacity(0.05) : .clear)
                            .overlay(alignment: .leading) { if c > 0 { Rectangle().fill(theme.ink.opacity(0.08)).frame(width: 1) } }
                    }
                }
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).stroke(theme.ink.opacity(0.1)))
        .padding(1)
    }

    private func cell(_ r: Int, _ c: Int) -> Binding<String> {
        Binding(get: {
            let all = NoteDoc.lines(source)
            let line = r == 0 ? 0 : r + 1
            guard line < all.count else { return "" }
            let cells = MDParser.cells(all[line])
            return c < cells.count ? cells[c] : ""
        }, set: { source = NoteDoc.setCell(source, row: r, column: c, to: $0) })
    }
}

/// Display math: shown rendered; tap to edit its LaTeX with a live preview, like the desktop math block.
private struct MathBlockEditor: View {
    @Binding var source: String
    var onFocus: (Bool) -> Void
    @Environment(\.theme) private var theme
    @State private var editing = false
    @FocusState private var focused: Bool

    var body: some View {
        let latex = NoteDoc.latex(source)
        VStack(alignment: .leading, spacing: 8) {
            Button {
                withAnimation(.snappy(duration: 0.2)) { editing.toggle() }
                focused = editing
                if editing { onFocus(true) }
            } label: {
                ScrollView(.horizontal, showsIndicators: false) {
                    Group {
                        if latex.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                            Text("Tap to write an equation").foregroundStyle(theme.muted)
                        } else {
                            Text(MathText.attributed(latex, theme: theme, size: 19))
                        }
                    }
                    .padding(.horizontal, 14).padding(.vertical, 10)
                }
                .frame(maxWidth: .infinity)
                .background(theme.ink.opacity(0.04), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(theme.accent.opacity(editing ? 0.5 : 0)))
            }
            .buttonStyle(.plain)
            .accessibilityLabel(MathText.plain(latex))
            .accessibilityHint("Edit equation")
            if editing {
                TextField("LaTeX, e.g. \\frac{a}{b} or \\ce{H2O}", text: Binding(get: { NoteDoc.latex(source) }, set: { new in
                    if new != NoteDoc.latex(source) { source = "$$\n\(new)\n$$" }
                }), axis: .vertical)
                .font(.system(.callout, design: .monospaced))
                .autocorrectionDisabled().textInputAutocapitalization(.never)
                .focused($focused)
                .padding(10)
                .background(theme.ink.opacity(0.05), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                .onSubmit { editing = false }
            }
        }
        .environment(\.layoutDirection, .leftToRight)
        .onChange(of: focused) { _, f in if !f { withAnimation(.snappy(duration: 0.2)) { editing = false } } }
    }
}

/// `<details>` toggle with an editable title and an editable body.
private struct ToggleEditor: View {
    @Binding var source: String
    var onFocus: (Bool) -> Void
    @Environment(\.theme) private var theme
    @State private var expanded: Bool?

    private var parts: (open: Bool, summary: String, body: String) { MDParser.detailsParts(source) ?? (true, "", "") }

    var body: some View {
        let open = expanded ?? parts.open
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Button { withAnimation(.snappy(duration: 0.25)) { expanded = !open } } label: {
                    Image(systemName: "chevron.right").font(.caption.weight(.bold)).foregroundStyle(theme.muted)
                        .rotationEffect(.degrees(open ? 90 : 0))
                        .flipsForRightToLeftLayoutDirection(true)
                        .frame(width: 18, height: 22).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(open ? "Collapse" : "Expand")
                TextField("Toggle", text: Binding(get: { parts.summary }, set: { new in
                    let p = parts
                    if new != p.summary { source = NoteDoc.details(open: p.open, summary: new, body: p.body) }
                }), axis: .vertical)
                .fontWeight(.semibold)
                .simultaneousGesture(TapGesture().onEnded { onFocus(true) })
            }
            if open {
                AnyView(NoteDocumentEditor(source: Binding(get: { parts.body }, set: { new in
                    let p = parts
                    if new != p.body { source = NoteDoc.details(open: p.open, summary: p.summary, body: new) }
                }), placeholder: "Write inside the toggle…", onFocus: onFocus))
                .padding(.leading, 26)
            }
        }
        .textDirection(parts.summary)
    }
}

/// Callout or quote holding a table, a formula, a picture or code: the box, with each of them edited in its own way inside.
private struct BoxEditor: View {
    @Binding var source: String
    var onFocus: (Bool) -> Void
    @Environment(\.theme) private var theme

    var body: some View {
        let box = NoteDoc.box(source)
        let shape = RoundedRectangle(cornerRadius: 12, style: .continuous)
        VStack(alignment: .leading, spacing: 8) {
            if !box.title.isEmpty {
                RichTextEditor(text: Binding(get: { NoteDoc.box(source).title }, set: { new in
                    let b = NoteDoc.box(source)
                    let title = new.replacingOccurrences(of: "\n", with: " ")
                    if title != b.title { source = NoteDoc.boxed(tag: b.tag, title: title, body: b.body) }
                }), placeholder: "Title", minHeight: 0, formatted: true, base: UIFont.preferredFont(forTextStyle: .headline), onFocus: onFocus)
            }
            AnyView(NoteDocumentEditor(source: Binding(get: { NoteDoc.box(source).body }, set: { new in
                let b = NoteDoc.box(source)
                if new != b.body { source = NoteDoc.boxed(tag: b.tag, title: b.title, body: new) }
            }), placeholder: "Write inside the box…", endsWithText: false, onFocus: onFocus))
        }
        .padding(.horizontal, 14).padding(.vertical, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            if let tint = box.tint { shape.fill(theme.tint(tint).opacity(theme.dark ? 0.16 : 0.13)) }
        }
        .overlay(alignment: .leading) {
            if box.tint == nil { Capsule().fill(theme.ink.opacity(0.18)).frame(width: 3).padding(.vertical, 3) }
        }
    }
}

/// Fenced code block edited as plain monospaced text inside its box.
private struct CodeBlockEditor: View {
    @Binding var source: String
    @Environment(\.theme) private var theme
    var body: some View {
        TextField("Code", text: Binding(get: { NoteDoc.code(source).body }, set: { new in
            let c = NoteDoc.code(source)
            if new != c.body { source = [c.open, new, c.close.isEmpty ? "```" : c.close].joined(separator: "\n") }
        }), axis: .vertical)
        .font(.system(.footnote, design: .monospaced))
        .autocorrectionDisabled().textInputAutocapitalization(.never)
        .padding(12)
        .background(theme.ink.opacity(0.05), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
        .environment(\.layoutDirection, .leftToRight)
    }
}
