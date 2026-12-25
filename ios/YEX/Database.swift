import Foundation
import SQLite3

final class Database: @unchecked Sendable {
    let entities: [Entity]
    let directory: URL
    let attachments: URL
    private var db: OpaquePointer?
    private let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
    private var previousStamp = ""

    init(directory: URL) throws {
        guard let schema = Bundle.main.url(forResource: "schema", withExtension: "json") else {
            throw YEXError.message("Missing YEX schema.")
        }
        entities = try JSONDecoder().decode([Entity].self, from: Data(contentsOf: schema))
        self.directory = directory
        attachments = directory.appendingPathComponent("attachments", isDirectory: true)
        try FileManager.default.createDirectory(at: attachments, withIntermediateDirectories: true)
        guard sqlite3_open_v2(directory.appendingPathComponent("yex.db").path, &db,
                              SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_FULLMUTEX, nil) == SQLITE_OK else {
            defer { sqlite3_close(db) }
            throw error()
        }
        do {
            sqlite3_busy_timeout(db, 5000)
            try exec("""
            PRAGMA journal_mode=WAL;
            PRAGMA synchronous=NORMAL;
            CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS sync_config (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS sync_dirty (entity TEXT NOT NULL, id TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(entity,id));
            CREATE TABLE IF NOT EXISTS sync_unknown (entity TEXT NOT NULL, id TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, data_json TEXT NOT NULL, PRIMARY KEY(entity,id));
            CREATE TABLE IF NOT EXISTS sync_attachments_synced (name TEXT PRIMARY KEY, sha256 TEXT NOT NULL, size_bytes INTEGER NOT NULL, synced_at TEXT NOT NULL);
            """)
            try transaction {
                for e in entities {
                    let columns = e.fields.map(\.declaration).joined(separator: ", ")
                    try exec("CREATE TABLE IF NOT EXISTS \(e.table) (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, \(columns))")
                    let known = try query("PRAGMA table_info(\(e.table))").map { $0.text("name") }
                    for f in e.fields where !known.contains(f.name) { try exec("ALTER TABLE \(e.table) ADD COLUMN \(f.declaration)") }
                    for key in ["deleted_at"] + e.fields.filter { $0.refs != nil }.map(\.name) {
                        try exec("CREATE INDEX IF NOT EXISTS idx_\(e.table)_\(key) ON \(e.table)(\(key))")
                    }
                }
            }
            try dropLocalOnlyDirty()
            try beginArchive()
        } catch {
            sqlite3_close(db)
            db = nil
            throw error
        }
    }
    deinit { if db != nil { sqlite3_close(db) } }
    private func error() -> YEXError { .message(String(cString: sqlite3_errmsg(db))) }
    func exec(_ sql: String) throws {
        guard sqlite3_exec(db, sql, nil, nil, nil) == SQLITE_OK else { throw error() }
    }
    @discardableResult func query(_ sql: String, _ arguments: [Value] = []) throws -> [Record] {
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else { throw error() }
        defer { sqlite3_finalize(stmt) }
        for (i, v) in arguments.enumerated() {
            let index = Int32(i + 1)
            let rc: Int32
            switch v {
            case .null: rc = sqlite3_bind_null(stmt, index)
            case .bool(let x): rc = sqlite3_bind_int(stmt, index, x ? 1 : 0)
            case .int(let x): rc = sqlite3_bind_int64(stmt, index, Int64(x))
            case .real(let x): rc = sqlite3_bind_double(stmt, index, x)
            default:
                let s = try v.string ?? v.json()
                rc = s.withCString { sqlite3_bind_text(stmt, index, $0, Int32(s.utf8.count), transient) }
            }
            guard rc == SQLITE_OK else { throw error() }
        }
        var rows: [Record] = []
        var rc = sqlite3_step(stmt)
        while rc == SQLITE_ROW {
            var r: Record = [:]
            for i in 0..<sqlite3_column_count(stmt) {
                let k = String(cString: sqlite3_column_name(stmt, i))
                switch sqlite3_column_type(stmt, i) {
                case SQLITE_INTEGER: r[k] = .int(Int(sqlite3_column_int64(stmt, i)))
                case SQLITE_FLOAT: r[k] = .real(sqlite3_column_double(stmt, i))
                case SQLITE_TEXT:
                    let bytes = UnsafeBufferPointer(start: sqlite3_column_text(stmt, i), count: Int(sqlite3_column_bytes(stmt, i)))
                    r[k] = .text(String(decoding: bytes, as: UTF8.self))
                default: r[k] = .null
                }
            }
            rows.append(r)
            rc = sqlite3_step(stmt)
        }
        guard rc == SQLITE_DONE else { throw error() }
        return rows
    }
    func transaction<T>(_ work: () throws -> T) throws -> T {
        try exec("BEGIN IMMEDIATE")
        do {
            let result = try work()
            try exec("COMMIT")
            return result
        } catch {
            try? exec("ROLLBACK")
            throw error
        }
    }
    func entity(_ name: String) throws -> Entity {
        guard let e = entities.first(where: { $0.name == name }) else { throw YEXError.message("Unknown entity.") }
        return e
    }
    private func record(_ row: Record, entity: Entity) -> Record {
        var r = row
        for field in entity.fields {
            if field.kind == "bool", let value = r[field.name]?.int { r[field.name] = .bool(value != 0) }
            if field.kind == "json", let value = r[field.name]?.string { r[field.name] = (try? Value.parse(value)) ?? .null }
        }
        return r
    }
    func list(_ name: String) throws -> [Row] {
        let e = try entity(name)
        return try query("SELECT * FROM \(e.table) WHERE deleted_at IS NULL ORDER BY \(e.orderSQL)").map { Row(data: record($0, entity: e)) }
    }
    func raw(_ name: String, id: String) throws -> Record? {
        let e = try entity(name)
        return try query("SELECT * FROM \(e.table) WHERE id=?", [.text(id)]).first.map { record($0, entity: e) }
    }
    func stamp(after other: String = "") -> String {
        let floor = max(previousStamp, other)
        let now = Dates.stamp()
        previousStamp = now > floor ? now : Dates.stamp((Dates.parseStamp(floor) ?? Date()).addingTimeInterval(0.001))
        return previousStamp
    }
    func upsert(_ table: String, key: String, row: Record, preserve: Set<String> = []) throws {
        let keys = row.keys.sorted()
        let updates = keys.filter { $0 != key && !preserve.contains($0) }.map { "\"\($0)\"=excluded.\"\($0)\"" }
        let columns = keys.map { "\"\($0)\"" }.joined(separator: ",")
        let values = keys.map { _ in "?" }.joined(separator: ",")
        try query("INSERT INTO \(table) (\(columns)) VALUES (\(values)) ON CONFLICT(\(key)) DO UPDATE SET \(updates.joined(separator: ","))",
                  keys.map { row[$0] ?? .null })
    }
    func dirty(_ entity: String, _ id: String, _ time: String) throws {
        if Self.isLocalOnly(entity, id) { return }
        try query("""
        INSERT INTO sync_dirty(entity,id,updated_at) VALUES (?,?,?) ON CONFLICT(entity,id) DO UPDATE SET
        updated_at=MAX(sync_dirty.updated_at,excluded.updated_at)
        """, [.text(entity), .text(id), .text(time)])
    }
    func save(_ name: String, id: String? = nil, _ patch: Record, today: Date = Date()) throws -> Row {
        try transaction { try write(name, id: id, patch, today: today) }
    }
    /// Several changes that only make sense together.
    func saveEach(_ name: String, _ changes: [(id: String?, patch: Record)]) throws {
        try transaction { for change in changes { _ = try write(name, id: change.id, change.patch, today: Date()) } }
    }
    /// "9:05" and "9:00 AM" are stored as "09:05" and "09:00", so times sort as text. Empty clears it.
    private func cleanTime(_ patch: inout Record, _ key: String, strict: Bool = true) throws {
        guard let text = patch[key]?.string else { return }
        if text.trimmingCharacters(in: .whitespaces).isEmpty { patch[key] = .null }
        else if let minutes = DayTime.minutes(text) { patch[key] = .text(DayTime.store(minutes)) }
        else if strict { throw YEXError.message("That isn't a time.") }
    }
    private func write(_ name: String, id: String?, _ patch: Record, today: Date) throws -> Row {
        let e = try entity(name)
        let before = try id.flatMap { try raw(name, id: $0) }
        if id != nil && (before == nil || before?["deleted_at"] != .null) { throw YEXError.message("This item no longer exists.") }
        var p = patch
        let ts = stamp(after: before?.text("updated_at") ?? "")
        switch name {
        case "task":
            try cleanTime(&p, "due_time")
            // A time means nothing without its day.
            if p["due_date"] == .null { p["due_time"] = .null }
            if p["done"] == .bool(false) { p["done_at"] = .null }
            if p["done"] == .bool(true), before?.flag("done") != true, p["done_at"] == nil { p["done_at"] = .text(ts) }
        case "lesson":
            if p["notes"] != nil, p["notes_updated_at"] == nil { p["notes_updated_at"] = .text(ts) }
        case "event":
            try cleanTime(&p, "time")
            if let length = p["duration_min"]?.int, !(5...1440).contains(length) { throw YEXError.message("A session lasts between 5 minutes and a day.") }
        case "exam":
            // Free text used to be allowed here, so what can't be read is kept as it is.
            try cleanTime(&p, "time", strict: false)
            if let score = p["score"], !score.isNull, p["status"] == nil, before == nil || before?.text("status") == "upcoming" {
                p["status"] = .text("done")
            }
        case "mistake":
            let choices = (p["choices"] ?? before?["choices"])?.array.count ?? 0
            for key in ["correct_choice", "my_choice"] {
                if let i = p[key]?.int, i < 0 || (choices > 0 && i >= choices) {
                    throw YEXError.message("Pick an answer within the choice list.")
                }
            }
            if before == nil && p["next_review_at"] == nil { p["next_review_at"] = .text(Dates.day(Dates.add(1, to: today))) }
        case "flashcard":
            let choices = (p["choices"] ?? before?["choices"])?.array.count ?? 0
            if let i = p["correct_choice"]?.int, i < 0 || (choices > 0 && i >= choices) {
                throw YEXError.message("Pick an answer within the choice list.")
            }
            if before == nil && p["next_review_at"] == nil { p["next_review_at"] = .text(Dates.day(today)) }
        case "goal":
            if let status = p["status"]?.string {
                if status != "achieved" { p["achieved_at"] = .null }
                else if before?.text("status") != "achieved" && p["achieved_at"] == nil { p["achieved_at"] = .text(ts) }
            }
        case "win", "journal_entry":
            if before == nil && (p["date"] ?? .null).isNull { p["date"] = .text(Dates.day(today)) }
            if name == "journal_entry" {
                if let energy = p["energy"]?.int, !(1...5).contains(energy) { throw YEXError.message("Energy must be between 1 and 5.") }
                if let day = p["date"]?.string, try !query("SELECT id FROM journal_entries WHERE date=? AND deleted_at IS NULL AND id<>?", [.text(day), .text(id ?? "")]).isEmpty {
                    throw YEXError.message("A journal entry already exists for this date.")
                }
            }
        default: break
        }
        var merged = (before ?? [:]).merging(p) { _, new in new }
        for rule in e.inherit ?? [] where (merged[rule.target] ?? .null).isNull {
            guard let parentID = merged[rule.via]?.string,
                  let parent = e.fields.first(where: { $0.name == rule.via })?.refs,
                  let value = try raw(parent, id: parentID)?[rule.source], !value.isNull else { continue }
            p[rule.target] = value
            merged[rule.target] = value
        }
        for f in e.fields {
            let v = merged[f.name] ?? .null
            if f.required && (v.isNull || v.string?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == true) {
                throw YEXError.message("\(f.name.replacingOccurrences(of: "_", with: " ").capitalized) is required.")
            }
            if let options = f.options, let value = p[f.name]?.string, !options.contains(value) {
                throw YEXError.message("Invalid \(f.name).")
            }
        }
        let rowID = id ?? uuid7()
        var values = p.filter { k, _ in e.fields.contains { $0.name == k } }
        values["id"] = .text(rowID)
        values["created_at"] = .text(before?.text("created_at") ?? ts)
        values["updated_at"] = .text(ts)
        try upsert(e.table, key: "id", row: values, preserve: ["created_at"])
        try dirty(name, rowID, ts)
        guard let after = try raw(name, id: rowID) else { throw YEXError.message("Could not read saved item.") }
        if name == "task", let before, !before.flag("done"), after.flag("done") {
            let recurrence = after.text("repeat")
            let base = Dates.parseDay(after.text("due_date")) ?? today
            let days = after.values("repeat_days").compactMap(\.string)
            if var next = Self.nextOccurrence(recurrence, days: days, from: base) {
                while Dates.distance(next, today) > 0, let following = Self.nextOccurrence(recurrence, days: days, from: next) { next = following }
                let keys = ["title", "notes", "priority", "due_time", "estimate_min", "repeat", "repeat_days", "increment", "subtasks", "subject_id", "lesson_id", "position"]
                var copy = after.filter { keys.contains($0.key) && !$0.value.isNull }
                if after.flag("increment") {
                    copy["title"] = .text(Self.bumpLastNumber(after.text("title")))
                }
                copy["subtasks"] = Subtask.reset(after.values("subtasks"))
                copy["due_date"] = .text(Dates.day(next))
                _ = try write("task", id: nil, copy, today: today)
            }
        }
        return Row(data: after)
    }

