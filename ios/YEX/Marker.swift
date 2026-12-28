import SwiftUI
import UIKit

/// One pass of a real highlighter, like `.yex-mark` on the desktop: uneven chisel-tip ends, and ink that pools where the
/// stroke starts and ends. Every wrapped line is a stroke of its own.
enum MarkerStroke {
    /// Ink along the stroke, as a share of the colour's own strength.
    static let ink: [(at: CGFloat, strength: CGFloat)] = [(0, 0.4), (0.025, 0.97), (0.3, 0.74), (0.7, 0.84), (0.97, 1), (1, 0.45)]
    /// Strength of the ink at its fullest, before the tint's own `markStrength`.
    static let fullest = 0.76
    /// How far a stroke reaches past the words, in ems.
    static let overhang: CGFloat = 0.2

    /// Corners are ellipses with a different size each, in ems: (across, down).
    static func path(_ r: CGRect, em: CGFloat) -> CGPath {
        let fit: CGFloat = min(1, r.width / (0.97 * em), r.height / em)
        let u: CGFloat = em * fit
        let c: CGFloat = 1 - 0.5523
        let tl = CGSize(width: 0.75 * u, height: 0.4 * u)
        let tr = CGSize(width: 0.22 * u, height: 0.65 * u)
        let br = CGSize(width: 0.65 * u, height: 0.32 * u)
        let bl = CGSize(width: 0.28 * u, height: 0.6 * u)
        let p = CGMutablePath()
        p.move(to: CGPoint(x: r.minX + tl.width, y: r.minY))
        p.addLine(to: CGPoint(x: r.maxX - tr.width, y: r.minY))
        p.addCurve(to: CGPoint(x: r.maxX, y: r.minY + tr.height),
                   control1: CGPoint(x: r.maxX - tr.width * c, y: r.minY), control2: CGPoint(x: r.maxX, y: r.minY + tr.height * c))
        p.addLine(to: CGPoint(x: r.maxX, y: r.maxY - br.height))
        p.addCurve(to: CGPoint(x: r.maxX - br.width, y: r.maxY),
                   control1: CGPoint(x: r.maxX, y: r.maxY - br.height * c), control2: CGPoint(x: r.maxX - br.width * c, y: r.maxY))
        p.addLine(to: CGPoint(x: r.minX + bl.width, y: r.maxY))
        p.addCurve(to: CGPoint(x: r.minX, y: r.maxY - bl.height),
                   control1: CGPoint(x: r.minX + bl.width * c, y: r.maxY), control2: CGPoint(x: r.minX, y: r.maxY - bl.height * c))
        p.addLine(to: CGPoint(x: r.minX, y: r.minY + tl.height))
        p.addCurve(to: CGPoint(x: r.minX + tl.width, y: r.minY),
                   control1: CGPoint(x: r.minX, y: r.minY + tl.height * c), control2: CGPoint(x: r.minX + tl.width * c, y: r.minY))
        p.closeSubpath()
        return p
    }

    /// The ink runs at a slight slant (100 degrees in CSS), so its ends are never straight cuts.
    static func slant(_ r: CGRect) -> (start: CGPoint, end: CGPoint) {
        let dx: CGFloat = 0.985, dy: CGFloat = 0.174
        let half: CGFloat = (r.width * dx + r.height * dy) / 2
        return (CGPoint(x: r.midX - dx * half, y: r.midY - dy * half), CGPoint(x: r.midX + dx * half, y: r.midY + dy * half))
    }

    static func draw(_ r: CGRect, em: CGFloat, color: UIColor, in ctx: CGContext) {
        guard r.width > 0, r.height > 0, em > 0 else { return }
        let alpha = color.cgColor.alpha
        let colors = ink.map { color.withAlphaComponent(alpha * $0.strength).cgColor }
        guard let gradient = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB), colors: colors as CFArray, locations: ink.map { $0.at }) else { return }
        let line = slant(r)
        ctx.saveGState()
        ctx.addPath(path(r, em: em))
        ctx.clip()
        ctx.drawLinearGradient(gradient, start: line.start, end: line.end, options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
        ctx.restoreGState()
    }

    static func draw(_ r: CGRect, em: CGFloat, color: Color, in ctx: inout GraphicsContext) {
        guard r.width > 0, r.height > 0, em > 0 else { return }
        let stops = ink.map { Gradient.Stop(color: color.opacity(Double($0.strength)), location: $0.at) }
        let line = slant(r)
        ctx.fill(Path(path(r, em: em)), with: .linearGradient(Gradient(stops: stops), startPoint: line.start, endPoint: line.end))
    }
}
