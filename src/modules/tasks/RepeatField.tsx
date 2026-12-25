import { RepeatIcon } from "@phosphor-icons/react";
import { relativeDay, today } from "@/lib/dates";
import { nextDue, nextOn, repeatDays, repeatLabel, repeatRule, WEEKDAYS } from "@/lib/repeat";
import { play } from "@/lib/sound";
import type { Task, Weekday } from "@/lib/types";
import { bumpLastNumber, cn } from "@/lib/utils";
import { Icon } from "@/ui/core";
import { Collapse } from "@/ui/Motion";
import { SwitchRow } from "@/ui/overlay";

/** A task, or a calendar event with its day as `due_date`. */
type Repeating = Pick<Task, "title" | "due_date" | "repeat" | "repeat_days" | "increment">;

/** Repeat days are the setting: pick the days, none means it doesn't repeat. */
export function RepeatField({ task, now, onChange }: { task: Repeating; /** "Next" is the one after this day. */ now?: string; onChange: (p: Partial<Repeating>) => void }) {
  const days = repeatDays(task);
  const daily = days.length === 7;
  const next = nextDue(task, now);
  const bumped = bumpLastNumber(task.title);

  const set = (list: Weekday[]) => {
    play("click");
    // A repeating task needs a day to start from.
    onChange({ ...repeatRule(list), ...(list.length && !task.due_date ? { due_date: nextOn(list, today(), true) } : {}) });
  };

  return (
    <>
      <div className="px-3.5 pb-3 pt-2.5">
        <div className="flex items-center gap-2.5 text-sm">
          <Icon icon={RepeatIcon} size={15} className="text-fg-3" />
          <span className="flex-1 text-fg-2">Repeat</span>
          <span className={cn("truncate", days.length ? "font-medium text-fg" : "text-fg-3")}>{repeatLabel(task)}</span>
        </div>
        <div className="mt-2.5 flex items-center justify-between" role="group" aria-label="Repeat on">
          {WEEKDAYS.map((d) => {
            const on = days.includes(d.key);
            return (
              <button
                key={d.key}
                type="button"
                aria-pressed={on}
                aria-label={d.long}
                title={d.long}
                onClick={() => set(on ? days.filter((x) => x !== d.key) : [...days, d.key])}
                className={cn("grid size-8 place-items-center rounded-full text-xs font-medium transition-colors duration-150", on ? "bg-accent text-accent-fg" : "bg-hover text-fg-3 hover:bg-press hover:text-fg")}
              >
                {d.min}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => set(daily ? [] : WEEKDAYS.map((d) => d.key))}
            className="h-8 w-[62px] rounded-full text-xs font-medium text-fg-3 transition-colors hover:bg-hover hover:text-fg"
          >
            {daily ? "Clear" : "Every day"}
          </button>
        </div>
      </div>
      <Collapse open={days.length > 0}>
        <SwitchRow label="Numbering" checked={!!task.increment} onChange={(increment) => onChange({ increment })} className="px-3.5 py-2.5">
          <span className="block text-sm text-fg-2">Count up the number</span>
          <span className="mt-0.5 block truncate text-xs text-fg-3">
            {task.increment && bumped === task.title ? (
              "Add a number to the title, like Lecture 53"
            ) : (
              <>
                Next: <bdi>{task.increment ? bumped : task.title}</bdi>
                {next && `, ${relativeDay(next)}`}
              </>
            )}
          </span>
        </SwitchRow>
      </Collapse>
    </>
  );
}
