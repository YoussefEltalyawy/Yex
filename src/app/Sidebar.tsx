import { CaretRightIcon, GearSixIcon, MoonIcon, NoteIcon, PencilSimpleIcon, PlusIcon, SunIcon, TrashIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { fmtClock } from "@/lib/dates";
import { type LessonOutline, useArchived, useLessonOutline, useList, useOverview, useRemove } from "@/lib/query";
import { navigate, useApp } from "@/lib/store";
import type { Chapter, Subject } from "@/lib/types";
import { cn, groupBy } from "@/lib/utils";
import { useTimerView } from "@/modules/focus/hooks";
import { PHASE_LABEL, timer } from "@/modules/focus/timer";
import { navItems } from "@/modules/registry";
import { SubjectDialog } from "@/modules/study/SubjectDialog";
import { Icon, IconButton, type IconType } from "@/ui/core";
import { subjectIcon } from "@/ui/icons";
import { Collapse } from "@/ui/Motion";
import { Menu, useContextMenu } from "@/ui/overlay";
import { PlayIcon, PauseIcon } from "@/ui/transport";
import { NavHighlight } from "./NavHighlight";

function NavRow({ active, icon, label, badge, onClick, collapsed, shortcut, tabRoute, landed }: { active: boolean; icon: IconType; label: string; badge?: number | null; onClick: () => void; collapsed: boolean; shortcut?: string; tint?: string; tabRoute?: string; landed?: number }) {
  // With tabs on: Ctrl+click opens in a new tab, middle-click opens in a background tab.
  const inTab = (background: boolean) => {
    const app = useApp.getState();
    if (!app.tabsEnabled || !tabRoute) return false;
    app.openTab({ name: tabRoute, params: {} }, { background });
    return true;
  };
  return (
    <button
      data-nav-active={active || undefined}
      onClick={(e) => ((e.ctrlKey || e.metaKey) && inTab(false)) || onClick()}
      onAuxClick={(e) => e.button === 1 && inTab(true)}
      title={collapsed ? label : shortcut ? `${label} (${shortcut})` : undefined}
      className={cn(
        "group flex h-8 w-full items-center gap-2.5 rounded-lg px-2 text-base transition-colors duration-150",
        active ? "text-fg" : "text-fg/85 hover:bg-hover hover:text-fg",
        collapsed && "justify-center px-0",
      )}
    >
      <span key={landed} className={cn("grid w-[18px] shrink-0 place-items-center", active ? "text-fg/85" : "text-fg-2", !!landed && "archive-landed")}>
        <Icon icon={icon} size={17} weight={active ? "fill" : "regular"} />
      </span>
      {!collapsed && <span className="flex-1 truncate text-left">{label}</span>}
      {!collapsed && !!badge && <span className="min-w-5 rounded-md px-1 text-center text-xs font-medium text-fg-3 tabular">{badge}</span>}
    </button>
  );
}

type R = { name: string; params: Record<string, string> };

function LessonNode({ lesson: l, route }: { lesson: LessonOutline; route: R }) {
  const ctx = useContextMenu();
  const remove = useRemove("lesson", "Lesson");
  const on = route.name === "lesson" && route.params.id === l.id;
  return (
    <>
      <button
        data-nav-active={on || undefined}
        onClick={() => navigate("lesson", { id: l.id })}
        onContextMenu={ctx.onContextMenu}
        className={cn("flex h-7 w-full items-center gap-2 rounded-md pl-5 pr-2 text-left text-sm transition-colors", on ? "text-fg" : "text-fg-2 hover:bg-hover hover:text-fg")}
      >
        <span className={cn("size-1.5 shrink-0 rounded-full", l.status === "done" ? "bg-[var(--mint-fg)]" : l.status === "revised" ? "bg-[var(--sky-fg)]" : l.status === "in_progress" ? "bg-[var(--butter-fg)]" : "bg-fg-4")} />
        <span className="truncate" dir="auto">
          {l.name}
        </span>
      </button>
      <Menu
        open={ctx.open}
        onClose={ctx.close}
        anchor={ctx.anchor}
        point={ctx.point}
        items={[
          { label: "Open notes", icon: NoteIcon, onSelect: () => navigate("lesson", { id: l.id }) },
          { label: "Open mistakes", icon: WarningCircleIcon, onSelect: () => navigate("lesson", { id: l.id, tab: "mistakes" }) },
          { label: "Log a mistake…", icon: PlusIcon, onSelect: () => useApp.setState({ mistakeDialog: { lessonId: l.id } }) },
          { separator: true, label: "" },
          { label: "Delete lesson", icon: TrashIcon, danger: true, onSelect: () => remove.mutate(l.id) },
        ]}
      />
    </>
  );
}

function ChapterNode({ chapter: c, lessons, route }: { chapter: Chapter; lessons: LessonOutline[]; route: R }) {
  const open = useApp((s) => !!s.expanded[c.id]);
  const toggle = useApp((s) => s.toggleExpanded);
  const ctx = useContextMenu();
  const remove = useRemove("chapter", "Chapter");
  return (
    <div>
      <div className="group flex h-7 items-center rounded-md hover:bg-hover" onContextMenu={ctx.onContextMenu}>
        <button onClick={() => toggle(c.id)} className="grid h-7 w-5 shrink-0 place-items-center text-fg-4 hover:text-fg-2">
          <Icon icon={CaretRightIcon} size={11} className={cn("transition-transform duration-150", open && "rotate-90")} />
        </button>
        <button onClick={() => navigate("subject", { id: c.subject_id, chapter: c.id })} className="min-w-0 flex-1 truncate text-left text-sm text-fg-2 group-hover:text-fg" dir="auto">
          {c.name}
        </button>
      </div>
      <Collapse open={open}>
        {lessons.map((l) => (
          <LessonNode key={l.id} lesson={l} route={route} />
        ))}
        {lessons.length === 0 && <div className="py-1 pl-5 text-xs text-fg-4">No lessons</div>}
      </Collapse>
      <Menu
        open={ctx.open}
        onClose={ctx.close}
        anchor={ctx.anchor}
        point={ctx.point}
        items={[
          { label: "Open chapter", icon: CaretRightIcon, onSelect: () => navigate("subject", { id: c.subject_id, chapter: c.id }) },
          { separator: true, label: "" },
          { label: "Delete chapter", icon: TrashIcon, danger: true, onSelect: () => remove.mutate(c.id) },
        ]}
      />
    </div>
  );
}

function SubjectTree({ subject, chapters, lessons, route }: { subject: Subject; chapters: Chapter[]; lessons: Record<string, LessonOutline[]>; route: { name: string; params: Record<string, string> } }) {
  const open = useApp((s) => !!s.expanded[subject.id]);
  const toggle = useApp((s) => s.toggleExpanded);
  const ctx = useContextMenu();
  const [editing, setEditing] = useState(false);
  const remove = useRemove("subject", "Subject");
  const active = route.name === "subject" && route.params.id === subject.id;

  return (
    <div>
      <div
        data-nav-active={active || undefined}
        onContextMenu={ctx.onContextMenu}
        className={cn("group flex h-8 items-center rounded-lg pr-1 transition-colors", !active && "hover:bg-hover")}
      >
        <button onClick={() => toggle(subject.id)} className="grid h-8 w-6 shrink-0 place-items-center text-fg-4 hover:text-fg-2" aria-label={open ? "Collapse" : "Expand"}>
          <Icon icon={CaretRightIcon} size={12} className={cn("transition-transform duration-150", open && "rotate-90")} />
        </button>
        <button onClick={() => navigate("subject", { id: subject.id })} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <Icon icon={subjectIcon(subject.icon)} size={17} strokeWidth={1.7} className={cn("tint-text", `tint-${subject.color}`)} />
          <span className={cn("truncate text-base", active ? "font-medium text-fg" : "text-fg-2 group-hover:text-fg")} dir="auto">
            {subject.name}
          </span>
        </button>
      </div>
      <Collapse open={open}>
        <div className="relative ml-[17px] border-l border-stroke pl-1.5">
          {chapters.length === 0 && <div className="px-2 py-1 text-xs text-fg-4">No chapters yet</div>}
          {chapters.map((c) => (
            <ChapterNode key={c.id} chapter={c} lessons={lessons[c.id] ?? []} route={route} />
          ))}
        </div>
      </Collapse>
      <Menu
        open={ctx.open}
        onClose={ctx.close}
        anchor={ctx.anchor}
        point={ctx.point}
        items={[
          { label: "Open", icon: CaretRightIcon, onSelect: () => navigate("subject", { id: subject.id }) },
          { label: "Edit subject…", icon: PencilSimpleIcon, onSelect: () => setEditing(true) },
          { separator: true, label: "" },
          { label: "Delete", icon: TrashIcon, danger: true, onSelect: () => remove.mutate(subject.id) },
        ]}
      />
      <SubjectDialog open={editing} onClose={() => setEditing(false)} subject={subject} />
    </div>
  );
}

function MiniTimer({ collapsed }: { collapsed: boolean }) {
  const idle = useTimerView().status === "idle";
  const route = useApp((s) => s.route.name);
  return (
    <Collapse open={!idle && route !== "focus"}>
      <MiniTimerCard collapsed={collapsed} />
    </Collapse>
  );
}

function MiniTimerCard({ collapsed }: { collapsed: boolean }) {
  const t = useTimerView();
  if (collapsed)
    return (
      <button onClick={() => navigate("focus")} title={`${PHASE_LABEL[t.phase]} · ${fmtClock(t.mode === "stopwatch" ? t.elapsed : t.remaining)}`} className="mx-auto mb-2 grid size-10 place-items-center rounded-xl bg-surface text-2xs font-semibold tabular shadow-card">
        {Math.ceil((t.mode === "stopwatch" ? t.elapsed : t.remaining) / 60)}m
      </button>
    );
  return (
    <div className="mx-2 mb-2 flex items-center gap-2 rounded-xl bg-surface p-1.5 pl-3 shadow-card">
      <button className="min-w-0 flex-1 text-left" onClick={() => navigate("focus")}>
        <div className="text-2xs font-medium uppercase tracking-wide text-fg-3">{PHASE_LABEL[t.phase]}</div>
        <div className="font-display font-semibold text-lg leading-tight tabular">{fmtClock(t.mode === "stopwatch" ? t.elapsed : t.remaining)}</div>
      </button>
      <IconButton icon={t.status === "running" ? PauseIcon : PlayIcon} label={t.status === "running" ? "Pause" : "Resume"} size="md" variant="subtle" onClick={timer.toggle} />
    </div>
  );
}

export function Sidebar() {
  const route = useApp((s) => s.route);
  const collapsed = useApp((s) => s.sidebarCollapsed);
  const dark = useApp((s) => s.dark);
  const archived = useArchived((s) => s.n);
  const { data: subjects = [] } = useList("subject", { filter: { archived: false } });
  const { data: chapters = [] } = useList("chapter");
  const { data: lessons = [] } = useLessonOutline();
  const { data: ov } = useOverview();
  const [adding, setAdding] = useState(false);

  const chaptersBySubject = useMemo(() => groupBy(chapters, (c) => c.subject_id), [chapters]);
  const lessonsByChapter = useMemo(() => groupBy(lessons, (l) => l.chapter_id), [lessons]);
  const badges: Record<string, number | null> = {
    tasks: ov ? ov.tasks_today.filter((t) => !t.done).length + ov.overdue_tasks.length : null,
    exams: ov ? ov.upcoming_exams.filter((e) => e.date <= new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10)).length : null,
    review: ov ? ov.mistakes_due_count + ov.flashcards_due_count : null,
  };

  return (
    // The closed width is also SIDEBAR_CLOSED in focus/scenes.tsx.
    <aside className={cn("relative isolate flex h-full shrink-0 flex-col transition-[width] duration-200 ease-out", collapsed ? "w-[60px]" : "w-[248px]")}>
      <NavHighlight />
      <div className={cn("flex h-10 shrink-0 items-center gap-2.5 px-4", collapsed && "justify-center px-0")}>
        <img src="/yex-icon.png" alt="" className="pointer-events-none size-[22px] rounded-[6px]" draggable={false} />
        {!collapsed && <span className="text-[14px] font-semibold tracking-[-0.01em]">YEX</span>}
      </div>
      <div className="space-y-px px-2 pb-3">
        <NavRow active={false} icon={PlusIcon} label="New task" collapsed={collapsed} shortcut="Ctrl+N" onClick={() => navigate("tasks", { new: String(Date.now()) })} />
        <NavRow active={false} icon={WarningCircleIcon} label="Log a mistake" collapsed={collapsed} shortcut="Ctrl+Shift+M" onClick={() => useApp.setState({ mistakeDialog: { lessonId: route.name === "lesson" ? route.params.id : undefined } })} />
      </div>

      <nav className="space-y-px px-2">
        {navItems.map((n) => (
          <NavRow
            key={n.route}
            active={route.name === n.route}
            icon={n.icon}
            tint={n.tint}
            label={n.label}
            badge={badges[n.route]}
            collapsed={collapsed}
            shortcut={n.shortcut}
            tabRoute={n.route}
            onClick={() => navigate(n.route)}
          />
        ))}
      </nav>

      <div data-nav-part className="mt-4 min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        <div data-nav-part>
        {!collapsed ? (
          <>
            <div className="group flex h-7 items-center justify-between pl-2 pr-1">
              <span className="text-xs font-semibold tracking-[0.01em] text-fg">Subjects</span>
              <IconButton icon={PlusIcon} label="New subject" size="xs" className="opacity-0 group-hover:opacity-100" onClick={() => setAdding(true)} />
            </div>
            {subjects.length === 0 && (
              <button onClick={() => setAdding(true)} className="mt-1 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm text-fg-3 shadow-[inset_0_0_0_1px_var(--color-stroke)] hover:bg-hover hover:text-fg-2">
                <Icon icon={PlusIcon} size={14} /> Add your first subject
              </button>
            )}
            <div className="space-y-px">
              {subjects.map((s) => (
                <SubjectTree key={s.id} subject={s} chapters={chaptersBySubject[s.id] ?? []} lessons={lessonsByChapter} route={route} />
              ))}
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center gap-1">
            {subjects.map((s) => (
              <button
                key={s.id}
                title={s.name}
                onClick={() => navigate("subject", { id: s.id })}
                className={cn("grid size-8 place-items-center rounded-lg text-[14px] tint-bg transition-transform hover:scale-105", `tint-${s.color}`, route.params.id === s.id && "ring-2 ring-stroke-strong")}
              >
                <Icon icon={subjectIcon(s.icon)} size={17} />
              </button>
            ))}
          </div>
        )}
        </div>
      </div>

      <MiniTimer collapsed={collapsed} />
      <div className={cn("flex shrink-0 items-center gap-1 px-2 pb-2.5 pt-1", collapsed && "flex-col")}>
        <NavRow active={route.name === "settings" || route.name === "archive"} icon={GearSixIcon} tint="sand" label="Settings" collapsed={collapsed} landed={archived} onClick={() => navigate("settings")} />
        <IconButton
          icon={dark ? SunIcon : MoonIcon}
          label={dark ? "Light mode" : "Dark mode"}
          size="md"
          className="shrink-0"
          onClick={() => useApp.getState().setTheme(dark ? "light" : "dark")}
        />
      </div>
      <SubjectDialog open={adding} onClose={() => setAdding(false)} />
    </aside>
  );
}
