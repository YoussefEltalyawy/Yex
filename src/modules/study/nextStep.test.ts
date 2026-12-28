import { describe, expect, it } from "vitest";
import { countDeck, nextStep } from "./nextStep";

const T = "2026-12-28";
const it_ = (status: string, next_review_at: string | null) => ({ status, next_review_at });

describe("nextStep", () => {
  it("counts due by date, and only what isn't mastered", () => {
    const deck = [it_("reviewing", T), it_("open", null), it_("reviewing", "2026-12-31"), it_("mastered", "2020-01-01"), it_("reviewing", `${T}T09:00:00Z`)];
    expect(countDeck(deck, T)).toEqual({ due: 3, open: 4, mastered: 1 });
  });
  it("reviews what is due, then studies the rest, then practises", () => {
    expect(nextStep({ due: 3, open: 12, mastered: 16 })).toMatchObject({ label: "Review · 3", params: {} });
    expect(nextStep({ due: 0, open: 12, mastered: 16 })).toMatchObject({ label: "Study all · 12", params: { all: "1" } });
    expect(nextStep({ due: 0, open: 0, mastered: 16 })).toMatchObject({ label: "Practice again", params: { practice: "1" } });
    expect(nextStep({ due: 0, open: 0, mastered: 0 })).toBeNull();
  });
  it("practises while looking at the mastered ones", () => {
    expect(nextStep({ due: 3, open: 12, mastered: 1 }, true)?.kind).toBe("practice");
    expect(nextStep({ due: 3, open: 12, mastered: 0 }, true)?.kind).toBe("review");
  });
});
