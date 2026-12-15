import SwiftUI

private let moods = [("great", "sun.max"), ("good", "cloud.sun"), ("steady", "cloud"), ("tired", "moon.zzz"), ("rough", "cloud.rain")]

struct JournalPage: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.theme) private var theme
    @State private var view = "Today"
    @State private var day = Dates.day()
    var body: some View {
        Page(eyebrow: "Journal", title: "Journal", subtitle: "\(model.records("journal_entry").count) pages written") {
            Segments(options: ["Today", "Timeline"], selection: $view)
            if view == "Timeline" {
                JourneyTimeline { d in day = d; withAnimation { view = "Today" } }
            } else {
                CalendarStrip(selection: $day)
                DayPage(day: day).id(day)
                Footprint(day: day)
            }
        }
    }
}

struct CalendarStrip: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.theme) private var theme
    @Binding var selection: String
    var body: some View {
        let entries = Set(model.records("journal_entry").map { $0["date"] })
        let activity = Set(model.records("task").compactMap { $0.data.flag("done") ? Dates.activityDay($0["done_at"]) : nil }
                           + model.records("focus_session").map { Dates.activityDay($0["started_at"]) })
        let days = (-20...0).map { Dates.day(Dates.add($0)) }
        ScrollViewReader { proxy in
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(days, id: \.self) { d in
                        let date = Dates.parseDay(d) ?? Date()
                        let sel = d == selection
                        Button { withAnimation(.spring(response: 0.3)) { selection = d } } label: {
                            VStack(spacing: 4) {
                                Text(date.formatted(.dateTime.weekday(.abbreviated).locale(Locale(identifier: "en_US_POSIX")))).font(.caption2.weight(.medium)).foregroundStyle(sel ? theme.canvas.opacity(0.8) : theme.muted)
                                Text(date.formatted(.dateTime.day().locale(Locale(identifier: "en_US_POSIX")))).font(.system(.headline, design: .serif)).monospacedDigit()
                                HStack(spacing: 3) {
                                    Circle().fill(entries.contains(d) ? theme.tint("butter") : .clear).frame(width: 5, height: 5)
                                    Circle().fill(activity.contains(d) ? theme.tint("mint") : .clear).frame(width: 5, height: 5)
                                }
                            }
                            .foregroundStyle(sel ? theme.canvas : theme.ink)
                            .frame(width: 46, height: 66)
                            .background(RoundedRectangle(cornerRadius: 14).fill(sel ? theme.accent : theme.surface))
                        }.buttonStyle(.plain).id(d)
                        .accessibilityLabel(date.formatted(date: .complete, time: .omitted)).accessibilityAddTraits(sel ? .isSelected : [])
                    }
                }.padding(.vertical, 2)
            }
            .onAppear { proxy.scrollTo(selection, anchor: .trailing) }
        }
    }
}

