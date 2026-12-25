/** How times of day are written. They are always stored as 24-hour "HH:MM". */
export type ClockStyle = "12" | "24";

const KEY = "yex-clock";
let style: ClockStyle = typeof localStorage !== "undefined" && localStorage.getItem(KEY) === "24" ? "24" : "12";
export const clockStyle = () => style;
/** Goes through the store's `setClock`, so what is on screen follows. */
export function setClockStyle(s: ClockStyle) {
  style = s;
  if (typeof localStorage !== "undefined") localStorage.setItem(KEY, s);
}

const pad = (n: number) => String(n).padStart(2, "0");
/** "17:30" → 1050. Also reads "9:00 AM", which older iPhone versions stored; NaN for other words. */
export function minutesOf(t: string) {
  const m = t.trim().match(/^(\d{1,2})(?::(\d{1,2}))?(?::\d+)?\s*(am|pm)?$/i);
  if (!m) return NaN;
  const h = m[3] ? (Number(m[1]) % 12) + (m[3].toLowerCase() === "pm" ? 12 : 0) : Number(m[1]);
  return h * 60 + Number(m[2] ?? 0);
}
const split = (t: string | number) => {
  const m = typeof t === "number" ? Math.round(t) : minutesOf(t);
  return [Math.floor(m / 60), m % 60];
};
const half = (h: number) => (h % 24 < 12 ? "AM" : "PM");

/** "17:30" or 1050 → ["5:30", "PM"], or ["17:30", ""] on a 24-hour clock. */
export function timeParts(t: string | number): [string, string] {
  const [h, m] = split(t);
  if (Number.isNaN(h)) return [String(t), ""];
  return style === "24" ? [`${pad(h)}:${pad(m)}`, ""] : [`${h % 12 || 12}:${pad(m)}`, half(h)];
}
/** "17:30" or 1050 → "5:30 PM". */
export const fmtTime = (t: string | number) => timeParts(t).filter(Boolean).join(" ");
/** 17 → "5 PM", for the side of the calendar. */
export const fmtHour = (h: number) => (style === "24" ? `${pad(h)}:00` : `${h % 12 || 12} ${half(h)}`);
/** "4:30 – 6:00 PM": AM or PM is said once when both share it. */
export function fmtSpan(from: number, to: number) {
  const [a, x] = timeParts(from);
  const [b, y] = timeParts(to);
  return `${a}${x && x !== y ? ` ${x}` : ""} – ${b}${y && ` ${y}`}`;
}

/**
 * "9" → 09:00, "930" → 09:30, "17.30" → 17:30, "5:30 pm" → 17:30; null if not a time.
 * On a 12-hour clock a bare 1 to 8 is the afternoon, as in quick add. An end time takes `after`, its start, and means the next such hour.
 */
export function parseTime(s: string, after?: string): string | null {
  const t = s.trim().toLowerCase();
  const m = t.match(/^(\d{1,2})(?:[:.\s](\d{1,2})|(\d{2}))?\s*(am?|pm?)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? m[3] ?? 0);
  if (min > 59) return null;
  const at = (h: number) => `${pad(h)}:${pad(min)}`;
  if (m[4]) return h >= 1 && h <= 12 ? at((h % 12) + (m[4][0] === "p" ? 12 : 0)) : null;
  if (h > 23) return null;
  if (style === "12" && h >= 1 && h <= 12 && m[1][0] !== "0") {
    if (after) {
      const early = at(h % 12);
      const late = at((h % 12) + 12);
      return early > after ? early : late > after || h !== 12 ? late : early;
    }
    if (h <= 8) h += 12;
  }
  return at(h);
}
