import SwiftUI

private let monthTitle = Dates.formatter("MMMM yyyy"), dayTitle = Dates.formatter("EEEE, MMMM d")

private enum CalendarSheet: Identifiable {
    case new(day: String, start: Int), session(Occurrence), task(Row), exam(Row)
    var id: String {
        switch self {
        case .new(let day, let start): "new-\(day)-\(start)"
        case .session(let o): o.id
        case .task(let row), .exam(let row): row.id
        }
    }
}

/// The calendar inside Plan: a week that opens into its month, and the chosen day hour by hour.
struct CalendarContent: View {
    @Environment(AppModel.self) private var model
    @Environment(Router.self) private var router
    @Environment(\.theme) private var theme
    @State private var month = false
    @State private var forward = true
    @State private var sheet: CalendarSheet?
    @Namespace private var chosen
    var body: some View {
        let day = router.day, today = Dates.day()
        let weeks = month ? Self.weeks(of: day) : [DayNumber.weekStart(day)]
        let items = model.calendar(from: weeks.first ?? day, to: DayNumber.shift(weeks.last ?? day, 6), today: today)
        VStack(alignment: .leading, spacing: 18) {
            VStack(spacing: 10) {
                header(day: day, today: today)
                HStack(spacing: 0) {
                    ForEach(RepeatRule.week, id: \.key) { d in
                        Text(d.letters).font(.caption2.weight(.semibold)).foregroundStyle(theme.muted).frame(maxWidth: .infinity).accessibilityHidden(true)
                    }
                }
                VStack(spacing: 4) {
                    ForEach(weeks, id: \.self) { week in
                        HStack(spacing: 0) {
                            ForEach(0..<7, id: \.self) { n in
                                let d = DayNumber.shift(week, n)
                                dayCell(d, items: items[d] ?? [], selected: d == day, today: d == today, faded: month && d.prefix(7) != day.prefix(7))
                            }
                        }
                        .transition(.opacity)
                    }
                }
                .clipped()
                .contentShape(Rectangle())
                .simultaneousGesture(swipe { step($0) })
            }
            .padding(14).cardSurface()

            ZStack(alignment: .top) {
                DayView(day: day, items: items[day] ?? [], sheet: $sheet)
                    .id(day)
                    .transition(.asymmetric(insertion: .offset(x: forward ? 30 : -30).combined(with: .opacity), removal: .opacity))
            }
            .simultaneousGesture(swipe { go(DayNumber.shift(router.day, $0)) })
        }
        .sheet(item: $sheet) { sheet in
            switch sheet {
            case .new(let day, let start): EventSheet(day: day, start: start)
            case .session(let o): EventSheet(occurrence: o)
            case .task(let row): TaskSheet(task: row)
            case .exam(let row): ExamSheet(exam: row)
            }
        }
    }

