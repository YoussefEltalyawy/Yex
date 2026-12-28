import { ArrowBendDownRightIcon, CaretDownIcon, PlusIcon } from "@phosphor-icons/react";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { fmtMinutes } from "@/lib/dates";
import { useList, useRow } from "@/lib/query";
import { play } from "@/lib/sound";
import { fmtTime } from "@/lib/time";
import type { Id, Subtask, Task } from "@/lib/types";
import { against, fmtUsual, useUsual } from "@/lib/usual";
import { cn } from "@/lib/utils";
import { useSubtasks } from "@/modules/tasks/Subtasks";
import { listDir } from "@/ui/editor/dir";
import { Button, Icon } from "@/ui/core";
import { Collapse, MotionList, usePresence } from "@/ui/Motion";
import { Check, CheckBox, Dialog, Popover, usePopover } from "@/ui/overlay";
import { type Part, otherTime, retime, shareMinutes, spentOn } from "./partTimes";
import { saveParts, sitting, type Summary, timer, useSummary, useTimer } from "./timer";

/** Long enough for the tick to draw before the line rolls on. */
const TICK_MS = 420;
const ROLL_MS = 300;

/** Swaps one line for the next, rolling upwards like a counter. */
function Roll({ id, children }: { id: string; children: ReactNode }) {
  const last = useRef({ id, node: children });
  const [out, setOut] = useState<{ id: string; node: ReactNode } | null>(null);
  if (last.current.id !== id) setOut(last.current);
  last.current = { id, node: children };
  useEffect(() => {
    if (!out) return;
    const t = window.setTimeout(() => setOut(null), ROLL_MS);
    return () => window.clearTimeout(t);
  }, [out]);
  const moving = out && out.id !== id;
  return (
    <div className="grid justify-items-center [&>*]:[grid-area:1/1]">
      {moving && (
        <div key={out.id} inert className="roll-out">
          {out.node}
        </div>
      )}
      <div key={id} className={moving ? "roll-in" : undefined}>
        {children}
      </div>
    </div>
  );
}

/** A time that can be pressed and typed over, in minutes. */
function TimeEdit({ min, label, onChange, onEditing, className }: { min: number; label: string; onChange: (min: number) => void; onEditing?: (v: boolean) => void; className?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const end = (save: boolean) => {
    if (draft === null) return;
    if (save && draft && Number(draft) !== min) onChange(Number(draft));
    setDraft(null);
    onEditing?.(false);
  };
  const box = "h-7 shrink-0 rounded-md px-2 text-sm tabular";
  if (draft === null)
    return (
      <button
        type="button"
        dir="ltr"
        aria-label={`Correct the time of ${label}`}
        onClick={() => {
          setDraft(String(min));
          onEditing?.(true);
        }}
        className={cn(box, "text-fg-2 transition-[background-color,color,opacity] hover:bg-hover hover:text-fg", className)}
      >
        {fmtMinutes(min)}
      </button>
    );
  return (
    <label dir="ltr" className={cn(box, "anim-fade flex items-center gap-1 bg-selected text-fg")}>
      <input
        autoFocus
        inputMode="numeric"
        aria-label={`Minutes for ${label}`}
        value={draft}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value.replace(/\D/g, "").slice(0, 3))}
        onBlur={() => end(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter") end(true);
          if (e.key === "Escape") {
            e.stopPropagation();
            e.nativeEvent.stopImmediatePropagation();
            end(false);
          }
        }}
        className="w-7 bg-transparent text-right outline-none"
      />
      <span className="text-fg-3">min</span>
    </label>
  );
}

/** The subtask being worked on, under the task. Tasks without subtasks show nothing. */
export function PartLine({ dark, elapsed }: { dark: boolean; elapsed: number }) {
  const taskId = useTimer((s) => s.taskId);
  const task = useRow("task", taskId).data;
  const shown = !!taskId && !!task && !task.done && !!task.subtasks?.length;
  const p = usePresence(shown, task, 240);
  return <Collapse open={shown}>{p?.content && <Line key={p.content.id} task={p.content} dark={dark} elapsed={elapsed} />}</Collapse>;
}

