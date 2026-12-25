import { useMemo } from "react";
import { examMinutes, focusBands, occurrences, toMin, type FocusBand, type Occurrence } from "@/lib/calendar";
import { addDays, parseDate, startOfDay, toDateStr, today, weekStart } from "@/lib/dates";
import { useList, useReviewSchedule, useSetting } from "@/lib/query";
import { nextOn, repeatDays } from "@/lib/repeat";
import type { Exam, Subject, Task } from "@/lib/types";
import { bumpLastNumber, groupBy, plural } from "@/lib/utils";
import { DEFAULT_EXAM_DATE } from "@/modules/home/Countdown";

export interface CalItem {
  /** Stays the same while the thing moves or a draft becomes real, so its block glides instead of blinking. */
  key: string;
  kind: "event" | "task" | "exam" | "reviews" | "goal" | "win" | "milestone" | "draft";
  /** The row behind it. */
  id: string;
  date: string;
  /** Minutes from midnight; null = no set time. */
  start: number | null;
  minutes: number;
  title: string;
  color: string;
  subject?: Subject;
  occurrence?: Occurrence;
  task?: Task;
  exam?: Exam;
  /** A repeat of an open task that doesn't exist yet. */
  later?: boolean;
  done?: boolean;
  /** Missed or cancelled exams. */
  off?: boolean;
}

export const TASK_MINUTES = 30;
const startOf = (time?: string | null) => {
  const m = time ? toMin(time) : NaN;
  return Number.isNaN(m) ? null : m;
};

/** Rows that carry on under another row's key: a saved draft, or the rest of a series that was split. */
const sameAs = new Map<string, string>();
export const keepKey = (id: string, key: string) => sameAs.set(id, key);
export const keepOccurrenceKey = (id: string, on: string, key: string) => sameAs.set(`${id}@${on}`, key);
export const keyOf = (id: string) => sameAs.get(id) ?? id;
export const occurrenceKey = (id: string, on: string) => (sameAs.get(`${id}@${on}`) ?? `${keyOf(id)}@${on}`);

/** How the days are ordered when they have no time: what is fixed first, then work, then the rest. */
const ORDER: CalItem["kind"][] = ["milestone", "exam", "event", "draft", "task", "goal", "win", "reviews"];

export interface CalendarData {
  items: CalItem[];
  bands: FocusBand[];
  /** Journal entries by day. */
  journal: Set<string>;
  subjects: Record<string, Subject>;
  ready: boolean;
}