struct DayPage: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.theme) private var theme
    var day: String
    @State private var title = ""
    @State private var content = ""
    @State private var mood = ""
    @State private var energy = 0
    @State private var pinned = false
    @State private var highlight = ""
    @State private var editing = false
    @State private var loaded = false
    private var entry: Row? { model.records("journal_entry").first { $0["date"] == day } }
    var body: some View {
        Card {
            HStack {
                Text(Dates.parseDay(day)?.formatted(.dateTime.weekday(.wide).month(.wide).day().locale(Locale(identifier: "en_US_POSIX"))) ?? day)
                    .font(.caption.weight(.semibold)).foregroundStyle(theme.muted)
                Spacer()
                Button { pinned.toggle(); persist() } label: { Image(systemName: pinned ? "star.fill" : "star").foregroundStyle(pinned ? theme.tint("butter") : theme.muted) }
                    .buttonStyle(.plain).accessibilityLabel(pinned ? "Unstar" : "Star")
                    .sensoryFeedback(.selection, trigger: pinned)
            }
            TextField("Headline for the day", text: $title, axis: .vertical).font(.system(.title2, design: .serif).weight(.semibold))
                .environment(\.layoutDirection, isRTL(title) ? .rightToLeft : .leftToRight)
                .onSubmit(persist)
            Text("MOOD").font(.caption2.weight(.bold)).tracking(1.5).foregroundStyle(theme.muted)
            HStack(spacing: 6) {
                ForEach(moods, id: \.0) { m in
                    Button { mood = mood == m.0 ? "" : m.0; persist() } label: {
                        VStack(spacing: 3) { Image(systemName: m.1).font(.system(size: 17)); Text(pretty(m.0)).font(.caption2) }
                            .frame(maxWidth: .infinity).padding(.vertical, 8)
                            .background(RoundedRectangle(cornerRadius: 12).fill(mood == m.0 ? theme.accent.opacity(0.14) : theme.ink.opacity(0.035)))
                            .foregroundStyle(mood == m.0 ? theme.accent : theme.muted)
                    }.buttonStyle(.plain).accessibilityAddTraits(mood == m.0 ? .isSelected : [])
                }
            }
            HStack {
                Text("ENERGY").font(.caption2.weight(.bold)).tracking(1.5).foregroundStyle(theme.muted)
                Spacer()
                ForEach(1...5, id: \.self) { n in
                    Button { energy = energy == n ? 0 : n; persist() } label: {
                        Image(systemName: n <= energy ? "bolt.fill" : "bolt").foregroundStyle(n <= energy ? theme.tint("butter") : theme.muted.opacity(0.6))
                            .frame(width: 30, height: 30)
                    }.buttonStyle(.plain).accessibilityLabel("Energy \(n)")
                }
            }
            TextField("Highlight of the day", text: $highlight).font(.subheadline)
                .padding(10).background(RoundedRectangle(cornerRadius: 12).fill(theme.tint("butter").opacity(0.10)))
                .environment(\.layoutDirection, isRTL(highlight) ? .rightToLeft : .leftToRight)
                .onSubmit(persist)
            Divider()
            if editing {
                MarkdownEditor(text: $content, placeholder: "How did today go?")
                Button("Save page") { persist(); withAnimation { editing = false } }.yexButton(prominent: true)
            } else {
                if content.isEmpty { Text("Tap to write about your day…").foregroundStyle(theme.muted).font(.subheadline) }
                else { MarkdownView(text: content) }
                Button(content.isEmpty ? "Write" : "Edit", systemImage: "square.and.pencil") { withAnimation { editing = true } }.yexButton()
            }
        }
        .onAppear(perform: load)
        .onDisappear { if loaded { persist() } }
    }
    private func load() {
        guard !loaded else { return }
        loaded = true
        if let e = entry {
            title = e["title"]; content = e["content"]; mood = e["mood"]; energy = e.data.int("energy")
            pinned = e.data.flag("pinned"); highlight = e["highlight"]
        }
    }
    private func persist() {
        let data: Record = ["date": .text(day), "title": .text(title), "content": .text(content), "mood": mood.isEmpty ? .null : .text(mood),
                            "energy": energy == 0 ? .null : .int(energy), "pinned": .bool(pinned), "highlight": .text(highlight)]
        if let e = entry {
            let changed = data.contains { k, v in (e.data[k] ?? .null) != v && !(v == .text("") && (e.data[k] ?? .null) == .null) }
            if changed { model.save("journal_entry", e.id, data) }
        } else if !title.isEmpty || !content.isEmpty || !mood.isEmpty || energy > 0 || pinned || !highlight.isEmpty {
            model.save("journal_entry", nil, data)
        }
    }
}

