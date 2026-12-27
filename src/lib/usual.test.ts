import { describe, expect, it } from "vitest";
import { against, buildUsual, fmtUsual, median, seriesOf } from "./usual";

const lecture = (n: number, video: number, work: number, over: object = {}) => ({
  task: { id: `t${n}`, title: `Lecture ${n}: topic ${n}`, subject_id: "phy", done: true, subtasks: [{ id: "v", title: "Explanation video", done: true }, { id: "w", title: "Classwork", done: true }], ...over },
  session: { task_id: `t${n}`, started_at: `2026-12-${String(n).padStart(2, "0")}T10:00:00Z`, duration_sec: (video + work) * 60, parts: [{ id: "v", title: "x", sec: video * 60 }, { id: "w", title: "x", sec: work * 60 }] },
});
const build = (xs: ReturnType<typeof lecture>[]) => buildUsual(xs.map((x) => x.task), xs.map((x) => x.session));
const next = { id: "new", title: "Lecture 20", subject_id: "phy", done: false, subtasks: [] };

describe("usual times", () => {
  it("knows the same kind of work by what comes before the number", () => {
    expect(seriesOf("Physics Lecture 12: Induction")).toBe("physics lecture");
    expect(seriesOf("محاضرة ٥٣")).toBe("محاضرة");
    expect(seriesOf("53rd session")).toBe("#rd session");
    expect(seriesOf("Read novel")).toBe("read novel");
  });

  it("stays quiet until three are finished", () => {
    expect(build([lecture(1, 100, 60), lecture(2, 110, 60)]).task(next)).toBeNull();
    const u = build([lecture(1, 100, 60), lecture(2, 110, 60), lecture(3, 200, 60)]);
    expect(u.part(next, "explanation  Video")).toMatchObject({ min: 110, low: 100, high: 200, times: 3 });
    expect(u.task(next)!.min).toBe(170);
  });

  it("leaves out unfinished work, other subjects and the task itself", () => {
    const xs = [lecture(1, 100, 60), lecture(2, 110, 60), lecture(3, 120, 60)];
    expect(build(xs).part(xs[0].task, "Classwork")).toBeNull();
    expect(build(xs).part({ ...next, subject_id: "math" }, "Classwork")).toBeNull();
    const open = lecture(3, 5, 60, { done: false, subtasks: [{ id: "v", title: "Explanation video", done: false }, { id: "w", title: "Classwork", done: true }] });
    const u = build([xs[0], xs[1], open]);
    expect(u.part(next, "Explanation video")).toBeNull();
    expect(u.part(next, "Classwork")!.times).toBe(3);
    expect(u.task(next)).toBeNull();
  });

  it("uses the subject when this kind of task is new", () => {
    expect(build([lecture(1, 100, 60), lecture(2, 110, 60), lecture(3, 120, 60)]).part({ ...next, title: "Revision 1" }, "Classwork")!.min).toBe(60);
  });

  it("says when it is getting faster", () => {
    expect(build([1, 2, 3, 4, 5, 6].map((n) => lecture(n, n < 4 ? 100 : 80, 30))).parts().find((p) => p.title === "Explanation video")!.change).toBe(-20);
  });

  it("speaks in round numbers", () => {
    expect([fmtUsual(108), fmtUsual(12), median([1, 9, 3, 4])]).toEqual(["1h 50m", "12m", 3.5]);
    const u = { min: 100, low: 1, high: 1, times: 3, change: null };
    expect([against(70, u), against(104, u), against(130, u), against(5, null)]).toEqual(["30m faster than usual", "about your usual time", "30m longer than usual", null]);
  });
});
