import {
  CheckCircleIcon,
  PencilSimpleIcon,
  PlusIcon,
  TrashIcon,
  XCircleIcon,
  XIcon,
} from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";
import { relativeDay } from "@/lib/dates";
import { useCreate, useLessonOutline, useList, useRemove, useUpdate } from "@/lib/query";
import { toast } from "@/lib/toast";
import type { Flashcard, FlashcardFormat, FlashcardStatus, Id } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Button, Icon, IconButton, Input } from "@/ui/core";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="text-xs font-semibold text-fg-2">{label}</div>
      {children}
    </div>
  );
}
import { InlineMarkdown, Markdown } from "@/ui/Markdown";
import { Collapse } from "@/ui/Motion";
import { Dialog, Segmented, Select, SwitchRow } from "@/ui/overlay";
import { RichEditor } from "@/ui/RichEditor";
import { clozeBlanks, clozePreviewMarkdown } from "./cloze";
import { ChoiceList } from "./mistakes";

export const FLASHCARD_FORMAT_LABEL: Record<FlashcardFormat, string> = {
  basic: "Basic",
  cloze: "Fill in blank",
  mcq: "MCQ",
  tf: "True / False",
};

const FORMAT_TINT: Record<FlashcardFormat, string> = {
  basic: "tint-sky",
  cloze: "tint-lilac",
  mcq: "tint-peach",
  tf: "tint-teal",
};

const STATUS_LABEL: Record<FlashcardStatus, string> = {
  new: "New",
  learning: "Learning",
  mastered: "Mastered",
};

const STATUS_TINT: Record<FlashcardStatus, string> = {
  new: "tint-sand",
  learning: "tint-butter",
  mastered: "tint-mint",
};

export function FlashcardCard({ card, onEdit }: { card: Flashcard; onEdit: (c: Flashcard) => void }) {
  const remove = useRemove("flashcard", "Flashcard");
  const { data: subjects = [] } = useList("subject");
  const subject = subjects.find((s) => s.id === card.subject_id);

  return (
    <div className="group relative rounded-2xl bg-surface p-4 shadow-card transition-shadow hover:shadow-raised">
      <div className="mb-2.5 flex items-center gap-2">
        <span className={cn("inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium tint-bg tint-text", FORMAT_TINT[card.format])}>
          {FLASHCARD_FORMAT_LABEL[card.format]}
        </span>
        {card.format === "cloze" && card.any_order && (
          <span className="inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium tint-bg tint-text tint-lilac">Any order</span>
        )}
        <span className={cn("inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium tint-bg tint-text", STATUS_TINT[card.status])}>
          {STATUS_LABEL[card.status]}
        </span>
        {subject && (
          <span className="truncate text-xs text-fg-3" dir="auto">
            {subject.name}
          </span>
        )}
        <div className="flex-1" />
        {card.next_review_at && card.status !== "mastered" && (
          <span className="text-[11px] text-fg-4">Due {relativeDay(card.next_review_at)}</span>
        )}
        <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
          <IconButton icon={PencilSimpleIcon} label="Edit flashcard" size="xs" onClick={() => onEdit(card)} />
          <IconButton icon={TrashIcon} label="Delete flashcard" size="xs" onClick={() => remove.mutate(card.id)} />
        </div>
      </div>

      {card.format === "cloze" ? (
        <Markdown source={clozePreviewMarkdown(card.front)} className="text-[14px]" />
      ) : (
        <Markdown source={card.front} className="text-[14px]" />
      )}

      {card.format === "basic" && card.back && (
        <div className="mt-2.5 border-t border-stroke pt-2.5 text-fg-2">
          <Markdown source={card.back} className="text-[13px]" />
        </div>
      )}

      {card.format === "mcq" && card.choices.length > 0 && (
        <div className="mt-2.5">
          <ChoiceList choices={card.choices} correct={card.correct_choice} mine={null} revealed />
        </div>
      )}

      {card.format === "tf" && (
        <div
          className={cn("mt-2.5 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium tint-bg tint-text", card.correct_bool ? "tint-mint" : "tint-rose")}
          data-tf={card.correct_bool ? "true" : "false"}
        >
          <Icon icon={card.correct_bool ? CheckCircleIcon : XCircleIcon} size={14} weight="fill" />
          Answer: {card.correct_bool ? "True" : "False"}
        </div>
      )}

      {(card.hint || card.explanation) && (
        <div className="mt-2.5 space-y-1 border-t border-stroke/70 pt-2 text-xs text-fg-3">
          {card.hint && <div dir="auto">Hint: <InlineMarkdown source={card.hint} /></div>}
          {card.explanation && <Markdown source={card.explanation} className="text-xs text-fg-3" />}
        </div>
      )}
    </div>
  );
}

