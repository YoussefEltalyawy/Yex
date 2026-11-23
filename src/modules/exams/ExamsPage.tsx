import { Add01Icon, ArrowRight01Icon, Calendar03Icon, Cancel01Icon, CheckListIcon, Leaf01Icon, Target02Icon } from "@hugeicons/core-free-icons";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PageHeader } from "@/app/PageHeader";
import { addDays, countdown, daysUntil, fmtMonthDay, parseDate, relativeDay, toDateStr, today, weekStart } from "@/lib/dates";
import { useList, useUpdate } from "@/lib/query";
import { useApp } from "@/lib/store";
import type { Exam, Subject } from "@/lib/types";
import { cn, EXAM_KINDS, pct, plural } from "@/lib/utils";
import type { PageProps } from "@/modules/types";
import { Button, Card, Empty, Icon } from "@/ui/core";
import { SubjectBadge } from "@/ui/icons";
import { Check, Segmented, Select } from "@/ui/overlay";
import { ExamDetail } from "./ExamDetail";
import { ExamDialog } from "./ExamDialog";
import { ExamRow } from "./ExamRow";
import { MonthCalendar } from "./MonthCalendar";
import { type KindFilter, LogScoreButton, matchesKind, needsScore, PrepareButton, scoreTint } from "./parts";

const setParams = (params: Record<string, string>) => useApp.getState().navigate("exams", params, { replace: true });

function CardTitle({ title, sub, action }: { title: string; sub?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center gap-2 px-4 pb-1.5 pt-3.5">
      <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-fg">{title}</h2>
      {sub != null && <span className="text-xs text-fg-3 tabular">{sub}</span>}
      <div className="flex-1" />
      {action}
    </div>
  );
}

const monthShort = new Intl.DateTimeFormat("en", { month: "short" });
const weekdayLong = new Intl.DateTimeFormat("en", { weekday: "long" });

function UrgencyBadge({ date, time }: { date: string; time: string | null }) {
  const n = daysUntil(date);
  const label =
    n === 0
      ? time
        ? `Today · ${time}`
        : "Today"
      : n === 1
        ? time
          ? `Tomorrow · ${time}`
          : "Tomorrow"
        : `In ${n} days${time ? ` · ${time}` : ""}`;
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center gap-1.5 rounded-md px-2 text-xs font-semibold tabular",
        n === 0
          ? "bg-danger-soft text-danger"
          : n === 1
            ? "bg-accent-soft text-accent"
            : n <= 3
              ? "tint-butter tint-bg tint-text"
              : "bg-selected text-fg-2",
      )}
    >
      <span className={cn("size-1.5 rounded-full", n === 0 ? "bg-danger" : n === 1 ? "bg-accent" : n <= 3 ? "bg-[var(--butter)]" : "bg-fg-3")} />
      {label}
    </span>
  );
}

