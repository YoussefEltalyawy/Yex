import SwiftUI
import Observation

/// One entity's rows. Views that read a table only re-render when that table changes.
@Observable final class Table {
    var rows: [Row] = []
}

/// Everything the app needs from disk to start. Reading it takes a moment, so it can be made off the main thread.
struct StartData: @unchecked Sendable {
    let db: Database
    let syncDB: Database
    let deviceID: String
    let enabled: Bool
    let relayURL: String
    let paired: Bool
    let settings: Record
    let rows: [String: [Row]]

    init(db: Database) throws {
        self.db = db
        syncDB = try Database(directory: db.directory)
        deviceID = try db.config("device_id") ?? uuid7()
        try db.setConfig("device_id", deviceID)
        enabled = try db.config("enabled") == "1"
        relayURL = try db.config("relay_url") ?? ""
        paired = ((try? Vault.load(url: relayURL)) ?? nil) != nil
        settings = try db.settings()
        rows = try Dictionary(uniqueKeysWithValues: db.entities.map { ($0.name, try db.list($0.name)) })
    }
}

@MainActor @Observable
final class AppModel {
    var error: String?
    var syncStatus = "Not paired"
    private(set) var enabled = false
    private(set) var relayURL = ""
    private(set) var paired = false
    private(set) var busy = false
    private(set) var settings: Record = [:]
    /// Bumped when synced photos arrive so image views retry missing files.
    private(set) var attachmentsVersion = 0
    /// Bumped whenever any table's rows change.
    private(set) var revision = 0
    @ObservationIgnored private var usualTimes: UsualTimes?
    @ObservationIgnored let db: Database
    @ObservationIgnored let deviceID: String
    @ObservationIgnored private let syncDB: Database
    @ObservationIgnored private var tables: [String: Table] = [:]
    @ObservationIgnored private var active = false
    @ObservationIgnored private var loop: Task<Void, Never>?
    @ObservationIgnored private var socketLoop: Task<Void, Never>?
    @ObservationIgnored private var realtimeConnected = false
    @ObservationIgnored private var cycle: Task<Void, Never>?
    @ObservationIgnored private var rerun = false
    @ObservationIgnored private var generation = 0
    @ObservationIgnored private var reminders: Task<Void, Never>?
    /// Local edits push after 1.5 s of quiet (at most 8 s after the first); remote wakes and user actions sync immediately.
    @ObservationIgnored private lazy var localEdits = Debouncer(quiet: .milliseconds(1500), maxWait: .seconds(8)) { [weak self] in self?.requestSync() }
    /// Debounced rebuild of local notifications after exam, session, task or review changes.
    func scheduleReminders() {
        reminders?.cancel()
        reminders = Task { [weak self] in
            do { try await Task.sleep(for: .seconds(1.5)) } catch { return }
            guard let self else { return }
            await Reminders.reschedule(self)
        }
    }

    init(_ start: StartData) {
        db = start.db
        syncDB = start.syncDB
        deviceID = start.deviceID
        enabled = start.enabled
        relayURL = start.relayURL
        paired = start.paired
        settings = start.settings
        syncStatus = start.enabled && start.paired ? "Waiting for sync" : start.paired ? "Sync off" : "Not paired"
        for (name, rows) in start.rows {
            let table = Table()
            table.rows = rows
            tables[name] = table
        }
    }
    convenience init(db: Database) throws { try self.init(StartData(db: db)) }
    /// Opens the database and reads every table without holding up the screen.
    static func load(directory: URL) async throws -> AppModel {
        let start = try await Task.detached(priority: .userInitiated) { try StartData(db: Database(directory: directory)) }.value
        return AppModel(start)
    }

