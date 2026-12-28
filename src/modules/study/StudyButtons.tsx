import { BrainIcon, StackIcon } from "@phosphor-icons/react";
import { navigate } from "@/lib/store";
import { Button, IconButton } from "@/ui/core";
import { type DeckCounts, nextStep, STEPS } from "./nextStep";

/** A deck's next step, and beside a due review the way to study all of it. */
export function StudyButtons({ counts, scope, onMastered, size = "sm" }: { counts: DeckCounts; scope: Record<string, string>; onMastered?: boolean; size?: "xs" | "sm" }) {
  const step = nextStep(counts, onMastered);
  if (!step) return null;
  const all = STEPS.all(counts);
  return (
    <>
      {step.kind === "review" && counts.open > counts.due && (
        <IconButton className="anim-fade" size={size} icon={StackIcon} label={`${all.label}, due or not`} onClick={() => navigate("review", { ...scope, ...all.params })} />
      )}
      {/* A new button per step, so the one taking over fades in. */}
      <Button key={step.kind} className="anim-fade tabular" size={size} variant="ghost" icon={size === "xs" ? undefined : BrainIcon} title={step.title} onClick={() => navigate("review", { ...scope, ...step.params })}>
        {step.label}
      </Button>
    </>
  );
}
