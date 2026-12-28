import { BookIcon, CalendarBlankIcon, ClockIcon, FlagIcon, HourglassMediumIcon, NoteIcon, SunHorizonIcon, TimerIcon, TrashIcon, XIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { fmtMinutes, relativeDay, timeAgo } from "@/lib/dates";
import { useLessonOutline, useList, useRemove, useRow, useUpdate } from "@/lib/query";
import { navigate } from "@/lib/store";
import type { Id, Priority } from "@/lib/types";
import { fmtUsual, useUsual } from "@/lib/usual";
import { cn } from "@/lib/utils";
import { timer, useTimer } from "@/modules/focus/timer";
import { Button, Icon, IconButton, SidePanel } from "@/ui/core";
import { Check, DatePicker, Select } from "@/ui/overlay";
import { RichEditor } from "@/ui/RichEditor";
import { SubjectBadge } from "@/ui/icons";
import { Collapse } from "@/ui/Motion";
import { RepeatField } from "./RepeatField";
import { detectDir } from "@/ui/editor/dir";
import { SubtaskEditor } from "./Subtasks";
import { TimeInput } from "./TimeInput";

/** Settings group: a barely-there tint, lighter than a Well, because several stack in one panel. */
export function Group({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("divide-y divide-stroke overflow-hidden rounded-xl bg-[rgb(var(--fg-rgb)/0.025)]", className)}>{children}</div>;
}

/** One line of a settings group: name on the left, value on the right edge. */
export function Field({ icon, label, children }: { icon: typeof FlagIcon; label: string; children: React.ReactNode }) {
  return (
    <div className="flex h-10 items-center gap-2.5 pl-3.5 pr-1.5 text-sm">
      <Icon icon={icon} size={15} className="text-fg-3" />
      <span className="shrink-0 text-fg-2">{label}</span>
      <div className="flex min-w-0 flex-1 justify-end">{children}</div>
    </div>
  );
}

const PRIORITIES: { value: Priority; label: string; tint?: string }[] = [
  { value: "none", label: "None" },
  { value: "low", label: "Low", tint: "sky" },
  { value: "medium", label: "Medium", tint: "butter" },
  { value: "high", label: "High", tint: "rose" },
];

export function TaskDetail({ id, onClose }: { id: Id; onClose: () => void }) {
  const row = useRow("task", id).data;
  // Deleting closes the panel: keep the last row so it can slide out.
  const kept = useRef(row);
  if (row) kept.current = row;
  const task = kept.current;
  const update = useUpdate("task");
  const remove = useRemove("task", "Task");
  const { data: subjects = [] } = useList("subject");
  const { data: allLessons = [] } = useLessonOutline(!!task);
  const lessons = task?.subject_id ? allLessons.filter((l) => l.subject_id === task.subject_id) : allLessons;
  const { data: sessions = [] } = useList("focus_session", { filter: { task_id: id } });
  const [title, setTitle] = useState("");
  useEffect(() => setTitle(task?.title ?? ""), [task?.id, task?.title]);
  const [estimate, setEstimate] = useState("");
  useEffect(() => setEstimate(String(task?.estimate_min ?? "")), [task?.id, task?.estimate_min]);
  const focusing = useTimer((s) => s.taskId === id && s.status !== "idle");

  const usual = useUsual();
  if (!task) return null;
  const patch = (p: Parameters<typeof update.mutate>[0]["patch"]) => update.mutate({ id, patch: p });
  const times = new Map<string, number>();
  for (const p of sessions.flatMap((s) => s.parts ?? [])) times.set(p.id, (times.get(p.id) ?? 0) + p.sec / 60);
  const expected = usual.task(task);
  const spent = sessions.reduce((a, s) => a + s.duration_sec, 0) / 60;

  return (
    <SidePanel>
      <div className="flex h-12 shrink-0 items-center gap-0.5 pl-5 pr-2.5">
        <span className="flex-1 text-xs text-fg-4">{task.done_at ? `Completed ${timeAgo(task.done_at)}` : `Created ${timeAgo(task.created_at)}`}</span>
        <IconButton icon={TrashIcon} label="Delete task" onClick={() => remove.mutate(id, { onSuccess: onClose })} />
        <IconButton icon={XIcon} label="Close (Esc)" onClick={onClose} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">
        <div dir={detectDir(title) ?? "ltr"} className="flex items-start gap-3">
          <Check checked={task.done} priority={task.priority} size={22} className="mt-[5px]" onChange={(done) => patch({ done })} />
          <textarea
            dir="auto"
            rows={1}
            aria-label="Task title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => title.trim() && title !== task.title && patch({ title: title.trim() })}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), (e.target as HTMLTextAreaElement).blur())}
            className={cn("field-sizing-content min-h-0 w-full resize-none bg-transparent font-display text-[22px] font-bold leading-snug outline-none", task.done && "text-fg-3 line-through")}
          />
        </div>

        <Group className="mt-4">
          <SubtaskEditor task={task} times={times} />
        </Group>

        <Group className="mt-3">
          <Field icon={CalendarBlankIcon} label="Due">
            <DatePicker value={task.due_date} onChange={(due_date) => patch({ due_date })}>
              {task.due_date ? relativeDay(task.due_date) : <span className="text-fg-3">No date</span>}
            </DatePicker>
          </Field>
          <Collapse open={!!task.due_date}>
            <Field icon={SunHorizonIcon} label="Time">
              <TimeInput value={task.due_time ?? null} onChange={(due_time) => patch({ due_time })} label="Start time" />
            </Field>
          </Collapse>
          <Field icon={FlagIcon} label="Priority">
            <Select value={task.priority} options={PRIORITIES} align="end" onChange={(priority) => patch({ priority })} />
          </Field>
          <Field icon={ClockIcon} label="Estimate">
            <label className="flex h-7 items-center rounded-md px-2 transition-colors focus-within:bg-hover hover:bg-hover">
              {spent > 0 && <span className="mr-2 text-fg-3">{fmtMinutes(spent)} focused</span>}
              <input
                inputMode="numeric"
                placeholder="None"
                aria-label="Estimate in minutes"
                value={estimate}
                onChange={(e) => setEstimate(e.target.value.replace(/\D/g, ""))}
                onBlur={() => String(task.estimate_min ?? "") !== estimate && patch({ estimate_min: Number(estimate) || null })}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                className="w-10 bg-transparent text-right tabular outline-none placeholder:text-fg-3"
              />
              {estimate && <span className="ml-1">min</span>}
            </label>
          </Field>
        </Group>

        <Collapse open={!!expected && !task.done}>
          {expected && (
            <div className="flex items-center gap-2 px-3.5 pt-2.5 text-sm text-fg-3">
              <Icon icon={HourglassMediumIcon} size={15} className="shrink-0" />
              <span className="min-w-0 flex-1 truncate" title={`Your last ${expected.times}: ${fmtMinutes(expected.low)} to ${fmtMinutes(expected.high)}`}>
                Usually takes {fmtUsual(expected.min)}
              </span>
              <Collapse open={task.estimate_min !== Math.round(expected.min / 5) * 5}>
                <button type="button" onClick={() => patch({ estimate_min: Math.max(5, Math.round(expected.min / 5) * 5) })} className="-mr-2 rounded-md px-2 py-0.5 font-medium text-accent transition-colors hover:bg-hover">
                  Use as estimate
                </button>
              </Collapse>
            </div>
          )}
        </Collapse>

        <Group className="mt-3">
          <RepeatField task={task} onChange={patch} />
        </Group>

        <Group className="mt-3">
          <Field icon={BookIcon} label="Subject">
            <Select
              value={task.subject_id ?? "none"}
              align="end"
              options={[{ value: "none", label: "None" }, ...subjects.map((s) => ({ value: s.id, label: s.name, lead: <SubjectBadge icon={s.icon} color={s.color} size={16} /> }))]}
              onChange={(v) => patch({ subject_id: v === "none" ? null : v, lesson_id: null })}
            />
          </Field>
          {task.subject_id && (
            <Field icon={NoteIcon} label="Lesson">
              <Select
                value={task.lesson_id ?? "none"}
                align="end"
                options={[{ value: "none", label: "None" }, ...lessons.map((l) => ({ value: l.id, label: l.name }))]}
                onChange={(v) => patch({ lesson_id: v === "none" ? null : v })}
              />
            </Field>
          )}
        </Group>

        <div className="mt-5 px-1">
          <RichEditor key={task.id} value={task.notes} onChange={(notes) => patch({ notes })} placeholder="Add notes and links…" compact />
        </div>
      </div>
      {!task.done && (
        <div className="shrink-0 px-5 pb-5 pt-2">
          <Button
            variant="solid"
            size="lg"
            icon={TimerIcon}
            className="w-full"
            onClick={() => {
              timer.setTask(task.id, task.subject_id);
              if (useTimer.getState().status !== "running") timer.start();
              navigate("focus");
            }}
          >
            {focusing ? "Focusing on this" : "Focus on this"}
          </Button>
        </div>
      )}
    </SidePanel>
  );
}
