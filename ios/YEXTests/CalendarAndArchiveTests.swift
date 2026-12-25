import XCTest
@testable import YEX

final class DayTimeTests: XCTestCase {
    func testReadsAndWritesTimes() {
        XCTAssertEqual(["17:30", "9:05", "9:00 AM", "12:15 am", "5:30PM", "12:00 pm"].map(DayTime.minutes), [1050, 545, 540, 15, 1050, 720])
        XCTAssertEqual(["", "after school", "25:00", "9:75", "13:00 pm"].map(DayTime.minutes), [nil, nil, nil, nil, nil])
        XCTAssertEqual([0, 545, 720, 1050].map { DayTime.text($0, twelve: true) }, ["12:00 AM", "9:05 AM", "12:00 PM", "5:30 PM"])
        XCTAssertEqual(DayTime.text(1050, twelve: false), "17:30")
        XCTAssertEqual([0, 9, 12, 17, 24].map { DayTime.hour($0, twelve: true) }, ["12 AM", "9 AM", "12 PM", "5 PM", "12 AM"])
        XCTAssertEqual(DayTime.span(990, 90, twelve: true), "4:30 – 6:00 PM")
        XCTAssertEqual(DayTime.span(690, 90, twelve: true), "11:30 AM – 1:00 PM")
        XCTAssertEqual(DayTime.span(990, 90, twelve: false), "16:30 – 18:00")
    }
    func testDayNumbersMatchTheCalendar() {
        for n in stride(from: -400, through: 1200, by: 37) {
            let date = Dates.add(n), day = Dates.day(date)
            guard let number = DayNumber.of(day) else { return XCTFail(day) }
            XCTAssertEqual(DayNumber.text(number), day)
            XCTAssertEqual(DayNumber.weekday(number), Dates.calendar.component(.weekday, from: date), day)
        }
        XCTAssertEqual(DayNumber.of("1970-01-01"), 0)
        XCTAssertEqual(DayNumber.shift("2028-02-28", 2), "2028-03-01")
        XCTAssertEqual(DayNumber.weekStart("2026-01-09"), "2026-01-03")
        XCTAssertNil(DayNumber.of(""))
    }
}

/// The same cases as src/lib/calendar.test.ts.
final class EventSeriesTests: XCTestCase {
    /// Sat 3 Jan 2026.
    private func series(_ patch: Record = [:]) -> Row {
        let base: Record = ["id": .text("e"), "title": .text("Lecture 9"), "kind": .text("session"), "date": .text("2026-01-03"), "time": .text("09:05"),
                            "duration_min": .int(90), "repeat": .text("weekly"), "repeat_days": .array([.text("sat"), .text("tue")]),
                            "repeat_until": .text("2026-01-20"), "increment": .bool(true), "exceptions": .array([])]
        return Row(data: base.merging(patch) { _, new in new })
    }
    private func show(_ e: Row, _ from: String = "2026-01-01", _ to: String = "2026-01-31") -> [String] {
        EventSeries.occurrences(e, from: from, to: to).map { "\($0.date.suffix(2)) \($0.time.isEmpty ? "all day" : $0.time) \($0.title)" }
    }
    private func x(_ on: String, _ change: Record) -> Value { .object(change.merging(["on": .text(on)]) { _, new in new }) }

