import { useEffect, useRef, useState } from "react";
import { fmtClock } from "@/lib/dates";
import type { TimerMode } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Odometer } from "@/ui/Motion";

export type ClockStyle = "default" | "flip" | "matrix" | "gauge" | "pie" | "bar";

export const CLOCK_STYLES: { key: ClockStyle; label: string; hint: string }[] = [
  { key: "default", label: "Classic", hint: "Editorial serif" },
  { key: "flip", label: "Flip clock", hint: "Split-flap tiles" },
  { key: "matrix", label: "Dot matrix", hint: "5×7 LED grid" },
  { key: "gauge", label: "Gauge", hint: "250° dial arc" },
  { key: "pie", label: "Pie", hint: "Sweeping sector" },
  { key: "bar", label: "Progress bar", hint: "Studio track" },
];

function splitClockParts(sec: number): string[] {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? [pad(h), pad(m), pad(rem)] : [pad(m), pad(rem)];
}

/* ---------------- 1. Flip Clock ---------------- */

function FlipCard({ value, label, dark }: { value: string; label: string; dark: boolean }) {
  const prevRef = useRef(value);
  const [anim, setAnim] = useState<{ from: string; to: string; id: number } | null>(null);

  useEffect(() => {
    if (value === prevRef.current) return;
    const from = prevRef.current;
    prevRef.current = value;
    const id = Date.now() + Math.random();
    setAnim({ from, to: value, id });
    const t = window.setTimeout(() => setAnim((cur) => (cur?.id === id ? null : cur)), 370);
    return () => clearTimeout(t);
  }, [value]);

  const cardBg = dark
    ? "bg-[#17181c] text-[#f5f5f7] shadow-[inset_0_1px_0_rgb(255_255_255/0.1),0_12px_32px_rgb(0_0_0/0.45),0_0_0_1px_rgb(255_255_255/0.07)]"
    : "bg-[#1c1d21] text-[#f7f7f8] shadow-[inset_0_1px_0_rgb(255_255_255/0.12),0_14px_30px_-8px_rgb(0_0_0/0.28),0_2px_6px_rgb(0_0_0/0.12)]";
  const topTone = dark ? "bg-[#1c1d22]" : "bg-[#222328]";
  const botTone = dark ? "bg-[#141519]" : "bg-[#191a1e]";
  const numCls = "flex h-[152px] w-full items-center justify-center font-display text-[88px] font-bold leading-none tracking-[-0.04em] tabular select-none";

  const staticBottom = anim ? anim.from : value;

  return (
    <div className="flex flex-col items-center gap-2">
      <div className={cn("relative h-[152px] w-[164px] rounded-2xl", cardBg)}>
        {/* Static top half (shows target value underneath folding flap) */}
        <div className={cn("absolute inset-x-0 top-0 h-1/2 overflow-hidden rounded-t-2xl", topTone)}>
          <div className={numCls}>{value}</div>
        </div>
        {/* Static bottom half */}
        <div className={cn("absolute inset-x-0 bottom-0 h-1/2 overflow-hidden rounded-b-2xl", botTone)}>
          <div className={cn(numCls, "-translate-y-1/2")}>{staticBottom}</div>
        </div>

        {/* Animated flaps */}
        {anim && (
          <>
            <div
              key={`t-${anim.id}`}
              className={cn("absolute inset-x-0 top-0 z-10 h-1/2 origin-bottom overflow-hidden rounded-t-2xl [backface-visibility:hidden]", topTone)}
              style={{ animation: "flap-top 180ms ease-in forwards" }}
            >
              <div className={numCls}>{anim.from}</div>
            </div>
            <div
              key={`b-${anim.id}`}
              className={cn("absolute inset-x-0 bottom-0 z-10 h-1/2 origin-top overflow-hidden rounded-b-2xl [backface-visibility:hidden]", botTone)}
              style={{ transform: "perspective(520px) rotateX(90deg)", animation: "flap-bottom 180ms ease-out 180ms forwards" }}
            >
              <div className={cn(numCls, "-translate-y-1/2")}>{anim.to}</div>
            </div>
          </>
        )}

        {/* Mechanical center hinge line & side notches */}
        <div className="pointer-events-none absolute inset-x-0 top-1/2 z-20 h-[2px] -translate-y-1/2 bg-black/75 shadow-[0_1px_0_rgb(255_255_255/0.07)]" />
        <span className="pointer-events-none absolute left-1.5 top-1/2 z-20 h-2.5 w-1 -translate-y-1/2 rounded-full bg-black/60" />
        <span className="pointer-events-none absolute right-1.5 top-1/2 z-20 h-2.5 w-1 -translate-y-1/2 rounded-full bg-black/60" />
      </div>
      <span className={cn("text-[10px] font-semibold uppercase tracking-[0.2em]", dark ? "text-white/45" : "text-fg-4")}>{label}</span>
    </div>
  );
}

