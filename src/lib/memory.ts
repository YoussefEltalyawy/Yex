import type { Flashcard, Mistake, ReviewGrade } from "@/lib/types";

type Item = Pick<Mistake | Flashcard, "status" | "review_count" | "last_reviewed_at">;

/** How well a card is known, as a moon: `lit` is the share of it that shines, `waning` lights it from the other side. */
export interface Memory {
  word: "New" | "Not yet" | "Faint" | "Forming" | "Clear" | "By heart" | "Fading";
  lit: number;
  waning: boolean;
}

const LIT = [0, 0.22, 0.5, 0.78] as const;
const WORDS = ["Faint", "Forming", "Clear"] as const;
const DAY = 86_400_000;
/** Days without seeing a mastered card before its moon starts to wane. A reminder by time alone; it never makes a card due. */
export const FADES_AFTER = 30;

/** Read from the review ladder, so there is nothing extra to store. */
export function memoryOf(item: Item, now = Date.now()): Memory {
  if (item.status === "mastered") {
    const days = item.last_reviewed_at ? (now - new Date(item.last_reviewed_at).getTime()) / DAY : 0;
    if (days < FADES_AFTER) return { word: "By heart", lit: 1, waning: false };
    return { word: "Fading", lit: days < 2 * FADES_AFTER ? LIT[3] : days < 3 * FADES_AFTER ? LIT[2] : LIT[1], waning: true };
  }
  // Marked as reviewing by hand, a card can hold more steps than mastering takes.
  const step = Math.min(Math.max(item.review_count ?? 0, 0), 3);
  if (step) return { word: WORDS[step - 1], lit: LIT[step], waning: false };
  return { word: item.last_reviewed_at ? "Not yet" : "New", lit: 0, waning: false };
}

/** The same card right after a grade, in step with `review_mistake` and `review_flashcard` in hooks.rs. */
export function graded<T extends Item>(item: T, grade: ReviewGrade, keepsMastered = false, now = Date.now()): T {
  const c = item.review_count ?? 0;
  const review_count = grade === "again" ? 0 : grade === "hard" ? c : grade === "good" ? c + 1 : c + 2;
  const mastered = grade !== "again" && (keepsMastered || review_count >= 4);
  return { ...item, review_count, last_reviewed_at: new Date(now).toISOString(), status: mastered ? "mastered" : "front" in item ? "learning" : "reviewing" };
}