    private func header(day: String, today: String) -> some View {
        HStack(spacing: 6) {
            Button { withAnimation(.snappy(duration: 0.3)) { month.toggle() } } label: {
                HStack(spacing: 6) {
                    Text(Dates.parseDay(day).map { monthTitle.string(from: $0) } ?? "").font(.headline).contentTransition(.numericText())
                    Image(systemName: "chevron.down").font(.caption.weight(.bold)).foregroundStyle(theme.muted).rotationEffect(.degrees(month ? 180 : 0))
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain).accessibilityHint(month ? "Shows one week" : "Shows the whole month")
            Spacer(minLength: 0)
            if day != today {
                Button("Today") { go(today) }.font(.footnote.weight(.semibold)).buttonStyle(.plain).foregroundStyle(theme.accent)
                    .padding(.horizontal, 10).frame(height: 32)
                    .transition(.scale(scale: 0.85).combined(with: .opacity))
            }
            arrow("chevron.left", month ? "Previous month" : "Previous week") { step(-1) }
            arrow("chevron.right", month ? "Next month" : "Next week") { step(1) }
        }
    }
    private func arrow(_ icon: String, _ label: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon).font(.system(size: 13, weight: .semibold)).foregroundStyle(theme.muted).frame(width: 34, height: 32).contentShape(Rectangle())
        }
        .buttonStyle(.plain).accessibilityLabel(label)
    }
    private func dayCell(_ d: String, items: [CalendarItem], selected: Bool, today: Bool, faded: Bool) -> some View {
        let dots = Self.dots(items)
        return Button { go(d) } label: {
            VStack(spacing: 3) {
                Text("\(Int(d.suffix(2)) ?? 0)").font(.system(size: 16, weight: selected || today ? .bold : .medium)).monospacedDigit()
                    .foregroundStyle(selected ? theme.canvas : today ? theme.tint("rose") : theme.ink)
                    .frame(width: 34, height: 34)
                    .background { if selected { Circle().fill(theme.ink).matchedGeometryEffect(id: "day", in: chosen) } }
                HStack(spacing: 3) {
                    ForEach(Array(dots.enumerated()), id: \.offset) { _, color in Circle().fill(theme.tint(color)).frame(width: 5, height: 5) }
                }
                .frame(height: 5)
            }
            .frame(maxWidth: .infinity).padding(.vertical, 2).opacity(faded ? 0.35 : 1).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Dates.parseDay(d).map { dayTitle.string(from: $0) } ?? d)
        .accessibilityValue(items.isEmpty ? "" : "\(items.count) item\(items.count == 1 ? "" : "s")")
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
    /// Up to three colours of what is still ahead that day.
    private static func dots(_ items: [CalendarItem]) -> [String] {
        var out: [String] = []
        for item in items where !item.done && !out.contains(item.color) && out.count < 3 { out.append(item.color) }
        return out
    }
    private static func weeks(of day: String) -> [String] {
        let first = "\(day.prefix(7))-01"
        guard let number = DayNumber.of(first) else { return [DayNumber.weekStart(day)] }
        // 31 days on always lands in the next month, whatever this one's length.
        let next = DayNumber.of("\(DayNumber.text(number + 31).prefix(7))-01") ?? number + 28
        var out: [String] = []
        var week = DayNumber.weekStart(first)
        while let n = DayNumber.of(week), n < next {
            out.append(week)
            week = DayNumber.shift(week, 7)
        }
        return out
    }
    private func go(_ day: String) {
        guard day != router.day else { return }
        forward = day > router.day
        withAnimation(.snappy(duration: 0.3)) { router.day = day }
    }
    private func step(_ n: Int) {
        guard month else { return go(DayNumber.shift(router.day, 7 * n)) }
        guard let first = Dates.parseDay("\(router.day.prefix(7))-01"), let to = Dates.calendar.date(byAdding: .month, value: n, to: first) else { return }
        let target = Dates.day(to), today = Dates.day()
        go(target.prefix(7) == today.prefix(7) ? today : target)
    }
    /// Only clearly sideways swipes, so scrolling the page never turns it.
    private func swipe(_ turn: @escaping (Int) -> Void) -> some Gesture {
        DragGesture(minimumDistance: 24).onEnded { g in
            let x = g.translation.width, y = g.translation.height
            if abs(x) > 60 && abs(x) > abs(y) * 2 { turn(x < 0 ? 1 : -1) }
        }
    }
}

