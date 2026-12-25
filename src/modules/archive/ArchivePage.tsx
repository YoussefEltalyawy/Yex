import { ArchiveIcon, ArrowCounterClockwiseIcon, BookIcon, BooksIcon, CalendarDotsIcon, CardsIcon, CaretDownIcon, CompassIcon, ExamIcon, FeatherIcon, ListChecksIcon, MagnifyingGlassIcon, MedalIcon, NoteIcon, TargetIcon, TimerIcon, TrashIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { PageHeader } from "@/app/PageHeader";
import { backend } from "@/lib/backend";
import { fmtMonthDay, relativeDay, toDateStr } from "@/lib/dates";
import { invalidateAll, useArchive, useArchiveChange } from "@/lib/query";
import { play } from "@/lib/sound";
import { navigate } from "@/lib/store";
import { toast } from "@/lib/toast";
import type { ArchiveItem, EntityName } from "@/lib/types";
import { cn, plural } from "@/lib/utils";
import { Button, Card, Empty, Icon, IconButton, type IconType, Input } from "@/ui/core";
import { SubjectBadge } from "@/ui/icons";
import { InlineMarkdown, previewLine } from "@/ui/Markdown";
import { MotionList } from "@/ui/Motion";
import { Dialog, Menu, Select, useContextMenu } from "@/ui/overlay";

const KINDS: Record<EntityName, { one: string; many: string; icon: IconType; tint: string }> = {
  subject: { one: "Subject", many: "Subjects", icon: BooksIcon, tint: "sky" },
  chapter: { one: "Chapter", many: "Chapters", icon: BookIcon, tint: "sky" },
  lesson: { one: "Lesson", many: "Lessons", icon: NoteIcon, tint: "sky" },
  flashcard: { one: "Flashcard", many: "Flashcards", icon: CardsIcon, tint: "mint" },
  mistake: { one: "Mistake", many: "Mistakes", icon: WarningCircleIcon, tint: "rose" },
  task: { one: "Task", many: "Tasks", icon: ListChecksIcon, tint: "peach" },
  event: { one: "Session", many: "Sessions", icon: CalendarDotsIcon, tint: "sky" },
  exam: { one: "Exam", many: "Exams", icon: ExamIcon, tint: "lilac" },
  focus_session: { one: "Focus session", many: "Focus sessions", icon: TimerIcon, tint: "rose" },
  pillar: { one: "Pillar", many: "Pillars", icon: CompassIcon, tint: "butter" },
  goal: { one: "Goal", many: "Goals", icon: TargetIcon, tint: "butter" },
  win: { one: "Win", many: "Wins", icon: MedalIcon, tint: "butter" },
  journal_entry: { one: "Journal entry", many: "Journal entries", icon: FeatherIcon, tint: "rose" },
};
const ORDER = Object.keys(KINDS) as EntityName[];
const PAGE = 60;

const nameOf = (i: ArchiveItem) => i.title ?? (i.date ? `${KINDS[i.entity].one}, ${fmtMonthDay(i.date)}` : KINDS[i.entity].one);

const listed = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** "3 chapters, 8 lessons and 24 flashcards" */
const contentsOf = (i: ArchiveItem) => listed(ORDER.flatMap((k) => (i.contents[k] ? plural(i.contents[k]!, KINDS[k].one.toLowerCase(), KINDS[k].many.toLowerCase()) : [])));

/** Opens a restored row where it lives. */
function open(entity: EntityName, id: string, row: Record<string, unknown>) {
  const s = (k: string) => String(row[k] ?? "");
  if (entity === "subject") navigate("subject", { id });
  else if (entity === "chapter") navigate("subject", { id: s("subject_id"), chapter: id });
  else if (entity === "lesson") navigate("lesson", { id });
  else if (entity === "flashcard" || entity === "mistake") row.lesson_id ? navigate("lesson", { id: s("lesson_id"), tab: `${entity}s`, ...(entity === "mistake" ? { focus: id } : {}) }) : navigate("review");
  else if (entity === "task") navigate("tasks", { task: id });
  else if (entity === "exam") navigate("exams", { exam: id });
  else if (entity === "event") navigate("calendar", { event: id, on: s("date") });
  else if (entity === "pillar") navigate("vision", { pillar: id, view: "goals" });
  else if (entity === "goal") navigate("vision", { goal: id, view: "goals" });
  else if (entity === "win") navigate("vision", { view: "wins" });
  else if (entity === "journal_entry") navigate("journal", { date: s("date") });
  else navigate("analytics");
}

/** How much of the 30 days is left, as a ring that runs down. */
function DaysLeft({ days }: { days: number }) {
  const length = 2 * Math.PI * 5;
  return (
    <span className={cn("flex items-center gap-1.5 font-normal tabular", days <= 3 ? "text-danger" : "text-fg-4")}>
      <svg viewBox="0 0 14 14" width={13} height={13} fill="none" stroke="currentColor" strokeWidth="1.8" className="-rotate-90" aria-hidden>
        <circle cx="7" cy="7" r="5" strokeOpacity="0.25" />
        <circle cx="7" cy="7" r="5" strokeLinecap="round" strokeDasharray={`${(length * Math.min(days, 30)) / 30} ${length}`} />
      </svg>
      {days > 0 ? `${plural(days, "day")} left` : "Goes today"}
    </span>
  );
}

function Row({ item, onRestore, onPurge }: { item: ArchiveItem; onRestore: (i: ArchiveItem) => Promise<unknown>; onPurge: (i: ArchiveItem) => void }) {
  const ctx = useContextMenu();
  const [returning, setReturning] = useState(false);
  const kind = KINDS[item.entity];
  const contents = contentsOf(item);
  const meta = [
    kind.one,
    item.entity !== "subject" && item.subject,
    item.title && item.date && fmtMonthDay(item.date),
    contents && `with ${contents}`,
    item.needs.length > 0 && `brings back ${listed(item.needs.map((n) => previewLine(n.title) || KINDS[n.entity].one.toLowerCase()))} too`,
  ].filter(Boolean);
  const restore = () => {
    setReturning(true);
    onRestore(item).catch(() => setReturning(false));
  };
  return (
    <div onContextMenu={ctx.onContextMenu} className={cn("archive-row group flex items-center gap-3 rounded-[10px] px-2 py-1.5 transition-colors duration-100 hover:bg-hover", returning && "archive-returning")}>
      {item.icon ? (
        <SubjectBadge icon={item.icon} color={item.color ?? kind.tint} size={34} />
      ) : (
        <span className={cn("grid size-[34px] shrink-0 place-items-center rounded-[10px] tint-bg tint-text", `tint-${item.color ?? kind.tint}`)}>
          <Icon icon={kind.icon} size={18} />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="truncate text-base font-medium" dir="auto">
          <InlineMarkdown source={previewLine(nameOf(item))} />
        </div>
        <div className="truncate text-xs text-fg-3" title={meta.join(" · ")}>
          {meta.join(" · ")}
        </div>
      </div>
      <IconButton icon={TrashIcon} label="Delete for good" size="sm" className="opacity-0 focus-visible:opacity-100 group-hover:opacity-100 hover:!text-danger" onClick={() => onPurge(item)} />
      <Button variant="outline" size="sm" onClick={restore} className="group/back">
        <Icon icon={ArrowCounterClockwiseIcon} size={14} className="archive-turn text-fg-2" />
        Restore
      </Button>
      <Menu
        open={ctx.open}
        onClose={ctx.close}
        anchor={ctx.anchor}
        point={ctx.point}
        items={[
          { label: "Restore", icon: ArrowCounterClockwiseIcon, onSelect: restore },
          { separator: true, label: "" },
          { label: "Delete for good…", icon: TrashIcon, danger: true, onSelect: () => onPurge(item) },
        ]}
      />
    </div>
  );
}

type Asking = { item: ArchiveItem; also: number } | "all";

function ConfirmDialog({ asking, total, onClose, onConfirm }: { asking: Asking | null; total: number; onClose: () => void; onConfirm: () => void }) {
  const item = asking && asking !== "all" ? asking.item : null;
  const contents = item ? contentsOf(item) : "";
  return (
    <Dialog open={!!asking} onClose={onClose} title={item ? "Delete for good?" : "Empty the archive?"} className="!w-[400px]">
      <div className="px-5 pb-4 pt-1.5">
        <p className="text-pretty text-base leading-relaxed text-fg-2">
          {item ? (
            <>
              <span className="font-medium text-fg" dir="auto">
                <InlineMarkdown source={previewLine(nameOf(item)).slice(0, 120)} />
              </span>
              {contents && ` goes with its ${contents}`}
              {asking !== "all" && !!asking?.also && `${contents ? ", and" : " goes with"} ${plural(asking.also, "thing")} you deleted from it earlier`}
              {contents || (asking !== "all" && asking?.also) ? ". " : " leaves YEX on every device. "}
            </>
          ) : (
            `${plural(total, "thing")} will leave YEX on every device. `
          )}
          This can't be undone.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button autoFocus onClick={onClose}>
            {item ? "Keep" : "Keep all"}
          </Button>
          <Button variant="solid" className="btn-glass-danger" onClick={onConfirm}>
            {item ? "Delete for good" : `Delete all ${total}`}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

export default function ArchivePage() {
  const { data, isLoading } = useArchive();
  const items = useMemo(() => data ?? [], [data]);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<EntityName | "all">("all");
  const [shown, setShown] = useState(PAGE);
  const [asking, setAsking] = useState<Asking | null>(null);

  const kinds = ORDER.filter((k) => items.some((i) => i.entity === k));
  const kind = picked !== "all" && kinds.includes(picked) ? picked : "all";
  const needle = q.trim().toLowerCase();
  const found = items.filter((i) => (kind === "all" || i.entity === kind) && (!needle || `${nameOf(i)} ${i.subject ?? ""} ${KINDS[i.entity].one}`.toLowerCase().includes(needle)));
  const groups = new Map<string, ArchiveItem[]>();
  for (const i of found.slice(0, shown)) {
    const day = toDateStr(new Date(i.deleted_at));
    groups.set(day, [...(groups.get(day) ?? []), i]);
  }

  const restore = useArchiveChange(
    (i) => backend().restore(i.entity, i.id),
    (i, other) => i.needs.some((n) => n.id === other.id),
  );
  const purge = useArchiveChange(
    (i) => backend().purge(i.entity, i.id),
    (i, other) => other.needs.some((n) => n.id === i.id),
  );

  const onRestore = async (i: ArchiveItem) => {
    play("untick");
    const row = (await restore.mutateAsync(i)) as unknown as Record<string, unknown>;
    const parents = listed(i.needs.map((n) => previewLine(n.title) || KINDS[n.entity].one.toLowerCase()));
    toast(`${KINDS[i.entity].one} restored${parents ? `, and ${parents} with it` : ""}`, { action: { label: "Open", run: () => open(i.entity, i.id, row) } });
  };
  const onConfirm = async () => {
    const what = asking;
    setAsking(null);
    if (what === "all") {
      try {
        await backend().emptyArchive();
      } catch (e) {
        toast(String(e), { tone: "danger" });
      }
      void invalidateAll();
    } else if (what) purge.mutate(what.item);
  };

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Settings", route: ["settings"] }, { label: "Archive" }]}
        actions={
          <Button size="sm" className="hover:!bg-danger-soft hover:!text-danger" disabled={!items.length} onClick={() => setAsking("all")}>
            Empty archive
          </Button>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[780px] px-8 pb-16 pt-3">
          {!isLoading && items.length === 0 ? (
            <div className="anim-rise pt-[12vh]">
              <Empty icon={ArchiveIcon} tint="sand" title="The archive is empty" hint="Anything you delete waits here for 30 days, so an accident is never the end of it." />
            </div>
          ) : (
            <>
              <h2 className="font-quote text-[26px] font-semibold leading-tight tracking-[-0.02em]">Nothing here is gone yet.</h2>
              <p className="mt-1 text-base text-fg-3">Whatever you delete waits here for 30 days, then goes for good.</p>
              <div className="mb-5 mt-5 flex items-center gap-2">
                <div className="relative flex-1">
                  <Icon icon={MagnifyingGlassIcon} size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-4" />
                  <Input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setQ("")} placeholder="Search the archive…" className="pl-9" />
                </div>
                <Select
                  value={kind}
                  onChange={setPicked}
                  align="end"
                  className="!h-8 !rounded-[10px] bg-surface !px-3 shadow-raised"
                  render={(o) => (
                    <>
                      {o?.icon && <Icon icon={o.icon} size={14} className="text-fg-2" />}
                      {o?.label}
                      <Icon icon={CaretDownIcon} size={12} className="text-fg-3" />
                    </>
                  )}
                  options={[{ value: "all", label: "Everything" }, ...kinds.map((k) => ({ value: k, label: KINDS[k].many, icon: KINDS[k].icon }))]}
                />
              </div>
              <MotionList key={`${kind}-${needle}-${isLoading}`} clip={false}>
                {[...groups].map(([day, rows]) => (
                  <section key={day} className="pb-5">
                    <div className="flex h-8 items-center justify-between px-3 text-xs font-semibold text-fg-3">
                      {relativeDay(day)}
                      <DaysLeft days={Math.min(...rows.map((r) => r.days_left))} />
                    </div>
                    <Card className="p-1.5">
                      <MotionList>
                        {rows.map((i) => (
                          <Row key={i.id} item={i} onRestore={onRestore} onPurge={(item) => setAsking({ item, also: items.filter((o) => o.needs.some((n) => n.id === item.id)).length })} />
                        ))}
                      </MotionList>
                    </Card>
                  </section>
                ))}
              </MotionList>
              {found.length > shown && (
                <div className="flex justify-center">
                  <Button variant="outline" size="sm" onClick={() => setShown((n) => n + PAGE)}>
                    Show {Math.min(PAGE, found.length - shown)} more
                  </Button>
                </div>
              )}
              {!isLoading && found.length === 0 && <div className="anim-fade py-10 text-center text-sm text-fg-3">Nothing in the archive matches.</div>}
            </>
          )}
        </div>
      </div>
      <ConfirmDialog asking={asking} total={items.length} onClose={() => setAsking(null)} onConfirm={onConfirm} />
    </>
  );
}
