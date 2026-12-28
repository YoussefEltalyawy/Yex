import SwiftUI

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
/// Whether the first letter a reader sees is Arabic. Formatting such as `<mark data-tint="sky">` or `[!tip]` is written in
/// Latin letters but never shown, so it doesn't count.
func isRTL(_ text: String) -> Bool {
    let s = text.unicodeScalars
    var i = s.startIndex
    while i < s.endIndex {
        let c = s[i]
        let next = s.index(after: i)
        if next < s.endIndex, c == "<" || c == "[" {
            let after = s[next]
            let opensTag = c == "<" && (after == "/" || (after.isASCII && after.properties.isAlphabetic))
            let opensCallout = c == "[" && after == "!"
            let close: Unicode.Scalar = c == "<" ? ">" : "]"
            if opensTag || opensCallout, let end = s[next...].firstIndex(of: close) {
                i = s.index(after: end)
                continue
            }
        }
        if CharacterSet.letters.contains(c) {
            return (0x0590...0x08FF).contains(c.value) || (0xFB1D...0xFEFF).contains(c.value)
        }
        i = next
    }
    return false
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
private struct ThemeKey: EnvironmentKey { static let defaultValue = Theme() }
extension EnvironmentValues {
    var theme: Theme { get { self[ThemeKey.self] } set { self[ThemeKey.self] = newValue } }
}
