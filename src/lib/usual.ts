import { useMemo } from "react";
import { fmtMinutes } from "./dates";
import { useList } from "./query";
import type { FocusSession, Id, ListQuery, Task } from "./types";

/** What similar work took before. Nothing is said until there are this many finished examples. */
export const MIN_TIMES = 3;
/** Older ones are left out, so the answer follows how the student works now. */
const RECENT = 10;

type TaskLike = Pick<Task, "id" | "title" | "subject_id" | "done" | "subtasks">;
type SessionLike = Pick<FocusSession, "task_id" | "started_at" | "duration_sec" | "parts">;
interface Sample {
  taskId: Id;
  min: number;
  at: string;
}
export interface Usual {
  min: number;
  /** Shortest and longest of the counted times. */
  low: number;
  high: number;
  times: number;
  /** Newest half against the older half, in percent (negative = faster). Null until there are six. */
  change: number | null;
}
export interface UsualPart extends Usual {
  key: string;
  title: string;
  subjectId: Id | null;
}

const clean = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

/** "Physics lecture 12: Induction" and "Physics lecture 13" are the same kind of work: what comes before the number. */
export function seriesOf(title: string) {
  const t = clean(title);
  const at = t.search(/\p{Nd}/u);
  if (at < 0) return t;
  return t.slice(0, at).replace(/[\s\-–—:#.,(]+$/u, "") || t.replace(/\p{Nd}+/gu, "#");
}

export function median(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function summarise(samples: Sample[] | undefined, except?: Id): Usual | null {
  const xs = (samples ?? []).filter((s) => s.taskId !== except).sort((a, b) => a.at.localeCompare(b.at)).slice(-RECENT).map((s) => s.min);
  if (xs.length < MIN_TIMES) return null;
  const half = xs.length >> 1;
  const before = median(xs.slice(0, half));
  return {
    min: median(xs),
    low: Math.min(...xs),
    high: Math.max(...xs),
    times: xs.length,
    change: xs.length >= 6 ? Math.round((median(xs.slice(half)) / before - 1) * 100) : null,
  };
}

export function buildUsual(tasks: TaskLike[], sessions: SessionLike[]) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const spent = new Map<Id, { sec: number; at: string; parts: Map<string, number> }>();
  for (const s of sessions) {
    if (!s.task_id || !byId.has(s.task_id)) continue;
    const row = spent.get(s.task_id) ?? { sec: 0, at: "", parts: new Map() };
    row.sec += s.duration_sec;
    if (s.started_at > row.at) row.at = s.started_at;
    for (const p of s.parts ?? []) row.parts.set(p.id, (row.parts.get(p.id) ?? 0) + p.sec);
    spent.set(s.task_id, row);
  }

  const buckets = new Map<string, Sample[]>();
  const names = new Map<string, { title: string; subjectId: Id | null }>();
  const add = (key: string, s: Sample) => void (buckets.get(key)?.push(s) ?? buckets.set(key, [s]));
  const taskKey = (t: TaskLike) => `task|${t.subject_id ?? ""}|${seriesOf(t.title)}`;
  const partKey = (t: TaskLike, part: string, series = "") => `part|${t.subject_id ?? ""}|${series}|${clean(part)}`;

  for (const [id, row] of spent) {
    const t = byId.get(id)!;
    const sample = (sec: number): Sample => ({ taskId: id, min: sec / 60, at: row.at });
    if (t.done && row.sec >= 120) add(taskKey(t), sample(row.sec));
    for (const sub of t.subtasks ?? []) {
      const sec = row.parts.get(sub.id) ?? 0;
      // An unfinished part says nothing about how long it takes.
      if (!(sub.done || t.done) || sec < 120) continue;
      add(partKey(t, sub.title, seriesOf(t.title)), sample(sec));
      add(partKey(t, sub.title), sample(sec));
      names.set(partKey(t, sub.title), { title: sub.title, subjectId: t.subject_id });
    }
  }

  return {
    task: (t: TaskLike) => summarise(buckets.get(taskKey(t)), t.id),
    /** The same part of the same kind of task, or else of anything in the subject. */
    part: (t: TaskLike, title: string) => summarise(buckets.get(partKey(t, title, seriesOf(t.title))), t.id) ?? summarise(buckets.get(partKey(t, title)), t.id),
    parts: (): UsualPart[] => [...names].flatMap(([key, n]) => {
      const u = summarise(buckets.get(key));
      return u ? [{ key, ...n, ...u }] : [];
    }),
  };
}
export type UsualTimes = ReturnType<typeof buildUsual>;

/** Round numbers: "usually 1h 50m", never a false "1h 48m". */
export const fmtUsual = (min: number) => fmtMinutes(min >= 20 ? Math.round(min / 5) * 5 : Math.max(1, min));

/** "20m longer than usual", or null when it was about the same. */
export function against(min: number, usual: Usual | null) {
  if (!usual) return null;
  const diff = min - usual.min;
  if (Math.abs(diff) < Math.max(5, usual.min * 0.1)) return "about your usual time";
  return `${fmtUsual(Math.abs(diff))} ${diff < 0 ? "faster" : "longer"} than usual`;
}

const taskQuery: ListQuery = { fields: ["title", "subject_id", "done", "subtasks"] };
const sessionQuery: ListQuery = { filter: { kind: "focus" }, fields: ["task_id", "started_at", "duration_sec", "parts"] };
const none: never[] = [];
let last: { tasks: unknown; sessions: unknown; usual: UsualTimes } | null = null;

export function useUsual(): UsualTimes {
  const { data: tasks = none } = useList("task", taskQuery);
  const { data: sessions = none } = useList("focus_session", sessionQuery);
  return useMemo(() => {
    // Every task row asks: work it out once per change, not once per row.
    if (last?.tasks !== tasks || last.sessions !== sessions) last = { tasks, sessions, usual: buildUsual(tasks, sessions) };
    return last.usual;
  }, [tasks, sessions]);
}
