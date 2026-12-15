#if DEBUG
import Foundation

extension AppModel {
    func seedDemoIfRequested() {
        guard ProcessInfo.processInfo.arguments.contains("-yex-demo"), records("subject").isEmpty else { return }
        let day = { (n: Int) in Value.text(Dates.day(Dates.add(n))) }
        do {
        let physics = try db.save("subject", ["name": .text("Physics"), "icon": .text("atom"), "color": .text("sky")])
        let arabic = try db.save("subject", ["name": .text("اللغة العربية"), "icon": .text("arabic"), "color": .text("peach")])
        let chem = try db.save("subject", ["name": .text("Chemistry"), "icon": .text("flask"), "color": .text("mint")])
        let ch = try db.save("chapter", ["subject_id": .text(physics.id), "name": .text("Electric current")])
        _ = try db.save("lesson", ["chapter_id": .text(ch.id), "name": .text("Ohm's law"), "status": .text("done"),
                                 "notes": .text("# Ohm's law\n\n**V = IR** — current is proportional to voltage.\n\n- Series: resistances add\n- Parallel: reciprocals add\n\nقانون أوم: شدة التيار تتناسب طرديا مع فرق الجهد.")])
        _ = try db.save("lesson", ["chapter_id": .text(ch.id), "name": .text("Kirchhoff's laws"), "status": .text("in_progress")])
        _ = try db.save("task", ["title": .text("Solve 20 MCQs on Ohm's law"), "priority": .text("high"), "due_date": day(0), "subject_id": .text(physics.id)])
        _ = try db.save("task", ["title": .text("مراجعة النحو"), "priority": .text("medium"), "due_date": day(0), "subject_id": .text(arabic.id)])
        _ = try db.save("task", ["title": .text("Organic naming drill"), "due_date": day(2), "subject_id": .text(chem.id), "repeat": .text("weekly")])
        _ = try db.save("exam", ["title": .text("Physics monthly"), "kind": .text("quiz"), "subject_id": .text(physics.id), "date": day(1), "time": .text("10:00")])
        _ = try db.save("exam", ["title": .text("Chemistry trial"), "kind": .text("trial"), "subject_id": .text(chem.id), "date": day(9)])
        _ = try db.save("exam", ["title": .text("Arabic quiz"), "kind": .text("quiz"), "subject_id": .text(arabic.id), "date": day(-3), "score": .real(46), "max_score": .real(50)])
        _ = try db.save("mistake", ["question": .text("Two 4Ω resistors in parallel give?"), "format": .text("mcq"), "subject_id": .text(physics.id),
                                  "choices": .array([.text("8Ω"), .text("2Ω"), .text("4Ω"), .text("1Ω")]), "correct_choice": .int(1), "my_choice": .int(0),
                                  "next_review_at": day(0)])
        _ = try db.save("focus_session", ["started_at": .text(Dates.stamp(Date().addingTimeInterval(-7200))), "ended_at": .text(Dates.stamp(Date().addingTimeInterval(-4200))),
                                        "duration_sec": .int(3000), "mode": .text("stopwatch"), "kind": .text("focus"), "subject_id": .text(physics.id), "completed": .bool(true)])
        _ = try db.save("journal_entry", ["date": day(0), "title": .text("Finally clicked Ohm's law"), "mood": .text("good"), "energy": .int(4),
                                        "highlight": .text("Solved every circuit problem in the book"), "content": .text("Long but good day.\n\n- 50 min physics\n- Arabic grammar review")])
        _ = try db.save("journal_entry", ["date": day(-2), "title": .text("يوم هادئ"), "mood": .text("steady"), "energy": .int(3), "pinned": .bool(true)])
        try reload()
        } catch { self.error = error.localizedDescription }
    }
}
#endif
