import { CheckIcon, DotsThreeIcon, EyeIcon, EyeSlashIcon, ImageIcon, ListChecksIcon, PencilSimpleIcon, PlusIcon, TextAlignLeftIcon, TrashIcon, XIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { relativeDay, timeAgo } from "@/lib/dates";
import { useCreate, useList, useRemove, useUpdate } from "@/lib/query";
import { navigate } from "@/lib/store";
import type { Id, Mistake, MistakeFormat, MistakeKind } from "@/lib/types";
import { cn, MISTAKE_KINDS } from "@/lib/utils";
import { Button, Icon, IconButton, Input } from "@/ui/core";
import { Collapse } from "@/ui/Motion";
import { InlineMarkdown, Markdown } from "@/ui/Markdown";
import { Dialog, Menu, Segmented, Select, usePopover } from "@/ui/overlay";
import { RichEditor, type RichEditorHandle } from "@/ui/RichEditor";
import { LessonPicker } from "./LessonPicker";

export const KIND_TINT: Record<string, string> = { concept: "lilac", careless: "peach", calculation: "sky", misread: "butter", memory: "teal", time: "rose", other: "sand" };
export const STATUS_META: Record<string, { label: string; tint: string }> = {
  open: { label: "New", tint: "rose" },
  reviewing: { label: "Reviewing", tint: "butter" },
  mastered: { label: "Mastered", tint: "mint" },
};
export const FORMAT_LABEL: Record<MistakeFormat, string> = { mcq: "Multiple choice", essay: "Essay" };
export const letter = (i: number) => String.fromCharCode(65 + i);
const fmtMarks = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/* ---------------- Multiple choice ---------------- */

/**
 * Options list. `revealed` shows correct / my pick; `onPick` makes it interactive (review).
 * When every option text is empty (options live in the screenshot) it renders compact letter chips.
 */
export function ChoiceList({
  choices,
  correct,
  mine,
  revealed,
  onPick,
  size = "md",
  wide,
}: {
  choices: string[];
  correct: number | null;
  mine: number | null;
  revealed: boolean;
  onPick?: (i: number) => void;
  size?: "md" | "lg";
  /** Lay choices out in two columns on wide screens (used in the review session). */
  wide?: boolean;
}) {
  const lettersOnly = choices.every((c) => !c.trim());
  const state = (i: number) => (!revealed ? "idle" : i === correct ? "correct" : i === mine ? "wrong" : "dim");
  if (lettersOnly)
    return (
      <div className="flex flex-wrap gap-2">
        {choices.map((_, i) => {
          const st = state(i);
          return (
            <button
              key={i}
              disabled={!onPick || revealed}
              onClick={() => onPick?.(i)}
              className={cn(
                "grid place-items-center rounded-xl font-semibold transition-all duration-200",
                size === "lg" ? "size-12 text-lg" : "size-9 text-base",
                st === "correct" ? "tint-mint tint-bg tint-text shadow-[inset_0_0_0_1.5px_var(--mint-fg)]" : st === "wrong" ? "tint-rose tint-bg tint-text shadow-[inset_0_0_0_1.5px_var(--rose-fg)]" : st === "dim" ? "bg-hover text-fg-4" : "bg-surface text-fg-2 shadow-raised",
                onPick && !revealed && "hover:-translate-y-0.5 hover:text-fg",
              )}
            >
              {letter(i)}
            </button>
          );
        })}
      </div>
    );
  return (
    <div className={wide ? "grid gap-2 xl:grid-cols-2" : size === "lg" ? "space-y-2" : "space-y-1"}>
      {choices.map((c, i) => {
        const st = state(i);
        return (
          <button
            key={i}
            disabled={!onPick || revealed}
            onClick={() => onPick?.(i)}
            className={cn(
              "flex w-full items-center gap-3 rounded-xl px-3 text-left transition-all duration-200 disabled:cursor-default",
              size === "lg" ? "min-h-12 py-2.5 text-md" : "min-h-9 py-1.5 text-base",
              st === "correct" ? "tint-mint tint-bg" : st === "wrong" ? "tint-rose tint-bg" : "bg-surface-2",
              onPick && !revealed && "hover:bg-hover hover:shadow-raised",
            )}
          >
            <span
              className={cn(
                "grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold transition-colors",
                st === "correct" ? "bg-[var(--mint-fg)] text-white dark:text-black" : st === "wrong" ? "bg-[var(--rose-fg)] text-white dark:text-black" : "bg-surface text-fg-2 shadow-raised",
              )}
            >
              {st === "correct" ? <Icon icon={CheckIcon} size={13} strokeWidth={2.6} /> : st === "wrong" ? <Icon icon={XIcon} size={12} strokeWidth={2.6} /> : letter(i)}
            </span>
            <span className={cn("min-w-0 flex-1", st === "dim" && "text-fg-3", st === "wrong" && "text-fg-2")} dir="auto">
              <InlineMarkdown source={c} />
            </span>
            {revealed && i === mine && <span className="shrink-0 text-xs font-medium text-fg-3">{i === correct ? "You · correct" : "Your pick"}</span>}
          </button>
        );
      })}
    </div>
  );
}

/* ---------------- Card ---------------- */

function AnswerBox({ label, tint, children }: { label: string; tint: string; children: React.ReactNode }) {
  return (
    <div className={cn("rounded-xl px-4 py-3 tint-bg", `tint-${tint}`)}>
      <div className="mb-1 text-2xs font-bold uppercase tracking-wider tint-text">{label}</div>
      {children}
    </div>
  );
}

export function KeyPoints({ points, checked, onToggle }: { points: string[]; checked?: boolean[]; onToggle?: (i: number) => void }) {
  return (
    <ul className="space-y-1.5">
      {points.map((p, i) => (
        <li key={i}>
          <button
            dir="auto"
            disabled={!onToggle}
            onClick={() => onToggle?.(i)}
            className={cn("flex w-full items-start gap-2.5 rounded-lg text-start text-base disabled:cursor-default", onToggle && "-mx-2 px-2 py-1 hover:bg-hover")}
          >
            {onToggle ? (
              <span className={cn("mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-[6px] transition-colors", checked?.[i] ? "bg-accent text-accent-fg" : "shadow-[inset_0_0_0_1.5px_var(--color-fg-4)]")}>
                {checked?.[i] && <Icon icon={CheckIcon} size={12} strokeWidth={2.6} />}
              </span>
            ) : (
              <span className="mt-[9px] size-1.5 shrink-0 rounded-full bg-accent" />
            )}
            <span dir="auto" className={cn(checked?.[i] && "text-fg-2")}>
              <InlineMarkdown source={p} />
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function MarksPill({ m }: { m: Pick<Mistake, "marks" | "max_marks"> }) {
  if (m.max_marks == null) return null;
  const got = m.marks ?? 0;
  const ratio = got / (m.max_marks || 1);
  return (
    <span className={cn("inline-flex h-[22px] items-center rounded-full px-2 text-xs font-semibold tabular tint-bg tint-text", ratio >= 0.85 ? "tint-mint" : ratio >= 0.5 ? "tint-butter" : "tint-rose")}>
      {fmtMarks(got)}/{fmtMarks(m.max_marks)} marks
    </span>
  );
}

export function MistakeCard({ m, context, highlight }: { m: Mistake; context?: string; highlight?: boolean }) {
  const [open, setOpen] = useState(!!highlight);
  const [editing, setEditing] = useState(false);
  const menu = usePopover();
  const update = useUpdate("mistake");
  const remove = useRemove("mistake", "Mistake");
  const isMcq = m.format === "mcq";
  const hasAnswer = isMcq ? m.correct_choice != null || !!m.explanation : !!(m.correct_answer || m.my_answer || m.explanation || m.key_points.length);
  const st = STATUS_META[m.status];

  return (
    <article id={`m-${m.id}`} className={cn("group rounded-2xl bg-surface shadow-card transition-shadow", highlight && "ring-2 ring-accent/40")} onDoubleClick={() => setEditing(true)} onContextMenu={menu.openAt}>
      <div className="flex items-center gap-1.5 px-5 pt-4">
        <span className="inline-flex h-[22px] items-center gap-1 rounded-full bg-hover px-2 text-xs font-semibold text-fg-2">
          <Icon icon={isMcq ? ListChecksIcon : TextAlignLeftIcon} size={12} strokeWidth={2} />
          {isMcq ? "MCQ" : "Essay"}
        </span>
        <span className={cn("inline-flex h-[22px] items-center rounded-full px-2 text-xs font-semibold tint-bg tint-text", `tint-${KIND_TINT[m.kind]}`)}>{MISTAKE_KINDS[m.kind]}</span>
        {!isMcq && <MarksPill m={m} />}
        <span className="inline-flex h-[22px] items-center gap-1.5 px-1.5 text-xs font-medium text-fg-3">
          <span className={cn("size-1.5 rounded-full tint-solid", `tint-${st.tint}`)} />
          {st.label}
        </span>
        {context && <span className="truncate text-xs text-fg-3">{context}</span>}
        <div className="flex-1" />
        {m.status !== "mastered" && m.next_review_at && <span className="text-xs text-fg-4">Review {relativeDay(m.next_review_at).toLowerCase()}</span>}
        <IconButton ref={menu.ref} icon={DotsThreeIcon} label="More" size="xs" className="opacity-0 group-hover:opacity-100" onClick={menu.toggle} />
        <Menu
          open={menu.open}
          onClose={menu.close}
          anchor={menu.ref}
          point={menu.point}
          align="end"
          items={[
            { label: "Edit", icon: PencilSimpleIcon, onSelect: () => setEditing(true) },
            m.status === "mastered"
              ? { label: "Mark as reviewing", icon: EyeIcon, onSelect: () => update.mutate({ id: m.id, patch: { status: "reviewing" } }) }
              : { label: "Mark as mastered", icon: CheckIcon, onSelect: () => update.mutate({ id: m.id, patch: { status: "mastered" } }) },
            { separator: true, label: "" },
            { label: "Delete", icon: TrashIcon, danger: true, onSelect: () => remove.mutate(m.id) },
          ]}
        />
      </div>
      <div className="px-5 pb-4 pt-3">
        {m.title && (
          <div className="mb-1 text-md font-semibold" dir="auto">
            <InlineMarkdown source={m.title} />
          </div>
        )}
        <Markdown source={m.question} className="text-fg" />
        {isMcq && m.choices.length > 0 && (
          <div className="mt-3">
            <ChoiceList choices={m.choices} correct={m.correct_choice} mine={m.my_choice} revealed={open} />
          </div>
        )}
        {hasAnswer && (
          <button onClick={() => setOpen((o) => !o)} className="-ml-2 mt-3 inline-flex h-7 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-fg-3 transition-colors hover:bg-hover hover:text-fg">
            <Icon icon={open ? EyeSlashIcon : EyeIcon} size={14} />
            {open ? "Hide answer" : "Show answer"}
          </button>
        )}
        <Collapse open={open && hasAnswer}>
          <div className="space-y-2 pt-2">
            {isMcq ? (
              <>
                {m.correct_choice != null && m.choices.length === 0 && (
                  <AnswerBox label="Answer" tint="mint">
                    <span className="font-semibold">{letter(m.correct_choice)}</span>
                    {m.my_choice != null && <span className="text-fg-3"> · you picked {letter(m.my_choice)}</span>}
                  </AnswerBox>
                )}
                {m.my_answer && (
                  <div className="rounded-xl px-4 py-3 shadow-[inset_0_0_0_1px_var(--color-stroke)]">
                    <div className="mb-1 text-2xs font-bold uppercase tracking-wider text-fg-3">Why I picked it</div>
                    <Markdown source={m.my_answer} />
                  </div>
                )}
              </>
            ) : (
              <>
                {m.my_answer && (
                  <AnswerBox label="What I wrote" tint="rose">
                    <Markdown source={m.my_answer} />
                  </AnswerBox>
                )}
                {m.correct_answer && (
                  <AnswerBox label="Model answer" tint="mint">
                    <Markdown source={m.correct_answer} />
                  </AnswerBox>
                )}
                {m.key_points.length > 0 && (
                  <div className="rounded-xl px-4 py-3 shadow-[inset_0_0_0_1px_var(--color-stroke)]">
                    <div className="mb-1.5 text-2xs font-bold uppercase tracking-wider text-fg-3">Points for full marks</div>
                    <KeyPoints points={m.key_points} />
                  </div>
                )}
              </>
            )}
            {m.explanation && (
              <AnswerBox label="Key idea" tint="sky">
                <Markdown source={m.explanation} />
              </AnswerBox>
            )}
          </div>
        </Collapse>
      </div>
      <div className="flex items-center gap-3 border-t border-stroke px-5 py-2.5 text-xs text-fg-4">
        {m.source && <span>{m.source}</span>}
        <span>Added {timeAgo(m.created_at)}</span>
        {m.review_count > 0 && <span>Reviewed {m.review_count}×</span>}
      </div>
      <MistakeEditor open={editing} onClose={() => setEditing(false)} mistake={m} />
    </article>
  );
}

/* ---------------- Editor ---------------- */

function EditorField({ label, children, hint, action }: { label: string; children: React.ReactNode; hint?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <span className="text-xs font-semibold text-fg-2">{label}</span>
        <div className="flex min-w-0 items-center gap-2">
          {hint && <span className="truncate text-2xs text-fg-4">{hint}</span>}
          {action}
        </div>
      </div>
      <div className="rounded-xl bg-surface-2 px-3.5 py-2.5 shadow-[inset_0_0_0_1px_var(--color-stroke)] transition-shadow focus-within:bg-surface focus-within:shadow-[inset_0_0_0_1px_var(--color-accent),0_0_0_3px_var(--color-accent-soft)]">{children}</div>
    </div>
  );
}

function ImageUploadButton({ onClick, label = "Add image" }: { onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-2 text-2xs font-medium text-fg-2 shadow-[inset_0_0_0_1px_var(--color-stroke-strong)] transition-colors hover:bg-hover hover:text-fg"
    >
      <Icon icon={ImageIcon} size={12} />
      {label}
    </button>
  );
}

function ChoiceEditor({ choices, correct, mine, onChange }: { choices: string[]; correct: number | null; mine: number | null; onChange: (p: { choices?: string[]; correct_choice?: number | null; my_choice?: number | null }) => void }) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const setText = (i: number, v: string) => onChange({ choices: choices.map((c, j) => (j === i ? v : c)) });
  const removeAt = (i: number) => {
    const fix = (x: number | null) => (x == null ? null : x === i ? null : x > i ? x - 1 : x);
    onChange({ choices: choices.filter((_, j) => j !== i), correct_choice: fix(correct), my_choice: fix(mine) });
  };
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <span className="text-xs font-semibold text-fg-2">Options</span>
        <span className="text-2xs text-fg-4">Options in the screenshot? Leave the text empty and just mark the letters.</span>
      </div>
      <div className="space-y-1.5">
        {choices.map((c, i) => (
          <div key={i} className="group/opt flex items-center gap-2">
            <div className={cn("flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-xl pl-1.5 pr-2 transition-colors", i === correct ? "tint-mint tint-bg" : i === mine ? "tint-rose tint-bg" : "bg-surface-2 shadow-[inset_0_0_0_1px_var(--color-stroke)]")}>
              <span className={cn("grid size-7 shrink-0 place-items-center rounded-lg text-sm font-bold", i === correct ? "bg-[var(--mint-fg)] text-white dark:text-black" : i === mine ? "bg-[var(--rose-fg)] text-white dark:text-black" : "bg-surface text-fg-2 shadow-raised")}>{letter(i)}</span>
              <input
                ref={(el) => void (refs.current[i] = el)}
                dir="auto"
                value={c}
                placeholder={`Option ${letter(i)}`}
                onChange={(e) => setText(i, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (i === choices.length - 1 && choices.length < 8) {
                      onChange({ choices: [...choices, ""] });
                      setTimeout(() => refs.current[i + 1]?.focus());
                    } else refs.current[i + 1]?.focus();
                  }
                }}
                className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-fg-4"
              />
            </div>
            <button
              onClick={() => onChange({ correct_choice: i === correct ? null : i })}
              className={cn("flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-semibold transition-colors", i === correct ? "tint-mint tint-bg tint-text" : "text-fg-3 hover:bg-hover hover:text-fg")}
              title="Mark as the correct answer"
            >
              <Icon icon={CheckIcon} size={13} strokeWidth={2.4} /> Correct
            </button>
            <button
              onClick={() => onChange({ my_choice: i === mine ? null : i })}
              className={cn("flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-semibold transition-colors", i === mine ? "tint-rose tint-bg tint-text" : "text-fg-3 hover:bg-hover hover:text-fg")}
              title="Mark as the option I picked"
            >
              <Icon icon={XIcon} size={12} strokeWidth={2.4} /> Mine
            </button>
            <IconButton icon={TrashIcon} label="Remove option" size="xs" className="opacity-0 group-hover/opt:opacity-100" disabled={choices.length <= 2} onClick={() => removeAt(i)} />
          </div>
        ))}
      </div>
      {choices.length < 8 && (
        <button onClick={() => onChange({ choices: [...choices, ""] })} className="mt-1.5 flex h-8 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-fg-3 hover:bg-hover hover:text-fg">
          <Icon icon={PlusIcon} size={14} /> Add option
        </button>
      )}
    </div>
  );
}

function KeyPointsEditor({ points, onChange }: { points: string[]; onChange: (p: string[]) => void }) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const list = points.length ? points : [""];
  return (
    <div className="space-y-1">
      {list.map((p, i) => (
        <div key={i} className="flex items-center gap-2.5">
          <span className="size-1.5 shrink-0 rounded-full bg-accent" />
          <input
            ref={(el) => void (refs.current[i] = el)}
            dir="auto"
            value={p}
            placeholder={i === 0 ? "A point the examiner looks for…" : "Another point…"}
            onChange={(e) => onChange(list.map((x, j) => (j === i ? e.target.value : x)))}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onChange([...list.slice(0, i + 1), "", ...list.slice(i + 1)]);
                setTimeout(() => refs.current[i + 1]?.focus());
              } else if (e.key === "Backspace" && !p && list.length > 1) {
                e.preventDefault();
                onChange(list.filter((_, j) => j !== i));
                setTimeout(() => refs.current[Math.max(0, i - 1)]?.focus());
              }
            }}
            className="h-7 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-fg-4"
          />
        </div>
      ))}
    </div>
  );
}

