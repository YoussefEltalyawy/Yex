import { useEffect, useMemo, useRef, useState } from "react";
import { drawLoop } from "@/lib/draw-loop";
import { daysUntil, formatDate, parseDate, startOfDay } from "@/lib/dates";
import { useSetting } from "@/lib/query";
import { navigate } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Odometer } from "@/ui/Motion";

export const DEFAULT_EXAM_DATE = "2027-06-05";
export const DEFAULT_START_DATE = "2026-09-26";

const LINES = [
  "It's always darkest before dawn.",
  "Per aspera ad astra.",
  "Aim where nobody thinks you can reach.",
  "The summit is taken, never given.",
  "Make this the year they tell stories about.",
  "You were not built for average.",
  "Outwork every doubt they ever had.",
  "Burn now. Shine for a lifetime.",
  "Let your result do the talking.",
  "Someone has to be first. Why not you?",
  "Leave nothing on the page but greatness.",
];

type Star = { x: number; y: number; r: number; phase: number; speed: number };

/** Stars fade over seconds: 15 drawings a second look the same as every screen frame and cost a fraction of it. */
const STAR_FPS = 15;

/** Twinkling starfield, paused while it can't be seen. */
function Stars({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let stars: Star[] = [];
    let stop = () => {};
    let inView = true;
    let w = 0;
    let h = 0;
    const seed = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const rect = canvas.getBoundingClientRect();
      w = rect.width;
      h = rect.height;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      stars = Array.from({ length: Math.round((w * h) / 9000) + 40 }, () => ({
        x: Math.random() * w,
        y: Math.random() * h * 0.82,
        r: Math.random() * 1.1 + 0.3,
        phase: Math.random() * Math.PI * 2,
        speed: 0.4 + Math.random() * 1.1,
      }));
    };
    seed();
    let clock = performance.now();
    const ro = new ResizeObserver(() => {
      seed();
      draw(clock);
    });
    ro.observe(canvas);
    const draw = (t: number) => {
      clock = t;
      ctx.clearRect(0, 0, w, h);
      for (const s of stars) {
        const a = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(s.phase + (t / 1000) * s.speed));
        ctx.globalAlpha = a;
        ctx.fillStyle = "#F2EED8";
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };
    const vis = () => {
      stop();
      if (!document.hidden && inView) stop = drawLoop(STAR_FPS, draw, clock);
    };
    document.addEventListener("visibilitychange", vis);
    const io = new IntersectionObserver(([e]) => {
      inView = e.isIntersecting;
      vis();
    });
    io.observe(canvas);
    return () => {
      stop();
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", vis);
    };
  }, []);
  return <canvas ref={ref} className={cn("pointer-events-none absolute inset-0 size-full", className)} />;
}

function useRotatingLine(ms = 7000) {
  const [i, setI] = useState(() => Math.floor(Math.random() * LINES.length));
  useEffect(() => {
    const id = setInterval(() => setI((v) => (v + 1) % LINES.length), ms);
    return () => clearInterval(id);
  }, [ms]);
  return LINES[i];
}

const fmtLong = (s: string) => formatDate(parseDate(s), { weekday: "long", month: "long", day: "numeric", year: "numeric" });

/** The countdown to the end of Thanaweya Amma — a night sky that brightens toward dawn as the journey progresses. */
export function Countdown() {
  const [examDate] = useSetting("thanaweya.exam_date", DEFAULT_EXAM_DATE);
  const [startDate] = useSetting("thanaweya.start_date", DEFAULT_START_DATE);
  const line = useRotatingLine();

  const { left, total, elapsed, pct, over } = useMemo(() => {
    const left = Math.max(0, daysUntil(examDate));
    const total = Math.max(1, Math.round((parseDate(examDate).getTime() - parseDate(startDate).getTime()) / 86_400_000));
    const elapsed = Math.min(total, Math.max(0, Math.round((startOfDay().getTime() - parseDate(startDate).getTime()) / 86_400_000)));
    return { left, total, elapsed, pct: Math.round((elapsed / total) * 100), over: daysUntil(examDate) < 0 };
  }, [examDate, startDate]);

  // The dawn glow: barely there at the start, warm and bright as the exam nears.
  const dawn = 0.08 + (elapsed / total) * 0.55;

  return (
    <section className="anim-rise relative overflow-hidden rounded-2xl shadow-card" style={{ animationDelay: "20ms", background: "linear-gradient(180deg, #060B18 0%, #0A1122 55%, #101a33 100%)" }} aria-label="Countdown to Thanaweya Amma">
      <Stars />
      {/* dawn glow rising from the horizon */}
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[130%] transition-opacity duration-1000"
        style={{
          opacity: dawn,
          background: "radial-gradient(75% 55% at 50% 108%, rgba(240,196,120,0.5) 0%, rgba(214,150,90,0.22) 34%, transparent 70%)",
        }}
      />
      <div className="relative px-7 py-6 md:px-9 md:py-7">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#ECE9CB]/55">Countdown to Thanaweya Amma</div>
            <div className="mt-2 flex items-baseline gap-3">
              {over ? (
                <span className="font-quote text-[52px] leading-none tracking-[-0.02em] text-[#F2EED8]">The dawn is here.</span>
              ) : (
                <>
                  <Odometer value={String(left)} className="font-quote text-[64px] leading-none tracking-[-0.02em] text-[#F2EED8] tabular" />
                  <span className="font-quote text-[22px] italic text-[#ECE9CB]/75">{left === 1 ? "day" : "days"} left</span>
                </>
              )}
            </div>
            <div key={line} className="anim-fade mt-2.5 font-quote text-[15.5px] italic text-[#ECE9CB]/85" dir="auto">
              {over ? "Go write the ending you want." : line}
            </div>
          </div>
          <button onClick={() => navigate("settings", { section: "thanaweya" })} className="rounded-lg px-2 py-1 text-right transition-colors hover:bg-white/5">
            <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#ECE9CB]/45">{over ? "Finished" : "First exam"}</div>
            <div className="mt-1 text-[14px] font-medium text-[#ECE9CB]/85">{fmtLong(examDate)}</div>
            <div className="mt-0.5 text-xs text-[#ECE9CB]/50">Day {elapsed} of {total} · tap to change</div>
          </button>
        </div>

        {/* the road */}
        <div className="mt-6">
          <div className="relative h-1.5 rounded-full bg-white/10">
            <div
              className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-1000 ease-out"
              style={{
                width: `${pct}%`,
                background: "linear-gradient(90deg, #8f9cc4 0%, #d8cfa4 55%, #f0c478 100%)",
                boxShadow: "0 0 12px rgba(240,196,120,0.45)",
              }}
            />
            {[25, 50, 75].map((m) => (
              <div key={m} className="absolute top-1/2 h-2.5 w-px -translate-y-1/2 bg-white/25" style={{ left: `${m}%` }} />
            ))}
            {/* the traveler */}
            <div
              className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#F2EED8] transition-[left] duration-1000 ease-out"
              style={{ left: `${pct}%`, boxShadow: "0 0 10px rgba(242,238,216,0.9), 0 0 22px rgba(240,196,120,0.6)" }}
            />
          </div>
          <div className="mt-2 flex items-baseline justify-between text-xs text-[#ECE9CB]/55">
            <span>{pct}% of the road behind you</span>
            <span>{over ? "You made it." : `${100 - pct}% to dawn`}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
