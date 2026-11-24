import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Delete02Icon,
  EnergyIcon,
  ImageAdd01Icon,
  MoreHorizontalIcon,
  QuillWrite01Icon,
  Search01Icon,
  StarIcon,
} from "@hugeicons/core-free-icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { PageHeader } from "@/app/PageHeader";
import { backend } from "@/lib/backend";
import { fmtMonthDay, parseDate, relativeDay, shiftDate, today } from "@/lib/dates";
import { invalidateAll, useRemove } from "@/lib/query";
import { play } from "@/lib/sound";
import { useApp } from "@/lib/store";
import { toast } from "@/lib/toast";
import type { JournalEntry, JournalMood } from "@/lib/types";
import { cn, plural } from "@/lib/utils";
import type { PageProps } from "@/modules/types";
import { BareInput, Button, Card, Empty, Icon, IconButton, Input } from "@/ui/core";
import { Markdown } from "@/ui/Markdown";
import { Menu, Segmented, usePopover } from "@/ui/overlay";
import { RichEditor, type RichEditorHandle } from "@/ui/RichEditor";
import { DayFootprintCard, FootprintPills, JournalCalendar, MOOD_META, useJournalData, WRITING_PROMPTS } from "./parts";

type View = "day" | "timeline";

const setParams = (params: Record<string, string>) => useApp.getState().navigate("journal", params, { replace: true });
const fullDayFmt = new Intl.DateTimeFormat("en", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
const monthYearFmt = new Intl.DateTimeFormat("en", { month: "long", year: "numeric" });
const shortWeekday = new Intl.DateTimeFormat("en", { weekday: "short" });

/* ---------------- Day Editor Pane ---------------- */

function DayEditorPane({
  date,
  entry,
  onSelectDate,
  fp,
  bySubject,
  byPillar,
}: {
  date: string;
  entry?: JournalEntry;
  onSelectDate: (d: string) => void;
  fp: ReturnType<ReturnType<typeof useJournalData>["footprintFor"]>;
  bySubject: ReturnType<typeof useJournalData>["bySubject"];
  byPillar: ReturnType<typeof useJournalData>["byPillar"];
}) {
  const editorRef = useRef<RichEditorHandle>(null);
  const menu = usePopover();
  const remove = useRemove("journal_entry", "Journal entry");
  const [title, setTitle] = useState(entry?.title ?? "");
  const [highlight, setHighlight] = useState(entry?.highlight ?? "");
  const [saved, setSaved] = useState(false);

  // Serialize lazy row creation so rapid edits on a brand-new day never create duplicate rows.
  const entryIdRef = useRef<string | null>(entry?.id ?? null);
  const creatingRef = useRef<Promise<JournalEntry> | null>(null);

  useEffect(() => {
    entryIdRef.current = entry?.id ?? null;
    creatingRef.current = null;
    setTitle(entry?.title ?? "");
    setHighlight(entry?.highlight ?? "");
  }, [date, entry?.id, entry?.title, entry?.highlight]);

  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(false), 2200);
    return () => clearTimeout(t);
  }, [saved]);

  const upsert = async (patch: Partial<JournalEntry>) => {
    try {
      if (entryIdRef.current) {
        await backend().update("journal_entry", entryIdRef.current, patch);
      } else {
        if (!creatingRef.current) {
          creatingRef.current = backend().create("journal_entry", { date, ...patch });
          const created = await creatingRef.current;
          entryIdRef.current = created.id;
        } else {
          const created = await creatingRef.current;
          entryIdRef.current = created.id;
          await backend().update("journal_entry", created.id, patch);
        }
      }
      await invalidateAll();
      setSaved(true);
    } catch (err) {
      toast(String(err), { tone: "danger" });
    }
  };

  const td = today();
  const dObj = parseDate(date);
  const isToday = date === td;
  const contentEmpty = !entry?.content?.trim();

  const applyPrompt = (template: string) => {
    const next = (entry?.content ? `${entry.content.trim()}\n\n` : "") + template;
    void upsert({ content: next });
  };

  return (
    <div className="mx-auto max-w-[780px] px-8 pb-24 pt-2">
      {/* Date Navigation Bar */}
      <div className="mb-4 flex items-center gap-1.5">
        <IconButton icon={ArrowLeft01Icon} label="Previous day" size="sm" onClick={() => onSelectDate(shiftDate(date, -1))} />
        <IconButton icon={ArrowRight01Icon} label="Next day" size="sm" onClick={() => onSelectDate(shiftDate(date, 1))} />
        <span className="ml-1 text-sm font-medium text-fg-2">{fullDayFmt.format(dObj)}</span>
        {isToday ? (
          <span className="ml-1.5 rounded-md bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent">Today</span>
        ) : (
          <span className="ml-1 text-xs text-fg-4">· {relativeDay(date)}</span>
        )}
        <div className="flex-1" />
        <span className={cn("mr-1 text-xs text-fg-4 transition-opacity duration-500", saved ? "opacity-100" : "opacity-0")}>Saved</span>
        <Button size="xs" variant="ghost" icon={ImageAdd01Icon} onClick={() => editorRef.current?.openImagePicker()}>
          Add image
        </Button>
        <button
          type="button"
          title={entry?.pinned ? "Starred day" : "Star this day"}
          onClick={() => {
            play("toggle");
            void upsert({ pinned: !entry?.pinned });
          }}
          className={cn(
            "grid size-7 place-items-center rounded-md transition-colors hover:bg-hover",
            entry?.pinned ? "tint-butter tint-text" : "text-fg-3",
          )}
        >
          <Icon icon={StarIcon} size={15} strokeWidth={entry?.pinned ? 2.4 : 1.7} />
        </button>
        {entry && (
          <>
            <IconButton ref={menu.ref} icon={MoreHorizontalIcon} label="Entry options" size="sm" onClick={menu.toggle} />
            <Menu
              open={menu.open}
              onClose={menu.close}
              anchor={menu.ref}
              align="end"
              items={[
                {
                  label: entry.pinned ? "Remove star" : "Star this day",
                  icon: StarIcon,
                  onSelect: () => void upsert({ pinned: !entry.pinned }),
                },
                { separator: true, label: "" },
                {
                  label: "Delete entry",
                  icon: Delete02Icon,
                  danger: true,
                  onSelect: () => remove.mutate(entry.id),
                },
              ]}
            />
          </>
        )}
      </div>

      {/* Headline + Mood & Energy */}
      <div className="mb-5">
        <BareInput
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => (title.trim() || null) !== (entry?.title ?? null) && void upsert({ title: title.trim() || null })}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          placeholder={isToday ? "Give today a headline…" : `Headline for ${fmtMonthDay(date)}…`}
          className="font-quote text-[30px] font-semibold leading-tight tracking-[-0.02em] text-fg placeholder:text-fg-4/65"
        />

        <div className="mt-3 flex flex-wrap items-center gap-3">
          {/* Mood selector */}
          <div className="flex items-center gap-1">
            {(Object.keys(MOOD_META) as JournalMood[]).map((m) => {
              const meta = MOOD_META[m];
              const active = entry?.mood === m;
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    play("click");
                    void upsert({ mood: active ? null : m });
                  }}
                  className={cn(
                    "inline-flex h-7 items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors",
                    active ? cn("tint-bg tint-text font-semibold", `tint-${meta.tint}`) : "text-fg-3 hover:bg-hover hover:text-fg-2",
                  )}
                >
                  <Icon icon={meta.icon} size={13} />
                  {meta.label}
                </button>
              );
            })}
          </div>

          <span className="h-3.5 w-px bg-stroke" />

          {/* 1-5 Energy meter */}
          <div className="flex items-center gap-1.5" title="Energy level (1–5)">
            <Icon icon={EnergyIcon} size={13} className="text-fg-4" />
            <span className="mr-0.5 text-xs text-fg-3">Energy</span>
            {[1, 2, 3, 4, 5].map((lvl) => {
              const lit = (entry?.energy ?? 0) >= lvl;
              return (
                <button
                  key={lvl}
                  type="button"
                  aria-label={`Energy ${lvl}`}
                  onClick={() => {
                    play("click");
                    void upsert({ energy: entry?.energy === lvl ? null : lvl });
                  }}
                  className="grid size-5 place-items-center rounded hover:bg-hover"
                >
                  <span className={cn("h-2.5 w-1.5 rounded-full transition-colors", lit ? "bg-accent" : "bg-fg-4/35")} />
                </button>
              );
            })}
          </div>
        </div>

        {/* One-line highlight */}
        <div className="mt-3 flex items-center gap-2 rounded-xl bg-surface px-3.5 py-2 shadow-card">
          <span className="shrink-0 text-2xs font-bold uppercase tracking-[0.08em] text-fg-3">Highlight</span>
          <BareInput
            value={highlight}
            onChange={(e) => setHighlight(e.target.value)}
            onBlur={() => (highlight.trim() || null) !== (entry?.highlight ?? null) && void upsert({ highlight: highlight.trim() || null })}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            placeholder="One sentence you want to remember from this day…"
            className="text-sm text-fg"
          />
        </div>
      </div>

      {/* Automatic Day Footprint */}
      <DayFootprintCard fp={fp} bySubject={bySubject} byPillar={byPillar} />

      {/* Main Journal Writing Sheet */}
      <Card className="p-6">
        <RichEditor
          ref={editorRef}
          key={date}
          value={entry?.content}
          onChange={(content) => void upsert({ content: content.trim() ? content : null })}
          placeholder="Write freely about your day — thoughts, lessons, how study felt, or paste photos & screenshots…"
          className="min-h-[340px]"
        />

        {contentEmpty && (
          <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-stroke pt-3">
            <span className="mr-1 text-2xs font-medium text-fg-4">Prompts:</span>
            {WRITING_PROMPTS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => applyPrompt(p.template)}
                className="rounded-lg bg-surface-2 px-2.5 py-1 text-xs text-fg-3 transition-colors hover:bg-hover hover:text-fg-2"
              >
                + {p.label}
              </button>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

/* ---------------- Timeline Card ---------------- */

function TimelineEntryCard({
  entry,
  fp,
  onOpenDay,
}: {
  entry: JournalEntry;
  fp: ReturnType<ReturnType<typeof useJournalData>["footprintFor"]>;
  onOpenDay: () => void;
}) {
  const d = parseDate(entry.date);
  const mood = entry.mood ? MOOD_META[entry.mood] : null;

  return (
    <Card className="anim-rise p-5">
      <div className="flex items-start gap-4">
        <button
          onClick={onOpenDay}
          className="flex w-[62px] shrink-0 flex-col items-center rounded-xl bg-selected py-2 text-center transition-colors hover:bg-hover"
        >
          <span className="text-2xs font-semibold uppercase text-fg-3">{shortWeekday.format(d)}</span>
          <span className="font-quote text-[24px] font-semibold leading-tight text-fg tabular">{d.getDate()}</span>
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-fg-3">
            <button onClick={onOpenDay} className="font-medium text-fg-2 hover:underline">
              {relativeDay(entry.date)}
            </button>
            {mood && (
              <span className={cn("inline-flex h-5 items-center gap-1 rounded-md px-1.5 font-semibold tint-bg tint-text", `tint-${mood.tint}`)}>
                <Icon icon={mood.icon} size={11} /> {mood.label}
              </span>
            )}
            {entry.energy != null && <span className="tabular">Energy {entry.energy}/5</span>}
            {entry.pinned && (
              <span className="inline-flex items-center gap-1 tint-butter tint-text font-medium">
                <Icon icon={StarIcon} size={12} /> Starred
              </span>
            )}
          </div>

          <button onClick={onOpenDay} className="mt-1 block text-left">
            <h3 className="font-quote text-[21px] font-semibold leading-snug text-fg hover:text-accent" dir="auto">
              {entry.title || fmtMonthDay(entry.date)}
            </h3>
          </button>

          {entry.highlight && (
            <div className="mt-2 rounded-lg bg-surface-2 px-3 py-2 text-sm italic text-fg-2 shadow-[inset_0_0_0_1px_var(--color-stroke)]" dir="auto">
              “{entry.highlight}”
            </div>
          )}

          {entry.content && (
            <div className="mt-3 text-fg-2">
              <Markdown source={entry.content} />
            </div>
          )}

          <FootprintPills fp={fp} />
        </div>
      </div>
    </Card>
  );
}

/* ---------------- Main Journal Page ---------------- */

export default function JournalPage({ params }: PageProps) {
  const view: View = params.view === "timeline" ? "timeline" : "day";
  const selectedDate = params.date || today();
  const [starredOnly, setStarredOnly] = useState(false);
  const [search, setSearch] = useState("");

  const { entries, bySubject, byPillar, activityDates, footprintFor } = useJournalData();

  const entriesByDate = useMemo(() => Object.fromEntries(entries.map((e) => [e.date, e])), [entries]);
  const writtenEntries = useMemo(
    () => entries.filter((e) => e.title?.trim() || e.content?.trim() || e.highlight?.trim() || e.pinned),
    [entries],
  );

  const sidebarEntries = useMemo(
    () => (starredOnly ? writtenEntries.filter((e) => e.pinned) : writtenEntries),
    [writtenEntries, starredOnly],
  );

  const timelineGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = sidebarEntries.filter(
      (e) =>
        !q ||
        (e.title ?? "").toLowerCase().includes(q) ||
        (e.content ?? "").toLowerCase().includes(q) ||
        (e.highlight ?? "").toLowerCase().includes(q),
    );
    const out: [string, JournalEntry[]][] = [];
    for (const e of list) {
      const label = monthYearFmt.format(parseDate(e.date));
      const last = out.at(-1);
      if (last && last[0] === label) last[1].push(e);
      else out.push([label, [e]]);
    }
    return out;
  }, [sidebarEntries, search]);

  const selectDate = (d: string) => setParams({ date: d });

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Journal" }]}
        actions={
          <>
            { selectedDate !== today() && view === "day" && (
              <Button size="sm" variant="ghost" onClick={() => selectDate(today())}>
                Jump to today
              </Button>
            )}
            <Segmented<View>
              size="sm"
              value={view}
              onChange={(v) => setParams(v === "timeline" ? { view: "timeline" } : { date: selectedDate })}
              options={[
                { value: "day", label: "Daily page" },
                { value: "timeline", label: `Journey${writtenEntries.length ? ` (${writtenEntries.length})` : ""}` },
              ]}
            />
          </>
        }
      />

      {view === "day" ? (
        <div className="flex min-h-0 flex-1">
          {/* Left Calendar & Entries Rail */}
          <aside className="hidden w-[284px] shrink-0 flex-col border-r border-stroke px-4 pb-6 pt-1 lg:flex">
            <Card className="p-3">
              <JournalCalendar
                selectedDate={selectedDate}
                onSelectDate={selectDate}
                entriesByDate={entriesByDate}
                activityDates={activityDates}
              />
            </Card>

            <div className="mt-4 flex items-center justify-between px-1">
              <span className="text-xs font-semibold text-fg-3">{plural(writtenEntries.length, "entry", "entries")}</span>
              <button
                type="button"
                onClick={() => setStarredOnly((s) => !s)}
                className={cn(
                  "inline-flex h-6 items-center gap-1 rounded-md px-2 text-xs font-medium transition-colors",
                  starredOnly ? "tint-butter tint-bg tint-text" : "text-fg-3 hover:bg-hover",
                )}
              >
                <Icon icon={StarIcon} size={12} /> Starred
              </button>
            </div>

            <div className="mt-1.5 min-h-0 flex-1 space-y-1 overflow-y-auto pr-0.5">
              {sidebarEntries.map((e) => {
                const active = e.date === selectedDate;
                const mood = e.mood ? MOOD_META[e.mood] : null;
                return (
                  <button
                    key={e.id}
                    onClick={() => selectDate(e.date)}
                    className={cn(
                      "flex w-full flex-col rounded-xl px-3 py-2 text-left transition-colors",
                      active ? "bg-selected" : "hover:bg-hover",
                    )}
                  >
                    <div className="flex w-full items-center gap-1.5 text-xs text-fg-3">
                      <span className="font-semibold text-fg-2">{fmtMonthDay(e.date)}</span>
                      {mood && <span className={cn("size-1.5 rounded-full tint-solid", `tint-${mood.tint}`)} />}
                      <span className="flex-1" />
                      {e.pinned && <Icon icon={StarIcon} size={11} className="tint-butter tint-text" />}
                    </div>
                    <div className="mt-0.5 w-full truncate text-sm font-medium text-fg" dir="auto">
                      {e.title || e.highlight || (e.content ?? "").replace(/[#>*_`]/g, "").slice(0, 60) || "Untitled entry"}
                    </div>
                  </button>
                );
              })}
              {sidebarEntries.length === 0 && (
                <div className="px-2 py-6 text-center text-xs text-fg-4">
                  {starredOnly ? "No starred days yet." : "Days you write in will collect here."}
                </div>
              )}
            </div>
          </aside>

          {/* Main Day Editor */}
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
            <DayEditorPane
              key={selectedDate}
              date={selectedDate}
              entry={entriesByDate[selectedDate]}
              onSelectDate={selectDate}
              fp={footprintFor(selectedDate)}
              bySubject={bySubject}
              byPillar={byPillar}
            />
          </div>
        </div>
      ) : (
        /* Journey Timeline View */
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[780px] space-y-5 px-8 pb-24 pt-2">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Icon icon={Search01Icon} size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-4" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search your journal entries…"
                  className="pl-9"
                />
              </div>
              <Button
                size="md"
                variant={starredOnly ? "solid" : "outline"}
                icon={StarIcon}
                onClick={() => setStarredOnly((s) => !s)}
              >
                Starred
              </Button>
              <Button size="md" variant="solid" icon={QuillWrite01Icon} onClick={() => setParams({ date: today() })}>
                Write today
              </Button>
            </div>

            {timelineGroups.length === 0 ? (
              <Card>
                <Empty
                  icon={QuillWrite01Icon}
                  tint="rose"
                  title={search ? "No matching entries" : "Your journey starts today"}
                  hint="Write a few lines at the end of each day — YEX automatically attaches your focus hours, completed tasks, quizzes, and trials alongside your words."
                  action={
                    <Button variant="solid" icon={QuillWrite01Icon} onClick={() => setParams({ date: today() })}>
                      Open today's page
                    </Button>
                  }
                />
              </Card>
            ) : (
              <div className="space-y-6">
                {timelineGroups.map(([monthLabel, items]) => (
                  <section key={monthLabel} className="space-y-3">
                    <div className="px-1 text-xs font-semibold uppercase tracking-[0.08em] text-fg-3">
                      {monthLabel} · {items.length}
                    </div>
                    {items.map((e) => (
                      <TimelineEntryCard
                        key={e.id}
                        entry={e}
                        fp={footprintFor(e.date)}
                        onOpenDay={() => setParams({ date: e.date })}
                      />
                    ))}
                  </section>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
