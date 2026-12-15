#if DEBUG || YEX_DEMO
import QuartzCore
import UIKit

/// Logs main-thread frame gaps to Documents/hitches.log when launched with `-yex-hitch`.
@MainActor
final class HitchMonitor: NSObject {
    static let shared = HitchMonitor()
    private var link: CADisplayLink?
    private var last: CFTimeInterval = 0
    private var lines: [String] = []
    private var label = "launch"
    private let start = CACurrentMediaTime()

    func startIfRequested() {
        guard link == nil, ProcessInfo.processInfo.arguments.contains("-yex-hitch") else { return }
        link = CADisplayLink(target: self, selector: #selector(tick(_:)))
        link?.add(to: .main, forMode: .common)
        Task { @MainActor in
            while true {
                try? await Task.sleep(for: .seconds(2))
                flush()
            }
        }
    }
    static func mark(_ label: String) { shared.label = label; shared.lines.append(String(format: "%.2f MARK %@", CACurrentMediaTime() - shared.start, label)) }
    @objc private func tick(_ link: CADisplayLink) {
        defer { last = link.timestamp }
        guard last > 0 else { return }
        let gap = (link.timestamp - last) * 1000
        if gap > 40 { lines.append(String(format: "%.2f HITCH %.0f ms after %@", CACurrentMediaTime() - start, gap, label)) }
    }
    private func flush() {
        guard !lines.isEmpty else { return }
        let url = URL.documentsDirectory.appendingPathComponent("hitches.log")
        let text = lines.joined(separator: "\n") + "\n"
        lines.removeAll()
        if let h = try? FileHandle(forWritingTo: url) { h.seekToEndOfFile(); h.write(Data(text.utf8)); try? h.close() }
        else { try? text.write(to: url, atomically: true, encoding: .utf8) }
    }
}
#endif

import SwiftUI

/// Debug-only automation: `-yex-drive tabs|answer|stats` performs the interaction repeatedly without XCTest.
extension View {
    @ViewBuilder func debugDrive(_ name: String, _ action: @escaping () -> Void) -> some View {
        #if DEBUG || YEX_DEMO
        onReceive(NotificationCenter.default.publisher(for: Notification.Name("yex.drive.\(name)"))) { _ in action() }
        #else
        self
        #endif
    }
}

#if DEBUG || YEX_DEMO
@MainActor
enum DebugDrive {
    static var claimed: String?
    static func start(router: Router) {
        let args = ProcessInfo.processInfo.arguments
        guard let i = args.firstIndex(of: "-yex-drive"), i + 1 < args.count else { return }
        let mode = args[i + 1]
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(4))
            HitchMonitor.mark("drive start")
            for step in 0..<24 {
                switch mode {
                case "tabs":
                    let tab = AppTab.allCases[(step + 1) % AppTab.allCases.count]
                    router.tab = tab
                case "answer":
                    NotificationCenter.default.post(name: Notification.Name("yex.drive.answer"), object: nil)
                default:
                    NotificationCenter.default.post(name: Notification.Name("yex.drive.\(mode)"), object: nil)
                }
                try? await Task.sleep(for: .seconds(1))
            }
            HitchMonitor.mark("drive done")
        }
    }
}
#endif
