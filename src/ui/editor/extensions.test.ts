import { describe, expect, it } from "vitest";
import { detectDir, isHexColor } from "./dir";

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