const DEFAULT_CHOICES = ["", "", "", ""];

export function FlashcardEditor({
  open,
  onClose,
  lessonId,
  subjectId,
  editing,
}: {
  open: boolean;
  onClose: () => void;
  lessonId?: Id | null;
  subjectId?: Id | null;
  editing?: Flashcard | null;
}) {
  const create = useCreate("flashcard");
  const update = useUpdate("flashcard");
  const { data: subjects = [] } = useList("subject");
  const { data: lessons = [] } = useLessonOutline();

  const [format, setFormat] = useState<FlashcardFormat>("basic");
  const [front, setFront] = useState("");
  const [back, setBack] = useState("");
  const [hint, setHint] = useState("");
  const [explanation, setExplanation] = useState("");
  const [choices, setChoices] = useState<string[]>([...DEFAULT_CHOICES]);
  const [correctChoice, setCorrectChoice] = useState<number>(0);
  const [correctBool, setCorrectBool] = useState<boolean>(true);
  const [anyOrder, setAnyOrder] = useState(false);
  const [pickedSubject, setPickedSubject] = useState<string>("");
  const [pickedLesson, setPickedLesson] = useState<string>("");
  const [formKey, setFormKey] = useState(0);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setFormat(editing.format);
      setFront(editing.front ?? "");
      setBack(editing.back ?? "");
      setHint(editing.hint ?? "");
      setExplanation(editing.explanation ?? "");
      setChoices(editing.choices?.length ? [...editing.choices] : [...DEFAULT_CHOICES]);
      setCorrectChoice(editing.correct_choice ?? 0);
      setCorrectBool(editing.correct_bool !== false);
      setAnyOrder(!!editing.any_order);
      setPickedSubject(editing.subject_id ?? "");
      setPickedLesson(editing.lesson_id ?? "");
    } else {
      setFormat("basic");
      setFront("");
      setBack("");
      setHint("");
      setExplanation("");
      setChoices([...DEFAULT_CHOICES]);
      setCorrectChoice(0);
      setCorrectBool(true);
      setAnyOrder(false);
      setPickedSubject(subjectId ?? "");
      setPickedLesson(lessonId ?? "");
    }
    setFormKey((k) => k + 1);
  }, [open, editing, lessonId, subjectId]);

  const detectedBlanks = useMemo(() => clozeBlanks(front), [front]);

  const subjectOptions = useMemo(
    () => [{ value: "", label: "No subject" }, ...subjects.map((s) => ({ value: s.id, label: s.name, tint: s.color }))],
    [subjects],
  );
  const filteredLessons = useMemo(
    () => lessons.filter((l) => !pickedSubject || l.subject_id === pickedSubject),
    [lessons, pickedSubject],
  );
  const lessonOptions = useMemo(
    () => [{ value: "", label: "No lesson" }, ...filteredLessons.map((l) => ({ value: l.id, label: l.name }))],
    [filteredLessons],
  );

  const resetForNext = () => {
    setFront("");
    setBack("");
    setHint("");
    setExplanation("");
    setChoices([...DEFAULT_CHOICES]);
    setCorrectChoice(0);
    setCorrectBool(true);
    setAnyOrder(false);
    setFormKey((k) => k + 1);
  };

  const save = (addAnother = false) => {
    const trimmedFront = front.trim();
    if (!trimmedFront) {
      toast("Write a prompt for the card first.", { tone: "danger" });
      return;
    }
    if (format === "cloze" && detectedBlanks.length === 0) {
      toast("Wrap at least one word to hide in {{double braces}}.", { tone: "danger" });
      return;
    }
    const cleanChoices = format === "mcq" ? choices.map((c) => c.trim()).filter(Boolean) : [];
    if (format === "mcq" && cleanChoices.length < 2) {
      toast("Add at least two answer choices.", { tone: "danger" });
      return;
    }
    const safeCorrect = format === "mcq" ? Math.min(correctChoice, Math.max(0, cleanChoices.length - 1)) : null;

    const payload: Partial<Flashcard> = {
      format,
      front: trimmedFront,
      any_order: format === "cloze" && detectedBlanks.length > 1 && anyOrder,
      back: format === "basic" ? back.trim() || null : null,
      hint: hint.trim() || null,
      explanation: explanation.trim() || null,
      choices: cleanChoices,
      correct_choice: safeCorrect,
      correct_bool: format === "tf" ? correctBool : true,
      lesson_id: pickedLesson || null,
      subject_id: pickedLesson ? undefined : pickedSubject || null,
    };

    if (editing) {
      update.mutate(
        { id: editing.id, patch: payload },
        {
          onSuccess: () => {
            toast("Flashcard updated");
            onClose();
          },
        },
      );
    } else {
      create.mutate(payload, {
        onSuccess: () => {
          toast(addAnother ? "Saved — ready for the next card" : "Flashcard added");
          if (addAnother) resetForNext();
          else onClose();
        },
      });
    }
  };

  const letterOf = (i: number) => String.fromCharCode(65 + i);

  return (
    <Dialog open={open} onClose={onClose} title={editing ? "Edit flashcard" : "New flashcard"} className="w-[620px] max-w-[92vw]">
      <div className="space-y-4 px-5 pb-4 pt-1">
        <div className="flex flex-wrap items-center gap-3">
          <Segmented<FlashcardFormat>
            size="sm"
            value={format}
            onChange={setFormat}
            options={[
              { value: "basic", label: "Basic" },
              { value: "cloze", label: "Fill in blank" },
              { value: "mcq", label: "MCQ" },
              { value: "tf", label: "True / False" },
            ]}
          />
          <div className="flex-1" />
          {!lessonId && (
            <div className="flex items-center gap-2">
              <Select
                value={pickedSubject}
                options={subjectOptions}
                onChange={(v) => {
                  setPickedSubject(v);
                  setPickedLesson("");
                }}
                align="end"
              />
              <Select value={pickedLesson} options={lessonOptions} onChange={setPickedLesson} align="end" />
            </div>
          )}
        </div>

        <Field
          label={
            format === "basic"
              ? "Front"
              : format === "cloze"
                ? "Sentence (wrap blanks in {{...}})"
                : format === "mcq"
                  ? "Question"
                  : "Statement"
          }
        >
          <div className="rounded-xl bg-surface-2 px-3 py-2 ring-1 ring-stroke focus-within:ring-accent">
            <RichEditor
              key={`front-${formKey}`}
              value={front}
              onChange={setFront}
              compact
              debounce={0}
              onSubmit={() => save(false)}
              placeholder={
                format === "cloze"
                  ? "e.g. The catalyst in the Haber process is {{Fe}}."
                  : format === "tf"
                    ? "e.g. KVL follows conservation of energy."
                    : "Write your prompt… Supports math ($…$) & chemistry (\\ce{...})"
              }
              className="min-h-[68px]"
            />
          </div>
          {format === "cloze" && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {detectedBlanks.length > 0 ? (
                detectedBlanks.map((b, i) => (
                  <span key={`${b}-${i}`} className="rounded-md bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">
                    Blank {i + 1}: <InlineMarkdown source={b} />
                  </span>
                ))
              ) : (
                <span className="text-[11.5px] text-fg-4">Tip: wrap any word or formula in &#123;&#123;double braces&#125;&#125; to turn it into a blank.</span>
              )}
            </div>
          )}
          <Collapse open={format === "cloze" && detectedBlanks.length > 1}>
            <div className="pt-2.5">
              <SwitchRow label="Any order" checked={anyOrder} onChange={setAnyOrder} className="rounded-xl bg-surface-2 px-3.5 py-2.5">
                <span className="block text-sm font-medium text-fg">Any order</span>
                <span className="block text-xs text-fg-3">For lists. An answer counts in whichever blank you type it.</span>
              </SwitchRow>
            </div>
          </Collapse>
        </Field>

        {format === "basic" && (
          <Field label="Back (answer)">
            <div className="rounded-xl bg-surface-2 px-3 py-2 ring-1 ring-stroke focus-within:ring-accent">
              <RichEditor
                key={`back-${formKey}`}
                value={back}
                onChange={setBack}
                compact
                debounce={0}
                onSubmit={() => save(false)}
                placeholder="The answer to memorize…"
                className="min-h-[68px]"
              />
            </div>
          </Field>
        )}

        {format === "mcq" && (
          <Field label="Choices (click the letter to mark the correct answer)">
            <div className="space-y-2">
              {choices.map((val, i) => (
                <div key={i} className="flex items-center gap-2">
                  <button
                    type="button"
                    title={correctChoice === i ? "Correct answer" : "Mark as correct"}
                    onClick={() => setCorrectChoice(i)}
                    className={cn(
                      "grid size-7 shrink-0 place-items-center rounded-lg text-xs font-semibold transition-colors",
                      correctChoice === i
                        ? "tint-mint tint-solid text-white"
                        : "bg-surface-2 text-fg-3 hover:bg-hover hover:text-fg",
                    )}
                  >
                    {letterOf(i)}
                  </button>
                  <Input
                    dir="auto"
                    value={val}
                    onChange={(e) => setChoices((prev) => prev.map((x, idx) => (idx === i ? e.target.value : x)))}
                    placeholder={`Option ${letterOf(i)}`}
                    className="flex-1"
                  />
                  {choices.length > 2 && (
                    <IconButton
                      icon={XIcon}
                      label="Remove option"
                      size="xs"
                      onClick={() => {
                        setChoices((prev) => prev.filter((_, idx) => idx !== i));
                        if (correctChoice >= choices.length - 1) setCorrectChoice(0);
                      }}
                    />
                  )}
                </div>
              ))}
              {choices.length < 6 && (
                <Button size="sm" variant="ghost" icon={PlusIcon} onClick={() => setChoices((prev) => [...prev, ""])}>
                  Add option
                </Button>
              )}
            </div>
          </Field>
        )}

        {format === "tf" && (
          <Field label="Correct answer">
            <Segmented<"true" | "false">
              size="sm"
              value={correctBool ? "true" : "false"}
              onChange={(v) => setCorrectBool(v === "true")}
              options={[
                { value: "true", label: "True" },
                { value: "false", label: "False" },
              ]}
            />
          </Field>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Hint (optional)">
            <Input dir="auto" value={hint} onChange={(e) => setHint(e.target.value)} placeholder="A short nudge before revealing" />
          </Field>
          <Field label="Explanation (optional)">
            <div className="rounded-xl bg-surface-2 px-3 py-1.5 ring-1 ring-stroke focus-within:ring-accent">
              <RichEditor
                key={`exp-${formKey}`}
                value={explanation}
                onChange={setExplanation}
                compact
                debounce={0}
                onSubmit={() => save(false)}
                placeholder="Why this is the answer…"
                className="min-h-[34px]"
              />
            </div>
          </Field>
        </div>
      </div>
      <div className="flex items-center gap-2 border-t border-stroke px-5 py-3">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <div className="flex-1" />
        {!editing && (
          <Button variant="outline" onClick={() => save(true)}>
            Save & add another
          </Button>
        )}
        <Button variant="solid" onClick={() => save(false)}>
          {editing ? "Save changes" : "Save flashcard"}
        </Button>
      </div>
    </Dialog>
  );
}
