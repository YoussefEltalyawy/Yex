import { ArrowRight01Icon, Brain02Icon, Calendar03Icon, PauseIcon, PlayIcon, Tick02Icon } from "@hugeicons/core-free-icons";
import { useMemo, useState } from "react";
import { addDays, daysUntil, fmtClock, fmtFullDate, fmtMinutes, greeting, parseDate, startOfDay, toDateStr } from "@/lib/dates";
import { useList, useOverview, useSetting } from "@/lib/query";
import { navigate } from "@/lib/store";
import type { Exam, Subject, Task } from "@/lib/types";
import { cn, EXAM_KINDS, plural } from "@/lib/utils";
import { useNow, useTimerView } from "@/modules/focus/hooks";
import { TaskPicker } from "@/modules/focus/parts";
import { PHASE_LABEL, timer } from "@/modules/focus/timer";
import type { PageProps } from "@/modules/types";
import { QuickAdd } from "@/modules/tasks/QuickAdd";
import { TaskRow } from "@/modules/tasks/TaskRow";
import { Button, Icon } from "@/ui/core";
import { SubjectBadge } from "@/ui/icons";
import { Odometer, useCountUp } from "@/ui/Motion";
import { quoteOfTheDay } from "./quotes";

/** Craft "doc card": white, 16px radius, whisper shadow + white inner edge. */
function DocCard({ children, className, delay = 0, onClick }: { children: React.ReactNode; className?: string; delay?: number; onClick?: () => void }) {
  return (
    <section onClick={onClick} className={cn("anim-rise rounded-2xl bg-surface shadow-card", onClick && "lift cursor-default", className)} style={{ animationDelay: `${delay}ms` }}>
      {children}
    </section>
  );
}

function CardTitle({ children, action, sub }: { children: React.ReactNode; action?: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 px-5 pb-2 pt-4">
      <h2 className="text-[15px] font-semibold tracking-[-0.01em]">{children}</h2>
      {sub && <span className="text-sm text-fg-3">{sub}</span>}
      <div className="flex-1" />
      {action}
    </div>
  );
}

function Clock() {
  const now = useNow(1000 * 10);
  const d = new Date(now);
  return <Odometer value={d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} className="font-quote text-[44px] font-normal leading-none tracking-[-0.02em] text-fg-2" />;
}

