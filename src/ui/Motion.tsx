import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

/** Rolling digits: each changed character slides in from above (odometer feel). */
export function Odometer({ value, className }: { value: string; className?: string }) {
  return (
    <span className={cn("inline-flex tabular", className)} aria-label={value}>
      {value.split("").map((ch, i) => (
        <span key={i} className="relative inline-block overflow-hidden">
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
