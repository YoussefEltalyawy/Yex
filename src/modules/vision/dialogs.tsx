import { Award01Icon, Calendar03Icon, CrownIcon, ImageAdd01Icon, SparklesIcon } from "@hugeicons/core-free-icons";
import { useEffect, useRef, useState } from "react";
import { relativeDay, today } from "@/lib/dates";
import { useCreate, useList, useUpdate } from "@/lib/query";
import { play } from "@/lib/sound";
import { SUBJECT_COLORS, type Goal, type GoalHorizon, type GoalKind, type Pillar, type SubjectColor, type Win, type WinImpact } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Button, Icon, type IconType, Input } from "@/ui/core";
import { SUBJECT_ICONS, SubjectBadge } from "@/ui/icons";
import { DatePicker, Dialog, Segmented, Select } from "@/ui/overlay";
import { RichEditor, type RichEditorHandle } from "@/ui/RichEditor";

export const HORIZON_LABEL: Record<GoalHorizon, string> = {
  now: "Right now",
  this_year: "This year",
  three_years: "3-year vision",
  someday: "Life / Someday",
};

export const KIND_LABEL: Record<GoalKind, string> = {
  milestone: "Milestone",
  metric: "Measurable target",
  habit: "Identity habit",
};

export const IMPACT_META: Record<WinImpact, { label: string; tint: string; icon: IconType }> = {
  win: { label: "Win", tint: "mint", icon: Award01Icon },
  milestone: { label: "Milestone", tint: "butter", icon: SparklesIcon },
  breakthrough: { label: "Breakthrough", tint: "lilac", icon: CrownIcon },
};

export const STARTER_PILLARS: { name: string; identity: string; icon: string; color: SubjectColor }[] = [
  {
    name: "Articulate & Well-Spoken",
    identity: "Clear, calm, and persuasive in every room — Arabic and English.",
    icon: "mic",
    color: "sky",
  },
  {
    name: "Physique & Energy",
    identity: "Strong, athletic, disciplined — a body that powers long focus.",
    icon: "dumbbell",
    color: "mint",
  },
  {
    name: "Craft & Financial Independence",
    identity: "Build valuable things, master my craft, and earn my own freedom.",
    icon: "coins",
    color: "butter",
  },
  {
    name: "Scholar & Mind",
    identity: "Deep understanding, sharp memory, and top academic execution.",
    icon: "graduation",
    color: "lilac",
  },
];

