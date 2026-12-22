import CryptoKit
import Foundation
import os
import Security

/// Debug counters for relay traffic: requests per endpoint and full sync cycles.
enum SyncMetrics {
    static let log = Logger(subsystem: "app.yex.companion", category: "sync")
    private static let counts = OSAllocatedUnfairLock(initialState: [String: Int]())
    static func count(_ key: String) {
        let n = counts.withLock { c -> Int in c[key, default: 0] += 1; return c[key]! }
        log.debug("\(key, privacy: .public) #\(n)")
    }
    static func value(_ key: String) -> Int { counts.withLock { $0[key, default: 0] } }
    static func reset() { counts.withLock { $0 = [:] } }
}

enum WireCrypto {
    static let chunkSize = 512 * 1024
    static func key(_ encoded: String) throws -> SymmetricKey {
        guard let data = Data(base64Encoded: encoded), data.count == 32 else { throw YEXError.message("Invalid encryption key.") }
        return SymmetricKey(data: data)
    }
    static func seal(_ data: Data, key: SymmetricKey, aad: String) throws -> Data {
        try Data([1]) + ChaChaPoly.seal(data, using: key, authenticating: Data(aad.utf8)).combined
    }
    static func open(_ data: Data, key: SymmetricKey, aad: String) throws -> Data {
        guard data.count >= 29, data.first == 1 else { throw YEXError.message("Unsupported encrypted payload.") }
        do {
            return try ChaChaPoly.open(.init(combined: Data(data.dropFirst())), using: key, authenticating: Data(aad.utf8))
        } catch { throw YEXError.message("Encrypted data failed authentication. Check your pairing key.") }
    }
    static func sha(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }
    static func sealChunks(_ data: Data, name: String, key: SymmetricKey) throws -> [Data] {
        let chunks = max(1, (data.count + chunkSize - 1) / chunkSize)
        return try (0..<chunks).map { i in
            try seal(Data(data[(i * chunkSize)..<min(data.count, (i + 1) * chunkSize)]), key: key, aad: "att:\(name):\(i)")
        }
    }
    static func openChunks(_ chunks: [Data], name: String, key: SymmetricKey, sha256: String) throws -> Data {
        var data = Data()
        for (i, chunk) in chunks.enumerated() { data.append(try open(chunk, key: key, aad: "att:\(name):\(i)")) }
        guard sha(data) == sha256 else { throw YEXError.message("Attachment checksum mismatch.") }
        return data
    }
    static func validName(_ name: String) -> Bool {
        !name.contains("..") && name.range(of: #"\A[A-Za-z0-9][A-Za-z0-9._-]{0,127}\z"#, options: .regularExpression) != nil
    }
}

struct Envelope: Codable {
    var v = 1
    var entity: String
    var id: String
    var updated_at: String
    var deleted_at: String?
    var data: Record
}
struct WireRow: Codable {
    var entity: String
    var id: String
    var updated_at: String
    var deleted: Bool
    var payload_b64: String

    init(_ e: Envelope, key: SymmetricKey) throws {
        entity = e.entity
        id = e.id
        updated_at = e.updated_at
        deleted = e.deleted_at != nil
        payload_b64 = try WireCrypto.seal(JSONEncoder().encode(e), key: key, aad: "\(e.entity):\(e.id)").base64EncodedString()
    }
    func envelope(key: SymmetricKey) throws -> Envelope {
        guard let bytes = Data(base64Encoded: payload_b64) else { throw YEXError.message("Invalid relay payload.") }
        let e = try JSONDecoder().decode(Envelope.self, from: WireCrypto.open(bytes, key: key, aad: "\(entity):\(id)"))
        guard e.v == 1, e.entity == entity, e.id == id, e.updated_at == updated_at, (e.deleted_at != nil) == deleted else {
            throw YEXError.message("Relay envelope does not match the encrypted row.")
        }
        return e
    }
}
struct SyncRequest: Encodable {
    var device_id: String
    var since_seq: Int
    var limit = 200
    var push: [WireRow]
}
struct SyncResponse: Decodable {
    var pull: [WireRow]
    var next_seq: Int
    var has_more: Bool
    /// Bumped by the relay whenever its attachment list changes; absent on older relays.
    var att_seq: Int?
}

extension Database {
    /// Settings that only make sense on one device (the desktop's live focus channel); never synced.
    static let localOnlySettings: Set<String> = ["focus.state", "focus.command"]
    static func isLocalOnly(_ entity: String, _ id: String) -> Bool { entity == "kv" && localOnlySettings.contains(id) }

