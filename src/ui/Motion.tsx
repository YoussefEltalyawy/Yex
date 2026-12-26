import { Children, isValidElement, type Key, type ReactElement, type ReactNode, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

/** Matches the .fold animations in index.css. */
const FOLD_MS = 220;

/**
 * Keeps something on screen while its exit animation plays. Returns the content to draw (the last open content while
 * closing), or null once it is gone. Closing content must be `inert` so it can't be clicked, focused or typed into.
 */
export function usePresence<T>(open: boolean, content: T, ms: number): { content: T; closing: boolean } | null {
  const last = useRef(content);
  if (open) last.current = content;
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  useEffect(() => {
    if (open || !mounted) return;
    const t = window.setTimeout(() => setMounted(false), ms);
    return () => window.clearTimeout(t);
  }, [open, mounted, ms]);
  return open || mounted ? { content: last.current, closing: !open } : null;
}

function Fold({ open, enter, clip = true, children }: { open: boolean; enter: boolean; clip?: boolean; children: ReactNode }) {
  const animate = useRef(enter);
  if (!open) animate.current = true;
  return (
    <div className={cn("fold", !open ? "fold-out" : animate.current && "fold-in", clip && "fold-clip")} inert={!open}>
      <div>{children}</div>
    </div>
  );
}

/** A section that folds open and closed. Drawn at rest when it is already open on first render. */
export function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  const p = usePresence(open, children, FOLD_MS);
  const first = useRef(true);
  useEffect(() => {
    first.current = false;
  }, []);
  if (!p) return null;
  return (
    <Fold open={!p.closing} enter={!first.current}>
      {p.content}
    </Fold>
  );
}

/**
 * A list whose rows fold in when added, fold out when removed and glide when reordered. Children need keys.
 * Rows present on first render don't animate, so give the list a new `key` when it shows a different set (view, loaded).
 */
export function MotionList({ children, clip }: { children: ReactNode; clip?: boolean }) {
  type Row = { key: Key; el: ReactElement; open: boolean; enter: boolean };
  const rows = useRef<Row[] | null>(null);
  const nodes = useRef(new Map<Key, HTMLElement>());
  const before = useRef<Map<Key, number> | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);

  const prev = rows.current;
  const next = Children.toArray(children).filter(isValidElement) as ReactElement[];
  const known = new Map(prev?.map((r) => [r.key, r]));
  const merged: Row[] = next.map((el) => ({ key: el.key!, el, open: true, enter: !!prev && !known.get(el.key!)?.open }));
  for (const [i, r] of (prev ?? []).entries()) {
    if (merged.some((m) => m.key === r.key)) continue;
    // A leaving row stays right after the row it followed.
    const after = i ? merged.findIndex((m) => m.key === prev![i - 1].key) : -1;
    merged.splice(after + 1, 0, { ...r, open: false });
  }
  const order = (list: Row[]) => list.filter((r) => known.get(r.key) && merged.some((m) => m.key === r.key)).map((r) => r.key);
  if (prev && order(prev).join() !== order(merged).join()) before.current = new Map([...nodes.current].map(([k, n]) => [k, n.offsetTop]));

  useLayoutEffect(() => {
    rows.current = merged;
    const from = before.current;
    before.current = null;
    if (!from || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const [k, n] of nodes.current) {
      const dy = (from.get(k) ?? n.offsetTop) - n.offsetTop;
      if (dy) n.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 280, easing: "cubic-bezier(0.4, 0, 0.2, 1)" });
    }
  });

  const leaving = merged.filter((r) => !r.open).map((r) => r.key).join();
  useEffect(() => {
    if (!leaving) return;
    const t = window.setTimeout(() => {
      rows.current = rows.current!.filter((r) => r.open);
      redraw();
    }, FOLD_MS);
    return () => window.clearTimeout(t);
  }, [leaving]);

  return merged.map((r) => (
    <div
      key={r.key}
      ref={(n) => {
        if (n) nodes.current.set(r.key, n);
        else nodes.current.delete(r.key);
      }}
    >
      <Fold open={r.open} enter={r.enter} clip={clip}>
        {r.el}
      </Fold>
    </div>
  ));
}

/** Rolling digits: each changed character slides in from above (odometer feel). */
export function Odometer({ value, className }: { value: string; className?: string }) {
  return (
    <span data-calm className={cn("inline-flex tabular", className)} aria-label={value}>
      {value.split("").map((ch, i) => (
        <span key={i} className="relative inline-block [overflow-clip-margin:0.1em] [overflow:clip]">
          <span key={ch} className="inline-block" style={{ animation: "digit-in 360ms var(--ease-spring)" }}>
            {ch}
          </span>
        </span>
      ))}
    </span>
  );
}

/** Animates a number up from 0 (or its previous value) when it changes. */
export function useCountUp(target: number, ms = 700) {
  const [v, setV] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      const e = 1 - Math.pow(1 - p, 3);
      setV(a + (target - a) * e);
      if (p < 1) raf = requestAnimationFrame(step);
      else from.current = target;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

const CONFETTI_COLORS = ["#2e6de9", "#00a878", "#e4ac11", "#ff8028", "#783ce6", "#e83248", "#0096be"];

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  rot: number;
  vrot: number;
  tilt: number;
  vtilt: number;
  color: string;
  round: boolean;
}

