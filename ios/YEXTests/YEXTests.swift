import CryptoKit
import XCTest
import SwiftUI
import WidgetKit
@testable import YEX

final class CryptoTests: XCTestCase {
    let key = SymmetricKey(size: .bits256)

    func testWireFormatLayout() throws {
        let plaintext = Data("hello yex".utf8)
        let sealed = try WireCrypto.seal(plaintext, key: key, aad: "task:abc")
        XCTAssertEqual(sealed.first, 0x01)
        XCTAssertEqual(sealed.count, 1 + 12 + plaintext.count + 16)
        let box = try ChaChaPoly.SealedBox(combined: sealed.dropFirst())
        XCTAssertEqual(box.nonce.withUnsafeBytes { Data($0) }, sealed[1..<13])
        XCTAssertEqual(box.ciphertext, sealed[13..<(13 + plaintext.count)])
        XCTAssertEqual(box.tag, sealed.suffix(16))
        XCTAssertEqual(try WireCrypto.open(sealed, key: key, aad: "task:abc"), plaintext)
    }

    func testAADTamperingRejected() throws {
        let sealed = try WireCrypto.seal(Data("x".utf8), key: key, aad: "task:1")
        XCTAssertThrowsError(try WireCrypto.open(sealed, key: key, aad: "task:2"))
        XCTAssertThrowsError(try WireCrypto.open(sealed, key: SymmetricKey(size: .bits256), aad: "task:1"))
        var flipped = sealed
        flipped[20] ^= 0xFF
        XCTAssertThrowsError(try WireCrypto.open(flipped, key: key, aad: "task:1"))
        var version = sealed
        version[0] = 0x02
        XCTAssertThrowsError(try WireCrypto.open(version, key: key, aad: "task:1"))
    }

    func testEnvelopeRoundTripAndMismatch() throws {
        let env = Envelope(entity: "task", id: "id1", updated_at: "2026-01-01T00:00:00.000Z", data: ["title": .text("Read")])
        let wire = try WireRow(env, key: key)
        XCTAssertEqual(try wire.envelope(key: key).data["title"], .text("Read"))
        var swapped = wire
        swapped.id = "id2"
        XCTAssertThrowsError(try swapped.envelope(key: key))
    }

    func testMultiChunkAttachmentVerification() throws {
        var bytes = Data(count: WireCrypto.chunkSize * 2 + 1234)
        for i in 0..<bytes.count { bytes[i] = UInt8(truncatingIfNeeded: i &* 31) }
        let chunks = try WireCrypto.sealChunks(bytes, name: "a.jpg", key: key)
        XCTAssertEqual(chunks.count, 3)
        let sha = WireCrypto.sha(bytes)
        XCTAssertEqual(try WireCrypto.openChunks(chunks, name: "a.jpg", key: key, sha256: sha), bytes)
        XCTAssertThrowsError(try WireCrypto.openChunks([chunks[1], chunks[0], chunks[2]], name: "a.jpg", key: key, sha256: sha))
        XCTAssertThrowsError(try WireCrypto.openChunks(chunks, name: "b.jpg", key: key, sha256: sha))
        XCTAssertThrowsError(try WireCrypto.openChunks(chunks, name: "a.jpg", key: key, sha256: String(repeating: "0", count: 64)))
    }

    func testPairingValidation() throws {
        let k = Data(repeating: 7, count: 32).base64EncodedString()
        XCTAssertNoThrow(try Pairing(v: 1, url: "https://relay.example.com", token: "tok", key: k).validate())
        XCTAssertThrowsError(try Pairing(v: 1, url: "http://relay.example.com", token: "tok", key: k).validate())
        XCTAssertThrowsError(try Pairing(v: 1, url: "https://relay.example.com", token: "tok", key: "short").validate())
    }

    func testPOSIXDates() {
        let d = Date(timeIntervalSince1970: 1_800_000_000)
        XCTAssertEqual(Dates.stamp(d), "2027-01-15T08:00:00.000Z")
        XCTAssertTrue(Dates.day(d).allSatisfy { $0.isASCII })
    }
}

final class SyncEfficiencyTests: XCTestCase {
    var dirs: [URL] = []
    func makeDB() throws -> Database {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        dirs.append(dir)
        return try Database(directory: dir)
    }
    override func tearDown() { dirs.forEach { try? FileManager.default.removeItem(at: $0) } }

