import { type CSSProperties, useEffect, useRef, useState } from "react";
import { timeAgo } from "@/lib/dates";
import { type Memory, memoryOf } from "@/lib/memory";
import type { Flashcard, Mistake } from "@/lib/types";
import { cn } from "@/lib/utils";

/** The lit part: the round edge, then the shadow's edge, which slides from one side (new) to the other (full). */
function litPath(lit: number) {
  const x = 8 * (1 - 2 * lit);
  const k = x * 0.5523;
  return `M0 -8C4.418 -8 8 -4.418 8 0C8 4.418 4.418 8 0 8C${k} 8 ${x} 4.418 ${x} 0C${x} -4.418 ${k} -8 0 -8Z`;
}

/** Every phase has the same points, so CSS can move between them. */
export function Moon({ lit, waning = false, size = 14, ms = 600 }: { lit: number; waning?: boolean; size?: number; ms?: number }) {
  // A new or full moon looks the same from both sides, so it keeps its side and the next phase grows out of it.
  const side = useRef(waning);
  if (lit > 0 && lit < 1) side.current = waning;
  return (
    <svg viewBox="-9 -9 18 18" width={size} height={size} fill="none" aria-hidden className="block shrink-0">
      <circle r="8" stroke="currentColor" strokeOpacity={0.35} strokeWidth={Math.min(1.2, 18 / size)} />
      <path
        fill="currentColor"
        transform={side.current ? "scale(-1 1)" : undefined}
        style={{ d: `path("${litPath(lit)}")`, transition: `d ${ms}ms var(--ease-out)` } as CSSProperties}
      />
    </svg>
  );
}

function Mark({ memory, title, className, ms }: { memory: Memory; title?: string; className?: string; ms?: number }) {
  return (
    <span title={title} className={cn("inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap font-quote text-sm text-fg-2", className)}>
      <Moon lit={memory.lit} waning={memory.waning} ms={ms} />
      <span key={memory.word} className="anim-fade">
        {memory.word}
      </span>
    </span>
  );
}

const STATUS: Record<string, string> = { open: "New", new: "New", learning: "Learning", reviewing: "Reviewing", mastered: "Mastered" };

/** How well a card is known: its moon, and the word for it. */
export function MemoryMark({ item, className }: { item: Mistake | Flashcard; className?: string }) {
  return <Mark memory={memoryOf(item)} title={[STATUS[item.status], item.last_reviewed_at && `last seen ${timeAgo(item.last_reviewed_at)}`].filter(Boolean).join(" · ")} className={className} />;
}

/** Remount it with a new key to play it: the card just graded, moving from what it was to what it is now. */
export function MemoryChange({ from, to }: { from: Memory; to: Memory }) {
  const [now, setNow] = useState(from);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const move = setTimeout(() => setNow(to), 80);
    const leave = setTimeout(() => setGone(true), 1150);
    return () => (clearTimeout(move), clearTimeout(leave));
  }, []);
  return (
    <span aria-live="polite" className={cn("anim-fade flex transition-opacity duration-300", gone && "opacity-0")}>
      <Mark memory={now} title="The card you just did" ms={450} />
    </span>
  );
}

/** Fills up when it appears. `still` shows it already there, for a result seen before. */
export function MoonRise({ lit, still }: { lit: number; still: boolean }) {
  const [now, setNow] = useState(still ? lit : 0);
  useEffect(() => {
    const t = setTimeout(() => setNow(lit), 250);
    return () => clearTimeout(t);
  }, [lit]);
  return <Moon lit={now} size={72} ms={1200} />;
}
