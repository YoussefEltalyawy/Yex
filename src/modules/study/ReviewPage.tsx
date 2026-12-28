import { BrainIcon, CaretRightIcon, CheckCircleIcon, EyeIcon, EyeSlashIcon, FireIcon, LeafIcon, ListNumbersIcon, MedalIcon, PlusIcon, ShuffleIcon, XCircleIcon } from "@phosphor-icons/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { PageHeader } from "@/app/PageHeader";
import { backend } from "@/lib/backend";
import { today } from "@/lib/dates";
import { useLessonOutline, useList, useReview, useReviewFlashcard, useRow } from "@/lib/query";
import { play } from "@/lib/sound";
import { navigate } from "@/lib/store";
import type { ReviewGrade } from "@/lib/types";
import { cn, MISTAKE_KINDS, plural } from "@/lib/utils";
import type { PageProps } from "@/modules/types";
import { ReviewHome } from "./ReviewHome";
import { AutoTextarea, Button, Empty, Icon, Kbd, Progress } from "@/ui/core";
import { SubjectBadge } from "@/ui/icons";
import { InlineMarkdown, Markdown } from "@/ui/Markdown";
import { Collapse, ConfettiBurst } from "@/ui/Motion";
import { Segmented } from "@/ui/overlay";
import { ClozeSentence } from "./ClozeSentence";
import { clozeOrder, parseCloze, scoreClozeAnswer } from "./cloze";
import { FLASHCARD_FORMAT_LABEL, FlashcardEditor } from "./flashcards";
import { ChoiceList, KeyPoints, KIND_TINT, letter, MarksPill } from "./mistakes";
import { catchUp, type FormatFilter, inOrder, type QueueItem, sessionOf, type SourceFilter } from "./reviewSession";

const LADDER = [1, 3, 7, 14, 30, 60];
const stage = (n: number) => LADDER[Math.min(Math.max(n, 0), LADDER.length - 1)];
const intervalDays = (reviewCount: number, g: ReviewGrade) =>
  g === "again" ? 1 : g === "hard" ? Math.min(stage(reviewCount), 3) : g === "good" ? stage(reviewCount) : stage(reviewCount + 1);
const fmtDays = (d: number) => (d === 1 ? "1 day" : d < 30 ? `${d} days` : d < 60 ? "1 month" : "2 months");

/** Opens and closes the answer from the same spot, so an accidental reveal is undone the way it happened. */
function AnswerToggle({ shown, last, label, onClick }: { shown: boolean; /** Nothing follows it in the card, so it takes the card's corners. */ last: boolean; label: string; onClick: () => void }) {
  return (
    <button data-answer-toggle aria-expanded={shown} aria-label={shown ? "Hide answer" : label} onClick={onClick} className={cn("flex h-14 w-full items-center justify-center gap-2 border-t border-stroke text-base font-medium text-fg-2 transition-colors hover:bg-hover hover:text-fg focus-visible:!-outline-offset-3", last && "rounded-b-2xl")}>
      {/* Both labels share one cell, so they cross-fade in place. */}
      <span className="grid">
        {([false, true] as const).map((on) => (
          <span key={String(on)} aria-hidden className={cn("col-start-1 row-start-1 flex items-center justify-center gap-2 transition-opacity duration-200", on === shown ? "opacity-100" : "opacity-0")}>
            <Icon icon={on ? EyeSlashIcon : EyeIcon} size={16} /> {on ? "Hide answer" : label} <Kbd className="ml-1">Space</Kbd>
          </span>
        ))}
      </span>
    </button>
  );
}

const GRADES: { g: ReviewGrade; label: string; key: string; cls: string }[] = [
  { g: "again", label: "Again", key: "1", cls: "tint-rose" },
  { g: "hard", label: "Hard", key: "2", cls: "tint-peach" },
  { g: "good", label: "Good", key: "3", cls: "tint-sky" },
  { g: "easy", label: "Easy", key: "4", cls: "tint-mint" },
];

/** Replaces `yex-review-shuffle`, which an unlabelled icon could leave off unnoticed; starting over puts shuffle back on. */
const ORDER_KEY = "yex-review-order";

/** Bare /review opens the hub; a chosen deck (start/lesson/subject/source) runs a session. */
export default function ReviewPage(props: PageProps) {
  const p = props.params;
  return p.start || p.lesson || p.subject || p.source || p.lessons || p.chapters ? <ReviewSession key={sessionOf(p).key} {...props} /> : <ReviewHome />;
}