    func testAttachmentSeqGating() throws {
        XCTAssertTrue(Database.shouldTransferAttachments(attSeq: nil, seen: 4, localPending: false), "old relay: always list")
        XCTAssertTrue(Database.shouldTransferAttachments(attSeq: 5, seen: 4, localPending: false))
        XCTAssertTrue(Database.shouldTransferAttachments(attSeq: 5, seen: nil, localPending: false))
        XCTAssertFalse(Database.shouldTransferAttachments(attSeq: 5, seen: 5, localPending: false))
        XCTAssertTrue(Database.shouldTransferAttachments(attSeq: 5, seen: 5, localPending: true))

        let db = try makeDB()
        XCTAssertNil(try db.seenAttachmentSeq)
        try db.setSeenAttachmentSeq(7)
        XCTAssertEqual(try db.seenAttachmentSeq, 7)
        try db.resetSync()
        XCTAssertNil(try db.seenAttachmentSeq, "force resync clears it")
        try db.setSeenAttachmentSeq(7)
        try db.setSeenAttachmentSeq(nil)
        XCTAssertNil(try db.seenAttachmentSeq)

        // Pending detection compares names + sizes with what was last synced.
        XCTAssertFalse(try db.localAttachmentsPending())
        try FileManager.default.createDirectory(at: db.attachments, withIntermediateDirectories: true)
        try Data(repeating: 1, count: 10).write(to: db.attachments.appendingPathComponent("a.png"))
        XCTAssertTrue(try db.localAttachmentsPending())
        try db.upsert("sync_attachments_synced", key: "name", row: ["name": .text("a.png"), "sha256": .text("x"), "size_bytes": .int(10), "synced_at": .text(Dates.stamp())])
        XCTAssertFalse(try db.localAttachmentsPending())
        try Data(repeating: 1, count: 12).write(to: db.attachments.appendingPathComponent("a.png"))
        XCTAssertTrue(try db.localAttachmentsPending(), "size change counts as pending")

        let old = try JSONDecoder().decode(SyncResponse.self, from: Data(#"{"pull":[],"next_seq":3,"has_more":false}"#.utf8))
        XCTAssertNil(old.att_seq)
        let new = try JSONDecoder().decode(SyncResponse.self, from: Data(#"{"pull":[],"next_seq":3,"has_more":false,"att_seq":9}"#.utf8))
        XCTAssertEqual(new.att_seq, 9)
    }

    func testLocalOnlySettingsNeverSync() throws {
        let db = try makeDB()
        try db.setSetting("focus.state", .text("running"))
        try db.setSetting("focus.command", .text("pause"))
        try db.setSetting("profile.name", .text("Youssef"))
        XCTAssertEqual(try db.query("SELECT id FROM sync_dirty").map { $0.text("id") }, ["profile.name"])
        try db.resetSync()
        XCTAssertEqual(try db.query("SELECT id FROM sync_dirty WHERE entity='kv'").map { $0.text("id") }, ["profile.name"])
        // Already-queued rows from older builds are dropped on open.
        try db.query("INSERT INTO sync_dirty(entity,id,updated_at) VALUES('kv','focus.state',?)", [.text(Dates.stamp())])
        let reopened = try Database(directory: db.directory)
        XCTAssertTrue(try reopened.query("SELECT 1 FROM sync_dirty WHERE id='focus.state'").isEmpty)
        // Remote focus.* rows are ignored.
        let key = SymmetricKey(size: .bits256)
        let wire = try WireRow(Envelope(entity: "kv", id: "focus.command", updated_at: "2999-01-01T00:00:00Z", data: ["value": .text("stop")]), key: key)
        try db.applyPage([wire], cursor: 1, key: key)
        XCTAssertEqual(try db.setting("focus.command"), .text("pause"))
    }

    @MainActor func testDebounceCoalescesBursts() async throws {
        var fired = 0
        let d = Debouncer(quiet: .milliseconds(800), maxWait: .milliseconds(1500)) { fired += 1 }
        for _ in 0..<5 { d.poke(); try await Task.sleep(for: .milliseconds(30)) }
        XCTAssertEqual(fired, 0, "still typing")
        try await Task.sleep(for: .milliseconds(1600))
        XCTAssertEqual(fired, 1, "one sync after the burst")
        // Continuous typing still flushes by maxWait.
        for _ in 0..<12 { d.poke(); try await Task.sleep(for: .milliseconds(250)) }
        XCTAssertGreaterThanOrEqual(fired, 2, "maxWait forces a sync during a long burst")
        d.cancel()
        let before = fired
        try await Task.sleep(for: .milliseconds(1800))
        XCTAssertEqual(fired, before, "cancel drops the pending sync")
    }
}

final class DatabaseTests: XCTestCase {
    var dirs: [URL] = []
    func makeDB() throws -> Database {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        dirs.append(dir)
        return try Database(directory: dir)
    }
    override func tearDown() { dirs.forEach { try? FileManager.default.removeItem(at: $0) } }

    func testMigrationNoSeedAndCRUD() throws {
        let db = try makeDB()
        XCTAssertEqual(db.entities.count, 13)
        XCTAssertTrue(try db.list("subject").isEmpty)
        let s = try db.save("subject", ["name": .text("Physics"), "icon": .text("atom")])
        XCTAssertEqual(s.data["color"], .text("sky"))
        let c = try db.save("chapter", ["subject_id": .text(s.id), "name": .text("Waves")])
        let l = try db.save("lesson", ["chapter_id": .text(c.id), "name": .text("Sound")])
        XCTAssertEqual(l["subject_id"], s.id, "inherit fills subject_id")
        _ = try db.save("lesson", id: l.id, ["notes": .text("# Notes")])
        XCTAssertFalse(try db.raw("lesson", id: l.id)!.text("notes_updated_at").isEmpty)
        try db.delete("subject", id: s.id)
        XCTAssertTrue(try db.list("lesson").isEmpty, "cascade soft-deletes children")
        try db.restore("subject", id: s.id)
        XCTAssertEqual(try db.list("lesson").count, 1)
        XCTAssertThrowsError(try db.save("task", ["title": .text("")]))
    }

    func testRepeatingWeekdayTaskSkipsFriday() throws {
        let db = try makeDB()
        // 2026-12-17 is a Thursday; next weekday occurrence must skip Friday to Saturday.
        let thursday = Dates.parseDay("2026-12-17")!
        let t = try db.save("task", ["title": .text("Revise"), "repeat": .text("weekdays"), "due_date": .text("2026-12-17")], today: thursday)
        _ = try db.save("task", id: t.id, ["done": .bool(true)], today: thursday)
        XCTAssertFalse(try db.raw("task", id: t.id)!.text("done_at").isEmpty)
        let open = try db.list("task").filter { !$0.data.flag("done") }
        XCTAssertEqual(open.count, 1)
        XCTAssertEqual(open[0]["due_date"], "2026-12-19")
        XCTAssertEqual(Database.nextOccurrence("daily", from: thursday).map { Dates.day($0) }, "2026-12-18")
        _ = try db.save("task", id: t.id, ["done": .bool(false)])
        XCTAssertEqual(try db.raw("task", id: t.id)!["done_at"], .null)
    }

    func testWeeklyTaskRepeatsOnChosenDays() throws {
        let db = try makeDB()
        // 2026-12-22 is a Tuesday.
        let tuesday = Dates.parseDay("2026-12-22")!, saturday = Dates.parseDay("2026-12-26")!
        let t = try db.save("task", ["title": .text("Math Lecture 36"), "repeat": .text("weekly"), "repeat_days": .array([.text("sat"), .text("tue")]),
                                     "subtasks": Subtask.values([Subtask(title: "Classwork", done: true), Subtask(title: "Homework")]),
                                     "increment": .bool(true), "due_date": .text("2026-12-22")], today: tuesday)
        _ = try db.save("task", id: t.id, ["done": .bool(true)], today: tuesday)
        let second = try XCTUnwrap(db.list("task").first { !$0.data.flag("done") })
        XCTAssertEqual(second["title"], "Math Lecture 37")
        XCTAssertEqual(second["due_date"], "2026-12-26")
        XCTAssertEqual(Subtask.list(second.data.values("subtasks")).map(\.title), ["Classwork", "Homework"])
        XCTAssertFalse(Subtask.list(second.data.values("subtasks")).contains { $0.done }, "the next repeat starts unticked")
        XCTAssertEqual(RepeatRule.days(of: second), ["sat", "tue"])
        _ = try db.save("task", id: second.id, ["done": .bool(true)], today: saturday)
        let third = try XCTUnwrap(db.list("task").first { !$0.data.flag("done") })
        XCTAssertEqual(third["due_date"], "2026-12-29")
        XCTAssertEqual(RepeatRule.label(["tue", "sat"]), "Sat and Tue")
        XCTAssertEqual(RepeatRule.days(rule: "weekly", stored: [], due: "2026-12-22"), ["tue"])
        XCTAssertEqual(RepeatRule.rule(for: RepeatRule.week.map(\.key)).rule, "daily")
    }

    func testExamScoreMarksDone() throws {
        let db = try makeDB()
        let e = try db.save("exam", ["title": .text("Trial"), "date": .text("2026-12-01")])
        XCTAssertEqual(e["status"], "upcoming")
        _ = try db.save("exam", id: e.id, ["score": .real(45), "max_score": .real(50)])
        XCTAssertEqual(try db.raw("exam", id: e.id)!.text("status"), "done")
    }

    func testMistakeReviewLadder() throws {
        let db = try makeDB()
        let today = Dates.parseDay("2026-12-15")!
        let m = try db.save("mistake", ["question": .text("Sign error"), "format": .text("mcq"), "choices": .array([.text("a"), .text("b")]), "correct_choice": .int(1)], today: today)
        XCTAssertEqual(m["next_review_at"], "2026-12-16")
        XCTAssertThrowsError(try db.save("mistake", id: m.id, ["my_choice": .int(5)]))
        func check(_ grade: String, count: Int, day: String) throws {
            let r = try db.review(m.id, grade: grade, today: today)
            XCTAssertEqual(r.data.int("review_count"), count, grade)
            XCTAssertEqual(r["next_review_at"], day, grade)
        }
        try check("good", count: 1, day: "2026-12-16")   // stage(0)=1
        try check("good", count: 2, day: "2026-12-18")   // stage(1)=3
        try check("hard", count: 2, day: "2026-12-18")   // min(stage(2), 3)
        try check("easy", count: 4, day: "2026-12-29")   // stage(3)
        XCTAssertEqual(try db.raw("mistake", id: m.id)?.text("status"), "mastered")
        try check("again", count: 0, day: "2026-12-16")
        XCTAssertEqual(try db.raw("mistake", id: m.id)?.text("status"), "reviewing")
        XCTAssertThrowsError(try db.review(m.id, grade: "meh"))
    }

    func testJournalRules() throws {
        let db = try makeDB()
        _ = try db.save("journal_entry", ["date": .text("2026-12-15"), "energy": .int(3)])
        XCTAssertThrowsError(try db.save("journal_entry", ["date": .text("2026-12-15")]))
        XCTAssertThrowsError(try db.save("journal_entry", ["date": .text("2026-12-16"), "energy": .int(6)]))
    }

    func testDirtyTracking() throws {
        let db = try makeDB()
        let t = try db.save("task", ["title": .text("A")])
        try db.setSetting("profile.name", .text("Youssef"))
        let dirty = try db.query("SELECT entity,id FROM sync_dirty").map { "\($0.text("entity")):\($0.text("id"))" }
        XCTAssertEqual(Set(dirty), ["task:\(t.id)", "kv:profile.name"])
    }

    func testFieldsDroppedByOlderVersionAreFilledAfterUpdate() throws {
        let key = SymmetricKey(size: .bits256)
        let a = try makeDB(), b = try makeDB()
        let t = try a.save("task", ["title": .text("Math Lecture 36"), "repeat": .text("weekly"), "repeat_days": .array([.text("sat"), .text("tue")]),
                                     "subtasks": Subtask.values([Subtask(title: "Homework")])])
        let rows = try a.pushBatch(key: key)
        try b.applyPage(rows, cursor: 99, key: key)
        // What an older version leaves behind: the row and cursor are current, the new fields are empty.
        try b.query("UPDATE tasks SET subtasks='[]', repeat_days='[]' WHERE id=?", [.text(t.id)])
        try b.refetchIfSchemaChanged()
        XCTAssertEqual(try b.config("last_pull_seq"), "0")
        try b.applyPage(rows, cursor: 99, key: key)
        let got = try XCTUnwrap(b.list("task").first)
        XCTAssertEqual(Subtask.list(got.data.values("subtasks")).map(\.title), ["Homework"])
        XCTAssertEqual(RepeatRule.days(of: got), ["sat", "tue"])
        XCTAssertTrue(try b.query("SELECT 1 FROM sync_dirty").isEmpty)
        try b.refetchIfSchemaChanged()
        XCTAssertEqual(try b.config("last_pull_seq"), "99", "only once per schema")
    }

    func testTwoDeviceEncryptedSyncRoundTrip() throws {
        let key = SymmetricKey(size: .bits256)
        let a = try makeDB(), b = try makeDB()
        let s = try a.save("subject", ["name": .text("Arabic"), "icon": .text("arabic")])
        let t = try a.save("task", ["title": .text("اقرأ الدرس"), "subject_id": .text(s.id)])
        try a.setSetting("countdown.title", .object(["status": .text("idle")]))
        try a.setSetting("focus.state", .object(["status": .text("running")]))
        // A pushes to relay (simulated as an in-memory log); B pulls.
        var relay: [WireRow] = []
        let push = try a.pushBatch(key: key)
        XCTAssertEqual(push.count, 3)
        relay += push
        try a.applyPage([], clearing: push, cursor: relay.count, key: key)
        XCTAssertTrue(try a.query("SELECT 1 FROM sync_dirty").isEmpty)
        try b.applyPage(relay, cursor: relay.count, key: key)
        XCTAssertEqual(try b.raw("task", id: t.id)?.text("title"), "اقرأ الدرس")
        XCTAssertEqual(try b.setting("countdown.title")?.object.text("status"), "idle")
        XCTAssertNil(try b.setting("focus.state"), "local-only settings never leave the device")
        XCTAssertTrue(try b.query("SELECT 1 FROM sync_dirty").isEmpty, "pulled rows do not echo")
        // B edits; LWW: newer wins, older is ignored.
        _ = try b.save("task", id: t.id, ["done": .bool(true)])
        let back = try b.pushBatch(key: key)
        try a.applyPage(back, cursor: 99, key: key)
        XCTAssertEqual(try a.raw("task", id: t.id)?.flag("done"), true)
        try a.applyPage(push, cursor: 100, key: key)
        XCTAssertEqual(try a.raw("task", id: t.id)?.flag("done"), true, "stale row must not overwrite")
        XCTAssertEqual(try a.config("last_pull_seq"), "100")
        // Unknown entity is preserved.
        let unknown = try WireRow(Envelope(entity: "gym_set", id: "g1", updated_at: Dates.stamp(), data: ["reps": .int(5)]), key: key)
        try a.applyPage([unknown], cursor: 101, key: key)
        XCTAssertEqual(try a.query("SELECT entity FROM sync_unknown").first?.text("entity"), "gym_set")
        // In-flight edit guard: a newer local edit stays dirty after clearing an older push.
        let p1 = try a.pushBatch(key: key).filter { $0.entity == "task" }
        _ = try a.save("task", id: t.id, ["title": .text("edited after push")])
        try a.applyPage([], clearing: p1, cursor: 101, key: key)
        XCTAssertEqual(try a.query("SELECT id FROM sync_dirty WHERE entity='task'").count, 1)
    }
}

@MainActor
final class SplashTests: XCTestCase {
    func testLoadingInTheBackgroundReadsTheSameData() async throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: dir) }
        let before = try AppModel(db: Database(directory: dir))
        XCTAssertTrue(before.save("subject", nil, ["name": .text("Physics")]))
        XCTAssertTrue(before.save("task", nil, ["title": .text("مراجعة"), "due_date": .text(Dates.day())]))
        before.setting("profile.name", .text("Test"))

        let loaded = try await AppModel.load(directory: dir)
        for e in before.db.entities { XCTAssertEqual(loaded.records(e.name), before.records(e.name), e.name) }
        XCTAssertEqual(loaded.settings, before.settings)
        XCTAssertEqual(loaded.deviceID, before.deviceID)
        XCTAssertTrue(loaded.save("subject", nil, ["name": .text("Math")]))
        XCTAssertEqual(loaded.records("subject").count, 2)
    }

    func testTheSplashKeepsItsMomentHoweverLongLoadingTakes() async {
        let stage = SplashStage()
        XCTAssertEqual(stage.remaining(), SplashStage.minimum)
        let waiting = Task { await stage.shown() }
        await Task.yield()
        stage.markShown()
        await waiting.value
        await stage.shown()
        let at = stage.shownAt!
        stage.markShown()
        XCTAssertEqual(stage.shownAt, at)
        XCTAssertEqual(stage.remaining(now: at), SplashStage.minimum)
        XCTAssertEqual(stage.remaining(now: at.advanced(by: .milliseconds(350))), .milliseconds(500))
        XCTAssertEqual(stage.remaining(now: at.advanced(by: .seconds(4))), .zero)
    }

    func testItPlaysOnceOnScreenAndLeavesOnlyAfterFading() async throws {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let shown = expectation(description: "shown"), gone = expectation(description: "gone")
        let view = SplashUIView { shown.fulfill() }
        XCTAssertNotNil(UIImage(named: "LaunchLogo"))
        XCTAssertNotNil(UIFont(name: "SourceSerif4-Semibold", size: 30))
        XCTAssertNotNil(UIFont(name: "SourceSerif4-It", size: 15))
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIViewController()
        window.isHidden = false
        defer { window.isHidden = true }
        view.frame = window.bounds
        window.rootViewController?.view.addSubview(view)
        await fulfillment(of: [shown], timeout: 10)
        let content = try XCTUnwrap(view.subviews.first)
        XCTAssertEqual(content.center, CGPoint(x: view.bounds.midX, y: view.bounds.midY))
        XCTAssertEqual(content.alpha, 1)
        XCTAssertTrue(content.subviews.allSatisfy { $0.alpha == 1 && $0.bounds.width > 0 && $0.bounds.height > 0 })
        let started = ContinuousClock.now
        view.leave { gone.fulfill() }
        view.leave { XCTFail("left twice") }
        await fulfillment(of: [gone], timeout: 10)
        XCTAssertGreaterThan(ContinuousClock.now - started, .milliseconds(300))
        XCTAssertEqual(content.alpha, 0)
    }
}

@MainActor
final class ReminderTests: XCTestCase {
    func testScheduleCoversExamsReviewsAndTasks() throws {
        ["notify.exams", "notify.reviews", "notify.tasks", "notify.reviewTime", "notify.taskTime"].forEach { UserDefaults.standard.removeObject(forKey: $0) }
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: dir) }
        let model = try AppModel(db: Database(directory: dir))
        let now = Dates.calendar.startOfDay(for: Date()).addingTimeInterval(60)
        let today = Dates.day(now), tomorrow = Dates.day(Dates.add(1, to: now))
        XCTAssertTrue(model.save("exam", nil, ["title": .text("Physics trial"), "date": .text(tomorrow), "time": .text("09:00"), "kind": .text("trial")]))
        XCTAssertTrue(model.save("exam", nil, ["title": .text("No reminder"), "date": .text(tomorrow), "remind": .bool(false)]))
        XCTAssertTrue(model.save("subject", nil, ["name": .text("Physics")]))
        let subject = model.records("subject")[0].id
        XCTAssertTrue(model.save("chapter", nil, ["name": .text("Waves"), "subject_id": .text(subject)]))
        XCTAssertTrue(model.save("lesson", nil, ["name": .text("Doppler"), "chapter_id": .text(model.records("chapter")[0].id)]))
        XCTAssertTrue(model.save("mistake", nil, ["question": .text("Why?"), "lesson_id": .text(model.records("lesson")[0].id), "next_review_at": .text(tomorrow)]))
        XCTAssertTrue(model.save("task", nil, ["title": .text("Solve sheet"), "due_date": .text(today)]))

