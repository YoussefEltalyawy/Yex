import { describe, expect, it } from "vitest";
import { clozeBlanks, clozeOrder, clozePreviewMarkdown, matchClozeAnswer, parseCloze, scoreClozeAnswer } from "./cloze";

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

describe("phrases and equations", () => {
  const both = "$X_L = X_C$, thus $Z = R$";
  it.each([
    ["impedance is minimum", "the impedance is minimum", 1],
    ["phase angle zero", "the phase angle is zero", 1],
    ["impedance is minimum", "the current is maximum", 0],
    ["Vrms", "$V_{rms}$", 1],
    ["1/2x", "$\\frac{1}{2x}$", 0],
    ["XL = XC", "$X_L = X_C$", 1],
    ["XC=XL", "$X_L = X_C$", 1],
    ["XL = R", "$X_L = X_C$", 0],
    ["XL = XC, thus Z = R", both, 1],
    ["Z=R and XC = XL", both, 1],
    ["XL = XC", both, 0.5],
    ["y = 2x", "$y = x + x$", 1],
    ["impedance Z is minimum", "the impedance $Z$ is minimum", 1],
    ["slope is x", "slope is $-x$", 0],
  ])("%s for %s scores %d", (typed, expected, score) => expect(scoreClozeAnswer(typed, expected)).toBe(score));
});

describe("any order", () => {
  const exp = ["maximum current", "minimum impedance", "$X_L = X_C$", "in phase"];
  const total = (typed: string[], e = exp) => clozeOrder(typed, e, true).reduce((a, j, i) => a + scoreClozeAnswer(typed[i] ?? "", e[j]), 0);

  it("keeps every answer in its own blank unless asked", () => {
    expect(clozeOrder([...exp].reverse(), exp, false)).toEqual([0, 1, 2, 3]);
  });

  it("accepts the answers in any blank", () => {
    expect(clozeOrder(["in phase", "maximum current", "minimum impedance", "X_L = X_C"], exp, true)).toEqual([3, 0, 1, 2]);
    expect(total(["in phase", "maximum current", "minimum impedance", "X_L = X_C"])).toBe(4);
  });

  it("counts a repeated answer once and leaves the missed ones in the other blanks", () => {
    expect(total(["Fe", "Fe", ""], ["Cu", "Fe", "Zn"])).toBe(1);
    expect(clozeOrder(["Zn", "", ""], ["Cu", "Fe", "Zn"], true)).toEqual([2, 1, 0]);
  });

  it("finds the best total, not the first match", () => {
    expect(total(["current", "maximum current"], ["maximum current", "current"])).toBe(2);
    expect(total(["a, b", "a"], ["a, b", "a, c"])).toBe(1.5);
  });

  it("stays in place on a tie", () => {
    expect(clozeOrder(["Fe", "", "Fe"], ["Fe", "Cu", "Fe"], true)).toEqual([0, 1, 2]);
  });
});
