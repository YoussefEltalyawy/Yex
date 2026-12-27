import type { Id, PartTime, Subtask } from "@/lib/types";

/** One logged focus session of the current sitting, or the one still running (`id` null). */
export interface Round {
  id: Id | null;
  startedAt: string | null;
  sec: number;
  parts: PartTime[];
}

export type Part = Pick<PartTime, "id" | "title">;

export function addTime(parts: PartTime[], part: Part, sec: number): PartTime[] {
  if (sec <= 0) return parts;
  if (!parts.some((p) => p.id === part.id)) return [...parts, { id: part.id, title: part.title, sec }];
  return parts.map((p) => (p.id === part.id ? { id: p.id, title: part.title, sec: p.sec + sec } : p));
}

const inRound = (r: Round, id: Id) => r.parts.find((p) => p.id === id)?.sec ?? 0;
const otherIn = (r: Round) => Math.max(0, r.sec - r.parts.reduce((a, p) => a + p.sec, 0));

export const spentOn = (rounds: Round[], id: Id) => rounds.reduce((a, r) => a + inRound(r, id), 0);
/** Time in the sessions that belongs to no part. */
export const otherTime = (rounds: Round[]) => rounds.reduce((a, r) => a + otherIn(r), 0);

/** Moves up to `sec` between two parts (null = no part). Inside one session only, so its length never changes. */
export function shiftTime(rounds: Round[], from: Part | null, to: Part | null, sec: number): { rounds: Round[]; moved: number } {
  if (from?.id === to?.id) return { rounds, moved: 0 };
  let left = sec;
  const next = rounds.map((r) => {
    const take = Math.min(left, from ? inRound(r, from.id) : otherIn(r));
    if (take <= 0) return r;
    left -= take;
    const parts = r.parts.map((p) => (p.id === from?.id ? { ...p, sec: p.sec - take } : p)).filter((p) => p.sec > 0);
    return { ...r, parts: to ? addTime(parts, to, take) : parts };
  });
  return { rounds: next, moved: sec - left };
}

/** Sets a part's time: more is taken from `takeFrom` in order, less goes to `giveTo`. */
export function retime(rounds: Round[], part: Part, sec: number, takeFrom: (Part | null)[], giveTo: Part | null): Round[] {
  let need = sec - spentOn(rounds, part.id);
  if (need < 0) return shiftTime(rounds, part, giveTo, -need).rounds;
  for (const from of takeFrom) {
    const r = shiftTime(rounds, from, part, need);
    rounds = r.rounds;
    need -= r.moved;
  }
  return rounds;
}

/** Whole minutes for rows that must add up to their total on screen. */
export function shareMinutes(secs: number[]): number[] {
  let sum = 0;
  return secs.map((s) => {
    const before = Math.round(sum / 60);
    sum += s;
    return Math.round(sum / 60) - before;
  });
}

/** The part to work on: the current one until it is ticked, then the next open one, going round to any skipped. */
export function pickPart(list: Subtask[], current: Part | null): Part | null {
  const at = current ? list.findIndex((s) => s.id === current.id) : -1;
  const open = at >= 0 && !list[at].done ? list[at] : [...list.slice(at + 1), ...list.slice(0, Math.max(0, at))].find((s) => !s.done);
  return open ? { id: open.id, title: open.title } : null;
}