    var seenAttachmentSeq: Int? {
        get throws { try config("seen_att_seq").flatMap(Int.init) }
    }
    func setSeenAttachmentSeq(_ value: Int?) throws {
        if let value { try setConfig("seen_att_seq", String(value)) }
        else { try query("DELETE FROM sync_config WHERE key='seen_att_seq'") }
    }
    /// Cheap check (names + sizes, no hashing): is there a local attachment not yet recorded as synced?
    func localAttachmentsPending() throws -> Bool {
        let files = (try? FileManager.default.contentsOfDirectory(at: attachments, includingPropertiesForKeys: [.isRegularFileKey, .fileSizeKey])) ?? []
        let synced = Dictionary(try query("SELECT name,size_bytes FROM sync_attachments_synced").map { ($0.text("name"), $0.int("size_bytes")) },
                                uniquingKeysWith: { a, _ in a })
        for path in files {
            let name = path.lastPathComponent
            guard WireCrypto.validName(name) else { continue }
            let values = try path.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
            guard values.isRegularFile == true else { continue }
            if synced[name] != values.fileSize { return true }
        }
        return false
    }
    /// Only list `/attachments` when the relay's list changed, the relay is too old to say, or we have new local files.
    static func shouldTransferAttachments(attSeq: Int?, seen: Int?, localPending: Bool) -> Bool {
        attSeq == nil || attSeq != seen || localPending
    }
}

extension Database {
    /// An older version of the app drops fields it doesn't know but still moves its cursor past the row.
    /// So when this version knows different fields than the last one that synced, pull everything again.
    func refetchIfSchemaChanged() throws {
        let fields = entities.flatMap { e in e.fields.map { "\(e.name).\($0.name)" } }.joined(separator: ",")
        let current = WireCrypto.sha(Data(fields.utf8))
        guard try config("synced_schema") != current else { return }
        try transaction {
            try setConfig("last_pull_seq", "0")
            try setConfig("synced_schema", current)
        }
    }
    func pushBatch(key: SymmetricKey) throws -> [WireRow] {
        try query("SELECT entity,id FROM sync_dirty ORDER BY updated_at LIMIT 200").compactMap { d in
            let name = d.text("entity"), id = d.text("id")
            let e: Envelope
            if name == "kv", let r = try query("SELECT * FROM kv WHERE key=?", [.text(id)]).first {
                e = Envelope(entity: name, id: id, updated_at: r.text("updated_at"), data: ["value": try Value.parse(r.text("value"))])
            } else if name != "kv", var r = try raw(name, id: id) {
                let time = r.removeValue(forKey: "updated_at")?.string ?? ""
                let deleted = r.removeValue(forKey: "deleted_at")?.string
                r.removeValue(forKey: "id")
                e = Envelope(entity: name, id: id, updated_at: time, deleted_at: deleted, data: r)
            } else {
                try query("DELETE FROM sync_dirty WHERE entity=? AND id=?", [.text(name), .text(id)])
                return nil
            }
            return try WireRow(e, key: key)
        }
    }
    /// Applies a pulled page and returns the entity names (and "kv") it touched.
    @discardableResult func applyPage(_ rows: [WireRow], clearing pushed: [WireRow] = [], cursor: Int, key: SymmetricKey) throws -> Set<String> {
        let envelopes = try rows.map { try $0.envelope(key: key) }
        return try transaction {
            for wire in pushed { try clearDirty(wire.entity, wire.id, wire.updated_at) }
            for e in envelopes { try merge(e) }
            let old = Int(try config("last_pull_seq") ?? "") ?? 0
            try setConfig("last_pull_seq", String(max(old, cursor)))
            return Set(envelopes.map(\.entity))
        }
    }
    private func clearDirty(_ entity: String, _ id: String, _ time: String) throws {
        try query("DELETE FROM sync_dirty WHERE entity=? AND id=? AND updated_at<=?", [.text(entity), .text(id), .text(time)])
    }
    private func merge(_ e: Envelope) throws {
        if Self.isLocalOnly(e.entity, e.id) { return }
        let id = Value.text(e.id), time = Value.text(e.updated_at)
        if e.entity == "kv" {
            let old = try query("SELECT updated_at FROM kv WHERE key=?", [id]).first?.text("updated_at") ?? ""
            guard e.updated_at > old else { return }
            try upsert("kv", key: "key", row: ["key": id, "value": .text(try (e.data["value"] ?? .null).json()), "updated_at": time])
        } else if let def = entities.first(where: { $0.name == e.entity }) {
            let old = try raw(e.entity, id: e.id)?.text("updated_at") ?? ""
            // The same version is applied again: it can fill fields an older app version dropped.
            guard e.updated_at >= old else { return }
            var values: Record = ["id": id, "created_at": .text(e.data.text("created_at", e.updated_at)),
                                  "updated_at": time, "deleted_at": .optional(e.deleted_at)]
            for f in def.fields {
                if let v = e.data[f.name] { values[f.name] = f.kind == "json" && !v.isNull ? .text(try v.json()) : v }
            }
            try upsert(def.table, key: "id", row: values, preserve: ["created_at"])
        } else {
            try query("""
            INSERT INTO sync_unknown(entity,id,updated_at,deleted_at,data_json) VALUES(?,?,?,?,?)
            ON CONFLICT(entity,id) DO UPDATE SET updated_at=excluded.updated_at,deleted_at=excluded.deleted_at,data_json=excluded.data_json
            WHERE excluded.updated_at>sync_unknown.updated_at
            """, [.text(e.entity), id, time, .optional(e.deleted_at), .text(try Value.object(e.data).json())])
        }
        try clearDirty(e.entity, e.id, e.updated_at)
    }
}

struct Pairing: Codable {
    var v: Int
    var url: String
    var token: String
    var key: String
    func validate() throws {
        guard v == 1, !token.isEmpty, !token.contains(where: { $0.isWhitespace }) else { throw YEXError.message("Invalid version or relay token.") }
        _ = try Self.relayURL(url)
        _ = try WireCrypto.key(key)
    }
    static func relayURL(_ s: String) throws -> URL {
        guard let c = URLComponents(string: s.trimmingCharacters(in: .whitespacesAndNewlines)),
              c.scheme == "https", let host = c.host, !host.isEmpty, c.user == nil, c.password == nil,
              c.query == nil, c.fragment == nil, c.path.trimmingCharacters(in: CharacterSet(charactersIn: "/")).isEmpty,
              let url = c.url else { throw YEXError.message("Enter the HTTPS origin of your relay.") }
        return url
    }
}

enum Vault {
    private struct Credentials: Codable { var token: String; var key: String }
    private static let identity: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "app.yex.companion.sync",
        kSecAttrAccount as String: "pairing"
    ]
    static func save(_ pairing: Pairing) throws {
        let data = try JSONEncoder().encode(Credentials(token: pairing.token, key: pairing.key))
        let update = [kSecValueData as String: data]
        var status = SecItemUpdate(identity as CFDictionary, update as CFDictionary)
        if status == errSecItemNotFound {
            var item = identity.merging(update) { _, new in new }
            item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            status = SecItemAdd(item as CFDictionary, nil)
        }
        guard status == errSecSuccess else { throw YEXError.message("Unable to save pairing in Keychain (\(status)).") }
    }
    static func load(url: String) throws -> Pairing? {
        var q = identity
        q[kSecReturnData as String] = true
        var item: CFTypeRef?
        let status = SecItemCopyMatching(q as CFDictionary, &item)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = item as? Data else { throw YEXError.message("Unable to read pairing from Keychain (\(status)).") }
        let creds = try JSONDecoder().decode(Credentials.self, from: data)
        return Pairing(v: 1, url: url, token: creds.token, key: creds.key)
    }
    static func remove() throws {
        let status = SecItemDelete(identity as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw YEXError.message("Unable to remove pairing from Keychain.") }
    }
}