type Draft = Pick<Mistake, "title" | "format" | "question" | "choices" | "correct_choice" | "my_choice" | "my_answer" | "correct_answer" | "key_points" | "marks" | "max_marks" | "explanation" | "kind" | "source" | "exam_id" | "lesson_id">;

const blankChoices = () => ["", "", "", ""];

export function MistakeEditor({ open, onClose, mistake, lessonId }: { open: boolean; onClose: () => void; mistake?: Mistake; lessonId?: Id }) {
  const lastFormat = (localStorage.getItem("yex-mistake-format") as MistakeFormat) || "mcq";
  const empty = (): Draft => ({
    title: "",
    format: lastFormat,
    question: "",
    choices: blankChoices(),
    correct_choice: null,
    my_choice: null,
    my_answer: "",
    correct_answer: "",
    key_points: [],
    marks: null,
    max_marks: null,
    explanation: "",
    kind: "concept",
    source: "",
    exam_id: null,
    lesson_id: lessonId ?? null,
  });
  const [d, setD] = useState<Draft>(empty);
  const [nonce, setNonce] = useState(0);
  const questionRef = useRef<RichEditorHandle>(null);
  const myAnsRef = useRef<RichEditorHandle>(null);
  const modelAnsRef = useRef<RichEditorHandle>(null);
  const keyIdeaRef = useRef<RichEditorHandle>(null);
  const create = useCreate("mistake");
  const update = useUpdate("mistake");
  const { data: exams = [] } = useList("exam", { order_by: "-date", limit: 40 }, open);

  useEffect(() => {
    if (!open) return;
    setD(
      mistake
        ? { ...mistake, choices: mistake.choices.length ? mistake.choices : blankChoices(), title: mistake.title ?? "", my_answer: mistake.my_answer ?? "", correct_answer: mistake.correct_answer ?? "", explanation: mistake.explanation ?? "", source: mistake.source ?? "" }
        : empty(),
    );
    setNonce((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mistake?.id]);

  const set = <K extends keyof Draft>(k: K) => (v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const clean = (s: string | null) => (s && s.trim() ? s.trim() : null);
  const isMcq = d.format === "mcq";
  const valid = !!d.question?.trim() && (!isMcq || d.correct_choice != null);

  const save = async (another = false) => {
    if (!valid) return;
    localStorage.setItem("yex-mistake-format", d.format);
    const data: Partial<Mistake> = {
      ...d,
      title: clean(d.title),
      my_answer: clean(d.my_answer),
      correct_answer: isMcq ? null : clean(d.correct_answer),
      explanation: clean(d.explanation),
      source: clean(d.source),
      choices: isMcq ? d.choices.map((c) => c.trim()) : [],
      correct_choice: isMcq ? d.correct_choice : null,
      my_choice: isMcq ? d.my_choice : null,
      key_points: isMcq ? [] : d.key_points.map((p) => p.trim()).filter(Boolean),
      marks: isMcq ? null : d.marks,
      max_marks: isMcq ? null : d.max_marks,
    };
    if (mistake) await update.mutateAsync({ id: mistake.id, patch: data });
    else await create.mutateAsync(data);
    if (another) {
      setD({ ...empty(), format: d.format, kind: d.kind, source: d.source, exam_id: d.exam_id, lesson_id: d.lesson_id });
      setNonce((n) => n + 1);
    } else onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} className="w-[720px]">
      <div className="flex items-center gap-3 px-6 pt-5">
        <div className="font-display text-lg font-bold">{mistake ? "Edit mistake" : "Log a mistake"}</div>
        <div className="flex-1" />
        <Segmented<MistakeFormat>
          size="sm"
          value={d.format}
          onChange={set("format")}
          options={[
            { value: "mcq", label: "Multiple choice" },
            { value: "essay", label: "Essay" },
          ]}
        />
      </div>
      <div key={nonce} className="max-h-[68vh] space-y-4 overflow-y-auto px-6 pb-2 pt-4">
        <EditorField label="Question" hint="Paste or drop screenshot" action={<ImageUploadButton onClick={() => questionRef.current?.openImagePicker()} />}>
          <RichEditor ref={questionRef} value={d.question} onChange={set("question")} placeholder="Type the question, paste a screenshot (Ctrl+V), or add an image…" compact debounce={0} autofocus={!mistake} onSubmit={() => save()} className="min-h-[56px]" />
        </EditorField>

        {isMcq ? (
          <>
            <ChoiceEditor choices={d.choices} correct={d.correct_choice} mine={d.my_choice} onChange={(p) => setD((x) => ({ ...x, ...p }))} />
            <EditorField label="Why I picked it" hint="Optional — the trap that got you">
              <RichEditor value={d.my_answer} onChange={set("my_answer")} placeholder="I thought…" compact debounce={0} onSubmit={() => save()} />
            </EditorField>
          </>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <EditorField label="What I wrote" action={<ImageUploadButton label="Image" onClick={() => myAnsRef.current?.openImagePicker()} />}>
                <RichEditor ref={myAnsRef} value={d.my_answer} onChange={set("my_answer")} placeholder="My answer in the exam" compact debounce={0} onSubmit={() => save()} />
              </EditorField>
              <EditorField label="Model answer" action={<ImageUploadButton label="Image" onClick={() => modelAnsRef.current?.openImagePicker()} />}>
                <RichEditor ref={modelAnsRef} value={d.correct_answer} onChange={set("correct_answer")} placeholder="The full-mark answer" compact debounce={0} onSubmit={() => save()} />
              </EditorField>
            </div>
            <div className="grid grid-cols-[1fr_auto] gap-3">
              <EditorField label="Points for full marks" hint="Enter for a new point">
                <KeyPointsEditor points={d.key_points} onChange={set("key_points")} />
              </EditorField>
              <EditorField label="Marks">
                <div className="flex h-7 items-center gap-1.5 text-base">
                  <input type="number" min={0} step={0.5} placeholder="got" value={d.marks ?? ""} onChange={(e) => set("marks")(e.target.value === "" ? null : Number(e.target.value))} className="w-12 bg-transparent text-center tabular outline-none placeholder:text-fg-4" />
                  <span className="text-fg-4">/</span>
                  <input type="number" min={0} step={0.5} placeholder="max" value={d.max_marks ?? ""} onChange={(e) => set("max_marks")(e.target.value === "" ? null : Number(e.target.value))} className="w-12 bg-transparent text-center tabular outline-none placeholder:text-fg-4" />
                </div>
              </EditorField>
            </div>
          </>
        )}

        <EditorField label="Key idea" hint="The one thing to remember next time" action={<ImageUploadButton label="Image" onClick={() => keyIdeaRef.current?.openImagePicker()} />}>
          <RichEditor ref={keyIdeaRef} value={d.explanation} onChange={set("explanation")} placeholder="Why the answer is right, the trick, the rule…" compact debounce={0} onSubmit={() => save()} />
        </EditorField>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-fg-2">Type</span>
          <div className="flex flex-wrap gap-1">
            {(Object.keys(MISTAKE_KINDS) as MistakeKind[]).map((k) => (
              <button
                key={k}
                onClick={() => set("kind")(k)}
                className={cn("h-7 rounded-full px-2.5 text-xs font-semibold transition-colors", d.kind === k ? cn("tint-bg tint-text", `tint-${KIND_TINT[k]}`) : "text-fg-3 hover:bg-hover")}
              >
                {MISTAKE_KINDS[k]}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2 pb-2">
          <LessonPicker value={d.lesson_id} onChange={set("lesson_id")} />
          <Input placeholder="Source (book, teacher, trial…)" value={d.source ?? ""} onChange={(e) => set("source")(e.target.value)} className="h-8 flex-1" />
          <Select
            value={d.exam_id ?? "none"}
            className="h-8 bg-surface shadow-raised"
            options={[{ value: "none", label: "Not from an exam" }, ...exams.map((e) => ({ value: e.id, label: e.title }))]}
            onChange={(v) => set("exam_id")(v === "none" ? null : v)}
          />
        </div>
      </div>
      <div className="flex items-center gap-2 border-t border-stroke px-6 py-3.5">
        <span className="flex-1 text-xs text-fg-4">{isMcq && d.correct_choice == null ? "Mark the correct option to save" : "Ctrl+Enter to save"}</span>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        {!mistake && (
          <Button variant="outline" onClick={() => save(true)} disabled={!valid}>
            Save & add another
          </Button>
        )}
        <Button variant="solid" onClick={() => save()} disabled={!valid}>
          {mistake ? "Save" : "Add mistake"}
        </Button>
      </div>
    </Dialog>
  );
}

export function goToMistake(m: Mistake) {
  if (m.lesson_id) navigate("lesson", { id: m.lesson_id, tab: "mistakes", focus: m.id });
}
