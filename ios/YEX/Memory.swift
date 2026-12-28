import SwiftUI

/// How well a card is known, as a moon and a word. Worked out from the review ladder, never stored; mirrors src/lib/memory.ts.
struct CardMemory: Equatable {
    var word: String
    /// The share of the moon that shines.
    var lit: Double
    /// Lit from the other side: a mastered card not seen for a while. A hint by time alone, which never makes it due.
    var waning: Bool

    static let fadesAfter = 30.0

    init(word: String, lit: Double, waning: Bool = false) {
        self.word = word
        self.lit = lit
        self.waning = waning
    }

    init(_ row: Row, now: Date = Date()) {
        let seen = row["last_reviewed_at"]
        if row["status"] == "mastered" {
            let days = Dates.parseStamp(seen).map { now.timeIntervalSince($0) / 86_400 } ?? 0
            if days < Self.fadesAfter {
                self.init(word: "By heart", lit: 1)
            } else {
                self.init(word: "Fading", lit: days < 2 * Self.fadesAfter ? 0.78 : days < 3 * Self.fadesAfter ? 0.5 : 0.22, waning: true)
            }
            return
        }
        // Marked as reviewing by hand, a card can hold more steps than mastering takes.
        switch max(0, row.data.int("review_count")) {
        case 0: self.init(word: seen.isEmpty ? "New" : "Not yet", lit: 0)
        case 1: self.init(word: "Faint", lit: 0.22)
        case 2: self.init(word: "Forming", lit: 0.5)
        default: self.init(word: "Clear", lit: 0.78)
        }
    }
}

/// A card just graded: what it was, and what it is now. `n` counts up so the same change can play twice.
struct MemoryStep: Equatable {
    var from: CardMemory
    var to: CardMemory
    var n: Int
}

/// The round edge, then the shadow's edge, which slides from one side (new) to the other (full).
struct MoonShape: Shape {
    var lit: Double
    var animatableData: Double {
        get { lit }
        set { lit = newValue }
    }
    func path(in rect: CGRect) -> Path {
        let r: CGFloat = min(rect.width, rect.height) / 2
        let k: CGFloat = r * 0.5523
        let x: CGFloat = r * (1 - 2 * CGFloat(min(max(lit, 0), 1)))
        let kx: CGFloat = x * 0.5523
        func at(_ dx: CGFloat, _ dy: CGFloat) -> CGPoint { CGPoint(x: rect.midX + dx, y: rect.midY + dy) }
        var path = Path()
        path.move(to: at(0, -r))
        path.addCurve(to: at(r, 0), control1: at(k, -r), control2: at(r, -k))
        path.addCurve(to: at(0, r), control1: at(r, k), control2: at(k, r))
        path.addCurve(to: at(x, 0), control1: at(kx, r), control2: at(x, k))
        path.addCurve(to: at(0, -r), control1: at(x, -k), control2: at(kx, -r))
        path.closeSubpath()
        return path
    }
}

struct Moon: View {
    var lit: Double
    var waning = false
    var size: CGFloat = 13
    /// A new or full moon looks the same from both sides, so it keeps its side and the next phase grows out of it.
    @State private var side = false
    var body: some View {
        let partly = lit > 0 && lit < 1
        ZStack {
            Circle().strokeBorder(lineWidth: size > 30 ? 1.5 : 1).opacity(0.35)
            MoonShape(lit: lit).padding(size / 18).scaleEffect(x: (partly ? waning : side) ? -1 : 1)
        }
        .frame(width: size, height: size)
        .onChange(of: waning, initial: true) { _, now in if partly { side = now } }
        .accessibilityHidden(true)
    }
}

/// The moon and its word. Changes glide from one phase to the next.
struct MemoryMark: View {
    @Environment(\.theme) private var theme
    var memory: CardMemory
    var body: some View {
        HStack(spacing: 5) {
            Moon(lit: memory.lit, waning: memory.waning)
            Text(memory.word).font(.yexSerif(size: 13, weight: .medium)).lineLimit(1).contentTransition(.opacity)
        }
        .foregroundStyle(theme.ink.opacity(0.78))
        .fixedSize()
        .animation(.easeOut(duration: 0.45), value: memory)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Memory: \(memory.word)")
    }
}

/// The session's counter. Right after a card is graded, its moon takes the counter's place for a moment.
struct SessionTitle: View {
    var title: String
    var change: MemoryStep?
    @State private var shown: CardMemory?
    var body: some View {
        ZStack {
            Text(title).font(.headline).monospacedDigit().opacity(shown == nil ? 1 : 0)
            if let shown { MemoryMark(memory: shown).transition(.opacity) }
        }
        .frame(minWidth: 120)
        .task(id: change?.n) {
            guard let change else { return }
            withAnimation(.easeOut(duration: 0.15)) { shown = change.from }
            try? await Task.sleep(for: .milliseconds(120))
            guard !Task.isCancelled else { return }
            shown = change.to
            try? await Task.sleep(for: .milliseconds(1050))
            guard !Task.isCancelled else { return }
            withAnimation(.easeOut(duration: 0.3)) { shown = nil }
        }
    }
}

