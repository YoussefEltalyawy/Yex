import { describe, expect, it } from "vitest";
import { clozeBlanks, clozePreviewMarkdown, matchClozeAnswer, parseCloze, scoreClozeAnswer } from "./cloze";

describe("cloze helpers", () => {
  it("parses multiple blanks preserving surrounding text", () => {
    const parts = parseCloze("Catalyst is {{Fe}} and oxide is {{Fe2O3}}.");
    expect(parts).toEqual([
      { kind: "text", value: "Catalyst is " },
      { kind: "blank", answer: "Fe", index: 0 },
      { kind: "text", value: " and oxide is " },
      { kind: "blank", answer: "Fe2O3", index: 1 },
      { kind: "text", value: "." },
    ]);
    expect(clozeBlanks("Catalyst is {{Fe}} and oxide is {{Fe2O3}}.")).toEqual(["Fe", "Fe2O3"]);
  });

  it("handles Arabic cloze blanks", () => {
    const src = "الحال وصف نكرة {{منصوب}} وصاحبه {{معرفة}}.";
    expect(clozeBlanks(src)).toEqual(["منصوب", "معرفة"]);
    expect(clozePreviewMarkdown(src)).toBe("الحال وصف نكرة ==منصوب== وصاحبه ==معرفة==.");
  });

  it("matches typed answers ignoring case and extra whitespace", () => {
    expect(matchClozeAnswer("  fe  ", "Fe")).toBe(true);
    expect(matchClozeAnswer("iron   oxide", "Iron oxide")).toBe(true);
    expect(matchClozeAnswer("", "Fe")).toBe(false);
    expect(matchClozeAnswer("Cu", "Fe")).toBe(false);
  });
});

describe("forgiving cloze scoring", () => {
  const exp = "جَعَلَ، اتَّخَذَ";
  it("ignores harakat and accepts any separator between listed items", () => {
    expect(scoreClozeAnswer("جعل و اتخذ", exp)).toBe(1);
    expect(scoreClozeAnswer("جعل، اتخذ", exp)).toBe(1);
    expect(scoreClozeAnswer("جعل,اتخذ", exp)).toBe(1);
    expect(scoreClozeAnswer("جعل واتخذ", exp)).toBe(1);
    expect(scoreClozeAnswer("اتخذ و جعل", exp)).toBe(1); // order doesn't matter
  });

  it("gives partial credit for half an answer", () => {
    expect(scoreClozeAnswer("جعل", exp)).toBe(0.5);
    expect(scoreClozeAnswer("the mitochondria", "the mitochondria of the cell")).toBeGreaterThan(0);
    expect(scoreClozeAnswer("Fe, Cu", "Fe, Cu, Zn, Ni")).toBe(0.5);
  });

  it("forgives small typos on longer words and letter variants", () => {
    expect(scoreClozeAnswer("photosynthesys", "photosynthesis")).toBe(1);
    expect(scoreClozeAnswer("اسماء", "أسماء")).toBe(1);
    expect(scoreClozeAnswer("مدرسه", "مدرسة")).toBe(1);
    expect(scoreClozeAnswer("مستشفى", "مستشفي")).toBe(1);
    expect(scoreClozeAnswer("٣٫٥", "3.5")).toBe(1);
  });

  it("still marks genuinely wrong answers wrong", () => {
    expect(scoreClozeAnswer("Cu", "Fe")).toBe(0);
    expect(scoreClozeAnswer("", "Fe")).toBe(0);
    expect(scoreClozeAnswer("ظن", exp)).toBe(0);
    expect(scoreClozeAnswer("3.6", "3.5")).toBe(0);
  });
});
