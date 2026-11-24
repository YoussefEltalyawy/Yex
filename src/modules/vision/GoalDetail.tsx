import {
  Add01Icon,
  Award01Icon,
  Calendar03Icon,
  Cancel01Icon,
  Compass01Icon,
  Delete02Icon,
  Flag02Icon,
  ImageAdd01Icon,
  MinusSignIcon,
  Target02Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { useEffect, useRef, useState } from "react";
import { relativeDay, timeAgo, today } from "@/lib/dates";
import { useCreate, useList, useRemove, useRow, useUpdate } from "@/lib/query";
import { play } from "@/lib/sound";
import { toast } from "@/lib/toast";
import type { GoalHorizon, GoalKind, GoalStatus, GoalStep, Id } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Button, Icon, IconButton } from "@/ui/core";
import { SubjectBadge } from "@/ui/icons";
import { Check, DatePicker, Select } from "@/ui/overlay";
import { RichEditor, type RichEditorHandle } from "@/ui/RichEditor";
import { fmtMetricNum, HORIZON_LABEL, KIND_LABEL } from "./dialogs";

function Field({ icon, label, children }: { icon: typeof Flag02Icon; label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-8 items-center gap-2">
      <div className="flex w-[104px] shrink-0 items-center gap-2 text-sm text-fg-3">
        <Icon icon={icon} size={14} />
        {label}
      </div>
      <div className="-ml-2 min-w-0 flex-1">{children}</div>
    </div>
  );
}

const STATUS_OPTIONS: { value: GoalStatus; label: string; tint: string }[] = [
  { value: "active", label: "Active", tint: "sky" },
  { value: "achieved", label: "Achieved", tint: "mint" },
  { value: "paused", label: "Paused", tint: "sand" },
];

