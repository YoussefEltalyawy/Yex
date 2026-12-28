import { BrainIcon, CardsIcon, DotsThreeIcon, ImageIcon, PlusIcon, SidebarSimpleIcon, TargetIcon, TrashIcon } from "@phosphor-icons/react";
import type { Editor } from "@tiptap/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { PageHeader } from "@/app/PageHeader";
import { timeAgo } from "@/lib/dates";
import { useList, useRemove, useRow, useUpdate } from "@/lib/query";
import { navigate, useApp } from "@/lib/store";
import type { Flashcard, FlashcardFormat, FlashcardStatus, MistakeStatus, Progress } from "@/lib/types";
import { cn, PROGRESS_LABEL } from "@/lib/utils";
import type { PageProps } from "@/modules/types";
import { Button, Empty, IconButton } from "@/ui/core";
import { InspectorPanel } from "@/ui/editor/InspectorPanel";
import { Menu, Segmented, Select, usePopover } from "@/ui/overlay";
import { RichEditor, type RichEditorHandle } from "@/ui/RichEditor";
import { SubjectBadge } from "@/ui/icons";
import { FlashcardCard, FlashcardEditor } from "./flashcards";
import { MistakeCard, MistakeEditor } from "./mistakes";

export const PROGRESS_OPTIONS = (Object.keys(PROGRESS_LABEL) as Progress[]).map((v) => ({
  value: v,
  label: PROGRESS_LABEL[v],
  tint: v === "not_started" ? "sand" : v === "in_progress" ? "butter" : v === "done" ? "mint" : "sky",
}));

function Tabs({ value, onChange, mistakeCount, cardCount }: { value: string; onChange: (v: string) => void; mistakeCount: number; cardCount: number }) {
  const tab = (id: string, label: React.ReactNode) => (
    <button
      onClick={() => onChange(id)}
      className={cn("relative h-10 px-1 text-base font-medium transition-colors", value === id ? "text-fg" : "text-fg-3 hover:text-fg-2")}
    >
      {label}
      <span className={cn("absolute inset-x-0 -bottom-px h-[2px] rounded-full bg-fg transition-opacity", value === id ? "opacity-100" : "opacity-0")} />
    </button>
  );
  return (
    <div className="flex gap-6 border-b border-stroke">
      {tab("notes", "Notes")}
      {tab(
        "mistakes",
        <span className="flex items-center gap-1.5">
          Mistakes
          {mistakeCount > 0 && <span className="rounded-md bg-hover px-1.5 text-xs tabular text-fg-2">{mistakeCount}</span>}
        </span>,
      )}
      {tab(
        "flashcards",
        <span className="flex items-center gap-1.5">
          Flashcards
          {cardCount > 0 && <span className="rounded-md bg-hover px-1.5 text-xs tabular text-fg-2">{cardCount}</span>}
        </span>,
      )}
    </div>
  );
}

/** Review while something is still open, practice once it is mastered or while looking at the mastered ones. */
function ReviewOrPractice({ review, open, mastered, onMastered, lesson, source }: { review: string; open: number; mastered: number; onMastered: boolean; lesson: string; source: "mistakes" | "flashcards" }) {
  if (!open && !mastered) return null;
  const practice = mastered > 0 && (onMastered || !open);
  return (
    <Button
      // A new button per state, so the one taking over fades in.
      key={String(practice)}
      className="anim-fade"
      size="sm"
      variant="ghost"
      icon={BrainIcon}
      title={practice ? "Go over what you've mastered" : undefined}
      onClick={() => navigate("review", practice ? { practice: "1", lesson, source } : { lesson, ...(source === "flashcards" ? { source } : {}) })}
    >
      {practice ? "Practice again" : review}
    </Button>
  );
}

