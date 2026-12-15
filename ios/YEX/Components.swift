import AVFoundation
import ImageIO
import PhotosUI
import SwiftUI
import UIKit

// MARK: - Attachments

enum Attachments {
    static func save(_ image: UIImage, in directory: URL) throws -> String {
        let maxSide: CGFloat = 1600
        let scale = min(1, maxSide / max(image.size.width, image.size.height))
        let size = CGSize(width: (image.size.width * scale).rounded(), height: (image.size.height * scale).rounded())
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        format.opaque = true
        let resized = UIGraphicsImageRenderer(size: size, format: format).image { _ in image.draw(in: CGRect(origin: .zero, size: size)) }
        guard let data = resized.jpegData(compressionQuality: 0.78) else { throw YEXError.message("Could not encode the photo.") }
        let name = "\(uuid7()).jpg"
        try data.write(to: directory.appendingPathComponent(name), options: .atomic)
        return "attachments/\(name)"
    }
    static func url(_ path: String, in directory: URL) -> URL? {
        let name = path.hasPrefix("attachments/") ? String(path.dropFirst("attachments/".count)) : path
        guard WireCrypto.validName(name) else { return nil }
        return directory.appendingPathComponent(name)
    }
}

/// Camera + photo library buttons that save a resized JPEG and return its markdown path.
struct PhotoAttachButtons: View {
    @Environment(AppModel.self) private var model
    var onAttach: (String) -> Void
    @State private var item: PhotosPickerItem?
    @State private var camera = false
    var body: some View {
        HStack(spacing: 10) {
            if UIImagePickerController.isSourceTypeAvailable(.camera) {
                Button { camera = true } label: { Label("Camera", systemImage: "camera") }
                    .yexButton()
            }
            PhotosPicker(selection: $item, matching: .images) { Label("Photo Library", systemImage: "photo.on.rectangle") }
                .yexButton()
        }
        .onChange(of: item) { _, newItem in
            guard let newItem else { return }
            Task {
                if let data = try? await newItem.loadTransferable(type: Data.self), let image = UIImage(data: data) { attach(image) }
                item = nil
            }
        }
        .fullScreenCover(isPresented: $camera) {
            CameraPicker { image in attach(image) }.ignoresSafeArea()
        }
    }
    private func attach(_ image: UIImage) {
        do { onAttach(try Attachments.save(image, in: model.db.attachments)) }
        catch { model.error = error.localizedDescription }
    }
}

struct CameraPicker: UIViewControllerRepresentable {
    var onImage: (UIImage) -> Void
    @Environment(\.dismiss) private var dismiss
    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = context.coordinator
        return picker
    }
    func updateUIViewController(_ controller: UIImagePickerController, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(self) }
    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let parent: CameraPicker
        init(_ parent: CameraPicker) { self.parent = parent }
        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            if let image = info[.originalImage] as? UIImage { parent.onImage(image) }
            parent.dismiss()
        }
        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { parent.dismiss() }
    }
}

// MARK: - Markdown