private struct DayView: View {
    @Environment(AppModel.self) private var model
    @Environment(Router.self) private var router
    @Environment(\.theme) private var theme
    var day: String
    var items: [CalendarItem]
    @Binding var sheet: CalendarSheet?
    var body: some View {
        let untimed = items.filter { $0.start == nil }
        let reviews = model.reviews(on: day)
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(Dates.parseDay(day).map { dayTitle.string(from: $0) } ?? day).font(.yexSerif(.title3)).serifTracking(-0.4).accessibilityAddTraits(.isHeader)
                Spacer(minLength: 0)
                Text(relativeDay(day)).font(.subheadline).foregroundStyle(theme.muted)
            }
            .padding(.horizontal, 4)
            if !untimed.isEmpty || reviews > 0 {
                VStack(spacing: 0) {
                    ForEach(untimed) { item in
                        row(item).padding(.horizontal, 14).padding(.vertical, 10).contentShape(Rectangle()).onTapGesture { open(item) }
                        if item.id != untimed.last?.id || reviews > 0 { Divider().padding(.leading, 48) }
                    }
                    if reviews > 0 {
                        Button { if day == Dates.day() { router.review = .due } } label: {
                            HStack(spacing: 12) {
                                Image(systemName: "brain.head.profile").foregroundStyle(theme.tint("lilac")).frame(width: 22)
                                Text("\(reviews) to review").font(.subheadline.weight(.medium))
                                Spacer(minLength: 0)
                                if day == Dates.day() { Text("Review").font(.subheadline.weight(.semibold)).foregroundStyle(theme.accent) }
                            }
                            .padding(.horizontal, 14).padding(.vertical, 11).contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
                .cardSurface()
            }
            DayTimeline(day: day, items: items.filter { $0.start != nil }, bands: model.focusBands(on: day), onOpen: { open($0) }) { sheet = .new(day: day, start: $0) }
        }
    }
    @ViewBuilder private func row(_ item: CalendarItem) -> some View {
        switch item.kind {
        case .task where !item.later: TaskRow(task: item.row)
        case .exam: ExamLine(exam: item.row)
        default:
            HStack(spacing: 12) {
                Image(systemName: item.kind == .task ? "repeat" : item.kind == .goal ? "target" : "calendar").foregroundStyle(theme.tint(item.color)).frame(width: 22)
                RowText(value: item.title).font(.subheadline.weight(.medium)).foregroundStyle(item.done ? theme.muted : theme.ink).lineLimit(2)
                if item.kind != .goal { Text(item.kind == .task ? "Repeats" : "All day").font(.caption).foregroundStyle(theme.muted) }
            }
        }
    }
    private func open(_ item: CalendarItem) {
        switch item.kind {
        case .session: if let o = item.occurrence { sheet = .session(o) }
        case .task: sheet = .task(item.row)
        case .exam: sheet = .exam(item.row)
        case .goal: break
        }
    }
}

/// One day by the hour. Tapping an empty hour starts a session there.
private struct DayTimeline: View {
    @Environment(AppModel.self) private var model
    @Environment(\.theme) private var theme
    var day: String
    var items: [CalendarItem]
    var bands: [FocusBand]
    var onOpen: (CalendarItem) -> Void
    var onCreate: (Int) -> Void
    private let hour: CGFloat = 54
    private let shortest: CGFloat = 26
    var body: some View {
        let twelve = model.twelveHour
        // A day opens an hour before its first thing, so an evening session isn't hidden below an empty morning.
        let starts = items.compactMap(\.start) + bands.map(\.start)
        let opening = starts.min().map { max(0, $0 / 60 - 1) } ?? 8
        let current = day == Dates.day() ? Dates.calendar.component(.hour, from: Date()) : 16
        let first = min(opening, current, 16)
        let itemsEnd = items.map { ($0.start ?? 0) + $0.minutes }.max() ?? 0
        let bandsEnd = bands.map { $0.start + $0.minutes }.max() ?? 0
        let last = min(24, max(22, (max(itemsEnd, bandsEnd) + 59) / 60, current + 1))
        let places = EventSeries.layout(items.map { EventSeries.Span(id: $0.id, start: $0.start ?? 0, minutes: $0.minutes) }, shortest: Int(shortest / hour * 60) + 2)
        let height = CGFloat(last - first) * hour
        HStack(alignment: .top, spacing: 8) {
            ZStack(alignment: .topTrailing) {
                ForEach(first...last, id: \.self) { h in
                    Text(DayTime.hour(h, twelve: twelve)).font(.system(size: 10.5, weight: .medium)).monospacedDigit().foregroundStyle(theme.muted)
                        .frame(height: 14).offset(y: CGFloat(h - first) * hour - 7)
                }
            }
            .frame(width: 42, height: height, alignment: .topTrailing)
            GeometryReader { g in
                ZStack(alignment: .topLeading) {
                    ForEach(first...last, id: \.self) { h in
                        Rectangle().fill(theme.ink.opacity(0.07)).frame(height: 1).offset(y: CGFloat(h - first) * hour)
                    }
                    Color.clear.contentShape(Rectangle())
                        .onTapGesture { point in
                            let minute = first * 60 + Int(point.y / hour * 60)
                            onCreate(max(0, min(23 * 60 + 30, minute / 30 * 30)))
                        }
                        .accessibilityLabel("Hours of the day").accessibilityHint("Tap an hour to add a session")
                    ForEach(bands) { band in
                        Capsule().fill(theme.tint(band.color).opacity(0.75))
                            .frame(width: 4, height: max(4, CGFloat(band.minutes) / 60 * hour)).offset(y: y(band.start, first))
                            .allowsHitTesting(false)
                            .accessibilityLabel("Focused \(fmtMinutes(Double(band.minutes)))")
                    }
                    ForEach(items) { item in
                        let place = places[item.id] ?? (column: 0, columns: 1)
                        let width = max(0, g.size.width - 10) / CGFloat(place.columns)
                        // One that runs past midnight stops at the end of the day.
                        let shown = min(item.minutes, 24 * 60 - (item.start ?? 0))
                        block(item, twelve: twelve)
                            .frame(width: max(0, width - 3), height: max(shortest, CGFloat(shown) / 60 * hour - 3), alignment: .topLeading)
                            .offset(x: 10 + width * CGFloat(place.column), y: y(item.start ?? 0, first) + 1.5)
                            .transition(.scale(scale: 0.92).combined(with: .opacity))
                    }
                    if day == Dates.day() { now(first: first, last: last) }
                }
                .animation(.snappy(duration: 0.3), value: items)
            }
            .frame(height: height)
        }
        .environment(\.layoutDirection, .leftToRight)
        .padding(.leading, 10).padding(.trailing, 12).padding(.vertical, 18).cardSurface()
    }
    private func y(_ minutes: Int, _ first: Int) -> CGFloat { CGFloat(minutes - first * 60) / 60 * hour }
    private func now(first: Int, last: Int) -> some View {
        TimelineView(.everyMinute) { context in
            let c = Dates.calendar.dateComponents([.hour, .minute], from: context.date)
            let minutes = (c.hour ?? 0) * 60 + (c.minute ?? 0)
            if minutes >= first * 60 && minutes <= last * 60 {
                HStack(spacing: 0) {
                    Circle().fill(theme.tint("rose")).frame(width: 7, height: 7)
                    Rectangle().fill(theme.tint("rose")).frame(height: 1.5)
                }
                .offset(x: -3, y: y(minutes, first) - 3.5)
            }
        }
        .allowsHitTesting(false).accessibilityHidden(true)
    }
    private func block(_ item: CalendarItem, twelve: Bool) -> some View {
        let tall = CGFloat(item.minutes) / 60 * hour >= 42
        let icon = item.kind == .exam ? "graduationcap.fill" : item.kind == .task ? (item.done ? "checkmark.circle.fill" : item.later ? "repeat" : "circle") : ""
        let span = item.kind == .task ? DayTime.text(item.start ?? 0, twelve: twelve) : DayTime.span(item.start ?? 0, item.minutes, twelve: twelve)
        let place = item.occurrence?.event["location"] ?? ""
        return HStack(alignment: .top, spacing: 7) {
            Capsule().fill(theme.tint(item.color)).frame(width: 3)
            VStack(alignment: .leading, spacing: 1) {
                HStack(spacing: 4) {
                    if !icon.isEmpty { Image(systemName: icon).font(.system(size: 10, weight: .semibold)) }
                    Text(item.title).font(.system(size: 13, weight: .semibold)).lineLimit(1).strikethrough(item.done && item.kind == .task)
                }
                if tall {
                    Text(place.isEmpty ? span : "\(span) · \(place)").font(.system(size: 11)).monospacedDigit().opacity(0.8).lineLimit(1)
                }
            }
            Spacer(minLength: 0)
        }
        .foregroundStyle(theme.tintInk(item.color))
        .padding(.horizontal, 5).padding(.vertical, 4)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background {
            RoundedRectangle(cornerRadius: 9, style: .continuous).fill(theme.surface).shadow(color: .black.opacity(0.06), radius: 2, y: 1)
                .overlay(RoundedRectangle(cornerRadius: 9, style: .continuous).fill(theme.tint(item.color).opacity(theme.dark ? 0.2 : 0.13)))
        }
        .opacity(item.done || item.later ? 0.6 : 1)
        .contentShape(Rectangle())
        .onTapGesture { onOpen(item) }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(item.title), \(span)").accessibilityAddTraits(.isButton)
    }
}

/// Today's sessions on Home.
struct TodaySessions: View {
    @Environment(AppModel.self) private var model
    @Environment(Router.self) private var router
    @Environment(\.theme) private var theme
    @State private var open: Occurrence?
    var body: some View {
        let sessions = model.sessions(on: Dates.day())
        if !sessions.isEmpty {
            SectionHeader(title: "Sessions", detail: "\(sessions.count) today") {
                Button("Calendar") { router.day = Dates.day(); router.plan = "Calendar"; router.tab = .plan }
            }
            TimelineView(.everyMinute) { context in
                let c = Dates.calendar.dateComponents([.hour, .minute], from: context.date)
                let now = (c.hour ?? 0) * 60 + (c.minute ?? 0)
                ListCard(items: sessions) { o in
                    let subject = model.subject(o.event["subject_id"])
                    let over = o.start.map { $0 + o.minutes <= now } ?? false
                    let live = o.start.map { $0 <= now } ?? false
                    let span = o.start.map { DayTime.span($0, o.minutes, twelve: model.twelveHour) } ?? "All day"
                    let place = o.event["location"]
                    HStack(spacing: 12) {
                        Capsule().fill(theme.tint(subject?["color"] ?? "sand")).frame(width: 4, height: 34)
                        VStack(alignment: .leading, spacing: 2) {
                            RowText(value: o.title).font(.subheadline.weight(.semibold)).lineLimit(1)
                            Text(place.isEmpty ? span : "\(span) · \(place)")
                                .font(.caption).monospacedDigit().foregroundStyle(theme.muted).lineLimit(1)
                        }
                        if live && !over { Badge(title: "Now", color: "rose") }
                    }
                    .textDirection(o.title)
                    .opacity(over ? 0.5 : 1)
                    .contentShape(Rectangle()).onTapGesture { open = o }
                }
            }
            .sheet(item: $open) { EventSheet(occurrence: $0) }
        }
    }
}
