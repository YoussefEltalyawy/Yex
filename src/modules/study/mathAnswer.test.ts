import { describe, expect, it } from "vitest";
import { previewLine, renderInlineMarkdown, renderMarkdown } from "@/ui/Markdown";
import { clozeBlanks, clozePreviewMarkdown, scoreClozeAnswer } from "./cloze";
import { renderLatex } from "@/ui/editor/math";
import { typedToLatex } from "./mathAnswer";

describe("typed math", () => {
  const half = "$\\frac{1}{2}\\sin 2\\theta$";
  it.each([
    ["1/2 sin 2θ", half],
    ["0.5sin(2theta)", half],
    ["(sin 2θ)/2", half],
    ["1/2 + 1/2 cos2θ", "$\\frac{1}{2} + \\frac{1}{2}\\cos 2\\theta$"],
    ["(1+cos 2θ)/2", "$\\frac{1}{2} + \\frac{1}{2}\\cos 2\\theta$"],
    ["csc²θ", "$\\csc^2\\theta$"],
    ["csc^2 θ", "$\\csc^2\\theta$"],
    ["1/cosθ", "$\\frac{1}{\\cos\\theta}$"],
    ["tanx+c", "$\\tan x + c$"],
    ["c + tan x", "$\\tan x + c$"],
    ["ln|sin x| + C", "$\\ln|\\sin x| + c$"],
    ["-cos(ax)/a + c", "$-\\frac{1}{a}\\cos(ax) + c$"],
    ["1/a ln|sec ax + tan ax| + c", "$\\frac{1}{a}\\ln|\\sec(ax) + \\tan(ax)| + c$"],
    ["√3/2", "$\\frac{\\sqrt{3}}{2}$"],
    ["H2O", "$\\ce{H2O}$"],
  ])("accepts %s", (typed, expected) => expect(scoreClozeAnswer(typed, expected)).toBe(1));

  it.each([
    ["1/2 cos 2θ", half, 0],
    ["1/a cos(ax) + c", "$-\\frac{1}{a}\\cos(ax) + c$", 0],
    ["ln|cos x| + c", "$\\ln|\\sin x| + c$", 0],
    ["tan x", "$\\tan x + c$", 0.5],
    ["ln(sin x) + c", "$\\ln|\\sin x| + c$", 0.5],
    ["((", half, 0],
    ["", half, 0],
  ])("scores %s", (typed, expected, score) => expect(scoreClozeAnswer(typed, expected)).toBe(score));

  it("draws what was typed as valid LaTeX", () => {
    expect(typedToLatex("1/2 sin 2θ")).toBe("\\frac{1}{2}\\sin 2\\theta ");
    for (const s of ["1/2 sin 2θ", "-cos(ax)/a + c", "ln|sin x| + c", "sin^2 θ", "x_1^2", "√(x+1)", "90°"]) expect(renderLatex(typedToLatex(s)!, false)).not.toContain("katex-error");
    expect(typedToLatex("منصوب")).toBeNull();
  });
});

describe("math in cards", () => {
  it("finds blanks whose answer holds braces", () => {
    expect(clozeBlanks("$\\sin\\theta\\cos\\theta = $ {{$\\frac{1}{2}\\sin 2\\theta$}}")).toEqual(["$\\frac{1}{2}\\sin 2\\theta$"]);
    expect(clozeBlanks("a {{$\\frac{a}{\\sqrt{x}}$}} b {{c}}")).toEqual(["$\\frac{a}{\\sqrt{x}}$", "c"]);
  });
  it("keeps formulas whole around a blank inside them", () => {
    expect(clozePreviewMarkdown("Then $x = {{2}}$ cm")).toBe("Then $x =$ ==$2$== cm");
    expect(clozePreviewMarkdown("$ {{a}} + b$".replace("$ ", "$"))).toBe("==$a$==$+ b$");
  });
  it("renders math with a space before the closing sign, but not prices", () => {
    expect(renderMarkdown("$\\cos^2\\theta = $ x")).toContain("katex");
    expect(renderInlineMarkdown("$\\frac{1}{a}\\ln|\\csc(ax) - \\cot(ax)| + c$")).toContain("katex");
    expect(renderInlineMarkdown("so $$x^2$$ here")).toContain("katex");
    expect(renderInlineMarkdown("costs $5 and $6")).not.toContain("katex");
    expect(renderInlineMarkdown("<b>x</b>")).not.toContain("<b>");
  });
  it("takes text direction from the words, not the formula", () => {
    expect(renderMarkdown("$x$ عدد حقيقي")).toContain('<p dir="rtl">');
  });
  it("previews one readable line", () => {
    expect(previewLine("![](a.png)\n## Find $x$\nmore")).toBe("Find $x$");
    expect(previewLine("![](a.png)")).toBe("Image question");
  });
});
