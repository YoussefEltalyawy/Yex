import SwiftUI

struct SettingsPage: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.theme) private var theme
    @AppStorage("appearance") private var appearance = "System"
    @AppStorage("palette") private var palette = "Navy & Cream"
    @State private var scanning = false
    @State private var pasting = false
    @State private var pairingJSON = ""
    @State private var relay = ""
    @State private var name = ""
    @State private var confirmUnpair = false
    @State private var confirmResync = false
    var body: some View {
        Page(eyebrow: "Settings", title: "Settings", subtitle: "Sync, appearance and your countdown.") {
            Card {
                HStack(spacing: 12) {
                    Tile(icon: model.paired ? "arrow.triangle.2.circlepath" : "link", color: model.paired ? "mint" : "sky")
                    VStack(alignment: .leading, spacing: 3) {
                        Text("Sync with YEX for Windows").font(.subheadline.weight(.semibold))
                        HStack(spacing: 6) {
                            Circle().fill(statusColor).frame(width: 7, height: 7)
                            Text(model.syncStatus).font(.caption).foregroundStyle(theme.muted).lineLimit(2)
                        }
                    }
                    Spacer()
                    if model.busy { ProgressView() }
                }
                if model.paired {
                    Toggle("Sync", isOn: Binding(get: { model.enabled }, set: { model.toggleSync($0) }))
                    if let last = try? model.db.config("last_ok"), let d = Dates.parseStamp(last) {
                        Text("Last synced \(d.formatted(.relative(presentation: .named)))").font(.caption).foregroundStyle(theme.muted)
                    }
                    GlassGroup {
                        HStack(spacing: 10) {
                            Button("Sync now", systemImage: "arrow.clockwise") { model.requestSync() }.yexButton(prominent: true).disabled(!model.enabled)
                            Button("Re-pair", systemImage: "qrcode.viewfinder") { scanning = true }.yexButton()
                        }
                    }
                } else {
                    Text("On your PC open YEX → Settings → Sync and show the pairing QR code.").font(.caption).foregroundStyle(theme.muted)
                    GlassGroup {
                        HStack(spacing: 10) {
                            Button("Scan QR code", systemImage: "qrcode.viewfinder") { scanning = true }.yexButton(prominent: true)
                            Button("Paste JSON", systemImage: "doc.on.clipboard") { pasting = true }.yexButton()
                        }
                    }
                }
            }
            if model.paired {
                Card {
                    SectionTitle(title: "Relay", icon: "server.rack")
                    TextField("https://your-relay.workers.dev", text: $relay).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                        .padding(10).background(RoundedRectangle(cornerRadius: 12).fill(theme.ink.opacity(0.04)))
                    HStack(spacing: 10) {
                        Button("Test") { model.testRelay(relay) }.yexButton()
                        Button("Save") { _ = model.updateRelay(relay) }.yexButton().disabled(relay == model.relayURL)
                        Spacer()
                    }
                    Divider()
                    Button("Force full re-sync", systemImage: "arrow.triangle.2.circlepath.circle") { confirmResync = true }
                    Button("Unpair this iPhone", systemImage: "link.badge.plus", role: .destructive) { confirmUnpair = true }.foregroundStyle(theme.tint("rose"))
                }
            }
            Card {
                SectionTitle(title: "Appearance", icon: "paintbrush")
                Segments(options: ["System", "Light", "Dark"], selection: $appearance)
                Segments(options: ["Navy & Cream", "Navy Accent", "Classic"], selection: $palette)
                HStack(spacing: 8) {
                    ForEach(["sky", "mint", "butter", "peach", "lilac", "rose", "sand", "teal"], id: \.self) { c in
                        Circle().fill(theme.tint(c)).frame(width: 22, height: 22).accessibilityHidden(true)
                    }
                }
            }
            Card {
                SectionTitle(title: "Thanaweya Amma", icon: "hourglass")
                DateField(title: "School year started", value: Binding(get: { model.stringSetting("thanaweya.start_date", defaultStartDate) },
                                                                       set: { model.setting("thanaweya.start_date", .text($0)) }))
                DateField(title: "Exams end", value: Binding(get: { model.stringSetting("thanaweya.exam_date", defaultExamDate) },
                                                            set: { model.setting("thanaweya.exam_date", .text($0)) }))
            }
            Card {
                SectionTitle(title: "Profile", icon: "person.crop.circle")
                TextField("Your name", text: $name).onSubmit { model.setting("profile.name", .text(name.trimmingCharacters(in: .whitespaces))) }
                    .padding(10).background(RoundedRectangle(cornerRadius: 12).fill(theme.ink.opacity(0.04)))
                Text("YEX \(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "") · end-to-end encrypted sync")
                    .font(.caption2).foregroundStyle(theme.muted)
            }
        }
        .onAppear { relay = model.relayURL; name = model.stringSetting("profile.name", "") }
        .onChange(of: model.relayURL) { _, v in relay = v }
        .sheet(isPresented: $scanning) {
            NavigationStack {
                ZStack(alignment: .bottom) {
                    QRScanner { code in if model.pair(code) { scanning = false } }.ignoresSafeArea()
                    VStack(spacing: 12) {
                        Text("Point at the QR code in YEX on your PC").font(.subheadline.weight(.semibold)).padding(.horizontal, 16).padding(.vertical, 10).yexGlass()
                        Button("Paste pairing JSON instead") { scanning = false; pasting = true }.yexButton()
                    }.padding(.bottom, 40)
                }
                .navigationTitle("Scan to pair").navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { scanning = false } } }
            }
        }
        .sheet(isPresented: $pasting) {
            Sheet(title: "Paste pairing JSON", save: { model.pair(pairingJSON) }) {
                Section {
                    TextField("{\"v\":1,\"url\":…,\"token\":…,\"key\":…}", text: $pairingJSON, axis: .vertical).lineLimit(4...10)
                        .font(.system(.footnote, design: .monospaced)).textInputAutocapitalization(.never).autocorrectionDisabled()
                    Button("Paste from clipboard", systemImage: "doc.on.clipboard") { pairingJSON = UIPasteboard.general.string ?? "" }
                } footer: { Text("Your token and encryption key are stored only in the iOS Keychain.") }
            }
        }
        .confirmationDialog("Unpair this iPhone?", isPresented: $confirmUnpair, titleVisibility: .visible) {
            Button("Unpair", role: .destructive) { model.unpair() }
        } message: { Text("Local data stays on this phone. You can pair again any time.") }
        .confirmationDialog("Force a full re-sync?", isPresented: $confirmResync, titleVisibility: .visible) {
            Button("Re-sync everything") { model.fullSync() }
        } message: { Text("Re-uploads every local row and re-downloads everything from the relay.") }
    }
    private var statusColor: Color {
        if !model.paired || !model.enabled { return theme.tint("sand") }
        if model.busy { return theme.tint("butter") }
        return model.syncStatus == "Up to date" || model.syncStatus == "Paired" ? theme.tint("mint") : theme.tint("rose")
    }
}
