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
struct Page<Content: View>: View {
    @Environment(\.theme) private var theme
    var eyebrow: String
    var title: String
    var subtitle: String
    @ViewBuilder var content: Content
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 19) {
                VStack(alignment: .leading, spacing: 6) {
                    Text(eyebrow.uppercased()).font(.caption2.weight(.bold)).tracking(2.5).foregroundStyle(theme.muted)
                    Text(title).font(.system(.largeTitle, design: .serif, weight: .semibold)).accessibilityAddTraits(.isHeader)
                    Text(subtitle).font(.subheadline).foregroundStyle(theme.muted)
                }.padding(.top, 8)
                content
            }.frame(maxWidth: 685, alignment: .leading).padding(.horizontal, 20).padding(.bottom, 36).frame(maxWidth: .infinity)
        }.foregroundStyle(theme.ink).background(theme.canvas.ignoresSafeArea())
    }
}
struct Card<Content: View>: View {
    @Environment(\.theme) private var theme
    @ViewBuilder var content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 13) { content }
            .padding(16).frame(maxWidth: .infinity, alignment: .leading)
            .background(theme.surface, in: RoundedRectangle(cornerRadius: 22))
            .overlay(RoundedRectangle(cornerRadius: 22).strokeBorder(theme.ink.opacity(0.055), lineWidth: 1))
            .shadow(color: .black.opacity(theme.dark ? 0.22 : 0.045), radius: 9, y: 4)
    }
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
    var body: some View {
        Image(systemName: icon).font(.system(size: 16, weight: .semibold)).frame(width: 40, height: 40)
            .foregroundStyle(theme.tintInk(color)).background(theme.tint(color).opacity(theme.dark ? 0.14 : 0.10), in: RoundedRectangle(cornerRadius: 12))
            .accessibilityHidden(true)
    }
}
struct Badge: View {
    @Environment(\.theme) private var theme
    var title: String
    var color: String = "sand"
    var body: some View {
        Text(title).font(.caption2.weight(.semibold)).padding(.vertical, 5).padding(.horizontal, 9)
            .foregroundStyle(theme.tintInk(color)).background(theme.tint(color).opacity(0.13), in: Capsule())
    }
}
struct EmptyCard: View {
    var title: String
    var detail: String
    var icon: String
    var color = "sky"
    var body: some View {
        Card {
            HStack(spacing: 12) {
                Tile(icon: icon, color: color)
                VStack(alignment: .leading, spacing: 4) {
                    Text(title).font(.subheadline.weight(.semibold))
                    Text(detail).font(.caption).foregroundStyle(.secondary)
                }
            }
        }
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
                    withAnimation(.spring(response: 0.34, dampingFraction: 0.76)) { selection = option }
                } label: {
                    Text(option).font(.caption.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.75)
                        .frame(maxWidth: .infinity).frame(height: 38)
                        .background {
                            if selection == option {
                                Capsule().fill(theme.surface).shadow(color: .black.opacity(0.13), radius: 3, y: 1)
                                    .matchedGeometryEffect(id: "selection", in: animation)
                            }
                        }.contentShape(Capsule())
                }.buttonStyle(.plain).accessibilityAddTraits(selection == option ? .isSelected : [])
            }
        }.padding(3).yexGlass()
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
    var body: some View { Text(value).frame(maxWidth: .infinity, alignment: .leading).textDirection(value) }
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
        "arabic":"textformat.abc", "quran":"book.pages", "globe":"globe", "landmark":"building.columns", "pyramid":"pyramid",
        "code":"chevron.left.forwardslash.chevron.right", "laptop":"laptopcomputer", "palette":"paintpalette", "music":"music.note",
        "dumbbell":"dumbbell", "brain":"brain", "idea":"lightbulb", "target":"target", "star":"star", "fire":"flame",
        "coins":"dollarsign.circle", "stethoscope":"stethoscope", "graduation":"graduationcap", "mic":"mic", "award":"medal",
        "crown":"crown", "heart":"heart"
    ]
    let symbol = symbols[key] ?? "book.closed"
    return UIImage(systemName: symbol) == nil ? "book.closed" : symbol
}
