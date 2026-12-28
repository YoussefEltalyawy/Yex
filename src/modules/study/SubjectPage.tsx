import { BrainIcon, CaretRightIcon, DotsThreeIcon, MoonStarsIcon, NoteIcon, PencilSimpleIcon, PlusIcon, StackIcon, TrashIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { PageHeader } from "@/app/PageHeader";
import { countdown, today } from "@/lib/dates";
import { type Scheduled, useCreate, useList, useMastered, useRemove, useReviewSchedule, useRow, useUpdate } from "@/lib/query";
import { navigate, useApp } from "@/lib/store";
import type { Chapter, Lesson, Mistake, Progress as P } from "@/lib/types";
import { cn, EXAM_KINDS, groupBy, pct, plural } from "@/lib/utils";
import type { PageProps } from "@/modules/types";
import { BareInput, Button, Card, Empty, Icon, IconButton, Progress } from "@/ui/core";
import { Menu, Select, usePopover } from "@/ui/overlay";
import { PROGRESS_OPTIONS } from "./LessonPage";
import { goToMistake, KIND_TINT } from "./mistakes";
import { countDeck, type DeckCounts, nextStep, type Step, type StepKind, STEPS } from "./nextStep";
import { StudyButtons } from "./StudyButtons";
import { SubjectDialog } from "./SubjectDialog";
import { SubjectBadge, subjectIcon } from "@/ui/icons";
import { InlineMarkdown, previewLine } from "@/ui/Markdown";

const NEXT_STATUS: Record<P, P> = { not_started: "in_progress", in_progress: "done", done: "revised", revised: "revised" };
const STATUS_DOT: Record<P, string> = {
  not_started: "shadow-[inset_0_0_0_1.5px_var(--color-fg-4)]",
  in_progress: "bg-[conic-gradient(var(--butter-fg)_0_50%,transparent_50%)] shadow-[inset_0_0_0_1.5px_var(--butter-fg)]",
  done: "bg-[var(--mint-fg)]",
  revised: "bg-[var(--sky-fg)]",
};

function LessonRow({ lesson, mistakes }: { lesson: Lesson; mistakes: Mistake[] }) {
  const update = useUpdate("lesson");
  const open = mistakes.filter((m) => m.status !== "mastered").length;
  return (
    <div className="group flex h-10 items-center gap-3 rounded-lg px-3 transition-colors hover:bg-hover">
      <button
        title={`${PROGRESS_OPTIONS.find((o) => o.value === lesson.status)?.label} — click to advance`}
        onClick={() => update.mutate({ id: lesson.id, patch: { status: NEXT_STATUS[lesson.status] } })}
        className={cn("size-3.5 shrink-0 rounded-full transition-transform hover:scale-125", STATUS_DOT[lesson.status])}
      />
      <button onClick={() => navigate("lesson", { id: lesson.id })} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <span className="truncate text-base" dir="auto">
          {lesson.name}
        </span>
        {lesson.notes && <Icon icon={NoteIcon} size={13} className="shrink-0 text-fg-4" />}
        <span className="flex-1" />
        {mistakes.length > 0 && (
          <span
            onClick={(e) => {
              e.stopPropagation();
              navigate("lesson", { id: lesson.id, tab: "mistakes" });
            }}
            className={cn("flex h-5 items-center gap-1 rounded-md px-1.5 text-xs font-medium tabular", open ? "bg-[color-mix(in_srgb,var(--rose)_12%,transparent)] text-[var(--rose-fg)]" : "text-fg-4")}
          >
            <Icon icon={WarningCircleIcon} size={11} />
            {open || mistakes.length}
          </span>
        )}
        <Icon icon={CaretRightIcon} size={14} className="text-fg-4 opacity-0 transition-opacity group-hover:opacity-100" />
      </button>
    </div>
  );
}

const STEP_ICON: Record<StepKind, typeof BrainIcon> = { review: BrainIcon, all: StackIcon, practice: MoonStarsIcon };

function ChapterCard({ chapter, lessons, mistakes, counts, highlight }: { chapter: Chapter; lessons: Lesson[]; mistakes: Record<string, Mistake[]>; counts: DeckCounts; highlight: boolean }) {
  const update = useUpdate("chapter");
  const remove = useRemove("chapter", "Chapter");
  const createLesson = useCreate("lesson");
  const menu = usePopover();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(chapter.name);
  const [newLesson, setNewLesson] = useState("");
  const [adding, setAdding] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const done = lessons.filter((l) => l.status === "done" || l.status === "revised").length;

  useEffect(() => {
    if (highlight) ref.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [highlight]);

  const step = nextStep(counts);
  const study = ({ params }: Step) => {
    // The page remembers the chapter, so finishing the review comes back to it and not to the top.
    useApp.getState().navigate("subject", { id: chapter.subject_id, chapter: chapter.id }, { replace: true });
    navigate("review", { start: "1", chapters: chapter.id, label: chapter.name, ...params });
  };
  const steps = [counts.due && STEPS.review(counts), counts.open && STEPS.all(counts), counts.mastered && STEPS.practice(counts)].filter((s) => !!s);

  const addLesson = async () => {
    if (!newLesson.trim()) return setAdding(false);
    await createLesson.mutateAsync({ chapter_id: chapter.id, name: newLesson.trim(), position: (lessons.at(-1)?.position ?? -1) + 1 });
    setNewLesson("");
  };

  return (
    <div ref={ref} className="scroll-mt-4">
      <Card className={cn("anim-rise overflow-hidden transition-shadow", highlight && "ring-2 ring-accent/30")}>
        <div className="group flex items-center gap-3 px-4 pb-2 pt-3.5">
          <div className="min-w-0 flex-1">
            {renaming ? (
              <BareInput
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => {
                  setRenaming(false);
                  if (name.trim() && name !== chapter.name) update.mutate({ id: chapter.id, patch: { name: name.trim() } });
                }}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                className="text-md font-semibold"
              />
            ) : (
              <h3 className="truncate text-md font-semibold" dir="auto" onDoubleClick={() => setRenaming(true)}>
                {chapter.name}
              </h3>
            )}
            <div className="mt-0.5 text-xs text-fg-3">
              {lessons.length ? `${done} of ${plural(lessons.length, "lesson")} done` : "No lessons yet"}
            </div>
          </div>
          {step && (
            <Button key={step.kind} size="sm" variant="ghost" icon={STEP_ICON[step.kind]} title={step.title} className="anim-fade tabular" onClick={() => study(step)}>
              {step.label}
            </Button>
          )}
          <Select value={chapter.status} options={PROGRESS_OPTIONS} onChange={(status) => update.mutate({ id: chapter.id, patch: { status } })} align="end" />
          <IconButton ref={menu.ref} icon={DotsThreeIcon} label="Chapter options" size="sm" onClick={menu.toggle} />
          <Menu
            open={menu.open}
            onClose={menu.close}
            anchor={menu.ref}
            align="end"
            items={[
              ...steps.map((s) => ({ label: s.label, icon: STEP_ICON[s.kind], onSelect: () => study(s) })),
              ...(steps.length ? [{ separator: true, label: "" }] : []),
              { label: "Rename", icon: PencilSimpleIcon, onSelect: () => setRenaming(true) },
              { label: "Add lesson", icon: PlusIcon, onSelect: () => setAdding(true) },
              { separator: true, label: "" },
              { label: "Delete chapter", icon: TrashIcon, danger: true, onSelect: () => remove.mutate(chapter.id) },
            ]}
          />
        </div>
        {lessons.length > 0 && <Progress value={(done / lessons.length) * 100} className="mx-4 mb-2 h-1" />}
        <div className="px-1.5 pb-1.5">
          {lessons.map((l) => (
            <LessonRow key={l.id} lesson={l} mistakes={mistakes[l.id] ?? []} />
          ))}
          {adding ? (
            <div className="flex h-10 items-center gap-3 px-3">
              <span className="size-3.5 shrink-0 rounded-full shadow-[inset_0_0_0_1.5px_var(--color-fg-4)]" />
              <BareInput
                autoFocus
                placeholder="Lesson name — Enter to add, Esc to stop"
                value={newLesson}
                onChange={(e) => setNewLesson(e.target.value)}
                onBlur={() => !newLesson && setAdding(false)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") addLesson();
                  if (e.key === "Escape") setAdding(false);
                }}
                className="text-base"
              />
            </div>
          ) : (
            <button onClick={() => setAdding(true)} className="flex h-9 w-full items-center gap-3 rounded-lg px-3 text-sm text-fg-3 transition-colors hover:bg-hover hover:text-fg-2">
              <Icon icon={PlusIcon} size={14} />
              Add lesson
            </button>
          )}
        </div>
      </Card>
    </div>
  );
}

