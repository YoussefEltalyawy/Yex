import { describe, expect, it } from "vitest";
import { parseQuickTask } from "@/modules/tasks/parse";
import { parseDate, shiftDate, today } from "./dates";
import { nextDue, nextOn, repeatDays, repeatLabel, repeatRule } from "./repeat";
import type { Weekday } from "./types";

// 2026-12-22 is a Tuesday.
const task = (repeat: "daily" | "weekdays" | "weekly", repeat_days: Weekday[], due_date: string | null) => ({ repeat, repeat_days, due_date });

describe("repeat", () => {
  it("alternates between the chosen days", () => {
    expect(nextDue(task("weekly", ["tue", "sat"], "2026-12-22"), "2026-12-22")).toBe("2026-12-26");
    expect(nextDue(task("weekly", ["tue", "sat"], "2026-12-26"), "2026-12-26")).toBe("2026-12-29");
  });
  it("skips missed days but keeps today", () => {
    expect(nextDue(task("weekly", ["tue", "sat"], "2026-12-05"), "2026-12-22")).toBe("2026-12-22");
  });
  it("keeps the old rules working", () => {
    expect(nextDue(task("weekly", [], "2026-12-22"), "2026-12-22")).toBe("2026-12-29");
    expect(nextDue(task("weekdays", [], "2026-12-24"), "2026-12-24")).toBe("2026-12-26");
    expect(nextDue(task("daily", [], "2026-12-22"), "2026-12-22")).toBe("2026-12-23");
    expect(repeatDays(task("weekly", [], "2026-12-22"))).toEqual(["tue"]);
  });
  it("stores and names a set of days", () => {
    expect(repeatRule(["tue", "sat"])).toEqual({ repeat: "weekly", repeat_days: ["sat", "tue"] });
    expect(repeatRule(["sat", "sun", "mon", "tue", "wed", "thu", "fri"]).repeat).toBe("daily");
    expect(repeatRule([]).repeat).toBe("none");
    expect(repeatLabel(task("weekly", ["tue", "sat"], null))).toBe("Sat and Tue");
    expect(repeatLabel(task("weekly", ["tue"], null))).toBe("Every Tuesday");
    expect(repeatLabel(task("weekdays", [], null))).toBe("Every day except Fri");
    expect(nextOn([], "2026-12-22")).toBeNull();
  });
  it("parses days in quick add", () => {
    const p = parseQuickTask("Physics lecture 12 every tuesday and sat 1h");
    expect(p).toMatchObject({ title: "Physics lecture 12", repeat: "weekly", repeat_days: ["sat", "tue"], estimate_min: 60 });
    expect(p.due_date! >= today()).toBe(true);
    expect([2, 6]).toContain(parseDate(p.due_date!).getDay());
    expect(parseQuickTask("Read every day")).toMatchObject({ title: "Read", repeat: "daily" });
    expect(parseQuickTask("Physics sheet at 5pm 45m")).toMatchObject({ title: "Physics sheet", due_time: "17:00", due_date: today(), estimate_min: 45 });
    expect(parseQuickTask("Revise limits tomorrow 17:30")).toMatchObject({ title: "Revise limits", due_time: "17:30", due_date: shiftDate(today(), 1) });
    expect(parseQuickTask("Call at 4")).toMatchObject({ title: "Call", due_time: "16:00" });
    expect(parseQuickTask("Read page 5 for 30 min")).toEqual({ title: "Read page 5 for", estimate_min: 30 });
    expect(parseQuickTask("Watch every monster film").repeat).toBeUndefined();
  });
});
