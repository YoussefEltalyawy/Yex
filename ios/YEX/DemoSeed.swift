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
        let ch2 = try db.save("chapter", ["subject_id": .text(arabic.id), "name": .text("النحو")])
        let nahw = try db.save("lesson", ["chapter_id": .text(ch2.id), "name": .text("المبتدأ والخبر"), "status": .text("in_progress"),
                                          "notes": .text("## المبتدأ والخبر\n\nالمبتدأ اسم مرفوع يقع في أول الجملة.\n\n- الخبر يتمم المعنى\n- يرفع بالضمة")])
        _ = try db.save("mistake", ["title": .text("إعراب الخبر"), "question": .text("أعرب كلمة (مجتهدٌ) في: الطالبُ مجتهدٌ"), "format": .text("essay"), "lesson_id": .text(nahw.id),
                                  "correct_answer": .text("خبر مرفوع وعلامة رفعه الضمة الظاهرة"), "key_points": .array([.text("خبر"), .text("مرفوع"), .text("الضمة الظاهرة")]),
                                  "marks": .real(1), "max_marks": .real(2), "kind": .text("memory"), "next_review_at": day(0)])
        let ch3 = try db.save("chapter", ["subject_id": .text(physics.id), "name": .text("Magnetism")])
        for (i, n) in ["Magnetic flux", "Ampère's law", "Solenoids"].enumerated() {
            _ = try db.save("lesson", ["chapter_id": .text(ch3.id), "name": .text(n), "status": .text(i == 0 ? "revised" : "not_started")])
        }
        let ohm = try db.list("lesson").first { $0["name"] == "Ohm's law" }
        _ = try db.save("mistake", ["title": .text("Series vs parallel"), "question": .text("Which combination gives the lowest total resistance?"), "format": .text("mcq"),
                                  "lesson_id": .text(ohm?.id ?? ""), "choices": .array([.text("All in series"), .text("All in parallel"), .text("Mixed"), .text("Depends on voltage")]),
                                  "correct_choice": .int(1), "my_choice": .int(2), "kind": .text("careless"), "explanation": .text("Parallel always gives less than the smallest resistor.")])
        for (i, e) in [("Physics quiz 1", physics, 31.0), ("Physics quiz 2", physics, 38.0), ("Chemistry quiz", chem, 33.0), ("Physics quiz 3", physics, 44.0), ("Chemistry quiz 2", chem, 41.0)].enumerated() {
            _ = try db.save("exam", ["title": .text(e.0), "kind": .text("quiz"), "subject_id": .text(e.1.id), "date": day(-25 + i * 5), "score": .real(e.2), "max_score": .real(50)])
        }
        let subjects = [physics, chem, arabic]
        for d in 1..<40 where d % 4 != 3 {
            for k in 0..<(1 + d % 3) {
                let start = Date().addingTimeInterval(Double(-d * 86400 - k * 5400))
                _ = try db.save("focus_session", ["started_at": .text(Dates.stamp(start)), "duration_sec": .int(1200 + (d * 7 + k * 13) % 30 * 90),
                                                "mode": .text("pomodoro"), "kind": .text("focus"), "subject_id": .text(subjects[(d + k) % 3].id), "completed": .bool(true)])
            }
        }
        for d in 1..<14 {
            _ = try db.save("task", ["title": .text("Review set \(d)"), "due_date": day(-d), "subject_id": .text(subjects[d % 3].id), "done": .bool(d % 4 != 0)])
        }
        try reloadAll()
        } catch { self.error = error.localizedDescription }
    }
}
#endif