export default function SubjectPage({ params }: PageProps) {
  const { data: subject, isLoading } = useRow("subject", params.id);
  const { data: chapters = [] } = useList("chapter", { filter: { subject_id: params.id } });
  const { data: lessons = [] } = useList("lesson", { filter: { subject_id: params.id } });
  const { data: mistakes = [] } = useList("mistake", { filter: { subject_id: params.id } });
  const { data: openCards = [] } = useReviewSchedule("flashcard");
  const { data: masteredCards = [] } = useMastered("flashcard");
  const { data: exams = [] } = useList("exam", { filter: { subject_id: params.id }, order_by: "date" });
  const createChapter = useCreate("chapter");
  const [editing, setEditing] = useState(false);
  const [newChapter, setNewChapter] = useState("");

  const lessonsBy = useMemo(() => groupBy(lessons, (l) => l.chapter_id), [lessons]);
  const mistakesBy = useMemo(() => groupBy(mistakes.filter((m) => m.lesson_id), (m) => m.lesson_id!), [mistakes]);

  if (!subject) return <PageHeader crumbs={[{ label: isLoading ? "" : "Subject not found" }]} />;

  const done = lessons.filter((l) => l.status === "done" || l.status === "revised").length;
  const openMistakes = mistakes.filter((m) => m.status !== "mastered");
  const mistakeCounts = countDeck(mistakes, today());
  const cards = (list: Scheduled[], status: string) => list.filter((c) => c.subject_id === subject.id).map((c) => ({ ...c, status }));
  const deck = [...mistakes, ...cards(openCards, "learning"), ...cards(masteredCards, "mastered")];
  const deckBy = groupBy(deck.filter((i) => i.chapter_id), (i) => i.chapter_id!);
  const counts = countDeck(deck, today());
  const upcoming = exams.filter((e) => e.status === "upcoming" && e.date >= today());
  const past = exams.filter((e) => e.status === "done" && e.score != null).slice(-5).reverse();
  const avg = past.length ? Math.round(past.reduce((a, e) => a + (pct(e.score, e.max_score) ?? 0), 0) / past.length) : null;

  const addChapter = async () => {
    if (!newChapter.trim()) return;
    await createChapter.mutateAsync({ subject_id: subject.id, name: newChapter.trim(), position: (chapters.at(-1)?.position ?? -1) + 1 });
    setNewChapter("");
  };

  return (
    <div className={cn("relative flex min-h-0 flex-1 flex-col", `tint-${subject.color}`)}>
      <div className="tint-cover pointer-events-none absolute inset-x-0 top-0 h-[260px]" />
      <PageHeader
        transparent
        crumbs={[{ label: subject.name, lead: <SubjectBadge icon={subject.icon} color={subject.color} size={18} /> }]}
        actions={
          <>
            <StudyButtons counts={counts} scope={{ subject: subject.id }} />
            <IconButton icon={PencilSimpleIcon} label="Edit subject" onClick={() => setEditing(true)} />
          </>
        }
      />
      <div className="relative min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[1080px] px-8 pb-24 pt-6">
          <section className="anim-rise mb-8 flex items-center gap-5">
            <button onClick={() => setEditing(true)} className={cn("grid size-[72px] shrink-0 place-items-center rounded-2xl text-[36px] tint-bg transition-transform hover:scale-105", `tint-${subject.color}`)}>
              <Icon icon={subjectIcon(subject.icon)} size={36} strokeWidth={1.6} />
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="font-quote text-[32px] font-bold leading-tight tracking-[-0.02em]" dir="auto">
                {subject.name}
              </h1>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-base text-fg-3">
                <span>{plural(chapters.length, "chapter")}</span>
                <span>
                  {done}/{plural(lessons.length, "lesson")} done
                </span>
                <span>{plural(openMistakes.length, "open mistake")}</span>
                {avg != null && <span>Avg. score {avg}%</span>}
              </div>
            </div>
            <div className={cn("w-[180px]", `tint-${subject.color}`)}>
              <div className="mb-1.5 flex justify-between text-xs font-medium">
                <span className="text-fg-3">Progress</span>
                <span className="tint-text">{lessons.length ? Math.round((done / lessons.length) * 100) : 0}%</span>
              </div>
              <Progress value={lessons.length ? (done / lessons.length) * 100 : 0} tint={subject.color} className="h-2" />
            </div>
          </section>

          <div className="grid grid-cols-12 gap-6">
            <div className="col-span-12 space-y-4 lg:col-span-8">
              {chapters.map((c) => (
                <ChapterCard key={c.id} chapter={c} lessons={lessonsBy[c.id] ?? []} mistakes={mistakesBy} counts={countDeck(deckBy[c.id] ?? [], today())} highlight={params.chapter === c.id} />
              ))}
              {chapters.length === 0 && <Empty icon={subjectIcon(subject.icon)} tint={subject.color} title="Start with your first chapter" hint="Add the chapters from your syllabus, then the lessons inside each. Every lesson gets a notes page and a mistakes log." />}
              <div className="flex h-11 items-center gap-3 rounded-xl px-4 shadow-[inset_0_0_0_1px_var(--color-stroke)] transition-colors focus-within:bg-surface focus-within:shadow-[inset_0_0_0_1px_var(--color-stroke-strong)]">
                <Icon icon={PlusIcon} size={16} className="text-fg-3" />
                <BareInput placeholder="New chapter…" value={newChapter} onChange={(e) => setNewChapter(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addChapter()} className="text-base" />
              </div>
            </div>

            <aside className="col-span-12 space-y-4 lg:col-span-4">
              <Card className="anim-rise p-1.5" style={{ animationDelay: "60ms" }}>
                <div className="flex h-9 items-center px-2.5 text-sm font-semibold">Upcoming</div>
                {upcoming.slice(0, 4).map((e) => (
                  <button key={e.id} onClick={() => navigate("exams", { exam: e.id })} className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-hover">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-base">{e.title}</div>
                      <div className="text-xs text-fg-3">{EXAM_KINDS[e.kind]}{e.scope && ` · ${e.scope}`}</div>
                    </div>
                    <span className="shrink-0 text-xs font-medium text-fg-2">{countdown(e.date)}</span>
                  </button>
                ))}
                {upcoming.length === 0 && <div className="px-2.5 pb-3 text-sm text-fg-3">No upcoming quizzes or trials.</div>}
                {past.length > 0 && (
                  <>
                    <div className="mx-2.5 my-1 h-px bg-stroke" />
                    <div className="flex h-8 items-center px-2.5 text-xs font-medium text-fg-3">Recent scores</div>
                    <div className="flex flex-wrap gap-1.5 px-2.5 pb-2.5">
                      {past.map((e) => {
                        const p = pct(e.score, e.max_score) ?? 0;
                        return (
                          <span key={e.id} title={e.title} className={cn("rounded-md px-1.5 py-0.5 text-xs font-medium tabular tint-bg tint-text", p >= 85 ? "tint-mint" : p >= 65 ? "tint-butter" : "tint-rose")}>
                            {p}%
                          </span>
                        );
                      })}
                    </div>
                  </>
                )}
              </Card>
              <Card className="anim-rise p-1.5" style={{ animationDelay: "90ms" }}>
                <div className="flex h-9 items-center justify-between px-2.5 text-sm font-semibold">
                  Recent mistakes
                  <span className="flex items-center gap-1">
                    <StudyButtons size="xs" counts={mistakeCounts} scope={{ subject: subject.id, source: "mistakes" }} />
                  </span>
                </div>
                {mistakes.slice(0, 5).map((m) => (
                  <button key={m.id} onClick={() => goToMistake(m)} className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-hover">
                    <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full tint-solid", `tint-${KIND_TINT[m.kind]}`)} />
                    <span className="line-clamp-2 text-sm text-fg-2" dir="auto">
                      <InlineMarkdown source={m.title || previewLine(m.question)} />
                    </span>
                  </button>
                ))}
                {mistakes.length === 0 && <div className="px-2.5 pb-3 text-sm text-fg-3">Nothing logged yet.</div>}
              </Card>
            </aside>
          </div>
        </div>
      </div>
      <SubjectDialog open={editing} onClose={() => setEditing(false)} subject={subject} />
    </div>
  );
}
