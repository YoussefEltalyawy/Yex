import SwiftUI

private let journalMoods = [("great", "sun.max"), ("good", "cloud.sun"), ("steady", "cloud"), ("tired", "moon.zzz"), ("rough", "cloud.rain")]

struct MorePage: View {
    @Environment(AppModel.self) private var model
    @Environment(\.theme) private var theme
    @AppStorage("appearance") private var appearance = "System"
    var body: some View {
        let today = Dates.day()
        let entries = model.records("journal_entry")
        let todays = entries.first { $0["date"] == today }
        Page(title: "More") {
            NavigationLink(value: Route.journal) {
                HStack(spacing: 14) {
                    Tile(icon: "book.closed", color: "butter", size: 44)
                    VStack(alignment: .leading, spacing: 3) {
                        Text("Journal").font(.headline)
                        if let todays, !todays["title"].isEmpty {
                            RowText(value: todays["title"]).font(.subheadline).foregroundStyle(theme.muted).lineLimit(1)
                        } else {
                            Text(todays == nil ? "Write today's page" : "Today's page started").font(.subheadline).foregroundStyle(theme.muted)
                        }
                    }
                    Spacer()
                    Text("\(entries.count)").font(.system(.title3).weight(.semibold)).monospacedDigit().foregroundStyle(theme.muted)
                    Image(systemName: "chevron.forward").font(.caption.weight(.semibold)).foregroundStyle(theme.muted.opacity(0.6))
                }
                .padding(16).cardSurface()
            }.buttonStyle(.plain)

            SectionHeader(title: "Settings")
            VStack(spacing: 0) {
                row(.sync, "arrow.triangle.2.circlepath", model.paired ? "mint" : "sky", "Sync with PC", model.paired ? model.syncStatus : "Not paired", dot: statusColor)
                Divider().padding(.leading, 62)
                row(.notifications, "bell.badge", "rose", "Notifications", notificationsSummary)
                Divider().padding(.leading, 62)
                row(.appearance, "paintbrush", "lilac", "Appearance", appearance)
                Divider().padding(.leading, 62)
                row(.countdown, "hourglass", "peach", "Countdown", shortDate(model.stringSetting("thanaweya.exam_date", defaultExamDate)))
                Divider().padding(.leading, 62)
                row(.profile, "person.crop.circle", "teal", "Profile", model.stringSetting("profile.name", "Add your name"))
                Divider().padding(.leading, 62)
                row(.archive, "archivebox", "sand", "Archive", "Kept for 30 days")
            }
            .cardSurface()

            Text("YEX \(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "") · end-to-end encrypted sync")
                .font(.caption2).foregroundStyle(theme.muted).frame(maxWidth: .infinity)
        }
    }
    @AppStorage("notify.exams") private var notifyExams = true
    @AppStorage("notify.sessions") private var notifySessions = true
    @AppStorage("notify.reviews") private var notifyReviews = true
    @AppStorage("notify.tasks") private var notifyTasks = true
    private var notificationsSummary: String {
        let n = [notifyExams, notifySessions, notifyReviews, notifyTasks].filter { $0 }.count
        return n == 0 ? "Off" : n == 4 ? "On" : "\(n) of 4"
    }
    private var statusColor: Color? {
        guard model.paired else { return nil }
        if !model.enabled { return theme.tint("sand") }
        if model.busy { return theme.tint("butter") }
        return model.syncStatus == "Up to date" || model.syncStatus == "Paired" ? theme.tint("mint") : theme.tint("rose")
    }
    private func row(_ route: Route, _ icon: String, _ color: String, _ title: String, _ value: String, dot: Color? = nil) -> some View {
        NavigationLink(value: route) {
            HStack(spacing: 12) {
                Tile(icon: icon, color: color, size: 34)
                Text(title).font(.body)
                Spacer(minLength: 8)
                if let dot { Circle().fill(dot).frame(width: 7, height: 7) }
                Text(value).font(.subheadline).foregroundStyle(theme.muted).lineLimit(1)
                Image(systemName: "chevron.forward").font(.caption.weight(.semibold)).foregroundStyle(theme.muted.opacity(0.6))
            }
            .padding(.horizontal, 14).padding(.vertical, 11).contentShape(Rectangle())
        }.buttonStyle(.plain)
    }
}