/** Tasteful dual-cannon canvas confetti burst in YEX's palette; respects reduced motion. */
export function ConfettiBurst({ active }: { active: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [alive, setAlive] = useState(false);

  useEffect(() => {
    if (!active) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setAlive(true);
  }, [active]);

  useEffect(() => {
    if (!alive) return;
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.scale(dpr, dpr);

    const particles: Particle[] = [];
    const spawn = (originX: number, originY: number, minAngle: number, maxAngle: number, count: number, minSpd: number, maxSpd: number) => {
      for (let i = 0; i < count; i++) {
        const angle = minAngle + Math.random() * (maxAngle - minAngle);
        const speed = minSpd + Math.random() * (maxSpd - minSpd);
        particles.push({
          x: originX,
          y: originY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          w: 7 + Math.random() * 6,
          h: 5 + Math.random() * 5,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 0.24,
          tilt: Math.random() * Math.PI,
          vtilt: 0.08 + Math.random() * 0.14,
          color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
          round: i % 4 === 0,
        });
      }
    };
    // Center burst from the Session Complete medal + side cannons framing the card.
    spawn(w * 0.55, h * 0.46, -Math.PI, 0, 56, 6, 15);
    spawn(w * 0.2, h * 0.65, -Math.PI * 0.46, -Math.PI * 0.2, 30, 10, 18);
    spawn(w * 0.88, h * 0.65, -Math.PI * 0.8, -Math.PI * 0.54, 30, 10, 18);

    const start = performance.now();
    const duration = 3000;
    let raf = 0;

    const tick = (t: number) => {
      const elapsed = t - start;
      ctx.clearRect(0, 0, w, h);
      const fade = elapsed > duration - 750 ? Math.max(0, (duration - elapsed) / 750) : 1;

      for (const p of particles) {
        p.vx *= 0.98;
        p.vy = p.vy * 0.98 + 0.24;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vrot;
        p.tilt += p.vtilt;

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(1, Math.cos(p.tilt));
        ctx.globalAlpha = fade;
        ctx.fillStyle = p.color;
        if (p.round) {
          ctx.beginPath();
          ctx.arc(0, 0, p.w * 0.45, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        }
        ctx.restore();
      }

      if (elapsed < duration) {
        raf = requestAnimationFrame(tick);
      } else {
        setAlive(false);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [alive]);

  if (!alive) return null;
  return createPortal(
    <canvas ref={ref} className="pointer-events-none fixed inset-0 z-[90] h-full w-full" aria-hidden="true" />,
    document.body,
  );
}

/** Matches .slide-in and .slide-out. */
const SLIDE_MS = 260;

/**
 * Shows one page of something ordered (a week, a month) and slides to the next: forward when `id` grows, back when it
 * shrinks. The page that leaves stays on screen until it has slid out.
 */
export function Slide({ id, children, className }: { id: string; children: ReactNode; className?: string }) {
  const last = useRef({ id, node: children });
  const [out, setOut] = useState<{ id: string; node: ReactNode; dir: number } | null>(null);
  if (last.current.id !== id) setOut({ ...last.current, dir: id > last.current.id ? 1 : -1 });
  last.current = { id, node: children };
  useEffect(() => {
    if (!out) return;
    const t = window.setTimeout(() => setOut(null), SLIDE_MS);
    return () => window.clearTimeout(t);
  }, [out]);
  const moving = out && out.id !== id;
  return (
    <div className={cn("grid min-w-0 [&>*]:min-w-0 [&>*]:[grid-area:1/1]", className)} style={{ "--dir": out?.dir ?? 1 } as React.CSSProperties}>
      {moving && (
        <div key={out.id} inert className="slide-out">
          {out.node}
        </div>
      )}
      <div key={id} className={moving ? "slide-in" : undefined}>
        {children}
      </div>
    </div>
  );
}

export type Leaving<T> = { item: T; key: string; state: "in" | "on" | "out" };

/** For things placed freely (calendar blocks): the items plus the ones just removed, so each can animate in and out. */
export function useLeaving<T>(items: T[], keyOf: (item: T) => string, ms: number): Leaving<T>[] {
  const rows = useRef<Map<string, Leaving<T>> | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const prev = rows.current;
  const next = new Map<string, Leaving<T>>();
  for (const item of items) {
    const key = keyOf(item);
    const was = prev?.get(key);
    next.set(key, { item, key, state: !prev ? "on" : was && was.state !== "out" ? was.state : "in" });
  }
  for (const [key, r] of prev ?? []) if (!next.has(key)) next.set(key, { ...r, state: "out" });
  useLayoutEffect(() => {
    rows.current = next;
  });
  const leaving = [...next.values()].filter((r) => r.state === "out").map((r) => r.key).join();
  useEffect(() => {
    if (!leaving) return;
    const t = window.setTimeout(() => {
      rows.current = new Map([...rows.current!].filter(([, r]) => r.state !== "out"));
      redraw();
    }, ms);
    return () => window.clearTimeout(t);
  }, [leaving, ms]);
  return [...next.values()];
}
