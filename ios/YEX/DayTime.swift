import SwiftUI

/// Times of day are stored as 24-hour "HH:MM" and shown the way the AM/PM setting says ("app.clock", shared with the
/// desktop; AM/PM unless it says "24"). Mirrors src/lib/time.ts.
enum DayTime {
    static let settingKey = "app.clock"

    /// "17:30" → 1050. Also reads "9:00 AM", which older versions stored; nil for other words.
    static func minutes(_ text: String) -> Int? {
        var clock = text.trimmingCharacters(in: .whitespaces).lowercased()
        var half: Int?
        if clock.hasSuffix("am") { half = 0 } else if clock.hasSuffix("pm") { half = 12 }
        if half != nil { clock = String(clock.dropLast(2)).trimmingCharacters(in: .whitespaces) }
        let pieces = clock.split(separator: ":", omittingEmptySubsequences: false)
        let numbers = pieces.compactMap { Int($0) }
        guard (1...3).contains(pieces.count), numbers.count == pieces.count else { return nil }
        var hour = numbers[0]
        let minute = numbers.count > 1 ? numbers[1] : 0
        if let half {
            guard (1...12).contains(hour) else { return nil }
            hour = hour % 12 + half
        }
        guard (0..<24).contains(hour), (0..<60).contains(minute) else { return nil }
        return hour * 60 + minute
    }
    /// 1050 → "17:30", for storing.
    static func store(_ minutes: Int) -> String { String(format: "%02d:%02d", minutes / 60, minutes % 60) }

    private static func parts(_ minutes: Int, twelve: Bool) -> (clock: String, half: String) {
        guard twelve else { return (store(minutes), "") }
        let hour = minutes / 60
        return (String(format: "%d:%02d", hour % 12 == 0 ? 12 : hour % 12, minutes % 60), hour % 24 < 12 ? "AM" : "PM")
    }
    /// 1050 → "5:30 PM".
    static func text(_ minutes: Int, twelve: Bool) -> String {
        let p = parts(minutes, twelve: twelve)
        return p.half.isEmpty ? p.clock : "\(p.clock) \(p.half)"
    }
    /// 17 → "5 PM", for the side of the calendar.
    static func hour(_ hour: Int, twelve: Bool) -> String {
        guard twelve else { return store(hour * 60) }
        return "\(hour % 12 == 0 ? 12 : hour % 12) \(hour % 24 < 12 ? "AM" : "PM")"
    }
    /// "4:30 – 6:00 PM": AM or PM is said once when both share it. Never runs past midnight.
    static func span(_ start: Int, _ length: Int, twelve: Bool) -> String {
        let a = parts(start, twelve: twelve), b = parts(min(24 * 60, start + length), twelve: twelve)
        let from = a.half.isEmpty || a.half == b.half ? a.clock : "\(a.clock) \(a.half)"
        return "\(from) – \(b.clock)" + (b.half.isEmpty ? "" : " \(b.half)")
    }
}

extension AppModel {
    var twelveHour: Bool { settings[DayTime.settingKey]?.string != "24" }
    /// A stored time as it's shown. Words that aren't a time stay as they are.
    func time(_ stored: String) -> String {
        DayTime.minutes(stored).map { DayTime.text($0, twelve: twelveHour) } ?? stored
    }
}

/// A time wheel on minutes from midnight, following the AM/PM setting instead of the phone's region.
struct TimeField: View {
    @Environment(AppModel.self) private var model
    var title: String
    @Binding var minutes: Int
    /// A day without a clock change, so every time exists.
    private static let base = Dates.parseDay("2001-01-01") ?? Date(timeIntervalSinceReferenceDate: 0)
    var body: some View {
        DatePicker(title, selection: Binding(
            get: { Self.base.addingTimeInterval(Double(minutes) * 60) },
            set: { minutes = max(0, min(24 * 60 - 1, Int($0.timeIntervalSince(Self.base) / 60))) }
        ), displayedComponents: .hourAndMinute)
        .environment(\.locale, Locale(identifier: model.twelveHour ? "en_US" : "en_GB"))
    }
}

struct LengthPicker: View {
    @Binding var minutes: Int
    var body: some View {
        let usual = [15, 30, 45, 60, 75, 90, 105, 120, 150, 180, 240, 300]
        Picker("Length", selection: $minutes) {
            ForEach(usual.contains(minutes) ? usual : (usual + [minutes]).sorted(), id: \.self) { Text(fmtMinutes(Double($0))).tag($0) }
        }
    }
}
