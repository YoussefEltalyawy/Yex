import XCTest
@testable import YEX

/// Rough per-tap cost benchmarks (printed, not asserted) on a realistic year of data.
final class PerfTests: XCTestCase {
    func ms(_ work: () throws -> Void) rethrows -> Double {
        let t = CFAbsoluteTimeGetCurrent()
        try work()
        return (CFAbsoluteTimeGetCurrent() - t) * 1000
    }
    func testTapCost() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: dir) }
        let db = try Database(directory: dir)
        let s = try db.save("subject", ["name": .text("Physics")])
        let c = try db.save("chapter", ["subject_id": .text(s.id), "name": .text("Ch")])
        do {
            for i in 0..<200 { _ = try db.save("lesson", ["chapter_id": .text(c.id), "name": .text("L\(i)"), "notes": .text(String(repeating: "note ", count: 400))]) }
            for i in 0..<400 { _ = try db.save("task", ["title": .text("T\(i)"), "due_date": .text(Dates.day())]) }
            for i in 0..<500 { _ = try db.save("mistake", ["question": .text("Q\(i)"), "subject_id": .text(s.id)]) }
            for _ in 0..<400 { _ = try db.save("focus_session", ["started_at": .text(Dates.stamp()), "duration_sec": .int(600), "mode": .text("stopwatch"), "kind": .text("focus")]) }
        }
        let task = try db.list("task")[0]
        var full = 0.0, scoped = 0.0, dates = 0.0
        for i in 0..<10 {
            full += try ms {
                _ = try db.save("task", id: task.id, ["done": .bool(i % 2 == 0)])
                _ = try Dictionary(uniqueKeysWithValues: db.entities.map { ($0.name, try db.list($0.name)) })
            }
            scoped += try ms {
                _ = try db.save("task", id: task.id, ["done": .bool(i % 2 == 1)])
                _ = try db.list("task")
            }
        }
        let sessions = try db.list("focus_session")
        dates = ms { for _ in 0..<10 { _ = sessions.filter { Dates.activityDay($0["started_at"]) == Dates.day() } } }
        print(String(format: "PERF save+reload all tables: %.1f ms/tap", full / 10))
        print(String(format: "PERF save+reload one table: %.1f ms/tap", scoped / 10))
        print(String(format: "PERF filter 400 sessions by day: %.1f ms/render", dates / 10))
    }
}