struct Footprint: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.theme) private var theme
    var day: String
    var body: some View {
        let tasks = model.records("task").filter { $0.data.flag("done") && Dates.activityDay($0["done_at"]) == day }
        let exams = model.records("exam").filter { $0["date"] == day }
        let sessions = model.records("focus_session").filter { Dates.activityDay($0["started_at"]) == day && $0["kind"] != "break" }
        let bySubject = Dictionary(grouping: sessions) { $0["subject_id"] }.map { ($0.key, $0.value.reduce(0) { $0 + $1.data.int("duration_sec") } / 60) }.sorted { $0.1 > $1.1 }
        let mistakes = model.records("mistake").filter { Dates.activityDay($0["created_at"]) == day }
        let wins = model.records("win").filter { $0["date"] == day }
        Card {
            SectionTitle(title: "Day's footprint", icon: "shoeprints.fill")
            if tasks.isEmpty && exams.isEmpty && sessions.isEmpty && mistakes.isEmpty && wins.isEmpty {
                Text("No activity recorded for this day.").font(.subheadline).foregroundStyle(theme.muted)
            }
            ForEach(exams) { e in
                let s = e.data["score"]?.number, m = e.data["max_score"]?.number
                line("calendar", "peach", e["title"], s.map { v in m.map { "\(fmtScore(v))/\(fmtScore($0))" } ?? fmtScore(v) } ?? pretty(e["status"]))
            }
            if !sessions.isEmpty {
                line("timer", "teal", "Focused \(sessions.reduce(0) { $0 + $1.data.int("duration_sec") } / 60) min", "\(sessions.count) sessions")
                ForEach(bySubject, id: \.0) { item in
                    HStack { Text(model.subject(item.0)?["name"] ?? "Unlinked").font(.caption); Spacer(); Text("\(item.1) min").font(.caption).monospacedDigit() }
                        .foregroundStyle(theme.muted).padding(.leading, 52)
                }
            }
            if !tasks.isEmpty {
                line("checkmark.circle", "mint", "Completed \(tasks.count) task\(tasks.count == 1 ? "" : "s")", "")
                ForEach(tasks.prefix(8)) { t in Text(t["title"]).font(.caption).foregroundStyle(theme.muted).padding(.leading, 52).lineLimit(1) }
            }
            if !mistakes.isEmpty { line("exclamationmark.bubble", "rose", "Logged \(mistakes.count) mistake\(mistakes.count == 1 ? "" : "s")", "") }
            ForEach(wins) { w in line("trophy", "butter", w["title"], pretty(w["impact"])) }
        }
    }
    private func line(_ icon: String, _ color: String, _ title: String, _ detail: String) -> some View {
        HStack(spacing: 12) {
            Tile(icon: icon, color: color)
            RowText(value: title).font(.subheadline.weight(.medium))
            if !detail.isEmpty { Text(detail).font(.caption).foregroundStyle(theme.muted).monospacedDigit() }
        }
    }
}

struct JourneyTimeline: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.theme) private var theme
    var onOpen: (String) -> Void
    @State private var search = ""
    @State private var starred = false
    var body: some View {
        let q = search.lowercased()
        let entries = model.records("journal_entry").sorted { $0["date"] > $1["date"] }.filter { e in
            (!starred || e.data.flag("pinned")) &&
            (q.isEmpty || [e["title"], e["content"], e["highlight"]].contains { $0.lowercased().contains(q) })
        }
        HStack(spacing: 10) {
            HStack {
                Image(systemName: "magnifyingglass").foregroundStyle(theme.muted)
                TextField("Search your journey", text: $search)
            }.padding(.horizontal, 14).frame(height: 42).yexGlass()
            Button { withAnimation(.spring) { starred.toggle() } } label: {
                Image(systemName: starred ? "star.fill" : "star").frame(width: 42, height: 42)
            }.buttonStyle(.plain).yexGlass(interactive: true).foregroundStyle(starred ? theme.tint("butter") : theme.muted)
            .accessibilityLabel("Starred only")
        }
        if entries.isEmpty {
            EmptyCard(title: "No pages found", detail: starred ? "Star a day to find it here." : "Write today's page to start your journey.", icon: "book.closed", color: "butter")
        }
        VStack(alignment: .leading, spacing: 0) {
            ForEach(entries) { e in
                HStack(alignment: .top, spacing: 14) {
                    VStack(spacing: 0) {
                        Circle().fill(e.data.flag("pinned") ? theme.tint("butter") : theme.accent).frame(width: 10, height: 10).padding(.top, 20)
                        Rectangle().fill(theme.ink.opacity(0.1)).frame(width: 1.5)
                    }
                    Card {
                        HStack {
                            Text(shortDate(e["date"])).font(.caption.weight(.semibold)).foregroundStyle(theme.muted)
                            Spacer()
                            if let m = moods.first(where: { $0.0 == e["mood"] }) { Image(systemName: m.1).foregroundStyle(theme.muted) }
                            if e.data.int("energy") > 0 { Text(String(repeating: "•", count: e.data.int("energy"))).foregroundStyle(theme.tint("butter")) }
                        }
                        if !e["title"].isEmpty { RowText(value: e["title"]).font(.system(.headline, design: .serif)) }
                        if !e["highlight"].isEmpty { RowText(value: e["highlight"]).font(.subheadline).foregroundStyle(theme.muted) }
                        if !e["content"].isEmpty { RowText(value: e["content"].replacingOccurrences(of: #"!\[[^\]]*\]\([^)]*\)"#, with: "", options: .regularExpression)).font(.caption).foregroundStyle(theme.muted).lineLimit(3) }
                    }
                    .padding(.bottom, 12)
                    .onTapGesture { onOpen(e["date"]) }
                }
            }
        }
    }
}
