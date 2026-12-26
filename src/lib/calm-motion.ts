import { drawLoop, inFront, onLeave } from "./draw-loop";

/**
 * Sets the pace of motion that goes on for hours. The browser moves CSS animations on every frame of the screen, and on
 * a 180 Hz one a few drifting pixels keep the processor and the graphics chip busy. So this moves them itself:
 * - anything that repeats forever, at SLOW_FPS;
 * - whatever plays again and again inside `[data-calm]` (a ticking clock), at TICK_FPS.
 * While another window is in use, the first rests where it is (see draw-loop.ts) and the second lands at once.
 */
const SLOW_FPS = 15;
const TICK_FPS = 60;

function createPace(fps: number) {
  const list = new Set<Animation>();
  let stop: (() => void) | null = null;
  let last = 0;
  const halt = () => {
    stop?.();
    stop = null;
  };
  const step = (t: number) => {
    const passed = last ? t - last : 0;
    last = t;
    for (const a of list) {
      // Its element left, or its style no longer asks for it.
      if (a.playState === "idle") {
        list.delete(a);
        continue;
      }
      const at = Number(a.currentTime ?? 0) + passed;
      if (at < Number(a.effect?.getComputedTiming().endTime ?? 0)) a.currentTime = at;
      else {
        a.finish();
        list.delete(a);
      }
    }
    if (!list.size) halt();
  };
  return {
    has: (a: Animation) => list.has(a),
    add(a: Animation) {
      a.pause();
      list.add(a);
      if (stop) return;
      last = 0;
      stop = drawLoop(fps, step);
    },
    land() {
      halt();
      for (const a of list) if (a.playState !== "idle") a.finish();
      list.clear();
    },
  };
}

let started = false;

/** Called once, when the app starts. */
export function initCalmMotion() {
  if (started) return;
  started = true;
  const slow = createPace(SLOW_FPS);
  const ticks = createPace(TICK_FPS);
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const take = (e: Event) => {
    const el = e.target;
    if (!(el instanceof Element)) return;
    for (const a of el.getAnimations()) {
      if (slow.has(a) || ticks.has(a) || a.playState === "finished") continue;
      if (a.effect?.getTiming().iterations === Infinity) {
        if (reduced.matches) a.cancel();
        else slow.add(a);
      } else if (el.closest("[data-calm]")) {
        if (inFront()) ticks.add(a);
        else a.finish();
      }
    }
  };
  document.addEventListener("animationstart", take);
  document.addEventListener("transitionrun", take);
  onLeave(ticks.land);
}