    func testRepeatsSkipsMovesRenamesAndNumbers() {
        let e = series(["exceptions": .array([
            x("2026-01-06", ["skip": .bool(true)]),
            x("2026-01-10", ["date": .text("2026-01-11"), "time": .text("18:00"), "duration_min": .int(60)]),
            x("2026-01-17", ["title": .text("Revision")])
        ])])
        XCTAssertEqual(show(e), ["03 09:05 Lecture 9", "11 18:00 Lecture 10", "13 09:05 Lecture 11", "17 09:05 Revision", "20 09:05 Lecture 13"])
        XCTAssertEqual(show(e, "2026-01-20"), ["20 09:05 Lecture 13"])
        XCTAssertEqual(EventSeries.find(e, on: "2026-01-10")?.date, "2026-01-11")
        XCTAssertEqual(EventSeries.find(e, on: "2026-01-06")?.on, "2026-01-10")
    }
    func testSingleAndAllDay() {
        XCTAssertEqual(show(series(["repeat": .text("none"), "increment": .bool(false)])), ["03 09:05 Lecture 9"])
        XCTAssertEqual(show(series(["exceptions": .array([x("2026-01-06", ["time": .null])])]))[1], "06 all day Lecture 10")
    }
    func testChangingASeries() throws {
        let e = series(["exceptions": .array([x("2026-01-06", ["skip": .bool(true)]), x("2026-01-17", ["title": .text("Revision")]), x("2026-01-20", ["time": .text("10:00")])])])
        let one = Row(data: e.data.merging(["exceptions": EventSeries.exceptions(e, on: "2026-01-20", ["duration_min": .int(30)])]) { _, new in new })
        let changed = try XCTUnwrap(EventSeries.find(one, on: "2026-01-20"))
        XCTAssertEqual(changed.time, "10:00", "keeps what was already changed")
        XCTAssertEqual(changed.minutes, 30)

        let split = EventSeries.changeFrom(try XCTUnwrap(EventSeries.find(e, on: "2026-01-13")), ["date": .text("2026-01-14"), "time": .text("16:00")])
        let end = try XCTUnwrap(split.end)
        XCTAssertEqual(show(Row(data: e.data.merging(end) { _, new in new })), ["03 09:05 Lecture 9", "10 09:05 Lecture 10"])
        XCTAssertNil(split.start["id"])
        XCTAssertEqual(show(Row(data: split.start)), ["14 16:00 Lecture 11", "17 16:00 Revision"])

        let first = EventSeries.changeFrom(try XCTUnwrap(EventSeries.find(e, on: "2026-01-03")), ["time": .text("11:00")])
        XCTAssertNil(first.end)
        XCTAssertEqual(show(Row(data: e.data.merging(first.start) { _, new in new })).first, "03 11:00 Lecture 9")
    }
    func testOverlapsSitSideBySide() {
        let places = EventSeries.layout([.init(id: "a", start: 540, minutes: 60), .init(id: "b", start: 570, minutes: 60), .init(id: "c", start: 600, minutes: 30), .init(id: "d", start: 700, minutes: 30)])
        XCTAssertEqual(["a", "b", "c", "d"].map { places[$0]?.column }, [0, 1, 0, 0])
        XCTAssertEqual(["a", "b", "c", "d"].map { places[$0]?.columns }, [2, 2, 2, 1])
    }
}

@MainActor
final class CalendarModelTests: XCTestCase {
    private var dir = URL(fileURLWithPath: "/")
    private func makeModel() throws -> AppModel {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        return try AppModel(db: Database(directory: dir))
    }
    func testCalendarHoldsEverythingWithADay() throws {
        let model = try makeModel()
        defer { try? FileManager.default.removeItem(at: dir) }
        XCTAssertTrue(model.save("subject", nil, ["name": .text("Physics"), "color": .text("mint")]))
        let subject = Value.text(model.records("subject")[0].id)
        XCTAssertTrue(model.save("event", nil, ["title": .text("Lecture 1"), "subject_id": subject, "date": .text("2026-01-03"), "time": .text("9:05"), "repeat": .text("weekly"), "increment": .bool(true)]))
        XCTAssertEqual(model.records("event")[0]["time"], "09:05")
        XCTAssertTrue(model.save("task", nil, ["title": .text("Sheet 1"), "due_date": .text("2026-01-03"), "due_time": .text("17:00"), "repeat": .text("weekly"), "increment": .bool(true)]))
        XCTAssertTrue(model.save("exam", nil, ["title": .text("Quiz"), "kind": .text("quiz"), "date": .text("2026-01-10"), "time": .text("8:00 AM")]))
        let days = model.calendar(from: "2026-01-03", to: "2026-01-16", today: "2026-01-03")
        XCTAssertEqual(days["2026-01-03"]?.map(\.title), ["Lecture 1", "Sheet 1"])
        XCTAssertEqual(days["2026-01-10"]?.map(\.title), ["Quiz", "Lecture 2", "Sheet 2"])
        XCTAssertEqual(days["2026-01-10"]?.map(\.later), [false, false, true])
        XCTAssertEqual(days["2026-01-10"]?.first?.minutes, 60)
        XCTAssertEqual(days["2026-01-03"]?.first?.color, "mint")

        let second = try XCTUnwrap(EventSeries.find(model.records("event")[0], on: "2026-01-10"))
        XCTAssertTrue(model.changeRest(second, ["time": .text("12:00")], whole: ["location": .text("Centre")]))
        XCTAssertEqual(model.records("event").count, 2)
        XCTAssertEqual(model.sessions(on: "2026-01-03").map(\.time), ["09:05"])
        XCTAssertEqual(model.sessions(on: "2026-01-17").map { "\($0.time) \($0.title)" }, ["12:00 Lecture 3"])
        XCTAssertTrue(model.records("event").allSatisfy { $0["location"] == "Centre" })
        let third = try XCTUnwrap(model.sessions(on: "2026-01-17").first)
        XCTAssertTrue(model.removeRest(third))
        XCTAssertTrue(model.sessions(on: "2026-01-24").isEmpty)
        XCTAssertEqual(model.sessions(on: "2026-01-10").count, 1)
    }
    func testTimesFollowTheSetting() throws {
        let model = try makeModel()
        defer { try? FileManager.default.removeItem(at: dir) }
        XCTAssertEqual(model.time("17:30"), "5:30 PM")
        model.setting(DayTime.settingKey, .text("24"))
        XCTAssertEqual(model.time("17:30"), "17:30")
        XCTAssertEqual(model.time("after school"), "after school")
        XCTAssertTrue(model.save("task", nil, ["title": .text("T"), "due_date": .text("2026-01-03"), "due_time": .text("17:00")]))
        let id = model.records("task")[0].id
        XCTAssertTrue(model.save("task", id, ["due_date": .null]))
        XCTAssertEqual(model.records("task")[0]["due_time"], "", "a time means nothing without its day")
    }
}

