import { CalendarBlankIcon, CaretLeftIcon, CaretRightIcon, CheckIcon, CloudIcon, CoffeeIcon, MedalIcon, MoonIcon, SparkleIcon, SunIcon, TimerIcon, WarningCircleIcon } from "@phosphor-icons/react";

import { useMemo, useState } from "react";
import { fmtRange, type Occurrence, occurrences, toMin } from "@/lib/calendar";
import { addDays, fmtMinutes, parseDate, toDateStr, today, weekStart } from "@/lib/dates";
import { useList } from "@/lib/query";
import { navigate } from "@/lib/store";
import { fmtTime } from "@/lib/time";
import type { Exam, FocusSession, JournalEntry, JournalMood, Mistake, Pillar, Subject, Task, Win } from "@/lib/types";
import { cn, EXAM_KINDS, pct, plural } from "@/lib/utils";
import { ScorePill } from "@/modules/exams/parts";
import { Card, Icon, type IconType } from "@/ui/core";
import { Collapse } from "@/ui/Motion";
import { SubjectBadge } from "@/ui/icons";

export const MOOD_META: Record<JournalMood, { label: string; tint: string; icon: IconType }> = {
  great: { label: "Great", tint: "mint", icon: SparkleIcon },
  good: { label: "Good", tint: "sky", icon: SunIcon },
  steady: { label: "Steady", tint: "sand", icon: CoffeeIcon },
  tired: { label: "Tired", tint: "butter", icon: MoonIcon },
  rough: { label: "Rough", tint: "rose", icon: CloudIcon },
};

export const WRITING_PROMPTS: { label: string; template: string }[] = [
  { label: "What moved the needle?", template: "## What moved the needle today\n\n" },
  { label: "Energy & focus check", template: "## How my focus & energy felt\n\n" },
  { label: "Lesson to keep", template: "## One lesson I don't want to forget\n\n" },
  { label: "Tomorrow's intention", template: "## Tomorrow's single priority\n\n" },
];

export interface DayFootprint {
  focusMinutes: number;
  focusSessionsCount: number;
  focusBySubject: { subject?: Subject; minutes: number }[];
  completedTasks: Task[];
  exams: Exam[];
  /** Classes and other events of the day. */
  events: Occurrence[];
  mistakesLogged: Mistake[];
  mistakesReviewedCount: number;
  wins: Win[];
  totalItems: number;
}

export function useJournalData() {
  const { data: subjects = [] } = useList("subject");
  const { data: pillars = [] } = useList("pillar");
  const { data: tasks = [] } = useList("task");
  const { data: exams = [] } = useList("exam", { order_by: "date, time" });
  const { data: sessions = [] } = useList("focus_session", { filter: { kind: "focus" } });
  const { data: mistakes = [] } = useList("mistake");
  const { data: wins = [] } = useList("win");
  const { data: events = [] } = useList("event");
  const { data: entries = [] } = useList("journal_entry", { order_by: "-date" });

  const bySubject = useMemo(() => Object.fromEntries(subjects.map((s) => [s.id, s])), [subjects]);
  const byPillar = useMemo(() => Object.fromEntries(pillars.map((p) => [p.id, p])), [pillars]);

  const activityDates = useMemo(() => {
    const set = new Set<string>();
    for (const s of sessions) set.add(toDateStr(new Date(s.started_at)));
    for (const t of tasks) {
      if (t.done) set.add(t.done_at ? toDateStr(new Date(t.done_at)) : (t.due_date ?? ""));
    }
    for (const e of exams) if (e.status !== "cancelled") set.add(e.date);
    for (const w of wins) set.add(w.date);
    set.delete("");
    return set;
  }, [sessions, tasks, exams, wins]);

  const footprintFor = useMemo(() => {
    return (date: string): DayFootprint => {
      const daySessions: FocusSession[] = sessions.filter((s) => toDateStr(new Date(s.started_at)) === date);
      const focusSec = daySessions.reduce((a, s) => a + s.duration_sec, 0);
      const subjSec: Record<string, number> = {};
      for (const s of daySessions) {
        const k = s.subject_id ?? "_none";
        subjSec[k] = (subjSec[k] ?? 0) + s.duration_sec;
      }
      const focusBySubject = Object.entries(subjSec)
        .map(([k, sec]) => ({ subject: k === "_none" ? undefined : bySubject[k], minutes: Math.round(sec / 60) }))
        .filter((x) => x.minutes > 0)
        .sort((a, b) => b.minutes - a.minutes);

      const completedTasks = tasks.filter(
        (t) => t.done && (t.done_at ? toDateStr(new Date(t.done_at)) === date : t.due_date === date),
      );
      const dayExams = exams.filter((e) => e.date === date && e.status !== "cancelled");
      const mistakesLogged = mistakes.filter((m) => toDateStr(new Date(m.created_at)) === date);
      const mistakesReviewedCount = mistakes.filter(
        (m) => m.last_reviewed_at && toDateStr(new Date(m.last_reviewed_at)) === date,
      ).length;
      const dayEvents = events.flatMap((e) => occurrences(e, date, date)).sort((a, b) => ((a.time ?? "") < (b.time ?? "") ? -1 : 1));
      const dayWins = wins.filter((w) => w.date === date);

      return {
        focusMinutes: Math.round(focusSec / 60),
        focusSessionsCount: daySessions.length,
        focusBySubject,
        completedTasks,
        exams: dayExams,
        events: dayEvents,
        mistakesLogged,
        mistakesReviewedCount,
        wins: dayWins,
        totalItems:
          daySessions.length + completedTasks.length + dayExams.length + dayEvents.length + mistakesLogged.length + dayWins.length,
      };
    };
  }, [sessions, tasks, exams, events, mistakes, wins, bySubject]);

  return { entries, subjects, bySubject, pillars, byPillar, activityDates, footprintFor };
}

