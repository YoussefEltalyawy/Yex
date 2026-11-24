import {
  Add01Icon,
  ArrowRight01Icon,
  Award01Icon,
  Calendar03Icon,
  Compass01Icon,
  Delete02Icon,
  Edit02Icon,
  MoreHorizontalIcon,
  SparklesIcon,
  Target02Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/app/PageHeader";
import { fmtMonthDay, parseDate, relativeDay, today } from "@/lib/dates";
import { useCreate, useList, useRemove, useSetting, useUpdate } from "@/lib/query";
import { play } from "@/lib/sound";
import { useApp } from "@/lib/store";
import { toast } from "@/lib/toast";
import type { Goal, GoalHorizon, Pillar, Win } from "@/lib/types";
import { cn, groupBy, plural } from "@/lib/utils";
import type { PageProps } from "@/modules/types";
import { Button, Card, Empty, Icon, IconButton } from "@/ui/core";
import { SubjectBadge } from "@/ui/icons";
import { Markdown } from "@/ui/Markdown";
import { Check, Menu, Segmented, Select, usePopover } from "@/ui/overlay";
import { RichEditor } from "@/ui/RichEditor";
import { fmtMetricNum, GoalDialog, HORIZON_LABEL, IMPACT_META, PillarDialog, STARTER_PILLARS, WinDialog } from "./dialogs";
import { GoalDetail } from "./GoalDetail";

type View = "overview" | "goals" | "wins";

const setParams = (params: Record<string, string>) => useApp.getState().navigate("vision", params, { replace: true });

/* ---------------- Manifesto Card ---------------- */

function ManifestoCard() {
  const [manifesto, setManifesto] = useSetting<string>("vision.manifesto", "");
  const [editing, setEditing] = useState(false);

  return (
    <Card className="anim-rise relative overflow-hidden p-6">
      <div className="mb-3 flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-2xs font-bold uppercase tracking-[0.12em] text-fg-3">
          <Icon icon={Compass01Icon} size={13} /> Manifesto · North Star
        </span>
        <Button size="xs" variant={editing ? "solid" : "ghost"} icon={editing ? Tick02Icon : Edit02Icon} onClick={() => setEditing((e) => !e)}>
          {editing ? "Done" : manifesto.trim() ? "Edit" : "Write manifesto"}
        </Button>
      </div>

      {editing ? (
        <RichEditor
          value={manifesto}
          onChange={setManifesto}
          autofocus
          placeholder="Write who you are becoming — your principles, standards, and non-negotiables…"
          className="min-h-[120px] font-quote"
        />
      ) : manifesto.trim() ? (
        <div onDoubleClick={() => setEditing(true)} title="Double-click to edit">
          <Markdown source={manifesto} compact={false} className="font-quote text-[16.5px] leading-[1.72] text-fg/90" />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="w-full rounded-xl bg-selected px-5 py-6 text-left transition-colors hover:bg-hover"
        >
          <div className="font-quote text-[18px] italic text-fg-2">
            “Write the person you are becoming — articulate, strong, disciplined, independent.”
          </div>
          <div className="mt-1.5 text-xs text-fg-3">Click to write your personal manifesto & life principles</div>
        </button>
      )}
    </Card>
  );
}

/* ---------------- Goal Row (used in Pillar cards & Goals view) ---------------- */

function GoalItem({
  goal,
  pillar,
  showPillar,
  selected,
  onOpen,
  onCelebrateWin,
}: {
  goal: Goal;
  pillar?: Pillar;
  showPillar?: boolean;
  selected?: boolean;
  onOpen: () => void;
  onCelebrateWin: (g: Goal) => void;
}) {
  const update = useUpdate("goal");
  const createWin = useCreate("win");
  const achieved = goal.status === "achieved";
  const steps = goal.steps ?? [];
  const doneSteps = steps.filter((s) => s.done).length;
  const color = pillar?.color ?? "sky";

  const pct =
    goal.kind === "metric" && goal.target_value
      ? Math.max(0, Math.min(100, Math.round((goal.current_value / goal.target_value) * 100)))
      : steps.length
        ? Math.round((doneSteps / steps.length) * 100)
        : achieved
          ? 100
          : 0;

  const toggleAchieved = (done: boolean) => {
    update.mutate({ id: goal.id, patch: { status: done ? "achieved" : "active" } });
    if (done) {
      play("complete");
      toast("Goal achieved!", {
        action: {
          label: "Add to Wins",
          run: () => {
            void createWin.mutateAsync({ title: goal.title, pillar_id: goal.pillar_id, goal_id: goal.id, date: today(), impact: "milestone" });
            toast("Saved to your Wins timeline");
          },
        },
      });
    }
  };

  return (
    <div
      onClick={onOpen}
      className={cn(
        "group flex items-start gap-3 rounded-xl px-2.5 py-2 transition-colors",
        selected ? "bg-selected" : "hover:bg-hover",
      )}
    >
      <Check checked={achieved} size={17} className="mt-0.5" onChange={toggleAchieved} />

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className={cn("min-w-0 flex-1 truncate text-base font-medium", achieved && "text-fg-3 line-through")} dir="auto">
            {goal.title}
          </span>
          {goal.kind === "metric" && (
            <span className="shrink-0 text-xs font-semibold text-fg-2 tabular">
              {fmtMetricNum(goal.current_value)}
              {goal.target_value != null && <span className="font-normal text-fg-3"> / {fmtMetricNum(goal.target_value)}</span>}
              {goal.unit && <span className="ml-1 font-normal text-fg-3">{goal.unit}</span>}
            </span>
          )}
          {goal.kind === "habit" && (
            <span className="shrink-0 text-xs font-medium text-fg-3 tabular">
              {fmtMetricNum(goal.current_value)} {goal.unit || "check-ins"}
            </span>
          )}
          {goal.kind === "milestone" && steps.length > 0 && (
            <span className="shrink-0 rounded-md bg-selected px-1.5 py-0.5 text-2xs font-medium text-fg-3 tabular">
              {doneSteps}/{steps.length}
            </span>
          )}
        </div>

        {(goal.kind === "metric" || (goal.kind === "milestone" && steps.length > 0)) && !achieved && (
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-hover">
            <div className={cn("h-full rounded-full transition-[width] duration-500 ease-out", `tint-${color} tint-solid`)} style={{ width: `${pct}%` }} />
          </div>
        )}

        {(showPillar || goal.target_date || goal.horizon === "now") && (
          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-fg-3">
            {showPillar && pillar && (
              <span className="flex items-center gap-1">
                <SubjectBadge icon={pillar.icon} color={pillar.color} size={12} />
                {pillar.name}
              </span>
            )}
            <span>{HORIZON_LABEL[goal.horizon]}</span>
            {goal.target_date && (
              <span className="flex items-center gap-1">
                <Icon icon={Calendar03Icon} size={11} />
                {relativeDay(goal.target_date)}
              </span>
            )}
          </div>
        )}
      </div>

      {!achieved && (goal.kind === "metric" || goal.kind === "habit") && (
        <div className="opacity-0 transition-opacity group-hover:opacity-100" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            title={goal.kind === "habit" ? "Check in (+1)" : "Increment (+1)"}
            onClick={() => {
              play("tick");
              update.mutate({ id: goal.id, patch: { current_value: (goal.current_value ?? 0) + 1 } });
            }}
            className="inline-flex h-6 items-center gap-0.5 rounded-md bg-surface px-1.5 text-xs font-semibold text-fg-2 shadow-raised hover:text-fg"
          >
            +1
          </button>
        </div>
      )}
      {achieved && (
        <div className="opacity-0 transition-opacity group-hover:opacity-100" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            title="Log to Wins"
            onClick={() => onCelebrateWin(goal)}
            className="inline-flex h-6 items-center gap-1 rounded-md bg-surface px-1.5 text-2xs font-medium text-fg-2 shadow-raised hover:text-fg"
          >
            <Icon icon={Award01Icon} size={11} /> Win
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------------- Pillar Card ---------------- */

function PillarCard({
  pillar,
  goals,
  winsCount,
  selectedGoalId,
  onSelectGoal,
  onAddGoal,
  onEditPillar,
  onLogWin,
  delay,
}: {
  pillar: Pillar;
  goals: Goal[];
  winsCount: number;
  selectedGoalId?: string;
  onSelectGoal: (id: string) => void;
  onAddGoal: () => void;
  onEditPillar: () => void;
  onLogWin: (defaults: { title?: string; pillar_id?: string }) => void;
  delay: number;
}) {
  const menu = usePopover();
  const remove = useRemove("pillar", "Pillar");
  const active = goals.filter((g) => g.status === "active");
  const achievedCount = goals.filter((g) => g.status === "achieved").length;

  return (
    <Card className={cn("anim-rise flex flex-col p-5", `tint-${pillar.color}`)} style={{ animationDelay: `${delay}ms` }} onContextMenu={menu.openAt}>
      <div className="flex items-start gap-3">
        <SubjectBadge icon={pillar.icon} color={pillar.color} size={40} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-[15px] font-semibold tracking-[-0.01em] text-fg" dir="auto">
              {pillar.name}
            </h3>
            <div className="flex-1" />
            <span className="shrink-0 text-xs text-fg-3 tabular">
              {achievedCount > 0 ? `${achievedCount} achieved` : active.length ? plural(active.length, "goal") : ""}
              {winsCount > 0 ? `${achievedCount || active.length ? " · " : ""}${plural(winsCount, "win")}` : ""}
            </span>
            <IconButton ref={menu.ref} icon={MoreHorizontalIcon} label="Pillar options" size="xs" onClick={menu.toggle} />
          </div>
          {pillar.identity && (
            <p className="mt-0.5 font-quote text-[14.5px] italic leading-snug text-fg-2" dir="auto">
              “{pillar.identity}”
            </p>
          )}
        </div>
      </div>

      <div className="mt-3.5 flex-1 space-y-0.5">
        {active.slice(0, 5).map((g) => (
          <GoalItem
            key={g.id}
            goal={g}
            pillar={pillar}
            selected={g.id === selectedGoalId}
            onOpen={() => onSelectGoal(g.id)}
            onCelebrateWin={(goal) => onLogWin({ title: goal.title, pillar_id: pillar.id })}
          />
        ))}
        {active.length > 5 && (
          <button
            onClick={() => setParams({ view: "goals", pillar: pillar.id })}
            className="px-2.5 py-1 text-xs font-medium text-fg-3 hover:text-fg"
          >
            +{active.length - 5} more in {pillar.name} →
          </button>
        )}
        {active.length === 0 && (
          <div className="rounded-xl bg-selected px-3.5 py-3 text-xs text-fg-3">
            {achievedCount > 0 ? "All active goals achieved — set the next standard." : "No active goals yet — define a target or habit for this pillar."}
          </div>
        )}
      </div>

      <div className="mt-3 flex items-center gap-2 border-t border-stroke pt-2.5">
        <button
          onClick={onAddGoal}
          className="flex h-7 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-fg-3 transition-colors hover:bg-hover hover:text-fg"
        >
          <Icon icon={Add01Icon} size={13} /> Add goal
        </button>
        <button
          onClick={() => onLogWin({ pillar_id: pillar.id })}
          className="flex h-7 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-fg-3 transition-colors hover:bg-hover hover:text-fg"
        >
          <Icon icon={Award01Icon} size={13} /> Log win
        </button>
      </div>

      <Menu
        open={menu.open}
        onClose={menu.close}
        anchor={menu.ref}
        point={menu.point}
        align="end"
        items={[
          { label: "Add goal", icon: Add01Icon, onSelect: onAddGoal },
          { label: "Log accomplishment", icon: Award01Icon, onSelect: () => onLogWin({ pillar_id: pillar.id }) },
          { label: "Edit pillar…", icon: Edit02Icon, onSelect: onEditPillar },
          { separator: true, label: "" },
          { label: "Delete pillar", icon: Delete02Icon, danger: true, onSelect: () => remove.mutate(pillar.id) },
        ]}
      />
    </Card>
  );
}

/* ---------------- Win Card (Trophy Wall) ---------------- */

function WinCard({ win, pillar, onEdit }: { win: Win; pillar?: Pillar; onEdit: () => void }) {
  const menu = usePopover();
  const remove = useRemove("win", "Accomplishment");
  const meta = IMPACT_META[win.impact] ?? IMPACT_META.win;

  return (
    <Card className="group p-4 transition-shadow" onDoubleClick={onEdit} onContextMenu={menu.openAt}>
      <div className="flex items-start gap-3.5">
        <div className={cn("mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl tint-bg tint-text", `tint-${meta.tint}`)}>
          <Icon icon={meta.icon} size={18} strokeWidth={1.8} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-fg-3">
            <span className={cn("inline-flex h-5 items-center rounded-md px-1.5 font-semibold tint-bg tint-text", `tint-${meta.tint}`)}>
              {meta.label}
            </span>
            {pillar && (
              <span className="inline-flex items-center gap-1 font-medium text-fg-2">
                <SubjectBadge icon={pillar.icon} color={pillar.color} size={13} />
                {pillar.name}
              </span>
            )}
            <span>{fmtMonthDay(win.date)}</span>
            <div className="flex-1" />
            <IconButton
              ref={menu.ref}
              icon={MoreHorizontalIcon}
              label="More"
              size="xs"
              className={cn("opacity-0 transition-opacity group-hover:opacity-100", menu.open && "opacity-100")}
              onClick={menu.toggle}
            />
          </div>

          <div className="mt-1 font-quote text-[18px] font-semibold leading-snug text-fg" dir="auto">
            {win.title}
          </div>

          {win.notes && (
            <div className="mt-2 text-fg-2">
              <Markdown source={win.notes} />
            </div>
          )}
        </div>
      </div>

      <Menu
        open={menu.open}
        onClose={menu.close}
        anchor={menu.ref}
        point={menu.point}
        align="end"
        items={[
          { label: "Edit", icon: Edit02Icon, onSelect: onEdit },
          { separator: true, label: "" },
          { label: "Delete", icon: Delete02Icon, danger: true, onSelect: () => remove.mutate(win.id) },
        ]}
      />
    </Card>
  );
}

/* ---------------- Main Vision Page ---------------- */

const monthYearFmt = new Intl.DateTimeFormat("en", { month: "long", year: "numeric" });

export default function VisionPage({ params }: PageProps) {
  const view: View = (params.view as View) || "overview";
  const selectedGoalId = params.goal;
  const pillarFilter = params.pillar || "all";
  const [horizonFilter, setHorizonFilter] = useState<"all" | GoalHorizon | "achieved">("all");

  const { data: pillars = [], isLoading: loadingPillars } = useList("pillar", { filter: { archived: false } });
  const { data: goals = [] } = useList("goal");
  const { data: wins = [] } = useList("win");
  const createPillar = useCreate("pillar");

  const [pillarModal, setPillarModal] = useState<{ open: boolean; pillar?: Pillar }>({ open: false });
  const [goalModal, setGoalModal] = useState<{ open: boolean; pillarId?: string | null }>({ open: false });
  const [winModal, setWinModal] = useState<{ open: boolean; win?: Win; defaults?: { title?: string; pillar_id?: string | null; goal_id?: string | null } }>({ open: false });

  useEffect(() => {
    if (params.new === "goal") setGoalModal({ open: true });
    else if (params.new === "win") setWinModal({ open: true });
    else if (params.new === "pillar") setPillarModal({ open: true });
  }, [params.new]);

  const closeGoalDetail = useCallback(() => {
    const next = { ...useApp.getState().route.params };
    delete next.goal;
    delete next.new;
    setParams(next);
  }, []);

  useEffect(() => {
    if (!selectedGoalId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !useApp.getState().paletteOpen && !(e.target as HTMLElement).closest("input, textarea, [contenteditable='true']")) {
        closeGoalDetail();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedGoalId, closeGoalDetail]);

  const byPillar = useMemo(() => Object.fromEntries(pillars.map((p) => [p.id, p])), [pillars]);
  const goalsByPillar = useMemo(() => groupBy(goals, (g) => g.pillar_id ?? "_none"), [goals]);
  const winsCountByPillar = useMemo(() => {
    const m: Record<string, number> = {};
    for (const w of wins) if (w.pillar_id) m[w.pillar_id] = (m[w.pillar_id] ?? 0) + 1;
    return m;
  }, [wins]);

  const seedStarterPillars = async () => {
    for (let i = 0; i < STARTER_PILLARS.length; i++) {
      await createPillar.mutateAsync({ ...STARTER_PILLARS[i], position: i });
    }
    play("complete");
    toast("Starter life pillars created");
  };

  const selectGoal = (id: string) => {
    const cur = useApp.getState().route.params;
    setParams({ ...cur, goal: cur.goal === id ? "" : id });
  };

  const switchView = (v: View) => {
    const next: Record<string, string> = { view: v };
    if (pillarFilter !== "all") next.pillar = pillarFilter;
    setParams(next);
  };

  // Filtered goals for Goals tab
  const filteredGoals = useMemo(
    () =>
      goals.filter((g) => {
        if (pillarFilter !== "all" && g.pillar_id !== pillarFilter) return false;
        if (horizonFilter === "achieved") return g.status === "achieved";
        if (g.status === "achieved") return false;
        return horizonFilter === "all" || g.horizon === horizonFilter;
      }),
    [goals, pillarFilter, horizonFilter],
  );

  const horizonGroups = useMemo(() => {
    if (horizonFilter === "achieved") return [["Achieved", filteredGoals] as const].filter(([, xs]) => xs.length > 0);
    const order: GoalHorizon[] = ["now", "this_year", "three_years", "someday"];
    return order
      .map((h) => [HORIZON_LABEL[h], filteredGoals.filter((g) => g.horizon === h)] as const)
      .filter(([, xs]) => xs.length > 0);
  }, [filteredGoals, horizonFilter]);

  // Filtered & grouped wins for Wins tab
  const filteredWins = useMemo(
    () => (pillarFilter === "all" ? wins : wins.filter((w) => w.pillar_id === pillarFilter)),
    [wins, pillarFilter],
  );
  const winsByMonth = useMemo(() => {
    const out: [string, Win[]][] = [];
    for (const w of filteredWins) {
      const d = parseDate(w.date);
      const label = monthYearFmt.format(d);
      const last = out.at(-1);
      if (last && last[0] === label) last[1].push(w);
      else out.push([label, [w]]);
    }
    return out;
  }, [filteredWins]);

  const activeGoalsCount = goals.filter((g) => g.status === "active").length;
  const achievedGoalsCount = goals.filter((g) => g.status === "achieved").length;
  const unassignedGoals = (goalsByPillar["_none"] ?? []).filter((g) => g.status === "active");

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Vision" }]}
        onAdd={() => (view === "wins" ? setWinModal({ open: true }) : setGoalModal({ open: true, pillarId: pillarFilter === "all" ? undefined : pillarFilter }))}
        addLabel={view === "wins" ? "Log accomplishment" : "New goal"}
        actions={
          <>
            <Segmented<View>
              size="sm"
              value={view}
              onChange={switchView}
              options={[
                { value: "overview", label: "Overview" },
                { value: "goals", label: `Goals${activeGoalsCount ? ` ${activeGoalsCount}` : ""}` },
                { value: "wins", label: `Wins${wins.length ? ` ${wins.length}` : ""}` },
              ]}
            />
            <Button size="sm" variant="outline" icon={Award01Icon} onClick={() => setWinModal({ open: true })}>
              Log win
            </Button>
            <Button size="sm" variant="solid" icon={Add01Icon} onClick={() => setGoalModal({ open: true, pillarId: pillarFilter === "all" ? undefined : pillarFilter })}>
              New goal
            </Button>
          </>
        }
      />

      <div className="flex min-h-0 flex-1">
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[1080px] px-8 pb-20 pt-2">
            {/* ==================== OVERVIEW ==================== */}
            {view === "overview" && (
              <div className="space-y-6">
                <ManifestoCard />

                <section>
                  <div className="mb-3 flex items-center justify-between px-1">
                    <div>
                      <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-fg">Life pillars</h2>
                      <p className="text-xs text-fg-3">The identities & standards you are building across every area of life</p>
                    </div>
                    <Button size="sm" variant="ghost" icon={Add01Icon} onClick={() => setPillarModal({ open: true })}>
                      New pillar
                    </Button>
                  </div>

                  {!loadingPillars && pillars.length === 0 ? (
                    <Card className="anim-rise p-6">
                      <div className="flex flex-col items-start justify-between gap-4 md:flex-row md:items-center">
                        <div className="max-w-[540px]">
                          <div className="font-quote text-xl font-semibold text-fg">Define your pillars of life</div>
                          <p className="mt-1 text-sm leading-relaxed text-fg-3">
                            Start with four classic pillars — <strong className="font-medium text-fg-2">Articulate & Well-Spoken</strong>,{" "}
                            <strong className="font-medium text-fg-2">Physique & Energy</strong>,{" "}
                            <strong className="font-medium text-fg-2">Craft & Financial Independence</strong>, and{" "}
                            <strong className="font-medium text-fg-2">Scholar & Mind</strong> — or craft your own from scratch.
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <Button variant="outline" icon={Add01Icon} onClick={() => setPillarModal({ open: true })}>
                            Custom pillar
                          </Button>
                          <Button variant="solid" icon={SparklesIcon} onClick={seedStarterPillars}>
                            Start with these 4
                          </Button>
                        </div>
                      </div>
                    </Card>
                  ) : (
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                      {pillars.map((p, i) => (
                        <PillarCard
                          key={p.id}
                          pillar={p}
                          goals={goalsByPillar[p.id] ?? []}
                          winsCount={winsCountByPillar[p.id] ?? 0}
                          selectedGoalId={selectedGoalId}
                          onSelectGoal={selectGoal}
                          onAddGoal={() => setGoalModal({ open: true, pillarId: p.id })}
                          onEditPillar={() => setPillarModal({ open: true, pillar: p })}
                          onLogWin={(defaults) => setWinModal({ open: true, defaults })}
                          delay={40 + i * 35}
                        />
                      ))}
                    </div>
                  )}

                  {unassignedGoals.length > 0 && (
                    <Card className="mt-4 p-4">
                      <div className="mb-1.5 px-2 text-xs font-semibold text-fg-3">Other active goals</div>
                      {unassignedGoals.map((g) => (
                        <GoalItem
                          key={g.id}
                          goal={g}
                          selected={g.id === selectedGoalId}
                          onOpen={() => selectGoal(g.id)}
                          onCelebrateWin={(goal) => setWinModal({ open: true, defaults: { title: goal.title } })}
                        />
                      ))}
                    </Card>
                  )}
                </section>

                {/* Recent Accomplishments */}
                <section className="anim-rise" style={{ animationDelay: "180ms" }}>
                  <div className="mb-3 flex items-center justify-between px-1">
                    <div>
                      <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-fg">Recent accomplishments</h2>
                      <p className="text-xs text-fg-3">Concrete proof that you are becoming who you said you would be</p>
                    </div>
                    <Button size="sm" variant="ghost" iconRight={ArrowRight01Icon} onClick={() => switchView("wins")}>
                      All wins ({wins.length})
                    </Button>
                  </div>

                  {wins.length === 0 ? (
                    <Card className="flex items-center justify-between gap-4 px-5 py-4">
                      <div className="flex items-center gap-3.5">
                        <div className="grid size-10 shrink-0 place-items-center rounded-xl tint-butter tint-bg tint-text">
                          <Icon icon={Award01Icon} size={20} />
                        </div>
                        <div>
                          <div className="text-base font-semibold">Start your trophy wall</div>
                          <div className="text-sm text-fg-3">Record breakthroughs, personal records, shipped projects, and milestones you're proud of.</div>
                        </div>
                      </div>
                      <Button size="sm" variant="outline" icon={Add01Icon} onClick={() => setWinModal({ open: true })}>
                        Log first win
                      </Button>
                    </Card>
                  ) : (
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {wins.slice(0, 4).map((w) => (
                        <WinCard key={w.id} win={w} pillar={w.pillar_id ? byPillar[w.pillar_id] : undefined} onEdit={() => setWinModal({ open: true, win: w })} />
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}

            {/* ==================== GOALS VIEW ==================== */}
            {view === "goals" && (
              <div>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Select
                      value={pillarFilter}
                      onChange={(v) => setParams({ view: "goals", ...(v !== "all" ? { pillar: v } : {}) })}
                      className="bg-surface shadow-raised"
                      options={[
                        { value: "all", label: "All pillars" },
                        ...pillars.map((p) => ({ value: p.id, label: p.name, lead: <SubjectBadge icon={p.icon} color={p.color} size={15} /> })),
                      ]}
                    />
                    <Segmented<"all" | GoalHorizon | "achieved">
                      size="sm"
                      value={horizonFilter}
                      onChange={setHorizonFilter}
                      options={[
                        { value: "all", label: "Active" },
                        { value: "now", label: "Right now" },
                        { value: "this_year", label: "This year" },
                        { value: "three_years", label: "3-year" },
                        { value: "someday", label: "Someday" },
                        { value: "achieved", label: `Achieved (${achievedGoalsCount})` },
                      ]}
                    />
                  </div>
                  <Button size="sm" variant="ghost" icon={Add01Icon} onClick={() => setPillarModal({ open: true })}>
                    New pillar
                  </Button>
                </div>

                {horizonGroups.length === 0 ? (
                  <Card>
                    <Empty
                      icon={Target02Icon}
                      tint="sky"
                      title={horizonFilter === "achieved" ? "No achieved goals yet" : "No goals in this view"}
                      hint="Break your vision down into measurable targets, milestones, and identity habits."
                      action={
                        <Button variant="solid" icon={Add01Icon} onClick={() => setGoalModal({ open: true, pillarId: pillarFilter === "all" ? undefined : pillarFilter })}>
                          Add a goal
                        </Button>
                      }
                    />
                  </Card>
                ) : (
                  <div className="space-y-4">
                    {horizonGroups.map(([label, items], i) => (
                      <Card key={label} className="anim-rise p-2" style={{ animationDelay: `${i * 35}ms` }}>
                        <div className="flex items-center gap-2 px-3 pb-1 pt-2">
                          <h3 className="text-sm font-semibold text-fg">{label}</h3>
                          <span className="text-xs text-fg-3 tabular">{items.length}</span>
                        </div>
                        {items.map((g) => (
                          <GoalItem
                            key={g.id}
                            goal={g}
                            pillar={g.pillar_id ? byPillar[g.pillar_id] : undefined}
                            showPillar
                            selected={g.id === selectedGoalId}
                            onOpen={() => selectGoal(g.id)}
                            onCelebrateWin={(goal) => setWinModal({ open: true, defaults: { title: goal.title, pillar_id: goal.pillar_id, goal_id: goal.id } })}
                          />
                        ))}
                      </Card>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ==================== WINS / ACCOMPLISHMENTS VIEW ==================== */}
            {view === "wins" && (
              <div className="space-y-5">
                <Card className="anim-rise grid grid-cols-2 divide-stroke md:grid-cols-4 md:divide-x">
                  <div className="px-5 py-4">
                    <div className="text-xs text-fg-3">Accomplishments</div>
                    <div className="mt-1 text-[26px] font-semibold leading-tight tracking-[-0.02em] tabular">{wins.length}</div>
                  </div>
                  <div className="px-5 py-4">
                    <div className="text-xs text-fg-3">Breakthroughs</div>
                    <div className="mt-1 text-[26px] font-semibold leading-tight tracking-[-0.02em] tint-lilac tint-text tabular">
                      {wins.filter((w) => w.impact === "breakthrough").length}
                    </div>
                  </div>
                  <div className="px-5 py-4">
                    <div className="text-xs text-fg-3">Milestones</div>
                    <div className="mt-1 text-[26px] font-semibold leading-tight tracking-[-0.02em] tint-butter tint-text tabular">
                      {wins.filter((w) => w.impact === "milestone").length}
                    </div>
                  </div>
                  <div className="px-5 py-4">
                    <div className="text-xs text-fg-3">Goals achieved</div>
                    <div className="mt-1 text-[26px] font-semibold leading-tight tracking-[-0.02em] tint-mint tint-text tabular">{achievedGoalsCount}</div>
                  </div>
                </Card>

                <div className="flex items-center justify-between">
                  <Select
                    value={pillarFilter}
                    onChange={(v) => setParams({ view: "wins", ...(v !== "all" ? { pillar: v } : {}) })}
                    className="bg-surface shadow-raised"
                    options={[
                      { value: "all", label: "All pillars" },
                      ...pillars.map((p) => ({ value: p.id, label: p.name, lead: <SubjectBadge icon={p.icon} color={p.color} size={15} /> })),
                    ]}
                  />
                </div>

                {winsByMonth.length === 0 ? (
                  <Card>
                    <Empty
                      icon={Award01Icon}
                      tint="butter"
                      title="Your accomplishments live here"
                      hint="Every exam you ace, project you ship, habit streak you keep, or fear you conquer — write it down so you never forget how far you've come."
                      action={
                        <Button variant="solid" icon={Add01Icon} onClick={() => setWinModal({ open: true })}>
                          Log an accomplishment
                        </Button>
                      }
                    />
                  </Card>
                ) : (
                  <div className="space-y-6">
                    {winsByMonth.map(([monthLabel, items]) => (
                      <section key={monthLabel} className="space-y-2.5">
                        <div className="px-1 text-xs font-semibold uppercase tracking-[0.08em] text-fg-3">
                          {monthLabel} · {items.length}
                        </div>
                        <div className="space-y-3">
                          {items.map((w) => (
                            <WinCard key={w.id} win={w} pillar={w.pillar_id ? byPillar[w.pillar_id] : undefined} onEdit={() => setWinModal({ open: true, win: w })} />
                          ))}
                        </div>
                      </section>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {selectedGoalId && <GoalDetail key={selectedGoalId} id={selectedGoalId} onClose={closeGoalDetail} />}
      </div>

      <PillarDialog open={pillarModal.open} onClose={() => setPillarModal({ open: false })} pillar={pillarModal.pillar} />
      <GoalDialog
        open={goalModal.open}
        onClose={() => setGoalModal({ open: false })}
        defaultPillarId={goalModal.pillarId}
        onCreated={(g) => setParams({ view: view === "wins" ? "overview" : view, goal: g.id })}
      />
      <WinDialog open={winModal.open} onClose={() => setWinModal({ open: false })} win={winModal.win} defaults={winModal.defaults} />
    </>
  );
}
