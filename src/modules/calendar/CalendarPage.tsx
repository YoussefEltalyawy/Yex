import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PageHeader } from "@/app/PageHeader";
import { backend } from "@/lib/backend";
import { changeFrom, type EventChange, findOccurrence, fromMin, type Occurrence, withException } from "@/lib/calendar";
import { addDays, fmtFullDate, formatDate, parseDate, shiftDate, toDateStr, today, weekStart } from "@/lib/dates";
import { invalidateAll, useList, useRemove, useRow, useSetting, useUpdate } from "@/lib/query";
import { WEEKDAYS } from "@/lib/repeat";
import { play } from "@/lib/sound";
import { navigate, useApp } from "@/lib/store";
import { toast } from "@/lib/toast";
import type { CalendarEvent, Exam } from "@/lib/types";
import { ExamDetail } from "@/modules/exams/ExamDetail";
import { TaskDetail } from "@/modules/tasks/TaskDetail";
import type { PageProps } from "@/modules/types";
import { Button, IconButton, PanelSlot } from "@/ui/core";
import { Slide } from "@/ui/Motion";
import { Menu, type MenuItem, Segmented } from "@/ui/overlay";
import { CreatePopover, type Draft, draftTitle } from "./CreatePopover";
import { type CalItem, keepKey, keepOccurrenceKey, keyOf, occurrenceKey, TASK_MINUTES, useCalendar } from "./data";
import type { Place } from "./drag";
import { EventPanel } from "./EventPanel";
import { MonthView } from "./MonthView";
import { WeekView } from "./WeekView";

type View = "day" | "week" | "month";
const VIEWS: { value: View; label: string }[] = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
];
const OPEN = ["event", "on", "task", "exam"];

const setParams = (p: Record<string, string | undefined>) => {
  const all: Record<string, string | undefined> = { ...useApp.getState().route.params, new: undefined, ...p };
  useApp.getState().navigate("calendar", Object.fromEntries(Object.entries(all).filter((e): e is [string, string] => e[1] !== undefined)), { replace: true });
};
/** Opens one thing in the side panel, or closes it. */
const show = (p: Record<string, string | undefined> = {}) => setParams({ ...Object.fromEntries(OPEN.map((k) => [k, undefined])), ...p });

const report = (e: unknown) => toast(String(e), { tone: "danger" });

