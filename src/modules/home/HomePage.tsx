import { CalendarBlankIcon, CaretRightIcon, CheckIcon } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { addDays, daysUntil, fmtClock, fmtFullDate, fmtMinutes, formatDate, greeting, parseDate, startOfDay, toDateStr } from "@/lib/dates";
import { toMin } from "@/lib/calendar";
import { useList, useOverview, useReviewSchedule, useSetting } from "@/lib/query";
import { navigate } from "@/lib/store";
import { fmtTime, timeParts } from "@/lib/time";
import type { Exam, Subject, Task } from "@/lib/types";
import { fmtUsual, useUsual } from "@/lib/usual";
import { cn, EXAM_KINDS, plural } from "@/lib/utils";
import { useNow, useTimerView } from "@/modules/focus/hooks";
import { TodaySchedule, useToday } from "@/modules/calendar/TodaySchedule";
import { TaskPicker } from "@/modules/focus/parts";
import { PHASE_LABEL, timer } from "@/modules/focus/timer";
import type { PageProps } from "@/modules/types";
import { QuickAdd } from "@/modules/tasks/QuickAdd";
import { TaskRow } from "@/modules/tasks/TaskRow";
import { Button, Card, Icon } from "@/ui/core";
import { SubjectBadge } from "@/ui/icons";
import { Collapse, MotionList, Odometer, useCountUp } from "@/ui/Motion";
import { Countdown } from "./Countdown";
import { quoteOfTheDay } from "./quotes";
import { PlayIcon, PauseIcon } from "@/ui/transport";

