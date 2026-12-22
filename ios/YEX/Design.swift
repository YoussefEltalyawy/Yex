import SwiftUI
import UIKit

struct ThemeRoot<Content: View>: View {
    @Environment(\.colorScheme) private var appearance
    var palette: String
    @ViewBuilder var content: Content
    var body: some View {
        let theme = Theme(dark: appearance == .dark, palette: palette)
        content.environment(\.theme, theme).tint(theme.accent)
    }
}
extension ToolbarContent {
    @ToolbarContentBuilder func yexHideToolbarBackground() -> some ToolbarContent {
        if #available(iOS 26, *) { sharedBackgroundVisibility(.hidden) } else { self }
    }
}

extension View {
    @ViewBuilder func yexGlass(interactive: Bool = false, tint: Color? = nil) -> some View {
        if #available(iOS 26, *) {
            let base: Glass = interactive ? .regular.interactive() : .regular
            glassEffect(tint.map { base.tint($0) } ?? base, in: Capsule())
        } else {
            background(.ultraThinMaterial, in: Capsule())
                .background((tint ?? .clear).opacity(0.4), in: Capsule())
                .overlay(Capsule().strokeBorder(.white.opacity(0.3), lineWidth: 0.6))
        }
    }
    func yexButton(prominent: Bool = false) -> some View { modifier(YEXButton(prominent: prominent)) }
    /// Lays out the whole view right-to-left when its text starts with Arabic (rows, fields, cards, badges).
    func textDirection(_ text: String) -> some View {
        environment(\.layoutDirection, isRTL(text) ? .rightToLeft : .leftToRight)
    }
}
struct YEXButton: ViewModifier {
    @Environment(\.theme) private var theme
    var prominent: Bool
    @ViewBuilder func body(content: Content) -> some View {
        if #available(iOS 26, *) {
            if prominent { content.foregroundStyle(theme.canvas).buttonStyle(.glassProminent) } else { content.buttonStyle(.glass) }
        } else if prominent { content.foregroundStyle(theme.canvas).buttonStyle(.borderedProminent) }
        else { content.buttonStyle(.bordered) }
    }
}
struct GlassGroup<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View {
        if #available(iOS 26, *) { GlassEffectContainer(spacing: 18) { content } }
        else { content }
    }
}
/// Root screen of a tab: serif title, optional subtitle and trailing actions, scrolling content.
struct Page<Actions: View, Content: View>: View {
    @Environment(\.theme) private var theme
    var title: String
    var subtitle: String = ""
    @ViewBuilder var actions: Actions
    @ViewBuilder var content: Content
    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 22) {
                HStack(alignment: .center, spacing: 12) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(title).font(.yexSerif(size: 28)).serifTracking().accessibilityAddTraits(.isHeader)
                        if !subtitle.isEmpty { Text(subtitle).font(.subheadline).foregroundStyle(theme.muted) }
                    }
                    Spacer(minLength: 0)
                    actions
                }
                .padding(.top, 6)
                content
            }
            .frame(maxWidth: 685, alignment: .leading).padding(.horizontal, 18).padding(.bottom, 32).frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .foregroundStyle(theme.ink).background(theme.canvas.ignoresSafeArea())
        .toolbar(.hidden, for: .navigationBar)
    }
}
extension Page where Actions == EmptyView {
    init(title: String, subtitle: String = "", @ViewBuilder content: () -> Content) {
        self.init(title: title, subtitle: subtitle, actions: { EmptyView() }, content: content)
    }
}
/// A pushed screen: inline navigation title and scrolling content.
struct SubPage<Content: View>: View {
    @Environment(\.theme) private var theme
    var title: String
    @ViewBuilder var content: Content
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) { content }
                .frame(maxWidth: 685, alignment: .leading).padding(.horizontal, 18).padding(.top, 8).padding(.bottom, 32).frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .foregroundStyle(theme.ink).background(theme.canvas.ignoresSafeArea())
        .navigationTitle(title).navigationBarTitleDisplayMode(.inline)
    }
}
/// White rounded card background. The shadow is drawn from the shape only, so card contents are not rendered offscreen.
struct CardSurface: ViewModifier {
    @Environment(\.theme) private var theme
    var radius: CGFloat = 20
    func body(content: Content) -> some View {
        content.background {
            RoundedRectangle(cornerRadius: radius, style: .continuous).fill(theme.surface)
                .shadow(color: .black.opacity(theme.dark ? 0.25 : 0.05), radius: 10, y: 3)
        }
    }
}
extension View {
    func cardSurface(radius: CGFloat = 20) -> some View { modifier(CardSurface(radius: radius)) }
}
extension EnvironmentValues {
    /// False while the view's tab is not the selected one.
    @Entry var tabActive = true
}
struct Card<Content: View>: View {
    @Environment(\.theme) private var theme
    var padding: CGFloat = 16
    var spacing: CGFloat = 12
    @ViewBuilder var content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: spacing) { content }
            .padding(padding).frame(maxWidth: .infinity, alignment: .leading)
            .cardSurface()
    }
}
/// A card holding a list of rows separated by hairlines.
struct ListCard<Data: RandomAccessCollection, RowContent: View>: View where Data.Element: Identifiable {
    @Environment(\.theme) private var theme
    var items: Data
    @ViewBuilder var row: (Data.Element) -> RowContent
    var body: some View {
        LazyVStack(spacing: 0) {
            ForEach(items) { item in
                row(item).padding(.horizontal, 14).padding(.vertical, 11)
                if item.id != items.last?.id { Divider().padding(.leading, 14) }
            }
        }
        .cardSurface()
    }
}
struct SectionHeader<Trailing: View>: View {
    @Environment(\.theme) private var theme
    var title: String
    var detail: String = ""
    @ViewBuilder var trailing: Trailing
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(title).font(.headline).accessibilityAddTraits(.isHeader)
            if !detail.isEmpty { Text(detail).font(.subheadline).foregroundStyle(theme.muted) }
            Spacer(minLength: 0)
            trailing.font(.subheadline.weight(.medium))
        }
        .padding(.horizontal, 4).padding(.bottom, -12)
    }
}
extension SectionHeader where Trailing == EmptyView {
    init(title: String, detail: String = "") { self.init(title: title, detail: detail, trailing: { EmptyView() }) }
}
struct SectionTitle: View {
    var title: String
    var icon: String
    var body: some View { Label(title, systemImage: icon).font(.headline).accessibilityAddTraits(.isHeader) }
}
struct Tile: View {
    @Environment(\.theme) private var theme
    var icon: String
    var color: String
    var size: CGFloat = 38
    var body: some View {
        Image(systemName: icon).font(.system(size: size * 0.42, weight: .semibold)).frame(width: size, height: size)
            .foregroundStyle(theme.tintInk(color)).background(theme.tint(color).opacity(theme.dark ? 0.16 : 0.12), in: RoundedRectangle(cornerRadius: size * 0.3, style: .continuous))
            .accessibilityHidden(true)
    }
}
struct Badge: View {
    @Environment(\.theme) private var theme
    var title: String
    var color: String = "sand"
    var icon: String? = nil
    var body: some View {
        HStack(spacing: 4) {
            if let icon { Image(systemName: icon).font(.system(size: 9, weight: .bold)) }
            Text(title).lineLimit(1)
        }
        .font(.caption2.weight(.semibold)).padding(.vertical, 4).padding(.horizontal, 8)
        .foregroundStyle(theme.tintInk(color)).background(theme.tint(color).opacity(theme.dark ? 0.18 : 0.13), in: Capsule())
    }
}
/// Muted one-line placeholder used inside lists instead of a nested empty card.
struct EmptyLine: View {
    @Environment(\.theme) private var theme
    var text: String
    var icon: String = "sparkles"
    var body: some View {
        Label(text, systemImage: icon).font(.subheadline).foregroundStyle(theme.muted)
            .frame(maxWidth: .infinity, alignment: .leading).padding(16)
            .background(theme.surface.opacity(0.6), in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(theme.ink.opacity(0.07), style: StrokeStyle(lineWidth: 1, dash: [4, 4])))
    }
}
struct Segments: View {
    @Environment(\.theme) private var theme
    @Namespace private var animation
    var options: [String]
    @Binding var selection: String
    var body: some View {
        HStack(spacing: 0) {
            ForEach(options, id: \.self) { option in
                Button {
                    withAnimation(.snappy(duration: 0.25)) { selection = option }
                } label: {
                    Text(option).font(.subheadline.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.75)
                        .foregroundStyle(selection == option ? theme.ink : theme.muted)
                        .frame(maxWidth: .infinity).frame(height: 34)
                        .background {
                            if selection == option {
                                Capsule().fill(theme.surface).shadow(color: .black.opacity(0.12), radius: 3, y: 1)
                                    .matchedGeometryEffect(id: "selection", in: animation)
                            }
                        }.contentShape(Capsule())
                }.buttonStyle(.plain).accessibilityAddTraits(selection == option ? .isSelected : [])
            }
        }
        .padding(3).background(theme.ink.opacity(theme.dark ? 0.08 : 0.05), in: Capsule())
    }
}
/// Small filter chip used in horizontal chip bars.
struct Chip: View {
    @Environment(\.theme) private var theme
    var title: String
    var count: Int? = nil
    var selected: Bool
    var action: () -> Void
    var body: some View {
        Button(action: action) {
            HStack(spacing: 5) {
                Text(title)
                if let count { Text("\(count)").monospacedDigit().opacity(0.6) }
            }
            .font(.footnote.weight(.semibold)).padding(.horizontal, 12).frame(height: 32)
            .foregroundStyle(selected ? theme.canvas : theme.ink.opacity(0.75))
            .background(selected ? theme.ink : theme.ink.opacity(theme.dark ? 0.08 : 0.05), in: Capsule())
        }
        .buttonStyle(.plain).accessibilityAddTraits(selected ? .isSelected : [])
    }
}
/// Desktop-style underline tabs.
struct UnderlineTabs: View {
    @Environment(\.theme) private var theme
    @Namespace private var line
    var tabs: [(id: String, title: String, count: Int?)]
    @Binding var selection: String
    var body: some View {
        HStack(spacing: 24) {
            ForEach(tabs, id: \.id) { tab in
                Button {
                    withAnimation(.snappy(duration: 0.25)) { selection = tab.id }
                } label: {
                    HStack(spacing: 6) {
                        Text(tab.title)
                        if let c = tab.count, c > 0 {
                            Text("\(c)").font(.caption.weight(.semibold)).monospacedDigit().padding(.horizontal, 6).padding(.vertical, 1)
                                .background(theme.ink.opacity(0.07), in: RoundedRectangle(cornerRadius: 5))
                        }
                    }
                    .font(.body.weight(.medium))
                    .foregroundStyle(selection == tab.id ? theme.ink : theme.muted)
                    .padding(.vertical, 10)
                    .overlay(alignment: .bottom) {
                        if selection == tab.id { Capsule().fill(theme.ink).frame(height: 2).matchedGeometryEffect(id: "line", in: line) }
                    }
                }
                .buttonStyle(.plain).accessibilityAddTraits(selection == tab.id ? .isSelected : [])
            }
            Spacer(minLength: 0)
        }
        .overlay(alignment: .bottom) { Rectangle().fill(theme.ink.opacity(0.08)).frame(height: 1) }
    }
}
/// Circular glass icon button for page headers.
struct HeaderButton: View {
    var icon: String
    var label: String
    var action: () -> Void
    var body: some View {
        Button(action: action) { Image(systemName: icon).font(.system(size: 16, weight: .semibold)).frame(width: 40, height: 40) }
            .buttonStyle(.plain).yexGlass(interactive: true).accessibilityLabel(label)
    }
}
struct DateField: View {
    var title: String
    @Binding var value: String
    var body: some View {
        DatePicker(title, selection: Binding(get: { Dates.parseDay(value) ?? Date() }, set: { value = Dates.day($0) }), displayedComponents: .date)
    }
}
struct RowText: View {
    var value: String
    var body: some View { Text(value).frame(maxWidth: .infinity, alignment: .leading).multilineTextAlignment(.leading).textDirection(value) }
}
/// Short study text that may hold math or bold: choices, hints, key points, mistake titles.
struct InlineRow: View {
    @Environment(\.theme) private var theme
    var value: String
    var body: some View {
        MDInline.text(value, theme: theme).textRenderer(HighlighterRenderer())
            .frame(maxWidth: .infinity, alignment: .leading).multilineTextAlignment(.leading).textDirection(value)
    }
}
struct Sheet<Content: View>: View {
    @Environment(\.dismiss) private var dismiss
    var title: String
    var save: () -> Bool
    @ViewBuilder var content: Content
    var body: some View {
        NavigationStack {
            Form { content }.navigationTitle(title).navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) { Button("Save") { if save() { dismiss() } }.fontWeight(.semibold) }
                }
        }
    }
}
func subjectIcon(_ key: String) -> String {
    let symbols = [
        "function":"function", "pi":"pi", "sigma":"sum", "calculator":"plus.forwardslash.minus", "ruler":"ruler",
        "compass":"safari", "triangle":"triangle", "atom":"atom", "magnet":"magnet", "flash":"bolt", "microscope":"microscope",
        "flask":"flask", "test-tube":"testtube.2", "dna":"dna", "leaf":"leaf", "book":"book.closed", "book-open":"book",
        "notebook":"note.text", "quill":"feather", "pen":"pencil", "language":"character.textbox", "translate":"translate",
        "arabic":"character.book.closed.ar", "quran":"book.pages", "globe":"globe", "landmark":"building.columns", "pyramid":"pyramid",
        "code":"chevron.left.forwardslash.chevron.right", "laptop":"laptopcomputer", "palette":"paintpalette", "music":"music.note",
        "dumbbell":"dumbbell", "brain":"brain", "idea":"lightbulb", "target":"target", "star":"star", "fire":"flame",
        "coins":"dollarsign.circle", "stethoscope":"stethoscope", "graduation":"graduationcap", "mic":"mic", "award":"medal",
        "crown":"crown", "heart":"heart",
        "ph-math":"x.squareroot", "ph-function":"function", "ph-pi":"pi", "ph-sigma":"sum",
        "ph-calculator":"plus.forwardslash.minus", "ph-ruler":"ruler", "ph-compass-tool":"compass.drawing", "ph-triangle":"triangle",
        "ph-chart":"chart.line.uptrend.xyaxis", "ph-atom":"atom", "ph-magnet":"magnet", "ph-lightning":"bolt",
        "ph-wave":"waveform.path", "ph-planet":"globe.americas", "ph-microscope":"microscope", "ph-flask":"flask",
        "ph-test-tube":"testtube.2", "ph-dna":"dna", "ph-leaf":"leaf", "ph-plant":"camera.macro",
        "ph-book":"book.closed", "ph-book-open":"book", "ph-books":"books.vertical", "ph-notebook":"note.text",
        "ph-feather":"feather", "ph-pen-nib":"pencil.tip", "ph-translate":"translate", "ph-text-aa":"textformat",
        "ph-chat":"bubble.left.and.bubble.right", "ph-globe":"globe.europe.africa", "ph-bank":"building.columns", "ph-scroll":"scroll",
        "ph-hourglass":"hourglass", "ph-code":"chevron.left.forwardslash.chevron.right", "ph-laptop":"laptopcomputer", "ph-palette":"paintpalette",
        "ph-music":"music.note", "ph-barbell":"dumbbell", "ph-brain":"brain", "ph-lightbulb":"lightbulb",
        "ph-target":"target", "ph-star":"star", "ph-fire":"flame", "ph-coins":"dollarsign.circle",
        "ph-heartbeat":"waveform.path.ecg", "ph-graduation":"graduationcap", "ph-microphone":"mic", "ph-trophy":"trophy",
        "ph-crown":"crown", "ph-heart":"heart"
    ]
    let symbol = symbols[key] ?? "book.closed"
    return UIImage(systemName: symbol) == nil ? "book.closed" : symbol
}