struct MarkdownView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.theme) private var theme
    var text: String
    @State private var zoomed: URL?

    enum Block: Hashable {
        case heading(Int, String), bullet(String), numbered(String, String), quote(String), image(String), paragraph(String), rule
        case table([[String]])
    }
    private final class Parsed { let blocks: [Block]; init(_ b: [Block]) { blocks = b } }
    private static let cache = NSCache<NSString, Parsed>()
    static func cachedBlocks(_ text: String) -> [Block] {
        if let hit = cache.object(forKey: text as NSString) { return hit.blocks }
        let parsed = blocks(text)
        cache.setObject(Parsed(parsed), forKey: text as NSString)
        return parsed
    }
    /// GFM table row: `| a | b |` → ["a", "b"]; escaped `\|` stays in the cell.
    static func cells(_ line: String) -> [String] {
        var body = Substring(line)
        if body.hasPrefix("|") { body = body.dropFirst() }
        if body.hasSuffix("|") && !body.hasSuffix("\\|") { body = body.dropLast() }
        var out: [String] = [], cell = "", escaped = false
        for ch in body {
            if escaped { cell.append(ch == "|" ? "|" : "\\\(ch)"); escaped = false }
            else if ch == "\\" { escaped = true }
            else if ch == "|" { out.append(cell.trimmingCharacters(in: .whitespaces)); cell = "" }
            else { cell.append(ch) }
        }
        if escaped { cell.append("\\") }
        out.append(cell.trimmingCharacters(in: .whitespaces))
        return out
    }
    static func isDelimiter(_ line: String) -> Bool {
        let c = cells(line)
        return line.contains("-") && !c.isEmpty && c.allSatisfy { $0.wholeMatch(of: /:?-+:?/) != nil }
    }
    static func blocks(_ text: String) -> [Block] {
        var out: [Block] = []
        var paragraph: [String] = []
        func flush() { if !paragraph.isEmpty { out.append(.paragraph(paragraph.joined(separator: "\n"))); paragraph = [] } }
        let lines = text.components(separatedBy: .newlines).map { $0.trimmingCharacters(in: .whitespaces) }
        var i = 0
        while i < lines.count {
            let line = lines[i]
            i += 1
            if line.contains("|"), i < lines.count, isDelimiter(lines[i]), cells(lines[i]).count == cells(line).count {
                flush()
                let width = cells(line).count
                var rows = [cells(line)]
                i += 1
                while i < lines.count, !lines[i].isEmpty, lines[i].contains("|") {
                    let r = cells(lines[i])
                    rows.append(Array((r + Array(repeating: "", count: width)).prefix(width)))
                    i += 1
                }
                out.append(.table(rows))
                continue
            }
            if line.isEmpty { flush(); continue }
            if let m = line.firstMatch(of: /^!\[[^\]]*\]\(([^)\s]+)\)$/) { flush(); out.append(.image(String(m.1))); continue }
            if let m = line.firstMatch(of: /^(#{1,6})\s+(.+)$/) { flush(); out.append(.heading(m.1.count, String(m.2))); continue }
            if let m = line.firstMatch(of: /^[-*+]\s+(.+)$/) { flush(); out.append(.bullet(String(m.1))); continue }
            if let m = line.firstMatch(of: /^(\d+)[.)]\s+(.+)$/) { flush(); out.append(.numbered(String(m.1), String(m.2))); continue }
            if let m = line.firstMatch(of: /^>\s?(.*)$/) { flush(); out.append(.quote(String(m.1))); continue }
            if line == "---" || line == "***" { flush(); out.append(.rule); continue }
            paragraph.append(line)
        }
        flush()
        return out
    }
    private func inline(_ s: String) -> Text {
        let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
        var attributed = (try? AttributedString(markdown: s, options: options)) ?? AttributedString(s)
        for run in attributed.runs where run.link != nil {
            if let link = run.link, !["https", "http", "mailto"].contains(link.scheme?.lowercased() ?? "") { attributed[run.range].link = nil }
        }
        return Text(attributed)
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(Self.cachedBlocks(text).enumerated()), id: \.offset) { _, block in
                blockView(block)
            }
        }
        .fullScreenCover(item: $zoomed) { url in ZoomImage(url: url) }
    }
    @ViewBuilder private func blockView(_ block: Block) -> some View {
        switch block {
        case .heading(let level, let s):
            inline(s).font(level == 1 ? .title2.weight(.bold) : level == 2 ? .title3.weight(.semibold) : .headline)
                .frame(maxWidth: .infinity, alignment: .leading).textDirection(s)
        case .bullet(let s):
            HStack(alignment: .firstTextBaseline, spacing: 8) { Text("•").foregroundStyle(theme.muted); inline(s) }
                .frame(maxWidth: .infinity, alignment: .leading).textDirection(s)
        case .numbered(let n, let s):
            HStack(alignment: .firstTextBaseline, spacing: 8) { Text("\(n).").monospacedDigit().foregroundStyle(theme.muted); inline(s) }
                .frame(maxWidth: .infinity, alignment: .leading).textDirection(s)
        case .quote(let s):
            HStack(spacing: 10) { Capsule().fill(theme.accent.opacity(0.5)).frame(width: 3); inline(s).italic().foregroundStyle(theme.muted) }
                .frame(maxWidth: .infinity, alignment: .leading).textDirection(s)
        case .image(let path):
            if let url = Attachments.url(path, in: model.db.attachments) {
                AttachmentImage(url: url, version: model.attachmentsVersion).onTapGesture { zoomed = url }
            }
        case .paragraph(let s):
            inline(s).frame(maxWidth: .infinity, alignment: .leading).textDirection(s)
        case .rule: Divider()
        case .table(let rows):
            TableBlock(rows: rows, cell: inline)
        }
    }
}

