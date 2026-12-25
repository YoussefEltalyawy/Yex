import { afterEach, describe, expect, it } from "vitest";
import { fmtHour, fmtSpan, fmtTime, parseTime, setClockStyle, timeParts } from "./time";

afterEach(() => setClockStyle("12"));

describe("time of day", () => {
  it("writes 12-hour times", () => {
    expect(["00:05", "09:00", "12:00", "17:30", 1440].map(fmtTime)).toEqual(["12:05 AM", "9:00 AM", "12:00 PM", "5:30 PM", "12:00 AM"]);
    expect([fmtHour(1), fmtHour(12), fmtHour(23)]).toEqual(["1 AM", "12 PM", "11 PM"]);
    expect([fmtSpan(990, 1080), fmtSpan(690, 780), fmtSpan(1380, 1440)]).toEqual(["4:30 – 6:00 PM", "11:30 AM – 1:00 PM", "11:00 PM – 12:00 AM"]);
  });
  it("writes 24-hour times", () => {
    setClockStyle("24");
    expect([fmtTime("09:00"), fmtHour(17), fmtSpan(990, 1080), timeParts(1050)]).toEqual(["09:00", "17:00", "16:30 – 18:00", ["17:30", ""]]);
    expect(["5", "930", "17.30", "24"].map((s) => parseTime(s))).toEqual(["05:00", "09:30", "17:30", null]);
  });
  it("reads times typed any way", () => {
    expect(["5", "530", "9", "12", "05:00", "17:30", "5:30 PM", "8a", "12 am", "12pm"].map((s) => parseTime(s))).toEqual(["17:00", "17:30", "09:00", "12:00", "05:00", "17:30", "17:30", "08:00", "00:00", "12:00"]);
    expect(["13pm", "5:75", "x", ""].map((s) => parseTime(s))).toEqual([null, null, null, null]);
  });
  it("puts an end after its start", () => {
    expect([parseTime("9", "17:00"), parseTime("11", "09:00"), parseTime("1", "11:00"), parseTime("12", "22:00"), parseTime("12", "10:00")]).toEqual(["21:00", "11:00", "13:00", "00:00", "12:00"]);
  });
  it("reads times older iPhone versions stored", () => {
    expect(["9:00 AM", "12:15 am", "5:30 PM"].map((t) => fmtTime(t))).toEqual(["9:00 AM", "12:15 AM", "5:30 PM"]);
    expect(fmtTime("after school")).toBe("after school");
  });
  it("reads back what it writes", () => {
    for (const s of ["12", "24"] as const) {
      setClockStyle(s);
      for (let m = 0; m < 1440; m += 7) expect(fmtTime(parseTime(fmtTime(m))!)).toBe(fmtTime(m));
    }
  });
});