function Line({ task, dark, elapsed }: { task: Task; dark: boolean; elapsed: number }) {
  const s = useTimer();
  const { list, toggle, add } = useSubtasks(task);
  const usual = useUsual();
  const pop = usePopover();
  const [ticked, setTicked] = useState<Id | null>(null);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const rounds = sitting(s, elapsed);
  const at = s.part ? list.findIndex((x) => x.id === s.part!.id) : -1;
  const current: Subtask | undefined = list[at];

  // The engine moves on once the tick is saved; if saving failed the box opens again.
  useEffect(() => setTicked(null), [s.part?.id]);
  useEffect(() => {
    if (!ticked) return;
    const t = window.setTimeout(() => setTicked(null), 2000);
    return () => window.clearTimeout(t);
  }, [ticked]);

  const finish = () => {
    if (!current || ticked) return;
    play("tick");
    setTicked(current.id);
    window.setTimeout(() => toggle(current.id, true), TICK_MS);
  };
  const begun = s.status !== "idle" && s.phase === "focus";
  const time = (id: Id) => {
    const sec = spentOn(rounds, id);
    return sec >= 60 ? fmtMinutes(Math.floor(sec / 60)) : begun ? "Just started" : null;
  };
  const quiet = dark ? "text-white/65" : "text-fg-3";
  const hover = dark ? "hover:bg-white/10" : "hover:bg-hover";
  const openTone = pop.open && (dark ? "bg-white/10" : "bg-hover");
  const caret = <Icon icon={CaretDownIcon} size={12} className={cn("shrink-0 transition-transform duration-200", quiet, pop.open && "rotate-180")} />;
  const expected = current && usual.part(task, current.title);
  const dir = listDir(list.map((x) => x.title), task.title);
  const side = dir === "rtl" ? "text-right" : "text-left";

  return (
    <div className="pt-1.5">
      <div ref={pop.ref as unknown as RefObject<HTMLDivElement>}>
        <Roll id={current?.id ?? "done"}>
          {current ? (
            <div dir={dir} className="flex h-9 items-center">
              <button type="button" aria-label={`Finish ${current.title}`} title="Done, next part" onClick={finish} className={cn("group/check grid size-8 place-items-center rounded-full transition-[background-color,transform] active:scale-90", hover)}>
                <CheckBox key={ticked ? "on" : "off"} state={ticked ? "on" : "off"} size={18} animate={!!ticked} />
              </button>
              <button type="button" aria-expanded={pop.open} onClick={pop.toggle} className={cn("flex h-8 items-center gap-2 rounded-full ps-1.5 pe-3 text-base transition-colors", hover, openTone)}>
                <span dir="auto" className={cn("max-w-[260px] truncate transition-opacity duration-200", dark ? "text-white" : "text-fg", ticked && "opacity-60")}>
                  {current.title}
                </span>
                {(time(current.id) || expected) && (
                  <span dir="ltr" className={cn("tabular", quiet)}>
                    {time(current.id)}
                    {expected && (time(current.id) ? ` · usually ${fmtUsual(expected.min)}` : `Usually ${fmtUsual(expected.min)}`)}
                  </span>
                )}
                {caret}
              </button>
            </div>
          ) : (
            <button type="button" aria-expanded={pop.open} onClick={pop.toggle} className={cn("flex h-9 items-center gap-2 rounded-full px-3 text-base transition-colors", quiet, hover, openTone)}>
              {list.every((x) => x.done) ? (list.length === 1 ? "Part done" : `All ${list.length} parts done`) : "Parts"}
              {caret}
            </button>
          )}
        </Roll>
      </div>

      <Popover open={pop.open} onClose={pop.close} anchor={pop.ref} align="center" offset={8} className="w-[340px] p-1.5">
        <div dir={dir}>
          <div className="flex h-8 items-center justify-between px-2.5 text-xs font-medium text-fg-3">
            <span>Parts</span>
            <span dir="ltr" className="tabular">
              {list.filter((x) => x.done).length} of {list.length}
            </span>
          </div>
          <MotionList>
            {list.map((x) => {
              const sec = spentOn(rounds, x.id);
              const now = x.id === current?.id;
              const guess = sec < 30 && !x.done && !now ? usual.part(task, x.title) : null;
              return (
                <div key={x.id} className={cn("group/part flex h-10 items-center gap-2.5 rounded-lg ps-2.5 pe-1 transition-colors", now ? "bg-selected" : "hover:bg-hover")}>
                  <Check checked={x.done} size={17} onChange={(v) => toggle(x.id, v)} />
                  <button
                    type="button"
                    disabled={now}
                    title={now ? undefined : "Switch to this part"}
                    onClick={async () => {
                      play("click");
                      if (x.done) await toggle(x.id, false);
                      timer.setPart({ id: x.id, title: x.title });
                    }}
                    className="flex h-full min-w-0 flex-1 items-center text-start text-base"
                  >
                    <span dir="auto" className={cn("truncate transition-colors", now ? "font-medium" : x.done ? "text-fg-3" : "text-fg-2")}>
                      {x.title}
                    </span>
                  </button>
                  {now ? (
                    <span dir="ltr" className="px-2 text-sm tabular">{time(x.id)}</span>
                  ) : guess ? (
                    <span dir="ltr" className="px-2 text-sm tabular text-fg-3">usually {fmtUsual(guess.min)}</span>
                  ) : (
                    <TimeEdit
                      min={Math.round(sec / 60)}
                      label={x.title}
                      onEditing={setEditing}
                      onChange={(min) => timer.correctPart({ id: x.id, title: x.title }, min * 60)}
                      className={sec < 30 ? "opacity-0 focus-visible:opacity-100 group-hover/part:opacity-100" : undefined}
                    />
                  )}
                </div>
              );
            })}
          </MotionList>
          <Collapse open={editing}>
            <div className="flex items-center gap-2 px-3 py-2 text-xs text-fg-3">
              <Icon icon={ArrowBendDownRightIcon} size={13} className="shrink-0 rtl:-scale-x-100" />
              <span dir="ltr">{current ? "The difference moves to the part you're on." : "The session keeps its length."}</span>
            </div>
          </Collapse>
          <label className="flex h-9 items-center gap-2.5 ps-2.5 pe-2 text-fg-3">
            <span className="grid w-[17px] place-items-center">
              <Icon icon={PlusIcon} size={14} />
            </span>
            <input
              dir="auto"
              aria-label="Add a part"
              placeholder="Add a part"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || !text.trim()) return;
                void add([text.trim()]);
                play("pop");
                setText("");
              }}
              className={cn("h-full min-w-0 flex-1 bg-transparent text-base text-fg outline-none placeholder:text-fg-3", side)}
            />
          </label>
        </div>
      </Popover>
    </div>
  );
}