/** Everything with a date around `date`. Reads whole months, so going a week further shows what is already there. */
export function useCalendar(date: string): CalendarData {
  const month = date.slice(0, 7);
  const { from, to, focus, range } = useMemo(() => {
    const d = parseDate(`${month}-01`);
    const a = weekStart(new Date(d.getFullYear(), d.getMonth() - 1, 1));
    const b = addDays(new Date(d.getFullYear(), d.getMonth() + 2, 1), 7);
    const range = { gte: toDateStr(a), lte: toDateStr(b) };
    return { from: range.gte, to: range.lte, range, focus: { gte: startOfDay(a).toISOString(), lt: addDays(b, 1).toISOString() } };
  }, [month]);
  const { data: subjectList = [] } = useList("subject");
  const { data: events, isSuccess } = useList("event");
  const { data: tasks } = useList("task", { filter: { due_date: range }, order_by: "position, created_at" }, true, true);
  const { data: repeating } = useList("task", { filter: { done: false, repeat: { ne: "none" }, due_date: { lte: to } }, order_by: "position" }, true, true);
  const { data: exams } = useList("exam", { filter: { date: range }, order_by: "date, time" }, true, true);
  const { data: goals } = useList("goal", { filter: { target_date: range } }, true, true);
  const { data: wins } = useList("win", { filter: { date: range } }, true, true);
  const { data: entries } = useList("journal_entry", { filter: { date: range }, fields: ["date"] }, true, true);
  const { data: sessions } = useList("focus_session", { filter: { kind: "focus", started_at: focus }, order_by: "started_at" }, true, true);
  const { data: cards } = useReviewSchedule("flashcard");
  const { data: mistakes } = useReviewSchedule("mistake");
  const [examDate] = useSetting("thanaweya.exam_date", DEFAULT_EXAM_DATE);
  const now = today();

  const subjects = useMemo(() => Object.fromEntries(subjectList.map((s) => [s.id, s])), [subjectList]);
  const bands = useMemo(() => focusBands(sessions ?? []), [sessions]);
  const journal = useMemo(() => new Set((entries ?? []).map((j) => j.date)), [entries]);

  const items = useMemo(() => {
    const out: CalItem[] = [];
    const of = (id: string | null) => (id ? subjects[id] : undefined);
    const mark = (kind: CalItem["kind"], id: string, date: string, title: string, color: string) => out.push({ key: `${kind}-${id}`, kind, id, date, start: null, minutes: 0, title, color });
    for (const e of events ?? [])
      for (const o of occurrences(e, from, to)) {
        const subject = of(e.subject_id);
        out.push({ key: occurrenceKey(e.id, o.on), kind: "event", id: e.id, date: o.date, start: startOf(o.time), minutes: o.minutes, title: o.title, color: subject?.color ?? "sand", subject, occurrence: o });
      }
    const task = (t: Task, date: string, title: string, later: boolean) => {
      const subject = of(t.subject_id);
      out.push({ key: later ? `${t.id}@${date}` : keyOf(t.id), kind: "task", id: t.id, date, start: startOf(t.due_time), minutes: t.estimate_min || TASK_MINUTES, title, color: subject?.color ?? "sand", subject, task: t, later, done: t.done });
    };
    for (const t of tasks ?? []) if (t.due_date) task(t, t.due_date, t.title, false);
    for (const t of repeating ?? []) {
      const days = repeatDays(t);
      let title = t.title;
      // Completing a late task skips the days already missed, without counting them.
      for (let d = nextOn(days, t.due_date!); d && d <= to; d = nextOn(days, d)) {
        if (d < now) continue;
        if (t.increment) title = bumpLastNumber(title);
        if (d >= from) task(t, d, title, true);
      }
    }
    for (const e of exams ?? []) {
      const subject = of(e.subject_id);
      out.push({ key: keyOf(e.id), kind: "exam", id: e.id, date: e.date, start: startOf(e.time), minutes: examMinutes(e), title: e.title, color: subject?.color ?? "sand", subject, exam: e, done: e.status === "done", off: e.status === "missed" || e.status === "cancelled" });
    }
    const due = new Map<string, number>();
    for (const c of [...(cards ?? []), ...(mistakes ?? [])]) {
      const d = c.next_review_at && c.next_review_at.slice(0, 10) > now ? c.next_review_at.slice(0, 10) : now;
      due.set(d, (due.get(d) ?? 0) + 1);
    }
    for (const [d, n] of due) mark("reviews", d, d, `${plural(n, "review")}`, "sand");
    for (const g of goals ?? []) if (g.target_date) mark("goal", g.id, g.target_date, g.title, "butter");
    for (const w of wins ?? []) mark("win", w.id, w.date, w.title, "butter");
    mark("milestone", "exams", examDate, "Thanaweya exams begin", "rose");
    // Two blocks under one key would hide one of them.
    const seen = new Set<string>();
    for (const i of out) {
      while (seen.has(i.key)) i.key += "'";
      seen.add(i.key);
    }
    return out;
  }, [events, tasks, repeating, exams, goals, wins, cards, mistakes, subjects, examDate, from, to, now]);

  return { items, bands, journal, subjects, ready: isSuccess && !!tasks && !!exams };
}

/** Untimed first in a steady order, then by time. */
export const byDay = (items: CalItem[]): Record<string, CalItem[]> =>
  groupBy(
    [...items].sort((a, b) => (a.start ?? -1) - (b.start ?? -1) || Number(!!a.done) - Number(!!b.done) || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind)),
    (i) => i.date,
  );
