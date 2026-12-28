import { expect, test } from "vitest";
import { listDir } from "./dir";

test("a list reads the way most of its lines do", () => {
  expect(listDir(["المصدر الصريح", "Homework", "تدريبات النحو"], "Lecture 3")).toBe("rtl");
  expect(listDir(["Explanation video", "Homework", "تدريبات"], "النحو")).toBe("ltr");
});

test("a tie or an empty list follows the title", () => {
  expect(listDir(["Homework", "تدريبات"], "النحو")).toBe("rtl");
  expect(listDir([], "النحو")).toBe("rtl");
  expect(listDir(["1", "2"], null)).toBe("ltr");
});
