import { ArrowCounterClockwiseIcon, BrainIcon, CaretRightIcon, CheckCircleIcon, EyeIcon, EyeSlashIcon, FireIcon, LeafIcon, ListNumbersIcon, MedalIcon, PlusIcon, ShuffleIcon, XCircleIcon } from "@phosphor-icons/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { PageHeader } from "@/app/PageHeader";
import { usePageMeta } from "@/app/pageMeta";
import { backend } from "@/lib/backend";
import { today } from "@/lib/dates";
import { graded, type Memory, memoryOf } from "@/lib/memory";
import { useLessonOutline, useList, useReview, useReviewFlashcard, useReviewSchedule, useRow, useUpdate } from "@/lib/query";
import { play } from "@/lib/sound";
import { navigate, type Route, useApp } from "@/lib/store";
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
import { MemoryChange, MemoryMark, MoonRise } from "./Memory";
import { catchUp, type FormatFilter, inOrder, type QueueItem, sessionOf, type SourceFilter } from "./reviewSession";

const LADDER = [1, 3, 7, 14, 30, 60];
const stage = (n: number) => LADDER[Math.min(Math.max(n, 0), LADDER.length - 1)];
const intervalDays = (reviewCount: number, g: ReviewGrade) =>
  g === "again" ? 1 : g === "hard" ? Math.min(stage(reviewCount), 3) : g === "good" ? stage(reviewCount) : stage(reviewCount + 1);
const fmtDays = (d: number) => (d === 1 ? "1 day" : d < 30 ? `${d} days` : d < 60 ? "1 month" : "2 months");