    func records(_ name: String) -> [Row] { tables[name]?.rows ?? [] }
    func row(_ name: String, _ id: String) -> Row? { id.isEmpty ? nil : records(name).first { $0.id == id } }
    func title(_ name: String, _ id: String) -> String {
        row(name, id)?.data.text(name == "subject" ? "name" : "title") ?? ""
    }
    func reloadAll() throws { try reload(Set(db.entities.map(\.name) + ["kv"])) }
    /// Re-reads only the given tables ("kv" = settings) and skips unchanged ones.
    func reload(_ names: Set<String>) throws {
        var widgetData = false
        for name in names {
            if name == "kv" {
                let next = try db.settings()
                if next != settings { settings = next; widgetData = true }
            } else if let table = tables[name] {
                let next = try db.list(name)
                if next != table.rows {
                    table.rows = next
                    revision &+= 1
                    if name == "task" || name == "focus_session" { usualTimes = nil }
                    if ["exam", "event", "task", "mistake", "flashcard"].contains(name) { scheduleReminders() }
                    if ["exam", "task", "mistake", "flashcard", "subject", "focus_session"].contains(name) { widgetData = true }
                }
            }
        }
        if widgetData { WidgetBridge.schedule(self) }
    }
    @discardableResult func perform(_ touched: Set<String>, _ work: () throws -> Void) -> Bool {
        do {
            try work()
            try reload(touched)
            if active && enabled && paired { localEdits.poke() }
            return true
        } catch {
            self.error = error.localizedDescription
            return false
        }
    }
    @discardableResult func save(_ name: String, _ id: String? = nil, _ data: Record) -> Bool {
        perform([name]) { _ = try db.save(name, id: id, data) }
    }
    /// Deletes cascade to children, so every table is refreshed.
    func remove(_ name: String, _ id: String) { perform(Set(db.entities.map(\.name))) { try db.delete(name, id: id) } }
    func setting(_ key: String, _ value: Value) { perform(["kv"]) { try db.setSetting(key, value) } }
    func review(_ id: String, _ grade: String, entity: String = "mistake") -> Bool {
        perform([entity]) { _ = try db.review(id, grade: grade, entity: entity) }
    }
    /// Worked out once per change, not once per task row.
    var usual: UsualTimes {
        let tasks = records("task"), sessions = records("focus_session")
        if let usualTimes { return usualTimes }
        let fresh = UsualTimes(tasks: tasks, sessions: sessions)
        usualTimes = fresh
        return fresh
    }
    var dueCards: [Row] {
        let today = Dates.day()
        return records("flashcard").filter { $0["status"] != "mastered" && isReviewDue($0, today: today) }
    }
    var dueTotal: Int { dueReviews.count + dueCards.count }
    var dueReviews: [Row] {
        let today = Dates.day()
        return records("mistake").filter { $0["status"] != "mastered" && !$0["next_review_at"].isEmpty && $0["next_review_at"] <= today }
    }

