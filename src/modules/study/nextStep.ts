/** What a deck holds. `open` is everything not mastered yet, due or not. */
export interface DeckCounts {
  due: number;
  open: number;
  mastered: number;
}

export type StepKind = "review" | "all" | "practice";
export interface Step {
  kind: StepKind;
  label: string;
  title: string;
  /** Route params that make the session hold exactly the cards the label counts. */
  params: Record<string, string>;
}

/** A card with no date has never been scheduled, so it is due. */
export const isDue = (date: string | null | undefined, today: string) => !date || date.slice(0, 10) <= today;

export function countDeck(items: { status: string; next_review_at: string | null }[], today: string): DeckCounts {
  const open = items.filter((i) => i.status !== "mastered");
  return { due: open.filter((i) => isDue(i.next_review_at, today)).length, open: open.length, mastered: items.length - open.length };
}

export const STEPS: Record<StepKind, (c: DeckCounts) => Step> = {
  review: (c) => ({ kind: "review", label: `Review · ${c.due}`, title: "What's due today", params: {} }),
  all: (c) => ({ kind: "all", label: `Study all · ${c.open}`, title: "Everything not mastered yet, due or not", params: { all: "1" } }),
  practice: () => ({ kind: "practice", label: "Practice again", title: "Go over what you've mastered", params: { practice: "1" } }),
};

/** The one rule for every deck: what is due, else what isn't mastered yet, else practice. Nothing at all gives null. */
export function nextStep(c: DeckCounts, onMastered = false): Step | null {
  if (c.mastered && (onMastered || !c.open)) return STEPS.practice(c);
  if (c.due) return STEPS.review(c);
  return c.open ? STEPS.all(c) : null;
}