struct SyncSettings: View {
    @Environment(AppModel.self) private var model
    @Environment(\.theme) private var theme
    @State private var scanning = false
    @State private var pasting = false
    @State private var pairingJSON = ""
    @State private var relay = ""
    @State private var confirmUnpair = false
    @State private var confirmResync = false
    var body: some View {
        SubPage(title: "Sync with PC") {
            Card {
                HStack(spacing: 12) {
                    Tile(icon: model.paired ? "arrow.triangle.2.circlepath" : "link", color: model.paired ? "mint" : "sky")
                    VStack(alignment: .leading, spacing: 3) {
                        Text(model.paired ? "Paired with YEX for Windows" : "Not paired").font(.subheadline.weight(.semibold))
                        if model.paired { Text(model.syncStatus).font(.caption).foregroundStyle(theme.muted).lineLimit(2) }
                    }
                    Spacer()
                    if model.busy { ProgressView() }
                }
                if model.paired {
                    Toggle("Sync", isOn: Binding(get: { model.enabled }, set: { model.toggleSync($0) }))
                    if let last = try? model.db.config("last_ok"), let d = Dates.parseStamp(last) {
                        Text("Last synced \(d.formatted(.relative(presentation: .named)))").font(.caption).foregroundStyle(theme.muted)
                    }
                    HStack(spacing: 10) {
                        Button("Sync now", systemImage: "arrow.clockwise") { model.requestSync() }.yexButton(prominent: true).disabled(!model.enabled)
                        Button("Re-pair", systemImage: "qrcode.viewfinder") { scanning = true }.yexButton()
                    }
                } else {
                    Text("On your PC open YEX → Settings → Sync and show the pairing QR code.").font(.caption).foregroundStyle(theme.muted)
                    HStack(spacing: 10) {
                        Button("Scan QR code", systemImage: "qrcode.viewfinder") { scanning = true }.yexButton(prominent: true)
                        Button("Paste JSON", systemImage: "doc.on.clipboard") { pasting = true }.yexButton()
                    }
                }
            }
            if model.paired {
                Card {
                    Text("Relay").font(.headline)
                    TextField("https://your-relay.workers.dev", text: $relay).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                        .padding(10).background(RoundedRectangle(cornerRadius: 12).fill(theme.ink.opacity(0.04)))
                    HStack(spacing: 10) {
                        Button("Test") { model.testRelay(relay) }.yexButton()
                        Button("Save") { _ = model.updateRelay(relay) }.yexButton().disabled(relay == model.relayURL)
                    }
                }
                Card {
                    Button("Force full re-sync", systemImage: "arrow.triangle.2.circlepath.circle") { confirmResync = true }
                    Divider()
                    Button("Unpair this iPhone", systemImage: "link", role: .destructive) { confirmUnpair = true }.foregroundStyle(theme.tint("rose"))
                }
            }
        }
        .onAppear { relay = model.relayURL }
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
}

struct AppearanceSettings: View {
    @Environment(AppModel.self) private var model
    @Environment(\.theme) private var theme
    @AppStorage("feedback.sounds") private var sounds = true
    @AppStorage("feedback.haptics") private var haptics = true
    @AppStorage("appearance") private var appearance = "System"
    @AppStorage("palette") private var palette = "Navy & Cream"
    var body: some View {
        SubPage(title: "Appearance") {
            Card {
                Toggle("Sound effects", isOn: $sounds).onChange(of: sounds) { _, on in if on { Feedback.play(.tick) } }
                Divider()
                Toggle("Haptics", isOn: $haptics)
                Text("Sounds follow the silent switch.").font(.caption).foregroundStyle(theme.muted)
            }
            Card {
                Text("Theme").font(.headline)
                Segments(options: ["System", "Light", "Dark"], selection: $appearance)
            }
            Card {
                Text("Time format").font(.headline)
                Segments(options: ["AM/PM", "24-hour"], selection: Binding(get: { model.twelveHour ? "AM/PM" : "24-hour" }, set: {
                    model.setting(DayTime.settingKey, .text($0 == "24-hour" ? "24" : "12"))
                    model.scheduleReminders()
                }))
                Text("\(DayTime.span(16 * 60 + 30, 90, twelve: model.twelveHour)). Your PC follows this too.").font(.caption).monospacedDigit().foregroundStyle(theme.muted)
                    .contentTransition(.numericText())
            }
            Card {
                Text("Palette").font(.headline)
                Segments(options: ["Navy & Cream", "Navy Accent", "Classic"], selection: $palette)
                HStack(spacing: 8) {
                    ForEach(["sky", "mint", "butter", "peach", "lilac", "rose", "sand", "teal"], id: \.self) { c in
                        Circle().fill(theme.tint(c)).frame(width: 22, height: 22).accessibilityHidden(true)
                    }
                }
            }
        }
    }
}

struct CountdownSettings: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        SubPage(title: "Countdown") {
            CountdownCard()
            Card {
                DateField(title: "School year started", value: Binding(get: { model.stringSetting("thanaweya.start_date", defaultStartDate) },
                                                                       set: { model.setting("thanaweya.start_date", .text($0)) }))
                Divider()
                DateField(title: "Exams end", value: Binding(get: { model.stringSetting("thanaweya.exam_date", defaultExamDate) },
                                                            set: { model.setting("thanaweya.exam_date", .text($0)) }))
            }
        }
    }
}

struct ProfileSettings: View {
    @Environment(AppModel.self) private var model
    @Environment(\.theme) private var theme
    @State private var name = ""
    var body: some View {
        SubPage(title: "Profile") {
            Card {
                Text("Your name").font(.headline)
                TextField("Name used in greetings", text: $name).submitLabel(.done)
                    .onSubmit(save).textDirection(name)
                    .padding(10).background(RoundedRectangle(cornerRadius: 12).fill(theme.ink.opacity(0.04)))
            }
        }
        .onAppear { name = model.stringSetting("profile.name", "") }
        .onDisappear(perform: save)
    }
    private func save() {
        let n = name.trimmingCharacters(in: .whitespaces)
        if n != model.stringSetting("profile.name", "") { model.setting("profile.name", .text(n)) }
    }
}
