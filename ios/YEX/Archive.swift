import SwiftUI

/// One deletion waiting in the archive, with everything that went with it.
struct ArchiveItem: Identifiable, Equatable {
    struct Need: Equatable {
        var entity: String
        var title: String
    }
    var entity: String
    var rowID: String
    var title: String
    var date: String
    var subject: String
    var color: String
    var icon: String
    var deletedAt: String
    var daysLeft: Int
    /// How many of each kind went with it.
    var contents: [String: Int]
    /// Parents deleted on their own, which a restore brings back too.
    var needs: [Need]
    var id: String { "\(entity)/\(rowID)" }
}

/// Deleted things stay for 30 days, then are emptied for good. Mirrors crates/yex-core/src/archive.rs.
///
/// Deleting only stamps `deleted_at`, and everything that went in one go shares the stamp, so one deletion is one item.
/// "For good" empties every field and stamps `gone`: the bare row has to stay, or sync would bring the old content back.
extension Database {
    static let gone = "1970-01-01T00:00:00.000Z"
    static let keepDays = 30

    private struct Key: Hashable {
        var entity: String
        var id: String
    }
    private struct Deleted {
        var at: String
        var parent: Key?
        var data: Record
    }

    /// Nothing deleted before the archive existed was ever promised to go, so its 30 days start when the archive did.
    func beginArchive() throws {
        if try config("archive_since") == nil { try setConfig("archive_since", Dates.stamp()) }
    }
    private func loadArchive() throws -> [Key: Deleted] {
        var out: [Key: Deleted] = [:]
        for e in entities {
            func column(_ name: String) -> String { e.fields.contains { $0.name == name } ? "\"\(name)\"" : "NULL" }
            let parent = e.fields.first { $0.cascade == true && $0.refs != nil }
            let titles = ([e.title_field].compactMap { $0 } + (e.search ?? [])).map { "NULLIF(TRIM(\"\($0)\"), '')" } + ["NULL", "NULL"]
            let above = parent.map { "\"" + $0.name + "\"" } ?? "NULL", title = titles.joined(separator: ", ")
            let due = column("due_date"), date = column("date"), subject = column("subject_id"), color = column("color"), icon = column("icon")
            let rows = try query("""
            SELECT id, deleted_at, \(above) AS parent, SUBSTR(COALESCE(\(title)), 1, 300) AS title,
            COALESCE(\(due), \(date)) AS day, \(subject) AS subject, \(color) AS color, \(icon) AS icon
            FROM \(e.table) WHERE deleted_at > ?
            """, [.text(Self.gone)])
            for row in rows {
                var owner: Key?
                if let name = parent?.refs, let id = row["parent"]?.string { owner = Key(entity: name, id: id) }
                out[Key(entity: e.name, id: row.text("id"))] = Deleted(at: row.text("deleted_at"), parent: owner, data: row)
            }
        }
        return out
    }
    /// What was actually deleted when this row went: itself, or the parent that took it along.
    private func root(_ all: [Key: Deleted], _ key: Key) -> Key {
        var key = key
        while let row = all[key], let parent = row.parent, all[parent]?.at == row.at { key = parent }
        return key
    }

