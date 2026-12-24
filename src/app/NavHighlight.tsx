import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { pageZoom } from "@/lib/utils";

const LEAD_MS = 220;
const TRAIL_MS = 340;
/** How far the pill may stretch while it travels, so a long trip doesn't paint half the sidebar. */
const STRETCH = 20;

const ease = (t: number) => 1 - (1 - Math.min(1, t)) ** 3;

interface Box {
  top: number;
  bottom: number;
  left: number;
  width: number;
}

/**
 * The one selected pill of the sidebar. It sits behind the row marked `data-nav-active` and flows to the next one:
 * the edge facing the new page leads, the other catches up. It must be a direct child of the (relative, isolated) sidebar.
 */
export function NavHighlight() {
  const el = useRef<HTMLDivElement>(null);
  const pin = useRef<{ row: HTMLElement | null; box: Box; from: Box; t: number; last: number; frame: number } | null>(null);

  const place = useCallback(() => {
    const pill = el.current!;
    const side = pill.parentElement!;
    const row = side.querySelector<HTMLElement>("[data-nav-active]");
    const p = (pin.current ??= { row: null, box: { top: 0, bottom: 0, left: 0, width: 0 }, from: { top: 0, bottom: 0, left: 0, width: 0 }, t: TRAIL_MS, last: 0, frame: 0 });
    if (!row) {
      p.row = null;
      pill.style.opacity = "0";
      return;
    }
    if (row !== p.row) {
      // Coming from nowhere it fades in where it belongs; from another row it travels.
      const travel = p.row && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      p.row = row;
      p.from = { ...p.box };
      p.t = travel ? 0 : TRAIL_MS;
      p.last = performance.now();
    }
    const zoom = pageZoom();
    const base = side.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    const goal = { top: (r.top - base.top) / zoom, bottom: (r.bottom - base.top) / zoom, left: (r.left - base.left) / zoom, width: r.width / zoom };
    const lead = ease(p.t / LEAD_MS);
    const trail = ease(p.t / TRAIL_MS);
    const mix = (a: number, b: number, k: number) => a + (b - a) * k;
    const down = goal.top > p.from.top;
    const box = { top: mix(p.from.top, goal.top, down ? trail : lead), bottom: mix(p.from.bottom, goal.bottom, down ? lead : trail), left: mix(p.from.left, goal.left, lead), width: mix(p.from.width, goal.width, lead) };
    const longest = Math.max(goal.bottom - goal.top, p.from.bottom - p.from.top) + STRETCH;
    if (box.bottom - box.top > longest) down ? (box.top = box.bottom - longest) : (box.bottom = box.top + longest);
    p.box = box;

    // Rows scroll and fold away inside the subject list: show no more of the pill than of its row.
    let top = -Infinity;
    let bottom = Infinity;
    if (p.t >= TRAIL_MS)
      for (let a = row.parentElement; a && a !== side; a = a.parentElement) {
        if (getComputedStyle(a).overflowY === "visible") continue;
        const c = a.getBoundingClientRect();
        top = Math.max(top, (c.top - base.top) / zoom);
        bottom = Math.min(bottom, (c.bottom - base.top) / zoom);
      }
    pill.style.opacity = "1";
    pill.style.transform = `translate(${box.left}px, ${box.top}px)`;
    pill.style.width = `${box.width}px`;
    pill.style.height = `${box.bottom - box.top}px`;
    pill.style.clipPath = top > box.top || bottom < box.bottom ? `inset(${Math.max(0, top - box.top)}px 0 ${Math.max(0, box.bottom - bottom)}px 0)` : "";
  }, []);

  const follow = useCallback(() => {
    place();
    const p = pin.current!;
    if (p.frame || p.t >= TRAIL_MS) return;
    const step = () => {
      const now = performance.now();
      // The new page mounts in this same moment and may drop a frame: never skip ahead by more than one.
      p.t += Math.min(now - p.last, 20);
      p.last = now;
      place();
      p.frame = p.t < TRAIL_MS ? requestAnimationFrame(step) : 0;
    };
    p.frame = requestAnimationFrame(step);
  }, [place]);

  // The sidebar redraws this with every page change.
  useLayoutEffect(follow);
  useEffect(() => {
    // Sections fold, the sidebar narrows and the list scrolls without redrawing it.
    const side = el.current!.parentElement!;
    const watch = new ResizeObserver(follow);
    watch.observe(side);
    for (const part of side.querySelectorAll("[data-nav-part]")) watch.observe(part);
    side.addEventListener("scroll", follow, { capture: true, passive: true });
    return () => {
      watch.disconnect();
      side.removeEventListener("scroll", follow, { capture: true });
      cancelAnimationFrame(pin.current?.frame ?? 0);
      if (pin.current) pin.current.frame = 0;
    };
  }, [follow]);

  return <div ref={el} aria-hidden className="pointer-events-none absolute left-0 top-0 -z-10 rounded-lg bg-selected opacity-0 transition-opacity duration-150" />;
}