export function GoalDetail({ id, onClose }: { id: Id; onClose: () => void }) {
  const { data: goal } = useRow("goal", id);
  const { data: pillars = [] } = useList("pillar", { filter: { archived: false } });
  const update = useUpdate("goal");
  const remove = useRemove("goal", "Goal");
  const createWin = useCreate("win");
  const whyRef = useRef<RichEditorHandle>(null);

  const [title, setTitle] = useState("");
  const [curStr, setCurStr] = useState("");
  const [tgtStr, setTgtStr] = useState("");
  const [unitStr, setUnitStr] = useState("");
  const [newStep, setNewStep] = useState("");

  useEffect(() => {
    if (!goal) return;
    setTitle(goal.title);
    setCurStr(String(goal.current_value ?? 0));
    setTgtStr(goal.target_value != null ? String(goal.target_value) : "");
    setUnitStr(goal.unit ?? "");
  }, [goal?.id, goal?.title, goal?.current_value, goal?.target_value, goal?.unit]);

  if (!goal) return null;
  const patch = (p: Parameters<typeof update.mutate>[0]["patch"]) => update.mutate({ id, patch: p });
  const pillar = pillars.find((p) => p.id === goal.pillar_id);
  const achieved = goal.status === "achieved";

  const celebrate = async () => {
    await update.mutateAsync({ id, patch: { status: "achieved" } });
    play("complete");
    toast("Goal achieved!", {
      action: {
        label: "Add to Wins",
        run: () => {
          void createWin.mutateAsync({
            title: goal.title,
            pillar_id: goal.pillar_id,
            goal_id: goal.id,
            date: today(),
            impact: "milestone",
          });
          toast("Saved to your Wins timeline");
        },
      },
    });
  };

  const steps = goal.steps ?? [];
  const toggleStep = (sid: string, done: boolean) => {
    patch({ steps: steps.map((s) => (s.id === sid ? { ...s, done } : s)) });
  };
  const addStep = () => {
    if (!newStep.trim()) return;
    const next: GoalStep = { id: crypto.randomUUID(), title: newStep.trim(), done: false };
    patch({ steps: [...steps, next] });
    setNewStep("");
    play("pop");
  };
  const deleteStep = (sid: string) => patch({ steps: steps.filter((s) => s.id !== sid) });

  const pct =
    goal.kind === "metric" && goal.target_value
      ? Math.max(0, Math.min(100, Math.round((goal.current_value / goal.target_value) * 100)))
      : steps.length
        ? Math.round((steps.filter((s) => s.done).length / steps.length) * 100)
        : achieved
          ? 100
          : 0;

  return (
    <aside className="anim-sheet flex h-full w-[410px] shrink-0 flex-col border-l border-stroke bg-surface">
      <div className="flex h-11 shrink-0 items-center gap-1.5 pl-4 pr-2.5">
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-sm text-fg-3">
          {pillar ? (
            <>
              <SubjectBadge icon={pillar.icon} color={pillar.color} size={15} />
              <span className="truncate">{pillar.name}</span>
            </>
          ) : (
            "Goal"
          )}
        </span>
        {!achieved ? (
          <Button size="sm" variant="solid" icon={Award01Icon} onClick={celebrate}>
            Achieve
          </Button>
        ) : (
          <Button size="sm" variant="outline" icon={Tick02Icon} onClick={() => patch({ status: "active" })}>
            Achieved
          </Button>
        )}
        <IconButton icon={Delete02Icon} label="Delete goal" onClick={() => remove.mutate(id, { onSuccess: onClose })} />
        <IconButton icon={Cancel01Icon} label="Close (Esc)" onClick={onClose} />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-10">
        <textarea
          dir="auto"
          rows={1}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => title.trim() && title !== goal.title && patch({ title: title.trim() })}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), (e.target as HTMLTextAreaElement).blur())}
          className={cn(
            "field-sizing-content mt-2 min-h-0 w-full resize-none bg-transparent font-quote text-[22px] font-semibold leading-snug tracking-[-0.02em] outline-none",
            achieved && "text-fg-3",
          )}
        />

        {/* Tactile Progress Card */}
        {goal.kind === "metric" && (
          <div className="mt-4 rounded-xl bg-surface-2 p-3.5 shadow-[inset_0_0_0_1px_var(--color-stroke)]">
            <div className="flex items-baseline justify-between gap-2">
              <div className="text-xl font-semibold tabular">
                {fmtMetricNum(goal.current_value)}
                {goal.target_value != null && <span className="text-fg-3"> / {fmtMetricNum(goal.target_value)}</span>}
                {goal.unit && <span className="ml-1 text-sm font-normal text-fg-3">{goal.unit}</span>}
              </div>
              <span className="text-xs font-semibold text-fg-3 tabular">{pct}%</span>
            </div>
            <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-hover">
              <div
                className={cn("h-full rounded-full transition-[width] duration-500 ease-out", pillar ? `tint-${pillar.color} tint-solid` : "bg-accent")}
                style={{ width: `${pct}%` }}
              />
            </div>
            <div className="mt-3 flex items-center gap-1.5">
              <IconButton
                icon={MinusSignIcon}
                label="Decrease"
                size="xs"
                variant="outline"
                onClick={() => {
                  play("click");
                  patch({ current_value: Math.max(0, (goal.current_value ?? 0) - 1) });
                }}
              />
              <input
                type="number"
                step="any"
                value={curStr}
                onChange={(e) => setCurStr(e.target.value)}
                onBlur={() => Number(curStr) !== goal.current_value && !Number.isNaN(Number(curStr)) && patch({ current_value: Number(curStr) })}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                className="h-7 w-20 rounded-md bg-surface px-2 text-center text-sm font-medium tabular shadow-raised outline-none"
              />
              <span className="text-xs text-fg-4">of</span>
              <input
                type="number"
                step="any"
                placeholder="Target"
                value={tgtStr}
                onChange={(e) => setTgtStr(e.target.value)}
                onBlur={() => (tgtStr ? Number(tgtStr) : null) !== goal.target_value && patch({ target_value: tgtStr ? Number(tgtStr) : null })}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                className="h-7 w-20 rounded-md bg-surface px-2 text-center text-sm font-medium tabular shadow-raised outline-none"
              />
              <input
                placeholder="unit"
                value={unitStr}
                onChange={(e) => setUnitStr(e.target.value)}
                onBlur={() => (unitStr.trim() || null) !== goal.unit && patch({ unit: unitStr.trim() || null })}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                className="h-7 min-w-0 flex-1 rounded-md bg-surface px-2 text-xs shadow-raised outline-none placeholder:text-fg-4"
              />
              <IconButton
                icon={Add01Icon}
                label="Increase"
                size="xs"
                variant="outline"
                onClick={() => {
                  play("tick");
                  patch({ current_value: (goal.current_value ?? 0) + 1 });
                }}
              />
            </div>
          </div>
        )}

        {goal.kind === "habit" && (
          <div className="mt-4 flex items-center justify-between rounded-xl bg-surface-2 px-4 py-3 shadow-[inset_0_0_0_1px_var(--color-stroke)]">
            <div>
              <div className="text-2xl font-semibold tabular">
                {fmtMetricNum(goal.current_value)} <span className="text-sm font-normal text-fg-3">{goal.unit || "check-ins"}</span>
              </div>
              <div className="text-xs text-fg-3">Identity habit — cast a vote for who you're becoming</div>
            </div>
            <Button
              size="sm"
              variant="solid"
              icon={Add01Icon}
              onClick={() => {
                play("tick");
                patch({ current_value: (goal.current_value ?? 0) + 1 });
              }}
            >
              Check in
            </Button>
          </div>
        )}

        {goal.kind === "milestone" && (
          <div className="mt-4 rounded-xl bg-surface-2 p-3 shadow-[inset_0_0_0_1px_var(--color-stroke)]">
            <div className="mb-2 flex items-center justify-between px-1 text-xs font-semibold text-fg-3">
              <span>Milestones & steps</span>
              {steps.length > 0 && (
                <span className="tabular">
                  {steps.filter((s) => s.done).length}/{steps.length}
                </span>
              )}
            </div>
            {steps.length > 0 && (
              <div className="mb-2 h-1.5 overflow-hidden rounded-full bg-hover">
                <div
                  className={cn("h-full rounded-full transition-[width] duration-300", pillar ? `tint-${pillar.color} tint-solid` : "bg-accent")}
                  style={{ width: `${pct}%` }}
                />
              </div>
            )}
            <div className="space-y-0.5">
              {steps.map((s) => (
                <div key={s.id} className="group flex items-center gap-2.5 rounded-lg px-1.5 py-1 hover:bg-hover">
                  <Check checked={s.done} size={16} onChange={(v) => toggleStep(s.id, v)} />
                  <span className={cn("min-w-0 flex-1 text-sm", s.done && "text-fg-3 line-through")} dir="auto">
                    {s.title}
                  </span>
                  <button
                    onClick={() => deleteStep(s.id)}
                    className="grid size-5 place-items-center rounded text-fg-4 opacity-0 transition-opacity hover:text-danger group-hover:opacity-100"
                    title="Remove step"
                  >
                    <Icon icon={Cancel01Icon} size={11} />
                  </button>
                </div>
              ))}
            </div>
            <div className="mt-1.5 flex items-center gap-2 px-1.5">
              <Icon icon={Add01Icon} size={14} className="text-fg-4" />
              <input
                dir="auto"
                value={newStep}
                onChange={(e) => setNewStep(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addStep()}
                placeholder="Add a concrete step… (Enter)"
                className="h-7 flex-1 bg-transparent text-sm outline-none placeholder:text-fg-4"
              />
            </div>
          </div>
        )}

        <div className="mt-4 space-y-0.5">
          <Field icon={Compass01Icon} label="Pillar">
            <Select
              value={goal.pillar_id ?? "none"}
              options={[
                { value: "none", label: "None" },
                ...pillars.map((p) => ({ value: p.id, label: p.name, lead: <SubjectBadge icon={p.icon} color={p.color} size={15} /> })),
              ]}
              onChange={(v) => patch({ pillar_id: v === "none" ? null : v })}
            />
          </Field>
          <Field icon={Target02Icon} label="Type">
            <Select
              value={goal.kind}
              options={(Object.keys(KIND_LABEL) as GoalKind[]).map((k) => ({ value: k, label: KIND_LABEL[k] }))}
              onChange={(kind) => patch({ kind })}
            />
          </Field>
          <Field icon={Flag02Icon} label="Horizon">
            <Select
              value={goal.horizon}
              options={(Object.keys(HORIZON_LABEL) as GoalHorizon[]).map((h) => ({ value: h, label: HORIZON_LABEL[h] }))}
              onChange={(horizon) => patch({ horizon })}
            />
          </Field>
          <Field icon={Calendar03Icon} label="Target date">
            <DatePicker value={goal.target_date} onChange={(target_date) => patch({ target_date })}>
              {goal.target_date ? relativeDay(goal.target_date) : <span className="text-fg-3">No target date</span>}
            </DatePicker>
          </Field>
          <Field icon={Award01Icon} label="Status">
            <Select value={goal.status} options={STATUS_OPTIONS} onChange={(status) => patch({ status })} />
          </Field>
        </div>

        <div className="mt-5 border-t border-stroke pt-4">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-xs font-semibold text-fg-3">Why this matters & notes</span>
            <button
              type="button"
              onClick={() => whyRef.current?.openImagePicker()}
              className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-2xs font-medium text-fg-3 hover:bg-hover hover:text-fg"
            >
              <Icon icon={ImageAdd01Icon} size={12} /> Image
            </button>
          </div>
          <RichEditor
            ref={whyRef}
            key={goal.id}
            value={goal.why}
            onChange={(why) => patch({ why })}
            placeholder="Write why this goal matters to the person you're becoming, your plan, or attach inspiration…"
            compact
          />
        </div>

        <div className="mt-8 text-xs text-fg-4">
          Created {timeAgo(goal.created_at)}
          {goal.achieved_at && ` · achieved ${timeAgo(goal.achieved_at)}`}
        </div>
      </div>
    </aside>
  );
}
