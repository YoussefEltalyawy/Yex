import { ArchiveIcon, BrainIcon, CalendarDotsIcon, ChartBarIcon, CompassIcon, ExamIcon, FeatherIcon, HouseIcon, ListChecksIcon, MedalIcon, TimerIcon } from "@phosphor-icons/react";
import { ahead } from "@/lib/ahead";
import type { Command, ModuleDef, NavItem } from "./types";
import { navigate, useApp } from "@/lib/store";
import { timer } from "./focus/timer";

const home: ModuleDef = {
  id: "home",
  pages: { home: ahead(() => import("./home/HomePage")) },
  nav: [{ label: "Home", icon: HouseIcon, route: "home", tint: "sky", order: 0, shortcut: "Ctrl+1" }],
};

const focus: ModuleDef = {
  id: "focus",
  pages: { focus: ahead(() => import("./focus/FocusPage")) },
  nav: [{ label: "Focus", icon: TimerIcon, route: "focus", tint: "rose", order: 1, shortcut: "Ctrl+2" }],
  commands: [
    { id: "focus.toggle", label: "Start / pause focus timer", group: "Focus", icon: TimerIcon, hint: "Ctrl+Shift+Space", run: () => timer.toggle() },
    { id: "focus.finish", label: "Finish focus session & log time", group: "Focus", icon: TimerIcon, run: () => timer.finish() },
  ],
};

const tasks: ModuleDef = {
  id: "tasks",
  pages: { tasks: ahead(() => import("./tasks/TasksPage")) },
  nav: [{ label: "Tasks", icon: ListChecksIcon, route: "tasks", tint: "peach", order: 2, shortcut: "Ctrl+3" }],
  commands: [{ id: "tasks.new", label: "New task", group: "Create", icon: ListChecksIcon, hint: "Ctrl+N", run: () => navigate("tasks", { new: "1" }) }],
};

const calendar: ModuleDef = {
  id: "calendar",
  pages: { calendar: ahead(() => import("./calendar/CalendarPage")) },
  nav: [{ label: "Calendar", icon: CalendarDotsIcon, route: "calendar", tint: "sky", order: 3, shortcut: "Ctrl+4" }],
  commands: [{ id: "calendar.new", label: "New session or event", group: "Create", icon: CalendarDotsIcon, keywords: "calendar class lesson lecture schedule", run: () => navigate("calendar", { new: String(Date.now()) }) }],
};

const exams: ModuleDef = {
  id: "exams",
  pages: { exams: ahead(() => import("./exams/ExamsPage")) },
  nav: [{ label: "Exams", icon: ExamIcon, route: "exams", tint: "lilac", order: 4, shortcut: "Ctrl+5" }],
  commands: [{ id: "exams.new", label: "New quiz / trial", group: "Create", icon: ExamIcon, run: () => navigate("exams", { new: "1" }) }],
};

const study: ModuleDef = {
  id: "study",
  pages: {
    subject: ahead(() => import("./study/SubjectPage")),
    lesson: ahead(() => import("./study/LessonPage")),
    review: ahead(() => import("./study/ReviewPage")),
  },
  nav: [{ label: "Review", icon: BrainIcon, route: "review", tint: "mint", order: 5, shortcut: "Ctrl+6" }],
  commands: [
    { id: "study.log", label: "Log a mistake", group: "Create", icon: BrainIcon, hint: "Ctrl+Shift+M", keywords: "wrong question error", run: () => useApp.setState({ mistakeDialog: { lessonId: useApp.getState().route.name === "lesson" ? useApp.getState().route.params.id : undefined } }) },
    { id: "study.review", label: "Review due mistakes", group: "Study", icon: BrainIcon, run: () => navigate("review", { source: "mistakes" }) },
    { id: "study.review-home", label: "Open review home", group: "Study", icon: BrainIcon, run: () => navigate("review") },
  ],
};

const analytics: ModuleDef = {
  id: "analytics",
  pages: { analytics: ahead(() => import("./analytics/AnalyticsPage")) },
  nav: [{ label: "Analytics", icon: ChartBarIcon, route: "analytics", tint: "teal", order: 6, shortcut: "Ctrl+7" }],
};

