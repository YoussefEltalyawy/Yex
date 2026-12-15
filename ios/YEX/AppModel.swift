import SwiftUI
import QuartzCore

@MainActor
final class AppModel: ObservableObject {
    @Published private(set) var rows: [String: [Row]] = [:]
    @Published var error: String?
    @Published var syncStatus = "Not paired"
    @Published private(set) var enabled = false
    @Published private(set) var relayURL = ""
    @Published private(set) var paired = false
    @Published private(set) var busy = false
    @Published private(set) var settings: Record = [:]
    @Published var timer = FocusClock()
    let db: Database
    let deviceID: String
    private var active = false
    private var loop: Task<Void, Never>?
    private var cycle: Task<Void, Never>?
    private var rerun = false
    private var generation = 0
    private var seenFocusAt = 0.0
    private var seenCommand = ""
    private var pendingCommandAt = 0.0

    init(db: Database) throws {
        self.db = db
        let id = try db.config("device_id") ?? uuid7()
        deviceID = id
        try db.setConfig("device_id", id)
        enabled = try db.config("enabled") == "1"
        relayURL = try db.config("relay_url") ?? ""
        paired = ((try? Vault.load(url: relayURL)) ?? nil) != nil
        syncStatus = enabled && paired ? "Waiting for sync" : paired ? "Sync off" : "Not paired"
        try reload()
        seenCommand = settings["focus.command"]?.object.text("id") ?? ""
        receiveFocus()
    }

    func records(_ name: String) -> [Row] { rows[name] ?? [] }
    func title(_ name: String, _ id: String) -> String {
        let row = records(name).first { $0.id == id }
        return row?.data.text(name == "subject" ? "name" : "title") ?? ""
    }
    func reload() throws {
        rows = try Dictionary(uniqueKeysWithValues: db.entities.map { ($0.name, try db.list($0.name)) })
        settings = try Dictionary(uniqueKeysWithValues: db.query("SELECT * FROM kv").map { ($0.text("key"), try Value.parse($0.text("value"))) })
    }
    @discardableResult func perform(_ work: () throws -> Void) -> Bool {
        do {
            try work()
            try reload()
            requestSync()
            return true
        } catch {
            self.error = error.localizedDescription
            return false
        }
    }
    @discardableResult func save(_ name: String, _ id: String? = nil, _ data: Record) -> Bool {
        perform { _ = try db.save(name, id: id, data) }
    }
    func remove(_ name: String, _ id: String) { perform { try db.delete(name, id: id) } }
    func setting(_ key: String, _ value: Value) { perform { try db.setSetting(key, value) } }
    func review(_ id: String, _ grade: String) -> Bool { perform { _ = try db.review(id, grade: grade) } }
    var dueReviews: [Row] { records("mistake").filter { !$0["next_review_at"].isEmpty && $0["next_review_at"] <= Dates.day() } }

