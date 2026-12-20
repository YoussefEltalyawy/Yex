import {
  BookmarkSimpleIcon,
  BrainIcon,
  CardsIcon,
  CaretRightIcon,
  CheckIcon,
  DotsThreeIcon,
  LeafIcon,
  MinusIcon,
  PencilSimpleIcon,
  PlayIcon,
  PlusIcon,
  StackIcon,
  TrashIcon,
  WarningCircleIcon,
  XIcon,
} from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { PageHeader } from "@/app/PageHeader";
import { addDays, toDateStr, today } from "@/lib/dates";
import { useList, useSetting } from "@/lib/query";
import { navigate } from "@/lib/store";
import { toast } from "@/lib/toast";
import type { Chapter, Flashcard, Lesson, Mistake, Subject } from "@/lib/types";
import { cn, plural } from "@/lib/utils";
import { Button, Card, Empty, Icon, IconButton, Input } from "@/ui/core";
import { SubjectBadge } from "@/ui/icons";
import { Dialog, Menu, Segmented, usePopover } from "@/ui/overlay";
import { FlashcardEditor } from "./flashcards";

/* ---------------- Model ---------------- */

type Tally = { cardsDue: number; cards: number; mistakesDue: number; mistakes: number };
const empty = (): Tally => ({ cardsDue: 0, cards: 0, mistakesDue: 0, mistakes: 0 });
const isDue = (d: string | null | undefined, td: string) => !d || d.slice(0, 10) <= td;
const due = (t?: Tally) => (t ? t.cardsDue + t.mistakesDue : 0);
const open = (t?: Tally) => (t ? t.cards + t.mistakes : 0);

type Source = "all" | "flashcards" | "mistakes";
/** Saved deck group. Synced via settings (`review.presets`) so it follows you to other devices. */
export interface ReviewPreset {
  id: string;
  name: string;
  lessons: string[];
  chapters: string[];
  source?: Source;
}

type StartOpts = { source?: Source; subject?: string; lesson?: string; lessons?: string[]; chapters?: string[]; all?: boolean; label?: string };
const start = ({ source, subject, lesson, lessons, chapters, all, label }: StartOpts) =>
  navigate("review", {
    start: "1",
    ...(source && source !== "all" ? { source } : {}),
    ...(subject ? { subject } : {}),
    ...(lesson ? { lesson } : {}),
    ...(lessons?.length ? { lessons: lessons.join(",") } : {}),
    ...(chapters?.length ? { chapters: chapters.join(",") } : {}),
    ...(all ? { all: "1" } : {}),
    ...(label ? { label } : {}),
  });

/* ---------------- Small parts ---------------- */

/** Tri-state checkbox (Craft-style). */
function Tick({ state, onClick, label }: { state: "on" | "off" | "mixed"; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={state === "mixed" ? "mixed" : state === "on"}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cn(
        "grid size-[18px] shrink-0 place-items-center rounded-[5px] transition-all duration-150 active:scale-90",
        state === "off" ? "shadow-[inset_0_0_0_1.5px_var(--color-stroke-strong)] hover:bg-hover" : "bg-accent text-accent-fg",
      )}
    >
      {state !== "off" && <Icon icon={state === "on" ? CheckIcon : MinusIcon} size={12} weight="bold" />}
    </button>
  );
}

function Counts({ t, compact }: { t: Tally; compact?: boolean }) {
  return (
    <span className="flex shrink-0 items-center gap-2.5 text-xs tabular text-fg-3">
      {(!compact || t.cards > 0) && (
        <span className="flex items-center gap-1" title="Flashcards due / open">
          <Icon icon={CardsIcon} size={13} className="text-fg-4" />
          <b className={cn("font-semibold", t.cardsDue ? "text-fg" : "text-fg-4")}>{t.cardsDue}</b>
          <span className="text-fg-4">/{t.cards}</span>
        </span>
      )}
      {(!compact || t.mistakes > 0) && (
        <span className="flex items-center gap-1" title="Mistakes due / open">
          <Icon icon={WarningCircleIcon} size={13} className="text-fg-4" />
          <b className={cn("font-semibold", t.mistakesDue ? "text-fg" : "text-fg-4")}>{t.mistakesDue}</b>
          <span className="text-fg-4">/{t.mistakes}</span>
        </span>
      )}
    </span>
  );
}

