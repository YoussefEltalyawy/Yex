import { useEffect, useState } from "react";
import { fmtClock } from "@/lib/dates";
import type { TimerMode } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Odometer } from "@/ui/Motion";

export type ClockStyle = "default" | "flip" | "matrix" | "gauge" | "pie" | "bar";

export const CLOCK_STYLES: { key: ClockStyle; label: string; hint: string }[] = [
  { key: "default", label: "Classic", hint: "Editorial serif" },
  { key: "flip", label: "Flip clock", hint: "Folding cards" },
  { key: "matrix", label: "Dot matrix", hint: "5×7 LED grid" },
  { key: "gauge", label: "Gauge", hint: "250° dial arc" },
  { key: "pie", label: "Pie", hint: "Sweeping sector" },
  { key: "bar", label: "Progress bar", hint: "Studio track" },
];

/** Whole seconds as every clock shows them, so dials and labels never disagree with the digits. */
const shown = (sec: number) => Math.max(0, Math.round(sec));

/* ---------------- 1. Flip Clock ---------------- */

const FLIP_MS = 400;

function FlipCard({ value, label, dark, paused }: { value: string; label: string; dark: boolean; paused: boolean }) {
  // Derived while rendering, so the new number never shows on the bottom half before its flap has landed.
  const [flip, setFlip] = useState({ from: value, to: value, id: 0 });
  const [landed, setLanded] = useState(0);
  let cur = flip;
  if (flip.to !== value) {
    cur = { from: flip.to, to: value, id: flip.id + 1 };
    setFlip(cur);
  }
  const flipping = cur.id !== landed;
  useEffect(() => {
    const t = window.setTimeout(() => setLanded(cur.id), FLIP_MS);
    return () => clearTimeout(t);
  }, [cur.id]);

  const half = "absolute inset-x-0 h-1/2 overflow-hidden";
  // A YEX card folded in half. Solid colours: a see-through flap would show the number under it.
  const top = cn(half, "top-0 rounded-t-[18px]", dark ? "bg-[#1b2030]" : "bg-white");
  const bottom = cn(half, "bottom-0 rounded-b-[18px]", dark ? "bg-[#171b29]" : "bg-[#fbfaf6]");
  // Pausing dims the numbers only: a see-through tile would show the scene behind it.
  const num = (v: string, low = false) => (
    <div className={cn("flex h-[152px] w-full select-none items-center justify-center pb-1 font-quote text-[106px] font-light leading-none tracking-[-0.04em] tabular transition-opacity duration-300", dark ? "text-white" : "text-fg", low && "-translate-y-1/2", paused && "opacity-45")}>{v}</div>
  );
  const shade = (anim: string) => <div className={cn("absolute inset-0 opacity-0", dark ? "bg-black" : "bg-fg/25")} style={{ animation: anim }} />;

  return (
    <div className="flex flex-col items-center gap-2">
      <div
        aria-label={`${value} ${label.toLowerCase()}`}
        className={cn(
          "relative h-[152px] w-[164px] rounded-[18px]",
          dark ? "shadow-[0_16px_40px_rgb(0_0_0/0.35)]" : "shadow-[0_1px_2px_rgb(var(--fg-rgb)/0.07),0_14px_32px_-12px_rgb(var(--fg-rgb)/0.2)]",
        )}
      >
        <div className={top}>{num(cur.to)}</div>
        <div className={bottom}>
          {num(flipping ? cur.from : cur.to, true)}
          {flipping && <div key={cur.id}>{shade(`flap-shade ${FLIP_MS / 2}ms ease-in ${FLIP_MS / 2}ms`)}</div>}
        </div>
        {flipping && (
          <div key={cur.id} aria-hidden>
            <div className={cn(top, "z-10 origin-bottom [backface-visibility:hidden]")} style={{ animation: `flap-top ${FLIP_MS / 2}ms ease-in both` }}>
              {num(cur.from)}
              {shade(`flap-shade ${FLIP_MS / 2}ms ease-in both`)}
            </div>
            <div className={cn(bottom, "z-10 origin-top [backface-visibility:hidden]")} style={{ animation: `flap-bottom ${FLIP_MS / 2}ms ease-out ${FLIP_MS / 2}ms both` }}>
              {num(cur.to, true)}
              {shade(`flap-shade ${FLIP_MS / 2}ms ease-out ${FLIP_MS / 2}ms reverse both`)}
            </div>
          </div>
        )}
        {/* Rim light and the fold */}
        <div className={cn("pointer-events-none absolute inset-0 z-20 rounded-[18px]", dark ? "shadow-[inset_0_0_0_1px_rgb(255_255_255/0.1)]" : "shadow-[inset_0_0_0_1px_rgb(var(--fg-rgb)/0.06)]")} />
        <div className={cn("pointer-events-none absolute inset-x-0 top-[75px] z-20 h-px", dark ? "bg-black/60" : "bg-fg/12")} />
      </div>
      <span className={cn("text-xs font-medium", dark ? "text-white/60" : "text-fg-3")}>{label}</span>
    </div>
  );
}