const vision: ModuleDef = {
  id: "vision",
  pages: { vision: ahead(() => import("./vision/VisionPage")) },
  nav: [{ label: "Vision", icon: CompassIcon, route: "vision", tint: "butter", order: 7, shortcut: "Ctrl+8" }],
  commands: [
    { id: "vision.goal", label: "New life goal", group: "Create", icon: CompassIcon, keywords: "vision pillar goal target habit", run: () => navigate("vision", { new: "goal" }) },
    { id: "vision.win", label: "Log an accomplishment / win", group: "Create", icon: MedalIcon, keywords: "achievement win milestone trophy", run: () => navigate("vision", { view: "wins", new: "win" }) },
  ],
};

const journal: ModuleDef = {
  id: "journal",
  pages: { journal: ahead(() => import("./journal/JournalPage")) },
  nav: [{ label: "Journal", icon: FeatherIcon, route: "journal", tint: "rose", order: 8, shortcut: "Ctrl+9" }],
  commands: [
    { id: "journal.today", label: "Open today's journal", group: "Create", icon: FeatherIcon, hint: "Ctrl+J", keywords: "diary daily note reflection journey", run: () => navigate("journal") },
    { id: "journal.timeline", label: "Browse journal timeline", group: "Navigate", icon: FeatherIcon, keywords: "diary history past entries", run: () => navigate("journal", { view: "timeline" }) },
  ],
};

const archive: ModuleDef = {
  id: "archive",
  pages: { archive: ahead(() => import("./archive/ArchivePage")) },
  commands: [{ id: "archive.open", label: "Go to Archive", group: "Navigate", icon: ArchiveIcon, keywords: "deleted trash bin restore recover undo", run: () => navigate("archive") }],
};

const settings: ModuleDef = {
  id: "settings",
  pages: { settings: ahead(() => import("./settings/SettingsPage")) },
  commands: [
    { id: "settings.open", label: "Open settings", group: "App", run: () => navigate("settings") },
    { id: "settings.agents", label: "Connect an AI agent (MCP)", group: "App", keywords: "mcp claude cursor api", run: () => navigate("settings", { section: "agents" }) },
    {
      id: "theme.toggle",
      label: "Toggle light / dark theme",
      group: "App",
      run: () => useApp.getState().setTheme(useApp.getState().dark ? "light" : "dark"),
    },
    {
      id: "palette.yex",
      label: "Color palette: YEX Navy & Cream",
      group: "App",
      keywords: "navy cream yellow icon theme palette colors",
      run: () => useApp.getState().setColorPalette("yex"),
    },
    {
      id: "palette.navy-accent",
      label: "Color palette: Navy Accent",
      group: "App",
      keywords: "navy cream accent palette colors",
      run: () => useApp.getState().setColorPalette("navy-accent"),
    },
    {
      id: "palette.classic",
      label: "Color palette: Classic",
      group: "App",
      keywords: "classic default palette colors",
      run: () => useApp.getState().setColorPalette("classic"),
    },
    {
      id: "window.acrylic",
      label: "Window style: Acrylic glass",
      group: "App",
      keywords: "acrylic blur glass transparent frosted appearance",
      run: () => useApp.getState().setMaterial("acrylic"),
    },
    {
      id: "window.mica",
      label: "Window style: Mica",
      group: "App",
      keywords: "mica material appearance",
      run: () => useApp.getState().setMaterial("mica"),
    },
    {
      id: "window.solid",
      label: "Window style: Solid",
      group: "App",
      keywords: "solid opaque appearance",
      run: () => useApp.getState().setMaterial("solid"),
    },
  ],
};

/** Order here = order in the app. Add new modules (gym, library, …) to this list. */
export const modules: ModuleDef[] = [home, focus, tasks, calendar, exams, study, analytics, vision, journal, archive, settings];

export const pages = Object.assign({}, ...modules.map((m) => m.pages)) as ModuleDef["pages"];
export const navItems: NavItem[] = modules.flatMap((m) => m.nav ?? []).sort((a, b) => a.order - b.order);
export const commands: Command[] = [
  ...navItems.map((n) => ({ id: `nav.${n.route}`, label: `Go to ${n.label}`, group: "Navigate", icon: n.icon, hint: n.shortcut, run: () => navigate(n.route) })),
  ...modules.flatMap((m) => m.commands ?? []),
];