/* ---------------- Day Footprint Card ---------------- */

export function DayFootprintCard({
  fp,
  bySubject,
  byPillar,
}: {
  fp: DayFootprint;
  bySubject: Record<string, Subject>;
  byPillar: Record<string, Pillar>;
}) {
  const [expanded, setExpanded] = useState(true);

  if (fp.totalItems === 0 && fp.mistakesReviewedCount === 0) {
    return (
      <div className="mb-5 flex items-center gap-2 rounded-xl bg-selected px-4 py-2.5 text-xs text-fg-3">
        <Icon icon={CalendarBlankIcon} size={14} className="text-fg-4" />
        <span>No logged tasks, sessions, or exams on this date — just your own words below.</span>
      </div>
    );
  }

  return (
    <Card className="mb-6 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((e) => !e)}
        className="flex w-full flex-wrap items-center gap-2 px-4 py-3 text-left transition-colors hover:bg-hover/60"
      >
        <span className="mr-1 text-sm font-semibold">Day's footprint</span>

        {fp.focusMinutes > 0 && (
          <span className="inline-flex h-5 items-center gap-1 rounded-md bg-selected px-2 text-xs font-medium text-fg-2 tabular">
            <Icon icon={TimerIcon} size={12} className="text-fg-3" />
            {fmtMinutes(fp.focusMinutes)}
          </span>
        )}
        {fp.completedTasks.length > 0 && (
          <span className="inline-flex h-5 items-center gap-1 rounded-md tint-mint tint-bg px-2 text-xs font-medium tint-text tabular">
            <Icon icon={CheckIcon} size={12} />
            {plural(fp.completedTasks.length, "task")}
          </span>
        )}
        {fp.exams.map((e) => {
          const p = pct(e.score, e.max_score);
          return (
            <span key={e.id} className="inline-flex h-5 items-center gap-1 rounded-md tint-lilac tint-bg px-2 text-xs font-medium tint-text">
              <Icon icon={CalendarBlankIcon} size={11} />
              <span className="max-w-[140px] truncate">{e.title}</span>
              {p != null && <span className="font-bold tabular">· {p}%</span>}
            </span>
          );
        })}
        {fp.mistakesLogged.length > 0 && (
          <span className="inline-flex h-5 items-center gap-1 rounded-md tint-rose tint-bg px-2 text-xs font-medium tint-text tabular">
            <Icon icon={WarningCircleIcon} size={11} />
            {plural(fp.mistakesLogged.length, "mistake")} logged
          </span>
        )}
        {fp.wins.length > 0 && (
          <span className="inline-flex h-5 items-center gap-1 rounded-md tint-butter tint-bg px-2 text-xs font-medium tint-text tabular">
            <Icon icon={MedalIcon} size={12} />
            {plural(fp.wins.length, "win")}
          </span>
        )}

        <div className="flex-1" />
        <Icon icon={CaretRightIcon} size={13} className={cn("text-fg-4 transition-transform duration-150", expanded && "rotate-90")} />
      </button>

      <Collapse open={expanded}>
        <div className="divide-y divide-stroke border-t border-stroke px-4">
          {/* Quizzes & Trials */}
          {fp.exams.length > 0 && (
            <div className="py-3">
              <div className="mb-1.5 text-2xs font-semibold uppercase tracking-[0.08em] text-fg-4">Quizzes & trials</div>
              <div className="space-y-1">
                {fp.exams.map((e) => {
                  const s = e.subject_id ? bySubject[e.subject_id] : undefined;
                  return (
                    <button
                      key={e.id}
                      onClick={() => navigate("exams", { exam: e.id })}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-hover"
                    >
                      {s ? <SubjectBadge icon={s.icon} color={s.color} size={15} /> : <Icon icon={CalendarBlankIcon} size={14} className="text-fg-3" />}
                      <span className="font-medium text-fg">{e.title}</span>
                      <span className="text-xs text-fg-3">{EXAM_KINDS[e.kind]}</span>
                      {e.scope && <span className="min-w-0 flex-1 truncate text-xs text-fg-4">· {e.scope}</span>}
                      {!e.scope && <span className="flex-1" />}
                      <ScorePill exam={e} />
                      {e.score == null && <span className="text-xs text-fg-3">{e.status === "upcoming" ? (e.time ? fmtTime(e.time) : "Scheduled") : e.status}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {fp.events.length > 0 && (
            <div className="py-3">
              <div className="mb-1.5 text-2xs font-semibold uppercase tracking-[0.08em] text-fg-4">Calendar</div>
              <div className="space-y-1">
                {fp.events.map((o) => {
                  const s = o.event.subject_id ? bySubject[o.event.subject_id] : undefined;
                  return (
                    <button key={`${o.event.id}@${o.on}`} onClick={() => navigate("calendar", { event: o.event.id, on: o.on })} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1 text-left text-sm hover:bg-hover">
                      {s ? <SubjectBadge icon={s.icon} color={s.color} size={14} /> : <Icon icon={CalendarBlankIcon} size={14} className="text-fg-3" />}
                      <span className="min-w-0 flex-1 truncate font-medium text-fg" dir="auto">
                        {o.title}
                      </span>
                      <span className="text-xs text-fg-3 tabular">{o.time ? fmtRange(toMin(o.time), o.minutes) : "All day"}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Wins / Accomplishments */}
          {fp.wins.length > 0 && (
            <div className="py-3">
              <div className="mb-1.5 text-2xs font-semibold uppercase tracking-[0.08em] text-fg-4">Accomplishments</div>
              <div className="space-y-1">
                {fp.wins.map((w) => {
                  const pil = w.pillar_id ? byPillar[w.pillar_id] : undefined;
                  return (
                    <button
                      key={w.id}
                      onClick={() => navigate("vision", { view: "wins" })}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1 text-left text-sm hover:bg-hover"
                    >
                      <Icon icon={MedalIcon} size={14} className="tint-butter tint-text" />
                      <span className="min-w-0 flex-1 truncate font-medium text-fg">{w.title}</span>
                      {pil && (
                        <span className="flex items-center gap-1 text-xs text-fg-3">
                          <SubjectBadge icon={pil.icon} color={pil.color} size={12} />
                          {pil.name}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Completed Tasks */}
          {fp.completedTasks.length > 0 && (
            <div className="py-3">
              <div className="mb-1.5 text-2xs font-semibold uppercase tracking-[0.08em] text-fg-4">Completed tasks</div>
              <div className="grid grid-cols-1 gap-0.5 md:grid-cols-2">
                {fp.completedTasks.map((t) => {
                  const s = t.subject_id ? bySubject[t.subject_id] : undefined;
                  return (
                    <button
                      key={t.id}
                      onClick={() => navigate("tasks", { view: "done", task: t.id })}
                      className="flex items-center gap-2 rounded-lg px-2 py-1 text-left text-sm hover:bg-hover"
                    >
                      <span className="grid size-4 shrink-0 place-items-center rounded-[4px] bg-accent/15 text-accent">
                        <Icon icon={CheckIcon} size={11} strokeWidth={2.5} />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-fg-2" dir="auto">
                        {t.title}
                      </span>
                      {s && <SubjectBadge icon={s.icon} color={s.color} size={13} />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Focus Breakdown + Mistakes */}
          {(fp.focusMinutes > 0 || fp.mistakesLogged.length > 0 || fp.mistakesReviewedCount > 0) && (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 py-2.5 text-xs text-fg-3">
              {fp.focusMinutes > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-fg-2">
                    Focus: {fmtMinutes(fp.focusMinutes)} ({plural(fp.focusSessionsCount, "session")})
                  </span>
                  {fp.focusBySubject.map((item, i) => (
                    <span key={i} className="inline-flex items-center gap-1 rounded-md bg-selected px-1.5 py-0.5 text-fg-2 tabular">
                      {item.subject && <SubjectBadge icon={item.subject.icon} color={item.subject.color} size={12} />}
                      {item.subject?.name ?? "General"} · {fmtMinutes(item.minutes)}
                    </span>
                  ))}
                </div>
              )}
              {fp.mistakesLogged.length > 0 && (
                <button
                  onClick={() => {
                    const first = fp.mistakesLogged[0];
                    if (first.lesson_id) navigate("lesson", { id: first.lesson_id, tab: "mistakes", focus: first.id });
                  }}
                  className="hover:text-fg"
                >
                  {plural(fp.mistakesLogged.length, "wrong question")} logged
                </button>
              )}
              {fp.mistakesReviewedCount > 0 && <span>{plural(fp.mistakesReviewedCount, "card")} reviewed</span>}
            </div>
          )}
        </div>
      </Collapse>
    </Card>
  );
}

/* ---------------- Compact Footprint Pills (used on Timeline cards) ---------------- */

export function FootprintPills({ fp }: { fp: DayFootprint }) {
  if (fp.totalItems === 0) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-stroke pt-2.5">
      {fp.focusMinutes > 0 && (
        <span className="inline-flex h-5 items-center gap-1 rounded-md bg-selected px-2 text-2xs font-medium text-fg-2 tabular">
          <Icon icon={TimerIcon} size={11} className="text-fg-3" /> {fmtMinutes(fp.focusMinutes)}
        </span>
      )}
      {fp.completedTasks.length > 0 && (
        <span className="inline-flex h-5 items-center gap-1 rounded-md tint-mint tint-bg px-2 text-2xs font-medium tint-text tabular">
          <Icon icon={CheckIcon} size={11} /> {plural(fp.completedTasks.length, "task")}
        </span>
      )}
      {fp.exams.map((e) => {
        const p = pct(e.score, e.max_score);
        return (
          <span key={e.id} className="inline-flex h-5 items-center gap-1 rounded-md tint-lilac tint-bg px-2 text-2xs font-medium tint-text">
            {e.title}
            {p != null ? ` · ${p}%` : ""}
          </span>
        );
      })}
      {fp.mistakesLogged.length > 0 && (
        <span className="inline-flex h-5 items-center gap-1 rounded-md tint-rose tint-bg px-2 text-2xs font-medium tint-text tabular">
          {plural(fp.mistakesLogged.length, "mistake")}
        </span>
      )}
      {fp.wins.length > 0 && (
        <span className="inline-flex h-5 items-center gap-1 rounded-md tint-butter tint-bg px-2 text-2xs font-medium tint-text tabular">
          <Icon icon={MedalIcon} size={11} /> {plural(fp.wins.length, "win")}
        </span>
      )}
    </div>
  );
}

/* ---------------- Journal Calendar ---------------- */

const monthFmt = new Intl.DateTimeFormat("en", { month: "long" });

export function JournalCalendar({
  selectedDate,
  onSelectDate,
  entriesByDate,
  activityDates,
}: {
  selectedDate: string;
  onSelectDate: (d: string) => void;
  entriesByDate: Record<string, JournalEntry>;
  activityDates: Set<string>;
}) {
  const td = today();
  const [month, setMonth] = useState(() => {
    const d = parseDate(selectedDate);
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });

  const start = weekStart(month);
  const rows = addDays(start, 35).getMonth() === month.getMonth() ? 6 : 5;
  const days = Array.from({ length: rows * 7 }, (_, i) => addDays(start, i));
  const shift = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  const isCurrent = month.getFullYear() === new Date().getFullYear() && month.getMonth() === new Date().getMonth();

  return (
    <div className="select-none">
      <div className="mb-2 flex items-center gap-1 pl-1">
        <span className="text-[15px] font-semibold">{monthFmt.format(month)}</span>
        <span className="text-[15px] text-fg-4 tabular">{month.getFullYear()}</span>
        <div className="flex-1" />
        {(!isCurrent || selectedDate !== td) && (
          <button
            onClick={() => {
              const now = new Date();
              setMonth(new Date(now.getFullYear(), now.getMonth(), 1));
              onSelectDate(td);
            }}
            className="mr-0.5 h-6 rounded-md px-1.5 text-xs font-medium text-accent hover:bg-hover"
          >
            Today
          </button>
        )}
        <button aria-label="Previous month" className="grid size-6 place-items-center rounded-md text-fg-3 hover:bg-hover hover:text-fg" onClick={() => shift(-1)}>
          <Icon icon={CaretLeftIcon} size={14} />
        </button>
        <button aria-label="Next month" className="grid size-6 place-items-center rounded-md text-fg-3 hover:bg-hover hover:text-fg" onClick={() => shift(1)}>
          <Icon icon={CaretRightIcon} size={14} />
        </button>
      </div>

      <div className="grid grid-cols-7 text-center text-2xs font-medium text-fg-4">
        {["Sa", "Su", "Mo", "Tu", "We", "Th", "Fr"].map((d) => (
          <div key={d} className="pb-1">
            {d}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-y-0.5">
        {days.map((d) => {
          const s = toDateStr(d);
          const other = d.getMonth() !== month.getMonth();
          const selected = s === selectedDate;
          const entry = entriesByDate[s];
          const hasEntry = !!(entry && (entry.content?.trim() || entry.title?.trim() || entry.highlight?.trim()));
          const hasActivity = activityDates.has(s);
          return (
            <button
              key={s}
              onClick={() => onSelectDate(s)}
              className={cn(
                "relative mx-auto flex h-8 w-full max-w-8 flex-col items-center justify-center rounded-lg text-sm tabular transition-colors",
                selected ? "bg-fg text-canvas font-semibold" : "hover:bg-hover",
                !selected && (s === td ? "font-semibold text-accent" : other ? "text-fg-4" : "text-fg"),
              )}
            >
              <span className="leading-none">{d.getDate()}</span>
              <span className="mt-[2px] flex h-[4px] items-center gap-[2px]">
                {hasEntry && (
                  <span
                    className={cn(
                      "size-[4px] rounded-full",
                      selected ? "bg-canvas" : entry?.pinned ? "bg-[var(--butter)]" : "bg-accent",
                    )}
                  />
                )}
                {!hasEntry && hasActivity && (
                  <span className={cn("size-[3.5px] rounded-full", selected ? "bg-canvas/70" : "bg-fg-4/70")} />
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

const stripDayFmt = new Intl.DateTimeFormat("en", { weekday: "short" });

/** Egyptian week (Sat–Fri) around the selected day, with entry / activity dots. */
export function WeekStrip({
  selectedDate,
  onSelectDate,
  entriesByDate,
  activityDates,
}: {
  selectedDate: string;
  onSelectDate: (d: string) => void;
  entriesByDate: Record<string, JournalEntry>;
  activityDates: Set<string>;
}) {
  const td = today();
  const start = weekStart(parseDate(selectedDate));
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const arrow = "grid w-8 shrink-0 place-items-center self-stretch rounded-xl text-fg-3 transition-colors hover:bg-hover hover:text-fg";
  return (
    <div className="flex select-none items-stretch gap-1">
      <button aria-label="Previous week" className={arrow} onClick={() => onSelectDate(toDateStr(addDays(parseDate(selectedDate), -7)))}>
        <Icon icon={CaretLeftIcon} size={15} />
      </button>
      <div className="grid flex-1 grid-cols-7 gap-1">
        {days.map((d) => {
          const s = toDateStr(d);
          const selected = s === selectedDate;
          const entry = entriesByDate[s];
          const hasEntry = !!(entry && (entry.content?.trim() || entry.title?.trim() || entry.highlight?.trim()));
          const future = s > td;
          return (
            <button
              key={s}
              onClick={() => onSelectDate(s)}
              className={cn(
                "flex flex-col items-center gap-1 rounded-xl py-2 transition-colors",
                selected ? "bg-surface shadow-raised" : "hover:bg-hover",
                future && !selected && "opacity-55",
              )}
            >
              <span className={cn("text-2xs font-medium uppercase tracking-wide", s === td && !selected ? "text-accent" : "text-fg-3")}>{stripDayFmt.format(d)}</span>
              <span className={cn("text-[17px] font-semibold leading-none tabular", s === td ? "text-accent" : "text-fg")}>{d.getDate()}</span>
              <span className="flex h-[5px] items-center">
                {hasEntry ? (
                  <span className={cn("size-[5px] rounded-full", entry?.pinned ? "bg-[var(--butter)]" : "bg-accent")} />
                ) : activityDates.has(s) ? (
                  <span className="size-[4px] rounded-full bg-fg-4/60" />
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
      <button aria-label="Next week" className={arrow} onClick={() => onSelectDate(toDateStr(addDays(parseDate(selectedDate), 7)))}>
        <Icon icon={CaretRightIcon} size={15} />
      </button>
    </div>
  );
}
