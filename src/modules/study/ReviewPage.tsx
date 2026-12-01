import { ArrowRight01Icon, Award01Icon, Brain02Icon, Leaf01Icon, ViewIcon } from "@hugeicons/core-free-icons";
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/app/PageHeader";
import { today } from "@/lib/dates";
import { play } from "@/lib/sound";
import { useList, useReview, useRow } from "@/lib/query";
import { navigate } from "@/lib/store";
import type { Mistake, ReviewGrade } from "@/lib/types";
import { cn, MISTAKE_KINDS, plural } from "@/lib/utils";
import type { PageProps } from "@/modules/types";
import { AutoTextarea, Button, Empty, Icon, Kbd, Progress } from "@/ui/core";
import { Segmented } from "@/ui/overlay";
import { SubjectBadge } from "@/ui/icons";
import { Markdown } from "@/ui/Markdown";
import { ChoiceList, KeyPoints, KIND_TINT, letter, MarksPill } from "./mistakes";

const LADDER = [1, 3, 7, 14, 30, 60];
const stage = (n: number) => LADDER[Math.min(Math.max(n, 0), LADDER.length - 1)];
const interval = (m: Mistake, g: ReviewGrade) => (g === "again" ? 1 : g === "hard" ? Math.min(stage(m.review_count), 3) : g === "good" ? stage(m.review_count) : stage(m.review_count + 1));
const fmtDays = (d: number) => (d === 1 ? "1 day" : d < 30 ? `${d} days` : d < 60 ? "1 month" : "2 months");

const GRADES: { g: ReviewGrade; label: string; key: string; cls: string }[] = [
  { g: "again", label: "Again", key: "1", cls: "tint-rose" },
  { g: "hard", label: "Hard", key: "2", cls: "tint-peach" },
  { g: "good", label: "Good", key: "3", cls: "tint-sky" },
  { g: "easy", label: "Easy", key: "4", cls: "tint-mint" },
];

type FormatFilter = "all" | "mcq" | "essay";