function ReviewSession({ params }: PageProps) {
  // Another tab or page takes this one off the screen, so the session is kept outside it and picked up again here.
  const session = sessionOf(params);
  const [left] = useState(session.saved);
  const [source, setSource] = useState<SourceFilter>(left?.source ?? (params.source === "flashcards" || params.source === "mistakes" ? params.source : "all"));
  const [all, setAll] = useState(left?.all ?? params.all === "1");
  const [format, setFormat] = useState<FormatFilter>(left?.format ?? "all");
  const [addingCard, setAddingCard] = useState(false);

  // Multi-deck sessions: any items in these lessons or chapters (selection / presets from the review home).
  const lessonSet = useMemo(() => new Set((params.lessons ?? "").split(",").filter(Boolean)), [params.lessons]);
  const chapterSet = useMemo(() => new Set((params.chapters ?? "").split(",").filter(Boolean)), [params.chapters]);
  const multi = lessonSet.size + chapterSet.size > 0;
  const inSelection = (it: { lesson_id: string | null; chapter_id: string | null }) =>
    !multi || (!!it.lesson_id && lessonSet.has(it.lesson_id)) || (!!it.chapter_id && chapterSet.has(it.chapter_id));
  const scope = multi ? {} : params.lesson ? { lesson_id: params.lesson } : params.subject ? { subject_id: params.subject } : {};
  const dueClause = all || params.lesson ? {} : { next_review_at: { lte: today() } };

  const mistakeFilter = { ...scope, status: { ne: "mastered" }, ...(format !== "all" ? { format } : {}), ...dueClause };
  const cardFilter = { ...scope, status: { ne: "mastered" }, ...dueClause };

  const wantMistakes = source !== "flashcards";
  const wantCards = source !== "mistakes";

  const { data: fetchedMistakes, isLoading: loadingM } = useList("mistake", { filter: mistakeFilter, order_by: "next_review_at, created_at" }, wantMistakes);
  const { data: fetchedCards, isLoading: loadingC } = useList("flashcard", { filter: cardFilter, order_by: "next_review_at, created_at" }, wantCards);
  const { data: subjects = [] } = useList("subject");
  const { data: lessons = [] } = useLessonOutline();
  const { data: scopeLesson } = useRow("lesson", params.lesson);
  const { data: scopeSubject } = useRow("subject", params.subject);
  const reviewMistake = useReview();
  const reviewFlashcard = useReviewFlashcard();

  const isLoading = (wantMistakes && loadingM) || (wantCards && loadingC);

  // Freeze queue at session start so graded cards don't reshuffle it mid-session.
  const [queue, setQueue] = useState<QueueItem[] | null>(left?.queue ?? null);
  const [idx, setIdx] = useState(left?.idx ?? 0);
  const [revealed, setRevealed] = useState(left?.revealed ?? false);
  const [hintShown, setHintShown] = useState(left?.hintShown ?? false);
  const [picked, setPicked] = useState<number | null>(left?.picked ?? null);
  const [pickedBool, setPickedBool] = useState<boolean | null>(left?.pickedBool ?? null);
  const [clozeInputs, setClozeInputs] = useState<string[]>(left?.clozeInputs ?? []);
  const [clozeChecked, setClozeChecked] = useState(left?.clozeChecked ?? false);
  const [attempt, setAttempt] = useState(left?.attempt ?? "");
  const [covered, setCovered] = useState<boolean[]>(left?.covered ?? []);
  const [tally, setTally] = useState<Record<ReviewGrade, number>>(left?.tally ?? { again: 0, hard: 0, good: 0, easy: 0 });
  const [feedback, setFeedback] = useState<{ kind: "correct" | "wrong"; n: number } | null>(null);
  const [streak, setStreak] = useState(left?.streak ?? 0);
  const celebratedRef = useRef(left?.celebrated ?? false);
  /** Finished before it was left: the confetti has been. */
  const [oldNews, setOldNews] = useState(left?.celebrated ?? false);

  // Shuffled by default: a fixed order lets the previous card cue the next; mixing topics/formats (interleaving) improves recall.
  const [shuffle, setShuffleState] = useState(() => left?.shuffle ?? localStorage.getItem(ORDER_KEY) !== "in-order");
  const baseOrder = useRef<string[]>(left?.order ?? []);
  const shuffled = (items: QueueItem[]) => {
    const a = [...items];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const setShuffle = (on: boolean) => {
    localStorage.setItem(ORDER_KEY, on ? "shuffled" : "in-order");
    setShuffleState(on);
    play("toggle");
    // Reorder only what's still ahead; the current card stays put.
    setQueue((q) => {
      if (!q) return q;
      return [...q.slice(0, idx + 1), ...(on ? shuffled(q.slice(idx + 1)) : inOrder(q, idx, baseOrder.current))];
    });
  };

  useEffect(() => {
    if (queue !== null) return;
    if (wantMistakes && !fetchedMistakes) return;
    if (wantCards && !fetchedCards) return;
    const next: QueueItem[] = [];
    if (wantCards && fetchedCards) for (const item of fetchedCards) if (inSelection(item)) next.push({ kind: "flashcard", item });
    if (wantMistakes && fetchedMistakes) for (const item of fetchedMistakes) if (inSelection(item)) next.push({ kind: "mistake", item });
    baseOrder.current = next.map((q) => q.item.id);
    setQueue(shuffle ? shuffled(next) : next);
  }, [fetchedMistakes, fetchedCards, wantMistakes, wantCards, queue]);

  useLayoutEffect(() => {
    session.saved = { source, all, format, shuffle, queue, order: baseOrder.current, idx, revealed, hintShown, picked, pickedBool, clozeInputs, clozeChecked, attempt, covered, tally, streak, celebrated: celebratedRef.current };
  });
  const live = useRef({ queue, idx });
  live.current = { queue, idx };
  // Back from another tab: the order stands, and the cards ahead catch up with what was changed meanwhile.
  useEffect(() => {
    if (!left?.queue?.length) return;
    let gone = false;
    const ids = (kind: QueueItem["kind"]) => ({ filter: { id: { in: [...new Set(left.queue!.filter((q) => q.kind === kind).map((q) => q.item.id))] } } });
    void Promise.all([backend().list("mistake", ids("mistake")), backend().list("flashcard", ids("flashcard"))])
      .then(([mistakes, cards]) => {
        const { queue: q, idx: at } = live.current;
        if (gone || !q) return;
        const now = catchUp(q, at, new Map([...mistakes, ...cards].map((c) => [c.id, c])), all || params.lesson ? null : today());
        setQueue(now.queue);
        if (now.changed) resetCard();
      })
      .catch(() => {});
    return () => void (gone = true);
  }, []);

  const current = queue?.[idx];
  const m = current?.kind === "mistake" ? current.item : undefined;
  const fc = current?.kind === "flashcard" ? current.item : undefined;
  const subject = subjects.find((s) => s.id === current?.item.subject_id);
  const lesson = lessons.find((l) => l.id === current?.item.lesson_id);
  const done = queue && idx >= queue.length;

  useEffect(() => {
    if (done && queue && queue.length > 0 && !celebratedRef.current) {
      celebratedRef.current = true;
      if (session.saved) session.saved.celebrated = true;
      play("complete");
    }
  }, [done, queue]);

  const clozeParts = useMemo(() => (fc?.format === "cloze" ? parseCloze(fc.front) : []), [fc]);
  const clozeExpected = useMemo(
    () => clozeParts.filter((p): p is { kind: "blank"; answer: string; index: number } => p.kind === "blank").map((p) => p.answer),
    [clozeParts],
  );
  // 0..1 per blank: forgiving about diacritics, separators, order and small typos; half an answer = half marks.
  const anyOrder = !!fc?.any_order && clozeExpected.length > 1;
  const markCloze = () => {
    const order = clozeOrder(clozeInputs, clozeExpected, anyOrder);
    return { order, scores: order.map((j, i) => scoreClozeAnswer(clozeInputs[i] ?? "", clozeExpected[j])) };
  };
  const { order: clozeAnswerOrder, scores: clozeScores } = useMemo(
    () => (clozeChecked ? markCloze() : { order: clozeExpected.map((_, i) => i), scores: clozeExpected.map(() => 0) }),
    [clozeExpected, clozeInputs, clozeChecked, anyOrder],
  );
  const clozeTotal = clozeScores.reduce((a, b) => a + b, 0);
  const clozeRatio = clozeExpected.length ? clozeTotal / clozeExpected.length : 0;
  const fmtScore = (n: number) => String(Math.round(n * 10) / 10);

  const interactiveMistakeMcq = !!m && m.format === "mcq" && m.correct_choice != null && m.choices.length > 0;
  const interactiveCardMcq = !!fc && fc.format === "mcq" && fc.correct_choice != null && fc.choices.length > 0;
  const interactiveCardTf = !!fc && fc.format === "tf";
  const interactiveCardCloze = !!fc && fc.format === "cloze" && clozeExpected.length > 0;

  const suggested: ReviewGrade | null = useMemo(() => {
    if (!revealed || !current) return null;
    if (m) {
      if (interactiveMistakeMcq && picked != null) return picked === m.correct_choice ? "good" : "again";
      if (m.format === "essay" && m.key_points.length) {
        const r = covered.filter(Boolean).length / m.key_points.length;
        // Nothing ticked yet is not a grade: a stray second Enter must not mark the card "Again".
        if (!r) return null;
        return r === 1 ? "easy" : r >= 0.75 ? "good" : r >= 0.4 ? "hard" : "again";
      }
      return null;
    }
    if (fc) {
      if (interactiveCardMcq && picked != null) return picked === fc.correct_choice ? "good" : "again";
      if (interactiveCardTf && pickedBool != null) return pickedBool === fc.correct_bool ? "good" : "again";
      if (interactiveCardCloze && clozeChecked) return clozeRatio >= 1 ? "good" : clozeRatio >= 0.5 ? "hard" : "again";
    }
    return null;
  }, [revealed, current, m, fc, interactiveMistakeMcq, interactiveCardMcq, interactiveCardTf, interactiveCardCloze, picked, pickedBool, covered, clozeChecked, clozeRatio]);

  const resetCard = () => {
    setRevealed(false);
    setHintShown(false);
    setPicked(null);
    setPickedBool(null);
    setClozeInputs([]);
    setClozeChecked(false);
    setAttempt("");
    setCovered([]);
    setFeedback(null);
  };

  // Once an answer is picked or checked it counts; an answer that was only opened can be closed again.
  const answered = picked != null || pickedBool != null || clozeChecked;
  const canHide = revealed && !answered;
  // Whether a flashcard has anything to say under the question once its answer is open.
  const cardAnswerOpen = revealed && !!fc && (fc.format === "basic" || !!fc.explanation || (answered && (!interactiveCardCloze || clozeExpected.length > 1)));
  const toggleAnswer = () => {
    if (revealed && !canHide) return;
    setRevealed(!revealed);
    setCovered([]);
    play("flip");
  };

  const grade = (g: ReviewGrade) => {
    if (!current || !revealed) return;
    if (current.kind === "mistake") reviewMistake.mutate({ id: current.item.id, grade: g });
    else reviewFlashcard.mutate({ id: current.item.id, grade: g });
    play("grade");
    setTally((t) => ({ ...t, [g]: t[g] + 1 }));
    setStreak((s) => (g === "again" ? 0 : g === "good" || g === "easy" ? s + 1 : s));
    if (g === "again" && queue) setQueue([...queue, current]);
    resetCard();
    setIdx((i) => i + 1);
  };

  const pickMcq = (i: number) => {
    if (revealed) return;
    const correct = m?.correct_choice ?? fc?.correct_choice;
    const ok = i === correct;
    setPicked(i);
    setRevealed(true);
    setFeedback((f) => ({ kind: ok ? "correct" : "wrong", n: (f?.n ?? 0) + 1 }));
    play(ok ? "tick" : "error");
  };

  const pickTf = (val: boolean) => {
    if (revealed || !fc) return;
    const ok = val === fc.correct_bool;
    setPickedBool(val);
    setRevealed(true);
    setFeedback((f) => ({ kind: ok ? "correct" : "wrong", n: (f?.n ?? 0) + 1 }));
    play(ok ? "tick" : "error");
  };

  const checkCloze = () => {
    if (!interactiveCardCloze || revealed || !clozeInputs.some((v) => v?.trim())) return;
    setClozeChecked(true);
    setRevealed(true);
    const ratio = markCloze().scores.reduce((a, b) => a + b, 0) / clozeExpected.length;
    setFeedback((f) => ({ kind: ratio >= 0.5 ? "correct" : "wrong", n: (f?.n ?? 0) + 1 }));
    play(ratio >= 1 ? "tick" : ratio > 0 ? "toggle" : "error");
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, [contenteditable='true']") || !current) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Physical keys (e.code) so shortcuts work on any layout — with Arabic active, T types "ف" and F types "ب".
      const letter = /^Key[A-Z]$/.test(e.code) ? e.code.slice(3).toLowerCase() : e.key.toLowerCase();
      const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code)?.[1] ?? (/^\d$/.test(e.key) ? e.key : null);
      const opener = e.code === "Space" || e.key === "Enter";
      // A held key must not flip the answer back and forth, or run on into a grade.
      if (e.repeat) {
        if (opener) e.preventDefault();
        return;
      }
      if (!revealed) {
        if ((interactiveMistakeMcq || interactiveCardMcq) && /^[a-h]$/.test(letter)) {
          const choices = m?.choices ?? fc?.choices ?? [];
          const i = letter.charCodeAt(0) - 97;
          if (i < choices.length) pickMcq(i);
        } else if (interactiveCardTf && (letter === "t" || letter === "f")) {
          pickTf(letter === "t");
        } else if (opener) {
          e.preventDefault();
          toggleAnswer();
        }
        return;
      }
      if (opener && canHide && !(e.key === "Enter" && suggested)) {
        // Space still ticks a focused key point or presses a focused button.
        const control = (e.target as HTMLElement).closest("button, a, [role='checkbox']");
        if (control && !control.hasAttribute("data-answer-toggle")) return;
        e.preventDefault();
        toggleAnswer();
        return;
      }
      const g = e.key === "Enter" && suggested ? suggested : GRADES.find((x) => x.key === digit)?.g;
      if (!g) return;
      // The next card may focus its blank at once; without this the key is typed into it.
      e.preventDefault();
      grade(g);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const scopeLabel = params.label || scopeLesson?.name || scopeSubject?.name;
  const reviewed = Object.values(tally).reduce((a, b) => a + b, 0);
  const restart = (nextSource: SourceFilter, nextFormat: FormatFilter) => {
    setSource(nextSource);
    setFormat(nextFormat);
    setQueue(null);
    setIdx(0);
    celebratedRef.current = false;
    setOldNews(false);
    resetCard();
  };

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Review", route: ["review"] }, { label: scopeLabel ?? (all ? "All open items" : "Due today") }]}
        actions={
          <div className="flex items-center gap-2">
            <Segmented<SourceFilter>
              size="sm"
              value={source}
              onChange={(s) => restart(s, format)}
              options={[
                { value: "all", label: "All" },
                { value: "flashcards", label: "Flashcards" },
                { value: "mistakes", label: "Mistakes" },
              ]}
            />
            {source === "mistakes" && (
              <Segmented<FormatFilter>
                size="sm"
                value={format}
                onChange={(f) => restart(source, f)}
                options={[
                  { value: "all", label: "All" },
                  { value: "mcq", label: "MCQ" },
                  { value: "essay", label: "Essay" },
                ]}
              />
            )}
            <Button size="sm" variant="ghost" aria-pressed={shuffle} aria-label="Shuffle" title={shuffle ? "Click for the original order" : "Click to shuffle the cards ahead"} onClick={() => setShuffle(!shuffle)}>
              {/* Both states share one cell, so they cross-fade and the bar never shifts. */}
              <span className="grid">
                {([true, false] as const).map((on) => (
                  <span key={String(on)} aria-hidden className={cn("col-start-1 row-start-1 flex items-center gap-1.5 transition-opacity duration-200", on === shuffle ? "opacity-100" : "opacity-0", on && "text-accent")}>
                    <Icon icon={on ? ShuffleIcon : ListNumbersIcon} size={15} />
                    {on ? "Shuffled" : "In order"}
                  </span>
                ))}
              </span>
            </Button>
            <Button size="sm" variant="ghost" icon={PlusIcon} onClick={() => setAddingCard(true)}>
              New card
            </Button>
          </div>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable_both-edges]">
        <div className="flex min-h-full w-full flex-col px-10 pb-16 pt-6">
          {!isLoading && queue && queue.length === 0 && (
            <Empty
              className="my-auto"
              icon={LeafIcon}
              tint="mint"
              title="All caught up"
              hint={
                scopeLabel
                  ? `Nothing due in ${scopeLabel} right now.`
                  : "Nothing is due for review today. Spaced review brings each flashcard and mistake back right before you'd forget it."
              }
              action={
                <div className="flex items-center gap-2">
                  {!params.lesson && (
                    <Button variant="outline" icon={BrainIcon} onClick={() => (setAll(true), setQueue(null), setIdx(0))}>
                      Study all open items
                    </Button>
                  )}
                  <Button variant="solid" icon={PlusIcon} onClick={() => setAddingCard(true)}>
                    Add flashcard
                  </Button>
                </div>
              }
            />
          )}

          {queue && queue.length > 0 && !done && current && (
            <>
              <div className="mb-6 flex items-center gap-4">
                <Progress value={(idx / queue.length) * 100} className="flex-1" />
                {streak >= 2 && (
                  <span
                    key={streak}
                    style={{ animation: "check-pop 280ms var(--ease-spring)" }}
                    className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold tabular tint-peach tint-bg tint-text"
                  >
                    <Icon icon={FireIcon} size={13} weight="fill" />
                    {streak} streak
                  </span>
                )}
                <span className="text-sm tabular text-fg-3">
                  {idx + 1} / {queue.length}
                </span>
              </div>

              <article
                key={`${current.kind}-${current.item.id}-${idx}`}
                className={cn(
                  "anim-rise rounded-2xl bg-surface shadow-card",
                  feedback?.kind === "correct" && "anim-card-correct",
                  feedback?.kind === "wrong" && "anim-card-shake",
                )}
              >
                <div className="flex items-center gap-2 px-6 pt-5 text-sm text-fg-3">
                  {subject && <SubjectBadge icon={subject.icon} color={subject.color} size={24} />}
                  <span className="truncate" dir="auto">
                    {[subject?.name, lesson?.name].filter(Boolean).join(" · ")}
                  </span>
                  <span className="flex-1" />
                  {m ? (
                    <>
                      <span className="rounded-full bg-hover px-2 py-0.5 text-xs font-semibold text-fg-2">{m.format === "mcq" ? "MCQ" : "Essay"}</span>
                      <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold tint-bg tint-text", `tint-${KIND_TINT[m.kind]}`)}>{MISTAKE_KINDS[m.kind]}</span>
                    </>
                  ) : fc ? (
                    <>
                      <span className="rounded-full bg-hover px-2 py-0.5 text-xs font-semibold text-fg-2">Flashcard</span>
                      <span className="rounded-full px-2 py-0.5 text-xs font-semibold tint-sky tint-bg tint-text">{FLASHCARD_FORMAT_LABEL[fc.format]}</span>
                      {anyOrder && <span className="rounded-full px-2 py-0.5 text-xs font-semibold tint-lilac tint-bg tint-text">Any order</span>}
                    </>
                  ) : null}
                </div>

                {/* ---------- MISTAKE CARD ---------- */}
                {m && (
                  <>
                    <div className="px-6 pb-6 pt-4">
                      {m.title && (
                        <div className="mb-2 font-display text-[22px] font-bold" dir="auto">
                          <InlineMarkdown source={m.title} />
                        </div>
                      )}
                      <Markdown source={m.question} compact={false} />
                      {m.format === "mcq" && m.choices.length > 0 && (
                        <div className="mt-5">
                          <ChoiceList choices={m.choices} correct={m.correct_choice} mine={interactiveMistakeMcq ? picked : m.my_choice} revealed={revealed} onPick={interactiveMistakeMcq ? pickMcq : undefined} size="lg" wide />
                          {interactiveMistakeMcq && (
                            <Collapse open={!revealed}>
                              <div className="pt-3 text-xs text-fg-4">Pick an answer — click or press {m.choices.map((_, i) => letter(i)).join(" / ")}</div>
                            </Collapse>
                          )}
                        </div>
                      )}
                      {m.format === "essay" && (
                        <Collapse open={!revealed}>
                          <div className="mt-5 rounded-xl bg-surface-2 px-4 py-3 shadow-[inset_0_0_0_1px_var(--color-stroke)] focus-within:bg-surface focus-within:shadow-[inset_0_0_0_1px_var(--color-accent),0_0_0_3px_var(--color-accent-soft)]">
                            <AutoTextarea value={attempt} onChange={(e) => setAttempt(e.target.value)} placeholder="Write your answer from memory (optional) — then compare with the model answer." className="min-h-[72px] text-base leading-relaxed" />
                          </div>
                        </Collapse>
                      )}
                    </div>

                    <Collapse open={!interactiveMistakeMcq || canHide}><AnswerToggle shown={revealed} last={!revealed} label={m.format === "essay" ? "Show model answer" : "Show answer"} onClick={toggleAnswer} /></Collapse>
                    <Collapse open={revealed}>
                      <div className="space-y-3 border-t border-stroke px-6 py-5">
                        {interactiveMistakeMcq && picked != null && (
                          <div className={cn("rounded-xl px-4 py-3 text-base font-semibold tint-bg tint-text", picked === m.correct_choice ? "tint-mint" : "tint-rose")}>
                            {picked === m.correct_choice
                              ? m.my_choice != null && m.my_choice !== m.correct_choice
                                ? `Correct — last time you picked ${letter(m.my_choice)}.`
                                : "Correct."
                              : `Not quite — the answer is ${letter(m.correct_choice!)}.`}
                          </div>
                        )}
                        {m.format === "mcq" && m.choices.length === 0 && m.correct_choice != null && (
                          <div className="rounded-xl px-4 py-3 tint-mint tint-bg">
                            <div className="text-xs font-bold uppercase tracking-wider tint-text">Answer</div>
                            <div className="mt-0.5 text-md font-semibold">{letter(m.correct_choice)}</div>
                          </div>
                        )}
                        {m.format === "essay" && (
                          <>
                            {attempt.trim() && (
                              <div className="rounded-xl px-4 py-3 shadow-[inset_0_0_0_1px_var(--color-stroke)]">
                                <div className="text-xs font-bold uppercase tracking-wider text-fg-3">Your attempt</div>
                                <Markdown source={attempt} className="mt-0.5 text-base" />
                              </div>
                            )}
                            {m.correct_answer && (
                              <div className="rounded-xl px-4 py-3 tint-mint tint-bg">
                                <div className="flex items-center justify-between">
                                  <span className="text-xs font-bold uppercase tracking-wider tint-text">Model answer</span>
                                  <MarksPill m={m} />
                                </div>
                                <Markdown source={m.correct_answer} className="mt-1 text-md" />
                              </div>
                            )}
                            {m.key_points.length > 0 && (
                              <div className="rounded-xl px-4 py-3 shadow-[inset_0_0_0_1px_var(--color-stroke)]">
                                <div className="mb-2 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-fg-3">
                                  <span>Tick the points you covered</span>
                                  <span className="tabular normal-case tracking-normal">
                                    {covered.filter(Boolean).length}/{m.key_points.length}
                                  </span>
                                </div>
                                <KeyPoints points={m.key_points} checked={covered} onToggle={(i) => setCovered((c) => Object.assign([...c], { [i]: !c[i] }))} />
                              </div>
                            )}
                            {m.my_answer && (
                              <div className="text-sm">
                                <span className="text-xs font-bold uppercase tracking-wider text-[var(--rose-fg)]">Last time you wrote</span>
                                <Markdown source={m.my_answer} className="mt-0.5 text-fg-2" />
                              </div>
                            )}
                          </>
                        )}
                        {m.format === "mcq" && m.my_answer && (
                          <div className="text-sm">
                            <span className="text-xs font-bold uppercase tracking-wider text-fg-3">Why you picked it before</span>
                            <Markdown source={m.my_answer} className="mt-0.5 text-fg-2" />
                          </div>
                        )}
                        {m.explanation && (
                          <div className="rounded-xl px-4 py-3 tint-sky tint-bg">
                            <div className="text-xs font-bold uppercase tracking-wider tint-text">Key idea</div>
                            <Markdown source={m.explanation} className="mt-0.5" />
                          </div>
                        )}
                      </div>
                    </Collapse>
                  </>
                )}

                {/* ---------- FLASHCARD ---------- */}
                {fc && (
                  <>
                    <div className="px-6 pb-6 pt-5">
                      {fc.format === "cloze" ? (
                        <ClozeSentence
                          front={fc.front}
                          inputs={clozeInputs}
                          scores={clozeScores}
                          order={clozeAnswerOrder}
                          anyOrder={anyOrder}
                          state={!revealed ? "typing" : clozeChecked ? "checked" : "shown"}
                          onInput={(i, v) =>
                            setClozeInputs((prev) => {
                              const next = [...prev];
                              next[i] = v;
                              return next;
                            })
                          }
                          onSubmit={checkCloze}
                        />
                      ) : (
                        <Markdown source={fc.front} compact={false} className="text-[18px]" />
                      )}

                      {fc.hint && (
                        <Collapse open={!revealed}>
                          <div className="pt-4">
                            <Collapse open={!hintShown}>
                              <button type="button" onClick={() => setHintShown(true)} className="text-xs font-medium text-fg-3 transition-colors hover:text-fg">
                                Show hint
                              </button>
                            </Collapse>
                            <Collapse open={hintShown}>
                              <div className="rounded-xl bg-surface-2 px-3.5 py-2 text-sm text-fg-2" dir="auto">
                                Hint: <InlineMarkdown source={fc.hint} />
                              </div>
                            </Collapse>
                          </div>
                        </Collapse>
                      )}

                      {fc.format === "mcq" && fc.choices.length > 0 && (
                        <div className="mt-5">
                          <ChoiceList choices={fc.choices} correct={fc.correct_choice} mine={picked} revealed={revealed} onPick={interactiveCardMcq ? pickMcq : undefined} size="lg" wide />
                          {interactiveCardMcq && (
                            <Collapse open={!revealed}>
                              <div className="pt-3 text-xs text-fg-4">Pick an answer — click or press {fc.choices.map((_, i) => letter(i)).join(" / ")}</div>
                            </Collapse>
                          )}
                        </div>
                      )}

                      {fc.format === "tf" && (
                        <div className="mt-5 grid grid-cols-2 gap-3">
                          {([true, false] as const).map((val) => {
                            const isPicked = pickedBool === val;
                            const isCorrect = fc.correct_bool === val;
                            const tone = revealed
                              ? isCorrect
                                ? "tint-mint tint-bg shadow-[inset_0_0_0_2px_var(--tint-fg)]"
                                : isPicked
                                  ? "tint-rose tint-bg shadow-[inset_0_0_0_2px_var(--tint-fg)]"
                                  : "bg-surface-2 opacity-50"
                              : "bg-surface-2 hover:bg-hover";
                            return (
                              <button
                                key={String(val)}
                                type="button"
                                disabled={revealed}
                                onClick={() => pickTf(val)}
                                className={cn("flex h-14 items-center justify-center gap-2 rounded-xl text-base font-semibold transition-all", tone)}
                              >
                                <Icon icon={val ? CheckCircleIcon : XCircleIcon} size={18} weight={revealed && (isCorrect || isPicked) ? "fill" : "regular"} />
                                <span>{val ? "True" : "False"}</span>
                                {!revealed && <Kbd className="ml-1">{val ? "T" : "F"}</Kbd>}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <Collapse open={fc.format === "basic" || canHide}><AnswerToggle shown={revealed} last={!cardAnswerOpen} label="Show answer" onClick={toggleAnswer} /></Collapse>
                    <Collapse open={cardAnswerOpen}>
                      <div className="space-y-3 border-t border-stroke px-6 py-5">
                        {fc.format === "basic" && fc.back && (
                          <div className="rounded-xl px-4 py-3 tint-mint tint-bg">
                            <div className="text-xs font-bold uppercase tracking-wider tint-text">Answer</div>
                            <Markdown source={fc.back} className="mt-1 text-md" />
                          </div>
                        )}
                        {interactiveCardMcq && picked != null && (
                          <div className={cn("rounded-xl px-4 py-3 text-base font-semibold tint-bg tint-text", picked === fc.correct_choice ? "tint-mint" : "tint-rose")}>
                            {picked === fc.correct_choice ? "Correct." : `Not quite — the answer is ${letter(fc.correct_choice!)}.`}
                          </div>
                        )}
                        {interactiveCardTf && pickedBool != null && (
                          <div className={cn("rounded-xl px-4 py-3 text-base font-semibold tint-bg tint-text", pickedBool === fc.correct_bool ? "tint-mint" : "tint-rose")}>
                            {pickedBool === fc.correct_bool ? "Correct." : `Not quite — it's ${fc.correct_bool ? "True" : "False"}.`}
                          </div>
                        )}
                        {interactiveCardCloze && clozeChecked && clozeExpected.length > 1 && (
                          <div className="text-sm font-medium text-fg-2">
                            {clozeRatio >= 1 ? `All ${clozeExpected.length} right` : `${fmtScore(clozeTotal)} of ${clozeExpected.length} right`}
                          </div>
                        )}
                        {fc.explanation && (
                          <div className="rounded-xl px-4 py-3 tint-sky tint-bg">
                            <div className="text-xs font-bold uppercase tracking-wider tint-text">Note</div>
                            <Markdown source={fc.explanation} className="mt-0.5" />
                          </div>
                        )}
                      </div>
                    </Collapse>
                    {interactiveCardCloze && (
                      <Collapse open={!revealed}>
                        <div className="flex items-center gap-2 border-t border-stroke px-6 py-3">
                          <Button variant="solid" onClick={checkCloze} disabled={!clozeInputs.some((v) => v?.trim())}>
                            Check
                          </Button>
                          <Button variant="ghost" onClick={toggleAnswer}>
                            Show answer
                          </Button>
                          <div className="flex-1" />
                          <span className="flex items-center gap-1.5 text-xs text-fg-4">
                            <Kbd>Enter</Kbd> {clozeExpected.length - clozeInputs.filter((v) => v?.trim()).length > 1 ? "next blank" : "check"}
                          </span>
                        </div>
                      </Collapse>
                    )}
                  </>
                )}
              </article>

              <Collapse open={revealed}>
                <div className="mx-auto mt-5 grid w-full max-w-[920px] grid-cols-4 gap-2">
                  {GRADES.map(({ g, label, key, cls }) => (
                    <button
                      key={g}
                      onClick={() => grade(g)}
                      className={cn(
                        "flex flex-col items-center gap-0.5 rounded-2xl py-3 tint-bg transition-all hover:-translate-y-0.5 active:translate-y-0",
                        cls,
                        suggested === g && "shadow-[inset_0_0_0_2px_var(--tint-fg)]",
                        suggested && suggested !== g && "opacity-60 hover:opacity-100",
                      )}
                    >
                      <span className="text-base font-bold tint-text">{label}</span>
                      <span className="text-xs text-fg-3">{fmtDays(intervalDays(current.item.review_count, g))}</span>
                      <Kbd className="mt-1">{key}</Kbd>
                    </button>
                  ))}
                </div>
                <Collapse open={!!suggested}>
                  <div className="pt-2 text-center text-xs text-fg-4">Enter accepts the suggestion</div>
                </Collapse>
              </Collapse>

              {current.item.lesson_id && (
                <button
                  onClick={() =>
                    navigate("lesson", {
                      id: current.item.lesson_id!,
                      tab: current.kind === "flashcard" ? "flashcards" : "mistakes",
                      ...(current.kind === "mistake" ? { focus: current.item.id } : {}),
                    })
                  }
                  className="mx-auto mt-6 flex items-center gap-1 text-xs text-fg-4 hover:text-fg-2"
                >
                  Open in lesson <Icon icon={CaretRightIcon} size={12} />
                </button>
              )}
            </>
          )}

          {done && queue!.length > 0 && (
            <div className="anim-rise my-auto text-center">
              <ConfettiBurst active={!oldNews} />
              <div
                style={{ animation: "check-pop 420ms var(--ease-spring)" }}
                className="mx-auto mb-4 grid size-16 place-items-center rounded-2xl tint-butter tint-bg tint-text"
              >
                <Icon icon={MedalIcon} size={30} strokeWidth={1.6} />
              </div>
              <h2 className="font-quote text-[28px] font-semibold">Session complete</h2>
              <p className="mt-1 text-base text-fg-3">You reviewed {plural(reviewed, "card")}. They'll come back right when you need them.</p>
              <div className="mx-auto mt-6 grid max-w-[420px] grid-cols-4 gap-2">
                {GRADES.map(({ g, label, cls }) => (
                  <div key={g} className={cn("rounded-2xl py-3 tint-bg", cls)}>
                    <div className="font-display text-2xl font-bold tint-text">{tally[g]}</div>
                    <div className="text-xs text-fg-3">{label}</div>
                  </div>
                ))}
              </div>
              <Button className="mt-8" variant="solid" onClick={() => navigate("review")}>
                Back to review
              </Button>
            </div>
          )}
        </div>
      </div>
      <FlashcardEditor open={addingCard} onClose={() => setAddingCard(false)} lessonId={params.lesson} subjectId={params.subject} />
    </>
  );
}
