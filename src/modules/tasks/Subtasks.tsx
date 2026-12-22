import { ListChecksIcon, PlusIcon, XIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { useList, useUpdate } from "@/lib/query";
import { play } from "@/lib/sound";
import type { Subtask, Task } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Icon } from "@/ui/core";
import { Collapse, MotionList } from "@/ui/Motion";
import { Check } from "@/ui/overlay";

/** The parts of a lecture; offered until the student has a set of their own. */
const LECTURE_PARTS = ["Explanation video", "Classwork", "Homework"];

/** Subtasks are one array on the task, so quick edits must build on each other, not on the last render. */
function useSubtasks(task: Task) {
  const update = useUpdate("task");
  const latest = useRef<Subtask[]>([]);
  latest.current = task.subtasks ?? [];
  const set = (fn: (list: Subtask[]) => Subtask[]) => {
    latest.current = fn(latest.current);
    update.mutate({ id: task.id, patch: { subtasks: latest.current } });
  };
  return {
    list: task.subtasks ?? [],
    add: (titles: string[]) => set((l) => [...l, ...titles.map((title) => ({ id: crypto.randomUUID(), title, done: false }))]),
    toggle: (id: string, done: boolean) => set((l) => l.map((s) => (s.id === id ? { ...s, done } : s))),
    rename: (id: string, title: string) => set((l) => l.map((s) => (s.id === id ? { ...s, title } : s))),
    remove: (id: string) => set((l) => l.filter((s) => s.id !== id)),
  };
}

/** The set used last, from the same subject when there is one. */
function useSuggestedParts(task: Task): string[] {
  const { data = [] } = useList("task", { order_by: "-created_at", limit: 200 });
  const used = data.filter((t) => t.id !== task.id && t.subtasks?.length);
  const from = used.find((t) => t.subject_id === task.subject_id) ?? used[0];
  return from?.subtasks?.map((s) => s.title) ?? LECTURE_PARTS;
}

function SubtaskTitle({ value, done, onCommit, onEnter }: { value: string; done: boolean; onCommit: (v: string) => void; onEnter: () => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      dir="auto"
      aria-label="Subtask"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft.trim() !== value && onCommit(draft.trim())}
      onKeyDown={(e) => {
        if (e.key === "Enter") onEnter();
        if (e.key === "Backspace" && !draft) e.currentTarget.blur();
      }}
      className={cn("h-full min-w-0 flex-1 bg-transparent text-sm outline-none", done && "text-fg-3 line-through decoration-fg-4")}
    />
  );
}

/** Editable checklist for the task panel. */
export function SubtaskEditor({ task }: { task: Task }) {
  const { list, add, toggle, rename, remove } = useSubtasks(task);
  const suggested = useSuggestedParts(task);
  const [text, setText] = useState("");
  const addRef = useRef<HTMLInputElement>(null);
  const submit = (raw: string) => {
    const titles = raw
      .split(/\r?\n/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (!titles.length) return;
    add(titles);
    play("pop");
    setText("");
  };

  return (
    <div className="py-1">
      <div className="flex h-9 items-center gap-2.5 px-3.5 text-sm">
        <Icon icon={ListChecksIcon} size={15} className="text-fg-3" />
        <span className="flex-1 text-fg-2">Subtasks</span>
        {list.length > 0 && (
          <span className="tabular text-fg-3">
            {list.filter((s) => s.done).length} of {list.length}
          </span>
        )}
      </div>
      <MotionList>
        {list.map((s) => (
          <div key={s.id} className="group/sub flex h-8 items-center gap-2.5 pl-3.5 pr-2 transition-colors hover:bg-hover">
            <Check checked={s.done} size={16} onChange={(v) => toggle(s.id, v)} />
            <SubtaskTitle value={s.title} done={s.done} onCommit={(t) => (t ? rename(s.id, t) : remove(s.id))} onEnter={() => addRef.current?.focus()} />
            <button
              type="button"
              aria-label={`Remove ${s.title}`}
              onClick={() => remove(s.id)}
              className="grid size-6 place-items-center rounded-md text-fg-4 opacity-0 transition-opacity hover:text-danger focus-visible:opacity-100 group-hover/sub:opacity-100"
            >
              <Icon icon={XIcon} size={12} />
            </button>
          </div>
        ))}
      </MotionList>
      <Collapse open={list.length === 0}>
        <button type="button" onClick={() => submit(suggested.join("\n"))} className="flex h-8 w-full items-center gap-2.5 px-3.5 text-start text-sm transition-colors hover:bg-hover">
          <Icon icon={PlusIcon} size={15} className="text-accent" />
          <bdi className="min-w-0 flex-1 truncate font-medium text-accent">{suggested.join(", ")}</bdi>
        </button>
      </Collapse>
      <label className="flex h-8 items-center gap-2.5 pl-3.5 pr-2 text-fg-3">
        <span className="grid w-[15px] shrink-0 place-items-center">
          <Icon icon={PlusIcon} size={15} />
        </span>
        <input
          ref={addRef}
          dir="auto"
          aria-label="Add subtask"
          placeholder={list.length ? "Add a subtask" : "Or write your own"}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => submit(text)}
          onPaste={(e) => {
            const pasted = e.clipboardData.getData("text");
            if (!pasted.trim().includes("\n")) return;
            e.preventDefault();
            submit(text + pasted);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") submit(text);
            if (e.key === "Escape") setText("");
          }}
          className="h-full min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-fg-3"
        />
      </label>
    </div>
  );
}

/** Tick-only list shown under a task row. */
export function SubtaskTicks({ task }: { task: Task }) {
  const { list, toggle } = useSubtasks(task);
  return (
    <div className="space-y-0.5 pt-1.5" onClick={(e) => e.stopPropagation()}>
      {list.map((s) => (
        <div key={s.id} className="flex min-h-6 items-center gap-2">
          <Check checked={s.done} size={15} onChange={(v) => toggle(s.id, v)} />
          <span dir="auto" className={cn("min-w-0 flex-1 truncate text-sm", s.done ? "text-fg-3 line-through decoration-fg-4" : "text-fg-2")}>
            {s.title}
          </span>
        </div>
      ))}
    </div>
  );
}
