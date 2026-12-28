import type { Flashcard, Mistake, ReviewGrade } from "@/lib/types";

export type SourceFilter = "all" | "flashcards" | "mistakes";
export type FormatFilter = "all" | "mcq" | "essay";
export type QueueItem = { kind: "mistake"; item: Mistake } | { kind: "flashcard"; item: Flashcard };

/** Everything a review needs to go on where it was left. */
export interface SavedReview {
  source: SourceFilter;
  all: boolean;
  format: FormatFilter;
  shuffle: boolean;
  queue: QueueItem[] | null;
  /** Ids in the original order, for "In order". */
  order: string[];
  idx: number;
  revealed: boolean;
  hintShown: boolean;
  picked: number | null;
  pickedBool: boolean | null;
  clozeInputs: string[];
  clozeChecked: boolean;
  attempt: string;
  covered: boolean[];
  tally: Record<ReviewGrade, number>;
  streak: number;
  celebrated: boolean;
}

/**
 * Sessions by the params object of their route. A tab, and the back and forward history, keep that same object,
 * so coming back finds its session; starting a review makes a new one, and a closed tab's session is let go.
 */
const sessions = new WeakMap<object, { key: number; saved?: SavedReview }>();
let count = 0;
export function sessionOf(params: object) {
  let s = sessions.get(params);
  if (!s) sessions.set(params, (s = { key: ++count }));
  return s;
}

/** The cards ahead in the original order; the ones coming round again stay last. */
export function inOrder(queue: QueueItem[], idx: number, order: string[]): QueueItem[] {
  const seen = new Set(queue.slice(0, idx + 1).map((q) => q.item.id));
  const at = (q: QueueItem) => (seen.has(q.item.id) ? order.length : order.indexOf(q.item.id));
  return queue.slice(idx + 1).sort((a, b) => at(a) - at(b));
}

const asked = ({ item }: QueueItem) =>
  JSON.stringify("front" in item ? [item.format, item.front, item.any_order, item.choices, item.correct_choice, item.correct_bool] : [item.format, item.question, item.choices, item.correct_choice, item.key_points]);

/**
 * Catches up with what happened to the cards while the review was away: edits show, and what was deleted,
 * mastered or already reviewed elsewhere is gone. `dueBy` is null when the session isn't limited to due cards.
 * Practice is the other way round: it goes over mastered cards, and one that stopped being mastered is gone.
 * Cards already passed are left alone. `changed` says the card on screen now asks something else.
 */
export function catchUp(queue: QueueItem[], idx: number, fresh: Map<string, Mistake | Flashcard>, dueBy: string | null, practice = false): { queue: QueueItem[]; changed: boolean } {
  const seen = new Set(queue.slice(0, idx).map((q) => q.item.id));
  const next = queue.slice(0, idx);
  for (const q of queue.slice(idx)) {
    const item = fresh.get(q.item.id);
    if (!item) continue;
    // A card marked "Again" was just moved to tomorrow, and is still owed its second go.
    const again = seen.has(item.id);
    if (!again && ((item.status === "mastered") !== practice || (dueBy && (item.next_review_at ?? "") > dueBy))) continue;
    seen.add(item.id);
    next.push({ kind: q.kind, item } as QueueItem);
  }
  const was = queue[idx];
  const now = next[idx];
  return { queue: next, changed: !!was && (!now || now.item.id !== was.item.id || asked(now) !== asked(was)) };
}
