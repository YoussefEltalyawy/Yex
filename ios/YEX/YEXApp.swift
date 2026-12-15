import SwiftUI

@main
struct YEXApp: App {
    @State private var model: AppModel?
    @State private var startupError: String?
    var body: some Scene {
        WindowGroup {
            Group {
                if let model { RootView().environmentObject(model) }
                else if let startupError { ContentUnavailableView("Could not open YEX", systemImage: "externaldrive.badge.exclamationmark", description: Text(startupError)) }
                else { ProgressView("Opening YEX…") }
            }.task {
                guard model == nil, startupError == nil else { return }
                do {
                    let directory = URL.applicationSupportDirectory.appendingPathComponent("YEX", isDirectory: true)
                    model = try AppModel(db: Database(directory: directory))
                } catch { startupError = error.localizedDescription }
            }
        }
    }
}

enum Destination: String, CaseIterable {
    case home, tasks, exams, study, focus, journal, settings
    var icon: String {
        switch self {
        case .home: "house"
        case .tasks: "checkmark.circle"
        case .exams: "calendar"
        case .study: "books.vertical"
        case .focus: "timer"
        case .journal: "book.closed"
        case .settings: "gearshape"
        }
    }
}

struct RootView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.scenePhase) private var phase
    @AppStorage("appearance") private var appearance = "System"
    @AppStorage("palette") private var palette = "Navy & Cream"
    @State private var tab: Destination = .home
    @State private var visited: Set<Destination> = [.home]
    var body: some View {
        ThemeRoot(palette: palette) {
            ZStack {
                ForEach(Destination.allCases, id: \.self) { destination in
                    if visited.contains(destination) {
                        NavigationStack {
                            screen(destination).toolbarTitleDisplayMode(.inline)
                        }
                        .opacity(tab == destination ? 1 : 0)
                        .allowsHitTesting(tab == destination)
                        .accessibilityHidden(tab != destination)
                    }
                }
            }
            .safeAreaInset(edge: .bottom, spacing: 0) { GlassTabBar(selection: $tab) }
        }
        .onChange(of: tab) { _, t in visited.insert(t) }
        .preferredColorScheme(appearance == "Dark" ? .dark : appearance == "Light" ? .light : nil)
        .onChange(of: phase, initial: true) { _, phase in model.scene(phase == .active) }
        .task {
            while !Task.isCancelled {
                do { try await Task.sleep(for: .milliseconds(250)) } catch { break }
                if phase == .active { model.focusTick() }
            }
        }
        .alert("YEX", isPresented: Binding(get: { model.error != nil }, set: { if !$0 { model.error = nil } })) {
            Button("OK") { model.error = nil }
        } message: { Text(model.error ?? "") }
        .onAppear {
            #if DEBUG
            model.seedDemoIfRequested()
            #endif
            let args = ProcessInfo.processInfo.arguments
            if let i = args.firstIndex(of: "-yex-tab"), args.indices.contains(i + 1), let destination = Destination(rawValue: args[i + 1]) {
                tab = destination
                visited.insert(destination)
            }
        }
    }
    @ViewBuilder private func screen(_ d: Destination) -> some View {
        switch d {
        case .home: HomePage(onTab: { if let d = Destination(rawValue: $0) { tab = d } })
        case .tasks: TasksPage()
        case .exams: ExamsPage()
        case .study: StudyPage()
        case .focus: FocusPage()
        case .journal: JournalPage()
        case .settings: SettingsPage()
        }
    }
}

struct GlassTabBar: View {
    @Environment(\.theme) private var theme
    @Binding var selection: Destination
    @Namespace private var pill
    var body: some View {
        GlassGroup {
            HStack(spacing: 0) {
                ForEach(Destination.allCases, id: \.self) { d in
                    let selected = d == selection
                    Button {
                        withAnimation(.spring(response: 0.36, dampingFraction: 0.78)) { selection = d }
                    } label: {
                        VStack(spacing: 3) {
                            Image(systemName: d.icon).symbolVariant(selected ? .fill : .none).font(.system(size: 17, weight: selected ? .semibold : .regular))
                            Text(d.rawValue.capitalized).font(.system(size: 9.5, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.7)
                        }
                        .foregroundStyle(selected ? theme.accent : theme.ink.opacity(0.62))
                        .frame(maxWidth: .infinity).frame(height: 52)
                        .background {
                            if selected {
                                Capsule().fill(theme.accent.opacity(theme.dark ? 0.16 : 0.10))
                                    .matchedGeometryEffect(id: "pill", in: pill)
                            }
                        }
                        .contentShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .sensoryFeedback(.selection, trigger: selected)
                    .accessibilityLabel(d.rawValue.capitalized)
                    .accessibilityAddTraits(selected ? [.isSelected, .isButton] : .isButton)
                }
            }
            .padding(5)
            .yexGlass(interactive: true)
        }
        .padding(.horizontal, 12)
        .padding(.bottom, 2)
    }
}
