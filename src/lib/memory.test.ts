import { describe, expect, it } from "vitest";
import type { Mistake } from "@/lib/types";
import { graded, memoryOf } from "./memory";

const now = Date.parse("2026-12-28T12:00:00Z");
const ago = (days: number) => new Date(now - days * 86_400_000).toISOString();
const m = (status: Mistake["status"], review_count = 0, last_reviewed_at: string | null = null) => ({ status, review_count, last_reviewed_at });
const word = (x: ReturnType<typeof m>) => memoryOf(x, now).word;

describe("memory", () => {
  it("fills a step at a time", () => {
    let c = m("open");
    const words = [word(c)];
    for (let i = 0; i < 4; i++) words.push(word((c = graded(c, "good", false, now))));
    expect(words).toEqual(["New", "Faint", "Forming", "Clear", "By heart"]);
  });
  it("moves two steps on Easy, stays on Hard and empties on Again", () => {
    const c = m("reviewing", 1, ago(3));
    expect(["easy", "hard", "again"].map((g) => word(graded(c, g as "easy", false, now)))).toEqual(["Clear", "Faint", "Not yet"]);
  });
  it("wanes with time, and one right answer in practice fills it again", () => {
    expect([1, 29, 30, 60, 90, 400].map((d) => memoryOf(m("mastered", 4, ago(d)), now).lit)).toEqual([1, 1, 0.78, 0.5, 0.22, 0.22]);
    expect(word(graded(m("mastered", 0, ago(90)), "good", true, now))).toBe("By heart");
  });
  it("trusts a card marked by hand", () => {
    expect(word(m("mastered"))).toBe("By heart");
    expect(word(m("reviewing", 4, ago(1)))).toBe("Clear");
  });
});
