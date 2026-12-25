import { CaretDownIcon, FeatherIcon } from "@phosphor-icons/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { DAY_MIN, type FocusBand, fmtRange, layoutDay } from "@/lib/calendar";
import { fmtFullDate, fmtMinutes, formatDate, parseDate, shiftDate, today } from "@/lib/dates";
import { navigate } from "@/lib/store";
import { fmtHour, timeParts } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useNow } from "@/modules/focus/hooks";
import { useTimer } from "@/modules/focus/timer";
import { Card, Icon } from "@/ui/core";
import { Slide, useLeaving, usePresence } from "@/ui/Motion";
import { Block, Chip } from "./blocks";
import type { CalendarData, CalItem } from "./data";
import { type Drag, HOUR, type Place, useWeekDrag } from "./drag";

export interface ViewProps {
  data: CalendarData;
  items: CalItem[];
  /** Any day of the week or month on show. */
  date: string;
  selected: string | null;
  onOpen: (item: CalItem) => void;
  onDone: (item: CalItem, done: boolean) => void;
  onDrop: (item: CalItem, to: Place, point: { x: number; y: number }, resized: boolean) => void;
  onCreate: (at: Place) => void;
  /** Opens a day on its own. */
  onDay: (date: string) => void;
  /** Changes when Today is pressed, so today can show itself; 0 in between. */
  here: number;
}

const GUTTER = "w-[52px] shrink-0";
const ROW = 25;
const FEW = 3;
const OUT_MS = 150;
const pct = (n: number, of: number) => `${(n / of) * 100}%`;
/** Untimed things per row: a day on its own has room for three side by side. */
const abreast = (days: string[]) => (days.length === 1 ? 3 : 1);
/** On its own a day names what was studied, to the right of what was planned. */
const PLAN = 0.6;

/** Where the live session is, so the day fills in while the timer runs. */
function useLiveBand(): FocusBand | null {
  const running = useTimer((s) => s.status !== "idle" && s.phase === "focus");
  const started = useTimer((s) => s.sessionStartedAt);
  const subject_id = useTimer((s) => s.subjectId);
  const task_id = useTimer((s) => s.taskId);
  const now = useNow(30_000, running);
  if (!running || !started) return null;
  const at = new Date(started);
  const start = at.getHours() * 60 + at.getMinutes();
  const minutes = Math.min(DAY_MIN - start, Math.max(4, (now - at.getTime()) / 60_000));
  return { key: "live", date: today(), start, minutes, focused: minutes, subject_id, task_id };
}

