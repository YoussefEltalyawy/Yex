import { addDays, parseDate, shiftDate, toDateStr } from "./dates";
import { repeatDays, WEEKDAYS } from "./repeat";
import { fmtSpan, minutesOf } from "./time";
import type { CalendarEvent, EventException, Exam, Weekday } from "./types";
import { bumpLastNumber } from "./utils";

export const DAY_MIN = 24 * 60;

/** "17:30" → 1050. */
export const toMin = minutesOf;
/** 1050 → "17:30", for storing; `fmtTime` writes it for people. */
export const fromMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(Math.round(m) % 60).padStart(2, "0")}`;
export const fmtRange = (start: number, minutes: number) => fmtSpan(start, Math.min(DAY_MIN, start + minutes));

/** An hour for a quiz, two for the rest, until the exam says otherwise. Same in calendar.rs. */
export const examMinutes = (e: Pick<Exam, "kind" | "duration_min">) => e.duration_min ?? (e.kind === "quiz" ? 60 : 120);

export interface Occurrence {
  event: CalendarEvent;
  /** The day the series puts it on: its identity, even after it was moved. */
  on: string;
  date: string;
  time: string | null;
  minutes: number;
  title: string;
}

const weekdayOf = (date: string): Weekday => WEEKDAYS.find((d) => d.js === parseDate(date).getDay())!.key;
const daysOf = (e: CalendarEvent) => repeatDays({ ...e, due_date: e.date });

/**
 * What an event looks like between two days. Mirrors `occurrences` in yex-core's calendar.rs:
 * numbering skips cancelled ones, so next week still gets the lecture that didn't happen.
 */
export function occurrences(e: CalendarEvent, from: string, to: string): Occurrence[] {
  const days = daysOf(e);
  const base = { event: e, time: e.time, minutes: e.duration_min };
  if (!days.length) return e.date >= from && e.date <= to ? [{ ...base, on: e.date, date: e.date, title: e.title }] : [];
  const js = new Set(WEEKDAYS.filter((d) => days.includes(d.key)).map((d) => d.js));
  const changes = new Map((e.exceptions ?? []).map((x) => [x.on, x]));
  // One moved earlier can come from a day after the range.
  let last = [to, ...changes.keys()].reduce((a, b) => (a > b ? a : b));
  if (e.repeat_until && e.repeat_until < last) last = e.repeat_until;
  const out: Occurrence[] = [];
  let title = e.title;
  for (let d = parseDate(e.date), on = e.date; on <= last; d = addDays(d, 1), on = toDateStr(d)) {
    if (!js.has(d.getDay())) continue;
    const x = changes.get(on);
    if (x?.skip) continue;
    const date = x?.date ?? on;
    if (date >= from && date <= to) out.push({ event: e, on, date, time: x?.time === undefined ? e.time : x.time, minutes: x?.duration_min ?? e.duration_min, title: x?.title ?? title });
    if (e.increment) title = bumpLastNumber(title);
  }
  return out;
}

/** The occurrence of `on`, or the closest one after it when the series no longer has it. */
export function findOccurrence(e: CalendarEvent, on = e.date): Occurrence | undefined {
  // Moved ones can sit far from their own day.
  const near = occurrences(e, shiftDate(on, -400), shiftDate(on, 400));
  return near.find((o) => o.on === on) ?? near.find((o) => o.on > on) ?? near.at(-1);
}

export interface EventChange {
  date?: string;
  time?: string | null;
  duration_min?: number;
  title?: string;
  repeat?: CalendarEvent["repeat"];
  repeat_days?: Weekday[];
  increment?: boolean;
}

/** Changes one occurrence only. */
export function withException(e: CalendarEvent, on: string, change: Omit<EventException, "on">): Pick<CalendarEvent, "exceptions"> {
  const list = e.exceptions ?? [];
  return { exceptions: [...list.filter((x) => x.on !== on), { ...list.find((x) => x.on === on), ...change, on }] };
}

/**
 * Changes an occurrence and every one after it, leaving the past as it was: the series ends the day before and a new
 * one starts here. When nothing comes before it, `start` is a patch for the same row and `end` is null.
 */
export function changeFrom(o: Occurrence, change: EventChange): { end: Partial<CalendarEvent> | null; start: Partial<CalendarEvent> } {
  const e = o.event;
  const { date = o.date, ...rest } = change;
  const [was, now] = [weekdayOf(o.on), weekdayOf(date)];
  const listed = e.repeat === "weekly" ? (e.repeat_days ?? []) : [];
  const days = change.repeat_days ?? [...new Set(listed.map((d) => (d === was ? now : d)))];
  const kept = (e.exceptions ?? []).filter((x) => x.on > o.on && (!listed.length || (days.includes(weekdayOf(x.on)) && weekdayOf(x.on) !== was)));
  const start: Partial<CalendarEvent> = { title: o.title, time: o.time, duration_min: o.minutes, ...rest, date, repeat_days: days, exceptions: kept };
  if (!occurrences(e, e.date, shiftDate(o.on, -1)).length && !(e.exceptions ?? []).some((x) => x.on < o.on)) return { end: null, start };
  const { id: _id, created_at: _c, updated_at: _u, deleted_at: _d, ...copy } = e;
  return { end: { repeat_until: shiftDate(o.on, -1), exceptions: (e.exceptions ?? []).filter((x) => x.on < o.on) }, start: { ...copy, ...start } };
}

export interface Span {
  key: string;
  start: number;
  minutes: number;
}

/** Side-by-side places for things that overlap: `col` of `cols`, equal within each group that touches. */
export function layoutDay<T extends Span>(items: T[], shortest = 24): Map<string, { col: number; cols: number }> {
  const out = new Map<string, { col: number; cols: number }>();
  const end = (i: T) => i.start + Math.max(shortest, i.minutes);
  let group: T[] = [];
  let lanes: number[] = [];
  let until = -1;
  const close = () => {
    for (const i of group) out.get(i.key)!.cols = lanes.length;
    group = [];
    lanes = [];
  };
  for (const i of [...items].sort((a, b) => a.start - b.start || b.minutes - a.minutes || (a.key < b.key ? -1 : 1))) {
    if (i.start >= until) close();
    let col = lanes.findIndex((e) => e <= i.start);
    if (col < 0) col = lanes.length;
    lanes[col] = end(i);
    until = Math.max(until, end(i));
    group.push(i);
    out.set(i.key, { col, cols: 1 });
  }
  close();
  return out;
}

export interface FocusBand extends Span {
  date: string;
  subject_id: string | null;
  task_id: string | null;
  /** Minutes really focused, without the gaps between merged sessions. */
  focused: number;
}

/** Focus sessions as one band per sitting: the same work with a short break in between belongs together. */
export function focusBands(sessions: { id: string; started_at: string; duration_sec: number; subject_id: string | null; task_id: string | null }[], gap = 12): FocusBand[] {
  const out: FocusBand[] = [];
  for (const s of [...sessions].sort((a, b) => (a.started_at < b.started_at ? -1 : 1))) {
    const at = new Date(s.started_at);
    const date = toDateStr(at);
    const start = at.getHours() * 60 + at.getMinutes();
    const focused = s.duration_sec / 60;
    const minutes = Math.min(DAY_MIN - start, focused);
    const prev = out.at(-1);
    if (prev && prev.date === date && prev.subject_id === s.subject_id && prev.task_id === s.task_id && start - (prev.start + prev.minutes) <= gap) {
      prev.minutes = Math.max(prev.minutes, start + minutes - prev.start);
      prev.focused += focused;
    } else out.push({ key: s.id, date, start, minutes, focused, subject_id: s.subject_id, task_id: s.task_id });
  }
  return out;
}
