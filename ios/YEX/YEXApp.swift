import SwiftUI
import UserNotifications

@main
struct YEXApp: App {
    var body: some Scene {
        WindowGroup { AppContainer() }
    }
}

private struct AppContainer: View {
    @State private var model: AppModel?
    @State private var startupError: String?
    @State private var stage = SplashStage()
    @State private var splash = true
    @State private var leaving = false

    var body: some View {
        ZStack {
            if let model { RootView().environment(model) }
            else if let startupError { ContentUnavailableView("Could not open YEX", systemImage: "externaldrive.badge.exclamationmark", description: Text(startupError)) }
            if splash {
                SplashView(stage: stage, leaving: leaving) { splash = false }
                    .ignoresSafeArea()
                    .allowsHitTesting(!leaving)
                    .zIndex(1)
            }
        }
        .task {
            guard model == nil, startupError == nil else { return }
            async let loading = AppModel.load(directory: URL.applicationSupportDirectory.appendingPathComponent("YEX", isDirectory: true))
            // Building Home is heavy, so it waits until the splash is playing.
            await stage.shown()
            do { model = try await loading } catch { startupError = error.localizedDescription }
            // Fade only when Home has really been drawn underneath, however long that takes.
            await FrameWaiter.wait(3)
            try? await Task.sleep(for: stage.remaining())
            leaving = true
        }
    }
}

enum AppTab: String, CaseIterable {
    case home, plan, study, stats, more
    var title: String { rawValue.capitalized }
    var icon: String {
        switch self {
        case .home: "house"
        case .plan: "checklist"
        case .study: "books.vertical"
        case .stats: "chart.bar.xaxis"
        case .more: "ellipsis.circle"
        }
    }
}

enum Route: Hashable {
    case subject(String)
    case lesson(String, mistakes: Bool)
    case review, journal, timeline, sync, appearance, countdown, profile, notifications, archive
}

/// What a review session covers. Lessons always include every open item; subjects, chapters, multi-deck selections and the global queue are due-only unless `all`.
struct ReviewScope: Identifiable, Hashable {
    enum Source: String, Codable, Hashable { case all, flashcards, mistakes }
    var source: Source = .all
    var subject: String?
    var lesson: String?
    var lessons: [String] = []
    var chapters: [String] = []
    var all = false
    var label: String?
    /// Goes over what is already mastered. Right answers keep it mastered, missed ones go back into review.
    var practice = false
    var id: Self { self }
    var isMulti: Bool { !lessons.isEmpty || !chapters.isEmpty }
    static var due: Self { Self() }
    static func subject(_ id: String, all: Bool = false, source: Source = .all, label: String? = nil) -> Self { Self(source: source, subject: id, all: all, label: label) }
    static func lesson(_ id: String, all: Bool = false, source: Source = .all, label: String? = nil) -> Self { Self(source: source, lesson: id, all: all, label: label) }
    static func practising(lesson: String? = nil, subject: String? = nil, source: Source = .all) -> Self {
        Self(source: source, subject: subject, lesson: lesson, practice: true)
    }
    /// The same deck, holding what that step goes over.
    func step(_ step: StudyStep) -> Self {
        var s = self
        s.all = step == .all
        s.practice = step == .practice
        return s
    }
    static func chapter(_ id: String, all: Bool = false, source: Source = .all, label: String? = nil) -> Self { Self(source: source, chapters: [id], all: all, label: label) }
    static func multi(lessons: [String], chapters: [String], all: Bool = false, source: Source = .all, label: String? = nil) -> Self {
        Self(source: source, lessons: lessons, chapters: chapters, all: all, label: label)
    }
}

@MainActor @Observable
final class Router {
    var tab: AppTab = .home
    var plan = "Tasks"
    /// The day the calendar is on.
    var day = Dates.day()
    var paths: [AppTab: [Route]] = [:]
    var review: ReviewScope?
    func open(_ route: Route, in tab: AppTab) {
        self.tab = tab
        paths[tab] = [route]
    }
    func path(_ tab: AppTab) -> Binding<[Route]> {
        Binding(get: { self.paths[tab] ?? [] }, set: { self.paths[tab] = $0 })
    }
}

struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.scenePhase) private var phase
    @AppStorage("appearance") private var appearance = "System"
    @AppStorage("palette") private var palette = "Navy & Cream"
    @State private var router = Router()
    var body: some View {
        ThemeRoot(palette: palette) {
            TabView(selection: $router.tab) {
                ForEach(AppTab.allCases, id: \.self) { tab in
                    Tab(tab.title, systemImage: tab.icon, value: tab) {
                        NavigationStack(path: router.path(tab)) {
                            screen(tab).navigationDestination(for: Route.self) { RouteView(route: $0) }
                        }
                        .environment(\.tabActive, router.tab == tab)
                    }
                }
            }
            .minimizingTabBar()
            .fullScreenCover(item: $router.review) { ReviewSession(scope: $0) }
        }
        .environment(router)
        #if DEBUG || YEX_DEMO
        .onChange(of: router.tab) { _, t in HitchMonitor.mark("tab \(t.rawValue)") }
        #endif
        .preferredColorScheme(appearance == "Dark" ? .dark : appearance == "Light" ? .light : nil)
        .onChange(of: phase, initial: true) { _, phase in model.scene(phase == .active) }
        .onChange(of: palette) { WidgetBridge.schedule(model) }
        .onOpenURL(perform: open)
        .task {
            UNUserNotificationCenter.current().delegate = Reminders.delegate
            Feedback.prepare()
        }
        .alert("YEX", isPresented: Binding(get: { model.error != nil }, set: { if !$0 { model.error = nil } })) {
            Button("OK") { model.error = nil }
        } message: { Text(model.error ?? "") }
        .onAppear {
            #if DEBUG || YEX_DEMO
            HitchMonitor.shared.startIfRequested()
            DebugDrive.start(router: router)
            model.seedDemoIfRequested()
            debugRoute()
            #endif
        }
    }
    /// Widget deep links: yex://home, yex://tasks, yex://calendar, yex://exams, yex://review, yex://stats.
    private func open(_ url: URL) {
        guard url.scheme == "yex" else { return }
        router.review = nil
        switch url.host() {
        case "tasks", "exams", "calendar":
            router.plan = url.host() == "exams" ? "Exams" : url.host() == "calendar" ? "Calendar" : "Tasks"
            router.paths[.plan] = []
            router.tab = .plan
        case "stats":
            UserDefaults.standard.set("Today", forKey: "stats.range")
            router.paths[.stats] = []
            router.tab = .stats
        case "review":
            router.tab = .home
            if model.dueTotal > 0 { router.review = .due }
        default:
            router.paths[.home] = []
            router.tab = .home
        }
    }
    @ViewBuilder private func screen(_ tab: AppTab) -> some View {
        switch tab {
        case .home: HomePage()
        case .plan: PlanPage()
        case .study: StudyPage()
        case .stats: StatsPage()
        case .more: MorePage()
        }
    }
    #if DEBUG || YEX_DEMO
    /// Screenshot helpers: `-yex-tab <tab>` and `-yex-open <route>`.
    private func debugRoute() {
        let args = ProcessInfo.processInfo.arguments
        func value(_ flag: String) -> String? {
            guard let i = args.firstIndex(of: flag), args.indices.contains(i + 1) else { return nil }
            return args[i + 1]
        }
        if let t = value("-yex-tab"), let tab = AppTab(rawValue: t) { router.tab = tab }
        if value("-yex-plan") == "exams" { router.plan = "Exams" }
        if value("-yex-plan") == "calendar" { router.plan = "Calendar" }
        let lesson = model.records("lesson").first { !$0["notes"].isEmpty } ?? model.records("lesson").first
        switch value("-yex-open") {
        case "subject": if let s = model.records("subject").first { router.open(.subject(s.id), in: .study) }
        case "lesson": if let lesson { router.open(.lesson(lesson.id, mistakes: false), in: .study) }
        case "lesson-ar": if let l = model.records("lesson").first(where: { isRTL($0["name"]) }) { router.open(.lesson(l.id, mistakes: false), in: .study) }
        case "mistakes-ar": if let l = model.records("lesson").first(where: { isRTL($0["name"]) }) { router.open(.lesson(l.id, mistakes: true), in: .study) }
        case "subject-ar": if let s = model.records("subject").first(where: { isRTL($0["name"]) }) { router.open(.subject(s.id), in: .study) }
        case "mistakes": if let lesson { router.open(.lesson(lesson.id, mistakes: true), in: .study) }
        case "review": router.review = .due
        case "review-home": router.open(.review, in: .study)
        case "cards": if let l = model.records("flashcard").first(where: { !$0["lesson_id"].isEmpty })?["lesson_id"] { router.open(.lesson(l, mistakes: false), in: .study) }
        case "journal": router.open(.journal, in: .more)
        case "archive": router.open(.archive, in: .more)
        case "sync": router.open(.sync, in: .more)
        default: break
        }
    }
    #endif
}

struct RouteView: View {
    var route: Route
    var body: some View {
        switch route {
        case .subject(let id): SubjectPage(subjectID: id)
        case .lesson(let id, let mistakes): LessonPage(lessonID: id, startOnMistakes: mistakes)
        case .review: ReviewHome()
        case .journal: JournalPage()
        case .timeline: TimelinePage()
        case .sync: SyncSettings()
        case .appearance: AppearanceSettings()
        case .countdown: CountdownSettings()
        case .profile: ProfileSettings()
        case .notifications: NotificationSettings()
        case .archive: ArchivePage()
        }
    }
}

extension View {
    @ViewBuilder func minimizingTabBar() -> some View {
        if #available(iOS 26, *) { tabBarMinimizeBehavior(.onScrollDown) } else { self }
    }
}
