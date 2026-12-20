import { describe, expect, it } from "vitest";
import { clozeBlanks, clozePreviewMarkdown, matchClozeAnswer, parseCloze } from "./cloze";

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
