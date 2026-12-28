import { CalendarBlankIcon, CaretRightIcon, ClockIcon, DotsThreeIcon, HourglassMediumIcon, PencilSimpleIcon, RepeatIcon, TimerIcon, TrashIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { daysUntil, fmtMinutes, relativeDay, today } from "@/lib/dates";
import { useRemove, useUpdate } from "@/lib/query";
import { repeatLabel } from "@/lib/repeat";
import { navigate, useApp } from "@/lib/store";
import { fmtTime } from "@/lib/time";
import type { Subject, Task } from "@/lib/types";
import { fmtUsual, useUsual } from "@/lib/usual";
import { cn } from "@/lib/utils";
import { timer, useTimer } from "@/modules/focus/timer";
import { Icon, IconButton } from "@/ui/core";
import { detectDir } from "@/ui/editor/dir";
import { subjectIcon } from "@/ui/icons";
import { Collapse } from "@/ui/Motion";
import { Check, Menu, usePopover } from "@/ui/overlay";
import { SubtaskTicks } from "./Subtasks";

/** Long enough for the tick to finish before the list re-sorts and the row moves away. */
const COMPLETE_DELAY = 550;

export function TaskRow({ task, subject, onOpen, showDate = true, compact, selected }: { task: Task; subject?: Subject; onOpen?: (t: Task) => void; showDate?: boolean; compact?: boolean; selected?: boolean }) {
  const update = useUpdate("task");
  const remove = useRemove("task", "Task");
  const menu = usePopover();
  const focusing = useTimer((s) => s.taskId === task.id && s.status !== "idle");
  const usual = useUsual();
  const expected = task.done || task.estimate_min ? null : usual.task(task);
  const [open, setOpen] = useState(false);
  const subtasks = task.subtasks ?? [];
  const subtasksDone = subtasks.filter((s) => s.done).length;
  const rowRef = useRef<HTMLDivElement>(null);
  const rtl = detectDir(task.title) === "rtl";
  const overdue = !task.done && task.due_date && task.due_date < today();

  // Ticking shows immediately but saves after the animation; unticking in time cancels, leaving the page saves at once.
  const [ticked, setTicked] = useState(false);
  const flush = useRef<(() => void) | null>(null);
  const done = task.done || ticked;
  const setDone = (value: boolean) => {
    if (!value) {
      if (!flush.current) return update.mutate({ id: task.id, patch: { done: false } });
      flush.current = null;
      return setTicked(false);
    }
    setTicked(true);
    const save = () => {
      if (flush.current !== save) return;
      flush.current = null;
      update.mutate({ id: task.id, patch: { done: true } }, { onError: () => setTicked(false) });
    };
    flush.current = save;
    window.setTimeout(save, COMPLETE_DELAY);
  };
  useEffect(() => () => flush.current?.(), []);
  useEffect(() => setTicked(false), [task.done]);

  const startFocus = () => {
    timer.setTask(task.id, task.subject_id);
    if (useTimer.getState().status !== "running") timer.start();
    if (useApp.getState().route.name !== "home") navigate("focus");
  };

  return (
    <div
      ref={rowRef}
      dir={rtl ? "rtl" : "ltr"}
      onClick={() => onOpen?.(task)}
      onContextMenu={menu.openAt}
      className={cn(
        "group relative flex items-start gap-3 rounded-lg px-2.5 transition-colors duration-100",
        compact ? "py-[7px]" : "py-2",
        selected ? "bg-selected" : "hover:bg-hover",
        onOpen && "cursor-default",
      )}
    >
      <Check checked={done} priority={task.priority} onChange={setDone} className="mt-px" />
      <div className="min-w-0 flex-1">
        <div className={cn("truncate text-base leading-[19px] transition-colors duration-300", done ? "text-fg-3" : "text-fg")} dir="auto">
          <span className={cn("bg-[linear-gradient(currentColor,currentColor)] bg-no-repeat bg-[position:0_58%] transition-[background-size] duration-500 ease-out", rtl && "bg-[position:100%_58%]", done ? "bg-[length:100%_1px]" : "bg-[length:0%_1px]")}>
          {task.title}</span>
        </div>
        <Collapse open={!!(subject || subtasks.length > 0 || (showDate && task.due_date) || task.due_time || task.estimate_min || expected || task.repeat !== "none" || focusing)}>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 pt-0.5 text-xs text-fg-3">
            {focusing && (
              <span className="flex items-center gap-1 font-medium text-accent">
                <Icon icon={TimerIcon} size={12} /> Focusing
              </span>
            )}
            {subject && (
              <span className="flex items-center gap-1">
                <Icon icon={subjectIcon(subject.icon)} size={12} className={cn("tint-text", `tint-${subject.color}`)} />
                {subject.name}
              </span>
            )}
            {subtasks.length > 0 && (
              <button
                type="button"
                aria-expanded={open}
                aria-label={`Subtasks, ${subtasksDone} of ${subtasks.length} done`}
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(!open);
                }}
                className="-mx-1 flex items-center gap-1 rounded-md px-1 tabular transition-colors hover:bg-press hover:text-fg-2"
              >
                <Icon icon={CaretRightIcon} size={10} strokeWidth={2} className={cn("transition-transform duration-150", open ? "rotate-90" : rtl && "rotate-180")} />
                {subtasksDone}/{subtasks.length}
              </button>
            )}
            {(showDate || task.due_time) && task.due_date && (
              <span className={cn("flex items-center gap-1", overdue && "text-danger")}>
                <Icon icon={CalendarBlankIcon} size={12} />
                <span dir="ltr">
                  {showDate && (overdue && daysUntil(task.due_date) < -1 ? `${-daysUntil(task.due_date)} days overdue` : relativeDay(task.due_date))}
                  {showDate && !overdue && task.due_time && ","} {!(showDate && overdue) && task.due_time && fmtTime(task.due_time)}
                </span>
              </span>
            )}
            {!!task.estimate_min && (
              <span className="flex items-center gap-1">
                <Icon icon={ClockIcon} size={12} />
                {fmtMinutes(task.estimate_min)}
              </span>
            )}
            {expected && (
              <span className="flex items-center gap-1" title={`From your last ${expected.times} like it`}>
                <Icon icon={HourglassMediumIcon} size={12} />
                usually {fmtUsual(expected.min)}
              </span>
            )}
            {task.repeat !== "none" && (
              <span className="flex items-center gap-1">
                <Icon icon={RepeatIcon} size={12} />
                {repeatLabel(task)}
              </span>
            )}
          </div>
        </Collapse>
        <Collapse open={open && subtasks.length > 0}>
          <SubtaskTicks task={task} />
        </Collapse>
      </div>
      <div className={cn("flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100", menu.open && "opacity-100")} onClick={(e) => e.stopPropagation()}>
        {!task.done && <IconButton icon={TimerIcon} label="Focus on this" size="xs" onClick={startFocus} />}
        <IconButton ref={menu.ref} icon={DotsThreeIcon} label="More" size="xs" onClick={menu.toggle} />
      </div>
      <Menu
        open={menu.open}
        onClose={menu.close}
        anchor={menu.ref}
        point={menu.point}
        align="end"
        items={[
          { label: "Focus on this", icon: TimerIcon, onSelect: startFocus, disabled: task.done },
          ...(onOpen ? [{ label: "Edit details", icon: PencilSimpleIcon, onSelect: () => onOpen(task) }] : []),
          { label: "Move to today", icon: CalendarBlankIcon, onSelect: () => update.mutate({ id: task.id, patch: { due_date: today() } }), disabled: task.due_date === today() },
          { separator: true, label: "" },
          { label: "Delete", icon: TrashIcon, danger: true, onSelect: () => remove.mutate(task.id) },
        ]}
      />
    </div>
  );
}