export default function CalendarPage({ params }: PageProps) {
  const [view, setView] = useSetting<View>("calendar.view", "week");
  const { data: subjects = [] } = useList("subject", { filter: { archived: false } });
  const event = useRow("event", params.event).data as CalendarEvent | undefined;
  const { data: exams = [] } = useList("exam", { filter: { id: params.exam ?? "" } }, !!params.exam);
  const exam = exams.find((e) => e.id === params.exam) as Exam | undefined;
  const occurrence = useMemo(() => (event && event.id === params.event ? findOccurrence(event, params.on) : undefined), [event, params.event, params.on]);

  const date = params.date ?? occurrence?.date ?? today();
  const week = toDateStr(weekStart(parseDate(date)));
  const data = useCalendar(view === "month" ? date : week);
  const go = (d: string) => setParams({ date: d });
  /** Goes to today. Already there, today still answers: its number pulses and the hours glide to now. */
  const [here, setHere] = useState(0);
  const toToday = () => {
    go(today());
    setHere(Date.now());
  };
  useEffect(() => {
    if (!here) return;
    const t = window.setTimeout(() => setHere(0), 700);
    return () => window.clearTimeout(t);
  }, [here]);
  const openDay = (d: string) => {
    if (view === "day" && d === date) return setView("week");
    go(d);
    setView("day");
  };
  const step = (n: number) => {
    if (view === "day") return go(shiftDate(date, n));
    if (view === "week") return go(shiftDate(week, 7 * n));
    const d = parseDate(date);
    go(toDateStr(new Date(d.getFullYear(), d.getMonth() + n, 1)));
  };

  /* ---- Changing things. A moved block stays where it was dropped until the saved data agrees. ---- */
  const [held, setHeld] = useState<({ key: string } & Place) | null>(null);
  const [landed, setLanded] = useState<string | null>(null);
  const updateTask = useUpdate("task");
  const removeEvent = useRemove("event", "Session");
  const save = useCallback(async (work: () => Promise<unknown>) => {
    try {
      await work();
      await invalidateAll();
    } catch (e) {
      report(e);
    }
    setHeld(null);
  }, []);

  const [asking, setAsking] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const nowhere = useRef<HTMLElement>(null);
  const ask = (point: { x: number; y: number }, items: MenuItem[]) => setAsking({ ...point, items });
  /** Closing the question without an answer puts the block back. */
  const answered = useRef(false);
  const below = (el: HTMLElement | null) => {
    const r = el?.getBoundingClientRect();
    return r ? { x: r.left, y: r.bottom + 4 } : { x: window.innerWidth / 2, y: window.innerHeight / 3 };
  };

  const changeOne = (o: Occurrence, c: EventChange) =>
    save(() => backend().update("event", o.event.id, withException(o.event, o.on, c as Omit<EventChange, "repeat" | "repeat_days" | "increment">)));

  /** From this one on. The open panel follows to the series that carries on. */
  const changeRest = (o: Occurrence, c: EventChange) =>
    save(async () => {
      const { end, start } = changeFrom(o, c);
      const e = o.event;
      const key = occurrenceKey(e.id, o.on);
      let id = e.id;
      if (end) {
        const row = await backend().create("event", start);
        id = row.id;
        keepKey(id, keyOf(e.id));
        await backend().update("event", e.id, end);
      } else await backend().update("event", id, start);
      keepOccurrenceKey(id, start.date!, key);
      if (useApp.getState().route.params.event === e.id) show({ event: id, on: start.date });
    });

  const changeEvent = (o: Occurrence, c: EventChange, point: { x: number; y: number }) => {
    if (o.event.repeat === "none") return void save(() => backend().update("event", o.event.id, c));
    const verb = "date" in c || "time" in c ? "Move" : "Change";
    ask(point, [
      { label: `${verb} only this one`, onSelect: () => changeOne(o, c) },
      { label: `${verb} this and all after it`, onSelect: () => changeRest(o, c) },
    ]);
  };

  const removeOccurrence = (o: Occurrence, el: HTMLElement) => {
    const e = o.event;
    if (e.repeat === "none") return void removeEvent.mutate(e.id, { onSuccess: () => show() });
    const undo = (label: string, patch: Partial<CalendarEvent>) =>
      save(async () => {
        await backend().update("event", e.id, patch);
        show();
        const back = Object.fromEntries(Object.keys(patch).map((k) => [k, e[k as keyof CalendarEvent]])) as Partial<CalendarEvent>;
        toast(label, { action: { label: "Undo", run: () => void save(() => backend().update("event", e.id, back)) } });
      });
    ask(below(el), [
      { label: "Delete only this one", onSelect: () => undo(`${o.title} deleted`, withException(e, o.on, { skip: true })) },
      {
        label: "Delete this and all after it",
        danger: true,
        onSelect: () => {
          const { end } = changeFrom(o, {});
          if (end) undo("Series ended", end);
          else removeEvent.mutate(e.id, { onSuccess: () => show() });
        },
      },
    ]);
  };

  const onDrop = (i: CalItem, to: Place, point: { x: number; y: number }, resized: boolean) => {
    setHeld({ key: i.key, date: to.date, start: to.start, minutes: to.minutes });
    setLanded(i.key);
    window.setTimeout(() => setLanded(null), 280);
    const time = to.start == null ? null : fromMin(to.start);
    if (i.kind === "task") save(() => backend().update("task", i.id, { due_date: to.date, due_time: time, ...(resized ? { estimate_min: to.minutes } : {}) }));
    else if (i.kind === "exam") save(() => backend().update("exam", i.id, { date: to.date, time, ...(resized ? { duration_min: to.minutes } : {}) }));
    else if (i.kind === "goal") save(() => backend().update("goal", i.id, { target_date: to.date }));
    else if (i.occurrence) {
      const o = i.occurrence;
      changeEvent(o, resized ? { duration_min: to.minutes } : { ...(to.date !== o.date ? { date: to.date } : {}), ...(time !== o.time ? { time } : {}) }, point);
    }
  };

  /* ---- Creating ---- */
  const [draft, setDraft] = useState<Draft | null>(null);
  const saving = useRef(false);
  const onCreate = (at: Place) => {
    // The press that closes an open draft doesn't start another one.
    if (draft) return;
    show();
    setDraft({ ...at, key: `draft-${Date.now()}`, kind: at.start == null ? "task" : "session", title: "", subject_id: null, weekly: false });
  };
  const saveDraft = async () => {
    if (!draft || saving.current) return;
    saving.current = true;
    const d = draft;
    const base = { title: draftTitle(d, subjects.find((s) => s.id === d.subject_id)), subject_id: d.subject_id };
    const time = d.start == null ? null : fromMin(d.start);
    const weekly = d.weekly && d.kind !== "quiz";
    const repeat = { repeat: weekly ? "weekly" : "none", repeat_days: weekly ? [WEEKDAYS.find((w) => w.js === parseDate(d.date).getDay())!.key] : [] } as const;
    const b = backend();
    play("pop");
    await save(async () => {
      if (d.kind === "task") keepKey((await b.create("task", { ...base, due_date: d.date, due_time: time, estimate_min: d.start == null ? null : d.minutes, ...repeat, repeat_days: [...repeat.repeat_days] })).id, d.key);
      else if (d.kind === "quiz") keepKey((await b.create("exam", { ...base, kind: "quiz", date: d.date, time, duration_min: d.start == null ? null : d.minutes })).id, d.key);
      else keepOccurrenceKey((await b.create("event", { ...base, kind: d.kind, date: d.date, time, duration_min: d.minutes, ...repeat, repeat_days: [...repeat.repeat_days] })).id, d.date, d.key);
    });
    saving.current = false;
    setDraft(null);
  };

  const items = useMemo(() => {
    const out = held ? data.items.map((i) => (i.key === held.key ? { ...i, ...held } : i)) : data.items;
    // Once saved, the real one is there under the draft's key.
    if (!draft || out.some((i) => i.key === draft.key)) return out;
    const subject = data.subjects[draft.subject_id ?? ""];
    return [...out, { key: draft.key, kind: "draft", id: "", date: draft.date, start: draft.start, minutes: draft.minutes, title: draftTitle(draft, subject), color: subject?.color ?? "sand", subject } satisfies CalItem];
  }, [data, held, draft]);

  const newDraft = () => {
    const now = new Date();
    const onShow = view === "day" ? date === today() : view === "week" ? week <= today() && today() < shiftDate(week, 7) : date.slice(0, 7) === today().slice(0, 7);
    onCreate({ date: onShow ? today() : date, start: view === "month" ? null : onShow ? Math.min(22, now.getHours() + 1) * 60 : 17 * 60, minutes: 60 });
  };
  useEffect(() => {
    if (params.new) newDraft();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.new]);

  /* ---- Opening ---- */
  const onOpen = (i: CalItem) => {
    if (i.kind === "reviews") return navigate("review", i.date <= today() ? { start: "1", label: "Due today" } : {});
    if (i.kind === "goal") return navigate("vision", { view: "goals", goal: i.id });
    if (i.kind === "win") return navigate("vision", { view: "wins" });
    if (i.kind === "milestone") return navigate("settings");
    if (i.key === selected) return show();
    // Pinned to the week on show: opening something never turns the page.
    show(i.occurrence ? { date, event: i.id, on: i.occurrence.on } : { date, [i.kind]: i.id });
  };
  const selected = occurrence ? occurrenceKey(occurrence.event.id, occurrence.on) : params.task || params.exam ? keyOf((params.task ?? params.exam)!) : null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, [contenteditable='true'], [role='menu']") || e.ctrlKey || e.metaKey || e.altKey || draft || asking) return;
      const k = e.key.toLowerCase();
      if (k === "escape") show();
      else if (k === "arrowleft") step(-1);
      else if (k === "arrowright") step(1);
      else if (k === "t") toToday();
      else if (k === "d") setView("day");
      else if (k === "w") setView("week");
      else if (k === "m") setView("month");
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // A week belongs to the month most of it is in.
  const shownOn = view === "week" ? addDays(parseDate(week), 3) : parseDate(date);
  const heading = view === "day" ? { id: date, text: fmtFullDate(shownOn) } : { id: toDateStr(shownOn).slice(0, 7), text: formatDate(shownOn, { month: "long", year: "numeric" }) };
  const common = { here, onDay: openDay, data, items, selected, onOpen, onDrop, onCreate, onDone: (i: CalItem, done: boolean) => updateTask.mutate({ id: i.id, patch: { done } }) };
  return (
    <>
      <PageHeader
        crumbs={[
          {
            label: (
              <span className="flex items-baseline gap-3">
                Calendar
                <Slide id={heading.id} className="font-quote text-[19px] font-normal tracking-[-0.01em] text-fg-3">
                  {heading.text}
                </Slide>
              </span>
            ),
          },
        ]}
        onAdd={newDraft}
        addLabel="New session, task or event"
        actions={
          <>
            <IconButton icon={CaretLeftIcon} label={`Earlier ${view} (←)`} size="md" onClick={() => step(-1)} />
            <Button size="sm" variant="outline" onClick={toToday} title="Today (T)">
              Today
            </Button>
            <IconButton icon={CaretRightIcon} label={`Later ${view} (→)`} size="md" onClick={() => step(1)} />
            <Segmented value={view} options={VIEWS} onChange={setView} size="sm" className="ml-2" />
          </>
        }
      />
      <div className="panel-over flex min-h-0 flex-1 overflow-hidden">
        <div key={view === "month" ? "month" : "hours"} className="anim-fade flex min-h-0 min-w-0 flex-1 flex-col px-[14px] pb-4 pt-1">
          {view === "month" ? <MonthView {...common} date={date} /> : <WeekView {...common} date={week} day={view === "day" ? date : null} landed={landed} />}
        </div>
        <div className="panel-over-slot flex">
        <PanelSlot>
          {occurrence ? (
            <EventPanel
              key="event"
              occurrence={occurrence}
              subjects={subjects}
              onClose={() => show()}
              onChange={(c, el) => changeEvent(occurrence, c, below(el))}
              onRepeat={(c) => changeRest(occurrence, c)}
              onRemove={(el) => removeOccurrence(occurrence, el)}
            />
          ) : params.task ? (
            <TaskDetail key={params.task} id={params.task} onClose={() => show()} />
          ) : (
            exam && <ExamDetail key={exam.id} exam={exam} subjects={subjects} onClose={() => show()} />
          )}
        </PanelSlot>
        </div>
      </div>
      <CreatePopover draft={draft} subjects={subjects} onChange={(p) => setDraft((d) => d && { ...d, ...p, ...(p.kind === "task" && d.start == null ? { minutes: TASK_MINUTES } : {}) })} onClose={() => !saving.current && setDraft(null)} onSave={saveDraft} />
      <Menu
        open={!!asking}
        point={asking}
        anchor={nowhere}
        items={(asking?.items ?? []).map((i) => ({ ...i, onSelect: () => ((answered.current = true), i.onSelect?.()) }))}
        onClose={() => {
          setAsking(null);
          if (!answered.current) setHeld(null);
          answered.current = false;
        }}
      />
    </>
  );
}