/** Thin bar: share of open items that are due now. */
function DueBar({ t, color }: { t: Tally; color?: string }) {
  const o = open(t);
  return (
    <span className={cn("hidden h-1 w-14 shrink-0 overflow-hidden rounded-full bg-hover sm:block", color && `tint-${color}`)}>
      <span className={cn("block h-full rounded-full", color ? "tint-solid" : "bg-accent")} style={{ width: `${o ? (due(t) / o) * 100 : 0}%` }} />
    </span>
  );
}

function Stat({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-2xs font-semibold uppercase tracking-[0.08em] text-fg-4">{label}</div>
      <div className="mt-0.5 text-[22px] font-semibold leading-tight tabular">{value}</div>
      {hint && <div className="text-xs text-fg-4">{hint}</div>}
    </div>
  );
}

/* ---------------- Review home ---------------- */

/** Pick-what-to-study hub: today's numbers, saved presets, and a selectable subject → chapter → lesson tree. */
export function ReviewHome() {
  const td = today();
  const openFilter = { filter: { status: { ne: "mastered" } } };
  const { data: cards = [], isLoading: lc } = useList("flashcard", openFilter);
  const { data: mistakes = [], isLoading: lm } = useList("mistake", openFilter);
  const { data: subjects = [] } = useList("subject");
  const { data: chapters = [] } = useList("chapter");
  const { data: lessons = [] } = useList("lesson");
  const [presets, setPresets] = useSetting<ReviewPreset[]>("review.presets", []);

  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [selLessons, setSelLessons] = useState<Set<string>>(new Set());
  const [selChapters, setSelChapters] = useState<Set<string>>(new Set()); // chapters with chapter-level items but no lessons
  const [source, setSource] = useState<Source>("all");
  const [editing, setEditing] = useState<ReviewPreset | null>(null);
  const [naming, setNaming] = useState<{ id?: string; name: string } | null>(null);
  const [adding, setAdding] = useState(false);

  const { total, bySubject, byChapter, byLesson, chapterOnly, general, reviewedToday, forecast } = useMemo(() => {
    const total = empty();
    const bySubject = new Map<string, Tally>();
    const byChapter = new Map<string, Tally>();
    const byLesson = new Map<string, Tally>();
    const chapterOnly = new Map<string, Tally>(); // items tied to a chapter but no lesson
    const general = empty();
    const forecast = Array.from({ length: 7 }, () => 0);
    const days = forecast.map((_, i) => toDateStr(addDays(new Date(), i)));
    let reviewedToday = 0;
    const get = (m: Map<string, Tally>, k: string) => m.get(k) ?? m.set(k, empty()).get(k)!;
    const add = (item: Flashcard | Mistake, kind: "cards" | "mistakes") => {
      const isNow = isDue(item.next_review_at, td);
      const targets = [total, item.subject_id ? get(bySubject, item.subject_id) : general];
      if (item.chapter_id) targets.push(get(byChapter, item.chapter_id));
      if (item.lesson_id) targets.push(get(byLesson, item.lesson_id));
      else if (item.chapter_id) targets.push(get(chapterOnly, item.chapter_id));
      for (const t of targets) {
        t[kind] += 1;
        if (isNow) t[kind === "cards" ? "cardsDue" : "mistakesDue"] += 1;
      }
      const d = item.next_review_at?.slice(0, 10);
      if (!d || d <= td) forecast[0] += 1;
      else {
        const i = days.indexOf(d);
        if (i > 0) forecast[i] += 1;
      }
      if (item.last_reviewed_at && toDateStr(new Date(item.last_reviewed_at)) === td) reviewedToday += 1;
    };
    cards.forEach((c) => add(c, "cards"));
    mistakes.forEach((m) => add(m, "mistakes"));
    return { total, bySubject, byChapter, byLesson, chapterOnly, general, reviewedToday, forecast };
  }, [cards, mistakes, td]);

  const subjectRows = subjects.filter((s: Subject) => bySubject.has(s.id));
  const chaptersOf = (sid: string) => chapters.filter((c: Chapter) => c.subject_id === sid && byChapter.has(c.id)).sort((a, b) => a.position - b.position);
  const lessonsOf = (cid: string) => lessons.filter((l: Lesson) => l.chapter_id === cid && byLesson.has(l.id)).sort((a, b) => a.position - b.position);
  const subjectOf = (id: string | null | undefined) => subjects.find((s) => s.id === id);
  const loading = lc || lm;
  const dueTotal = due(total);

  /* ----- Selection ----- */
  const chapterKeys = (cid: string) => ({ lessons: lessonsOf(cid).map((l) => l.id), self: chapterOnly.has(cid) });
  const chapterState = (cid: string): "on" | "off" | "mixed" => {
    const { lessons: ls, self } = chapterKeys(cid);
    const parts = [...ls.map((id) => selLessons.has(id)), ...(self ? [selChapters.has(cid)] : [])];
    const n = parts.filter(Boolean).length;
    return n === 0 ? "off" : n === parts.length ? "on" : "mixed";
  };
  const subjectState = (sid: string): "on" | "off" | "mixed" => {
    const states = chaptersOf(sid).map((c) => chapterState(c.id));
    if (!states.length) return "off";
    if (states.every((s) => s === "on")) return "on";
    return states.some((s) => s !== "off") ? "mixed" : "off";
  };
  const setChapter = (cid: string, on: boolean) => {
    const { lessons: ls, self } = chapterKeys(cid);
    setSelLessons((prev) => {
      const next = new Set(prev);
      ls.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });
    if (self)
      setSelChapters((prev) => {
        const next = new Set(prev);
        on ? next.add(cid) : next.delete(cid);
        return next;
      });
  };
  const toggleLesson = (id: string) =>
    setSelLessons((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  const clearSelection = () => {
    setSelLessons(new Set());
    setSelChapters(new Set());
    setEditing(null);
  };

  /** Selection as session scope: fully-selected chapters become chapter ids (so chapter-level items come along). */
  const selectionScope = () => {
    const lessonIds = new Set(selLessons);
    const chapterIds = new Set(selChapters);
    for (const c of chapters) {
      if (byChapter.has(c.id) && chapterState(c.id) === "on") {
        chapterIds.add(c.id);
        lessonsOf(c.id).forEach((l) => lessonIds.delete(l.id));
      }
    }
    return { lessons: [...lessonIds], chapters: [...chapterIds] };
  };
  const selTally = useMemo(() => {
    const t = empty();
    const addT = (x?: Tally) => {
      if (!x) return;
      t.cards += x.cards;
      t.cardsDue += x.cardsDue;
      t.mistakes += x.mistakes;
      t.mistakesDue += x.mistakesDue;
    };
    selLessons.forEach((id) => addT(byLesson.get(id)));
    selChapters.forEach((id) => addT(chapterOnly.get(id)));
    return t;
  }, [selLessons, selChapters, byLesson, chapterOnly]);
  const selCount = selLessons.size + selChapters.size;
  const selDue = source === "flashcards" ? selTally.cardsDue : source === "mistakes" ? selTally.mistakesDue : due(selTally);
  const selOpen = source === "flashcards" ? selTally.cards : source === "mistakes" ? selTally.mistakes : open(selTally);

  const describe = (scope: { lessons: string[]; chapters: string[] }) => {
    const n = scope.lessons.length + scope.chapters.length;
    if (n === 1 && scope.chapters.length) return chapters.find((c) => c.id === scope.chapters[0])?.name ?? "Chapter";
    if (n === 1) return lessons.find((l) => l.id === scope.lessons[0])?.name ?? "Lesson";
    return editing?.name ?? `${n} decks`;
  };

  /* ----- Presets ----- */
  const presetTally = (p: ReviewPreset) => {
    const t = empty();
    const seen = new Set<string>();
    const addT = (x?: Tally) => {
      if (!x) return;
      t.cards += x.cards;
      t.cardsDue += x.cardsDue;
      t.mistakes += x.mistakes;
      t.mistakesDue += x.mistakesDue;
    };
    p.chapters.forEach((c) => {
      seen.add(c);
      addT(byChapter.get(c));
    });
    p.lessons.forEach((l) => {
      const les = lessons.find((x) => x.id === l);
      if (les && seen.has(les.chapter_id)) return;
      addT(byLesson.get(l));
    });
    return t;
  };
  const startPreset = (p: ReviewPreset, all?: boolean) => {
    const t = presetTally(p);
    const d = p.source === "flashcards" ? t.cardsDue : p.source === "mistakes" ? t.mistakesDue : due(t);
    start({ lessons: p.lessons, chapters: p.chapters, source: p.source, label: p.name, all: all || d === 0 });
  };
  const loadPreset = (p: ReviewPreset) => {
    const lessonIds = new Set(p.lessons);
    const chapterIds = new Set<string>();
    for (const cid of p.chapters) {
      lessonsOf(cid).forEach((l) => lessonIds.add(l.id));
      if (chapterOnly.has(cid)) chapterIds.add(cid);
    }
    setSelLessons(lessonIds);
    setSelChapters(chapterIds);
    setSource(p.source ?? "all");
    setEditing(p);
    const open = new Set(expanded);
    for (const l of lessons) if (lessonIds.has(l.id)) {
      open.add(l.subject_id ?? "");
      open.add(l.chapter_id);
    }
    setExpanded(open);
  };
  const savePreset = (name: string, id?: string) => {
    const scope = selectionScope();
    const preset: ReviewPreset = { id: id ?? crypto.randomUUID(), name: name.trim(), ...scope, source };
    setPresets(id ? presets.map((p) => (p.id === id ? preset : p)) : [...presets, preset]);
    toast(id ? `Updated “${preset.name}”` : `Saved preset “${preset.name}”`, { tone: "success" });
    clearSelection();
  };

  const toggleExpand = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  const nothing = !loading && subjectRows.length === 0 && open(general) === 0;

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
      <div className="relative min-h-0 flex-1 overflow-y-auto">
        <div className={cn("mx-auto max-w-[960px] space-y-7 px-8 pt-3", selCount ? "pb-36" : "pb-20")}>
          {/* ---------- Today ---------- */}
          <Card className="anim-rise overflow-hidden p-0">
            <div className="flex flex-wrap items-end gap-6 px-6 pb-5 pt-6">
              <div className="min-w-[180px] flex-1">
                <div className="text-xs font-semibold uppercase tracking-[0.1em] text-fg-3">Due today</div>
                <div className="mt-1 flex items-baseline gap-3">
                  <span className="font-display text-[52px] font-semibold leading-none tracking-[-0.02em] tabular">{loading ? "–" : dueTotal}</span>
                  <span className="text-sm text-fg-3">
                    {plural(total.cardsDue, "flashcard")} · {plural(total.mistakesDue, "mistake")}
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" icon={CardsIcon} disabled={!total.cardsDue} onClick={() => start({ source: "flashcards", label: "Flashcards due" })}>
                  Flashcards
                </Button>
                <Button variant="outline" icon={WarningCircleIcon} disabled={!total.mistakesDue} onClick={() => start({ source: "mistakes", label: "Mistakes due" })}>
                  Mistakes
                </Button>
                <Button variant="solid" size="lg" icon={PlayIcon} disabled={!dueTotal} onClick={() => start({ label: "Due today" })}>
                  Review all due
                </Button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-6 border-t border-stroke bg-surface-2/40 px-6 py-4 sm:grid-cols-[1fr_1fr_2fr]">
              <Stat label="Reviewed today" value={reviewedToday} />
              <Stat label="Open items" value={open(total)} hint={`${total.cards} cards · ${total.mistakes} mistakes`} />
              <div className="col-span-2 min-w-0 sm:col-span-1">
                <div className="text-2xs font-semibold uppercase tracking-[0.08em] text-fg-4">Next 7 days</div>
                <div className="mt-1.5 flex h-[42px] items-end gap-1.5">
                  {forecast.map((n, i) => {
                    const max = Math.max(1, ...forecast);
                    const d = addDays(new Date(), i);
                    return (
                      <div key={i} className="flex flex-1 flex-col items-center gap-1" title={`${n} due ${i === 0 ? "today" : d.toLocaleDateString("en", { weekday: "long" })}`}>
                        <div className="flex h-[28px] w-full items-end">
                          <div className={cn("w-full rounded-[4px] transition-all", i === 0 ? "bg-accent" : "bg-fg/15")} style={{ height: `${Math.max(n ? 12 : 4, (n / max) * 100)}%` }} />
                        </div>
                        <span className={cn("text-[10px] leading-none", i === 0 ? "font-semibold text-fg-2" : "text-fg-4")}>{i === 0 ? "Today" : d.toLocaleDateString("en", { weekday: "narrow" })}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </Card>

          {/* ---------- Presets ---------- */}
          {(presets.length > 0 || !nothing) && (
            <section className="anim-rise" style={{ animationDelay: "60ms" }}>
              <div className="mb-2.5 flex items-baseline justify-between px-1">
                <h2 className="text-[15px] font-semibold tracking-[-0.01em]">Presets</h2>
                {presets.length === 0 && <span className="text-xs text-fg-4">Select lessons below, then “Save as preset”</span>}
              </div>
              {presets.length > 0 && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {presets.map((p) => (
                    <PresetCard
                      key={p.id}
                      preset={p}
                      tally={presetTally(p)}
                      subject={subjectOf(lessons.find((l) => p.lessons.includes(l.id))?.subject_id ?? chapters.find((c) => p.chapters.includes(c.id))?.subject_id)}
                      active={editing?.id === p.id}
                      onStart={(all) => startPreset(p, all)}
                      onEdit={() => loadPreset(p)}
                      onRename={() => setNaming({ id: p.id, name: p.name })}
                      onDelete={() => {
                        setPresets(presets.filter((x) => x.id !== p.id));
                        if (editing?.id === p.id) clearSelection();
                      }}
                    />
                  ))}
                </div>
              )}
            </section>
          )}

          {/* ---------- Decks ---------- */}
          <section className="anim-rise" style={{ animationDelay: "120ms" }}>
            <div className="mb-2.5 flex items-baseline justify-between px-1">
              <h2 className="text-[15px] font-semibold tracking-[-0.01em]">Decks</h2>
              <span className="text-xs text-fg-4">Tick lessons or chapters to review them together · due / open</span>
            </div>

            {nothing ? (
              <Card>
                <Empty
                  icon={LeafIcon}
                  tint="mint"
                  title="No review material yet"
                  hint="Log mistakes from a lesson, or create flashcards — they'll be grouped here by subject, chapter and lesson."
                  action={
                    <Button variant="solid" icon={PlusIcon} onClick={() => setAdding(true)}>
                      Add flashcard
                    </Button>
                  }
                />
              </Card>
            ) : (
              <div className="space-y-3">
                {subjectRows.map((s: Subject) => {
                  const t = bySubject.get(s.id)!;
                  const isOpen = expanded.has(s.id);
                  const sState = subjectState(s.id);
                  return (
                    <Card key={s.id} className={cn("overflow-hidden p-0", `tint-${s.color}`)}>
                      <div className="group flex items-center gap-3 px-4 py-3">
                        <Tick state={sState} label={`Select ${s.name}`} onClick={() => chaptersOf(s.id).forEach((c) => setChapter(c.id, sState !== "on"))} />
                        <button onClick={() => toggleExpand(s.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-expanded={isOpen}>
                          <SubjectBadge icon={s.icon} color={s.color} size={34} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[15px] font-semibold" dir="auto">
                              {s.name}
                            </span>
                            <span className="mt-0.5 flex items-center gap-3">
                              <Counts t={t} />
                              <DueBar t={t} color={s.color} />
                            </span>
                          </span>
                          <Icon icon={CaretRightIcon} size={14} className={cn("shrink-0 text-fg-4 transition-transform", isOpen && "rotate-90")} />
                        </button>
                        <Button size="sm" variant="ghost" className="opacity-0 transition-opacity group-hover:opacity-100" onClick={() => start({ subject: s.id, all: true, label: s.name })}>
                          Study all
                        </Button>
                        <Button size="sm" variant={due(t) ? "solid" : "outline"} disabled={!due(t)} onClick={() => start({ subject: s.id, label: s.name })}>
                          {due(t) ? `Review ${due(t)}` : "All done"}
                        </Button>
                      </div>

                      {isOpen && (
                        <div className="anim-rise border-t border-stroke bg-surface-2/30 px-2 py-1.5">
                          {chaptersOf(s.id).map((c) => {
                            const ct = byChapter.get(c.id)!;
                            const cOpen = expanded.has(c.id);
                            const ls = lessonsOf(c.id);
                            return (
                              <div key={c.id}>
                                <div className="group/c flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-hover">
                                  <Tick state={chapterState(c.id)} label={`Select ${c.name}`} onClick={() => setChapter(c.id, chapterState(c.id) !== "on")} />
                                  <button onClick={() => toggleExpand(c.id)} className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-expanded={cOpen}>
                                    <Icon icon={CaretRightIcon} size={12} className={cn("shrink-0 text-fg-4 transition-transform", cOpen && "rotate-90", !ls.length && "invisible")} />
                                    <span className="min-w-0 flex-1 truncate text-sm font-semibold" dir="auto">
                                      {c.name}
                                    </span>
                                    <span className="text-2xs text-fg-4">{plural(ls.length, "lesson")}</span>
                                  </button>
                                  <Counts t={ct} />
                                  <Button
                                    size="xs"
                                    variant={due(ct) ? "subtle" : "ghost"}
                                    icon={StackIcon}
                                    title={due(ct) ? "Review what's due in this chapter" : "Practice the whole chapter"}
                                    onClick={() => start({ chapters: [c.id], all: !due(ct), label: c.name })}
                                  >
                                    {due(ct) ? `Review chapter · ${due(ct)}` : "Practice chapter"}
                                  </Button>
                                </div>
                                {cOpen && (
                                  <div className="mb-1 ml-[38px] border-l border-stroke pl-3">
                                    {ls.map((l) => {
                                      const lt = byLesson.get(l.id)!;
                                      return (
                                        <div key={l.id} className="group/l flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-hover">
                                          <Tick state={selLessons.has(l.id) ? "on" : "off"} label={`Select ${l.name}`} onClick={() => toggleLesson(l.id)} />
                                          <button onClick={() => navigate("lesson", { id: l.id })} className="min-w-0 flex-1 truncate text-left text-sm hover:underline" dir="auto">
                                            {l.name}
                                          </button>
                                          <Counts t={lt} compact />
                                          {lt.cards > 0 && (
                                            <Button size="xs" variant="ghost" icon={CardsIcon} className="opacity-0 group-hover/l:opacity-100" onClick={() => start({ lesson: l.id, source: "flashcards" })}>
                                              Cards
                                            </Button>
                                          )}
                                          <Button size="xs" variant="ghost" icon={BrainIcon} onClick={() => start({ lesson: l.id })}>
                                            {due(lt) ? `Review ${due(lt)}` : "Practice"}
                                          </Button>
                                        </div>
                                      );
                                    })}
                                    {chapterOnly.has(c.id) && (
                                      <div className="flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm text-fg-3">
                                        <Tick
                                          state={selChapters.has(c.id) ? "on" : "off"}
                                          label="Select chapter-level items"
                                          onClick={() =>
                                            setSelChapters((prev) => {
                                              const next = new Set(prev);
                                              next.has(c.id) ? next.delete(c.id) : next.add(c.id);
                                              return next;
                                            })
                                          }
                                        />
                                        <span className="flex-1 italic">Not linked to a lesson</span>
                                        <Counts t={chapterOnly.get(c.id)!} compact />
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                          {chaptersOf(s.id).length === 0 && <div className="px-3 py-2 text-xs text-fg-4">Items here aren't linked to a chapter.</div>}
                        </div>
                      )}
                    </Card>
                  );
                })}

                {open(general) > 0 && (
                  <Card className="flex items-center gap-3 px-4 py-3">
                    <span className="grid size-[34px] place-items-center rounded-[10px] bg-hover text-fg-3">
                      <Icon icon={CardsIcon} size={18} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-semibold">General</span>
                      <Counts t={general} />
                    </span>
                    <span className="text-xs text-fg-4">Included in “Review all due”</span>
                  </Card>
                )}
              </div>
            )}
          </section>
        </div>

        {/* ---------- Selection bar ---------- */}
        {selCount > 0 && (
          <div className="pointer-events-none sticky bottom-5 z-20 flex justify-center px-6">
            <div className="anim-pop pointer-events-auto flex max-w-full flex-wrap items-center gap-2 rounded-2xl bg-surface/95 p-2 pl-4 shadow-pop ring-1 ring-stroke backdrop-blur-xl">
              <div className="mr-1 min-w-0">
                <div className="truncate text-sm font-semibold">{editing ? `Editing “${editing.name}”` : `${plural(selCount, "deck")} selected`}</div>
                <div className="text-xs tabular text-fg-3">
                  {selDue} due · {selOpen} open
                </div>
              </div>
              <Segmented<Source>
                size="sm"
                value={source}
                onChange={setSource}
                options={[
                  { value: "all", label: "All" },
                  { value: "flashcards", label: "Cards" },
                  { value: "mistakes", label: "Mistakes" },
                ]}
              />
              {editing ? (
                <Button size="sm" variant="outline" icon={BookmarkSimpleIcon} onClick={() => savePreset(editing.name, editing.id)}>
                  Update preset
                </Button>
              ) : (
                <Button size="sm" variant="outline" icon={BookmarkSimpleIcon} onClick={() => setNaming({ name: "" })}>
                  Save as preset
                </Button>
              )}
              <Button size="sm" variant="outline" disabled={!selOpen} onClick={() => start({ ...selectionScope(), source, all: true, label: describe(selectionScope()) })}>
                Study all {selOpen}
              </Button>
              <Button size="sm" variant="solid" icon={PlayIcon} disabled={!selDue} onClick={() => start({ ...selectionScope(), source, label: describe(selectionScope()) })}>
                Review {selDue} due
              </Button>
              <IconButton icon={XIcon} label="Clear selection" size="sm" onClick={clearSelection} />
            </div>
          </div>
        )}
      </div>

      <Dialog open={!!naming} onClose={() => setNaming(null)} title={naming?.id ? "Rename preset" : "Save as preset"} className="w-[420px]">
        <form
          className="space-y-3 p-5 pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!naming?.name.trim()) return;
            if (naming.id) {
              setPresets(presets.map((p) => (p.id === naming.id ? { ...p, name: naming.name.trim() } : p)));
              if (editing?.id === naming.id) setEditing({ ...editing, name: naming.name.trim() });
            } else savePreset(naming.name);
            setNaming(null);
          }}
        >
          <Input autoFocus placeholder="e.g. Physics — electricity unit" value={naming?.name ?? ""} onChange={(e) => setNaming((n) => (n ? { ...n, name: e.target.value } : n))} />
          {!naming?.id && (
            <p className="text-xs text-fg-3">
              {plural(selCount, "deck")} · {selOpen} open items. Whole chapters stay whole: lessons you add to them later are included automatically.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setNaming(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="solid" disabled={!naming?.name.trim()}>
              Save
            </Button>
          </div>
        </form>
      </Dialog>
      <FlashcardEditor open={adding} onClose={() => setAdding(false)} />
    </>
  );
}

function PresetCard({
  preset,
  tally,
  subject,
  active,
  onStart,
  onEdit,
  onRename,
  onDelete,
}: {
  preset: ReviewPreset;
  tally: Tally;
  subject?: Subject;
  active: boolean;
  onStart: (all?: boolean) => void;
  onEdit: () => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const menu = usePopover();
  const d = preset.source === "flashcards" ? tally.cardsDue : preset.source === "mistakes" ? tally.mistakesDue : due(tally);
  const n = preset.lessons.length + preset.chapters.length;
  return (
    <Card className={cn("group relative flex flex-col gap-3 p-4 transition-shadow", active && "ring-2 ring-accent", subject && `tint-${subject.color}`)} onContextMenu={menu.openAt}>
      <div className="flex items-start gap-3">
        {subject ? (
          <SubjectBadge icon={subject.icon} color={subject.color} size={34} />
        ) : (
          <span className="grid size-[34px] place-items-center rounded-[10px] bg-hover text-fg-3">
            <Icon icon={StackIcon} size={18} />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-semibold" dir="auto">
            {preset.name}
          </div>
          <div className="text-xs text-fg-3">
            {plural(n, "deck")}
            {preset.source && preset.source !== "all" ? ` · ${preset.source === "flashcards" ? "cards only" : "mistakes only"}` : ""}
          </div>
        </div>
        <IconButton ref={menu.ref} icon={DotsThreeIcon} label="Preset options" size="xs" className={cn("opacity-0 group-hover:opacity-100", menu.open && "opacity-100")} onClick={menu.toggle} />
      </div>
      <div className="flex items-center gap-2">
        <span className="flex-1 text-xs tabular text-fg-3">
          <b className={cn("text-sm font-semibold", d ? "text-fg" : "text-fg-4")}>{d}</b> due · {open(tally)} open
        </span>
        <Button size="sm" variant={d ? "solid" : "outline"} icon={PlayIcon} disabled={!open(tally)} onClick={() => onStart()}>
          {d ? "Review" : "Practice"}
        </Button>
      </div>
      <Menu
        open={menu.open}
        onClose={menu.close}
        anchor={menu.ref}
        point={menu.point}
        align="end"
        items={[
          { label: "Study all open items", icon: BrainIcon, onSelect: () => onStart(true) },
          { label: "Edit decks…", icon: StackIcon, onSelect: onEdit },
          { label: "Rename…", icon: PencilSimpleIcon, onSelect: onRename },
          { separator: true, label: "" },
          { label: "Delete preset", icon: TrashIcon, danger: true, onSelect: onDelete },
        ]}
      />
    </Card>
  );
}