function FlipClock({ seconds, dark, paused }: { seconds: number; dark: boolean; paused: boolean }) {
  const parts = splitClockParts(seconds);
  const labels = parts.length === 3 ? ["Hours", "Minutes", "Seconds"] : ["Minutes", "Seconds"];
  return (
    <div className={cn("flex items-center gap-3.5 transition-opacity duration-300", paused && "opacity-60")}>
      {parts.map((p, i) => (
        <div key={labels[i]} className="flex items-center gap-3.5">
          {i > 0 && (
            <div className="mb-5 flex flex-col gap-3">
              <span className={cn("size-2 rounded-full", dark ? "bg-white/45" : "bg-fg/35")} />
              <span className={cn("size-2 rounded-full", dark ? "bg-white/45" : "bg-fg/35")} />
            </div>
          )}
          <FlipCard value={p} label={labels[i]} dark={dark} />
        </div>
      ))}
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

  const pt = (deg: number, rad = r) => {
    const a = (deg * Math.PI) / 180;
    return [cx + Math.cos(a) * rad, cy + Math.sin(a) * rad] as const;
  };
  const arcPath = (frac: number) => {
    const endDeg = startDeg + sweepDeg * frac;
    const [x1, y1] = pt(startDeg);
    const [x2, y2] = pt(endDeg);
    const large = sweepDeg * frac > 180 ? 1 : 0;
    return `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}`;
  };
  const [tipX, tipY] = pt(startDeg + sweepDeg * p);
  const strokeMain = dark ? "#ffffff" : "rgb(var(--fg-rgb))";
  const strokeTrack = dark ? "rgba(255,255,255,0.14)" : "rgb(var(--fg-rgb) / 0.1)";

  return (
    <div className={cn("relative flex flex-col items-center transition-opacity duration-300", paused && "opacity-55")}>
      <svg width={size} height={size - 28} viewBox={`0 0 ${size} ${size - 28}`} className="overflow-visible">
        {/* Inner precision ticks */}
        {Array.from({ length: 41 }, (_, i) => {
          const deg = startDeg + (i / 40) * sweepDeg;
          const major = i % 10 === 0;
          const [x1, y1] = pt(deg, r - (major ? 16 : 12));
          const [x2, y2] = pt(deg, r - 7);
          const lit = i / 40 <= p;
          return (
            <line
              key={i}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={strokeMain}
              strokeOpacity={lit ? 0.65 : 0.16}
              strokeWidth={major ? 1.8 : 1}
              strokeLinecap="round"
            />
          );
        })}
        {/* Track */}
        <path d={arcPath(1)} fill="none" stroke={strokeTrack} strokeWidth={10} strokeLinecap="round" />
        {/* Active progress */}
        {p > 0.002 && (
          <path
            d={arcPath(p)}
            fill="none"
            stroke={strokeMain}
            strokeWidth={10}
            strokeLinecap="round"
            style={{ transition: "d 350ms linear" }}
          />
        )}
        {/* Indicator bead */}
        <circle cx={tipX} cy={tipY} r={6} fill={dark ? "#ffffff" : "rgb(var(--accent-rgb))"} stroke={dark ? "rgba(0,0,0,0.35)" : "#ffffff"} strokeWidth={2} />
      </svg>

      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center pt-5">
        <div className={cn("font-display text-[54px] font-bold leading-none tracking-[-0.035em] tabular", dark ? "text-white" : "text-fg")}>
          <Odometer value={fmtClock(seconds)} />
        </div>
        <div className={cn("mt-2 text-xs font-medium tabular", dark ? "text-white/55" : "text-fg-3")}>
          {mode === "stopwatch" ? "Elapsed" : `${Math.round(p * 100)}% complete`}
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
  const litCount = Math.round(p * segments);

  return (
    <div className={cn("w-[460px] max-w-[86vw] transition-opacity duration-300", paused && "opacity-55")}>
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <div className={cn("font-display text-[76px] font-bold leading-none tracking-[-0.04em] tabular", dark ? "text-white drop-shadow-[0_2px_20px_rgb(0_0_0/0.35)]" : "text-fg")}>
          <Odometer value={fmtClock(seconds)} />
        </div>
        <div className={cn("text-sm font-semibold tabular", dark ? "text-white/65" : "text-fg-3")}>
          {mode === "stopwatch" ? `${Math.floor(seconds % 60)}s` : `${Math.round(p * 100)}%`}
        </div>
      </div>

      <div
        className={cn(
          "grid grid-cols-24 gap-1.5 rounded-2xl p-2",
          dark
            ? "bg-black/40 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.12)] backdrop-blur-md"
            : "bg-surface shadow-card",
        )}
        style={{ gridTemplateColumns: `repeat(${segments}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: segments }, (_, i) => {
          const lit = i < litCount;
          return (
            <span
              key={i}
              className={cn(
                "h-7 rounded-[5px] transition-all duration-300",
                lit
                  ? dark
                    ? "bg-white shadow-[0_0_10px_rgb(255_255_255/0.35)]"
                    : "bg-fg"
                  : dark
                    ? "bg-white/10"
                    : "bg-hover",
              )}
            />
          );
        })}
      </div>
    </div>
  );
}

/* ---------------- Unified Clock Renderer ---------------- */

export function FocusClock({
  style,
  seconds,
  progress,
  mode,
  dark,
  running,
  paused,
}: {
  style: ClockStyle;
  seconds: number;
  progress: number;
  mode: TimerMode;
  dark: boolean;
  running: boolean;
  paused: boolean;
}) {
  const visualProgress = mode === "stopwatch" ? (seconds % 60) / 60 : progress;

  if (style === "flip") return <FlipClock seconds={seconds} dark={dark} paused={paused} />;
  if (style === "matrix") return <DotMatrixClock seconds={seconds} dark={dark} paused={paused} running={running} />;
  if (style === "gauge") return <GaugeClock seconds={seconds} progress={visualProgress} mode={mode} dark={dark} paused={paused} />;
  if (style === "pie") return <PieClock seconds={seconds} progress={visualProgress} mode={mode} dark={dark} paused={paused} />;
  if (style === "bar") return <BarClock seconds={seconds} progress={visualProgress} mode={mode} dark={dark} paused={paused} />;

  // Default: Editorial serif numerals (NO circle around stopwatch!) + slim progress line for timed modes
  return (
    <div className="flex flex-col items-center">
      <div
        className={cn(
          "relative select-none font-quote text-[148px] font-light leading-none tracking-[-0.04em] transition-opacity duration-300",
          paused && "opacity-50",
          dark ? "text-white drop-shadow-[0_2px_24px_rgb(0_0_0/0.35)]" : "text-fg",
        )}
        style={running ? { animation: "float-slow 6s ease-in-out infinite" } : undefined}
      >
        <Odometer value={fmtClock(seconds)} />
      </div>
      {mode !== "stopwatch" && (
        <div className={cn("mt-6 h-[3px] w-[380px] max-w-[82vw] overflow-hidden rounded-full", dark ? "bg-white/15" : "bg-press")}>
          <div className={cn("h-full rounded-full transition-[width] duration-500 ease-linear", dark ? "bg-white" : "bg-fg")} style={{ width: `${progress * 100}%` }} />
        </div>
      )}
    </div>
  );
}