    /// Everything in the archive, newest first.
    func archive(now: Date = Date()) throws -> [ArchiveItem] {
        let all = try loadArchive()
        let since = try config("archive_since").flatMap(Dates.parseStamp) ?? now
        var subjects: [String: Record] = [:]
        for row in try query("SELECT id, name, color FROM subjects") { subjects[row.text("id")] = row }
        var contents: [Key: [String: Int]] = [:]
        var roots: [Key] = []
        for key in all.keys {
            let top = root(all, key)
            if top == key { roots.append(key) } else { contents[top, default: [:]][key.entity, default: 0] += 1 }
        }
        let items = roots.compactMap { key -> ArchiveItem? in
            guard let row = all[key] else { return nil }
            var needs: [ArchiveItem.Need] = []
            var parent = row.parent
            while let p = parent, all[p] != nil {
                let top = root(all, p)
                needs.append(ArchiveItem.Need(entity: top.entity, title: all[top]?.data.text("title") ?? ""))
                parent = all[top]?.parent
            }
            let start = min(now, max(since, Dates.parseStamp(row.at) ?? now))
            let left = start.addingTimeInterval(Double(Self.keepDays) * 86_400).timeIntervalSince(now) / 86_400
            let subject = subjects[row.data.text("subject")]
            let color = row.data.text("color")
            return ArchiveItem(entity: key.entity, rowID: key.id, title: row.data.text("title"), date: row.data.text("day"),
                               subject: subject?.text("name") ?? "", color: color.isEmpty ? subject?.text("color") ?? "" : color,
                               icon: row.data.text("icon"), deletedAt: row.at, daysLeft: max(0, Int(left.rounded(.up))),
                               contents: contents[key] ?? [:], needs: needs)
        }
        return items.sorted { ($0.deletedAt, $0.rowID) > ($1.deletedAt, $1.rowID) }
    }

    private func wipe(_ key: Key) throws {
        let e = try entity(key.entity)
        let ts = stamp(after: try raw(key.entity, id: key.id)?.text("updated_at") ?? "")
        let cleared = e.fields.map { ", \"\($0.name)\"=NULL" }.joined()
        try query("UPDATE \(e.table) SET deleted_at=?, updated_at=?\(cleared) WHERE id=?", [.text(Self.gone), .text(ts), .text(key.id)])
        try dirty(key.entity, key.id, ts)
    }
    /// Deletes one archived thing for good, with everything archived inside it. Refuses anything still in use.
    func purge(_ name: String, id: String) throws {
        try transaction {
            let all = try loadArchive()
            let target = Key(entity: name, id: id)
            guard all[target] != nil else { throw YEXError.message("This is not in the archive.") }
            for key in all.keys {
                var above: Key? = key
                while let k = above, k != target { above = all[k]?.parent }
                if above != nil { try wipe(key) }
            }
        }
    }
    func emptyArchive() throws {
        try transaction { for key in try loadArchive().keys { try wipe(key) } }
    }
    /// Empties what has been in the archive for 30 days. Cheap when there is nothing to do.
    @discardableResult func expireArchive(now: Date = Date()) throws -> Int {
        let cutoff = now.addingTimeInterval(Double(-Self.keepDays) * 86_400)
        guard let since = try config("archive_since").flatMap(Dates.parseStamp), since <= cutoff else { return 0 }
        let limit = Dates.stamp(cutoff)
        let due = try entities.contains { e in
            try !query("SELECT 1 FROM \(e.table) WHERE deleted_at > ? AND deleted_at < ? LIMIT 1", [.text(Self.gone), .text(limit)]).isEmpty
        }
        guard due else { return 0 }
        return try transaction {
            let old = try loadArchive().filter { $0.value.at < limit }
            for key in old.keys { try wipe(key) }
            return old.count
        }
    }
}

extension AppModel {
    private var everyTable: Set<String> { Set(db.entities.map(\.name)) }
    @discardableResult func restoreFromArchive(_ item: ArchiveItem) -> Bool { perform(everyTable) { try db.restore(item.entity, id: item.rowID) } }
    @discardableResult func purgeFromArchive(_ item: ArchiveItem) -> Bool { perform([]) { try db.purge(item.entity, id: item.rowID) } }
    @discardableResult func emptyArchive() -> Bool { perform([]) { try db.emptyArchive() } }
}