/// Fills up when it appears.
struct MoonRise: View {
    var lit: Double
    @State private var now = 0.0
    var body: some View {
        Moon(lit: now, size: 76)
            .onAppear { withAnimation(.easeOut(duration: 1.2).delay(0.25)) { now = lit } }
    }
}

/// What a deck holds. `open` is everything not mastered yet, due or not.
struct DeckCounts: Equatable {
    var due = 0, open = 0, mastered = 0
    init(due: Int = 0, open: Int = 0, mastered: Int = 0) { self.due = due; self.open = open; self.mastered = mastered }
    init(_ rows: [Row], today: String = Dates.day()) {
        let left = rows.filter { $0["status"] != "mastered" }
        self.init(due: left.filter { isReviewDue($0, today: today) }.count, open: left.count, mastered: rows.count - left.count)
    }
}

/// The one rule for every deck, the same as src/modules/study/nextStep.ts: what is due, else what isn't mastered yet, else practice.
enum StudyStep: Hashable {
    case review, all, practice
    static func next(_ c: DeckCounts, onMastered: Bool = false) -> StudyStep? {
        if c.mastered > 0 && (onMastered || c.open == 0) { return .practice }
        if c.due > 0 { return .review }
        return c.open > 0 ? .all : nil
    }
    func label(_ c: DeckCounts) -> String {
        switch self {
        case .review: "Review \(c.due)"
        case .all: "Study all \(c.open)"
        case .practice: "Practice again"
        }
    }
}

/// A deck's next step, and beside a due review the way to study all of it.
struct StudyButtons: View {
    var counts: DeckCounts
    var onMastered = false
    var icon = "brain.head.profile"
    /// The next step alone, without its icon, where a name needs the room.
    var compact = false
    /// The same deck as a session of that step.
    var scope: (StudyStep) -> ReviewScope
    @Environment(Router.self) private var router
    var body: some View {
        let step = StudyStep.next(counts, onMastered: onMastered)
        HStack(spacing: 8) {
            if let step {
                Button { router.review = scope(step) } label: {
                    if compact { Text(step.label(counts)) } else { Label(step.label(counts), systemImage: step == .practice ? "moon.stars" : icon) }
                }
                .monospacedDigit().yexButton().fixedSize()
                .id(step).transition(.opacity)
                if !compact && step == .review && counts.open > counts.due {
                    Button { router.review = scope(.all) } label: { Image(systemName: "square.stack.3d.up") }
                        .yexButton().fixedSize()
                        .accessibilityLabel("Study all \(counts.open), due or not")
                        .transition(.opacity)
                }
            }
        }
        .animation(.snappy(duration: 0.25), value: step)
    }
}

/// Shown in practice when the answer is already right or wrong, so there is nothing to ask. A right one moves on by itself.
struct PracticeVerdict: View {
    static let wait = 1.4
    @Environment(\.theme) private var theme
    var right: Bool
    /// Missed earlier in this practice.
    var again: Bool
    /// Still reading: wait for Next.
    var held: Bool
    var next: () -> Void
    @State private var filled = false
    var body: some View {
        let tint = right ? "mint" : "rose"
        let moves = right && !held
        let shape = RoundedRectangle(cornerRadius: 16, style: .continuous)
        VStack(spacing: 10) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Image(systemName: right ? "checkmark.circle.fill" : "arrow.counterclockwise.circle.fill")
                Text(message).fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
            }
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(theme.tintInk(tint))
            .padding(.horizontal, 14).padding(.vertical, 12)
            .background { shape.fill(theme.canvas).overlay(shape.fill(theme.tint(tint).opacity(theme.dark ? 0.24 : 0.18))) }
            Button(action: next) { Text("Next").font(.headline).frame(maxWidth: .infinity).frame(height: 34) }.yexButton(prominent: true)
            Capsule().fill(theme.ink.opacity(0.35)).frame(width: 120, height: 3)
                .scaleEffect(x: filled ? 1 : 0, anchor: .leading)
                .opacity(moves ? 1 : 0)
                .animation(.easeOut(duration: 0.2), value: moves)
                .accessibilityHidden(true)
        }
        .task(id: moves) {
            guard moves else { return }
            withAnimation(.linear(duration: Self.wait)) { filled = true }
            try? await Task.sleep(for: .seconds(Self.wait))
            if !Task.isCancelled { next() }
        }
    }
    private var message: String {
        if !right { return "You'll see it again before the end, and in your reviews tomorrow" }
        return again ? "Got it this time. It's in your reviews tomorrow" : "Still by heart. It stays out of your reviews"
    }
}
