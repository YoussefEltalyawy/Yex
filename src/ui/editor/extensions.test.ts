import { describe, expect, it } from "vitest";
import { detectDir, isHexColor, normalizeTint, parseCallout } from "./dir";

describe("detectDir", () => {
  it("detects Arabic RTL text", () => {
    expect(detectDir("مرحبا بالعالم")).toBe("rtl");
    expect(detectDir("123. قانون نيوتن")).toBe("rtl");
  });

  it("detects English LTR text", () => {
    expect(detectDir("Hello world")).toBe("ltr");
    expect(detectDir("42 Newton's second law")).toBe("ltr");
  });

  it("handles mixed text by first strong character", () => {
    expect(detectDir("قانون Ohm's law")).toBe("rtl");
    expect(detectDir("Ohm's law قانون أوم")).toBe("ltr");
  });

  it("returns null for empty or neutral strings", () => {
    expect(detectDir("")).toBeNull();
    expect(detectDir("   ")).toBeNull();
    expect(detectDir("12345 !?-")).toBeNull();
    expect(detectDir(null)).toBeNull();
  });
});

describe("isHexColor", () => {
  it("accepts 6-digit hex colors", () => {
    expect(isHexColor("#e11d48")).toBe(true);
    expect(isHexColor("#14B8A6")).toBe(true);
  });

  it("rejects named colors, shorthand hex, and invalid strings", () => {
    expect(isHexColor("sky")).toBe(false);
    expect(isHexColor("#fff")).toBe(false);
    expect(isHexColor("rgb(0,0,0)")).toBe(false);
    expect(isHexColor(null)).toBe(false);
    expect(isHexColor("")).toBe(false);
  });
});

describe("parseCallout", () => {
  it("parses a header alone on its line", () => {
    expect(parseCallout("> [!tip]\n> Remember this\nafter")).toEqual({ raw: "> [!tip]\n> Remember this\n", tint: "mint", body: "Remember this" });
  });

  it("keeps a same-line title as a bold first line (agents write this)", () => {
    expect(parseCallout("> [!warning] Common trap\n> Units!")?.body).toBe("**Common trap**\nUnits!");
    expect(parseCallout("> [!NOTE] Only a title")).toMatchObject({ tint: "sky", body: "**Only a title**" });
  });

  it("accepts Obsidian fold markers, tint keys and unknown types", () => {
    expect(parseCallout("> [!example]- Worked example\n> x = 2")?.tint).toBe("lilac");
    expect(parseCallout("> [!rose]\n> hi")?.tint).toBe("rose");
    expect(normalizeTint("whatever")).toBe("sky");
  });

  it("ignores text that is not a callout", () => {
    expect(parseCallout("[!tip] not in a quote")).toBeNull();
    expect(parseCallout("> plain quote")).toBeNull();
  });
});
