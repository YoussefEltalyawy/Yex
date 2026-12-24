import AVFoundation
import SwiftUI
import UIKit

/// Short UI sounds plus matching haptics. Sounds respect the silent switch and mix with other audio.
@MainActor
enum Feedback {
    /// `correct` is two bright notes going up; `wrong` is two low wooden ones dropping a tritone (A4 Eb4), so it never sounds
    /// like a reward. Keep every pitch steady: a glide sounds bubbly.
    enum Sound: String, CaseIterable { case tick, correct, wrong, swish, success, chime }

    static var soundsOn: Bool { UserDefaults.standard.object(forKey: "feedback.sounds") as? Bool ?? true }
    static var hapticsOn: Bool { UserDefaults.standard.object(forKey: "feedback.haptics") as? Bool ?? true }

    private static var players: [Sound: AVAudioPlayer] = [:]
    private static var configured = false

    /// Loads players off the main thread so the first tap is instant.
    static func prepare() {
        guard !configured else { return }
        configured = true
        Task.detached(priority: .utility) {
            try? AVAudioSession.sharedInstance().setCategory(.ambient, options: [.mixWithOthers])
            var loaded: [Sound: AVAudioPlayer] = [:]
            for s in Sound.allCases {
                guard let url = Bundle.main.url(forResource: s.rawValue, withExtension: "wav"),
                      let p = try? AVAudioPlayer(contentsOf: url) else { continue }
                p.volume = 0.6
                p.prepareToPlay()
                loaded[s] = p
            }
            await MainActor.run { [loaded] in players = loaded }
        }
    }

    static func play(_ sound: Sound) {
        if soundsOn, let p = players[sound] {
            p.currentTime = 0
            p.play()
        }
        guard hapticsOn else { return }
        switch sound {
        case .tick: UIImpactFeedbackGenerator(style: .light).impactOccurred()
        case .swish: UIImpactFeedbackGenerator(style: .soft).impactOccurred()
        case .correct, .success, .chime: UINotificationFeedbackGenerator().notificationOccurred(.success)
        case .wrong: UINotificationFeedbackGenerator().notificationOccurred(.error)
        }
    }
}

/// Horizontal shake for a wrong answer.
struct Shake: GeometryEffect {
    var travel: CGFloat = 7
    var animatableData: CGFloat
    func effectValue(size: CGSize) -> ProjectionTransform {
        ProjectionTransform(CGAffineTransform(translationX: travel * sin(animatableData * .pi * 4), y: 0))
    }
}

extension View {
    /// A line that draws across the view from the leading edge.
    func strike(_ on: Bool, color: Color) -> some View {
        overlay(alignment: .leading) {
            GeometryReader { g in
                Capsule().fill(color)
                    .frame(width: on ? g.size.width : 0, height: 1.5)
                    .frame(maxHeight: .infinity)
            }
            .allowsHitTesting(false)
        }
        .animation(.easeOut(duration: 0.3), value: on)
    }
}

/// A short burst of falling confetti, used when a review deck is cleared.
struct Confetti: View {
    @State private var start = Date()
    private let pieces: [(x: Double, speed: Double, spin: Double, color: Color, delay: Double)] = (0..<70).map { _ in
        (Double.random(in: 0...1), Double.random(in: 0.6...1.2), Double.random(in: -6...6),
         [Color.pink, .orange, .yellow, .green, .mint, .blue, .purple].randomElement()!, Double.random(in: 0...0.35))
    }
    var body: some View {
        TimelineView(.animation) { context in
            let t = context.date.timeIntervalSince(start)
            Canvas { ctx, size in
                for p in pieces {
                    let local = t - p.delay
                    guard local > 0, local < 2.6 else { continue }
                    let y = -20 + local * p.speed * size.height * 0.55 + 140 * local * local
                    let x = p.x * size.width + sin(local * 3 + p.spin) * 18
                    var c = ctx
                    c.opacity = max(0, 1 - local / 2.6)
                    c.translateBy(x: x, y: y)
                    c.rotate(by: .radians(local * p.spin))
                    c.fill(Path(CGRect(x: -4, y: -2.5, width: 8, height: 5)), with: .color(p.color))
                }
            }
        }
        .allowsHitTesting(false)
        .ignoresSafeArea()
    }
}
