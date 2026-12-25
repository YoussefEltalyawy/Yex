import { addDays, toDateStr, weekStart } from "@/lib/dates";
import { nextOn, repeatRule } from "@/lib/repeat";
import type { Priority, Repeat, Subject, Weekday } from "@/lib/types";

export interface ParsedTask {
  title: string;
  due_date?: string | null;
  due_time?: string;
  priority?: Priority;
  estimate_min?: number;
  repeat?: Repeat;
  repeat_days?: Weekday[];
  subject_id?: string;
}

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const DAY = "(?:sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)s?";
const EVERY_DAYS = new RegExp(`\\s(?:every|each)\\s+(${DAY}(?:(?:\\s*[,&]\\s*(?:and\\s+)?|\\s+and\\s+|\\s+)${DAY})*)\\s`, "i");

/**
 * Quick-add syntax: "Solve limits sheet tomorrow 45m !high #math every day".
 * Tokens: 5pm, 5:30 pm, 17:00 or "at 5" (a study day has no 5 in the morning, so a bare 1 to 8 is the afternoon), today/tomorrow/tmr/weekday names/next week, 30m/1h/1.5h, !high !med !low (or !!! / !!), #subject, daily/every day/weekly, every tue and sat.
 */
export function parseQuickTask(input: string, subjects: Subject[] = []): ParsedTask {
  let s = ` ${input} `;
  const out: ParsedTask = { title: "" };
  const take = (re: RegExp, fn: (m: RegExpMatchArray) => void) => {
    const m = s.match(re);
    if (m) {
      fn(m);
      s = s.replace(m[0], " ");
    }
  };
  const now = new Date();
  take(EVERY_DAYS, (m) => {
    const days = m[1].toLowerCase().split(/[\s,&]+/).filter((w) => w !== "and").map((w) => w.slice(0, 3) as Weekday);
    Object.assign(out, repeatRule(days));
    out.due_date = nextOn(days, toDateStr(now), true);
  });
  take(/\s(today|tod)\s/i, () => (out.due_date = toDateStr(now)));
  take(/\s(tomorrow|tmr|tmrw)\s/i, () => (out.due_date = toDateStr(addDays(now, 1))));
  take(/\snext week\s/i, () => (out.due_date = toDateStr(addDays(weekStart(now), 7))));
  take(/\s(?:on\s)?(sun|mon|tue|wed|thu|fri|sat)[a-z]*\s/i, (m) => {
    const target = DAYS.indexOf(m[1].toLowerCase());
    const diff = (target - now.getDay() + 7) % 7 || 7;
    out.due_date = toDateStr(addDays(now, diff));
  });
  const time = (h: number, m: number) => h < 24 && m < 60 && (out.due_time = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
  take(/\s(?:at\s)?(1[0-2]|0?[1-9])(?::([0-5]\d))?\s?(am|pm)\s/i, (m) => time((Number(m[1]) % 12) + (m[3].toLowerCase() === "pm" ? 12 : 0), Number(m[2] ?? 0)));
  if (!out.due_time) take(/\s(?:at\s)?([01]?\d|2[0-3]):([0-5]\d)\s/, (m) => time(Number(m[1]), Number(m[2])));
  if (!out.due_time) take(/\sat\s(1?\d|2[0-3])\s/i, (m) => time(Number(m[1]) + (Number(m[1]) >= 1 && Number(m[1]) <= 8 ? 12 : 0), 0));
  take(/\s(\d+(?:\.\d+)?)\s?(h|hr|hrs|hours?)\s/i, (m) => (out.estimate_min = Math.round(parseFloat(m[1]) * 60)));
  take(/\s(\d+)\s?(m|min|mins|minutes?)\s/i, (m) => (out.estimate_min = parseInt(m[1])));
  take(/\s(!high|!h|!!!)\s/i, () => (out.priority = "high"));
  take(/\s(!medium|!med|!m|!!)\s/i, () => (out.priority = "medium"));
  take(/\s(!low|!l|!)\s/i, () => (out.priority = "low"));
  take(/\s(daily|every ?day)\s/i, () => (out.repeat = "daily"));
  take(/\s(weekly|every ?week)\s/i, () => (out.repeat = "weekly"));
  take(/\s#([^\s#]+)\s/, (m) => {
    const q = m[1].toLowerCase();
    const hit = subjects.find((x) => x.name.toLowerCase().startsWith(q));
    if (hit) out.subject_id = hit.id;
  });
  // A time is a time today, unless another day was named.
  if (out.due_time) out.due_date ??= toDateStr(now);
  out.title = s.replace(/\s+/g, " ").trim();
  return out;
}