function FlipClock({ seconds, dark, paused }: { seconds: number; dark: boolean; paused: boolean }) {
  const s = shown(seconds);
  const pad = (n: number) => String(n).padStart(2, "0");
  const hours = s >= 3600;
  const dot = cn("size-1.5 rounded-full", dark ? "bg-white/45" : "bg-fg/30");
  const colon = (
    <div className="mb-5 flex w-9 flex-col items-center gap-3">
      <span className={dot} />
      <span className={dot} />
    </div>
  );
  return (
    <div className="flex items-center">
      {/* The hours tile makes its own room when the first hour passes. */}
      <div
        aria-hidden={!hours}
        className="flex justify-end transition-[width,opacity,scale] duration-500 ease-out"
        style={{ width: hours ? 200 : 0, opacity: hours ? 1 : 0, scale: hours ? "1" : "0.9" }}
      >
        <div className="flex w-[200px] shrink-0 items-center">
          <FlipCard value={pad(Math.floor(s / 3600))} label="Hours" dark={dark} paused={paused} />
          {colon}
        </div>
      </div>
      <FlipCard value={pad(Math.floor((s % 3600) / 60))} label="Minutes" dark={dark} paused={paused} />
      {colon}
      <FlipCard value={pad(s % 60)} label="Seconds" dark={dark} paused={paused} />
    </div>
  );
}

/* ---------------- 2. Dot Matrix ---------------- */

