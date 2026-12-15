import Foundation
import Security

enum YEXError: LocalizedError {
    case message(String)
    var errorDescription: String? {
        if case .message(let text) = self { return text }
        return nil
    }
}

enum Value: Codable, Equatable {
    case null, bool(Bool), int(Int), real(Double), text(String), array([Value]), object([String: Value])

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let x = try? c.decode(Bool.self) { self = .bool(x) }
        else if let x = try? c.decode(Int.self) { self = .int(x) }
        else if let x = try? c.decode(Double.self) { self = .real(x) }
        else if let x = try? c.decode(String.self) { self = .text(x) }
        else if let x = try? c.decode([Value].self) { self = .array(x) }
        else { self = .object(try c.decode([String: Value].self)) }
    }
    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .null: try c.encodeNil()
        case .bool(let x): try c.encode(x)
        case .int(let x): try c.encode(x)
        case .real(let x): try c.encode(x)
        case .text(let x): try c.encode(x)
        case .array(let x): try c.encode(x)
        case .object(let x): try c.encode(x)
        }
    }
    var string: String? { if case .text(let x) = self { return x }; return nil }
    var bool: Bool? { if case .bool(let x) = self { return x }; return nil }
    var int: Int? { if case .int(let x) = self { return x }; return nil }
    var number: Double? {
        switch self { case .int(let x): return Double(x); case .real(let x): return x; default: return nil }
    }
    var array: [Value] { if case .array(let x) = self { return x }; return [] }
    var object: Record { if case .object(let x) = self { return x }; return [:] }
    var isNull: Bool { self == .null }
    static func optional(_ x: String?) -> Self { x.map(Self.text) ?? .null }
    func json() throws -> String { String(decoding: try JSONEncoder().encode(self), as: UTF8.self) }
    static func parse(_ s: String) throws -> Self { try JSONDecoder().decode(Self.self, from: Data(s.utf8)) }
}
typealias Record = [String: Value]

typealias RecordValue = Value
extension Dictionary where Key == String, Value == RecordValue {
    func text(_ k: String, _ fallback: String = "") -> String { self[k]?.string ?? fallback }
    func flag(_ k: String) -> Bool { self[k]?.bool ?? false }
    func int(_ k: String) -> Int { self[k]?.int ?? 0 }
    func values(_ k: String) -> [Value] { self[k]?.array ?? [] }
}
struct Row: Identifiable, Equatable {
    var data: Record
    var id: String { data.text("id") }
    subscript(_ key: String) -> String { data.text(key) }
}

enum Dates {
    static var calendar: Calendar {
        var value = Calendar(identifier: .gregorian)
        value.firstWeekday = 7
        return value
    }
    private static func formatter(_ format: String, _ zone: TimeZone) -> DateFormatter {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.calendar = Calendar(identifier: .gregorian)
        f.timeZone = zone
        f.dateFormat = format
        return f
    }
    static func day(_ date: Date = Date()) -> String { formatter("yyyy-MM-dd", .current).string(from: date) }
    static func parseDay(_ text: String) -> Date? { formatter("yyyy-MM-dd", .current).date(from: String(text.prefix(10))) }
    static func stamp(_ date: Date = Date()) -> String { formatter("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", .gmt).string(from: date) }
    static func parseStamp(_ text: String) -> Date? {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = f.date(from: text) { return d }
        f.formatOptions = [.withInternetDateTime]
        return f.date(from: text)
    }
    static func add(_ count: Int, to date: Date = Date()) -> Date { calendar.date(byAdding: .day, value: count, to: date) ?? date }
    static func distance(_ a: Date, _ b: Date) -> Int {
        calendar.dateComponents([.day], from: calendar.startOfDay(for: a), to: calendar.startOfDay(for: b)).day ?? 0
    }
    static func activityDay(_ stamp: String) -> String { parseStamp(stamp).map { day($0) } ?? "" }
}

func uuid7() -> String {
    var bytes = (0..<16).map { _ in UInt8.random(in: 0...255) }
    let ms = UInt64(Date().timeIntervalSince1970 * 1000)
    for i in 0..<6 { bytes[i] = UInt8(truncatingIfNeeded: ms >> ((5 - i) * 8)) }
    bytes[6] = (bytes[6] & 0x0f) | 0x70
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    let hex = bytes.map { String(format: "%02x", $0) }
    return [hex[0..<4], hex[4..<6], hex[6..<8], hex[8..<10], hex[10..<16]].map { $0.joined() }.joined(separator: "-")
}

struct Entity: Decodable {
    struct Field: Decodable {
        var name: String
        var kind: String
        var required: Bool
        var refs: String?
        var cascade: Bool?
        var options: [String]?
        var defaultJSON: String?
        enum CodingKeys: String, CodingKey {
            case name, kind, required, refs, cascade, options
            case defaultJSON = "default"
        }
        var sqlType: String {
            switch kind { case "int", "bool": return "INTEGER"; case "real": return "REAL"; default: return "TEXT" }
        }
        var declaration: String {
            guard let raw = defaultJSON, let v = try? Value.parse(raw) else { return "\"\(name)\" \(sqlType)" }
            let literal: String
            switch v {
            case .bool(let b): literal = b ? "1" : "0"
            case .int, .real: literal = raw
            default: literal = "'" + (v.string ?? raw).replacingOccurrences(of: "'", with: "''") + "'"
            }
            return "\"\(name)\" \(sqlType) DEFAULT \(literal)"
        }
    }
    struct Inherit: Decodable { var target: String; var via: String; var source: String }
    var name: String
    var table: String
    var default_order: String
    var fields: [Field]
    var inherit: [Inherit]? 
    var orderSQL: String {
        default_order.components(separatedBy: ", ").map {
            $0.hasPrefix("-") ? "\"\($0.dropFirst())\" DESC" : "\"\($0)\""
        }.joined(separator: ", ")
    }
}
