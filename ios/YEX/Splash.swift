import SwiftUI
import UIKit

/// Continues the static launch screen (same navy, same centred mark), then brings in the stars and wordmark.
///
/// It is UIKit on purpose: these animations run in the system's render server, so they stay smooth
/// while the main thread is busy building Home underneath. SwiftUI's own animations would stall with it.
struct SplashView: UIViewRepresentable {
    let stage: SplashStage
    /// Set once Home is on screen underneath.
    var leaving: Bool
    var onGone: () -> Void

    func makeUIView(context: Context) -> SplashUIView { SplashUIView { stage.markShown() } }
    func updateUIView(_ view: SplashUIView, context: Context) { if leaving { view.leave(onGone) } }
}

/// Tells the app when the splash has really started playing in front of the user.
@MainActor final class SplashStage {
    /// How long the splash stays before it may fade, counted from when it was first seen.
    static let minimum: Duration = .milliseconds(850)
    private(set) var shownAt: ContinuousClock.Instant?
    private var waiting: [CheckedContinuation<Void, Never>] = []

    func markShown() {
        guard shownAt == nil else { return }
        shownAt = .now
        waiting.forEach { $0.resume() }
        waiting = []
    }
    func shown() async {
        guard shownAt == nil else { return }
        await withCheckedContinuation { waiting.append($0) }
    }
    /// Time left before the splash has had its moment; zero when loading took longer than that.
    func remaining(now: ContinuousClock.Instant = .now) -> Duration {
        guard let shownAt else { return Self.minimum }
        return max(.zero, Self.minimum - (now - shownAt))
    }
}

/// Waits until the screen has drawn `count` more frames, so work queued before it is really visible.
@MainActor final class FrameWaiter: NSObject {
    private var left: Int
    private var done: (() -> Void)?
    private var link: CADisplayLink?

    private init(_ count: Int, _ done: @escaping () -> Void) {
        left = count
        self.done = done
        super.init()
        // The display link keeps this object alive until it is invalidated.
        link = CADisplayLink(target: self, selector: #selector(tick))
        link?.add(to: .main, forMode: .common)
    }
    @objc private func tick() {
        left -= 1
        guard left <= 0 else { return }
        link?.invalidate()
        link = nil
        done?()
        done = nil
    }
    static func after(_ count: Int, _ done: @escaping () -> Void) { _ = FrameWaiter(count, done) }
    static func wait(_ count: Int) async {
        await withCheckedContinuation { c in after(count) { c.resume() } }
    }
}

final class SplashUIView: UIView {
    /// SwiftUI places this view itself, so everything that moves or fades lives one level down.
    private let content = UIView()
    private let stars = UIHostingController(rootView: StarrySky(progress: 0.35))
    private let logo = UIImageView(image: UIImage(named: "LaunchLogo"))
    private let title = UILabel()
    private let line = UILabel()
    private let words = UIStackView()
    private let onShown: () -> Void
    private var started = false
    private var left = false

    init(onShown: @escaping () -> Void) {
        self.onShown = onShown
        super.init(frame: .zero)
        content.backgroundColor = UIColor(named: "LaunchBackground")
        addSubview(content)
        let ink = UIColor(Color(hex: 0xF2EED8))

        stars.safeAreaRegions = []
        stars.view.backgroundColor = .clear
        stars.view.alpha = 0

        title.attributedText = NSAttributedString(string: "YEX", attributes: [
            .font: UIFont(name: "SourceSerif4-Semibold", size: 30) ?? UIFont.systemFont(ofSize: 30, weight: .semibold),
            .kern: 2, .foregroundColor: ink
        ])
        let day = Calendar.current.ordinality(of: .day, in: .era, for: Date()) ?? 0
        line.text = countdownLines[day % countdownLines.count]
        line.font = UIFont(name: "SourceSerif4-It", size: 15) ?? UIFont.italicSystemFont(ofSize: 15)
        line.textColor = ink.withAlphaComponent(0.7)
        line.textAlignment = .center
        line.numberOfLines = 0
        words.axis = .vertical
        words.alignment = .center
        words.spacing = 6
        words.addArrangedSubview(title)
        words.addArrangedSubview(line)
        words.alpha = 0

        for v in [stars.view!, logo, words] { content.addSubview(v) }
        isAccessibilityElement = true
        accessibilityLabel = "YEX"
    }
    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard !bounds.isEmpty else { return }
        let middle = CGPoint(x: bounds.midX, y: bounds.midY)
        // Bounds and centre, not frame: these may be mid-animation.
        content.bounds.size = bounds.size
        content.center = middle
        stars.view.frame = bounds
        logo.bounds.size = logo.image?.size ?? .zero
        logo.center = middle
        let width = max(1, bounds.width - 80)
        line.preferredMaxLayoutWidth = width
        let fit = words.systemLayoutSizeFitting(CGSize(width: width, height: 0),
                                                withHorizontalFittingPriority: .required, verticalFittingPriority: .fittingSizeLevel)
        words.bounds.size = fit
        words.center = CGPoint(x: middle.x, y: middle.y + 104)
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        guard window != nil, !started else { return }
        let center = NotificationCenter.default
        center.removeObserver(self)
        center.addObserver(self, selector: #selector(sceneChanged), name: UIScene.didActivateNotification, object: nil)
        center.addObserver(self, selector: #selector(sceneChanged), name: UIScene.willEnterForegroundNotification, object: nil)
        startWhenVisible()
    }
    @objc private func sceneChanged() { startWhenVisible() }

    /// iOS builds the first screen while the app is still zooming open, or even in the background.
    /// Starting then would play the animation to nobody.
    private func startWhenVisible() {
        guard !started, let scene = window?.windowScene else { return }
        switch scene.activationState {
        case .foregroundActive: start()
        case .background, .unattached: break
        default:
            // Something else, like Siri or a call, can hold the app back from becoming active.
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
                guard let self, !self.started, let state = self.window?.windowScene?.activationState else { return }
                if state != .background && state != .unattached { self.start() }
            }
        }
    }

    private func start() {
        guard !started else { return }
        started = true
        NotificationCenter.default.removeObserver(self)
        layoutIfNeeded()
        let still = UIAccessibility.isReduceMotionEnabled
        if !still { words.transform = CGAffineTransform(translationX: 0, y: 8) }
        UIView.animate(withDuration: 0.55, delay: 0, options: .curveEaseOut) {
            self.stars.view.alpha = 1
            if !still { self.logo.transform = CGAffineTransform(scaleX: 0.92, y: 0.92) }
        }
        UIView.animate(withDuration: 0.5, delay: 0.08, options: .curveEaseOut) {
            self.words.alpha = 1
            self.words.transform = .identity
        }
        // Two frames later the animation is with the render server, and heavy work can no longer disturb it.
        FrameWaiter.after(2, onShown)
    }

    /// Fades out, then reports back. The view is only removed once the fade has truly ended.
    func leave(_ gone: @escaping () -> Void) {
        guard !left else { return }
        left = true
        isUserInteractionEnabled = false
        let still = UIAccessibility.isReduceMotionEnabled
        UIView.animate(withDuration: 0.42, delay: 0, options: .curveEaseInOut) {
            self.content.alpha = 0
            if !still { self.content.transform = CGAffineTransform(scaleX: 1.03, y: 1.03) }
        } completion: { _ in gone() }
    }
}