/** Opens and closes the answer from the same spot, so an accidental reveal is undone the way it happened. */
function AnswerToggle({ shown, last, label, onClick, typing = false }: { /** The answer box has the keyboard, where Space is a space. */ typing?: boolean; shown: boolean; /** Nothing follows it in the card, so it takes the card's corners. */ last: boolean; label: string; onClick: () => void }) {
  return (
    <button data-answer-toggle aria-expanded={shown} aria-label={shown ? "Hide answer" : label} onClick={onClick} className={cn("flex h-14 w-full items-center justify-center gap-2 border-t border-stroke text-base font-medium text-fg-2 transition-colors hover:bg-hover hover:text-fg focus-visible:!-outline-offset-3", last && "rounded-b-2xl")}>
      {/* Both labels share one cell, so they cross-fade in place. */}
      <span className="grid">
        {([false, true] as const).map((on) => (
          <span key={String(on)} aria-hidden className={cn("col-start-1 row-start-1 flex items-center justify-center gap-2 transition-opacity duration-200", on === shown ? "opacity-100" : "opacity-0")}>
            <Icon icon={on ? EyeSlashIcon : EyeIcon} size={16} /> {on ? "Hide answer" : label}
            <span className="ms-1 flex items-center">
              <span className={cn("grid transition-[grid-template-columns,opacity] duration-200 ease-out", !on && typing ? "grid-cols-[1fr] opacity-100" : "grid-cols-[0fr] opacity-0")}>
                <span className="flex overflow-hidden">
                  <Kbd className="me-1">Shift</Kbd>
                </span>
              </span>
              <Kbd>Space</Kbd>
            </span>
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

/** Practising what is mastered has nothing to schedule, only whether you still know it. */
const PRACTICE_GRADES: typeof GRADES = [
  { g: "again", label: "Missed it", key: "1", cls: "tint-rose" },
  { g: "good", label: "Got it", key: "2", cls: "tint-mint" },
];

/** How long a right answer stays up in practice before the next card. */
const NEXT_MS = 1400;

/** Replaces `yex-review-shuffle`, which an unlabelled icon could leave off unnoticed; starting over puts shuffle back on. */
const ORDER_KEY = "yex-review-order";

/** Bare /review opens the hub; a chosen deck (start/lesson/subject/source) runs a session. */
const isSession = (p: Route["params"]) => !!(p.start || p.lesson || p.subject || p.source || p.lessons || p.chapters);

/** Leads back to the page the review was started from, by its name. */
function BackToStart({ params }: { params: Route["params"] }) {
  const back = useApp((s) => s.back);
  const last = back.at(-1);
  // After a restart, or in a tab of its own, there is no page before it: the deck says where it belongs.
  const from: Route =
    [...back].reverse().find((r) => !(r.name === "review" && isSession(r.params))) ??
    (params.lesson
      ? { name: "lesson", params: { id: params.lesson, tab: params.source === "flashcards" ? "flashcards" : "mistakes" } }
      : params.subject
        ? { name: "subject", params: { id: params.subject } }
        : { name: "review", params: {} });
  const { title } = usePageMeta(from);
  return (
    <Button className="mt-8" variant="solid" onClick={() => (from === last ? useApp.getState().goBack() : navigate(from.name, from.params))}>
      <span className="max-w-[320px] truncate">
        Back to {from.name === "review" ? "review" : <bdi>{title}</bdi>}
      </span>
    </Button>
  );
}

export default function ReviewPage(props: PageProps) {
  const p = props.params;
  return isSession(p) ? <ReviewSession key={sessionOf(p).key} {...props} /> : <ReviewHome />;
}

function ReviewSession({ params }: PageProps) {
  // Another tab or page takes this one off the screen, so the session is kept outside it and picked up again here.
  const session = sessionOf(params);
  const [left] = useState(session.saved);
  const [source, setSource] = useState<SourceFilter>(left?.source ?? (params.source === "flashcards" || params.source === "mistakes" ? params.source : "all"));
  const [all, setAll] = useState(left?.all ?? params.all === "1");
  const [format, setFormat] = useState<FormatFilter>(left?.format ?? "all");
  /** Goes over what is already mastered: a right answer changes nothing, a wrong one sends the card back to review. */
  const practice = params.practice === "1";
  const grades = practice ? PRACTICE_GRADES : GRADES;
  const [addingCard, setAddingCard] = useState(false);

  // Multi-deck sessions: any items in these lessons or chapters (selection / presets from the review home).
  const lessonSet = useMemo(() => new Set((params.lessons ?? "").split(",").filter(Boolean)), [params.lessons]);
  const chapterSet = useMemo(() => new Set((params.chapters ?? "").split(",").filter(Boolean)), [params.chapters]);
  const multi = lessonSet.size + chapterSet.size > 0;
  const inSelection = (it: { lesson_id: string | null; chapter_id: string | null }) =>
    !multi || (!!it.lesson_id && lessonSet.has(it.lesson_id)) || (!!it.chapter_id && chapterSet.has(it.chapter_id));
  const scope = multi ? {} : params.lesson ? { lesson_id: params.lesson } : params.subject ? { subject_id: params.subject } : {};
  const dueOnly = !all && !practice;
  const dueClause = dueOnly ? { next_review_at: { lte: today() } } : {};

  const status = practice ? "mastered" : { ne: "mastered" };
  const mistakeFilter = { ...scope, status, ...(format !== "all" ? { format } : {}), ...dueClause };
  const cardFilter = { ...scope, status, ...dueClause };

  const wantMistakes = source !== "flashcards";
  const wantCards = source !== "mistakes";

  const { data: fetchedMistakes, isLoading: loadingM, isFetching: updatingM } = useList("mistake", { filter: mistakeFilter, order_by: "next_review_at, created_at" }, wantMistakes);
  const { data: fetchedCards, isLoading: loadingC, isFetching: updatingC } = useList("flashcard", { filter: cardFilter, order_by: "next_review_at, created_at" }, wantCards);
  // A card with no date is counted as due, but no date is never "before today" to the database.
  const { data: undatedMistakes, isFetching: updatingUM } = useList("mistake", { filter: { ...mistakeFilter, next_review_at: null }, order_by: "created_at" }, wantMistakes && dueOnly);
  const { data: undatedCards, isFetching: updatingUC } = useList("flashcard", { filter: { ...cardFilter, next_review_at: null }, order_by: "created_at" }, wantCards && dueOnly);
  const { data: subjects = [] } = useList("subject");
  const { data: lessons = [] } = useLessonOutline();
  const { data: scopeLesson } = useRow("lesson", params.lesson);
  const { data: scopeChapter } = useRow("chapter", scopeLesson?.chapter_id);
  const { data: scopeSubject } = useRow("subject", params.subject);
  const reviewMistake = useReview();
  const reviewFlashcard = useReviewFlashcard();
  const updateMistake = useUpdate("mistake");
  const updateFlashcard = useUpdate("flashcard");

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
  /** What the last grade did to its card. */
  const [moved, setMoved] = useState<{ from: Memory; to: Memory; n: number } | null>(null);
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
    if (dueOnly && ((wantMistakes && !undatedMistakes) || (wantCards && !undatedCards))) return;
    // What is cached from the last session may be out of date, and the queue is built only once.
    if (updatingM || updatingC || updatingUM || updatingUC) return;
    const undated = <T,>(items: T[] | undefined) => (dueOnly ? (items ?? []) : []);
    const next: QueueItem[] = [];
    if (wantCards && fetchedCards) for (const item of [...undated(undatedCards), ...fetchedCards]) if (inSelection(item)) next.push({ kind: "flashcard", item });
    if (wantMistakes && fetchedMistakes) for (const item of [...undated(undatedMistakes), ...fetchedMistakes]) if (inSelection(item)) next.push({ kind: "mistake", item });
    baseOrder.current = next.map((q) => q.item.id);
    setQueue(shuffle ? shuffled(next) : next);
  }, [fetchedMistakes, fetchedCards, undatedMistakes, undatedCards, updatingM, updatingC, updatingUM, updatingUC, dueOnly, wantMistakes, wantCards, queue]);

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
        const now = catchUp(q, at, new Map([...mistakes, ...cards].map((c) => [c.id, c])), dueOnly ? today() : null, practice);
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

  /** Missed earlier in this practice, so it is in review again and graded like any other card. */
  const repeat = !!current && !!queue?.slice(0, idx).some((q) => q.item.id === current.item.id);
  const secondGo = practice && repeat;
  // The queue holds a repeat as it was before it was missed.
  const asIs = current && (repeat ? graded(current.item, "again") : current.item);

  const verdict: ReviewGrade | null = useMemo(() => {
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

  const suggested = practice && verdict ? (verdict === "again" || verdict === "hard" ? "again" : "good") : verdict;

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
    setReading(false);
  };

  // Once an answer is picked or checked it counts; an answer that was only opened can be closed again.
  const answered = picked != null || pickedBool != null || clozeChecked;
  const canHide = revealed && !answered;
  // Whether a flashcard has anything to say under the question once its answer is open.
  const cardAnswerOpen = revealed && !!fc && (fc.format === "basic" || !!fc.explanation || (answered && (!interactiveCardCloze || clozeExpected.length > 1)));
  const [typing, setTyping] = useState(false);
  /** The answer was opened from the box, so closing it goes back to writing. */
  const cameFromBox = useRef(false);
  const toggleAnswer = () => {
    if (revealed && !canHide) return;
    if (revealed && cameFromBox.current)
      requestAnimationFrame(() => {
        const box = document.querySelector<HTMLTextAreaElement>("[data-attempt]");
        box?.focus();
        box?.setSelectionRange(box.value.length, box.value.length);
      });
    cameFromBox.current = false;
    setRevealed(!revealed);
    setCovered([]);
    play("flip");
  };

  // In practice a picked answer is already right or wrong, so there is nothing to ask. A sentence that is only
  // partly right still asks: it may have been a typo.
  const settled = practice && revealed && !!suggested && (picked != null || pickedBool != null || (clozeChecked && clozeRatio >= 1));
  const lastEnd = useRef({ settled: false, right: false, again: false });
  // Kept while the row closes, so it doesn't change on its way out.
  if (revealed) lastEnd.current = { settled, right: suggested === "good", again: secondGo };
  const end = lastEnd.current;
  /** Reading the answer holds the next card back. */
  const [reading, setReading] = useState(false);
  const next = useRef(() => {});
  next.current = () => suggested && grade(suggested);
  const movesOn = settled && suggested === "good" && !reading && !addingCard;
  useEffect(() => {
    if (!movesOn) return;
    const t = setTimeout(() => next.current(), NEXT_MS);
    return () => clearTimeout(t);
  }, [movesOn, idx]);

  const grade = (g: ReviewGrade) => {
    if (!current || !asIs || !revealed) return;
    setMoved((l) => ({ from: memoryOf(asIs), to: memoryOf(graded(asIs, g, practice && !secondGo)), n: (l?.n ?? 0) + 1 }));
    if (practice && g !== "again" && !secondGo) {
      // Still known: it counts as a review, and stays mastered however it got there.
      const patch = { review_count: (current.item.review_count ?? 0) + 1, last_reviewed_at: new Date().toISOString() };
      (current.kind === "mistake" ? updateMistake : updateFlashcard).mutate({ id: current.item.id, patch });
    } else if (current.kind === "mistake") reviewMistake.mutate({ id: current.item.id, grade: g });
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
      if (settled) {
        if (!opener && !digit) return;
        e.preventDefault();
        next.current();
        return;
      }
      const g = e.key === "Enter" && suggested ? suggested : (grades.find((x) => x.key === digit)?.g ?? (practice && (digit === "3" || digit === "4") ? "good" : undefined));
      if (!g) return;
      // The next card may focus its blank at once; without this the key is typed into it.
      e.preventDefault();
      grade(g);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const scopeLabel = params.label || scopeLesson?.name || scopeSubject?.name;
  // Each card once, however often it came round.
  const times = new Map<string, number>();
  for (const q of queue ?? []) times.set(q.item.id, (times.get(q.item.id) ?? 0) + 1);
  const practised = times.size;
  const missed = [...times.values()].filter((n) => n > 1).length;
  // A lesson or subject is only known by heart when nothing in it was left out.
  const { data: openMistakes } = useReviewSchedule("mistake");
  const { data: openCards } = useReviewSchedule("flashcard");
  const rest = [...(wantMistakes ? (openMistakes ?? []) : []), ...(wantCards ? (openCards ?? []) : [])];
  const byHeart = practice && !missed && !!scopeLabel && format === "all" && !!openMistakes && !!openCards && !rest.some((r) => (multi ? inSelection(r) : params.lesson ? r.lesson_id === params.lesson : r.subject_id === params.subject));
  const reviewed = Object.values(tally).reduce((a, b) => a + b, 0);
  const restart = (nextSource: SourceFilter, nextFormat: FormatFilter) => {
    setSource(nextSource);
    setFormat(nextFormat);
    setQueue(null);
    setIdx(0);
    setMoved(null);
    celebratedRef.current = false;
    setOldNews(false);
    resetCard();
  };

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Review", route: ["review"] }, { label: practice ? ["Practice", scopeLabel].filter(Boolean).join(" · ") : (scopeLabel ?? (all ? "All open items" : "Due today")) }]}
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
              title={practice ? "Nothing to practise here" : "All caught up"}
              hint={
                practice
                  ? "Practice goes over what you've mastered, and nothing of this kind is mastered yet."
                  : scopeLabel
                  ? `Nothing due in ${scopeLabel} right now.`
                  : "Nothing is due for review today. Spaced review brings each flashcard and mistake back right before you'd forget it."
              }
              action={
                <div className="flex items-center gap-2">
                  {dueOnly && (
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
                {/* Opens once, on the first grade, so the bar doesn't change length with every card. */}
                <span className={cn("overflow-hidden transition-[width,margin] duration-300 ease-out", moved ? "w-[84px]" : "-ms-4 w-0")}>{moved && <MemoryChange key={moved.n} from={moved.from} to={moved.to} />}</span>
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
                  {asIs && <MemoryMark item={asIs} className="me-1" />}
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
                            <AutoTextarea
                              data-attempt
                              value={attempt}
                              onChange={(e) => setAttempt(e.target.value)}
                              onFocus={() => setTyping(true)}
                              onBlur={() => setTyping(false)}
                              onKeyDown={(e) => {
                                // Space and Enter belong to the text, so Shift+Space is the way out of it.
                                if (e.code !== "Space" || !e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.nativeEvent.isComposing) return;
                                e.preventDefault();
                                if (e.repeat || revealed) return;
                                e.currentTarget.blur();
                                toggleAnswer();
                                cameFromBox.current = true;
                              }}
                              placeholder="Write your answer from memory (optional) — then compare with the model answer."
                              className="min-h-[72px] text-base leading-relaxed"
                            />
                          </div>
                        </Collapse>
                      )}
                    </div>

                    <Collapse open={!interactiveMistakeMcq || canHide}><AnswerToggle shown={revealed} last={!revealed} label={m.format === "essay" ? "Show model answer" : "Show answer"} typing={typing} onClick={toggleAnswer} /></Collapse>
                    <Collapse open={revealed}>
                      <div className="space-y-3 border-t border-stroke px-6 py-5" onPointerMove={() => settled && setReading(true)} onPointerLeave={() => setReading(false)}>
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
                      <div className="space-y-3 border-t border-stroke px-6 py-5" onPointerMove={() => settled && setReading(true)} onPointerLeave={() => setReading(false)}>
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
                {end.settled ? (
                  <div className="flex flex-col items-center gap-3 pb-1 pt-5">
                    <div role="status" className={cn("flex items-center gap-2 rounded-2xl px-4 py-2 text-base font-semibold tint-bg tint-text", end.right ? "tint-mint" : "tint-rose")}>
                      <Icon icon={end.right ? CheckCircleIcon : ArrowCounterClockwiseIcon} size={18} weight={end.right ? "fill" : "bold"} />
                      {!end.right ? "You'll see it again before the end, and in your reviews tomorrow" : end.again ? "Got it this time. It's in your reviews tomorrow" : "Still by heart. It stays out of your reviews"}
                    </div>
                    <Button variant="solid" onClick={() => next.current()}>
                      Next
                    </Button>
                    {/* Its place is kept, so nothing moves when it stops for reading. */}
                    <span aria-hidden className="h-[3px] w-12 overflow-hidden rounded-full">
                      {movesOn && <span className="block h-full origin-left rounded-full bg-fg-4 rtl:origin-right" style={{ animation: `next-fill ${NEXT_MS}ms linear both` }} />}
                    </span>
                  </div>
                ) : (
                  <div className={cn("mx-auto mt-5 grid w-full gap-2", practice ? "max-w-[460px] grid-cols-2" : "max-w-[920px] grid-cols-4")}>
                    {grades.map(({ g, label, key, cls }) => (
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
                        <span className="text-xs text-fg-3">{practice ? (g === "again" ? "Back in your reviews" : secondGo ? "Comes back tomorrow" : "Stays mastered") : fmtDays(intervalDays(asIs?.review_count ?? 0, g))}</span>
                        <Kbd className="mt-1">{key}</Kbd>
                      </button>
                    ))}
                  </div>
                )}
                <Collapse open={!!suggested && !end.settled}>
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
              {practice ? (
                <div className="mb-5 grid place-items-center">
                  <MoonRise lit={(practised - missed) / practised} still={oldNews} />
                </div>
              ) : (
                <div
                  style={{ animation: "check-pop 420ms var(--ease-spring)" }}
                  className="mx-auto mb-4 grid size-16 place-items-center rounded-2xl tint-butter tint-bg tint-text"
                >
                  <Icon icon={MedalIcon} size={30} strokeWidth={1.6} />
                </div>
              )}
              <h2 className="font-quote text-[28px] font-semibold">
                {byHeart ? (
                  <>
                    {/* Every unit has its Grammar, so a lesson says which one it is. */}
                    {scopeChapter && (
                      <>
                        <bdi>{scopeChapter.name}</bdi> ·{" "}
                      </>
                    )}
                    <bdi>{scopeLabel}</bdi>, by heart
                  </>
                ) : practice ? (
                  "Practice complete"
                ) : (
                  "Session complete"
                )}
              </h2>
              <p className="mt-1 text-base text-fg-3">{practice ? (missed ? `${practised - missed} of ${practised} right first time. What you missed is back in your reviews, starting tomorrow.` : practised === 1 ? "You still know it." : `All ${practised} right.`) : `You reviewed ${plural(reviewed, "card")}. They'll come back right when you need them.`}</p>
              {(!practice || missed > 0) && (
                <div className={cn("mx-auto mt-6 grid gap-2", practice ? "max-w-[260px] grid-cols-2" : "max-w-[420px] grid-cols-4")}>
                  {grades.map(({ g, label, cls }) => (
                    <div key={g} className={cn("rounded-2xl py-3 tint-bg", cls)}>
                      <div className="font-display text-2xl font-bold tint-text">{!practice ? tally[g] : g === "again" ? missed : practised - missed}</div>
                      <div className="text-xs text-fg-3">{label}</div>
                    </div>
                  ))}
                </div>
              )}
              <BackToStart params={params} />
            </div>
          )}
        </div>
      </div>
      <FlashcardEditor open={addingCard} onClose={() => setAddingCard(false)} lessonId={params.lesson} subjectId={params.subject} />
    </>
  );
}
