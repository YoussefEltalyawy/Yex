import { type PointerEvent as ReactPointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { addDays, fmtFullDate, fmtMinutes, parseDate, toDateStr, today, weekStart } from "@/lib/dates";
import { play } from "@/lib/sound";
import { cn, pageZoom } from "@/lib/utils";
import { WEEKDAYS } from "@/lib/repeat";
import { Card } from "@/ui/core";
import { MotionList, Slide } from "@/ui/Motion";
import { Chip } from "./blocks";
import { byDay, type CalItem } from "./data";
import type { ViewProps } from "./WeekView";

const LINE = 24;
const HEAD = 32;

interface Held {
  item: CalItem;
  x: number;
  y: number;
  /** Width of the chip, in CSS px, and where in it the pointer took hold. */
  w: number;
  dx: number;
  dy: number;
  date: string | null;
}

export function MonthView({ data, items, date, selected, onOpen, onDone, onDrop, onCreate, onDay, here }: ViewProps) {
  const month = date.slice(0, 7);
  const days = useMemo(() => {
    const start = weekStart(parseDate(`${month}-01`));
    const all = Array.from({ length: 42 }, (_, i) => toDateStr(addDays(start, i)));
    return all[35].slice(0, 7) === month ? all : all.slice(0, 35);
  }, [month]);
  const lists = useMemo(() => byDay(items), [items]);
  const focused = useMemo(() => {
    const m = new Map<string, number>();
    for (const b of data.bands) m.set(b.date, (m.get(b.date) ?? 0) + b.focused);
    return m;
  }, [data.bands]);

  // As many lines as really fit in a day.
  const box = useRef<HTMLDivElement>(null);
  const [tall, setTall] = useState(0);
  const rows = days.length / 7;
  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => setTall(el.clientHeight / rows);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [rows]);
  const fits = Math.max(1, Math.floor((tall - HEAD - 4) / LINE));

  const [held, setHeld] = useState<Held | null>(null);
  const stop = useRef<(() => void) | null>(null);
  /** Letting go over a day also counts as a click on it. */
  const dropped = useRef(false);
  useEffect(() => () => stop.current?.(), []);
  const grab = (e: ReactPointerEvent, item: CalItem) => {
    e.stopPropagation();
    if (e.button !== 0 || item.kind === "draft") return;
    const fixed = item.later || item.kind === "reviews" || item.kind === "win" || item.kind === "milestone";
    e.preventDefault();
    const r = e.currentTarget.getBoundingClientRect();
    const z = pageZoom();
    const from = { x: e.clientX, y: e.clientY };
    const base = { item, w: r.width / z, dx: (from.x - r.left) / z, dy: (from.y - r.top) / z };
    let cur: Held | null = null;
    const move = (ev: PointerEvent) => {
      if (fixed || (!cur && Math.hypot(ev.clientX - from.x, ev.clientY - from.y) < 5)) return;
      const cell = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-day]");
      cur = { ...base, x: ev.clientX / z, y: ev.clientY / z, date: cell?.dataset.day ?? null };
      setHeld(cur);
    };
    const end = () => {
      stop.current = null;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("keydown", key, true);
      document.documentElement.classList.remove("cal-dragging");
      setHeld(null);
    };
    const up = (ev: PointerEvent) => {
      const drop = cur;
      end();
      dropped.current = !!drop;
      window.setTimeout(() => (dropped.current = false));
      if (!drop) onOpen(item);
      else if (drop.date && drop.date !== item.date) {
        play("click");
        onDrop(item, { date: drop.date, start: item.start, minutes: item.minutes }, { x: ev.clientX, y: ev.clientY }, false);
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
    if (!fixed) document.documentElement.classList.add("cal-dragging");
  };

  const now = today();
  return (
    <Card className="flex min-h-0 flex-1 flex-col overflow-hidden p-px">
      <div className="grid h-8 shrink-0 grid-cols-7 border-b border-stroke text-xs font-medium text-fg-3">
        {WEEKDAYS.map((d) => (
          <div key={d.key} className="flex items-center pl-3">
            {d.short}
          </div>
        ))}
      </div>
      <div ref={box} className="min-h-0 flex-1 overflow-hidden">
        <Slide id={month} className="h-full">
          <div className="grid h-full grid-cols-7" style={{ gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`, height: tall ? tall * rows : undefined }}>
            {days.map((d, i) => {
              const list = lists[d] ?? [];
              const shown = list.length > fits ? list.slice(0, fits - 1) : list;
              const outside = d.slice(0, 7) !== month;
              return (
                <div
                  key={d}
                  data-day={d}
                  onClick={() => !dropped.current && onCreate({ date: d, start: null, minutes: 60 })}
                  className={cn(
                    "min-w-0 overflow-hidden px-1 transition-colors duration-150",
                    i % 7 > 0 && "border-l border-stroke",
                    i > 6 && "border-t border-stroke",
                    held?.date === d ? "bg-accent-soft" : i % 7 === 6 && "bg-[rgb(var(--fg-rgb)/0.018)]",
                  )}
                >
                  <div className="flex items-center justify-between pl-1 pr-1" style={{ height: HEAD }}>
                    <button
                      title={`Open ${fmtFullDate(parseDate(d))}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDay(d);
                      }}
                      key={d === now ? here : 0}
                      className={cn(here > 0 && d === now && "cal-here", "grid h-6 min-w-6 place-items-center rounded-lg px-1 text-sm font-semibold tabular transition-colors", d === now ? "bg-accent text-accent-fg" : cn("hover:bg-hover", outside ? "text-fg-4" : "text-fg-2"))}
                    >
                      {Number(d.slice(8))}
                    </button>
                    {(focused.get(d) ?? 0) >= 1 && <span className="text-2xs text-fg-4 tabular">{fmtMinutes(focused.get(d)!)}</span>}
                  </div>
                  <div className={cn("transition-opacity", outside && "opacity-55")}>
                    <MotionList>
                      {shown.map((item) => (
                        <div key={item.key} className="pb-0.5" data-draft={item.kind === "draft" || undefined} onClick={(e) => e.stopPropagation()}>
                          <Chip
                            item={item}
                            time
                            selected={selected === item.key}
                            className={cn(held?.item.key === item.key && "opacity-35")}
                            onPointerDown={(e) => grab(e, item)}
                            onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && onOpen(item)}
                            onDone={item.kind === "task" ? (done) => onDone(item, done) : undefined}
                          />
                        </div>
                      ))}
                    </MotionList>
                    {shown.length < list.length && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onDay(d);
                        }}
                        className="h-[22px] rounded-md px-1.5 text-2xs font-medium text-fg-3 transition-colors hover:bg-hover hover:text-fg"
                      >
                        {list.length - shown.length} more
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </Slide>
      </div>
      {held &&
        createPortal(
          <div data-live className="pointer-events-none fixed z-50" style={{ left: held.x - held.dx, top: held.y - held.dy, width: held.w }}>
            <Chip item={held.item} time className="cal-in" />
          </div>,
          document.body,
        )}
    </Card>
  );
}