function DocCard({ children, className, delay = 0 }: { children: React.ReactNode; className?: string; delay?: number }) {
  return (
    <Card className={cn("anim-rise", className)} style={{ animationDelay: `${delay}ms` }}>
      {children}
    </Card>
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
  const [time, half] = timeParts(d.getHours() * 60 + d.getMinutes());
  return (
    <span className="flex shrink-0 items-baseline gap-1.5 font-quote text-fg-2">
      <Odometer value={time} className="text-[44px] font-normal leading-none tracking-[-0.02em]" />
      {half && <span className="text-[19px] text-fg-3">{half}</span>}
    </span>
  );
}

function FocusCard() {
  const t = useTimerView();
  const running = t.status === "running";
  const pct = t.mode === "stopwatch" ? 0 : t.progress * 100;
  return (
    <DocCard delay={60} className="pb-5">
      <CardTitle
        sub={
          t.status !== "idle" && (
            <span className="anim-fade flex items-center gap-1.5">
              {running && <span className="size-1.5 rounded-full bg-accent" style={{ animation: "breathe 1.6s ease-in-out infinite" }} />}
              {t.mode === "pomodoro" && `Round ${t.cycle + 1}`}
            </span>
          )
        }
        action={
          <Button size="sm" variant="ghost" iconRight={CaretRightIcon} onClick={() => navigate("focus")}>
            Focus mode
          </Button>
        }
      >
        {PHASE_LABEL[t.phase]}
      </CardTitle>
      <div className="px-5">
        <div className="mt-1 font-quote text-[52px] font-normal leading-none tracking-[-0.03em] text-fg">
          <Odometer value={fmtClock(t.mode === "stopwatch" ? t.elapsed : t.remaining)} />
        </div>
        {t.mode !== "stopwatch" && (
          <div className="mt-3.5 h-1.5 overflow-hidden rounded-full bg-hover">
            <div className="h-full rounded-full bg-fg transition-[width] duration-500 ease-linear" style={{ width: `${pct}%` }} />
          </div>
        )}
        <TaskPicker className="-ml-3.5 mt-3 max-w-full" align="start" />
        <div className="mt-2.5 flex items-center gap-2">
          <Button variant="solid" size="md" icon={running ? PauseIcon : PlayIcon} onClick={timer.toggle}>
            {running ? "Pause" : t.status === "paused" ? "Resume" : "Start focus"}
          </Button>
          {t.status !== "idle" && (
            <Button variant="outline" size="md" onClick={() => timer.finish()}>
              Finish & log
            </Button>
          )}
        </div>
      </div>
    </DocCard>
  );
}

/** Calendar-style date tile, as in Craft's Calendar view. */
function DayTile({ date }: { date: string }) {
  const n = daysUntil(date);
  const d = parseDate(date);
  const rel = n === 0 ? "Today" : n === 1 ? "Tomorrow" : formatDate(d, { weekday: "long" });
  return (
    <div className={cn("w-[92px] shrink-0 rounded-xl px-3 py-2", n <= 1 ? "bg-accent-soft" : "bg-selected")}>
      <div className="text-[13px] font-semibold">{formatDate(d, { month: "short", day: "numeric" })}</div>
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
          {exam.time && ` · ${fmtTime(exam.time)}`}
          {exam.scope && ` · ${exam.scope}`}
        </div>
      </div>
    </button>
  );
}

/** "37h 41m" with quiet units; never wraps. */
function Duration({ min, className }: { min: number; className?: string }) {
  return (
    <span className={cn("whitespace-nowrap tabular", className)}>
      {fmtMinutes(min)
        .split(/(\d+)/)
        .map((p, i) => (i % 2 ? p : <span key={i} className="text-[0.55em] text-fg-3">{p}</span>))}
    </span>
  );
}

function WeekCard({ days, streak, done, tasks }: { days: { date: Date; min: number }[]; streak: number; done: number; tasks: number }) {
  const total = days.reduce((a, d) => a + d.min, 0);
  const shown = useCountUp(total);
  const max = Math.max(1, ...days.map((d) => d.min));
  const facts: [string, string][] = [
    ["Today", fmtMinutes(days.at(-1)?.min ?? 0)],
    ["Streak", plural(streak, "day")],
    ["Tasks", `${done} of ${tasks}`],
  ];
  return (
    <DocCard delay={160} className="flex flex-col">
      <CardTitle
        sub="last 7 days"
        action={
          <Button size="sm" variant="ghost" iconRight={CaretRightIcon} onClick={() => navigate("analytics")}>
            Analytics
          </Button>
        }
      >
        Focused
      </CardTitle>
      <div className="flex flex-1 items-end gap-8 px-5 pb-4">
        <div className="shrink-0">
          <Duration min={shown} className="font-quote text-[44px] font-normal leading-none tracking-[-0.03em]" />
          <div className="mt-2 whitespace-nowrap text-sm text-fg-3">{fmtMinutes(total / 7)} a day</div>
        </div>
        <div className="flex h-[76px] min-w-0 flex-1 items-end justify-end gap-2">
          {days.map(({ date, min }, i) => {
            const now = i === days.length - 1;
            return (
              <div key={i} className="flex h-full min-w-0 max-w-[34px] flex-1 flex-col items-center justify-end gap-1.5" title={`${formatDate(date, { weekday: "long" })}: ${fmtMinutes(min)}`}>
                <div className={cn("w-full rounded-md transition-[height] duration-500 ease-out", now ? "bg-accent" : min ? "bg-fg/15" : "bg-fg/[0.06]")} style={{ height: Math.max(min ? 6 : 3, (min / max) * 58) }} />
                <span className={cn("text-2xs leading-none", now ? "font-semibold text-fg-2" : "text-fg-4")}>{formatDate(date, { weekday: "narrow" })}</span>
              </div>
            );
          })}
        </div>
      </div>
      <div className="mx-5 flex justify-between gap-4 border-t border-stroke py-3 text-sm">
        {facts.map(([label, value]) => (
          <span key={label} className="whitespace-nowrap text-fg-3">
            {label} <b className="ml-1 font-semibold text-fg tabular">{value}</b>
          </span>
        ))}
      </div>
    </DocCard>
  );
}

/** Due items as one bar split by subject, so the card shows where the work is and not just how much. */
function ReviewCard({ mistakes, cards, subjects }: { mistakes: number; cards: number; subjects: Subject[] }) {
  const total = mistakes + cards;
  const n = Math.round(useCountUp(total));
  const { data: allCards = [] } = useReviewSchedule("flashcard");
  const { data: allMistakes = [] } = useReviewSchedule("mistake");
  const split = useMemo(() => {
    const td = toDateStr(new Date());
    const count = new Map<string, number>();
    for (const x of [...allCards, ...allMistakes]) {
      if (x.next_review_at && x.next_review_at.slice(0, 10) > td) continue;
      const k = x.subject_id ?? "";
      count.set(k, (count.get(k) ?? 0) + 1);
    }
    return [...count].map(([id, n]) => ({ id, n, subject: subjects.find((s) => s.id === id) })).sort((a, b) => b.n - a.n);
  }, [allCards, allMistakes, subjects]);

  if (!total)
    return (
      <DocCard delay={200} className="flex items-center gap-4 px-5 py-4">
        <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-selected text-fg-2">
          <Icon icon={CheckIcon} size={18} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-semibold">All caught up</div>
          <div className="text-sm text-fg-3">Nothing due for review today.</div>
        </div>
      </DocCard>
    );
  return (
    <DocCard delay={200} className="flex flex-col">
      <CardTitle sub={[mistakes && plural(mistakes, "mistake"), cards && plural(cards, "card")].filter(Boolean).join(" · ")}>Review</CardTitle>
      <div className="flex flex-1 items-end justify-between px-5 pb-4">
        <div className="whitespace-nowrap font-quote text-[52px] font-normal leading-none tracking-[-0.03em] tabular">
          {n}
          <span className="ml-2 text-[19px] italic tracking-normal text-fg-3">due</span>
        </div>
        <Button variant="solid" onClick={() => navigate("review", { start: "1", label: "Due today" })}>
          Start review
        </Button>
      </div>
      <div className="px-5 pb-3.5">
        <div className="flex h-2 gap-[3px]">
          {split.map(({ id, n, subject }) => (
            <button
              key={id}
              title={`${subject?.name ?? "No subject"}: ${n} due`}
              aria-label={`Review ${subject?.name ?? "items without a subject"}, ${n} due`}
              disabled={!subject}
              onClick={() => navigate("review", { start: "1", subject: id, label: subject?.name ?? "" })}
              className={cn("h-full min-w-2 rounded-full transition-opacity hover:opacity-75", subject ? `tint-${subject.color} tint-solid` : "bg-fg/20")}
              style={{ flexGrow: n, flexBasis: 0 }}
            />
          ))}
        </div>
        <div className="mt-2.5 flex h-5 flex-wrap items-center gap-x-3.5 overflow-hidden text-sm text-fg-2 tabular">
          {split.map(
            ({ id, n, subject }) =>
              subject && (
                <span key={id} title={subject.name} className="flex h-5 items-center gap-1.5">
                  <SubjectBadge icon={subject.icon} color={subject.color} size={15} />
                  {n}
                </span>
              ),
          )}
        </div>
      </div>
    </DocCard>
  );
}

export default function HomePage(_: PageProps) {
  const { data: ov } = useOverview();
  const { data: subjects = [] } = useList("subject");
  const [name] = useSetting("profile.name", "");
  const usual = useUsual();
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

  const schedule = useToday();
  const clock = new Date();
  const nextUp = schedule.find((o) => o.time && toMin(o.time) > clock.getHours() * 60 + clock.getMinutes());
  const tasks = ov?.tasks_today ?? [];
  const overdue = ov?.overdue_tasks ?? [];
  const open = tasks.filter((t) => !t.done);
  const done = tasks.filter((t) => t.done);
  const plannedMin = open.reduce((a, t) => a + (t.estimate_min || usual.task(t)?.min || 0), 0);
  const nextExam = ov?.upcoming_exams[0];
  const mistakesDue = ov?.mistakes_due_count ?? 0;
  const cardsDue = ov?.flashcards_due_count ?? 0;
  const due = mistakesDue + cardsDue;
  const week = useMemo(() => {
    const sec = new Map<string, number>();
    for (const s of sessions) {
      const k = toDateStr(new Date(s.started_at));
      sec.set(k, (sec.get(k) ?? 0) + s.duration_sec);
    }
    return Array.from({ length: 7 }, (_, i) => {
      const date = addDays(startOfDay(), i - 6);
      return { date, min: (sec.get(toDateStr(date)) ?? 0) / 60 };
    });
  }, [sessions]);

  const summary = [
    nextUp && `${nextUp.title} at ${fmtTime(nextUp.time!)}`,
    open.length ? `${plural(open.length, "task")} left` : tasks.length ? "Everything's done for today" : "Nothing planned yet",
    nextExam && `${nextExam.title} ${daysUntil(nextExam.date) === 0 ? "today" : daysUntil(nextExam.date) === 1 ? "tomorrow" : `in ${daysUntil(nextExam.date)} days`}`,
    due > 0 && plural(due, "review"),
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

        <Countdown />

        <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <DocCard>
            <CardTitle
              sub={tasks.length > 0 && `${done.length} of ${tasks.length}${plannedMin ? ` · about ${fmtUsual(plannedMin)} planned` : ""}`}
              action={
                <Button size="sm" variant="ghost" iconRight={CaretRightIcon} onClick={() => navigate("tasks")}>
                  All tasks
                </Button>
              }
            >
              Today
            </CardTitle>
            <div className="px-2.5 pb-3">
              <Collapse open={schedule.length > 0}>
                <div className="pb-2">
                  <TodaySchedule list={schedule} subjects={bySubject} />
                </div>
              </Collapse>
              <QuickAdd defaults={{ due_date: ov?.today }} placeholder="Add a task… try “Physics sheet at 5pm 45m !high”" />
              <MotionList key={String(!!ov)}>
                {overdue.length > 0 && (
                  <div key="overdue" className="px-2.5 pb-1 pt-3 text-xs font-semibold text-danger">
                    Overdue
                  </div>
                )}
                {overdue.map((t) => (
                    <TaskRow key={t.id} task={t} subject={t.subject_id ? bySubject[t.subject_id] : undefined} onOpen={() => navigate("tasks", { task: t.id })} compact />
                ))}
                {overdue.length > 0 && open.length > 0 && (
                  <div key="today" className="px-2.5 pb-1 pt-3 text-xs font-semibold text-fg-3">
                    Today
                  </div>
                )}
                {open.map(row)}
              </MotionList>
              {tasks.length === 0 && overdue.length === 0 && <div className="px-3 py-10 text-center text-base text-fg-3">A clear page. What would make today a good day?</div>}
              {done.length > 0 && (
                <button onClick={() => setShowDone((v) => !v)} className="mt-1 flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm text-fg-3 transition-colors hover:bg-hover hover:text-fg-2">
                  <Icon icon={CaretRightIcon} size={13} className={cn("transition-transform duration-200", showDone && "rotate-90")} />
                  {done.length} completed
                </button>
              )}
              <Collapse open={showDone && done.length > 0}>
                <MotionList>{done.map(row)}</MotionList>
              </Collapse>
            </div>
          </DocCard>

          <div className="flex flex-col gap-5">
            <FocusCard />
            <DocCard delay={100} className="pb-2">
              <CardTitle
                action={
                  <Button size="sm" variant="ghost" icon={CalendarBlankIcon} onClick={() => navigate("exams")}>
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
          <WeekCard days={week} streak={streak} done={done.length} tasks={tasks.length} />
          <ReviewCard mistakes={mistakesDue} cards={cardsDue} subjects={subjects} />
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