    func scene(_ isActive: Bool) {
        active = isActive
        loop?.cancel()
        if isActive {
            _ = try? db.expireArchive()
            requestSync()
            restartRealtime()
            scheduleReminders()
            WidgetBridge.schedule(self)
            loop = Task { [weak self] in
                while !Task.isCancelled {
                    let wait = (self?.realtimeConnected == true) ? 300 : 30
                    do { try await Task.sleep(for: .seconds(wait)) } catch { return }
                    self?.requestSync()
                }
            }
        } else {
            stopRealtime()
            localEdits.cancel()
            cancelCycle()
            WidgetBridge.publish(self)
        }
    }
    private func stopRealtime() {
        socketLoop?.cancel()
        socketLoop = nil
        realtimeConnected = false
    }
    private func restartRealtime() {
        stopRealtime()
        guard active, enabled, paired else { return }
        let url = relayURL, device = deviceID
        socketLoop = Task { [weak self] in
            var backoff = 1
            var dropped = false
            while !Task.isCancelled {
                guard let self, self.active, self.enabled, self.paired else { return }
                guard let pairing = try? Vault.load(url: url),
                      let base = try? Pairing.relayURL(pairing.url),
                      let ws = Relay(base: base, token: pairing.token).openSocket(device: device) else {
                    return
                }
                ws.resume()
                let pingTask = Task {
                    while !Task.isCancelled {
                        do {
                            try await Task.sleep(for: .seconds(30))
                            try await ws.send(.string("ping"))
                        } catch { return }
                    }
                }
                do {
                    try await ws.send(.string("ping"))
                    self.realtimeConnected = true
                    backoff = 1
                    if dropped {
                        dropped = false
                        self.requestSync()
                    }
                    while !Task.isCancelled {
                        let msg = try await ws.receive()
                        if Relay.isWakeMessage(msg) { self.requestSync() }
                    }
                } catch {
                    // Socket closed or relay doesn't support /ws yet; retry with backoff.
                }
                pingTask.cancel()
                ws.cancel(with: .goingAway, reason: nil)
                self.realtimeConnected = false
                dropped = true
                if Task.isCancelled { return }
                do { try await Task.sleep(for: .seconds(backoff)) } catch { return }
                backoff = min(15, backoff * 2)
            }
        }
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
        localEdits.cancel()
        if cycle != nil { rerun = true; return }
        let current = generation
        busy = true
        if syncStatus != "Up to date" { syncStatus = "Syncing…" }
        let connection = syncDB, device = deviceID, url = relayURL
        cycle = Task {
            defer {
                if current == generation {
                    busy = false
                    cycle = nil
                    if rerun { rerun = false; requestSync() }
                }
            }
            do {
                guard let pairing = try Vault.load(url: url) else { return }
                let relay = Relay(base: try Pairing.relayURL(pairing.url), token: pairing.token)
                let key = try WireCrypto.key(pairing.key)
                try await runSync(db: connection, relay: relay, key: key, device: device) { [weak self] touched in
                    await self?.remoteChanged(touched)
                }
                if current == generation { syncStatus = "Up to date" }
            } catch is CancellationError {
            } catch {
                if current == generation { syncStatus = error.localizedDescription }
            }
        }
    }
    private func remoteChanged(_ touched: Set<String>) {
        if touched.contains("attachments") { attachmentsVersion += 1 }
        do { try reload(touched) } catch { self.error = error.localizedDescription }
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
            restartRealtime()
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
            if on { requestSync(); restartRealtime() }
            else { stopRealtime(); cancelCycle(); syncStatus = "Sync off" }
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
                restartRealtime()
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
        do { try db.resetSync(); requestSync() } catch { self.error = error.localizedDescription }
    }
    func unpair() {
        stopRealtime()
        cancelCycle()
        do {
            try Vault.remove()
            try db.setConfig("enabled", "0")
            try db.setConfig("relay_url", "")
            try db.setSeenAttachmentSeq(nil)
            localEdits.cancel()
            enabled = false; paired = false; relayURL = ""; syncStatus = "Not paired"
        } catch { self.error = error.localizedDescription }
    }
}

/// Coalesces bursts of calls: fires `quiet` after the last poke, but never later than `maxWait` after the first.
@MainActor final class Debouncer {
    private let quiet: Duration, maxWait: Duration
    private let action: () -> Void
    private var task: Task<Void, Never>?
    private var deadline: ContinuousClock.Instant?
    init(quiet: Duration, maxWait: Duration, action: @escaping () -> Void) {
        self.quiet = quiet
        self.maxWait = maxWait
        self.action = action
    }
    var pending: Bool { task != nil }
    func poke() {
        let now = ContinuousClock.now
        let limit = deadline ?? now + maxWait
        deadline = limit
        task?.cancel()
        let fireAt = min(now + quiet, limit)
        task = Task { [weak self] in
            do { try await Task.sleep(until: fireAt, clock: .continuous) } catch { return }
            guard let self else { return }
            self.task = nil
            self.deadline = nil
            self.action()
        }
    }
    func cancel() {
        task?.cancel()
        task = nil
        deadline = nil
    }
}