        let ids = Reminders.requests(model, now: now).map(\.identifier)
        let exam = model.records("exam").first { $0["title"] == "Physics trial" }!.id
        XCTAssertTrue(ids.contains("yex.exam.\(exam).before"))
        XCTAssertTrue(ids.contains("yex.exam.\(exam).day"))
        XCTAssertEqual(ids.filter { $0.hasPrefix("yex.exam.") }.count, 2)
        XCTAssertFalse(ids.contains("yex.review.\(today)"))
        XCTAssertEqual(ids.filter { $0.hasPrefix("yex.review.") }.count, 6)
        XCTAssertEqual(ids.filter { $0.hasPrefix("yex.tasks.") }, ["yex.tasks.\(today)"])

        UserDefaults.standard.set(false, forKey: "notify.reviews")
        defer { UserDefaults.standard.removeObject(forKey: "notify.reviews") }
        XCTAssertTrue(Reminders.requests(model, now: now).allSatisfy { !$0.identifier.hasPrefix("yex.review.") })
    }

    func testSessionsRemindBeforeTheyStart() throws {
        let keys = ["notify.sessions", "notify.sessionLead"]
        func reset() { keys.forEach { UserDefaults.standard.removeObject(forKey: $0) } }
        reset()
        defer { reset() }
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: dir) }
        let model = try AppModel(db: Database(directory: dir))
        let now = try XCTUnwrap(Dates.parseDay("2026-01-03")).addingTimeInterval(12 * 3600)
        XCTAssertTrue(model.save("subject", nil, ["name": .text("Physics")]))
        XCTAssertTrue(model.save("event", nil, [
            "title": .text("Lecture 1"), "subject_id": .text(model.records("subject")[0].id), "date": .text("2026-01-03"), "time": .text("16:30"),
            "location": .text("Centre"), "repeat": .text("weekly"), "repeat_days": .array([.text("sat"), .text("mon"), .text("wed")]), "increment": .bool(true),
            "exceptions": .array([.object(["on": .text("2026-01-05"), "skip": .bool(true)]), .object(["on": .text("2026-01-07"), "time": .text("00:10")])])
        ]))
        XCTAssertTrue(model.save("event", nil, ["title": .text("Trip"), "date": .text("2026-01-04")]))
        XCTAssertTrue(model.save("event", nil, ["title": .text("Over"), "date": .text("2026-01-03"), "time": .text("09:00")]))
        let id = try XCTUnwrap(model.records("event").first { $0["title"] == "Lecture 1" }).id

        func sessions() -> [UNNotificationRequest] { Reminders.requests(model, now: now).filter { $0.identifier.hasPrefix("yex.session.") } }
        func fires(_ on: String) -> String {
            guard let c = (sessions().first { $0.identifier == "yex.session.\(id)@\(on)" }?.trigger as? UNCalendarNotificationTrigger)?.dateComponents else { return "none" }
            return "\(c.month ?? 0)/\(c.day ?? 0) \(c.hour ?? 0):\(c.minute ?? 0)"
        }
        // The cancelled one, the all-day trip and what is already over stay quiet.
        XCTAssertEqual(sessions().count, 3)
        XCTAssertEqual(fires("2026-01-03"), "1/3 16:0")
        XCTAssertEqual(fires("2026-01-05"), "none")
        XCTAssertEqual(fires("2026-01-07"), "1/6 23:40")
        let first = try XCTUnwrap(sessions().first { $0.identifier.hasSuffix("@2026-01-03") })
        XCTAssertEqual(first.content.title, "Lecture 1")
        XCTAssertEqual(first.content.body, "Starts at 4:30 PM · Physics · Centre")

        UserDefaults.standard.set(0, forKey: "notify.sessionLead")
        XCTAssertEqual(fires("2026-01-03"), "1/3 16:30")
        UserDefaults.standard.set(false, forKey: "notify.sessions")
        XCTAssertTrue(sessions().isEmpty)
    }
}