private final class RejectRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}
struct Relay {
    struct File: Codable { var name: String?; var chunks: Int; var size_bytes: Int; var sha256: String }
    struct FileList: Decodable { var files: [File] }
    struct Health: Decodable { var ok: Bool; var version: Int }
    private static let session = URLSession(configuration: .ephemeral, delegate: RejectRedirects(), delegateQueue: nil)
    var base: URL
    var token: String? = nil
    func send(_ path: [String], method: String = "GET", body: Data? = nil, json: Bool = true, device: String? = nil) async throws -> Data {
        let url = path.reduce(base) { $0.appendingPathComponent($1) }
        SyncMetrics.count("\(method) /\(path[0])")
        var req = URLRequest(url: url, timeoutInterval: 20)
        req.httpMethod = method
        req.httpBody = body
        if let token { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let device { req.setValue(device, forHTTPHeaderField: "X-Device-Id") }
        if body != nil { req.setValue(json ? "application/json" : "application/octet-stream", forHTTPHeaderField: "Content-Type") }
        let (data, response) = try await Self.session.data(for: req)
        guard let code = (response as? HTTPURLResponse)?.statusCode, (200..<300).contains(code) else {
            let code = (response as? HTTPURLResponse)?.statusCode ?? 0
            throw YEXError.message(code == 401 ? "Relay rejected the pairing token (401)." : "Relay /\(path[0]) returned HTTP \(code).")
        }
        return data
    }
    func health() async throws {
        let result = try JSONDecoder().decode(Health.self, from: await send(["health"]))
        guard result.ok, result.version == 1 else { throw YEXError.message("Unsupported relay version.") }
    }
    func sync(_ page: SyncRequest) async throws -> SyncResponse {
        try JSONDecoder().decode(SyncResponse.self, from: await send(["sync"], method: "POST", body: JSONEncoder().encode(page)))
    }
    func webSocketURL(device: String) -> URL? {
        guard var c = URLComponents(url: base, resolvingAgainstBaseURL: false) else { return nil }
        switch c.scheme?.lowercased() {
        case "https": c.scheme = "wss"
        case "http": c.scheme = "ws"
        default: return nil
        }
        c.path = "/ws"
        c.queryItems = [URLQueryItem(name: "device_id", value: device)]
        return c.url
    }
    func openSocket(device: String) -> URLSessionWebSocketTask? {
        guard let url = webSocketURL(device: device) else { return nil }
        var req = URLRequest(url: url)
        if let token { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        return Self.session.webSocketTask(with: req)
    }
    static func isWakeMessage(_ message: URLSessionWebSocketTask.Message) -> Bool {
        let data: Data
        switch message {
        case .string(let s): data = Data(s.utf8)
        case .data(let d): data = d
        @unknown default: return false
        }
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return false }
        return (obj["type"] as? String) == "wake"
    }
    func transferAttachments(at directory: URL, key: SymmetricKey, device: String? = nil) async throws -> [File] {
        let files = try JSONDecoder().decode(FileList.self, from: await send(["attachments"])).files
        var remaining = Dictionary(files.compactMap { f in f.name.map { ($0, f) } }, uniquingKeysWith: { a, _ in a })
        let local = try FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: [.isRegularFileKey])
        var synced: [File] = []
        for path in local {
            try Task.checkCancellation()
            let name = path.lastPathComponent
            guard WireCrypto.validName(name), try path.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile == true else { continue }
            let bytes = try Data(contentsOf: path)
            let digest = WireCrypto.sha(bytes)
            let remote = remaining.removeValue(forKey: name)
            if remote?.sha256 == digest {
                if let remote { synced.append(remote) }
                continue
            }
            let chunks = try WireCrypto.sealChunks(bytes, name: name, key: key)
            guard chunks.count <= 1001 else { throw YEXError.message("Attachment exceeds the relay size limit.") }
            for (i, chunk) in chunks.enumerated() {
                _ = try await send(["attachments", name, String(i)], method: "PUT", body: chunk, json: false)
            }
            let meta = File(name: nil, chunks: chunks.count, size_bytes: bytes.count, sha256: digest)
            _ = try await send(["attachments", name, "meta"], method: "PUT", body: JSONEncoder().encode(meta), device: device)
            synced.append(File(name: name, chunks: meta.chunks, size_bytes: meta.size_bytes, sha256: digest))
        }
        for (name, meta) in remaining where WireCrypto.validName(name) {
            try Task.checkCancellation()
            guard (1...1001).contains(meta.chunks), meta.size_bytes >= 0,
                  meta.chunks == max(1, (meta.size_bytes - min(meta.size_bytes, 1)) / WireCrypto.chunkSize + 1) else {
                throw YEXError.message("Invalid attachment manifest.")
            }
            var chunks: [Data] = []
            for i in 0..<meta.chunks { chunks.append(try await send(["attachments", name, String(i)])) }
            let bytes = try WireCrypto.openChunks(chunks, name: name, key: key, sha256: meta.sha256)
            guard bytes.count == meta.size_bytes else { throw YEXError.message("Attachment size mismatch.") }
            try Task.checkCancellation()
            try bytes.write(to: directory.appendingPathComponent(name), options: .atomic)
            synced.append(meta)
        }
        return synced
    }
}