export function fmtMetricNum(n: number) {
  if (Math.abs(n) >= 1000) return n.toLocaleString("en-US", { maximumFractionDigits: 1 });
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

/* ---------------- Pillar Dialog ---------------- */

export function PillarDialog({ open, onClose, pillar }: { open: boolean; onClose: () => void; pillar?: Pillar }) {
  const [name, setName] = useState("");
  const [identity, setIdentity] = useState("");
  const [icon, setIcon] = useState("compass");
  const [color, setColor] = useState<SubjectColor>("sky");
  const create = useCreate("pillar");
  const update = useUpdate("pillar");
  const { data: all = [] } = useList("pillar");

  useEffect(() => {
    if (!open) return;
    setName(pillar?.name ?? "");
    setIdentity(pillar?.identity ?? "");
    setIcon(pillar?.icon ?? "compass");
    setColor(pillar?.color ?? SUBJECT_COLORS[all.length % SUBJECT_COLORS.length]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pillar?.id]);

  const save = async () => {
    if (!name.trim()) return;
    const payload = { name: name.trim(), identity: identity.trim() || null, icon, color };
    if (pillar) await update.mutateAsync({ id: pillar.id, patch: payload });
    else await create.mutateAsync({ ...payload, position: all.length });
    play("pop");
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} title={pillar ? "Edit life pillar" : "New life pillar"} className="w-[460px]">
      <div className="space-y-4 px-5 pb-5 pt-3">
        <div className="flex items-center gap-3">
          <SubjectBadge icon={icon} color={color} size={48} />
          <div className="min-w-0 flex-1 space-y-2">
            <Input
              autoFocus
              placeholder="Pillar — e.g. Articulate & Well-Spoken, Physique…"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && save()}
            />
          </div>
        </div>
        <div>
          <div className="mb-1 text-xs font-medium text-fg-3">Identity — who are you becoming here?</div>
          <Input
            placeholder="e.g. Calm, articulate, and persuasive in every room."
            value={identity}
            onChange={(e) => setIdentity(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && save()}
          />
        </div>
        <div>
          <div className="mb-1.5 text-xs font-medium text-fg-3">Color</div>
          <div className="flex gap-2">
            {SUBJECT_COLORS.map((c) => (
              <button
                key={c}
                aria-label={c}
                onClick={() => setColor(c)}
                className={cn("size-7 rounded-full tint-solid transition-transform hover:scale-110", `tint-${c}`, c === color && "ring-2 ring-fg ring-offset-2 ring-offset-surface")}
              />
            ))}
          </div>
        </div>
        <div>
          <div className="mb-1.5 text-xs font-medium text-fg-3">Icon</div>
          <div className="grid max-h-[168px] grid-cols-11 gap-1 overflow-y-auto p-0.5">
            {Object.entries(SUBJECT_ICONS).map(([k, ic]) => (
              <button
                key={k}
                title={k}
                onClick={() => setIcon(k)}
                className={cn("grid size-8 place-items-center rounded-lg text-fg-2 transition-colors hover:bg-hover", k === icon && cn("tint-bg tint-text", `tint-${color}`))}
              >
                <Icon icon={ic} size={17} />
              </button>
            ))}
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="solid" onClick={save} disabled={!name.trim()}>
            {pillar ? "Save" : "Create pillar"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/* ---------------- Goal Dialog ---------------- */

export function GoalDialog({
  open,
  onClose,
  defaultPillarId,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  defaultPillarId?: string | null;
  onCreated?: (g: Goal) => void;
}) {
  const { data: pillars = [] } = useList("pillar", { filter: { archived: false } });
  const create = useCreate("goal");
  const [title, setTitle] = useState("");
  const [pillarId, setPillarId] = useState<string>("");
  const [kind, setKind] = useState<GoalKind>("milestone");
  const [horizon, setHorizon] = useState<GoalHorizon>("this_year");
  const [targetVal, setTargetVal] = useState("");
  const [currentVal, setCurrentVal] = useState("0");
  const [unit, setUnit] = useState("");
  const [targetDate, setTargetDate] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle("");
    setPillarId(defaultPillarId ?? pillars[0]?.id ?? "");
    setKind("milestone");
    setHorizon("this_year");
    setTargetVal("");
    setCurrentVal("0");
    setUnit("");
    setTargetDate(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultPillarId]);

  const valid = !!title.trim() && (kind !== "metric" || Number(targetVal) > 0);

  const submit = async () => {
    if (!valid) return;
    const g = await create.mutateAsync({
      title: title.trim(),
      pillar_id: pillarId || null,
      kind,
      horizon,
      current_value: kind === "milestone" ? 0 : Number(currentVal) || 0,
      target_value: kind === "metric" ? Number(targetVal) : null,
      unit: kind === "milestone" ? null : unit.trim() || null,
      target_date: targetDate,
    });
    play("pop");
    onCreated?.(g);
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} title="New goal" className="w-[520px]">
      <div
        className="space-y-4 px-5 pb-5 pt-3"
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey || (e.target as HTMLElement).tagName === "INPUT")) {
            e.preventDefault();
            void submit();
          }
        }}
      >
        <Input autoFocus placeholder="What are you aiming for?" value={title} onChange={(e) => setTitle(e.target.value)} />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-fg-3">Type</span>
          <Segmented<GoalKind>
            size="sm"
            value={kind}
            onChange={setKind}
            options={[
              { value: "milestone", label: "Milestone" },
              { value: "metric", label: "Target number" },
              { value: "habit", label: "Habit standard" },
            ]}
          />
        </div>

        {kind === "metric" && (
          <div className="grid grid-cols-3 gap-2.5 rounded-xl bg-surface-2 p-3 shadow-[inset_0_0_0_1px_var(--color-stroke)]">
            <div>
              <div className="mb-1 text-2xs font-medium text-fg-3">Starting at</div>
              <Input type="number" step="any" value={currentVal} onChange={(e) => setCurrentVal(e.target.value)} className="tabular" />
            </div>
            <div>
              <div className="mb-1 text-2xs font-medium text-fg-3">Target</div>
              <Input type="number" step="any" placeholder="e.g. 100" value={targetVal} onChange={(e) => setTargetVal(e.target.value)} className="tabular" />
            </div>
            <div>
              <div className="mb-1 text-2xs font-medium text-fg-3">Unit</div>
              <Input placeholder="kg, books, EGP…" value={unit} onChange={(e) => setUnit(e.target.value)} />
            </div>
          </div>
        )}

        {kind === "habit" && (
          <div className="rounded-xl bg-surface-2 p-3 shadow-[inset_0_0_0_1px_var(--color-stroke)]">
            <div className="mb-1 text-2xs font-medium text-fg-3">Check-in unit (optional)</div>
            <Input placeholder="e.g. sessions, days, pages…" value={unit} onChange={(e) => setUnit(e.target.value)} />
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-fg-3">Horizon</span>
          <Segmented<GoalHorizon>
            size="sm"
            value={horizon}
            onChange={setHorizon}
            options={[
              { value: "now", label: "Now" },
              { value: "this_year", label: "This year" },
              { value: "three_years", label: "3-year" },
              { value: "someday", label: "Someday" },
            ]}
          />
        </div>

        <div className="flex items-center gap-2 pt-0.5">
          <Select
            value={pillarId || "none"}
            className="h-8 bg-surface shadow-raised"
            options={[
              { value: "none", label: "No pillar" },
              ...pillars.map((p) => ({ value: p.id, label: p.name, lead: <SubjectBadge icon={p.icon} color={p.color} size={15} /> })),
            ]}
            onChange={(v) => setPillarId(v === "none" ? "" : v)}
          />
          <DatePicker value={targetDate} onChange={setTargetDate} className="h-8 bg-surface shadow-raised">
            <Icon icon={Calendar03Icon} size={14} className="text-fg-3" />
            {targetDate ? relativeDay(targetDate) : <span className="text-fg-3">Target date</span>}
          </DatePicker>
          <div className="flex-1" />
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="solid" onClick={submit} disabled={!valid}>
            Add goal
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/* ---------------- Win / Accomplishment Dialog ---------------- */

export function WinDialog({
  open,
  onClose,
  win,
  defaults,
}: {
  open: boolean;
  onClose: () => void;
  win?: Win;
  defaults?: { title?: string; pillar_id?: string | null; goal_id?: string | null; impact?: WinImpact };
}) {
  const { data: pillars = [] } = useList("pillar", { filter: { archived: false } });
  const create = useCreate("win");
  const update = useUpdate("win");
  const notesRef = useRef<RichEditorHandle>(null);

  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [pillarId, setPillarId] = useState("");
  const [date, setDate] = useState(today());
  const [impact, setImpact] = useState<WinImpact>("win");
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!open) return;
    setTitle(win?.title ?? defaults?.title ?? "");
    setNotes(win?.notes ?? "");
    setPillarId((win?.pillar_id ?? defaults?.pillar_id) || "");
    setDate(win?.date ?? today());
    setImpact(win?.impact ?? defaults?.impact ?? "win");
    setNonce((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, win?.id]);

  const save = async () => {
    if (!title.trim()) return;
    const data = {
      title: title.trim(),
      notes: notes.trim() || null,
      pillar_id: pillarId || null,
      goal_id: win ? win.goal_id : (defaults?.goal_id ?? null),
      date,
      impact,
    };
    if (win) await update.mutateAsync({ id: win.id, patch: data });
    else await create.mutateAsync(data);
    play(impact === "breakthrough" ? "complete" : "tick");
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} className="w-[560px]">
      <div className="flex items-center justify-between gap-3 px-6 pt-5">
        <div className="font-display text-lg font-bold">{win ? "Edit accomplishment" : "Log an accomplishment"}</div>
        <Segmented<WinImpact>
          size="sm"
          value={impact}
          onChange={setImpact}
          options={[
            { value: "win", label: "Win" },
            { value: "milestone", label: "Milestone" },
            { value: "breakthrough", label: "Breakthrough" },
          ]}
        />
      </div>

      <div key={nonce} className="space-y-4 px-6 pb-5 pt-4">
        <Input
          autoFocus
          placeholder="What did you pull off? e.g. Earned first client payout, Hit 10 pull-ups…"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && save()}
        />

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-xs font-semibold text-fg-2">Story, reflection, or screenshot</span>
            <button
              type="button"
              onClick={() => notesRef.current?.openImagePicker()}
              className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-2xs font-medium text-fg-2 shadow-[inset_0_0_0_1px_var(--color-stroke-strong)] transition-colors hover:bg-hover hover:text-fg"
            >
              <Icon icon={ImageAdd01Icon} size={12} /> Add image
            </button>
          </div>
          <div className="rounded-xl bg-surface-2 px-3.5 py-2.5 shadow-[inset_0_0_0_1px_var(--color-stroke)] focus-within:bg-surface focus-within:shadow-[inset_0_0_0_1px_var(--color-accent),0_0_0_3px_var(--color-accent-soft)]">
            <RichEditor
              ref={notesRef}
              value={notes}
              onChange={setNotes}
              placeholder="Optional — how it felt, what it took, or paste a photo/screenshot…"
              compact
              debounce={0}
              onSubmit={save}
              className="min-h-[68px]"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 pt-1">
          <Select
            value={pillarId || "none"}
            className="h-8 bg-surface shadow-raised"
            options={[
              { value: "none", label: "No pillar" },
              ...pillars.map((p) => ({ value: p.id, label: p.name, lead: <SubjectBadge icon={p.icon} color={p.color} size={15} /> })),
            ]}
            onChange={(v) => setPillarId(v === "none" ? "" : v)}
          />
          <DatePicker value={date} allowClear={false} onChange={(d) => d && setDate(d)} className="h-8 bg-surface shadow-raised">
            <Icon icon={Calendar03Icon} size={14} className="text-fg-3" />
            {relativeDay(date)}
          </DatePicker>
          <div className="flex-1" />
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="solid" onClick={save} disabled={!title.trim()}>
            {win ? "Save" : "Log win"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