/// GFM table: bordered grid with a bold header row. Up to 3 columns wrap to the screen width; wider tables scroll sideways.
private struct TableBlock: View {
    @Environment(\.theme) private var theme
    var rows: [[String]]
    var cell: (String) -> Text
    var body: some View {
        let rtl = rows.first?.first.map(isRTL) ?? false
        let fit = (rows.first?.count ?? 0) <= 3
        Group {
            if fit { grid(fit: true) }
            else { ScrollView(.horizontal, showsIndicators: false) { grid(fit: false) } }
        }
        .environment(\.layoutDirection, rtl ? .rightToLeft : .leftToRight)
    }
    private func grid(fit: Bool) -> some View {
        Grid(alignment: .topLeading, horizontalSpacing: 0, verticalSpacing: 0) {
            ForEach(Array(rows.enumerated()), id: \.offset) { r, row in
                if r > 0 { Divider() }
                GridRow {
                    ForEach(Array(row.enumerated()), id: \.offset) { c, text in
                        cell(text)
                            .font(r == 0 ? .subheadline.weight(.semibold) : .subheadline)
                            .frame(minWidth: fit ? 0 : 110, maxWidth: fit ? .infinity : 220, alignment: .leading)
                            .fixedSize(horizontal: false, vertical: true)
                            .padding(.horizontal, 10).padding(.vertical, 8)
                            .frame(maxWidth: fit ? .infinity : nil, maxHeight: .infinity, alignment: .topLeading)
                            .background(r == 0 ? theme.ink.opacity(0.05) : .clear)
                            .overlay(alignment: .leading) { if c > 0 { Rectangle().fill(theme.ink.opacity(0.08)).frame(width: 1) } }
                            .textDirection(text)
                    }
                }
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).stroke(theme.ink.opacity(0.1)))
        .padding(1)
    }
}
extension URL: @retroactive Identifiable { public var id: String { absoluteString } }

/// Downsampled, cached image loading off the main thread.
enum ImageCache {
    private static let cache = NSCache<NSURL, UIImage>()
    static func cached(_ url: URL) -> UIImage? { cache.object(forKey: url as NSURL) }
    static func load(_ url: URL, maxPixel: CGFloat = 1400) async -> UIImage? {
        if let hit = cached(url) { return hit }
        let image = await Task.detached(priority: .userInitiated) { () -> UIImage? in
            guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
            let options: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceShouldCacheImmediately: true,
                                            kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: maxPixel]
            return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary).map { UIImage(cgImage: $0) }
        }.value
        if let image { cache.setObject(image, forKey: url as NSURL) }
        return image
    }
}

struct AttachmentImage: View {
    @Environment(\.theme) private var theme
    var url: URL
    var version = 0
    @State private var image: UIImage?
    @State private var missing = false
    var body: some View {
        Group {
            if let image = image ?? ImageCache.cached(url) {
                Image(uiImage: image).resizable().scaledToFit().clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .frame(maxHeight: 320).accessibilityLabel("Attached photo").accessibilityAddTraits(.isButton)
            } else if missing {
                Label("Photo not synced yet", systemImage: "photo").font(.caption).foregroundStyle(theme.muted)
            } else {
                RoundedRectangle(cornerRadius: 14, style: .continuous).fill(theme.ink.opacity(0.05)).frame(height: 160)
            }
        }
        .task(id: "\(url.path)#\(version)") {
            image = await ImageCache.load(url)
            missing = image == nil
        }
    }
}

struct ZoomImage: View {
    var url: URL
    @Environment(\.dismiss) private var dismiss
    @State private var scale: CGFloat = 1
    @State private var base: CGFloat = 1
    var body: some View {
        ZStack(alignment: .topTrailing) {
            Color.black.ignoresSafeArea()
            if let image = ImageCache.cached(url) ?? UIImage(contentsOfFile: url.path) {
                Image(uiImage: image).resizable().scaledToFit().scaleEffect(scale)
                    .gesture(MagnifyGesture().onChanged { scale = max(1, base * $0.magnification) }.onEnded { _ in base = scale })
                    .onTapGesture(count: 2) { withAnimation(.spring) { scale = scale > 1 ? 1 : 2.5; base = scale } }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            Button { dismiss() } label: { Image(systemName: "xmark").font(.headline).padding(12) }
                .yexButton().padding()
                .accessibilityLabel("Close")
        }
    }
}

/// Markdown text editor with preview toggle and photo attach.
struct MarkdownEditor: View {
    @Binding var text: String
    var placeholder = "Write in Markdown…"
    @State private var preview = false
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Picker("Mode", selection: $preview) {
                Text("Write").tag(false)
                Text("Preview").tag(true)
            }.pickerStyle(.segmented)
            if preview {
                if text.isEmpty { Text("Nothing yet.").foregroundStyle(.secondary) } else { MarkdownView(text: text) }
            } else {
                TextField(placeholder, text: $text, axis: .vertical).lineLimit(6...30).textDirection(text)
            }
            PhotoAttachButtons { path in text += (text.isEmpty || text.hasSuffix("\n") ? "" : "\n") + "![](\(path))\n" }
        }
    }
}

