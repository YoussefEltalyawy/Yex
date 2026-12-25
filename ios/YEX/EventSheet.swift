import SwiftUI

/// Creates a session or changes one. What is on screen is one occurrence; subject, place and notes belong to all of them.
struct EventSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    var occurrence: Occurrence?
    var day = Dates.day()
    var start = 17 * 60
    @State private var title = ""
    @State private var kind = "session"
    @State private var subject = ""
    @State private var date = Dates.day()
    @State private var timed = true
    @State private var time = 17 * 60
    @State private var length = 60
    @State private var repeatDays: [String] = []
    @State private var increment = false
    @State private var location = ""
    @State private var notes = ""
    @State private var loaded = false
    /// What is waiting for "only this one" or "this and all after it".
    @State private var pending: (change: Record, whole: Record)?
    @State private var asking = false
    @State private var deleting = false

    private var series: Bool { occurrence.map { !EventSeries.days(of: $0.event).isEmpty } ?? false }
    private var noun: String { kind == "event" ? "event" : "session" }
    var body: some View {
        Sheet(title: occurrence == nil ? "New \(noun)" : "Edit \(noun)", save: save) {
            Section {
                TextField(kind == "event" ? "What's happening?" : "Physics session, Lecture 12…", text: $title).textDirection(title)
                Picker("Kind", selection: $kind) {
                    Text("Session").tag("session")
                    Text("Event").tag("event")
                }
                .pickerStyle(.segmented)
                SubjectPicker(selection: $subject)
            }
            Section {
                DateField(title: "Day", value: $date)
                Toggle("Set a time", isOn: $timed.animation())
                if timed {
                    TimeField(title: "Starts", minutes: $time)
                    LengthPicker(minutes: $length)
                    LabeledContent("Ends", value: DayTime.text((time + length) % (24 * 60), twelve: model.twelveHour)).monospacedDigit()
                }
            }
            Section {
                RepeatDaysField(days: $repeatDays)
                    .onChange(of: repeatDays) { _, days in
                        // A new series starts on one of its own days.
                        guard !series, let from = Dates.parseDay(date), let first = RepeatRule.next(days, after: from, inclusive: true) else { return }
                        date = Dates.day(first)
                    }
                if !repeatDays.isEmpty {
                    let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
                    let bumped = Database.bumpLastNumber(trimmed)
                    Toggle(isOn: $increment) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Numbering")
                            Text(increment ? (bumped != trimmed ? "Next: \(bumped)" : "Add a number to the title (e.g. Lecture 12)") : "Count up each time")
                                .font(.caption).foregroundStyle(.secondary).lineLimit(1).textDirection(trimmed)
                        }
                    }
                }
            }
            Section {
                TextField("Centre, teacher or link", text: $location).textDirection(location)
                TextField("Notes", text: $notes, axis: .vertical).lineLimit(2...8).textDirection(notes)
            } footer: {
                if series { Text("Subject, place and notes are shared by the whole series.") }
            }
            if occurrence != nil {
                Section { Button("Delete \(noun)", role: .destructive) { if series { deleting = true } else { remove() } } }
            }
        }
        .confirmationDialog("This repeats. What should change?", isPresented: $asking, titleVisibility: .visible) {
            Button("Only this one") { finish(rest: false) }
            Button("This and all after it") { finish(rest: true) }
        }
        .confirmationDialog("This repeats. What should go?", isPresented: $deleting, titleVisibility: .visible) {
            Button("Only this one", role: .destructive) {
                if let occurrence, model.changeOne(occurrence, ["skip": .bool(true)]) { dismiss() }
            }
            Button("This and all after it", role: .destructive) {
                if let occurrence, model.removeRest(occurrence) { dismiss() }
            }
        }
        .onAppear(perform: load)
    }

    private func load() {
        guard !loaded else { return }
        loaded = true
        if let o = occurrence {
            let e = o.event
            title = o.title
            kind = e["kind"].isEmpty ? "session" : e["kind"]
            subject = e["subject_id"]
            date = o.date
            timed = o.start != nil
            time = o.start ?? 17 * 60
            length = o.minutes
            repeatDays = EventSeries.days(of: e)
            increment = e.data.flag("increment")
            location = e["location"]
            notes = e["notes"]
        } else {
            date = day
            time = start
        }
    }

    private func save() -> Bool {
        let name = title.trimmingCharacters(in: .whitespacesAndNewlines)
        let place = location.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { model.error = "Give the \(noun) a title."; return false }
        let clock: Value = timed ? .text(DayTime.store(time)) : .null
        let rule = RepeatRule.rule(for: repeatDays)
        let stored: Value = .array(rule.stored.map { .text($0) })
        let counting = !repeatDays.isEmpty && increment
        guard let o = occurrence else {
            return model.save("event", nil, [
                "title": .text(name), "kind": .text(kind), "subject_id": subject.isEmpty ? .null : .text(subject), "date": .text(date), "time": clock,
                "duration_min": .int(length), "repeat": .text(rule.rule), "repeat_days": stored, "increment": .bool(counting),
                "location": place.isEmpty ? .null : .text(place), "notes": notes.isEmpty ? .null : .text(notes)
            ])
        }
        let e = o.event
        var whole: Record = [:]
        var change: Record = [:]
        if kind != e["kind"] { whole["kind"] = .text(kind) }
        if subject != e["subject_id"] {
            whole["subject_id"] = subject.isEmpty ? .null : .text(subject)
            whole["lesson_id"] = .null
        }
        if place != e["location"] { whole["location"] = place.isEmpty ? .null : .text(place) }
        if notes != e["notes"] { whole["notes"] = notes.isEmpty ? .null : .text(notes) }
        if name != o.title {
            // Without numbers every occurrence has the same name, so there is nothing to ask.
            if series && !e.data.flag("increment") && o.title == e["title"] { whole["title"] = .text(name) } else { change["title"] = .text(name) }
        }
        if date != o.date { change["date"] = .text(date) }
        if timed != (o.start != nil) || (timed && time != o.start) { change["time"] = clock }
        if length != o.minutes { change["duration_min"] = .int(length) }

        var repeats: Record = [:]
        if Set(repeatDays) != Set(EventSeries.days(of: e)) {
            repeats["repeat"] = .text(rule.rule)
            repeats["repeat_days"] = stored
        }
        if counting != e.data.flag("increment") { repeats["increment"] = .bool(counting) }

        if !series {
            let patch = whole.merging(change) { _, new in new }.merging(repeats) { _, new in new }
            return patch.isEmpty || model.save("event", e.id, patch)
        }
        // Repeating differently is about what comes next, so the past stays as it was.
        if !repeats.isEmpty { return model.changeRest(o, change.merging(repeats) { _, new in new }, whole: whole) }
        if change.isEmpty { return whole.isEmpty || model.save("event", e.id, whole) }
        pending = (change, whole)
        asking = true
        return false
    }
    private func finish(rest: Bool) {
        guard let o = occurrence, let pending else { return }
        let saved = rest ? model.changeRest(o, pending.change, whole: pending.whole) : model.changeOne(o, pending.change, whole: pending.whole)
        if saved { dismiss() }
    }
    private func remove() {
        if let o = occurrence {
            model.remove("event", o.event.id)
            dismiss()
        }
    }
}