/** The days of the week. Pressing one opens it; pressing the open one goes back to the week. */
function DayHeads({ days, data, bands, open, onDay, here }: { days: string[]; data: CalendarData; bands: FocusBand[]; open: string | null; onDay: (d: string) => void; here: number }) {
  const now = today();
  const last = useRef(open);
  if (open) last.current = open;
  const at = last.current ? days.indexOf(last.current) : -1;
  return (
    <div className="relative grid h-[52px] grid-cols-7">
      {at >= 0 && <div className={cn("absolute inset-y-1.5 rounded-xl bg-selected transition-[left,opacity,scale] duration-[240ms] ease-out", !open && "scale-95 opacity-0")} style={{ left: `calc(${pct(at, 7)} + 4px)`, width: `calc(${pct(1, 7)} - 8px)` }} />}
      {days.map((d) => {
        const focused = bands.reduce((a, b) => a + (b.date === d ? b.focused : 0), 0);
        const written = data.journal.has(d);
        return (
          <div key={d} className="group/day @container relative flex min-w-0 items-center px-1">
            <button
              onClick={() => onDay(d)}
              aria-pressed={d === open}
              title={d === open ? "Back to the week" : `Open ${fmtFullDate(parseDate(d))}`}
              className={cn("flex h-10 min-w-0 flex-1 items-center gap-1.5 rounded-xl pl-1.5 text-left outline-none transition-colors duration-150 focus-visible:shadow-[0_0_0_2px_var(--color-accent)]", written || d <= now ? "pr-1.5 @min-[92px]:pr-7" : "pr-1.5", d !== open && "hover:bg-hover")}
            >
            <span key={d === now ? here : 0} className={cn("grid h-7 min-w-7 place-items-center rounded-[9px] px-1 text-[16px] font-semibold tabular", d === now && "bg-accent text-accent-fg", d === now && here > 0 && "cal-here")}>{Number(d.slice(8))}</span>
            <div className="@container min-w-0 flex-1 leading-tight">
              <div className={cn("text-xs font-medium", d === now ? "text-fg" : "text-fg-3")}>{formatDate(parseDate(d), { weekday: "short" })}</div>
              {focused >= 1 && (
                <div className="hidden truncate text-2xs text-fg-4 tabular @[38px]:block" title={`${fmtMinutes(focused)} focused`}>
                  {fmtMinutes(focused)}
                </div>
              )}
            </div>
            </button>
            {(written || d <= now) && (
              <button
                onClick={() => navigate("journal", { date: d })}
                title={written ? `Read the journal of ${fmtFullDate(parseDate(d))}` : `Write about ${fmtFullDate(parseDate(d))}`}
                className={cn("absolute right-1.5 hidden size-6 @min-[92px]:grid place-items-center rounded-md transition-[opacity,background-color,color] duration-150 hover:bg-hover hover:text-fg focus-visible:opacity-100", written ? "text-fg-3" : "text-fg-4 opacity-0 group-hover/day:opacity-100")}
              >
                <Icon icon={FeatherIcon} size={13} weight={written ? "fill" : "regular"} />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

interface LayerProps extends Omit<ViewProps, "date" | "data" | "onDrop" | "onCreate" | "onDay" | "here"> {
  days: string[];
  drag: Drag | null;
  begin: ReturnType<typeof useWeekDrag>["begin"];
  landed: string | null;
}

/** Handlers every block shares: press to drag or open, Enter to open. */
const blockProps = (i: CalItem, p: LayerProps) => ({
  onPointerDown: (e: React.PointerEvent) => {
    if (i.kind === "draft") return e.stopPropagation();
    // Nothing to move: it isn't a row, or its day is a record of what happened.
    if (i.later || i.kind === "reviews" || i.kind === "win" || i.kind === "milestone") return e.stopPropagation();
    p.begin(e, "move", i);
  },
  onClick: () => (i.later || i.kind === "reviews" || i.kind === "win" || i.kind === "milestone") && p.onOpen(i),
  onKeyDown: (e: React.KeyboardEvent) => e.key === "Enter" && e.target === e.currentTarget && p.onOpen(i),
  selected: p.selected === i.key,
  onDone: i.kind === "task" ? (done: boolean) => p.onDone(i, done) : undefined,
});

/** Untimed things, stacked per day above the hours. */
function AllDay({ rows, more, onMore, ...p }: LayerProps & { onMore: () => void; rows: { item: CalItem; day: number; row: number }[]; more: { day: number; n: number; row: number }[] }) {
  const shown = useLeaving(rows, (r) => r.item.key, OUT_MS);
  const cols = abreast(p.days);
  const place = (day: number, n: number) => ({ left: `calc(${pct(day * cols + (n % cols), p.days.length * cols)} + 4px)`, top: Math.floor(n / cols) * ROW });
  return (
    <div className="relative h-full">
      {shown.map(({ item: { item, day, row }, key, state }) => (
        <div
          key={key}
          inert={state === "out"}
          data-live={(p.drag?.key === key && p.drag.mode === "move") || undefined}
          data-draft={item.kind === "draft" || undefined}
          className={cn("cal-item absolute h-[22px]", p.landed === key && "cal-dropped")}
          style={{ ...place(day, row), width: `calc(${pct(1, p.days.length * cols)} - 8px)` }}
        >
          <Chip item={item} {...blockProps(item, p)} className={cn(state === "in" && "cal-in", state === "out" && "cal-out")} />
        </div>
      ))}
      {more.map((m) => (
        <button key={m.day} onClick={onMore} className="anim-fade absolute flex h-[22px] items-center rounded-md px-1.5 text-2xs font-medium text-fg-3 transition-colors hover:bg-hover hover:text-fg" style={place(m.day, m.row)}>
          {m.n} more
        </button>
      ))}
    </div>
  );
}

function Hours({ bands: all, subjects, ...p }: LayerProps & { bands: FocusBand[]; subjects: CalendarData["subjects"] }) {
  const single = p.days.length === 1;
  const timed = p.items.filter((i) => i.start != null && p.days.includes(i.date));
  const bands = all.filter((b) => p.days.includes(b.date));
  const day = (n: number) => pct(n, p.days.length);
  const split = single && bands.length > 0 && timed.length > 0;
  const room = `(${day(1)} - 13px) * ${split ? PLAN : 1}`;
  const taskNames = useMemo(() => new Map(p.items.flatMap((i) => (i.task && !i.later ? [[i.id, i.title] as const] : []))), [p.items]);
  const held = p.drag?.item;
  // The held block floats at full width; the others keep their places until it lands.
  const places = useMemo(() => {
    const out = new Map<string, { col: number; cols: number }>();
    for (const d of p.days) for (const [k, v] of layoutDay(timed.filter((i) => i.date === d && i.key !== held?.key).map((i) => ({ key: i.key, start: i.start!, minutes: i.minutes })))) out.set(k, v);
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.items, p.days, held?.key]);
  const shown = useLeaving(timed, (i) => i.key, OUT_MS);
  const sketch = p.drag?.mode === "create" ? p.drag : null;
  return (
    <div className="relative grid" style={{ height: 24 * HOUR, gridTemplateColumns: `repeat(${p.days.length}, minmax(0, 1fr))` }}>
      {p.days.map((d) => (
        <div key={d} className={cn("border-l border-stroke", parseDate(d).getDay() === 5 && "bg-[rgb(var(--fg-rgb)/0.018)]")} />
      ))}
      {bands.map((b) => {
        const s = b.subject_id ? subjects[b.subject_id] : undefined;
        const height = Math.max(3, (b.minutes / 60) * HOUR - 1);
        return (
          <div
            key={b.key}
            title={`${s?.name ?? "Focus"}: ${fmtMinutes(b.focused)} focused, ${fmtRange(b.start, b.minutes)}`}
            className={cn("cal-band anim-fade absolute overflow-hidden rounded-r-md transition-[height] duration-500", `tint-${s?.color ?? "sand"}`)}
            style={{ left: `calc(${day(p.days.indexOf(b.date))} + 1px)`, width: `calc(${day(1)} - 5px)`, top: (b.start / 60) * HOUR, height }}
          >
            <span className="absolute inset-y-0 left-0 w-[3px] rounded-full tint-solid" />
            {single && height > 14 ? (
              <div className={cn("absolute right-3 flex min-w-0 text-xs leading-[15px] transition-[left] duration-[240ms] ease-out tint-text", height < 40 ? "inset-y-0 items-center gap-2" : "top-1.5 flex-col")} style={{ left: `calc(${split ? PLAN * 100 : 0}% + 12px)` }}>
                <span className="truncate font-semibold" dir="auto">
                  {taskNames.get(b.task_id ?? "") ?? s?.name ?? "Focus"}
                </span>
                <span className="shrink-0 truncate text-2xs opacity-80 tabular">
                  {fmtMinutes(b.focused)} focused{height >= 40 && `, ${fmtRange(b.start, b.minutes)}`}
                </span>
              </div>
            ) : (
              height > 14 && <span className="absolute bottom-0.5 right-1.5 text-2xs leading-none tint-text tabular opacity-80">{fmtMinutes(b.focused)}</span>
            )}
          </div>
        );
      })}
      {held?.start != null && p.drag!.mode === "move" && (
        <div
          className="anim-fade absolute rounded-lg outline-1 -outline-offset-1 outline-dashed outline-stroke-strong"
          style={{ left: `calc(${day(p.days.indexOf(held.date))} + 7px)`, width: `calc(${room})`, top: (held.start / 60) * HOUR + 1, height: (held.minutes / 60) * HOUR - 2 }}
        />
      )}
      {sketch && (
        <div className="cal-item absolute" data-live style={{ left: `calc(${day(p.days.indexOf(sketch.date))} + 7px)`, width: `calc(${room})`, top: (sketch.start! / 60) * HOUR + 1, height: (sketch.minutes / 60) * HOUR - 2 }}>
          <Block item={{ key: "new", kind: "draft", id: "", date: sketch.date, start: sketch.start, minutes: sketch.minutes, title: "", color: "sand" }} start={sketch.start!} minutes={sketch.minutes} height={(sketch.minutes / 60) * HOUR} className="cal-in" />
        </div>
      )}
      {shown.map(({ item: i, key, state }) => {
        const { col, cols } = places.get(key) ?? { col: 0, cols: 1 };
        const height = Math.max(17, (i.minutes / 60) * HOUR - 2);
        const props = blockProps(i, p);
        return (
          <div
            key={key}
            inert={state === "out"}
            data-live={p.drag?.key === key || undefined}
            data-draft={i.kind === "draft" || undefined}
            className={cn("cal-item absolute", p.landed === key && "cal-dropped")}
            style={{ left: `calc(${day(p.days.indexOf(i.date))} + 7px + ${room} * ${col / cols})`, width: `calc(${room} / ${cols} - ${cols > 1 && col < cols - 1 ? 2 : 0}px)`, top: (i.start! / 60) * HOUR + 1, height }}
          >
            <Block item={i} height={height} start={i.start!} minutes={i.minutes} {...props} className={cn(state === "in" && "cal-in", state === "out" && "cal-out")} />
            {!i.later && i.kind !== "draft" && <div onPointerDown={(e) => p.begin(e, "resize", i)} className="absolute inset-x-1 bottom-0 h-[7px] cursor-ns-resize" />}
          </div>
        );
      })}
    </div>
  );
}

/** The hours down the side. The one the current time is written over steps aside. */
function HourNames({ live }: { live: boolean }) {
  const now = new Date(useNow(20_000, live));
  const min = now.getHours() * 60 + now.getMinutes();
  return (
    <div className={cn(GUTTER, "relative")} onPointerDown={(e) => e.stopPropagation()}>
      {Array.from({ length: 23 }, (_, i) => i + 1).map((h) => (
        <span key={h} className={cn("absolute right-[7px] text-2xs leading-4 text-fg-4 transition-opacity duration-200 tabular", live && Math.abs(h * 60 - min) < 16 && "opacity-0")} style={{ top: h * HOUR - 8 }}>
          {fmtHour(h)}
        </span>
      ))}
    </div>
  );
}

/** The current time: a line through today, faint across the rest of the week. The hours beside it say AM or PM. */
function NowLine({ day: today, of }: { day: number; of: number }) {
  const p = usePresence(today >= 0, today, OUT_MS);
  const day = p?.content ?? 0;
  const now = new Date(useNow(20_000));
  const min = now.getHours() * 60 + now.getMinutes();
  if (!p) return null;
  return (
    <div className={cn(p.closing ? "anim-fade-out" : "anim-fade", "pointer-events-none absolute inset-x-0 z-20 transition-[top] duration-700 ease-out")} style={{ top: (min / 60) * HOUR }}>
      <span className="absolute -top-[8px] left-0 w-[45px] text-right text-2xs font-semibold leading-4 text-danger tabular">{timeParts(min)[0]}</span>
      <div className="absolute left-[52px] right-0">
        <div className="absolute inset-x-0 -top-px h-px bg-danger opacity-20" />
        <div className="absolute -top-px h-[1.5px] bg-danger" style={{ left: pct(day, of), width: pct(1, of) }} />
        <span className="cal-now-dot absolute -left-[3px] -top-[4px] size-[7px] rounded-full bg-danger" style={{ marginLeft: pct(day, of) }} />
      </div>
    </div>
  );
}

/** A week, or one `day` of it on its own under the same row of days. `date` is the first of the week. */
export function WeekView({ data, items, date, day, onDrop, onCreate, onDay, here, landed, ...rest }: ViewProps & { day: string | null; landed: string | null }) {
  const week = useMemo(() => Array.from({ length: 7 }, (_, n) => shiftDate(date, n)), [date]);
  const days = useMemo(() => (day ? [day] : week), [day, week]);
  // Later than the week it is in, so opening a day moves on and going back moves back.
  const page = day ? `${day} day` : date;
  const grid = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const { drag, begin } = useWeekDrag({ days, grid, scroller, onOpen: rest.onOpen, onDrop, onCreate });
  const [open, setOpen] = useState(false);
  const live = useLiveBand();
  const now = today();
  const nowDay = days.indexOf(now);

  // While held, the block is simply somewhere else.
  const placed = useMemo(() => (drag?.item ? items.map((i) => (i.key === drag.key ? { ...i, date: drag.date, start: drag.start, minutes: drag.minutes } : i)) : items), [items, drag]);
  const bands = useMemo(() => [...data.bands, ...(live ? [live] : [])].filter((b) => week.includes(b.date)), [data.bands, live, week]);

  const { rows, more, height, folded } = useMemo(() => {
    const rows: { item: CalItem; day: number; row: number }[] = [];
    const more: { day: number; n: number; row: number }[] = [];
    let tallest = 0;
    let folded = false;
    const cols = abreast(days);
    const most = FEW * cols;
    days.forEach((d, day) => {
      const list = placed.filter((i) => i.date === d && i.start == null);
      const fits = open || list.length <= most ? list.length : most - 1;
      if (list.length > most) folded = true;
      list.slice(0, fits).forEach((item, row) => rows.push({ item, day, row }));
      if (fits < list.length) more.push({ day, n: list.length - fits, row: fits });
      tallest = Math.max(tallest, Math.ceil((fits + (fits < list.length ? 1 : 0)) / cols));
    });
    return { rows, more, folded, height: Math.max(1, tallest) * ROW + 6 };
  }, [placed, days, open]);

  // Opens at now this week, or a little before the first thing of another one.
  useLayoutEffect(() => {
    if (!data.ready || !scroller.current) return;
    const starts = items.filter((i) => i.start != null && days.includes(i.date)).map((i) => i.start!);
    const t = new Date();
    const from = nowDay >= 0 ? t.getHours() * 60 - 150 : Math.min(16 * 60, ...starts) - 60;
    scroller.current.scrollTop = Math.max(0, (from / 60) * HOUR);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.ready]);

  useEffect(() => {
    const el = scroller.current;
    if (!here || nowDay < 0 || !el) return;
    const t = new Date();
    el.scrollTo({ top: ((t.getHours() * 60 + t.getMinutes()) / 60) * HOUR - el.clientHeight / 2, behavior: "smooth" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [here]);

  // A draft started from the title bar may be out of sight, and its form opens beside it.
  const draft = items.find((i) => i.kind === "draft")?.key;
  useLayoutEffect(() => {
    if (draft) scroller.current?.querySelector("[data-draft]")?.scrollIntoView({ block: "nearest" });
  }, [draft]);

  const layer: LayerProps = { ...rest, items: placed, days, drag, begin, landed };
  return (
    <Card className="flex min-h-0 flex-1 flex-col overflow-hidden p-px">
      <div className="flex shrink-0">
        <div className={GUTTER} />
        <Slide id={date} className="flex-1 overflow-x-clip">
          <DayHeads days={week} data={data} bands={bands} open={day} onDay={onDay} here={here} />
        </Slide>
      </div>
      <div className="flex shrink-0 overflow-hidden border-b border-stroke transition-[height] duration-[240ms] ease-out" style={{ height }}>
        <div className={cn(GUTTER, "flex justify-end pr-1.5")}>
          {folded && (
            <button onClick={() => setOpen(!open)} aria-expanded={open} title={open ? "Show less" : "Show everything"} className="anim-fade grid size-6 place-items-center rounded-md text-fg-3 transition-colors hover:bg-hover hover:text-fg">
              <Icon icon={CaretDownIcon} size={13} className={cn("transition-transform duration-200", open && "rotate-180")} />
            </button>
          )}
        </div>
        <Slide id={page} className="h-full flex-1 overflow-x-clip">
          <AllDay {...layer} rows={rows} more={more} onMore={() => setOpen(true)} />
        </Slide>
      </div>
      <div ref={scroller} className="no-scrollbar relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        <div className="relative flex" onPointerDown={(e) => begin(e, "create")}>
          <HourNames live={nowDay >= 0} />
          <div ref={grid} className="relative min-w-0 flex-1">
            {Array.from({ length: 23 }, (_, h) => (
              <div key={h} className="pointer-events-none absolute inset-x-0 h-px bg-stroke" style={{ top: (h + 1) * HOUR }} />
            ))}
            <Slide id={page}>
              <Hours {...layer} bands={bands} subjects={data.subjects} />
            </Slide>
          </div>
          <NowLine day={nowDay} of={days.length} />
        </div>
      </div>
    </Card>
  );
}