    func scene(_ isActive: Bool) {
        active = isActive
        loop?.cancel()
        if isActive {
            requestSync()
            loop = Task { [weak self] in
                while !Task.isCancelled {
                    do { try await Task.sleep(for: .seconds(10)) } catch { return }
                    self?.requestSync()
                }
            }
        } else { cancelCycle() }
    }
    private func cancelCycle() {
        generation += 1
        cycle?.cancel()
        cycle = nil
        busy = false
        rerun = false
    }
    func requestSync() {
        guard active, enabled, paired else { return }
        if cycle != nil { rerun = true; return }
        let current = generation
        busy = true
        syncStatus = "Syncing…"
        cycle = Task {
            defer {
                if current == generation {
                    busy = false
                    cycle = nil
                    if rerun { rerun = false; requestSync() }
                }
            }
            do {
                guard let pairing = try Vault.load(url: relayURL) else { return }
                let relay = Relay(base: try Pairing.relayURL(pairing.url), token: pairing.token)
                let key = try WireCrypto.key(pairing.key)
                @MainActor func pushPull() async throws {
                    for _ in 0..<100 {
                        try Task.checkCancellation()
                        let push = try db.pushBatch(key: key)
                        let cursor = Int(try db.config("last_pull_seq") ?? "") ?? 0
                        let r = try await relay.sync(SyncRequest(device_id: deviceID, since_seq: cursor, push: push))
                        try Task.checkCancellation()
                        try db.applyPage(r.pull, clearing: push, cursor: r.next_seq, key: key)
                        if !r.pull.isEmpty { try reload(); receiveFocus() }
                        let dirty = try db.query("SELECT 1 FROM sync_dirty LIMIT 1")
                        if !r.has_more && dirty.isEmpty { return }
                        if r.has_more && r.next_seq <= cursor { throw YEXError.message("Relay pagination stopped advancing.") }
                    }
                }
                try await pushPull()
                let attached = try await relay.transferAttachments(at: db.attachments, key: key)
                try Task.checkCancellation()
                try db.transaction {
                    for f in attached {
                        guard let name = f.name else { continue }
                        try db.upsert("sync_attachments_synced", key: "name", row: [
                            "name": .text(name), "sha256": .text(f.sha256), "size_bytes": .int(f.size_bytes), "synced_at": .text(Dates.stamp())
                        ])
                    }
                    try db.setConfig("last_ok", Dates.stamp())
                }
                try reload()
                syncStatus = "Up to date"
            } catch {
                if current == generation { syncStatus = error.localizedDescription }
            }
        }
    }
    func pair(_ json: String) -> Bool {
        do {
            let p = try JSONDecoder().decode(Pairing.self, from: Data(json.utf8))
            try p.validate()
            cancelCycle()
            try Vault.save(p)
            try db.setConfig("relay_url", p.url)
            try db.setConfig("enabled", "1")
            try db.resetSync()
            relayURL = p.url
            paired = true
            enabled = true
            syncStatus = "Paired"
            requestSync()
            return true
        } catch {
            self.error = "Pairing failed. Check the desktop pairing JSON, relay URL and encryption key."
            return false
        }
    }
    func toggleSync(_ on: Bool) {
        do {
            try db.setConfig("enabled", on ? "1" : "0")
            enabled = on
            if on { requestSync() }
            else { cancelCycle(); syncStatus = "Sync off" }
        } catch { self.error = error.localizedDescription }
    }
    func updateRelay(_ text: String) -> Bool {
        do {
            let url = try Pairing.relayURL(text).absoluteString
            if url != relayURL {
                cancelCycle()
                try db.setConfig("relay_url", url)
                try db.resetSync()
                relayURL = url
                requestSync()
            }
            return true
        } catch { self.error = error.localizedDescription; return false }
    }
    func testRelay(_ text: String) {
        Task {
            do { try await Relay(base: Pairing.relayURL(text)).health(); error = "Relay is reachable and supports YEX sync v1." }
            catch { self.error = error.localizedDescription }
        }
    }
    func fullSync() {
        cancelCycle()
        perform { try db.resetSync() }
    }
    func unpair() {
        cancelCycle()
        do {
            try Vault.remove()
            try db.setConfig("enabled", "0")
            try db.setConfig("relay_url", "")
            enabled = false; paired = false; relayURL = ""; syncStatus = "Not paired"
        } catch { self.error = error.localizedDescription }
    }
    func focus(_ action: String, mode: String? = nil, task: String? = nil, subject: String? = nil) {
        if timer.mirrored && timer.status != "idle" {
            let now = Date().timeIntervalSince1970 * 1000
            pendingCommandAt = now
            var cmd: Record = ["id": .text(uuid7()), "at": .real(now), "action": .text(action)]
            if let mode { cmd["mode"] = .text(mode) }
            if action == "set_task" { cmd["task_id"] = .optional(task); cmd["subject_id"] = .optional(subject) }
            seenCommand = cmd.text("id")
            setting("focus.command", .object(cmd))
            return
        }
        applyFocus(action, mode: mode, task: task, subject: subject)
    }
    private func applyFocus(_ action: String, mode: String? = nil, task: String? = nil, subject: String? = nil) {
        var clock = timer
        clock.mirrored = false
        var log: Record?
        switch action {
        case "start", "resume":
            if clock.status == "idle", let mode { clock.mode = mode }
            clock.start()
        case "pause": clock.pause()
        case "finish", "complete":
            if clock.phase == "focus", clock.elapsed >= 1 {
                log = ["started_at": .text(clock.sessionStarted ?? Dates.stamp()),
                       "ended_at": .text(Dates.stamp()), "duration_sec": .int(Int(clock.elapsed.rounded())),
                       "mode": .text(clock.mode), "kind": .text("focus"), "completed": .bool(true),
                       "task_id": .optional(clock.task), "subject_id": .optional(clock.subject)]
            }
            if action == "complete", clock.mode == "pomodoro" { clock.advancePomodoro() }
            else { clock.reset() }
        case "reset": clock.reset()
        case "mode":
            guard clock.status == "idle", let mode else { return }
            clock.mode = mode; clock.reset()
        case "set_task": clock.task = task; clock.subject = subject
        default: return
        }
        let now = Date().timeIntervalSince1970 * 1000
        if perform({
            if let log { _ = try db.save("focus_session", log) }
            try db.setSetting("focus.state", .object(clock.wire(at: now, device: deviceID)))
        }) {
            timer = clock
            seenFocusAt = now
        }
    }
    private func receiveFocus() {
        let state = settings["focus.state"]?.object ?? [:]
        if let time = state["updated_at"]?.number, time > seenFocusAt {
            seenFocusAt = time
            if state.text("device_id") != deviceID, timer.status == "idle" || timer.mirrored {
                timer = FocusClock(remote: state)
            } else if state.text("device_id") == deviceID, timer.status == "idle", !timer.mirrored {
                timer = FocusClock(remote: state)
                timer.mirrored = false
            }
            if time >= pendingCommandAt { pendingCommandAt = 0 }
        }
        let command = settings["focus.command"]?.object ?? [:]
        let id = command.text("id")
        if !id.isEmpty, id != seenCommand, let when = command["at"]?.number {
            seenCommand = id
            if !timer.mirrored, abs(Date().timeIntervalSince1970 * 1000 - when) <= 300_000 {
                applyFocus(command.text("action"), mode: command["mode"]?.string, task: command["task_id"]?.string, subject: command["subject_id"]?.string)
                setting("focus.command", .null)
            }
        }
    }
    func focusTick() {
        if !timer.mirrored, timer.status == "running", let limit = timer.limit, timer.elapsed >= limit {
            applyFocus("complete")
        }
    }
}

