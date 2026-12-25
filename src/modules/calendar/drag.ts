import { type PointerEvent as ReactPointerEvent, type RefObject, useEffect, useRef, useState } from "react";
import { DAY_MIN } from "@/lib/calendar";
import { play } from "@/lib/sound";
import { pageZoom } from "@/lib/utils";
import type { CalItem } from "./data";

/** Height of an hour, in CSS px. */
export const HOUR = 52;
const SNAP = 15;
const snap = (m: number, step = SNAP) => Math.round(m / step) * step;
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));

export interface Place {
  date: string;
  start: number | null;
  minutes: number;
}
export interface Drag extends Place {
  key: string;
  mode: "move" | "resize" | "create";
  item?: CalItem;
}

interface Options {
  days: string[];
  /** The hour grid, a column per day, and the box they scroll in. */
  grid: RefObject<HTMLElement | null>;
  scroller: RefObject<HTMLElement | null>;
  onOpen: (item: CalItem) => void;
  onDrop: (item: CalItem, to: Place, point: { x: number; y: number }, resized: boolean) => void;
  onCreate: (at: Place) => void;
}

/** Pointer work for the week and the day: move and resize blocks, draw new ones. A press that doesn't move is a click. */
export function useWeekDrag(options: Options) {
  const o = useRef(options);
  o.current = options;
  const [drag, setDrag] = useState<Drag | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const begin = (e: ReactPointerEvent, mode: Drag["mode"], item?: CalItem) => {
    if (e.button !== 0 || stop.current) return;
    // Keeps the text under the pointer from being selected, so what was being typed in has to be left by hand.
    e.preventDefault();
    e.stopPropagation();
    (document.activeElement as HTMLElement | null)?.blur();
    const at = (x: number, y: number) => {
      const r = o.current.grid.current!.getBoundingClientRect();
      const day = clamp(Math.floor((x - r.left) / (r.width / o.current.days.length)), 0, o.current.days.length - 1);
      return { date: o.current.days[day], min: ((y - r.top) / (HOUR * pageZoom())) * 60 };
    };
    const from = at(e.clientX, e.clientY);
    const origin = { x: e.clientX, y: e.clientY };
    const grabbed = item?.start != null ? from.min - item.start : Math.min(15, (item?.minutes ?? 30) / 2);
    const pointer = { ...origin };
    let cur: Drag | null = null;
    let raf = 0;

    const compute = (): Drag => {
      const p = at(pointer.x, pointer.y);
      if (mode === "create") {
        const a = Math.floor(from.min / SNAP) * SNAP;
        const b = clamp(snap(p.min), 0, DAY_MIN);
        return { key: "new", mode, date: from.date, start: Math.min(a, b), minutes: Math.max(SNAP, Math.abs(b - a)) };
      }
      if (mode === "resize") return { key: item!.key, mode, item, date: item!.date, start: item!.start, minutes: clamp(snap(p.min - item!.start!), SNAP, DAY_MIN - item!.start!) };
      const above = pointer.y < o.current.scroller.current!.getBoundingClientRect().top;
      return { key: item!.key, mode, item, date: p.date, start: above ? null : clamp(snap(p.min - grabbed), 0, DAY_MIN - Math.min(item!.minutes, DAY_MIN)), minutes: item!.minutes };
    };
    const update = () => {
      const next = compute();
      if (cur && cur.date === next.date && cur.start === next.start && cur.minutes === next.minutes) return;
      cur = next;
      setDrag(next);
    };
    /** Near the top or bottom edge the day scrolls along. Runs only while a block is being held there. */
    const edge = () => {
      raf = 0;
      const box = o.current.scroller.current;
      if (!box || !cur) return;
      const r = box.getBoundingClientRect();
      const room = 36 * pageZoom();
      const by = pointer.y > r.bottom - room ? pointer.y - r.bottom + room : mode !== "move" || cur.start != null ? Math.min(0, pointer.y - r.top - room) : 0;
      if (!by || pointer.y < r.top) return;
      const before = box.scrollTop;
      box.scrollTop += clamp(by / 4, -10, 10);
      if (box.scrollTop === before) return;
      update();
      raf = requestAnimationFrame(edge);
    };
    const move = (ev: PointerEvent) => {
      pointer.x = ev.clientX;
      pointer.y = ev.clientY;
      if (!cur && Math.hypot(pointer.x - origin.x, pointer.y - origin.y) < 5) return;
      update();
      if (!raf) raf = requestAnimationFrame(edge);
    };
    const end = () => {
      stop.current = null;
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("keydown", key, true);
      document.documentElement.classList.remove("cal-dragging");
      setDrag(null);
    };
    const up = (ev: PointerEvent) => {
      const drop = cur;
      end();
      if (!drop) {
        if (item) o.current.onOpen(item);
        else o.current.onCreate({ date: from.date, start: clamp(Math.floor(from.min / 30) * 30, 0, DAY_MIN - 60), minutes: 60 });
      } else if (!item) o.current.onCreate(drop);
      else if (drop.date !== item.date || drop.start !== item.start || drop.minutes !== item.minutes) {
        play("click");
        o.current.onDrop(item, drop, { x: ev.clientX, y: ev.clientY }, mode === "resize");
      }
    };
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.stopPropagation();
      end();
    };
    stop.current = end;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", end);
    window.addEventListener("keydown", key, true);
    document.documentElement.classList.add("cal-dragging");
  };

  return { drag, begin };
}