/** Craft "page style" card: a deep colored frame around a warm paper sheet. */
function FocusCard() {
  const t = useTimerView();
  const running = t.status === "running";
  const pct = t.mode === "stopwatch" ? 0 : t.progress * 100;
  return (
    <div className="anim-rise rounded-[18px] bg-[#2b2a27] p-[6px] shadow-card dark:bg-black" style={{ animationDelay: "60ms" }}>
      <div className="relative overflow-hidden rounded-[13px] bg-[#f5f1e8] px-5 pb-5 pt-4 text-[#1d1b17] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.6)] dark:bg-[#24221e] dark:text-[#f3eee4]">
        <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.12em] text-[#1d1b17]/50 dark:text-[#f3eee4]/50">
          <span>{PHASE_LABEL[t.phase]}</span>
          <span className="flex items-center gap-1.5">
            {running && <span className="size-1.5 rounded-full bg-[#d4553a]" style={{ animation: "breathe 1.6s ease-in-out infinite" }} />}
            Round {t.cycle + 1}
          </span>
        </div>
        <div className="mt-3 font-quote text-[56px] font-normal leading-none tracking-[-0.03em]">
          <Odometer value={fmtClock(t.mode === "stopwatch" ? t.elapsed : t.remaining)} />
        </div>
        <div className="mt-4 h-[3px] overflow-hidden rounded-full bg-[#1d1b17]/10 dark:bg-white/10">
          <div className="h-full rounded-full bg-[#1d1b17] transition-[width] duration-500 ease-linear dark:bg-[#f3eee4]" style={{ width: `${pct}%` }} />
        </div>
        <TaskPicker className="-ml-3.5 mt-3 max-w-full text-[#1d1b17] dark:text-[#f3eee4]" align="start" />
        <div className="mt-3 flex items-center gap-2">
          <button
            onClick={timer.toggle}
            className="flex h-9 items-center gap-2 rounded-full bg-[#1d1b17] px-4 text-sm font-semibold text-[#f5f1e8] shadow-[0_1px_2px_rgb(0_0_0/0.2)] transition-transform hover:scale-[1.03] active:scale-95 dark:bg-[#f3eee4] dark:text-[#1d1b17]"
          >
            <Icon icon={running ? PauseIcon : PlayIcon} size={15} strokeWidth={2} />
            {running ? "Pause" : t.status === "paused" ? "Resume" : "Start focus"}
          </button>
          <button onClick={() => navigate("focus")} className="flex h-9 items-center gap-1 rounded-full px-3 text-sm font-medium text-[#1d1b17]/60 transition-colors hover:bg-[#1d1b17]/5 hover:text-[#1d1b17] dark:text-[#f3eee4]/60 dark:hover:bg-white/5 dark:hover:text-[#f3eee4]">
            Focus mode <Icon icon={ArrowRight01Icon} size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Calendar-style date tile, as in Craft's Calendar view. */
function DayTile({ date }: { date: string }) {
  const n = daysUntil(date);
  const d = parseDate(date);
  const rel = n === 0 ? "Today" : n === 1 ? "Tomorrow" : d.toLocaleDateString("en", { weekday: "long" });
  return (
    <div className={cn("w-[92px] shrink-0 rounded-xl px-3 py-2", n <= 1 ? "bg-accent-soft" : "bg-selected")}>
      <div className="text-[13px] font-semibold">{d.toLocaleDateString("en", { month: "short", day: "numeric" })}</div>
      <div className={cn("text-[13px] font-semibold", n <= 1 ? "text-accent" : "text-fg-3")}>{rel}</div>
    </div>
  );
}

function ExamRow({ exam, subject, i }: { exam: Exam; subject?: Subject; i: number }) {
  return (
    <button onClick={() => navigate("exams", { exam: exam.id })} className="anim-rise flex w-full items-center gap-3.5 rounded-xl p-1.5 text-left transition-colors hover:bg-hover" style={{ animationDelay: `${120 + i * 40}ms` }}>
      <DayTile date={exam.date} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 truncate text-[14px] font-medium">
          {subject && <SubjectBadge icon={subject.icon} color={subject.color} size={15} />}
          <span className="truncate">{exam.title}</span>
        </div>
        <div className="mt-0.5 truncate text-sm text-fg-3">
          {EXAM_KINDS[exam.kind]}
          {exam.time && ` · ${exam.time}`}
          {exam.scope && ` · ${exam.scope}`}
        </div>
      </div>
    </button>
  );
}

function Stat({ label, value, format, sub }: { label: string; value: number; format: (n: number) => string; sub?: string }) {
  const v = useCountUp(value);
  return (
    <div className="px-5 py-4">
      <div className="text-sm text-fg-3">{label}</div>
      <div className="mt-1 text-[26px] font-semibold leading-tight tracking-[-0.02em] tabular">{format(v)}</div>
      {sub && <div className="text-xs text-fg-4">{sub}</div>}
    </div>
  );
}

export default function HomePage(_: PageProps) {
  const { data: ov } = useOverview();
  const { data: subjects = [] } = useList("subject");
  const [name] = useSetting("profile.name", "");
  const [showDone, setShowDone] = useState(false);
  const since = useMemo(() => addDays(startOfDay(), -60).toISOString(), []);
  const { data: sessions = [] } = useList("focus_session", { filter: { kind: "focus", started_at: { gte: since } }, order_by: "started_at" });
  const bySubject = useMemo(() => Object.fromEntries(subjects.map((s) => [s.id, s])), [subjects]);
  const [quote, author] = quoteOfTheDay();

  const streak = useMemo(() => {
    const days = new Set(sessions.map((s) => toDateStr(new Date(s.started_at))));
    let n = 0;
    let d = startOfDay();
    if (!days.has(toDateStr(d))) d = addDays(d, -1);
    while (days.has(toDateStr(d))) {
      n++;
      d = addDays(d, -1);
    }
    return n;
  }, [sessions]);

  const tasks = ov?.tasks_today ?? [];
  const overdue = ov?.overdue_tasks ?? [];
  const open = tasks.filter((t) => !t.done);
  const done = tasks.filter((t) => t.done);
  const plannedMin = open.reduce((a, t) => a + (t.estimate_min ?? 0), 0);
  const nextExam = ov?.upcoming_exams[0];
  const due = ov?.mistakes_due_for_review ?? [];
  const todaySessions = sessions.filter((s) => s.started_at >= startOfDay().toISOString()).length;

  const summary = [
    open.length ? `${plural(open.length, "task")} left` : tasks.length ? "Everything's done for today" : "Nothing planned yet",
    nextExam && `${nextExam.title} ${daysUntil(nextExam.date) === 0 ? "today" : daysUntil(nextExam.date) === 1 ? "tomorrow" : `in ${daysUntil(nextExam.date)} days`}`,
    due.length > 0 && plural(due.length, "review"),
  ].filter(Boolean);

  const row = (t: Task) => <TaskRow key={t.id} task={t} subject={t.subject_id ? bySubject[t.subject_id] : undefined} showDate={false} onOpen={() => navigate("tasks", { task: t.id })} compact />;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[1080px] px-8 pb-20 pt-6">
        <header className="anim-rise mb-7 flex items-end justify-between gap-6">
          <div className="min-w-0">
            <div className="text-sm font-medium text-fg-3">{fmtFullDate()}</div>
            <h1 className="mt-1 font-quote text-[36px] font-semibold leading-[1.15] tracking-[-0.025em]">
              {greeting()}
              {name ? `, ${name}` : ""}
            </h1>
            <p className="mt-1.5 text-[15px] text-fg-2">{summary.join("  ·  ")}</p>
          </div>
          <Clock />
        </header>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <DocCard>
            <CardTitle
              sub={tasks.length > 0 && `${done.length} of ${tasks.length}${plannedMin ? ` · ${fmtMinutes(plannedMin)} planned` : ""}`}
              action={
                <Button size="sm" variant="ghost" iconRight={ArrowRight01Icon} onClick={() => navigate("tasks")}>
                  All tasks
                </Button>
              }
            >
              Today
            </CardTitle>
            <div className="px-2.5 pb-3">
              <QuickAdd defaults={{ due_date: ov?.today }} placeholder="Add a task… try “Solve physics sheet 45m !high”" />
              {overdue.length > 0 && (
                <>
                  <div className="px-2.5 pb-1 pt-3 text-xs font-semibold text-danger">Overdue</div>
                  {overdue.map((t) => (
                    <TaskRow key={t.id} task={t} subject={t.subject_id ? bySubject[t.subject_id] : undefined} onOpen={() => navigate("tasks", { task: t.id })} compact />
                  ))}
                  {open.length > 0 && <div className="px-2.5 pb-1 pt-3 text-xs font-semibold text-fg-3">Today</div>}
                </>
              )}
              {open.map(row)}
              {tasks.length === 0 && overdue.length === 0 && <div className="px-3 py-10 text-center text-base text-fg-3">A clear page. What would make today a good day?</div>}
              {done.length > 0 && (
                <button onClick={() => setShowDone((v) => !v)} className="mt-1 flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm text-fg-3 transition-colors hover:bg-hover hover:text-fg-2">
                  <Icon icon={ArrowRight01Icon} size={13} className={cn("transition-transform duration-200", showDone && "rotate-90")} />
                  {done.length} completed
                </button>
              )}
              {showDone && <div className="anim-fade">{done.map(row)}</div>}
            </div>
          </DocCard>

          <div className="flex flex-col gap-5">
            <FocusCard />
            <DocCard delay={100} className="pb-2">
              <CardTitle
                action={
                  <Button size="sm" variant="ghost" icon={Calendar03Icon} onClick={() => navigate("exams")}>
                    Exams
                  </Button>
                }
              >
                Coming up
              </CardTitle>
              <div className="px-3">
                {(ov?.upcoming_exams ?? []).slice(0, 4).map((e, i) => (
                  <ExamRow key={e.id} exam={e} subject={e.subject_id ? bySubject[e.subject_id] : undefined} i={i} />
                ))}
                {ov && ov.upcoming_exams.length === 0 && <div className="mx-2 mb-2 rounded-xl bg-selected px-4 py-6 text-center text-sm text-fg-3">No quizzes or trials in the next three weeks.</div>}
              </div>
            </DocCard>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <DocCard delay={160} className="grid grid-cols-2 divide-stroke md:grid-cols-4 md:divide-x">
            <Stat label="Focus today" value={ov?.focus_minutes_today ?? 0} format={fmtMinutes} sub={plural(todaySessions, "session")} />
            <Stat label="This week" value={ov?.focus_minutes_last_7_days ?? 0} format={fmtMinutes} sub={`≈ ${fmtMinutes((ov?.focus_minutes_last_7_days ?? 0) / 7)} a day`} />
            <Stat label="Streak" value={streak} format={(n) => `${Math.round(n)} ${Math.round(n) === 1 ? "day" : "days"}`} sub={streak ? "Keep it alive" : "Start one today"} />
            <Stat label="Done today" value={done.length} format={(n) => `${Math.round(n)}/${tasks.length}`} sub="tasks" />
          </DocCard>
          <DocCard delay={200} onClick={() => due.length && navigate("review")} className="flex items-center gap-4 px-5 py-4">
            <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-selected text-fg-2">
              <Icon icon={due.length ? Brain02Icon : Tick02Icon} size={21} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[14px] font-semibold">{due.length ? `${plural(due.length, "mistake")} to review` : "Reviews done"}</div>
              <div className="text-sm text-fg-3">{due.length ? "A few minutes now saves marks later." : "Nothing due — nice."}</div>
            </div>
            {due.length > 0 && <Icon icon={ArrowRight01Icon} size={16} className="text-fg-3" />}
          </DocCard>
        </div>

        <figure className="anim-rise mx-auto mt-14 max-w-[560px] text-center" style={{ animationDelay: "260ms" }}>
          <blockquote className="font-quote text-[19px] italic text-fg-2" dir="auto">
            “{quote}”
          </blockquote>
          <figcaption className="mt-1.5 text-xs text-fg-4">{author}</figcaption>
        </figure>
      </div>
    </div>
  );
}
