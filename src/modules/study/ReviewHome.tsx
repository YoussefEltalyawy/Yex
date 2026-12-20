import { BrainIcon, CardsIcon, CaretDownIcon, LeafIcon, PlayIcon, PlusIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { PageHeader } from "@/app/PageHeader";
import { today } from "@/lib/dates";
import { useList } from "@/lib/query";
import { navigate } from "@/lib/store";
import type { Flashcard, Lesson, Mistake, Subject } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Button, Card, Empty, Icon } from "@/ui/core";
import { SubjectBadge } from "@/ui/icons";
import { FlashcardEditor } from "./flashcards";

type Tally = { cardsDue: number; cards: number; mistakesDue: number; mistakes: number };
const empty = (): Tally => ({ cardsDue: 0, cards: 0, mistakesDue: 0, mistakes: 0 });
const isDue = (d: string | null | undefined, td: string) => !d || d.slice(0, 10) <= td;

type Start = { source?: "flashcards" | "mistakes"; subject?: string; lesson?: string; all?: boolean };
const start = ({ source, subject, lesson, all }: Start) =>
  navigate("review", {
    start: "1",
    ...(source ? { source } : {}),
    ...(subject ? { subject } : {}),
    ...(lesson ? { lesson } : {}),
    ...(all ? { all: "1" } : {}),
  });

function Counts({ t, className }: { t: Tally; className?: string }) {
  return (
    <span className={cn("flex items-center gap-3 text-xs tabular text-fg-3", className)}>
      <span className="flex items-center gap-1" title="Flashcards due / open">
        <Icon icon={CardsIcon} size={13} />
        <b className={cn("font-semibold", t.cardsDue ? "text-fg" : "text-fg-4")}>{t.cardsDue}</b>/{t.cards}
      </span>
      <span className="flex items-center gap-1" title="Mistakes due / open">
        <Icon icon={WarningCircleIcon} size={13} />
        <b className={cn("font-semibold", t.mistakesDue ? "text-fg" : "text-fg-4")}>{t.mistakesDue}</b>/{t.mistakes}
      </span>
    </span>
  );
}