struct FocusClock {
    var mode = "stopwatch"
    var status = "idle"
    var phase = "focus"
    var cycle = 0
    var task: String?
    var subject: String?
    var sessionStarted: String?
    var runWall: Double?
    var runMono: Double?
    var accumulated: Double = 0
    var countdownMinutes = 25
    var mirrored = false
    var elapsed: Double { accumulated + (runMono.map { max(0, CACurrentMediaTime() - $0) } ?? 0) }
    var limit: Double? {
        if mode == "countdown" { return Double(countdownMinutes * 60) }
        if mode == "pomodoro" {
            return phase == "focus" ? 1500 : phase == "long_break" ? 900 : 300
        }
        return nil
    }
    init() {}
    init(remote r: Record) {
        mode = r.text("mode", "stopwatch"); status = r.text("status", "idle"); phase = r.text("phase", "focus")
        cycle = r.int("cycle"); task = r["task_id"]?.string; subject = r["subject_id"]?.string
        sessionStarted = r["session_started_at"]?.string; accumulated = max(0, r["accumulated"]?.number ?? 0)
        countdownMinutes = min(180, max(1, r["countdown_minutes"]?.int ?? 25))
        if status == "running", let wall = r["run_started_at"]?.number {
            runWall = wall
            runMono = CACurrentMediaTime() - max(0, (Date().timeIntervalSince1970 * 1000 - wall) / 1000)
        }
        mirrored = true
    }
    mutating func start() {
        guard status != "running" else { return }
        if status == "idle" { sessionStarted = Dates.stamp() }
        status = "running"; runMono = CACurrentMediaTime(); runWall = Date().timeIntervalSince1970 * 1000
    }
    mutating func pause() {
        guard status == "running" else { return }
        accumulated = elapsed; runWall = nil; runMono = nil; status = "paused"
    }
    mutating func reset() { phase = "focus"; cycle = 0; clearRun() }
    private mutating func clearRun() {
        accumulated = 0; runMono = nil; runWall = nil; sessionStarted = nil; status = "idle"
    }
    mutating func advancePomodoro() {
        clearRun()
        if phase == "focus" { cycle += 1; phase = cycle.isMultiple(of: 4) ? "long_break" : "short_break" }
        else { phase = "focus" }
    }
    func wire(at now: Double, device: String) -> Record {
        ["status": .text(status), "mode": .text(mode), "phase": .text(phase), "cycle": .int(cycle),
         "task_id": .optional(task), "subject_id": .optional(subject), "accumulated": .real((accumulated * 10).rounded() / 10),
         "run_started_at": runWall.map(Value.real) ?? .null, "session_started_at": .optional(sessionStarted),
         "updated_at": .real(now), "device_id": .text(device), "countdown_minutes": .int(countdownMinutes)]
    }
}
