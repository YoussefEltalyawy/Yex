import { addDays, parseDate, toDateStr, today } from "./dates";
import type { Repeat, Task, Weekday } from "./types";

/** Saturday first, like every calendar in the app. `js` is Date.getDay(). */
export const WEEKDAYS: { key: Weekday; js: number; min: string; short: string; long: string }[] = [
  { key: "sat", js: 6, min: "Sa", short: "Sat", long: "Saturday" },
  { key: "sun", js: 0, min: "Su", short: "Sun", long: "Sunday" },
  { key: "mon", js: 1, min: "Mo", short: "Mon", long: "Monday" },
  { key: "tue", js: 2, min: "Tu", short: "Tue", long: "Tuesday" },
  { key: "wed", js: 3, min: "We", short: "Wed", long: "Wednesday" },
  { key: "thu", js: 4, min: "Th", short: "Thu", long: "Thursday" },
  { key: "fri", js: 5, min: "Fr", short: "Fri", long: "Friday" },
];

type RepeatFields = { repeat?: Repeat; repeat_days?: Weekday[] | null; due_date?: string | null };

/** The days a task repeats on, whichever way the rule is stored. A plain "weekly" follows its due day. */
export function repeatDays(t: RepeatFields): Weekday[] {
  switch (t.repeat) {
    case "daily":
      return WEEKDAYS.map((d) => d.key);
    case "weekdays":
      return WEEKDAYS.filter((d) => d.key !== "fri").map((d) => d.key);
    case "weekly": {
      if (t.repeat_days?.length) return WEEKDAYS.filter((d) => t.repeat_days!.includes(d.key)).map((d) => d.key);
      const js = parseDate(t.due_date ?? today()).getDay();
      return WEEKDAYS.filter((d) => d.js === js).map((d) => d.key);
    }
    default:
      return [];
  }
}

/** The stored rule for a set of days: none, every day, or weekly on those days. */
export function repeatRule(days: Weekday[]): { repeat: Repeat; repeat_days: Weekday[] } {
  if (!days.length) return { repeat: "none", repeat_days: [] };
  if (days.length === 7) return { repeat: "daily", repeat_days: [] };
  return { repeat: "weekly", repeat_days: WEEKDAYS.filter((d) => days.includes(d.key)).map((d) => d.key) };
}

/** "Every day", "Every Tuesday", "Tue and Sat", "Every day except Fri". */
export function repeatLabel(t: RepeatFields): string {
  const days = repeatDays(t);
  if (!days.length) return "Doesn't repeat";
  if (days.length === 7) return "Every day";
  const on = WEEKDAYS.filter((d) => days.includes(d.key));
  if (on.length === 1) return `Every ${on[0].long}`;
  if (on.length === 6) return `Every day except ${WEEKDAYS.find((d) => !days.includes(d.key))!.short}`;
  const names = on.map((d) => d.short);
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** First date on one of `days`, strictly after `from` (or from `from` itself with `inclusive`). */
export function nextOn(days: Weekday[], from: string, inclusive = false): string | null {
  const js = WEEKDAYS.filter((d) => days.includes(d.key)).map((d) => d.js);
  for (let i = inclusive ? 0 : 1; i <= 7; i++) {
    const d = addDays(parseDate(from), i);
    if (js.includes(d.getDay())) return toDateStr(d);
  }
  return null;
}

/** Due date of the occurrence created when `t` is completed now. Mirrors hooks::after_update: missed days are skipped. */
export function nextDue(t: Pick<Task, "repeat" | "repeat_days" | "due_date">, now = today()): string | null {
  const days = repeatDays(t);
  let next = nextOn(days, t.due_date ?? now);
  while (next && next < now) next = nextOn(days, next);
  return next;
}
