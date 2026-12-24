import { CheckIcon } from "@phosphor-icons/react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { Icon } from "@/ui/core";
import { InlineMarkdown, Markdown } from "@/ui/Markdown";
import { Collapse } from "@/ui/Motion";
import { detectDir } from "@/ui/editor/dir";
import { fillCloze } from "./cloze";
import { isMathAnswer, typedToLatex } from "./mathAnswer";

export type ClozeState = "typing" | "checked" | "shown";

/** Keys that are awkward to type; `|` marks where the cursor lands. */
const MATH_KEYS: { label: string; before: string; after?: string }[] = [
  { label: "$\\theta$", before: "θ" },
  { label: "$\\pi$", before: "π" },
  { label: "$x^2$", before: "²" },
  { label: "$x^n$", before: "^" },
  { label: "$\\sqrt{x}$", before: "√(", after: ")" },
  { label: "$|x|$", before: "|", after: "|" },
  { label: "$\\frac{a}{b}$", before: "/" },
];

/**
 * A fill-in-the-blank sentence, answered where the words belong. The sentence is ordinary Markdown,
 * so math, bold and Arabic behave as on every other card; each blank is mounted into it.
 */
export function ClozeSentence({
  front,
  inputs,
  scores,
  order,
  anyOrder,
  state,
  onInput,
  onSubmit,
}: {
  front: string;
  inputs: string[];
  scores: number[];
  /** The answer each blank was marked against. */
  order: number[];
  anyOrder: boolean;
  state: ClozeState;
  onInput: (index: number, value: string) => void;
  onSubmit: () => void;
}) {
  const { template, answers } = useMemo(() => {
    const answers: string[] = [];
    const template = fillCloze(front, (answer, i) => {
      answers[i] = answer;
      return `\uE000${i}\uE001`;
    });
    return { template, answers };
  }, [front]);

  const host = useRef<HTMLDivElement>(null);
  const fields = useRef<(HTMLInputElement | null)[]>([]);
  const [slots, setSlots] = useState<HTMLElement[]>([]);
  const [focused, setFocused] = useState<number | null>(null);
  useLayoutEffect(() => setSlots([...host.current!.querySelectorAll<HTMLElement>("[data-blank]")]), [template]);

  const typing = state === "typing";
  // In any order, a blank must not hint at which answer it was written for.
  const allMath = answers.every(isMathAnswer);
  const mathBlank = (i: number) => (anyOrder ? allMath : isMathAnswer(answers[i] ?? ""));
  const mathFocus = typing && focused != null && (anyOrder ? answers.some(isMathAnswer) : mathBlank(focused));
  const typed = focused != null ? (inputs[focused] ?? "") : "";
  const preview = mathFocus && (mathBlank(focused) || /[\d=+*/^_√²³|]/.test(typed)) ? typedToLatex(typed) : null;

  /** Enter walks to the next empty blank, then checks. */
  const next = (from: number) => {
    const order = answers.map((_, k) => (from + 1 + k) % answers.length).filter((k) => k !== from);
    const empty = order.find((k) => !inputs[k]?.trim());
    if (empty != null && fields.current[empty]) fields.current[empty].focus();
    else onSubmit();
  };

  const insert = (before: string, after = "") => {
    const el = focused != null ? fields.current[focused] : null;
    if (!el || focused == null) return;
    const from = el.selectionStart ?? el.value.length;
    const to = el.selectionEnd ?? from;
    onInput(focused, el.value.slice(0, from) + before + el.value.slice(from, to) + after + el.value.slice(to));
    requestAnimationFrame(() => el.setSelectionRange(to + before.length, to + before.length));
  };

  return (
    <div className="cloze">
      <div ref={host}>
        <Markdown source={template} compact={false} className="text-[19px]" />
      </div>
      {slots.map((slot) => {
        const i = Number(slot.dataset.blank);
        return createPortal(
          <Blank
            ref={(el) => void (fields.current[i] = el)}
            answer={answers[typing ? i : (order[i] ?? i)] ?? ""}
            math={typing ? mathBlank(i) : isMathAnswer(answers[order[i] ?? i] ?? "")}
            numbered={!anyOrder}
            label={answers.length > 1 ? `Blank ${i + 1} of ${answers.length}` : "Your answer"}
            value={inputs[i] ?? ""}
            score={scores[i] ?? 0}
            state={state}
            order={i}
            autoFocus={i === 0}
            onChange={(v) => onInput(i, v)}
            onFocus={() => setFocused(i)}
            onEnter={() => next(i)}
          />,
          slot,
          String(i),
        );
      })}
      <Collapse open={mathFocus}>
        <div className="flex flex-wrap items-center gap-1.5 pt-4" dir="ltr">
          {MATH_KEYS.map((k) => (
            <button
              key={k.before}
              type="button"
              tabIndex={-1}
              aria-label={`Insert ${k.before}${k.after ?? ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insert(k.before, k.after)}
              className="grid h-8 min-w-9 place-items-center rounded-[10px] bg-surface px-2 text-sm text-fg-2 shadow-raised transition-colors hover:bg-hover hover:text-fg active:bg-press"
            >
              <InlineMarkdown source={k.label} />
            </button>
          ))}
          <span className="ms-2 min-h-8 content-center text-sm text-fg-3">
            {preview ? (
              <span className="anim-fade inline-block text-fg-2">
                <InlineMarkdown source={`$${preview}$`} />
              </span>
            ) : (
              "Type it plainly, like 3/4 x² + c"
            )}
          </span>
        </div>
      </Collapse>
    </div>
  );
}

function Blank({
  ref,
  answer,
  math,
  numbered,
  label,
  value,
  score,
  state,
  order,
  autoFocus,
  onChange,
  onFocus,
  onEnter,
}: {
  ref: (el: HTMLInputElement | null) => void;
  answer: string;
  math: boolean;
  numbered: boolean;
  label: string;
  value: string;
  score: number;
  state: ClozeState;
  order: number;
  autoFocus: boolean;
  onChange: (v: string) => void;
  onFocus: () => void;
  onEnter: () => void;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const width = useRef(0);
  const typing = state === "typing";

  // The gap glides from the width that was typed to the width of the answer, and the sentence closes around it.
  useLayoutEffect(() => {
    const el = box.current!;
    const to = el.offsetWidth;
    const from = width.current;
    width.current = to;
    if (typing || !from || from === to || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    el.animate([{ width: `${from}px` }, { width: `${to}px` }], { duration: 280, easing: "cubic-bezier(0.4, 0, 0.2, 1)" });
  }, [state, typing]);

  if (typing)
    return (
      <span ref={box} className="cloze-gap" dir={math ? "ltr" : "auto"}>
        {/* Sizes the gap to what is typed, never to the answer, so its length gives nothing away. */}
        <span className="cloze-size" aria-hidden>
          {value || (detectDir(answer) === "rtl" ? "ء" : "\u200b")}
        </span>
        <input
          ref={ref}
          type="text"
          dir={math ? "ltr" : "auto"}
          size={1}
          autoFocus={autoFocus}
          autoComplete="off"
          spellCheck={false}
          aria-label={label}
          placeholder={numbered ? String(order + 1) : undefined}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            requestAnimationFrame(() => box.current && (width.current = box.current.offsetWidth));
          }}
          onFocus={onFocus}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
            e.preventDefault();
            onEnter();
          }}
        />
      </span>
    );

  const checked = state === "checked";
  const right = checked && score >= 1;
  const typedTex = math ? typedToLatex(value) : null;
  return (
    <span
      ref={box}
      className="cloze-done"
      style={{ animationDelay: `${order * 60}ms` }}
      dir={math ? "ltr" : "auto"}
    >
      {checked && !right && value.trim() && (
        <span className={cn("cloze-typed", score === 0 ? "cloze-struck tint-rose" : "tint-butter")}>{typedTex ? <InlineMarkdown source={`$${typedTex}$`} /> : value}</span>
      )}
      <span className={cn("cloze-answer", checked ? "tint-mint" : "tint-butter")}>
        <InlineMarkdown source={answer} />
        {right && (
          <span className="cloze-tick">
            <Icon icon={CheckIcon} size={13} weight="bold" />
          </span>
        )}
      </span>
    </span>
  );
}
