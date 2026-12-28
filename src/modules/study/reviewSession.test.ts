import { describe, expect, it } from "vitest";
import type { Flashcard } from "@/lib/types";
import { catchUp, inOrder, type QueueItem, sessionOf } from "./reviewSession";

const card = (id: string, more: Partial<Flashcard> = {}) => ({ id, format: "basic", front: id, choices: [], status: "learning", next_review_at: "2026-12-28", ...more }) as Flashcard;
const queue = (...ids: string[]): QueueItem[] => ids.map((id) => ({ kind: "flashcard", item: card(id) }));
const ids = (q: QueueItem[]) => q.map((x) => x.item.id).join("");
const db = (...cards: Flashcard[]) => new Map(cards.map((c) => [c.id, c]));

describe("review sessions", () => {
  it("belong to one start of a review", () => {
    const params = { start: "1" };
    expect(sessionOf(params)).toBe(sessionOf(params));
    expect(sessionOf(params)).not.toBe(sessionOf({ start: "1" }));
  });
  it("puts the cards ahead in order, repeats last", () => {
    expect(ids(inOrder(queue("d", "b", "d", "c", "a"), 1, ["a", "b", "c", "d"]))).toBe("acd");
  });
  it("keeps the order and the repeats after a break", () => {
    const again = card("a", { next_review_at: "2026-12-29" });
    const r = catchUp(queue("a", "c", "b", "a"), 1, db(again, card("b"), card("c")), "2026-12-28");
    expect(ids(r.queue)).toBe("acba");
    expect(r.changed).toBe(false);
  });
  it("keeps mastered cards when practising, and drops the ones no longer mastered", () => {
    const done = (id: string) => card(id, { status: "mastered", next_review_at: "2027-02-01" });
    const r = catchUp(queue("a", "b", "c", "a"), 1, db(card("a"), done("b"), card("c")), null, true);
    expect(ids(r.queue)).toBe("aba");
  });
  it("drops what was deleted, mastered or reviewed elsewhere", () => {
    const fresh = db(card("a"), card("c", { status: "mastered" }), card("d", { next_review_at: "2026-12-31" }), card("e"));
    expect(ids(catchUp(queue("a", "b", "c", "d", "e"), 0, fresh, "2026-12-28").queue)).toBe("ae");
    expect(ids(catchUp(queue("a", "b", "c", "d", "e"), 0, fresh, null).queue)).toBe("ade");
  });
  it("shows edits, and says when the open card asks something else", () => {
    const r = catchUp(queue("a", "b"), 0, db(card("a", { front: "new" }), card("b")), null);
    expect(r.changed).toBe(true);
    expect((r.queue[0].item as Flashcard).front).toBe("new");
    expect(catchUp(queue("a", "b"), 0, db(card("a", { back: "new" }), card("b")), null).changed).toBe(false);
    expect(catchUp(queue("a", "b"), 0, db(card("b")), null).changed).toBe(true);
  });
});