export default function LessonPage({ params }: PageProps) {
  const { data: lesson, isLoading } = useRow("lesson", params.id);
  const { data: chapter } = useRow("chapter", lesson?.chapter_id);
  const { data: subject } = useRow("subject", lesson?.subject_id);
  const { data: mistakes = [] } = useList("mistake", { filter: { lesson_id: params.id } });
  const { data: flashcards = [] } = useList("flashcard", { filter: { lesson_id: params.id } });
  const update = useUpdate("lesson");
  const remove = useRemove("lesson", "Lesson");
  const menu = usePopover();
  const initialTab = params.tab === "mistakes" || params.tab === "flashcards" ? params.tab : "notes";
  const [tab, setTab] = useState(initialTab);
  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);
  const [addingCard, setAddingCard] = useState(false);
  const [editingCard, setEditingCard] = useState<Flashcard | null>(null);
  const [filter, setFilter] = useState<"all" | MistakeStatus>("all");
  const [fmt, setFmt] = useState<"all" | "mcq" | "essay">("all");
  const [cardStatus, setCardStatus] = useState<"all" | FlashcardStatus>("all");
  const [cardFmt, setCardFmt] = useState<"all" | FlashcardFormat>("all");
  const [saved, setSaved] = useState(false);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(() => {
    try {
      const v = localStorage.getItem("yex.notes.inspector");
      if (v === "true") return true;
      if (v === "false") return false;
    } catch {
      // ignore storage errors
    }
    return typeof window !== "undefined" ? window.innerWidth >= 1100 : true;
  });
  const notesRef = useRef<RichEditorHandle>(null);

  const toggleInspector = () =>
    setInspectorOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("yex.notes.inspector", String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "i" && tab === "notes") {
        e.preventDefault();
        toggleInspector();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tab]);
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(false), 2500);
    return () => clearTimeout(t);
  }, [saved]);

  useEffect(() => setName(lesson?.name ?? ""), [lesson?.name]);
  useEffect(() => setTab(params.tab === "mistakes" || params.tab === "flashcards" ? params.tab : "notes"), [params.tab]);
  useEffect(() => {
    if (params.focus) setTimeout(() => document.getElementById(`m-${params.focus}`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 150);
  }, [params.focus, mistakes.length]);

  const shown = useMemo(() => mistakes.filter((m) => (filter === "all" || m.status === filter) && (fmt === "all" || m.format === fmt)), [mistakes, filter, fmt]);
  const due = mistakes.filter((m) => m.status !== "mastered").length;
  const shownCards = useMemo(
    () => flashcards.filter((c) => (cardStatus === "all" || c.status === cardStatus) && (cardFmt === "all" || c.format === cardFmt)),
    [flashcards, cardStatus, cardFmt],
  );
  const studyableCards = flashcards.filter((c) => c.status !== "mastered").length;

  if (!lesson) return <PageHeader crumbs={[{ label: isLoading ? "" : "Lesson not found" }]} />;

  const switchTab = (t: string) => {
    setTab(t);
    useApp.getState().navigate("lesson", { id: lesson.id, ...(t !== "notes" ? { tab: t } : {}) }, { replace: true });
  };

  return (
    <div className={cn("relative flex min-h-0 flex-1 flex-col", `tint-${subject?.color ?? "sand"}`)}>
      <div className="tint-cover pointer-events-none absolute inset-x-0 top-0 h-[260px]" />
      <PageHeader
        transparent
        crumbs={[
          ...(subject ? [{ label: subject.name, lead: <SubjectBadge icon={subject.icon} color={subject.color} size={18} />, route: ["subject", { id: subject.id }] as [string, Record<string, string>] }] : []),
          ...(chapter ? [{ label: chapter.name, route: ["subject", { id: chapter.subject_id, chapter: chapter.id }] as [string, Record<string, string>] }] : []),
          { label: lesson.name },
        ]}
        actions={
          <>
            <span className={cn("mr-2 text-xs text-fg-4 transition-opacity duration-500", tab === "notes" && saved ? "opacity-100" : "opacity-0")}>Saved</span>
            <Select value={lesson.status} options={PROGRESS_OPTIONS} onChange={(status) => update.mutate({ id: lesson.id, patch: { status } })} align="end" />
            {tab === "notes" && (
              <Button size="sm" variant="ghost" icon={ImageIcon} onClick={() => notesRef.current?.openImagePicker()}>
                Add image
              </Button>
            )}
            <IconButton ref={menu.ref} icon={DotsThreeIcon} label="More" onClick={menu.toggle} />
            <Menu
              open={menu.open}
              onClose={menu.close}
              anchor={menu.ref}
              align="end"
              items={[{ label: "Delete lesson", icon: TrashIcon, danger: true, onSelect: () => remove.mutate(lesson.id, { onSuccess: () => navigate("subject", { id: lesson.subject_id ?? "" }) }) }]}
            />
            {tab === "notes" && (
              <IconButton
                icon={SidebarSimpleIcon}
                label={inspectorOpen ? "Hide inspector (Ctrl+Shift+I)" : "Show inspector (Ctrl+Shift+I)"}
                onClick={toggleInspector}
                className={cn(inspectorOpen && "bg-selected text-fg")}
              />
            )}
          </>
        }
      />
      <div className="relative flex min-h-0 flex-1">
        <div className="relative min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[760px] px-12 pb-28 pt-6">
            <div className="anim-rise">
              <div className="mb-1 text-sm text-fg-3" dir="auto">
                {chapter?.name}
                {lesson.notes_updated_at && ` · edited ${timeAgo(lesson.notes_updated_at)}`}
              </div>
              <input
                dir="auto"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => name.trim() && name !== lesson.name && update.mutate({ id: lesson.id, patch: { name: name.trim() } })}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                className="w-full bg-transparent font-quote text-[32px] font-bold leading-tight tracking-[-0.02em] outline-none"
              />
            </div>
            <div className="mb-6 mt-4">
              <Tabs value={tab} onChange={switchTab} mistakeCount={mistakes.length} cardCount={flashcards.length} />
            </div>

            {tab === "notes" ? (
              <RichEditor
                ref={notesRef}
                key={lesson.id}
                craft
                onEditorReady={setEditor}
                value={lesson.notes}
                onChange={(notes) => update.mutate({ id: lesson.id, patch: { notes } }, { onSuccess: () => setSaved(true) })}
                placeholder="Type / for commands, or start writing…"
                className="min-h-[55vh]"
              />
            ) : tab === "mistakes" ? (
              <div className="anim-fade">
                <div className="mb-4 flex flex-wrap items-center gap-2 [&_[role=tab]]:whitespace-nowrap">
                  <Segmented
                    size="sm"
                    value={filter}
                    onChange={setFilter}
                    options={[
                      { value: "all", label: `All ${mistakes.length}` },
                      { value: "open", label: "New" },
                      { value: "reviewing", label: "Reviewing" },
                      { value: "mastered", label: "Mastered" },
                    ]}
                  />
                  <Segmented
                    size="sm"
                    value={fmt}
                    onChange={setFmt}
                    options={[
                      { value: "all", label: "Any" },
                      { value: "mcq", label: `MCQ ${mistakes.filter((m) => m.format === "mcq").length}` },
                      { value: "essay", label: `Essay ${mistakes.filter((m) => m.format === "essay").length}` },
                    ]}
                  />
                  <div className="ml-auto flex shrink-0 items-center gap-2">
                    <ReviewOrPractice review={`Review · ${due}`} open={due} mastered={mistakes.length - due} onMastered={filter === "mastered"} lesson={lesson.id} source="mistakes" />
                    <Button size="sm" variant="solid" icon={PlusIcon} onClick={() => setAdding(true)}>
                      Log mistake
                    </Button>
                  </div>
                </div>
                <div className="space-y-3">
                  {shown.map((m) => (
                    <MistakeCard key={m.id} m={m} highlight={m.id === params.focus} />
                  ))}
                </div>
                {mistakes.length === 0 && (
                  <Empty
                    icon={TargetIcon}
                    tint="rose"
                    title="No mistakes logged yet"
                    hint="Every question you get wrong is a free lesson. Log it here with the right answer and the key idea — YEX will bring it back for review."
                    action={
                      <Button variant="solid" icon={PlusIcon} onClick={() => setAdding(true)}>
                        Log your first mistake
                      </Button>
                    }
                  />
                )}
                {mistakes.length > 0 && shown.length === 0 && <div className="py-10 text-center text-sm text-fg-3">No mistakes with this status.</div>}
              </div>
            ) : (
              <div className="anim-fade">
                <div className="mb-4 flex flex-wrap items-center gap-2">
                  <Segmented
                    size="sm"
                    value={cardStatus}
                    onChange={setCardStatus}
                    options={[
                      { value: "all", label: `All ${flashcards.length}` },
                      { value: "new", label: "New" },
                      { value: "learning", label: "Learning" },
                      { value: "mastered", label: "Mastered" },
                    ]}
                  />
                  <Segmented
                    size="sm"
                    value={cardFmt}
                    onChange={setCardFmt}
                    options={[
                      { value: "all", label: "Any" },
                      { value: "basic", label: "Basic" },
                      { value: "cloze", label: "Cloze" },
                      { value: "mcq", label: "MCQ" },
                      { value: "tf", label: "T/F" },
                    ]}
                  />
                  <div className="ml-auto flex shrink-0 items-center gap-2">
                    <ReviewOrPractice review={`Study ${studyableCards}`} open={studyableCards} mastered={flashcards.length - studyableCards} onMastered={cardStatus === "mastered"} lesson={lesson.id} source="flashcards" />
                    <Button
                      size="sm"
                      variant="solid"
                      icon={PlusIcon}
                      onClick={() => {
                        setEditingCard(null);
                        setAddingCard(true);
                      }}
                    >
                      Add flashcard
                    </Button>
                  </div>
                </div>
                <div className="space-y-3">
                  {shownCards.map((c) => (
                    <FlashcardCard
                      key={c.id}
                      card={c}
                      onEdit={(card) => {
                        setEditingCard(card);
                        setAddingCard(true);
                      }}
                    />
                  ))}
                </div>
                {flashcards.length === 0 && (
                  <Empty
                    icon={CardsIcon}
                    tint="sky"
                    title="No flashcards yet"
                    hint="Create Basic front/back, Fill-in-the-blank ({{…}}), MCQ, or True/False cards to memorize anything from this lesson with spaced repetition."
                    action={
                      <Button
                        variant="solid"
                        icon={PlusIcon}
                        onClick={() => {
                          setEditingCard(null);
                          setAddingCard(true);
                        }}
                      >
                        Create your first flashcard
                      </Button>
                    }
                  />
                )}
                {flashcards.length > 0 && shownCards.length === 0 && <div className="py-10 text-center text-sm text-fg-3">No flashcards match this filter.</div>}
              </div>
            )}
          </div>
        </div>
        {tab === "notes" && (
          <div
            aria-hidden={!inspectorOpen}
            className={cn(
              "shrink-0 overflow-hidden transition-[width,opacity] duration-250 ease-[var(--ease-out)]",
              inspectorOpen ? "w-[256px] opacity-100" : "pointer-events-none w-0 opacity-0",
            )}
          >
            <div
              className={cn(
                "h-full w-[256px] transition-transform duration-250 ease-[var(--ease-out)]",
                inspectorOpen ? "translate-x-0" : "translate-x-4",
              )}
            >
              <InspectorPanel editor={editor} onInsertImage={() => notesRef.current?.openImagePicker()} />
            </div>
          </div>
        )}
      </div>
      <MistakeEditor open={adding} onClose={() => setAdding(false)} lessonId={lesson.id} />
      <FlashcardEditor
        open={addingCard}
        onClose={() => {
          setAddingCard(false);
          setEditingCard(null);
        }}
        lessonId={lesson.id}
        subjectId={lesson.subject_id}
        editing={editingCard}
      />
    </div>
  );
}