function NextUp({ exam, subject, defaultMax, onOpen }: { exam: Exam; subject?: Subject; defaultMax?: number | null; onOpen: () => void }) {
  const { data: tasks = [] } = useList("task", { filter: { exam_id: exam.id }, order_by: "done, position, created_at" });
  const updateTask = useUpdate("task");
  const done = tasks.filter((t) => t.done).length;
  const d = parseDate(exam.date);
  const color = subject?.color ?? "sand";

  return (
    <Card
      onClick={onOpen}
      className={cn("anim-rise lift mb-5 overflow-hidden p-5", `tint-${color}`)}
      style={{ animationDelay: "30ms" }}
    >
      <div className="flex items-start gap-4">
        {/* Craft-style calendar tear-off sheet */}
        <div className="flex w-[76px] shrink-0 flex-col overflow-hidden rounded-xl bg-surface-2 text-center shadow-[inset_0_0_0_1px_var(--color-stroke)]">
          <div className="tint-bg py-1 text-[10px] font-bold uppercase tracking-[0.1em] tint-text">
            {monthShort.format(d)}
          </div>
          <div className="py-2">
            <div className="font-quote text-[30px] font-semibold leading-none tracking-[-0.03em] text-fg tabular">
              {d.getDate()}
            </div>
            <div className="mt-1 text-[11px] font-medium text-fg-3">{weekdayLong.format(d).slice(0, 3)}</div>
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <UrgencyBadge date={exam.date} time={exam.time} />
            <span className="inline-flex h-5 items-center rounded-md bg-hover px-1.5 text-xs font-medium text-fg-2">
              {EXAM_KINDS[exam.kind]}
            </span>
            {subject && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-fg-2">
                <SubjectBadge icon={subject.icon} color={subject.color} size={14} />
                {subject.name}
              </span>
            )}
          </div>

          <h2 className="mt-2 truncate font-quote text-[24px] font-semibold leading-tight tracking-[-0.02em] text-fg" dir="auto">
            {exam.title}
          </h2>

          {exam.scope && (
            <div className="mt-2.5 rounded-lg bg-surface-2 px-3 py-2 text-sm leading-relaxed text-fg-2 shadow-[inset_0_0_0_1px_var(--color-stroke)]" dir="auto">
              <span className="mr-1.5 text-xs font-semibold text-fg-3">Scope:</span>
              {exam.scope}
            </div>
          )}
        </div>
      </div>

      {tasks.length > 0 && (
        <div className="mt-4 rounded-xl bg-surface-2/70 px-3 py-2 shadow-[inset_0_0_0_1px_var(--color-stroke)]" onClick={(e) => e.stopPropagation()}>
          <div className="mb-1 flex items-center justify-between px-1 text-xs font-medium text-fg-3">
            <span className="flex items-center gap-1.5">
              <Icon icon={CheckListIcon} size={13} /> Prep checklist
            </span>
            <span className="tabular">{done}/{tasks.length}</span>
          </div>
          <div className="space-y-0.5">
            {tasks.slice(0, 3).map((t) => (
              <div key={t.id} className="flex items-center gap-2.5 rounded-lg px-1 py-1 text-sm hover:bg-hover">
                <Check checked={t.done} priority={t.priority} size={16} onChange={(v) => updateTask.mutate({ id: t.id, patch: { done: v } })} />
                <span className={cn("min-w-0 flex-1 truncate", t.done && "text-fg-3 line-through")} dir="auto">
                  {t.title}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="mt-4 flex items-center gap-2 border-t border-stroke pt-3.5" onClick={(e) => e.stopPropagation()}>
        <PrepareButton exam={exam} variant="solid" size="sm" />
        <LogScoreButton exam={exam} defaultMax={defaultMax} variant="outline" size="sm" />
        <div className="flex-1" />
        <Button size="sm" variant="ghost" iconRight={ArrowRight01Icon} onClick={onOpen} className="text-fg-3">
          Details
        </Button>
      </div>
    </Card>
  );
}

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const w = 88;
  const h = 22;
  const lo = Math.min(...values, 50);
  const hi = Math.max(...values, 100);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * (w - 4) + 2, h - 2 - ((v - lo) / (hi - lo || 1)) * (h - 4)]);
  const last = pts.at(-1)!;
  return (
    <svg width={w} height={h} className="overflow-visible text-fg-4">
      <polyline points={pts.map((p) => p.join(",")).join(" ")} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r={2.5} className={cn("tint-solid", `tint-${scoreTint(values.at(-1)!)}`)} fill="var(--tint)" stroke="var(--tint-fg)" strokeWidth={1} />
    </svg>
  );
}

function MetricTile({ label, value, sub, tint }: { label: string; value: ReactNode; sub?: ReactNode; tint?: string }) {
  return (
    <div className="px-3.5 py-3">
      <div className="text-xs text-fg-3">{label}</div>
      <div className={cn("mt-0.5 text-xl font-semibold leading-tight tracking-[-0.02em] tabular", tint && `tint-${tint} tint-text`)}>{value}</div>
      {sub && <div className="mt-0.5 truncate text-2xs text-fg-4">{sub}</div>}
    </div>
  );
}

export default function ExamsPage({ params }: PageProps) {
  const { data: exams = [], isLoading } = useList("exam", { order_by: "date, time" });
  const { data: subjectList = [] } = useList("subject", { filter: { archived: false }, order_by: "position" });
  const [subjectFilter, setSubjectFilter] = useState("all");
  const [kind, setKind] = useState<KindFilter>("all");
  const [day, setDay] = useState<string | null>(null);
  const [showAllPast, setShowAllPast] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);

  const subjects = useMemo(() => Object.fromEntries(subjectList.map((s) => [s.id, s])), [subjectList]);
  const selectedId = params.exam;
  const creating = !!params.new;
  const selected = exams.find((e) => e.id === selectedId);

  const open = useCallback((id: string) => setParams({ exam: id }), []);
  const closePanel = useCallback(() => setParams({}), []);
  const closeDialog = useCallback(() => setParams(selectedId ? { exam: selectedId } : {}), [selectedId]);

  useEffect(() => {
    if (!selectedId || creating) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && !useApp.getState().paletteOpen && closePanel();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [selectedId, creating, closePanel]);

  const filtered = useMemo(() => exams.filter((e) => (subjectFilter === "all" || e.subject_id === subjectFilter) && matchesKind(e.kind, kind)), [exams, subjectFilter, kind]);
  const t = today();
  const visible = day ? filtered.filter((e) => e.date === day) : filtered;
  const upcoming = visible.filter((e) => e.status === "upcoming" && e.date >= t);
  const pendingList = visible.filter(needsScore).sort((a, b) => b.date.localeCompare(a.date));
  const past = visible
    .filter((e) => !(e.status === "upcoming" && e.date >= t) && !needsScore(e))
    .sort((a, b) => (b.date + (b.time ?? "")).localeCompare(a.date + (a.time ?? "")));
  const hero = day ? undefined : upcoming[0];
  const rest = day ? upcoming : upcoming.slice(1);

  const ws = weekStart();
  const thisWeekEnd = toDateStr(addDays(ws, 7));
  const nextWeekEnd = toDateStr(addDays(ws, 14));
  const groups: [string, Exam[]][] = (
    [
      ["This week", rest.filter((e) => e.date < thisWeekEnd)],
      ["Next week", rest.filter((e) => e.date >= thisWeekEnd && e.date < nextWeekEnd)],
      ["Later", rest.filter((e) => e.date >= nextWeekEnd)],
    ] as [string, Exam[]][]
  ).filter(([, xs]) => xs.length);

  const scored = filtered.filter((e) => e.status === "done" && pct(e.score, e.max_score) != null).sort((a, b) => a.date.localeCompare(b.date));
  const pcts = scored.map((e) => pct(e.score, e.max_score)!);
  const avg = pcts.length ? Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length) : null;
  const best = scored.reduce<Exam | null>((b, e) => (!b || pct(e.score, e.max_score)! > pct(b.score, b.max_score)! ? e : b), null);
  const pendingCount = filtered.filter(needsScore).length;
  const allUpcoming = filtered.filter((e) => e.status === "upcoming" && e.date >= t);
  const thisWeek = allUpcoming.filter((e) => e.date < thisWeekEnd).length;
  const recent = pcts.slice(-3);
  const before = pcts.slice(-6, -3);
  const trend = recent.length && before.length ? Math.round(recent.reduce((a, b) => a + b, 0) / recent.length - before.reduce((a, b) => a + b, 0) / before.length) : null;

  const defaultMax = (e: Exam) =>
    [...exams].reverse().find((x) => x.max_score != null && x.kind === e.kind && x.subject_id === e.subject_id)?.max_score ??
    [...exams].reverse().find((x) => x.max_score != null && x.kind === e.kind)?.max_score ??
    null;

  const pickDay = (d: string | null) => {
    setDay(d);
    scroller.current?.scrollTo({ top: 0, behavior: "smooth" });
  };

  const summary = [
    allUpcoming.length ? `${allUpcoming.length} upcoming` : "Nothing scheduled",
    allUpcoming[0] && `next ${countdown(allUpcoming[0].date)}`,
    pendingCount > 0 && `${plural(pendingCount, "score")} to log`,
    avg != null && `averaging ${avg}%`,
  ].filter(Boolean);

  const row = (e: Exam, isPast = false) => (
    <ExamRow key={e.id} exam={e} subject={e.subject_id ? subjects[e.subject_id] : undefined} selected={e.id === selectedId} onOpen={() => open(e.id)} defaultMax={defaultMax(e)} past={isPast} />
  );
  const pastShown = showAllPast || day ? past : past.slice(0, 8);

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Quizzes & trials" }]}
        onAdd={() => setParams({ ...(selectedId ? { exam: selectedId } : {}), new: "1" })}
        addLabel="New quiz or trial"
        actions={
          <>
            <Select
              value={subjectFilter}
              onChange={setSubjectFilter}
              align="end"
              options={[{ value: "all", label: "All subjects" }, ...subjectList.map((s) => ({ value: s.id, label: s.name, lead: <SubjectBadge icon={s.icon} color={s.color} size={16} /> }))]}
              className={cn(subjectFilter !== "all" && "bg-hover")}
            />
            <Segmented
              size="sm"
              value={kind}
              onChange={setKind}
              className="mx-1"
              options={[
                { value: "all", label: "All" },
                { value: "quiz", label: "Quizzes" },
                { value: "trial", label: "Trials" },
                { value: "other", label: "Other" },
              ]}
            />
            <Button variant="solid" size="sm" icon={Add01Icon} onClick={() => setParams({ ...(selectedId ? { exam: selectedId } : {}), new: "1" })}>
              New
            </Button>
          </>
        }
      />
      <div className="flex min-h-0 flex-1">
        <div ref={scroller} className="@container min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex max-w-[1080px] gap-6 px-8 pb-16 pt-2">
            <div className="min-w-0 flex-1">
              <div className="anim-rise mb-4">
                <p className="text-sm text-fg-3">{summary.join("  ·  ")}</p>
              </div>

              {!isLoading && exams.length === 0 ? (
                <Card className="anim-rise">
                  <Empty
                    icon={Calendar03Icon}
                    tint="lilac"
                    title="No quizzes or trials yet"
                    hint="Schedule upcoming quizzes and trials to track countdowns, build prep checklists, and keep a score record."
                    action={
                      <Button variant="solid" icon={Add01Icon} onClick={() => setParams({ new: "1" })}>
                        Schedule an exam
                      </Button>
                    }
                  />
                </Card>
              ) : (
                <>
                  {day && (
                    <Card className="anim-rise mb-4 flex items-center gap-2 py-2 pl-4 pr-2">
                      <Icon icon={Calendar03Icon} size={15} className="text-accent" />
                      <span className="flex-1 text-sm">
                        <span className="font-semibold">{relativeDay(day)}</span>
                        {!/\d/.test(relativeDay(day)) && <span className="text-fg-3">, {fmtMonthDay(day)}</span>}
                        <span className="text-fg-3"> · {visible.length ? plural(visible.length, "exam") : "nothing scheduled"}</span>
                      </span>
                      <Button size="xs" variant="ghost" icon={Add01Icon} onClick={() => setParams({ new: "1", ...(selectedId ? { exam: selectedId } : {}) })}>
                        Add on this day
                      </Button>
                      <Button size="xs" variant="ghost" icon={Cancel01Icon} onClick={() => pickDay(null)}>
                        Clear
                      </Button>
                    </Card>
                  )}

                  {hero ? (
                    <NextUp exam={hero} subject={hero.subject_id ? subjects[hero.subject_id] : undefined} defaultMax={defaultMax(hero)} onOpen={() => open(hero.id)} />
                  ) : (
                    !day && (
                      <Card className="anim-rise mb-5 flex items-center gap-4 px-5 py-4">
                        <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-selected text-fg-2">
                          <Icon icon={Leaf01Icon} size={19} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-[14px] font-semibold">Nothing coming up</div>
                          <div className="text-sm text-fg-3">{subjectFilter !== "all" || kind !== "all" ? "No upcoming exams match these filters." : "Enjoy the breathing room — or schedule your next quiz."}</div>
                        </div>
                        <Button variant="outline" size="sm" icon={Add01Icon} onClick={() => setParams({ new: "1" })}>
                          Schedule
                        </Button>
                      </Card>
                    )
                  )}

                  {pendingList.length > 0 && (
                    <Card className="anim-rise mb-5 pb-2" style={{ animationDelay: "50ms" }}>
                      <CardTitle title="Awaiting score" sub={pendingList.length} />
                      <div className="px-2">{pendingList.map((e) => row(e, true))}</div>
                    </Card>
                  )}

                  {groups.map(([label, xs], i) => (
                    <Card key={label} className="anim-rise mb-5 pb-2" style={{ animationDelay: `${60 + i * 30}ms` }}>
                      <CardTitle title={label} sub={xs.length} />
                      <div className="px-2">{xs.map((e) => row(e))}</div>
                    </Card>
                  ))}

                  {(past.length > 0 || !day) && (
                    <Card className="anim-rise pb-2" style={{ animationDelay: "140ms" }}>
                      <CardTitle
                        title="Past scores"
                        sub={past.length || undefined}
                        action={
                          pcts.length > 1 && !day ? (
                            <span className="flex items-center gap-2.5">
                              <Sparkline values={pcts.slice(-12)} />
                              {trend != null && trend !== 0 && (
                                <span className={cn("text-xs font-semibold tabular", trend > 0 ? "tint-mint tint-text" : "tint-rose tint-text")}>
                                  {trend > 0 ? "↑" : "↓"} {Math.abs(trend)}%
                                </span>
                              )}
                            </span>
                          ) : undefined
                        }
                      />
                      {past.length ? (
                        <div className="px-2">
                          {pastShown.map((e) => row(e, true))}
                          {past.length > pastShown.length && (
                            <button onClick={() => setShowAllPast(true)} className="mt-1 flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-fg-3 hover:bg-hover hover:text-fg-2">
                              <Icon icon={ArrowRight01Icon} size={12} />
                              Show {past.length - pastShown.length} more
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="mx-4 mb-2 mt-1 flex items-center gap-3 rounded-xl bg-selected px-4 py-3.5 text-sm text-fg-3">
                          <Icon icon={Target02Icon} size={16} className="shrink-0 text-fg-4" />
                          <span>Scores you log after each quiz or trial will build your grade history here.</span>
                        </div>
                      )}
                    </Card>
                  )}
                </>
              )}
            </div>

            <aside className={cn("hidden w-[280px] shrink-0", selected ? "@min-[940px]:block" : "@min-[760px]:block")}>
              <div className="sticky top-2 space-y-4">
                <Card className="anim-rise p-3.5" style={{ animationDelay: "60ms" }}>
                  <MonthCalendar exams={filtered} subjects={subjects} day={day} onDay={pickDay} />
                </Card>
                {filtered.length > 0 && (
                  <Card className="anim-rise grid grid-cols-2 divide-x divide-y divide-stroke overflow-hidden" style={{ animationDelay: "90ms" }}>
                    <MetricTile label="Upcoming" value={allUpcoming.length} sub={thisWeek ? `${thisWeek} this week` : "none this week"} />
                    <MetricTile label="Average" value={avg != null ? `${avg}%` : "—"} sub={scored.length ? `${scored.length} graded` : "no scores yet"} tint={avg != null ? scoreTint(avg) : undefined} />
                    <MetricTile label="Best" value={best ? `${pct(best.score, best.max_score)}%` : "—"} sub={best?.title ?? "—"} tint={best ? "mint" : undefined} />
                    <MetricTile label="To log" value={pendingCount} sub={pendingCount ? "past due" : "all caught up"} tint={pendingCount ? "butter" : undefined} />
                  </Card>
                )}
              </div>
            </aside>
          </div>
        </div>
        {selected && <ExamDetail key={selected.id} exam={selected} subjects={subjectList} onClose={closePanel} />}
      </div>
      <ExamDialog
        open={creating}
        onClose={closeDialog}
        onCreated={(e) => setParams({ exam: e.id })}
        subjects={subjectList}
        exams={exams}
        defaults={{ subject_id: subjectFilter === "all" ? null : subjectFilter, kind: kind === "all" || kind === "other" ? "quiz" : kind, date: day && day >= t ? day : null }}
      />
    </>
  );
}