final class ArchiveTests: XCTestCase {
    private var dir = URL(fileURLWithPath: "/")
    private func makeDB() throws -> Database {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        return try Database(directory: dir)
    }
    override func tearDown() { try? FileManager.default.removeItem(at: dir) }

    func testOneDeletionIsOneItemAndComesBackWhole() throws {
        let db = try makeDB()
        let s = try db.save("subject", ["name": .text("Physics"), "color": .text("mint")])
        let c = try db.save("chapter", ["subject_id": .text(s.id), "name": .text("Waves")])
        let l = try db.save("lesson", ["chapter_id": .text(c.id), "name": .text("Sound")])
        _ = try db.save("flashcard", ["lesson_id": .text(l.id), "front": .text("Q"), "back": .text("A")])
        try db.delete("lesson", id: l.id)
        try db.delete("subject", id: s.id)
        let items = try db.archive()
        XCTAssertEqual(items.map(\.title), ["Physics", "Sound"])
        XCTAssertEqual(items[0].contents, ["chapter": 1])
        XCTAssertEqual(items[1].contents, ["flashcard": 1])
        XCTAssertEqual(items[1].needs, [ArchiveItem.Need(entity: "subject", title: "Physics")])
        XCTAssertEqual(items[1].color, "mint")
        XCTAssertEqual(items[0].daysLeft, 30)
        // The lesson can't come back without its chapter and subject.
        try db.restore("lesson", id: l.id)
        XCTAssertTrue(try db.archive().isEmpty)
        for name in ["subject", "chapter", "lesson", "flashcard"] { XCTAssertEqual(try db.list(name).count, 1, name) }
    }
    func testForGoodKeepsAnEmptyRowForSync() throws {
        let db = try makeDB()
        let t = try db.save("task", ["title": .text("Secret"), "notes": .text("Private")])
        XCTAssertThrowsError(try db.purge("task", id: t.id), "still in use")
        try db.delete("task", id: t.id)
        try db.purge("task", id: t.id)
        XCTAssertTrue(try db.archive().isEmpty)
        let row = try XCTUnwrap(try db.raw("task", id: t.id))
        XCTAssertEqual(row["deleted_at"], .text(Database.gone))
        XCTAssertEqual(row["title"], .null)
        XCTAssertGreaterThan(row.text("updated_at"), t["updated_at"])
        XCTAssertEqual(try db.query("SELECT 1 FROM sync_dirty WHERE id=?", [.text(t.id)]).count, 1)
        XCTAssertThrowsError(try db.restore("task", id: t.id))
    }
    func testGoesAfterThirtyDaysCountedFromTheArchivesStart() throws {
        let db = try makeDB()
        let t = try db.save("task", ["title": .text("Old")])
        try db.delete("task", id: t.id)
        try db.query("UPDATE tasks SET deleted_at='2020-01-01T00:00:00.000Z' WHERE id=?", [.text(t.id)])
        XCTAssertEqual(try db.expireArchive(), 0, "the archive only just started")
        XCTAssertEqual(try db.archive().first?.daysLeft, 30)
        XCTAssertEqual(try db.archive(now: Date().addingTimeInterval(20 * 86_400)).first?.daysLeft, 10)
        XCTAssertEqual(try db.expireArchive(now: Date().addingTimeInterval(31 * 86_400)), 1)
        XCTAssertTrue(try db.archive().isEmpty)
    }
}