export default function ReviewPage({ params }: PageProps) {
  const [all, setAll] = useState(false);
  const [format, setFormat] = useState<FormatFilter>("all");
  const scope = params.lesson ? { lesson_id: params.lesson } : params.subject ? { subject_id: params.subject } : {};
  const filter = { ...scope, status: { ne: "mastered" }, ...(format !== "all" ? { format } : {}), ...(all || params.lesson ? {} : { next_review_at: { lte: today() } }) };
  const { data: fetched, isLoading } = useList("mistake", { filter, order_by: "next_review_at, created_at" });
  const { data: subjects = [] } = useList("subject");
  const { data: lessons = [] } = useList("lesson");
  const { data: scopeLesson } = useRow("lesson", params.lesson);
  const { data: scopeSubject } = useRow("subject", params.subject);
  const review = useReview();

  // Freeze the queue when the session starts so graded cards don't reshuffle it.
  const [queue, setQueue] = useState<Mistake[] | null>(null);
  const [idx, setIdx] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const [attempt, setAttempt] = useState("");
  const [covered, setCovered] = useState<boolean[]>([]);
  const [tally, setTally] = useState<Record<ReviewGrade, number>>({ again: 0, hard: 0, good: 0, easy: 0 });
  useEffect(() => {
    if (fetched && queue === null) setQueue(fetched);
  }, [fetched, queue]);

  const m = queue?.[idx];
  const subject = subjects.find((s) => s.id === m?.subject_id);
  const lesson = lessons.find((l) => l.id === m?.lesson_id);
  const done = queue && idx >= queue.length;
  const interactiveMcq = !!m && m.format === "mcq" && m.correct_choice != null && m.choices.length > 0;

  const suggested: ReviewGrade | null = useMemo(() => {
    if (!m || !revealed) return null;
    if (interactiveMcq && picked != null) return picked === m.correct_choice ? "good" : "again";
    if (m.format === "essay" && m.key_points.length) {
      const r = covered.filter(Boolean).length / m.key_points.length;
      return r === 1 ? "easy" : r >= 0.75 ? "good" : r >= 0.4 ? "hard" : "again";
    }
    return null;
  }, [m, revealed, picked, covered, interactiveMcq]);

  const resetCard = () => {
    setRevealed(false);
    setPicked(null);
    setAttempt("");
    setCovered([]);
  };

  const grade = (g: ReviewGrade) => {
    if (!m || !revealed) return;
    review.mutate({ id: m.id, grade: g });
    play("grade");
    setTally((t) => ({ ...t, [g]: t[g] + 1 }));
    if (g === "again" && queue) setQueue([...queue, m]);
    resetCard();
    setIdx((i) => i + 1);
  };

  const pick = (i: number) => {
    if (revealed) return;
    setPicked(i);
    setRevealed(true);
    play(i === m?.correct_choice ? "tick" : "error");
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, [contenteditable='true']") || !m) return;
      if (!revealed) {
        if (interactiveMcq && /^[a-h]$/i.test(e.key)) {
          const i = e.key.toUpperCase().charCodeAt(0) - 65;
          if (i < m.choices.length) pick(i);
        } else if (e.code === "Space" || e.key === "Enter") {
          e.preventDefault();
          setRevealed(true);
        }
        return;
      }
      if (e.key === "Enter" && suggested) return grade(suggested);
      const hit = GRADES.find((x) => x.key === e.key);
      if (hit) grade(hit.g);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const scopeLabel = scopeLesson?.name ?? scopeSubject?.name;
  const reviewed = Object.values(tally).reduce((a, b) => a + b, 0);
  const restart = (f: FormatFilter) => {
    setFormat(f);
    setQueue(null);
    setIdx(0);
    resetCard();
  };

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Review", route: scopeLabel ? ["review"] : undefined }, ...(scopeLabel ? [{ label: scopeLabel }] : [])]}
        actions={
          <Segmented<FormatFilter>
            size="sm"
            value={format}
            onChange={restart}
            options={[
              { value: "all", label: "All" },
              { value: "mcq", label: "MCQ" },
              { value: "essay", label: "Essay" },
            ]}
          />
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex min-h-full w-full flex-col px-10 pb-16 pt-6">
          {!isLoading && queue && queue.length === 0 && (
            <Empty
              className="my-auto"
              icon={Leaf01Icon}
              tint="mint"
              title="All caught up"
              hint={scopeLabel ? `No open mistakes in ${scopeLabel}.` : "Nothing is due for review today. Spaced review brings each question back right before you'd forget it."}
              action={
                !params.lesson && (
                  <Button variant="outline" icon={Brain02Icon} onClick={() => (setAll(true), setQueue(null), setIdx(0))}>
                    Review all open mistakes anyway
                  </Button>
                )
              }
            />
          )}

          {queue && queue.length > 0 && !done && m && (
            <>
              <div className="mb-6 flex items-center gap-4">
                <Progress value={(idx / queue.length) * 100} className="flex-1" />
                <span className="text-sm tabular text-fg-3">
                  {idx + 1} / {queue.length}
                </span>
              </div>
              <article key={`${m.id}-${idx}`} className="anim-rise rounded-2xl bg-surface shadow-card">
                <div className="flex items-center gap-2 px-6 pt-5 text-sm text-fg-3">
                  {subject && <SubjectBadge icon={subject.icon} color={subject.color} size={24} />}
                  <span className="truncate" dir="auto">
                    {[subject?.name, lesson?.name].filter(Boolean).join(" · ")}
                  </span>
                  <span className="flex-1" />
                  <span className="rounded-full bg-hover px-2 py-0.5 text-xs font-semibold text-fg-2">{m.format === "mcq" ? "MCQ" : "Essay"}</span>
                  <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold tint-bg tint-text", `tint-${KIND_TINT[m.kind]}`)}>{MISTAKE_KINDS[m.kind]}</span>
                </div>
                <div className="px-6 pb-6 pt-4">
                  {m.title && (
                    <div className="mb-2 font-display text-[22px] font-bold" dir="auto">
                      {m.title}
                    </div>
                  )}
                  <Markdown source={m.question} compact={false} />
                  {m.format === "mcq" && m.choices.length > 0 && (
                    <div className="mt-5">
                      <ChoiceList choices={m.choices} correct={m.correct_choice} mine={interactiveMcq ? picked : m.my_choice} revealed={revealed} onPick={interactiveMcq ? pick : undefined} size="lg" wide />
                      {!revealed && interactiveMcq && <div className="mt-3 text-xs text-fg-4">Pick an answer — click or press {m.choices.map((_, i) => letter(i)).join(" / ")}</div>}
                    </div>
                  )}
                  {m.format === "essay" && !revealed && (
                    <div className="mt-5 rounded-xl bg-surface-2 px-4 py-3 shadow-[inset_0_0_0_1px_var(--color-stroke)] focus-within:bg-surface focus-within:shadow-[inset_0_0_0_1px_var(--color-accent),0_0_0_3px_var(--color-accent-soft)]">
                      <AutoTextarea value={attempt} onChange={(e) => setAttempt(e.target.value)} placeholder="Write your answer from memory (optional) — then compare with the model answer." className="min-h-[72px] text-base leading-relaxed" />
                    </div>
                  )}
                </div>

                {revealed ? (
                  <div className="anim-fade space-y-3 border-t border-stroke px-6 py-5">
                    {interactiveMcq && picked != null && (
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
                            <div className="selectable mt-0.5 whitespace-pre-wrap text-base" dir="auto">
                              {attempt}
                            </div>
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
                ) : (
                  !interactiveMcq && (
                    <button onClick={() => setRevealed(true)} className="flex h-14 w-full items-center justify-center gap-2 rounded-b-2xl border-t border-stroke text-base font-medium text-fg-2 transition-colors hover:bg-hover hover:text-fg">
                      <Icon icon={ViewIcon} size={16} /> {m.format === "essay" ? "Show model answer" : "Show answer"} <Kbd className="ml-1">Space</Kbd>
                    </button>
                  )
                )}
              </article>
              {revealed && (
                <>
                  <div className="anim-rise mx-auto mt-5 grid w-full max-w-[920px] grid-cols-4 gap-2">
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
                        <span className="text-xs text-fg-3">{fmtDays(interval(m, g))}</span>
                        <Kbd className="mt-1">{key}</Kbd>
                      </button>
                    ))}
                  </div>
                  {suggested && <div className="mt-2 text-center text-xs text-fg-4">Enter accepts the suggestion</div>}
                </>
              )}
              <button onClick={() => m.lesson_id && navigate("lesson", { id: m.lesson_id, tab: "mistakes", focus: m.id })} className="mx-auto mt-6 flex items-center gap-1 text-xs text-fg-4 hover:text-fg-2">
                Open in lesson <Icon icon={ArrowRight01Icon} size={12} />
              </button>
            </>
          )}

          {done && queue!.length > 0 && (
            <div className="anim-rise my-auto text-center">
              <div className="mx-auto mb-4 grid size-16 place-items-center rounded-2xl tint-butter tint-bg tint-text">
                <Icon icon={Award01Icon} size={30} strokeWidth={1.6} />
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
              <Button className="mt-8" variant="solid" onClick={() => navigate("home")}>
                Back home
              </Button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