private struct ArchiveKind {
    var one: String
    var many: String
    var icon: String
    var tint: String
    static let order = ["subject", "chapter", "lesson", "flashcard", "mistake", "task", "event", "exam", "focus_session", "pillar", "goal", "win", "journal_entry"]
    private static let all: [String: ArchiveKind] = [
        "subject": ArchiveKind(one: "Subject", many: "Subjects", icon: "books.vertical", tint: "sky"),
        "chapter": ArchiveKind(one: "Chapter", many: "Chapters", icon: "book.closed", tint: "sky"),
        "lesson": ArchiveKind(one: "Lesson", many: "Lessons", icon: "note.text", tint: "sky"),
        "flashcard": ArchiveKind(one: "Flashcard", many: "Flashcards", icon: "rectangle.on.rectangle", tint: "mint"),
        "mistake": ArchiveKind(one: "Mistake", many: "Mistakes", icon: "exclamationmark.bubble", tint: "rose"),
        "task": ArchiveKind(one: "Task", many: "Tasks", icon: "checklist", tint: "peach"),
        "event": ArchiveKind(one: "Session", many: "Sessions", icon: "calendar", tint: "sky"),
        "exam": ArchiveKind(one: "Exam", many: "Exams", icon: "graduationcap", tint: "lilac"),
        "focus_session": ArchiveKind(one: "Focus session", many: "Focus sessions", icon: "timer", tint: "rose"),
        "pillar": ArchiveKind(one: "Pillar", many: "Pillars", icon: "safari", tint: "butter"),
        "goal": ArchiveKind(one: "Goal", many: "Goals", icon: "target", tint: "butter"),
        "win": ArchiveKind(one: "Win", many: "Wins", icon: "medal", tint: "butter"),
        "journal_entry": ArchiveKind(one: "Journal entry", many: "Journal entries", icon: "book", tint: "rose")
    ]
    static func of(_ entity: String) -> ArchiveKind { all[entity] ?? ArchiveKind(one: pretty(entity), many: pretty(entity), icon: "archivebox", tint: "sand") }
    /// "3 chapters and 8 lessons"
    static func list(_ counts: [String: Int]) -> String {
        joined(order.compactMap { name in
            guard let n = counts[name], n > 0 else { return nil }
            return "\(n) \((n == 1 ? of(name).one : of(name).many).lowercased())"
        })
    }
    static func joined(_ parts: [String]) -> String {
        guard let last = parts.last, parts.count > 1 else { return parts.first ?? "" }
        return parts.dropLast().joined(separator: ", ") + " and " + last
    }
}

/// The first line worth showing of a title that may be a whole question.
private func archiveTitle(_ item: ArchiveItem) -> String {
    let source = item.entity == "flashcard" ? Cloze.previewMarkdown(item.title) : item.title
    let plain = source.replacingOccurrences(of: #"!\[[^\]]*\]\([^)]*\)"#, with: " ", options: .regularExpression)
    let line = plain.components(separatedBy: "\n")
        .map { $0.replacingOccurrences(of: #"^\s*(#{1,6}\s+|>\s*|[-*+]\s+)"#, with: "", options: .regularExpression).trimmingCharacters(in: .whitespaces) }
        .first { !$0.isEmpty && $0 != "$$" }
    if let line { return line }
    if item.title.contains("![") { return "Image question" }
    return item.date.isEmpty ? ArchiveKind.of(item.entity).one : "\(ArchiveKind.of(item.entity).one), \(shortDate(item.date))"
}

struct ArchivePage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.theme) private var theme
    @State private var items: [ArchiveItem] = []
    @State private var loaded = false
    @State private var kind = ""
    @State private var purging: ArchiveItem?
    @State private var emptying = false
    var body: some View {
        let kinds = ArchiveKind.order.filter { name in items.contains { $0.entity == name } }
        let shown = kinds.contains(kind) ? items.filter { $0.entity == kind } : items
        SubPage(title: "Archive") {
            Text("Whatever you delete waits here for 30 days, then goes for good.").font(.subheadline).foregroundStyle(theme.muted).padding(.horizontal, 4)
            if kinds.count > 1 {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        Chip(title: "All", count: items.count, selected: !kinds.contains(kind)) { withAnimation(.snappy) { kind = "" } }
                        ForEach(kinds, id: \.self) { name in
                            Chip(title: ArchiveKind.of(name).many, count: items.filter { $0.entity == name }.count, selected: kind == name) {
                                withAnimation(.snappy) { kind = name }
                            }
                        }
                    }
                }
                .transition(.opacity)
            }
            if shown.isEmpty {
                if loaded { EmptyLine(text: "Nothing here is gone yet.", icon: "archivebox").transition(.opacity) }
            } else {
                VStack(spacing: 0) {
                    ForEach(shown) { item in
                        VStack(spacing: 0) {
                            ArchiveRow(item: item, onRestore: { restore(item) }, onPurge: { purging = item })
                                .padding(.horizontal, 14).padding(.vertical, 11)
                            if item.id != shown.last?.id { Divider().padding(.leading, 60) }
                        }
                        .transition(.asymmetric(insertion: .opacity, removal: .move(edge: .trailing).combined(with: .opacity)))
                    }
                }
                .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
                .cardSurface()
            }
        }
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                if !items.isEmpty { Button("Empty") { emptying = true } }
            }
        }
        .onChange(of: model.revision, initial: true) { load() }
        .confirmationDialog("Delete for good?", isPresented: Binding(get: { purging != nil }, set: { if !$0 { purging = nil } }), titleVisibility: .visible, presenting: purging) { item in
            Button("Delete for good", role: .destructive) { if model.purgeFromArchive(item) { load() } }
        } message: { item in
            let inside = ArchiveKind.list(item.contents)
            Text("“\(String(archiveTitle(item).prefix(80)))”\(inside.isEmpty ? "" : " and the \(inside) in it") can't be brought back after this.")
        }
        .confirmationDialog("Empty the archive?", isPresented: $emptying, titleVisibility: .visible) {
            Button("Delete everything for good", role: .destructive) { if model.emptyArchive() { load() } }
        } message: { Text("Nothing in it can be brought back after this, here or on your PC.") }
    }
    private func load() {
        do {
            let next = try model.db.archive()
            withAnimation(loaded ? .snappy(duration: 0.3) : nil) { items = next }
            loaded = true
        } catch { model.error = error.localizedDescription }
    }
    private func restore(_ item: ArchiveItem) {
        if model.restoreFromArchive(item) {
            Feedback.play(.swish)
            load()
        }
    }
}

