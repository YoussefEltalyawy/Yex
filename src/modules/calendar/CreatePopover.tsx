import { type RefObject, useEffect, useRef } from "react";
import { DAY_MIN, fromMin, toMin } from "@/lib/calendar";
import { fmtMinutes, fmtMonthDay, formatDate, parseDate } from "@/lib/dates";
import { play } from "@/lib/sound";
import { clockStyle, fmtTime, parseTime } from "@/lib/time";
import type { Id, Subject } from "@/lib/types";
import { cn } from "@/lib/utils";
import { TimeInput } from "@/modules/tasks/TimeInput";
import { BareInput, Button, Icon, Kbd } from "@/ui/core";
import { subjectIcon } from "@/ui/icons";
import { Collapse } from "@/ui/Motion";
import { Popover, Segmented, SwitchRow } from "@/ui/overlay";
import type { Place } from "./drag";

export type DraftKind = "session" | "task" | "quiz" | "event";
export interface Draft extends Place {
  key: string;
  kind: DraftKind;
  title: string;
  subject_id: Id | null;
  weekly: boolean;
}

const KINDS: { value: DraftKind; label: string }[] = [
  { value: "session", label: "Session" },
  { value: "task", label: "Task" },
  { value: "quiz", label: "Quiz" },
  { value: "event", label: "Event" },
];

/** What it's called when only a subject was picked: "Physics session". */
export const draftTitle = (d: Draft, subject?: Subject) => d.title.trim() || (subject ? `${subject.name} ${d.kind}` : "");

const timeBox = () => (clockStyle() === "12" ? "w-[74px]" : "w-[58px]");

/** The block of the draft, wherever it is drawn. */
const anchor: RefObject<HTMLElement | null> = {
  get current() {
    return document.querySelector<HTMLElement>("[data-draft]");
  },
  set current(_) {},
};

/** The little form beside a new block. Everything typed here shows in the block as it is typed. */
export function CreatePopover({ draft: d, subjects, onChange, onClose, onSave }: { draft: Draft | null; subjects: Subject[]; onChange: (p: Partial<Draft>) => void; onClose: () => void; onSave: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const key = d?.key;
  useEffect(() => {
    if (!key) return;
    const t = window.setTimeout(() => input.current?.focus(), 40);
    return () => window.clearTimeout(t);
  }, [key]);

  // The newest save, for an Enter that first has to put a typed time into the draft.
  const save = useRef(onSave);
  save.current = onSave;

  const subject = subjects.find((s) => s.id === d?.subject_id);
  const title = d ? draftTitle(d, subject) : "";
  return (
    <Popover open={!!d} onClose={onClose} anchor={anchor} side="right" offset={10} className={cn("rounded-2xl p-0", clockStyle() === "12" ? "w-[348px]" : "w-[316px]")}>
      {d && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (title) onSave();
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            const box = e.target;
            if (box instanceof HTMLInputElement && box !== input.current) {
              // Enter took the typed time; add it too, unless it wasn't one and sprang back.
              e.preventDefault();
              const typed = box.value.trim();
              const meant = parseTime(typed, box.name === "end" ? fromMin(d.start!) : undefined);
              if (title && (!typed || meant)) window.setTimeout(() => (!typed || box.value === fmtTime(meant!)) && save.current());
              return;
            }
            // Right after picking a subject Enter means "add it", not "unpick it".
            if (!(box instanceof HTMLButtonElement) || box.type === "submit") return;
            e.preventDefault();
            if (title) onSave();
          }}
          className="p-4"
        >
          <BareInput ref={input} value={d.title} onChange={(e) => onChange({ title: e.target.value })} placeholder={title || `New ${d.kind}`} aria-label="Title" className="font-display text-[17px] font-semibold" />
          <Segmented size="sm" value={d.kind} options={KINDS} onChange={(kind) => onChange({ kind })} className="mt-3 flex w-full [&>button]:flex-1" />

          <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Subject">
            {subjects.map((s) => {
              const on = s.id === d.subject_id;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={on}
                  title={s.name}
                  onClick={() => {
                    play("click");
                    onChange({ subject_id: on ? null : s.id });
                  }}
                  className={cn("flex h-7 items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors duration-150", `tint-${s.color}`, on ? "tint-bg tint-text" : "text-fg-3 hover:bg-hover hover:text-fg-2")}
                >
                  <Icon icon={subjectIcon(s.icon)} size={14} className="tint-text" />
                  {s.name}
                </button>
              );
            })}
          </div>

          <div className="mt-3 divide-y divide-stroke overflow-hidden rounded-xl bg-[rgb(var(--fg-rgb)/0.03)] text-sm">
            <div className="flex h-10 items-center pl-3 pr-1.5">
              <span className="flex-1 whitespace-nowrap text-fg-2">
                {formatDate(parseDate(d.date), { weekday: "short" })}, {fmtMonthDay(d.date)}
              </span>
              <TimeInput value={d.start == null ? null : fromMin(d.start)} label="Starts" placeholder={d.kind === "task" ? "Any time" : "All day"} onChange={(v) => onChange({ start: v ? toMin(v) : null })} className={d.start == null ? undefined : timeBox()} />
              {d.start != null && (
                <>
                  <span className="text-fg-4">–</span>
                  <TimeInput
                    value={fromMin(Math.min(DAY_MIN, d.start + d.minutes))}
                    label="Ends"
                    after={fromMin(d.start)}
                    onChange={(v) => {
                      const to = v ? toMin(v) || DAY_MIN : 0;
                      if (to > d.start!) onChange({ minutes: to - d.start! });
                    }}
                    align="left"
                    className={timeBox()}
                  />
                  <span className="whitespace-nowrap pr-1.5 text-right text-fg-3 tabular">{fmtMinutes(d.minutes)}</span>
                </>
              )}
            </div>
            <Collapse open={d.kind !== "quiz"}>
              <SwitchRow label="Repeat weekly" checked={d.weekly} onChange={(weekly) => onChange({ weekly })} className="h-10 pl-3 pr-3 text-fg-2">
                Every {formatDate(parseDate(d.date), { weekday: "long" })}
              </SwitchRow>
            </Collapse>
          </div>

          <div className="mt-4 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs text-fg-4">
              <Kbd>Enter</Kbd> to add
            </span>
            <Button type="submit" variant="solid" disabled={!title}>
              Add {d.kind}
            </Button>
          </div>
        </form>
      )}
    </Popover>
  );
}