/** Pick-what-to-study hub: totals, then decks per subject and lesson. */
export function ReviewHome() {
  const td = today();
  const open = { filter: { status: { ne: "mastered" } } };
  const { data: cards = [], isLoading: lc } = useList("flashcard", open);
  const { data: mistakes = [], isLoading: lm } = useList("mistake", open);
  const { data: subjects = [] } = useList("subject");
  const { data: lessons = [] } = useList("lesson");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const { total, bySubject, byLesson, general } = useMemo(() => {
    const total = empty();
    const bySubject = new Map<string, Tally>();
    const byLesson = new Map<string, Tally>();
    const general = empty();
    const add = (item: Flashcard | Mistake, kind: "cards" | "mistakes") => {
      const due = isDue(item.next_review_at, td);
      const targets = [total, item.subject_id ? bySubject.get(item.subject_id) ?? bySubject.set(item.subject_id, empty()).get(item.subject_id)! : general];
      if (item.lesson_id) targets.push(byLesson.get(item.lesson_id) ?? byLesson.set(item.lesson_id, empty()).get(item.lesson_id)!);
      for (const t of targets) {
        t[kind] += 1;
        if (due) t[kind === "cards" ? "cardsDue" : "mistakesDue"] += 1;
      }
    };
    cards.forEach((c) => add(c, "cards"));
    mistakes.forEach((m) => add(m, "mistakes"));
    return { total, bySubject, byLesson, general };
  }, [cards, mistakes, td]);

  const dueTotal = total.cardsDue + total.mistakesDue;
  const subjectRows = subjects.filter((s: Subject) => bySubject.has(s.id));
  const lessonsOf = (sid: string) =>
    lessons.filter((l: Lesson) => l.subject_id === sid && byLesson.has(l.id)).sort((a, b) => a.position - b.position);
  const loading = lc || lm;

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Review" }]}
        actions={
          <Button size="sm" variant="ghost" icon={PlusIcon} onClick={() => setAdding(true)}>
            New card
          </Button>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[920px] space-y-6 px-8 pb-20 pt-2">
          {/* Today */}
          <Card className="anim-rise flex flex-wrap items-center gap-5 p-6">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold uppercase tracking-[0.08em] text-fg-3">Due today</div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="font-display text-[40px] font-semibold leading-none tabular">{loading ? "–" : dueTotal}</span>
                <span className="text-sm text-fg-3">
                  {total.cardsDue} flashcards · {total.mistakesDue} mistakes
                </span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" icon={CardsIcon} disabled={!total.cardsDue} onClick={() => start({ source: "flashcards" })}>
                Flashcards
              </Button>
              <Button variant="outline" icon={WarningCircleIcon} disabled={!total.mistakesDue} onClick={() => start({ source: "mistakes" })}>
                Mistakes
              </Button>
              <Button variant="solid" icon={PlayIcon} disabled={!dueTotal} onClick={() => start({})}>
                Review all due
              </Button>
            </div>
          </Card>

          {/* Decks */}
          <section>
            <div className="mb-2.5 flex items-center justify-between px-1">
              <h2 className="text-[15px] font-semibold tracking-[-0.01em]">Decks</h2>
              <span className="text-xs text-fg-4">due / open</span>
            </div>

            {!loading && subjectRows.length === 0 && general.cards + general.mistakes === 0 ? (
              <Card>
                <Empty
                  icon={LeafIcon}
                  tint="mint"
                  title="No review material yet"
                  hint="Log mistakes from a lesson, or create flashcards — they'll be grouped here by subject and lesson."
                  action={
                    <Button variant="solid" icon={PlusIcon} onClick={() => setAdding(true)}>
                      Add flashcard
                    </Button>
                  }
                />
              </Card>
            ) : (
              <Card className="divide-y divide-stroke p-1.5">
                {subjectRows.map((s: Subject) => {
                  const t = bySubject.get(s.id)!;
                  const due = t.cardsDue + t.mistakesDue;
                  const isOpen = expanded === s.id;
                  const ls = lessonsOf(s.id);
                  return (
                    <div key={s.id} className="py-0.5">
                      <div className="group flex items-center gap-3 rounded-xl px-2.5 py-2.5 hover:bg-hover">
                        <button
                          onClick={() => setExpanded(isOpen ? null : s.id)}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left"
                          aria-expanded={isOpen}
                        >
                          <Icon icon={CaretDownIcon} size={13} className={cn("shrink-0 text-fg-4 transition-transform", !isOpen && "-rotate-90")} />
                          <SubjectBadge icon={s.icon} color={s.color} size={30} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-base font-semibold" dir="auto">
                              {s.name}
                            </span>
                            <Counts t={t} className="mt-0.5" />
                          </span>
                        </button>
                        <Button size="sm" variant="ghost" className="opacity-0 group-hover:opacity-100" onClick={() => start({ subject: s.id, all: true })}>
                          Study all
                        </Button>
                        <Button size="sm" variant={due ? "solid" : "outline"} disabled={!due} onClick={() => start({ subject: s.id })}>
                          {due ? `Review ${due}` : "Done"}
                        </Button>
                      </div>
                      {isOpen && (
                        <div className="anim-rise mb-1.5 ml-[52px] mr-1 space-y-0.5">
                          {ls.length === 0 && <div className="px-2.5 py-2 text-xs text-fg-4">Items here aren't linked to a lesson.</div>}
                          {ls.map((l) => {
                            const lt = byLesson.get(l.id)!;
                            const ldue = lt.cardsDue + lt.mistakesDue;
                            return (
                              <div key={l.id} className="group/l flex items-center gap-3 rounded-lg px-2.5 py-1.5 hover:bg-hover">
                                <button onClick={() => navigate("lesson", { id: l.id })} className="min-w-0 flex-1 truncate text-left text-sm font-medium hover:underline" dir="auto">
                                  {l.name}
                                </button>
                                <Counts t={lt} />
                                {lt.cards > 0 && (
                                  <Button size="xs" variant="ghost" icon={CardsIcon} className="opacity-0 group-hover/l:opacity-100" onClick={() => start({ lesson: l.id, source: "flashcards" })}>
                                    Cards
                                  </Button>
                                )}
                                <Button size="xs" variant={ldue ? "subtle" : "ghost"} icon={BrainIcon} onClick={() => start({ lesson: l.id })}>
                                  {ldue ? `Review ${ldue}` : "Practice"}
                                </Button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
                {general.cards + general.mistakes > 0 && (
                  <div className="flex items-center gap-3 rounded-xl px-2.5 py-2.5 pl-[34px] hover:bg-hover">
                    <span className="grid size-[30px] place-items-center rounded-[9px] bg-hover text-fg-3">
                      <Icon icon={CardsIcon} size={17} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-base font-semibold">General</span>
                      <Counts t={general} className="mt-0.5" />
                    </span>
                    <span className="text-xs text-fg-4">Included in “Review all due”</span>
                  </div>
                )}
              </Card>
            )}
          </section>
        </div>
      </div>
      <FlashcardEditor open={adding} onClose={() => setAdding(false)} />
    </>
  );
}