/// One full sync cycle. Runs off the main actor on its own SQLite connection;
/// `onChange` is told which tables a pulled page touched so the UI reloads only those.
func runSync(db: Database, relay: Relay, key: SymmetricKey, device: String,
             onChange: @escaping @Sendable (Set<String>) async -> Void) async throws {
    SyncMetrics.count("cycle")
    try db.refetchIfSchemaChanged()
    var attSeq: Int?
    for _ in 0..<100 {
        try Task.checkCancellation()
        let push = try db.pushBatch(key: key)
        let cursor = Int(try db.config("last_pull_seq") ?? "") ?? 0
        let r = try await relay.sync(SyncRequest(device_id: device, since_seq: cursor, push: push))
        try Task.checkCancellation()
        attSeq = r.att_seq
        let touched = try db.applyPage(r.pull, clearing: push, cursor: r.next_seq, key: key)
        if !touched.isEmpty { await onChange(touched) }
        let dirty = try db.query("SELECT 1 FROM sync_dirty LIMIT 1")
        if !r.has_more && dirty.isEmpty { break }
        if r.has_more && r.next_seq <= cursor { throw YEXError.message("Relay pagination stopped advancing.") }
    }
    guard Database.shouldTransferAttachments(attSeq: attSeq, seen: try db.seenAttachmentSeq, localPending: try db.localAttachmentsPending()) else {
        try db.setConfig("last_ok", Dates.stamp())
        return
    }
    let attached = try await relay.transferAttachments(at: db.attachments, key: key, device: device)
    try Task.checkCancellation()
    try db.transaction {
        for f in attached {
            guard let name = f.name else { continue }
            try db.upsert("sync_attachments_synced", key: "name", row: [
                "name": .text(name), "sha256": .text(f.sha256), "size_bytes": .int(f.size_bytes), "synced_at": .text(Dates.stamp())
            ])
        }
        try db.setConfig("last_ok", Dates.stamp())
        // Only remember the relay's list version once a full pass succeeded.
        try db.setSeenAttachmentSeq(attSeq)
    }
    if !attached.isEmpty { await onChange(["attachments"]) }
}
