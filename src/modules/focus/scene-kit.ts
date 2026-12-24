/** Shared drawing helpers for the focus scenes. */
export const DENSITY = " .·:-=+*#%@";

export const rng = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

export const ridge = (x: number, seed: number, amp: number, base: number) =>
  base + amp * (Math.sin(x * 0.021 + seed) * 0.5 + Math.sin(x * 0.053 + seed * 2.1) * 0.3 + Math.sin(x * 0.13 + seed * 3.7) * 0.2);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
export const mix = (c1: number[], c2: number[], t: number) => `rgb(${c1.map((v, i) => Math.round(lerp(v, c2[i], clamp(t)))).join(",")})`;

type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number, t: number) => void;
export interface SceneImpl {
  pixel?: [number, number];
  fps?: number;
  setup?: (w: number, h: number) => void;
  draw: Draw;
}

/** Stable pseudo-random 0..1 for a grid cell. */
export const hash = (x: number, y: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** Clears to `bg`, sets the monospace font and returns the character grid. */
export function asciiGrid(c: CanvasRenderingContext2D, w: number, h: number, cw: number, ch: number, bg: string) {
  c.fillStyle = bg;
  c.fillRect(0, 0, w, h);
  c.font = `600 ${ch - 3}px "Cascadia Code", Consolas, monospace`;
  c.textBaseline = "top";
  return { cols: Math.ceil(w / cw), rows: Math.ceil(h / ch), cw, ch };
}