const SHADES = [1, 0.58, 0.32, 0.18, 0.1];
const shade = (i: number) => SHADES[Math.min(i, SHADES.length - 1)];
const clock = (iso: string) => {
  const d = new Date(iso);
  return fmtTime(`${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`);
};

/** Where the time went, shown when a session with parts ends. */
export function SessionSummary() {
  const summary = useSummary((s) => s.summary);
  const close = () => useSummary.setState({ summary: null });
  return (
    <Dialog open={!!summary} onClose={close} className="w-[420px]">
      {summary && <SummaryBody summary={summary} onClose={close} />}
    </Dialog>
  );
}

function SummaryBody({ summary, onClose }: { summary: Summary; onClose: () => void }) {
  const task = useRow("task", summary.taskId).data;
  const { data: sessions = [] } = useList("focus_session", { filter: { task_id: summary.taskId } });
  const usual = useUsual();
  const { rounds } = summary;
  const total = rounds.reduce((a, r) => a + r.sec, 0);
  const subtasks = task?.subtasks ?? [];
  const removed = rounds.flatMap((r) => r.parts).filter((p, i, all) => !subtasks.some((s) => s.id === p.id) && all.findIndex((x) => x.id === p.id) === i);
  const parts: Part[] = [...subtasks, ...removed].map(({ id, title }) => ({ id, title }));
  const other = otherTime(rounds);
  const rows = [...parts.map((p) => ({ part: p as Part | null, title: p.title, sec: spentOn(rounds, p.id) })), ...(other >= 60 ? [{ part: null, title: "Everything else", sec: other }] : [])];
  const minutes = shareMinutes(rows.map((r) => r.sec));
  const dir = listDir(parts.map((p) => p.title), task?.title);
  const side = dir === "rtl" ? "text-right" : "text-left";

  const correct = (i: number, min: number) => {
    const part = rows[i].part!;
    // Loose time first, then the nearest part that has some.
    const near = parts.map((p, k) => ({ p, d: Math.abs(k - i) - (k > i ? 0.5 : 0) })).filter(({ p }) => p.id !== part.id && spentOn(rounds, p.id) > 0).sort((a, b) => a.d - b.d).map(({ p }) => p);
    const after = retime(rounds, part, min * 60, [null, ...near], near[0] ?? null);
    useSummary.setState({ summary: { ...summary, rounds: after } });
    saveParts(rounds, after);
  };

  // One sentence at most: the whole task when it is finished, else the part that stood out.
  const spent = (id: Id) => sessions.reduce((a, s) => a + (s.parts?.find((p) => p.id === id)?.sec ?? 0), 0) / 60;
  let insight: string | null = null;
  if (task && subtasks.length && subtasks.every((s) => s.done)) insight = against(sessions.reduce((a, s) => a + s.duration_sec, 0) / 60, usual.task(task));
  if (task && !insight) {
    const done = subtasks.filter((s) => s.done && spentOn(rounds, s.id) > 0).flatMap((s) => {
      const u = usual.part(task, s.title);
      return u ? [{ title: s.title, min: spent(s.id), u, off: Math.abs(spent(s.id) / u.min - 1) }] : [];
    });
    const most = done.sort((a, b) => b.off - a.off)[0];
    if (most) insight = `${most.title}: ${against(most.min, most.u)}`;
  }

  return (
    <div dir={dir} className="px-6 pb-5 pt-6">
      <div dir="auto" className={cn("truncate text-sm text-fg-3", side)}>
        {task?.title}
      </div>
      <div className="mt-1 flex items-baseline justify-between gap-3">
        <span dir="ltr" className="font-quote text-[40px] leading-tight tabular">{fmtMinutes(total / 60)}</span>
        {rounds[0].startedAt && (
          <span dir="ltr" className="text-sm text-fg-3">
            {clock(rounds[0].startedAt)} to {clock(summary.endedAt)}
          </span>
        )}
      </div>
      {insight && (
        <div dir="auto" className={cn("anim-fade mt-0.5 truncate text-sm text-fg-2 first-letter:uppercase", side)}>
          {insight}
        </div>
      )}
      <div className="mt-4 flex h-2.5 gap-[3px]">
        {rows.map((r, i) => r.sec > 0 && <span key={r.part?.id ?? "other"} className="part-bar h-full min-w-1 rounded-full bg-accent" style={{ flexGrow: r.sec, flexBasis: 0, opacity: shade(i), animationDelay: `${120 + i * 90}ms` }} />)}
      </div>
      <div className="mt-4 max-h-[40vh] overflow-y-auto">
        {rows.map((r, i) => (
          <div key={r.part?.id ?? "other"} className="anim-rise flex h-10 items-center gap-3" style={{ animationDelay: `${160 + i * 60}ms` }}>
            <span className="size-2.5 shrink-0 rounded-full bg-accent transition-opacity" style={{ opacity: r.sec > 0 ? shade(i) : 0.06 }} />
            <span dir="auto" className={cn("min-w-0 flex-1 truncate text-base", side, (!r.part || !r.sec) && "text-fg-3")}>
              {r.title}
            </span>
            {r.part ? <TimeEdit min={minutes[i]} label={r.title} onChange={(min) => correct(i, min)} className={cn("-me-2", !r.sec && "text-fg-4")} /> : <span dir="ltr" className="text-sm tabular text-fg-3">{fmtMinutes(minutes[i])}</span>}
          </div>
        ))}
      </div>
      <div dir="ltr" className="mt-4 flex items-center justify-between">
        <span className="text-xs text-fg-3">Press a time to correct it</span>
        <Button variant="solid" autoFocus onClick={onClose}>
          Done
        </Button>
      </div>
    </div>
  );
}
