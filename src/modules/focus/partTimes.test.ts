import { describe, expect, it } from "vitest";
import { addTime, otherTime, pickPart, retime, type Round, shareMinutes, shiftTime, spentOn } from "./partTimes";

const video = { id: "v", title: "Video" };
const classwork = { id: "c", title: "Classwork" };
const homework = { id: "h", title: "Homework" };
const round = (id: string, sec: number, v: number, c = 0): Round => ({ id, startedAt: null, sec, parts: addTime(addTime([], video, v), classwork, c) });
const total = (rs: Round[]) => rs.map((r) => [r.sec, r.parts.reduce((a, p) => a + p.sec, 0) + otherTime([r])]);

describe("part times", () => {
  it("adds time to a part and keeps its newest name", () => {
    expect(addTime([{ ...video, sec: 60 }], { id: "v", title: "Watch" }, 30)).toEqual([{ id: "v", title: "Watch", sec: 90 }]);
    expect(addTime([], video, 0)).toEqual([]);
  });

  it("moves time across sessions without changing any session's length", () => {
    const before = [round("1", 1500, 1500), round("2", 1500, 600, 900)];
    const { rounds, moved } = shiftTime(before, video, classwork, 1800);
    expect(moved).toBe(1800);
    expect([spentOn(rounds, "v"), spentOn(rounds, "c")]).toEqual([300, 2700]);
    expect(total(rounds)).toEqual([[1500, 1500], [1500, 1500]]);
  });

  it("never takes more than there is", () => {
    const r = shiftTime([round("1", 1000, 600)], video, homework, 5000);
    expect(r.moved).toBe(600);
    expect(r.rounds[0].parts).toEqual([{ ...homework, sec: 600 }]);
    expect(shiftTime([round("1", 1000, 600)], video, video, 100).moved).toBe(0);
  });

  it("corrects a part down and up", () => {
    const down = retime([round("1", 9000, 6600, 2400)], video, 5700, [], classwork);
    expect(spentOn(down, "c")).toBe(3300);
    // Loose time first, then the neighbour.
    const up = retime([round("1", 7000, 6000)], homework, 1500, [null, video], null);
    expect([spentOn(up, "h"), spentOn(up, "v"), otherTime(up)]).toEqual([1500, 5500, 0]);
  });

  it("shows minutes that add up", () => {
    const m = shareMinutes([89, 89, 89, 93]);
    expect(m.reduce((a, b) => a + b, 0)).toBe(6);
  });

  it("goes to the next open part, then back to a skipped one", () => {
    const list = (v: boolean, c: boolean, h: boolean) => [{ ...video, done: v }, { ...classwork, done: c }, { ...homework, done: h }];
    expect(pickPart(list(false, false, false), null)).toEqual(video);
    expect(pickPart(list(false, false, false), classwork)).toEqual(classwork);
    expect(pickPart(list(false, true, false), classwork)).toEqual(homework);
    expect(pickPart(list(false, true, true), homework)).toEqual(video);
    expect(pickPart(list(true, true, true), homework)).toBeNull();
    expect(pickPart(list(true, false, false), { id: "gone", title: "" })).toEqual(classwork);
    expect(pickPart([], video)).toBeNull();
  });
});