    /// "Lecture 53 — limits" → "Lecture 54 — limits". Increments the last run of digits (ASCII or
    /// Arabic-Indic), keeping zero padding ("Ep 09" → "Ep 10"); titles without a number are unchanged.
    static func bumpLastNumber(_ title: String) -> String {
        let chars = Array(title)
        func digit(_ c: Character) -> (value: UInt32, arabic: Bool)? {
            guard c.unicodeScalars.count == 1, let u = c.unicodeScalars.first?.value else { return nil }
            if (0x30...0x39).contains(u) { return (u - 0x30, false) }
            if (0x0660...0x0669).contains(u) { return (u - 0x0660, true) }
            return nil
        }
        guard let end = chars.lastIndex(where: { digit($0) != nil }) else { return title }
        var start = end
        while start > 0 && digit(chars[start - 1]) != nil { start -= 1 }
        let arabic = digit(chars[end])?.arabic ?? false
        let digits = chars[start...end].compactMap { digit($0)?.value }
        var carry: UInt32 = 1
        var outDigits = [UInt32](repeating: 0, count: digits.count)
        for i in stride(from: digits.count - 1, through: 0, by: -1) {
            let sum = digits[i] + carry
            outDigits[i] = sum % 10
            carry = sum / 10
        }
        if carry > 0 { outDigits.insert(carry, at: 0) }
        let base: UInt32 = arabic ? 0x0660 : 0x30
        let next = String(outDigits.compactMap { UnicodeScalar(base + $0).map(Character.init) })
        return String(chars[..<start]) + next + String(chars[(end + 1)...])
    }
    /// `days` (task.repeat_days) only applies to weekly; empty means the same weekday next week.
    static func nextOccurrence(_ repeatRule: String, days: [String] = [], from day: Date) -> Date? {
        switch repeatRule {
        case "daily": return Dates.add(1, to: day)
        case "weekly":
            return RepeatRule.next(days, after: day) ?? Dates.add(7, to: day)
        case "weekdays":
            let next = Dates.add(1, to: day)
            return Dates.calendar.component(.weekday, from: next) == 6 ? Dates.add(1, to: next) : next
        default: return nil
        }
    }
    /// Spaced review for a mistake or flashcard (hooks.rs review_mistake / review_flashcard).
    func review(_ id: String, grade: String, entity: String = "mistake", today: Date = Date()) throws -> Row {
        try transaction {
            let count = try raw(entity, id: id)?.int("review_count") ?? 0
            let ladder = [1, 3, 7, 14, 30, 60]
            func stage(_ n: Int) -> Int { ladder[min(max(n, 0), ladder.count - 1)] }
            let result: (count: Int, days: Int)
            switch grade {
            case "again": result = (0, 1)
            case "hard": result = (count, min(stage(count), 3))
            case "good": result = (count + 1, stage(count))
            case "easy": result = (count + 2, stage(count + 1))
            default: throw YEXError.message("Unknown review grade.")
            }
            return try write(entity, id: id, [
                "review_count": .int(result.count), "last_reviewed_at": .text(Dates.stamp()),
                "next_review_at": .text(Dates.day(Dates.add(result.days, to: today))),
                "status": .text(result.count >= 4 && grade != "again" ? "mastered" : entity == "flashcard" ? "learning" : "reviewing")
            ], today: today)
        }
    }
    func delete(_ name: String, id: String) throws {
        try transaction { try setDeleted(name, id: id, deletion: stamp(), matching: nil) }
    }
    func restore(_ name: String, id: String) throws {
        try transaction { try undelete(name, id: id) }
    }
    /// A chapter can't come back without its subject, so parents deleted on their own come back first.
    private func undelete(_ name: String, id: String) throws {
        guard let row = try raw(name, id: id), let deleted = row["deleted_at"]?.string else { return }
        if deleted == Self.gone { throw YEXError.message("This was deleted for good and can't be restored.") }
        for field in try entity(name).fields where field.cascade == true {
            if let parent = field.refs, let parentID = row[field.name]?.string { try undelete(parent, id: parentID) }
        }
        if name == "journal_entry", let day = row["date"]?.string,
           try !query("SELECT id FROM journal_entries WHERE date=? AND deleted_at IS NULL", [.text(day)]).isEmpty {
            throw YEXError.message("That day already has another journal entry. Delete that one first.")
        }
        // A parent that was just restored may have brought this row with it.
        try setDeleted(name, id: id, deletion: nil, matching: deleted)
    }
    private func setDeleted(_ name: String, id: String, deletion: String?, matching: String?) throws {
        let e = try entity(name)
        guard let row = try raw(name, id: id), row["deleted_at"]?.string == matching else { return }
        let ts = stamp(after: row.text("updated_at"))
        try query("UPDATE \(e.table) SET deleted_at=?, updated_at=? WHERE id=?", [.optional(deletion), .text(ts), .text(id)])
        try dirty(name, id, ts)
        for child in entities {
            for f in child.fields where f.cascade == true && f.refs == name {
                let ids = try query("SELECT id FROM \(child.table) WHERE \"\(f.name)\"=? AND deleted_at IS ?", [.text(id), .optional(matching)])
                for entry in ids { try setDeleted(child.name, id: entry.text("id"), deletion: deletion, matching: matching) }
            }
        }
    }
    func settings() throws -> Record {
        try Dictionary(uniqueKeysWithValues: query("SELECT * FROM kv").map { ($0.text("key"), try Value.parse($0.text("value"))) })
    }
    func setting(_ key: String) throws -> Value? {
        try query("SELECT value FROM kv WHERE key=?", [.text(key)]).first.map { try Value.parse($0.text("value")) }
    }
    func setSetting(_ key: String, _ value: Value) throws {
        try transaction {
            let old = try query("SELECT updated_at FROM kv WHERE key=?", [.text(key)]).first?.text("updated_at") ?? ""
            let ts = stamp(after: old)
            try upsert("kv", key: "key", row: ["key": .text(key), "value": .text(try value.json()), "updated_at": .text(ts)])
            try dirty("kv", key, ts)
        }
    }
    func dropLocalOnlyDirty() throws {
        for key in Self.localOnlySettings { try query("DELETE FROM sync_dirty WHERE entity='kv' AND id=?", [.text(key)]) }
    }
    func config(_ key: String) throws -> String? {
        try query("SELECT value FROM sync_config WHERE key=?", [.text(key)]).first?["value"]?.string
    }
    func setConfig(_ key: String, _ value: String) throws {
        try upsert("sync_config", key: "key", row: ["key": .text(key), "value": .text(value)])
    }
    func resetSync() throws {
        try transaction {
            try setConfig("last_pull_seq", "0")
            try exec("DELETE FROM sync_attachments_synced; DELETE FROM sync_dirty; DELETE FROM sync_config WHERE key='seen_att_seq';")
            for e in entities {
                try query("INSERT INTO sync_dirty SELECT ?, id, updated_at FROM \(e.table)", [.text(e.name)])
            }
            try query("INSERT INTO sync_dirty SELECT 'kv', key, updated_at FROM kv")
            try dropLocalOnlyDirty()
        }
    }
}