@MainActor
final class MarkdownTableTests: XCTestCase {
    func testPipeTableBecomesTableBlock() {
        let md = """
        Intro
        | Factor | Heterogeneous \\| solid | Homogeneous |
        | --- | :---: | --- |
        | Surface area | affects rate | does not apply |
        | Temperature | affects rate |

        | not a table
        """
        let blocks = MarkdownView.blocks(md)
        XCTAssertEqual(blocks.first, .paragraph("Intro"))
        XCTAssertEqual(blocks[1], .table([
            ["Factor", "Heterogeneous | solid", "Homogeneous"],
            ["Surface area", "affects rate", "does not apply"],
            ["Temperature", "affects rate", ""],
        ]))
        XCTAssertEqual(blocks.last, .paragraph("| not a table"))
    }
}

final class RealtimeSyncTests: XCTestCase {
    func testWebSocketURLAndWakeParsing() {
        let relay = Relay(base: URL(string: "https://sync.example.com")!, token: "tok")
        XCTAssertEqual(relay.webSocketURL(device: "dev-1")?.absoluteString, "wss://sync.example.com/ws?device_id=dev-1")
        XCTAssertTrue(Relay.isWakeMessage(.string(#"{"type":"wake","seq":4,"device_id":"pc"}"#)))
        XCTAssertFalse(Relay.isWakeMessage(.string("pong")))
        XCTAssertFalse(Relay.isWakeMessage(.string(#"{"type":"other"}"#)))
    }
}

final class FontTests: XCTestCase {
    func testSourceSerif4FontsAreRegistered() {
        for name in ["SourceSerif4-Regular", "SourceSerif4-Semibold", "SourceSerif4-Bold", "SourceSerif4-It"] {
            XCTAssertNotNil(UIFont(name: name, size: 20), "Missing bundled font \(name)")
        }
    }
}

@MainActor
final class WidgetTests: XCTestCase {
    func testSnapshotFromModelMatchesHome() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: dir) }
        let model = try AppModel(db: Database(directory: dir))
        let now = Date()
        let today = Dates.day(now), yesterday = Dates.day(Dates.add(-1, to: now)), tomorrow = Dates.day(Dates.add(1, to: now))
        XCTAssertTrue(model.save("subject", nil, ["name": .text("Physics"), "color": .text("sky")]))
        let subject = model.records("subject")[0].id
        XCTAssertTrue(model.save("task", nil, ["title": .text("Overdue"), "due_date": .text(yesterday), "subject_id": .text(subject)]))
        XCTAssertTrue(model.save("task", nil, ["title": .text("مراجعة"), "due_date": .text(today)]))
        XCTAssertTrue(model.save("task", nil, ["title": .text("Tomorrow"), "due_date": .text(tomorrow)]))
        XCTAssertTrue(model.save("task", nil, ["title": .text("No date")]))
        XCTAssertTrue(model.save("exam", nil, ["title": .text("Later"), "date": .text(Dates.day(Dates.add(5, to: now)))]))
        XCTAssertTrue(model.save("exam", nil, ["title": .text("Soon"), "date": .text(tomorrow), "subject_id": .text(subject)]))
        XCTAssertTrue(model.save("exam", nil, ["title": .text("Past"), "date": .text(yesterday)]))
        XCTAssertTrue(model.save("chapter", nil, ["name": .text("Waves"), "subject_id": .text(subject)]))
        XCTAssertTrue(model.save("lesson", nil, ["name": .text("Doppler"), "chapter_id": .text(model.records("chapter")[0].id)]))
        let lesson = model.records("lesson")[0].id
        XCTAssertTrue(model.save("mistake", nil, ["question": .text("Due"), "lesson_id": .text(lesson), "next_review_at": .text(today)]))
        XCTAssertTrue(model.save("mistake", nil, ["question": .text("Later"), "lesson_id": .text(lesson), "next_review_at": .text(tomorrow)]))
        model.setting("thanaweya.exam_date", .text(Dates.day(Dates.add(100, to: now))))
        let stamp = { (d: Date) in Dates.stamp(d) }
        XCTAssertTrue(model.save("focus_session", nil, ["started_at": .text(stamp(now.addingTimeInterval(-60))), "duration_sec": .int(3000), "kind": .text("focus"), "subject_id": .text(subject)]))
        XCTAssertTrue(model.save("focus_session", nil, ["started_at": .text(stamp(now.addingTimeInterval(-30))), "duration_sec": .int(600), "kind": .text("focus")]))
        XCTAssertTrue(model.save("focus_session", nil, ["started_at": .text(stamp(now.addingTimeInterval(-20))), "duration_sec": .int(900), "kind": .text("break")]))
        XCTAssertTrue(model.save("focus_session", nil, ["started_at": .text(stamp(Dates.add(-1, to: now))), "duration_sec": .int(1800), "kind": .text("focus")]))
        XCTAssertTrue(model.save("focus_session", nil, ["started_at": .text(stamp(Dates.add(-3, to: now))), "duration_sec": .int(1800), "kind": .text("focus")]))

        let s = WidgetSnapshot(model: model, now: now)
        XCTAssertEqual(Set(s.tasks(on: today).map(\.title)), ["Overdue", "مراجعة"])
        XCTAssertEqual(s.tasks(on: tomorrow).count, 3)
        XCTAssertEqual(s.tasks.first { $0.title == "Overdue" }?.subject, "Physics")
        XCTAssertEqual(s.exams(from: today).map(\.title), ["Soon", "Later"])
        XCTAssertEqual(s.exams.first?.color, "sky")
        XCTAssertEqual(s.reviewsDue(on: today), model.dueReviews.count)
        XCTAssertEqual(s.reviewsDue(on: tomorrow), 2)
        XCTAssertEqual(s.countdown(at: now).daysLeft, 100)
        XCTAssertEqual(s.focusMinutes(on: today), 60, accuracy: 0.01)
        XCTAssertEqual(s.sessionsByDay[today], 2)
        XCTAssertEqual(s.focusStreak(at: now), 2)
        XCTAssertEqual(s.focusWeek(endingAt: now).map(\.minutes), [0, 0, 0, 30, 0, 30, 60])
        XCTAssertEqual(s.focusSubjectsByDay[today]?.map(\.subject), ["Physics", "No subject"])
        XCTAssertEqual(s.countdown(at: Dates.add(1, to: now)).daysLeft, 99)

        let dir2 = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: dir2, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir2) }
        XCTAssertTrue(s.save(to: dir2))
        XCTAssertEqual(WidgetSnapshot.load(from: dir2), s)
    }

    func testWidgetGroupIsFoundHoweverTheAppWasSigned() {
        let base = AppGroup.base, signed = base + ".TEAM123456"
        // As built, and in the simulator.
        XCTAssertEqual(AppGroup.names(alt: [], bundleID: "app.yex.companion", profile: nil), [base])
        // SideStore lists the name.
        XCTAssertEqual(AppGroup.names(alt: ["group.other", signed], bundleID: "app.yex.companion.TEAM123456", profile: nil), [signed, "group.other", base])
        // iLoader doesn't: the app and its widgets must still agree.
        XCTAssertEqual(AppGroup.names(alt: [], bundleID: "app.yex.companion.TEAM123456", profile: nil), [signed, base])
        XCTAssertEqual(AppGroup.names(alt: [], bundleID: "app.yex.companion.TEAM123456.widgets", profile: nil), [signed, base])
        // Any other signer: read from the profile, which has signature bytes around it.
        let plist = """
        <?xml version="1.0" encoding="UTF-8"?>
        <plist version="1.0"><dict><key>Entitlements</key><dict>
        <key>com.apple.security.application-groups</key><array><string>group.b</string><string>group.a</string></array>
        </dict></dict></plist>
        """
        let profile = Data([0x30, 0x82, 0xFF, 0x00]) + Data(plist.utf8) + Data([0xA0, 0x82, 0x00])
        XCTAssertEqual(AppGroup.names(alt: [], bundleID: "com.signer.app", profile: profile), ["group.com.signer.app", "group.a", "group.b", base])
        XCTAssertEqual(AppGroup.groups(inProfile: Data("not a profile".utf8)), [])
    }

    func testCountdownAfterExamIsOver() {
        var s = WidgetSnapshot()
        s.examDate = "2020-01-01"
        s.startDate = "2019-09-01"
        let c = s.countdown(at: Date())
        XCTAssertTrue(c.over)
        XCTAssertEqual(c.progress, 1)
    }

    /// Renders every widget size to PNGs when TEST_RUNNER_YEX_WIDGET_SHOTS is set (visual check only).
    func testRenderWidgets() throws {
        guard let out = ProcessInfo.processInfo.environment["YEX_WIDGET_SHOTS"] else { throw XCTSkip("Set YEX_WIDGET_SHOTS to render widgets") }
        let sizes: [WidgetFamily: CGSize] = [.systemSmall: CGSize(width: 170, height: 170), .systemMedium: CGSize(width: 364, height: 170),
                                             .systemLarge: CGSize(width: 364, height: 382), .accessoryCircular: CGSize(width: 76, height: 76),
                                             .accessoryRectangular: CGSize(width: 172, height: 76), .accessoryInline: CGSize(width: 257, height: 26)]
        let now = Date()
        var snapshot = WidgetSnapshot.sample(now: now)
        snapshot.examDate = Dates.day(Dates.add(170, to: now))
        snapshot.startDate = Dates.day(Dates.add(-80, to: now))
        try FileManager.default.createDirectory(atPath: out, withIntermediateDirectories: true)
        for scheme in [ColorScheme.light, .dark] {
            for kind in YEXKind.allCases {
                for family in kind.families {
                    for data in [snapshot, nil] as [WidgetSnapshot?] {
                        if data == nil && (scheme == .dark || family.isAccessory) { continue }
                        let entry = YEXEntry(date: now, snapshot: data)
                        let size = sizes[family]!
                        let view = ZStack {
                            if family.isAccessory { Color(white: 0.22) }
                            YEXWidgetBackground(kind: kind, family: family, entry: entry)
                            YEXWidgetView(kind: kind, family: family, entry: entry).padding(family.isAccessory ? 0 : 16)
                        }
                        .frame(width: size.width, height: size.height)
                        .clipShape(RoundedRectangle(cornerRadius: family.isAccessory ? 12 : 22, style: .continuous))
                        .environment(\.colorScheme, family.isAccessory ? .dark : scheme)
                        .foregroundStyle(family.isAccessory ? Color.white : Color.primary)
                        let renderer = ImageRenderer(content: view)
                        renderer.scale = 3
                        let name = "\(kind.rawValue)-\(family)-\(scheme == .dark ? "dark" : "light")\(data == nil ? "-empty" : "").png"
                        try XCTUnwrap(renderer.uiImage?.pngData()).write(to: URL(fileURLWithPath: out).appendingPathComponent(name))
                    }
                }
            }
        }
    }
}
