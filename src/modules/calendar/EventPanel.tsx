import { BookIcon, CalendarBlankIcon, ClockIcon, MapPinIcon, NoteIcon, ShapesIcon, TimerIcon, TrashIcon, XIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { DAY_MIN, type EventChange, type Occurrence, fmtRange, fromMin, toMin } from "@/lib/calendar";
import { fmtMinutes, relativeDay } from "@/lib/dates";
import { useLessonOutline, useUpdate } from "@/lib/query";
import { navigate } from "@/lib/store";
import { clockStyle } from "@/lib/time";
import type { CalendarEvent, Subject } from "@/lib/types";
import { timer, useTimer } from "@/modules/focus/timer";
import { DraftInput } from "@/modules/exams/parts";
import { RepeatField } from "@/modules/tasks/RepeatField";
import { Field, Group } from "@/modules/tasks/TaskDetail";
import { TimeInput } from "@/modules/tasks/TimeInput";
import { Button, IconButton, SidePanel } from "@/ui/core";
import { SubjectBadge } from "@/ui/icons";
import { Collapse } from "@/ui/Motion";
import { DatePicker, Select } from "@/ui/overlay";
import { RichEditor } from "@/ui/RichEditor";

interface Props {
  occurrence: Occurrence;
  subjects: Subject[];
  onClose: () => void;
  /** Date, time, length and title: for a series the page asks whether it's for one or for all that follow. */
  onChange: (change: EventChange, anchor: HTMLElement | null) => void;
  onRepeat: (change: EventChange) => void;
  onRemove: (anchor: HTMLElement) => void;
}

/** A session or event. What is on screen is one occurrence; subject, place and notes belong to the whole series. */
export function EventPanel({ occurrence: o, subjects, onClose, onChange, onRepeat, onRemove }: Props) {
  const e = o.event;
  const update = useUpdate("event");
  const patch = (p: Partial<CalendarEvent>) => update.mutate({ id: e.id, patch: p });
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const timeRef = useRef<HTMLDivElement>(null);
  const [title, setTitle] = useState(o.title);
  useEffect(() => setTitle(o.title), [o.title, e.id, o.on]);
  const start = o.time ? toMin(o.time) : null;
  const { data: allLessons = [] } = useLessonOutline(!!e.subject_id && e.repeat === "none");
  const lessons = allLessons.filter((l) => l.subject_id === e.subject_id);
  const running = useTimer((s) => s.status === "running");

  const saveTitle = () => {
    const t = title.trim();
    if (!t || t === o.title) return setTitle(o.title);
    // Without numbers every occurrence has the same name, so there is nothing to ask.
    if (!e.increment) patch({ title: t });
    else onChange({ title: t }, titleRef.current);
  };
  const setEnd = (end: string | null) => {
    if (!end || start == null) return;
    const to = toMin(end) || DAY_MIN;
    if (to > start) onChange({ duration_min: to - start }, timeRef.current);
  };

  return (
    <SidePanel>
      <div className="flex h-12 shrink-0 items-center gap-0.5 pl-5 pr-2.5">
        <span className="flex-1 text-xs text-fg-4">
          {relativeDay(o.date)}
          {start != null && `, ${fmtRange(start, o.minutes)}`}
        </span>
        <IconButton icon={TrashIcon} label="Delete" onClick={(ev) => onRemove(ev.currentTarget)} />
        <IconButton icon={XIcon} label="Close (Esc)" onClick={onClose} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">
        <textarea
          ref={titleRef}
          dir="auto"
          rows={1}
          aria-label="Title"
          value={title}
          onChange={(ev) => setTitle(ev.target.value)}
          onBlur={saveTitle}
          onKeyDown={(ev) => ev.key === "Enter" && (ev.preventDefault(), ev.currentTarget.blur())}
          className="field-sizing-content min-h-0 w-full resize-none bg-transparent font-display text-[22px] font-bold leading-snug outline-none"
        />

        <Group className="mt-4">
          <Field icon={CalendarBlankIcon} label="Day">
            <DatePicker value={o.date} allowClear={false} onChange={(date) => date && date !== o.date && onChange({ date }, timeRef.current)}>
              {relativeDay(o.date)}
            </DatePicker>
          </Field>
          <Field icon={ClockIcon} label="Time">
            <div ref={timeRef} className="flex items-center">
              <TimeInput value={o.time} label="Starts" placeholder="All day" onChange={(time) => onChange({ time }, timeRef.current)} />
              {start != null && (
                <span className="anim-fade flex items-center">
                  <span className="text-fg-4">–</span>
                  <TimeInput value={fromMin(Math.min(DAY_MIN, start + o.minutes))} label="Ends" after={fromMin(start)} onChange={setEnd} align="left" className={clockStyle() === "12" ? "w-[74px]" : "w-[58px]"} />
                  <span className="whitespace-nowrap pr-2 text-right text-fg-3 tabular">{fmtMinutes(o.minutes)}</span>
                </span>
              )}
            </div>
          </Field>
        </Group>

        <Group className="mt-3">
          <RepeatField task={{ title: o.title, due_date: o.date, repeat: e.repeat, repeat_days: e.repeat_days, increment: e.increment }} now={o.date} onChange={({ due_date: _, repeat_days, ...c }) => onRepeat({ ...c, ...(repeat_days ? { repeat_days } : {}) })} />
        </Group>

        <Group className="mt-3">
          <Field icon={ShapesIcon} label="Kind">
            <Select
              value={e.kind}
              align="end"
              options={[
                { value: "session", label: "Session" },
                { value: "event", label: "Event" },
              ]}
              onChange={(kind) => patch({ kind })}
            />
          </Field>
          <Field icon={BookIcon} label="Subject">
            <Select
              value={e.subject_id ?? "none"}
              align="end"
              options={[{ value: "none", label: "None" }, ...subjects.map((s) => ({ value: s.id, label: s.name, lead: <SubjectBadge icon={s.icon} color={s.color} size={16} /> }))]}
              onChange={(v) => patch({ subject_id: v === "none" ? null : v, lesson_id: null })}
            />
          </Field>
          <Collapse open={!!e.subject_id && e.repeat === "none"}>
            <Field icon={NoteIcon} label="Lesson">
              <Select value={e.lesson_id ?? "none"} align="end" options={[{ value: "none", label: "None" }, ...lessons.map((l) => ({ value: l.id, label: l.name }))]} onChange={(v) => patch({ lesson_id: v === "none" ? null : v })} />
            </Field>
          </Collapse>
          <Field icon={MapPinIcon} label="Where">
            <DraftInput
              value={e.location ?? ""}
              aria-label="Where"
              placeholder="Centre, teacher or link"
              normalize={(v) => v.trim()}
              onCommit={(v) => patch({ location: v || null })}
              className="h-7 rounded-md px-2 text-right text-sm transition-colors placeholder:text-fg-3 hover:bg-hover focus:bg-hover"
            />
          </Field>
        </Group>

        <div className="mt-5 px-1">
          <RichEditor key={e.id} value={e.notes} onChange={(notes) => patch({ notes })} placeholder="Add notes and links…" compact />
        </div>
      </div>
      {e.kind === "session" && (
        <div className="shrink-0 px-5 pb-5 pt-2">
          <Button
            variant="solid"
            size="lg"
            icon={TimerIcon}
            className="w-full"
            onClick={() => {
              if (!running) {
                timer.setTask(null, e.subject_id);
                timer.start();
              }
              navigate("focus");
            }}
          >
            {running ? "Open the timer" : "Time this session"}
          </Button>
        </div>
      )}
    </SidePanel>
  );
}
