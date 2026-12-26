/** How long things keep moving after another window takes over, so a quick look elsewhere doesn't stop them. */
const GRACE_MS = 1500;

const CHECK_MS = 1500;

/** Whether YEX is the window in use. */
let front = typeof document === "undefined" || document.hasFocus();
/** Whether anything may move: while YEX is in front, or the mouse is over it. */
let awake = true;
let sleep = 0;
const loops = new Set<{ go: () => void; rest: () => void }>();
const leaving = new Set<() => void>();

export const inFront = () => front;
export const onLeave = (cb: () => void) => void leaving.add(cb);

function report(now: boolean) {
  if (now === front) return;
  front = now;
  if (front) wake();
  else {
    doze();
    for (const cb of leaving) cb();
  }
}
let check = () => report(document.hasFocus());
/** Lets the desktop app say whether its window is in front: the page isn't always told. */
export function followWindow(ask: () => Promise<boolean>) {
  check = () => void ask().then(report, () => {});
  check();
  window.setInterval(() => check(), CHECK_MS);
}

function doze() {
  window.clearTimeout(sleep);
  sleep = window.setTimeout(() => {
    if (front) return;
    awake = false;
    for (const l of loops) l.rest();
  }, GRACE_MS);
}
function wake() {
  window.clearTimeout(sleep);
  if (!front) doze();
  if (awake) return;
  awake = true;
  for (const l of loops) l.go();
}
if (typeof window !== "undefined") {
  window.addEventListener("blur", () => check());
  window.addEventListener("focus", () => check());
  window.addEventListener("pointermove", () => (awake && front ? undefined : wake()), { passive: true });
  if (!front) doze();
}

/**
 * Calls `draw` about `fps` times a second while YEX is in use. It sleeps between drawings instead of asking for every
 * screen frame and skipping most: on a fast screen, the asking alone keeps the graphics chip awake. The time it hands
 * over stands still while it rests, so nothing jumps when it goes on; `from` continues an earlier loop's time.
 * Returns a function that stops it.
 */
export function drawLoop(fps: number, draw: (t: number) => void, from = performance.now()): () => void {
  let raf = 0;
  let timer = 0;
  let time = from;
  let last = 0;
  let on = false;
  const frame = (t: number) => {
    if (last) time += t - last;
    last = t;
    draw(time);
    if (on) timer = window.setTimeout(() => (raf = requestAnimationFrame(frame)), 1000 / fps - 8);
  };
  const loop = {
    go() {
      if (on) return;
      on = true;
      last = 0;
      raf = requestAnimationFrame(frame);
    },
    rest() {
      on = false;
      window.clearTimeout(timer);
      cancelAnimationFrame(raf);
    },
  };
  loops.add(loop);
  if (awake) loop.go();
  return () => {
    loop.rest();
    loops.delete(loop);
  };
}