const GLYPHS: Record<string, string[]> = {
  "0": [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  "1": ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
  "2": [".###.", "#...#", "....#", "..##.", ".#...", "#....", "#####"],
  "3": [".###.", "#...#", "....#", "..##.", "....#", "#...#", ".###."],
  "4": ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
  "5": ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
  "6": [".###.", "#....", "####.", "#...#", "#...#", "#...#", ".###."],
  "7": ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
  "8": [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
  "9": [".###.", "#...#", "#...#", ".####", "....#", "...#.", ".##.."],
  ":": ["..", "##", "##", "..", "##", "##", ".."],
};

function DotMatrixClock({ seconds, dark, paused, running }: { seconds: number; dark: boolean; paused: boolean; running: boolean }) {
  const str = fmtClock(seconds);
  const blinkOff = running && Math.floor(seconds * 2) % 2 === 1;
  const cell = 11;
  const gap = 4;
  const step = cell + gap;

  let cols = 0;
  const blocks = str.split("").map((ch) => {
    const g = GLYPHS[ch] ?? GLYPHS["0"];
    const w = g[0].length;
    const x0 = cols;
    cols += w + 1;
    return { ch, g, w, x0 };
  });
  const totalCols = Math.max(1, cols - 1);
  const width = totalCols * step - gap;
  const height = 7 * step - gap;

  return (
    <div
      className={cn(
        "rounded-2xl px-7 py-6 transition-opacity duration-300",
        dark
          ? "bg-black/45 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.1),0_16px_40px_rgb(0_0_0/0.4)] backdrop-blur-md"
          : "bg-surface shadow-card",
        paused && "opacity-55",
      )}
    >
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block max-w-[82vw] overflow-visible">
        {blocks.map(({ ch, g, x0 }, bi) =>
          g.map((row, r) =>
            row.split("").map((dot, c) => {
              const lit = dot === "#" && !(ch === ":" && blinkOff && false);
              const x = (x0 + c) * step;
              const y = r * step;
              return (
                <rect
                  key={`${bi}-${r}-${c}`}
                  x={x}
                  y={y}
                  width={cell}
                  height={cell}
                  rx={3}
                  className="transition-opacity duration-150"
                  fill={dark ? "#ffffff" : "rgb(var(--fg-rgb))"}
                  fillOpacity={lit ? (ch === ":" && blinkOff ? 0.45 : 0.96) : dark ? 0.08 : 0.07}
                  style={lit && dark ? { filter: "drop-shadow(0 0 6px rgba(255,255,255,0.45))" } : undefined}
                />
              );
            }),
          ),
        )}
      </svg>
    </div>
  );
}

/* ---------------- 3. Gauge ---------------- */

function GaugeClock({ seconds, progress, mode, dark, paused }: { seconds: number; progress: number; mode: TimerMode; dark: boolean; paused: boolean }) {
  const size = 286;
  const cx = size / 2;
  const cy = size / 2 + 12;
  const r = 114;
  const startDeg = -215;
  const sweepDeg = 250;
  const p = Math.max(0, Math.min(1, progress));

  const text = fmtClock(seconds);

  const pt = (deg: number, rad = r) => {
    const a = (deg * Math.PI) / 180;
    return [cx + Math.cos(a) * rad, cy + Math.sin(a) * rad] as const;
  };
  const [x1, y1] = pt(startDeg);
  const [x2, y2] = pt(startDeg + sweepDeg);
  const arc = `M ${x1} ${y1} A ${r} ${r} 0 1 1 ${x2} ${y2}`;
  const strokeMain = dark ? "#ffffff" : "rgb(var(--fg-rgb))";
  const strokeTrack = dark ? "rgba(255,255,255,0.14)" : "rgb(var(--fg-rgb) / 0.1)";
  // Arc and bead move on the same curve; the arc is one path revealed by its dash, so it can't jump at the half turn.
  const glide = "500ms var(--ease-out)";

  return (
    <div className={cn("relative flex flex-col items-center transition-opacity duration-300", paused && "opacity-55")}>
      <svg width={size} height={size - 28} viewBox={`0 0 ${size} ${size - 28}`} className="overflow-visible">
        {Array.from({ length: 41 }, (_, i) => {
          const deg = startDeg + (i / 40) * sweepDeg;
          const major = i % 10 === 0;
          const [ax, ay] = pt(deg, r - (major ? 17 : 14));
          const [bx, by] = pt(deg, r - 9);
          return (
            <line
              key={i}
              x1={ax}
              y1={ay}
              x2={bx}
              y2={by}
              stroke={strokeMain}
              strokeOpacity={i / 40 <= p ? 0.65 : 0.2}
              strokeWidth={major ? 1.8 : 1}
              strokeLinecap="round"
              style={{ transition: "stroke-opacity 300ms" }}
            />
          );
        })}
        <path d={arc} fill="none" stroke={strokeTrack} strokeWidth={10} strokeLinecap="round" />
        <path
          d={arc}
          pathLength={1}
          fill="none"
          stroke={strokeMain}
          strokeWidth={10}
          strokeLinecap="round"
          strokeDasharray="1 2"
          style={{ strokeDashoffset: 1 - p, transition: `stroke-dashoffset ${glide}` }}
        />
        <g style={{ transformOrigin: `${cx}px ${cy}px`, transform: `rotate(${sweepDeg * p}deg)`, transition: `transform ${glide}` }}>
          <circle cx={x1} cy={y1} r={7} fill={dark ? "#ffffff" : "rgb(var(--accent-rgb))"} stroke={dark ? "rgba(0,0,0,0.35)" : "#ffffff"} strokeWidth={2.5} />
        </g>
      </svg>

      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center pt-5">
        <div
          className={cn("font-display font-bold leading-none tracking-[-0.035em] tabular transition-[font-size] duration-300", dark ? "text-white" : "text-fg")}
          style={{ fontSize: text.length > 7 ? 36 : text.length > 5 ? 41 : 54 }}
        >
          <Odometer value={text} />
        </div>
        <div className={cn("mt-2 text-xs font-medium tabular", dark ? "text-white/65" : "text-fg-3")}>
          {mode === "stopwatch" ? "Elapsed" : `${Math.floor(p * 100)}% complete`}
        </div>
      </div>
    </div>
  );
}

/* ---------------- 4. Pie (Time-Timer disc) ---------------- */

function PieClock({ seconds, progress, mode, dark, paused }: { seconds: number; progress: number; mode: TimerMode; dark: boolean; paused: boolean }) {
  // For countdowns, show remaining wedge shrinking smoothly like a Time Timer; for stopwatch, sweep 0->1 each minute.
  const frac = Math.max(0, Math.min(1, mode === "stopwatch" ? progress : 1 - progress));
  const size = 210;
  const cx = size / 2;
  const cy = size / 2;
  const r = 88;
  const angle = frac * Math.PI * 2;
  const x = cx + Math.sin(angle) * r;
  const y = cy - Math.cos(angle) * r;
  const large = frac > 0.5 ? 1 : 0;
  const wedge =
    frac >= 0.999
      ? `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r} Z`
      : frac <= 0.001
        ? ""
        : `M ${cx} ${cy} L ${cx} ${cy - r} A ${r} ${r} 0 ${large} 1 ${x} ${y} Z`;

  return (
    <div className={cn("flex flex-col items-center gap-5 transition-opacity duration-300", paused && "opacity-55")}>
      <div
        className={cn(
          "grid place-items-center rounded-full p-3",
          dark
            ? "bg-white/8 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.14),0_16px_40px_rgb(0_0_0/0.35)] backdrop-blur-md"
            : "bg-surface shadow-card",
        )}
      >
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <circle cx={cx} cy={cy} r={r} fill={dark ? "rgba(255,255,255,0.06)" : "rgb(var(--fg-rgb) / 0.05)"} />
          {/* Subtle 12-hour dial ticks */}
          {Array.from({ length: 12 }, (_, i) => {
            const a = (i / 12) * Math.PI * 2;
            return (
              <line
                key={i}
                x1={cx + Math.sin(a) * (r - 6)}
                y1={cy - Math.cos(a) * (r - 6)}
                x2={cx + Math.sin(a) * (r - 2)}
                y2={cy - Math.cos(a) * (r - 2)}
                stroke={dark ? "rgba(255,255,255,0.3)" : "rgb(var(--fg-rgb) / 0.22)"}
                strokeWidth={i % 3 === 0 ? 1.6 : 1}
                strokeLinecap="round"
              />
            );
          })}
          {wedge && <path d={wedge} fill={dark ? "rgba(255,255,255,0.86)" : "rgb(var(--accent-rgb) / 0.85)"} />}
          <circle cx={cx} cy={cy} r={4} fill={dark ? "#17181c" : "#ffffff"} stroke={dark ? "#ffffff" : "rgb(var(--fg-rgb))"} strokeWidth={1.5} />
        </svg>
      </div>
      <div className={cn("font-display text-[44px] font-bold leading-none tracking-[-0.03em] tabular", dark ? "text-white drop-shadow-[0_2px_16px_rgb(0_0_0/0.35)]" : "text-fg")}>
        <Odometer value={fmtClock(seconds)} />
      </div>
    </div>
  );
}

/* ---------------- 5. Progress Bar ---------------- */

function BarClock({ seconds, progress, mode, dark, paused }: { seconds: number; progress: number; mode: TimerMode; dark: boolean; paused: boolean }) {
  const p = Math.max(0, Math.min(1, progress));
  const segments = 24;

  return (
    <div className={cn("w-[460px] max-w-[86vw] transition-opacity duration-300", paused && "opacity-55")}>
      <div className={cn("mb-5 text-center font-display text-[76px] font-bold leading-none tracking-[-0.04em] tabular", dark ? "text-white drop-shadow-[0_2px_20px_rgb(0_0_0/0.35)]" : "text-fg")}>
        <Odometer value={fmtClock(seconds)} />
      </div>

      <div
        className={cn("grid gap-1.5 rounded-2xl p-2", dark ? "bg-black/40 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.12)] backdrop-blur-md" : "bg-surface shadow-card")}
        style={{ gridTemplateColumns: `repeat(${segments}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: segments }, (_, i) => {
          // The segment in progress fills gradually; an emptying bar drains from its right end.
          const fill = Math.max(0, Math.min(1, p * segments - i));
          return (
            <span key={i} className={cn("relative h-7 overflow-hidden rounded-[5px]", dark ? "bg-white/15" : "bg-fg/10")}>
              <span
                className={cn("absolute inset-0", dark ? "bg-white" : "bg-fg")}
                style={{ clipPath: `inset(0 ${(1 - fill) * 100}% 0 0)`, transition: `clip-path 300ms var(--ease-out) ${p === 0 ? (segments - i) * 12 : 0}ms` }}
              />
            </span>
          );
        })}
      </div>
      <div className={cn("mt-3 text-center text-xs font-medium tabular", dark ? "text-white/65" : "text-fg-3")}>
        {mode === "stopwatch" ? "Elapsed" : `${Math.floor(p * 100)}% complete`}
      </div>
    </div>
  );
}

/* ---------------- Unified Clock Renderer ---------------- */

export function FocusClock(props: ClockProps) {
  // Ticks for hours: calm-motion.ts sets its pace.
  return (
    <div data-calm>
      <Clock {...props} />
    </div>
  );
}

interface ClockProps {
  style: ClockStyle;
  seconds: number;
  progress: number;
  mode: TimerMode;
  dark: boolean;
  running: boolean;
  paused: boolean;
}

function Clock({
  style,
  seconds,
  progress,
  mode,
  dark,
  running,
  paused,
}: ClockProps) {
  // About a pixel at a time: gliding along between pixels can't be seen, but never lets the screen rest.
  const stepped = Math.round(progress * 500) / 500;
  const visualProgress = mode === "stopwatch" ? (seconds % 60) / 60 : progress;
  // Gauge and bar tick with the digits, so they turn over with the minute instead of half a second later.
  const ticked = mode === "stopwatch" ? (shown(seconds) % 60) / 60 : stepped;

  if (style === "flip") return <FlipClock seconds={seconds} dark={dark} paused={paused} />;
  if (style === "matrix") return <DotMatrixClock seconds={seconds} dark={dark} paused={paused} running={running} />;
  if (style === "gauge") return <GaugeClock seconds={seconds} progress={ticked} mode={mode} dark={dark} paused={paused} />;
  if (style === "pie") return <PieClock seconds={seconds} progress={visualProgress} mode={mode} dark={dark} paused={paused} />;
  if (style === "bar") return <BarClock seconds={seconds} progress={ticked} mode={mode} dark={dark} paused={paused} />;

  // Default: Editorial serif numerals (NO circle around stopwatch!) + slim progress line for timed modes
  return (
    <div className="flex flex-col items-center">
      <div
        className={cn(
          "relative select-none font-quote text-[148px] font-light leading-none tracking-[-0.04em] transition-opacity duration-300",
          paused && "opacity-50",
          dark ? "text-white drop-shadow-[0_2px_24px_rgb(0_0_0/0.35)]" : "text-fg",
        )}
        style={running ? { animation: "float-slow 6s ease-in-out infinite", willChange: "transform" } : undefined}
      >
        <Odometer value={fmtClock(seconds)} />
      </div>
      {mode !== "stopwatch" && (
        <div className={cn("mt-6 h-[3px] w-[380px] max-w-[82vw] overflow-hidden rounded-full", dark ? "bg-white/15" : "bg-press")}>
          <div className={cn("h-full rounded-full transition-[width] duration-500 ease-linear", dark ? "bg-white" : "bg-fg")} style={{ width: `${stepped * 100}%` }} />
        </div>
      )}
    </div>
  );
}