private struct ArchiveRow: View {
    @Environment(\.theme) private var theme
    var item: ArchiveItem
    var onRestore: () -> Void
    var onPurge: () -> Void
    var body: some View {
        let kind = ArchiveKind.of(item.entity)
        let inside = ArchiveKind.list(item.contents)
        let parents = ArchiveKind.joined(item.needs.map { $0.title.isEmpty ? ArchiveKind.of($0.entity).one.lowercased() : $0.title })
        let meta = [kind.one, item.entity == "subject" ? "" : item.subject, inside.isEmpty ? "" : "with \(inside)", parents.isEmpty ? "" : "brings back \(parents) too"]
            .filter { !$0.isEmpty }.joined(separator: " · ")
        HStack(spacing: 12) {
            Tile(icon: item.icon.isEmpty ? kind.icon : subjectIcon(item.icon), color: item.color.isEmpty ? kind.tint : item.color, size: 34)
            VStack(alignment: .leading, spacing: 2) {
                InlineRow(value: archiveTitle(item)).font(.subheadline.weight(.medium)).lineLimit(1)
                Text(meta).font(.caption).foregroundStyle(theme.muted).lineLimit(2)
                Text(item.daysLeft == 0 ? "Goes today" : "\(item.daysLeft) day\(item.daysLeft == 1 ? "" : "s") left")
                    .font(.caption2.weight(.medium)).monospacedDigit().foregroundStyle(item.daysLeft <= 3 ? theme.tint("rose") : theme.muted)
            }
            Button("Restore", action: onRestore).font(.caption.weight(.semibold)).yexButton()
            Menu {
                Button("Restore", systemImage: "arrow.uturn.backward", action: onRestore)
                Button("Delete for good…", systemImage: "trash", role: .destructive, action: onPurge)
            } label: {
                Image(systemName: "ellipsis").font(.subheadline.weight(.semibold)).foregroundStyle(theme.muted).frame(width: 26, height: 32).contentShape(Rectangle())
            }
            .accessibilityLabel("More")
        }
    }
}
