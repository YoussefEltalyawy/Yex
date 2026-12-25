import { describe, expect, it } from "vitest";
import { changeFrom, findOccurrence, focusBands, fmtRange, fromMin, layoutDay, occurrences, toMin, withException } from "./calendar";
import type { CalendarEvent } from "./types";

// Sat 3 Jan 2026, the same series as in yex-core's calendar test.
const series = (p: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: "e", created_at: "", updated_at: "", deleted_at: null, title: "Lecture 9", kind: "session", subject_id: null, lesson_id: null,
  date: "2026-01-03", time: "09:05", duration_min: 90, location: null, notes: null, repeat: "weekly", repeat_days: ["sat", "tue"],
  repeat_until: "2026-01-20", increment: true, exceptions: [], ...p,
});
const show = (e: CalendarEvent, from = "2026-01-01", to = "2026-01-31") => occurrences(e, from, to).map((o) => `${o.date.slice(8)} ${o.time} ${o.title}`);

describe("occurrences", () => {
  it("matches the core: repeats, skips, moves, renames and numbers", () => {
    const e = series({
      exceptions: [{ on: "2026-01-06", skip: true }, { on: "2026-01-10", date: "2026-01-11", time: "18:00", duration_min: 60 }, { on: "2026-01-17", title: "Revision" }],
    });
    expect(show(e)).toEqual(["03 09:05 Lecture 9", "11 18:00 Lecture 10", "13 09:05 Lecture 11", "17 09:05 Revision", "20 09:05 Lecture 13"]);
    expect(show(e, "2026-01-20")).toEqual(["20 09:05 Lecture 13"]);
  });
  it("shows a single event once and an all-day change as all day", () => {
    expect(show(series({ repeat: "none", increment: false }))).toEqual(["03 09:05 Lecture 9"]);
    expect(show(series({ exceptions: [{ on: "2026-01-06", time: null }] }))[1]).toBe("06 null Lecture 10");
  });
  it("finds an occurrence by its own day, or the next one left", () => {
    const e = series({ exceptions: [{ on: "2026-01-06", skip: true }, { on: "2026-01-10", date: "2026-01-12" }] });
    expect(findOccurrence(e, "2026-01-10")?.date).toBe("2026-01-12");
    expect(findOccurrence(e, "2026-01-06")?.on).toBe("2026-01-10");
  });
});

describe("changing a series", () => {
  const e = series({ exceptions: [{ on: "2026-01-06", skip: true }, { on: "2026-01-17", title: "Revision" }, { on: "2026-01-20", time: "10:00" }] });
  const at = (on: string, x = e) => findOccurrence(x, on)!;
  it("changes only this one, keeping what was already changed", () => {
    const x = { ...e, ...withException(e, "2026-01-20", { duration_min: 30 }) };
    expect(at("2026-01-20", x)).toMatchObject({ time: "10:00", minutes: 30 });
  });
  it("splits at this one: the past stays, numbering goes on", () => {
    const { end, start } = changeFrom(at("2026-01-13"), { date: "2026-01-14", time: "16:00" });
    expect(show({ ...e, ...end })).toEqual(["03 09:05 Lecture 9", "10 09:05 Lecture 10"]);
    expect(start).toMatchObject({ date: "2026-01-14", repeat_days: ["sat", "wed"], title: "Lecture 11" });
    expect(show(series(start))).toEqual(["14 16:00 Lecture 11", "17 16:00 Revision"]);
  });
  it("patches the same row when nothing comes before", () => {
    const { end, start } = changeFrom(at("2026-01-03"), { time: "11:00" });
    expect(end).toBeNull();
    expect(start).not.toHaveProperty("id");
    expect(show({ ...e, ...start })[0]).toBe("03 11:00 Lecture 9");
  });
});

describe("layout", () => {
  const s = (key: string, start: number, minutes: number) => ({ key, start, minutes });
  it("puts overlapping things side by side and leaves the rest full width", () => {
    const l = layoutDay([s("a", 540, 60), s("b", 570, 60), s("c", 600, 60), s("d", 700, 30)]);
    expect([l.get("a"), l.get("b"), l.get("c"), l.get("d")]).toEqual([{ col: 0, cols: 2 }, { col: 1, cols: 2 }, { col: 0, cols: 2 }, { col: 0, cols: 1 }]);
  });
  it("joins sittings with a short break", () => {
    const f = (id: string, h: number, m: number, subject_id: string | null = "x") => ({ id, started_at: new Date(2026, 0, 3, h, m).toISOString(), duration_sec: 1500, subject_id, task_id: null });
    expect(focusBands([f("b", 15, 30), f("a", 15, 0), f("c", 16, 30), f("d", 16, 55, "y")]).map((b) => [b.key, b.start, b.minutes, b.focused])).toEqual([["a", 900, 55, 50], ["c", 990, 25, 25], ["d", 1015, 25, 25]]);
  });
  it("writes times", () => {
    expect([toMin("17:30"), fromMin(1050), fmtRange(1380, 90)]).toEqual([1050, "17:30", "11:00 PM – 12:00 AM"]);
  });
});
