import SwiftUI
import UIKit

struct Theme {
    var dark = false
    var palette = "Navy & Cream"
    var signature: Bool { palette == "Navy & Cream" }
    var canvas: Color { Color(hex: dark ? (signature ? 0x0A101B : 0x1E1E1E) : (signature ? 0xFAF9F2 : 0xFCFDFE)) }
    var surface: Color { Color(hex: dark ? (signature ? 0x0F1726 : 0x262627) : (signature ? 0xFFFFFB : 0xFFFFFF)) }
    var ink: Color { Color(hex: dark ? (signature ? 0xF0EEDA : 0xF9F9F9) : (signature ? 0x0C1F38 : 0x1A1C1E)) }
    var muted: Color { ink.opacity(0.68) }
    var accent: Color {
        if signature { return Color(hex: dark ? 0xECE9CB : 0x0E305C) }
        if palette == "Navy Accent" { return Color(hex: dark ? 0xEFEDCF : 0x063468) }
        return Color(hex: dark ? 0x71B2FF : 0x2E6DE9)
    }
    private static let tints: [String: (UInt32, UInt32, UInt32, UInt32)] = [
        "sky": (0x2E6DE9,0x71B2FF,0x2855AC,0x9AC7FD), "mint": (0x00A878,0x40DDAA,0x088060,0x80ECC8),
        "butter": (0xE4AC11,0xFFD65A,0x966C0C,0xFDE18C), "peach": (0xFF8028,0xFBA441,0xBB5C1E,0xFAC487),
        "lilac": (0x783CE6,0xBF8BFF,0x6228C4,0xD5B5FD), "rose": (0xE83248,0xFF6070,0xBE283A,0xFD969E),
        "sand": (0x525C66,0xBCC2C9,0x414951,0xD3D7DB), "teal": (0x0096BE,0x50C8F0,0x067092,0x96DEF8)
    ]
    func tint(_ name: String) -> Color {
        let v = Self.tints[name] ?? Self.tints["sky"]!
        return Color(hex: dark ? v.1 : v.0)
    }
    func tintInk(_ name: String) -> Color {
        let v = Self.tints[name] ?? Self.tints["sky"]!
        return Color(hex: dark ? v.3 : v.2)
    }
}
extension Color {
    init(hex: UInt32) {
        self.init(red: Double((hex >> 16) & 255) / 255, green: Double((hex >> 8) & 255) / 255, blue: Double(hex & 255) / 255)
    }
}
private struct ThemeKey: EnvironmentKey { static let defaultValue = Theme() }
extension EnvironmentValues {
    var theme: Theme { get { self[ThemeKey.self] } set { self[ThemeKey.self] = newValue } }
}
struct ThemeRoot<Content: View>: View {
    @Environment(\.colorScheme) private var appearance
    var palette: String
    @ViewBuilder var content: Content
    var body: some View {
        let theme = Theme(dark: appearance == .dark, palette: palette)
        content.environment(\.theme, theme).tint(theme.accent)
    }
}
extension View {
    @ViewBuilder func yexGlass(interactive: Bool = false) -> some View {
        if #available(iOS 26, *) { glassEffect(interactive ? .regular.interactive() : .regular, in: Capsule()) }
        else {
            background(.ultraThinMaterial, in: Capsule())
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
func isRTL(_ text: String) -> Bool {
    for c in text.unicodeScalars where CharacterSet.letters.contains(c) {
        return (0x0590...0x08FF).contains(c.value) || (0xFB1D...0xFEFF).contains(c.value)
    }
    return false
}
struct GlassGroup<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View {
        if #available(iOS 26, *) { GlassEffectContainer(spacing: 18) { content } }
        else { content }
    }
}
extension Font {
    /// Source Serif 4 — matches the Windows app's `--font-serif`.
    /// Windows renders `.font-quote` at weight 600 with tight tracking, so default here is semibold.
    static func yexSerif(size: CGFloat, weight: Font.Weight = .semibold, italic: Bool = false, relativeTo style: TextStyle? = nil) -> Font {
        let name: String
        if italic {
            name = "SourceSerif4-It"
        } else {
            switch weight {
            case .bold, .heavy, .black: name = "SourceSerif4-Bold"
            case .semibold, .medium: name = "SourceSerif4-Semibold"
            default: name = "SourceSerif4-Regular"
            }
        }
        if let style { return .custom(name, size: size, relativeTo: style) }
        return .custom(name, fixedSize: size)
    }

    static func yexSerif(_ style: TextStyle, weight: Font.Weight = .semibold, italic: Bool = false) -> Font {
        let baseSize: CGFloat = switch style {
        case .largeTitle: 34
        case .title: 28
        case .title2: 22
        case .title3: 20
        case .headline: 17
        case .subheadline: 15
        case .callout: 16
        case .footnote: 13
        case .caption: 12
        case .caption2: 11
        default: 17
        }
        return .yexSerif(size: baseSize, weight: weight, italic: italic, relativeTo: style)
    }
}
extension View {
    /// Tight negative tracking used by Windows serif titles (`tracking-[-0.02em]` to `[-0.025em]`).
    func serifTracking(_ points: CGFloat = -0.6) -> some View { tracking(points) }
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
        "crown":"crown", "heart":"heart"
    ]
    let symbol = symbols[key] ?? "book.closed"
    return UIImage(systemName: symbol) == nil ? "book.closed" : symbol
}