// MARK: - QR scanner

struct QRScanner: UIViewControllerRepresentable {
    var onCode: (String) -> Void
    func makeUIViewController(context: Context) -> ScannerController {
        let c = ScannerController()
        c.onCode = onCode
        return c
    }
    func updateUIViewController(_ controller: ScannerController, context: Context) {}

    final class ScannerController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
        var onCode: ((String) -> Void)?
        private let session = AVCaptureSession()
        private var preview: AVCaptureVideoPreviewLayer?
        private var delivered = false
        override func viewDidLoad() {
            super.viewDidLoad()
            view.backgroundColor = .black
            AVCaptureDevice.requestAccess(for: .video) { granted in
                DispatchQueue.main.async { granted ? self.configure() : self.showMessage("Camera access is off. Enable it in Settings or paste the pairing JSON.") }
            }
        }
        private func configure() {
            guard let device = AVCaptureDevice.default(for: .video), let input = try? AVCaptureDeviceInput(device: device),
                  session.canAddInput(input) else { return showMessage("No camera available. Paste the pairing JSON instead.") }
            session.addInput(input)
            let output = AVCaptureMetadataOutput()
            guard session.canAddOutput(output) else { return }
            session.addOutput(output)
            output.setMetadataObjectsDelegate(self, queue: .main)
            output.metadataObjectTypes = [.qr]
            let layer = AVCaptureVideoPreviewLayer(session: session)
            layer.videoGravity = .resizeAspectFill
            layer.frame = view.bounds
            view.layer.addSublayer(layer)
            preview = layer
            DispatchQueue.global(qos: .userInitiated).async { self.session.startRunning() }
        }
        private func showMessage(_ text: String) {
            let label = UILabel()
            label.text = text
            label.textColor = .white
            label.numberOfLines = 0
            label.textAlignment = .center
            label.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(label)
            NSLayoutConstraint.activate([
                label.centerYAnchor.constraint(equalTo: view.centerYAnchor),
                label.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 32),
                label.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -32)
            ])
        }
        override func viewDidLayoutSubviews() {
            super.viewDidLayoutSubviews()
            preview?.frame = view.bounds
        }
        override func viewWillDisappear(_ animated: Bool) {
            super.viewWillDisappear(animated)
            if session.isRunning { DispatchQueue.global().async { self.session.stopRunning() } }
        }
        func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput objects: [AVMetadataObject], from connection: AVCaptureConnection) {
            guard !delivered, let code = (objects.first as? AVMetadataMachineReadableCodeObject)?.stringValue else { return }
            delivered = true
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            onCode?(code)
        }
    }
}

// MARK: - Shared pickers

struct SubjectPicker: View {
    @Environment(AppModel.self) private var model
    var title = "Subject"
    @Binding var selection: String
    var body: some View {
        Picker(title, selection: $selection) {
            Text("None").tag("")
            ForEach(model.records("subject")) { s in Text(s["name"]).tag(s.id) }
        }
    }
}

extension AppModel {
    func subject(_ id: String) -> Row? { id.isEmpty ? nil : records("subject").first { $0.id == id } }
    func stringSetting(_ key: String, _ fallback: String) -> String {
        let v = settings[key]?.string ?? ""
        return v.isEmpty ? fallback : v
    }
}

func pretty(_ option: String) -> String { option.replacingOccurrences(of: "_", with: " ").capitalized }

private let shortDateFormat = Dates.formatter("EEE, MMM d")
func shortDate(_ day: String) -> String {
    guard let d = Dates.parseDay(day) else { return day }
    return shortDateFormat.string(from: d)
}
func timeAgo(_ stamp: String) -> String {
    guard let d = Dates.parseStamp(stamp) else { return "" }
    let s = Date().timeIntervalSince(d)
    if s < 60 { return "just now" }
    if s < 3600 { return "\(Int(s / 60))m ago" }
    if s < 86400 { return "\(Int(s / 3600))h ago" }
    let days = Int(s / 86400)
    return days < 30 ? "\(days)d ago" : shortDate(Dates.day(d))
}
func relativeDay(_ day: String) -> String {
    guard let d = Dates.parseDay(day) else { return "" }
    let n = Dates.distance(Date(), d)
    switch n {
    case 0: return "Today"
    case 1: return "Tomorrow"
    case -1: return "Yesterday"
    case 2...: return "in \(n) days"
    default: return "\(-n) days ago"
    }
}
func fmtScore(_ v: Double) -> String { v.rounded() == v ? String(Int(v)) : String(format: "%.1f", v) }
