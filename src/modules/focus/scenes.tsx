/**
 * Generative focus scenes, drawn with plain canvas. Pixel-art scenes render to a
 * tiny buffer that is scaled up with `image-rendering: pixelated`; ASCII scenes
 * draw a character grid. Everything pauses when the window is hidden.
 */
import { useEffect, useRef } from "react";

export type SceneKey = "paper" | "lake" | "astra" | "waves" | "aurora" | "rain" | "city" | "meadow" | "custom";

export const SCENES: Record<SceneKey, { label: string; dark: boolean; hint: string }> = {
  paper: { label: "Paper", dark: false, hint: "Calm & plain" },
  lake: { label: "Sunset lake", dark: true, hint: "Pixel art" },
  astra: { label: "Ad astra", dark: true, hint: "Deep space" },
  waves: { label: "ASCII sea", dark: true, hint: "Text waves" },
  aurora: { label: "ASCII aurora", dark: true, hint: "Northern lights" },
  rain: { label: "Rainy night", dark: true, hint: "Rain on glass" },
  city: { label: "Night city", dark: true, hint: "Pixel skyline" },
  meadow: { label: "Meadow", dark: false, hint: "Pixel daylight" },
  custom: { label: "Your image", dark: true, hint: "Any picture you like" },
};

const rng = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const ridge = (x: number, seed: number, amp: number, base: number) =>
  base + amp * (Math.sin(x * 0.021 + seed) * 0.5 + Math.sin(x * 0.053 + seed * 2.1) * 0.3 + Math.sin(x * 0.13 + seed * 3.7) * 0.2);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mix = (c1: number[], c2: number[], t: number) => `rgb(${c1.map((v, i) => Math.round(lerp(v, c2[i], t))).join(",")})`;

type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number, t: number) => void;
interface SceneImpl {
  pixel?: [number, number];
  fps?: number;
  setup?: (w: number, h: number) => void;
  draw: Draw;
}

/* ---------------- Pixel sunset lake ---------------- */
function lake(): SceneImpl {
  const R = rng(7);
  const stars = Array.from({ length: 70 }, () => [R() * 320, R() * 70, R()]);
  const sky = [[38, 24, 72], [122, 52, 112], [236, 112, 99], [255, 196, 120]];
  return {
    pixel: [320, 180],
    fps: 20,
    draw(c, w, h, t) {
      const horizon = 112;
      for (let y = 0; y < horizon; y++) {
        const p = y / horizon;
        const seg = Math.min(2, Math.floor(p * 3));
        const local = p * 3 - seg;
        // ordered dithering between bands
        for (let x = 0; x < w; x += 1) {
          const d = ((x & 1) + ((y & 1) << 1)) / 4;
          c.fillStyle = mix(sky[seg], sky[seg + 1], local + (d - 0.375) * 0.25 > 0.5 ? Math.min(1, local + 0.08) : local);
          if (x === 0 || (x & 7) === 0) c.fillRect(x, y, 8, 1);
        }
      }
      for (const [x, y, s] of stars) {
        const a = 0.35 + 0.65 * Math.abs(Math.sin(t * 0.0012 + s * 40));
        if (y < 60) {
          c.fillStyle = `rgba(255,240,220,${a * (1 - y / 70)})`;
          c.fillRect(Math.floor(x), Math.floor(y), 1, 1);
        }
      }
      // striped sun
      const sx = Math.round(w * 0.64), sy = horizon - 4, r = 26;
      for (let y = -r; y < 4; y++) {
        if (y > -10 && (y + Math.floor(t / 180)) % 5 === 0) continue;
        const half = Math.sqrt(Math.max(0, r * r - y * y));
        c.fillStyle = mix([255, 214, 120], [255, 120, 110], (y + r) / r);
        c.fillRect(Math.floor(sx - half), sy + y, Math.ceil(half * 2), 1);
      }
      const layers: [number, number, number, number[]][] = [
        [1.2, 18, 92, [96, 50, 108]],
        [3.4, 14, 100, [62, 34, 86]],
        [5.9, 10, 108, [36, 22, 60]],
      ];
      for (const [seed, amp, base, col] of layers) {
        c.fillStyle = `rgb(${col.join(",")})`;
        for (let x = 0; x < w; x++) {
          const top = Math.floor(ridge(x, seed, amp, base));
          c.fillRect(x, top, 1, horizon - top);
        }
      }
      // water
      for (let y = horizon; y < h; y++) {
        const p = (y - horizon) / (h - horizon);
        c.fillStyle = mix([70, 34, 84], [18, 12, 34], p);
        c.fillRect(0, y, w, 1);
      }
      for (let i = 0; i < 26; i++) {
        const y = horizon + 2 + i * 2.6;
        const wob = Math.sin(t * 0.002 + i * 1.7) * 6;
        const len = Math.max(2, 34 - i * 1.1 + Math.sin(t * 0.004 + i) * 4);
        c.fillStyle = `rgba(255,${180 - i * 3},${120 - i * 2},${0.75 - i * 0.025})`;
        c.fillRect(Math.floor(sx - len / 2 + wob), Math.floor(y), Math.floor(len), 1);
      }
      // pines on the near shore
      c.fillStyle = "rgb(16,10,26)";
      for (let i = 0; i < 18; i++) {
        const x = (i * 23 + 7) % 330 - 5, th = 14 + ((i * 37) % 12), base = h - 22 + ((i * 13) % 6);
        for (let k = 0; k < th; k++) c.fillRect(x - Math.floor(k / 3), base - th + k, 1 + Math.floor(k / 3) * 2, 1);
      }
      c.fillRect(0, h - 18, w, 18);
      // birds
      const bx = ((t * 0.012) % (w + 60)) - 30;
      c.fillStyle = "rgb(40,20,50)";
      for (const [ox, oy] of [[0, 0], [9, 4], [17, 1]]) {
        const flap = Math.sin(t * 0.012 + ox) > 0 ? 1 : 0;
        c.fillRect(Math.floor(bx + ox), 46 + oy, 1, 1);
        c.fillRect(Math.floor(bx + ox - 1), 45 + oy - flap, 1, 1);
        c.fillRect(Math.floor(bx + ox + 1), 45 + oy - flap, 1, 1);
      }
    },
  };
}

/* ---------------- Deep space: per aspera ad astra ---------------- */
function astra(): SceneImpl {
  let stars: { x: number; y: number; z: number; s: number }[] = [];
  let nebula: HTMLCanvasElement | null = null;
  let shoot = { x: 0, y: 0, life: 0 };
  return {
    fps: 30,
    setup(w, h) {
      const R = rng(42);
      stars = Array.from({ length: Math.round((w * h) / 2600) }, () => ({ x: R() * w, y: R() * h, z: 0.2 + R() * 0.8, s: R() }));
      nebula = document.createElement("canvas");
      nebula.width = w;
      nebula.height = h;
      const n = nebula.getContext("2d")!;
      n.fillStyle = "#05060d";
      n.fillRect(0, 0, w, h);
      const blobs: [number, number, number, string][] = [
        [0.72, 0.28, 0.55, "rgba(96,64,190,0.35)"],
        [0.2, 0.75, 0.6, "rgba(30,90,160,0.30)"],
        [0.55, 0.62, 0.35, "rgba(200,80,150,0.18)"],
        [0.9, 0.85, 0.4, "rgba(40,140,170,0.18)"],
      ];
      n.globalCompositeOperation = "lighter";
      for (const [x, y, r, col] of blobs) {
        const g = n.createRadialGradient(x * w, y * h, 0, x * w, y * h, r * Math.max(w, h));
        g.addColorStop(0, col);
        g.addColorStop(1, "rgba(0,0,0,0)");
        n.fillStyle = g;
        n.fillRect(0, 0, w, h);
      }
    },
    draw(c, w, h, t) {
      if (nebula) c.drawImage(nebula, 0, 0);
      for (const st of stars) {
        const x = (st.x + t * 0.004 * st.z) % w;
        const a = 0.4 + 0.6 * Math.abs(Math.sin(t * 0.0008 * (1 + st.s) + st.s * 30));
        const r = st.z * 1.3;
        c.fillStyle = `rgba(${220 + st.s * 35},${225},255,${a * st.z})`;
        c.beginPath();
        c.arc(x, st.y, r, 0, Math.PI * 2);
        c.fill();
        if (st.z > 0.93) {
          c.fillStyle = `rgba(200,210,255,${a * 0.12})`;
          c.beginPath();
          c.arc(x, st.y, r * 5, 0, Math.PI * 2);
          c.fill();
        }
      }
      if (shoot.life <= 0 && Math.random() < 0.004) shoot = { x: Math.random() * w * 0.7, y: Math.random() * h * 0.4, life: 1 };
      if (shoot.life > 0) {
        const len = 140 * shoot.life;
        const g = c.createLinearGradient(shoot.x, shoot.y, shoot.x - len, shoot.y - len * 0.45);
        g.addColorStop(0, `rgba(255,255,255,${shoot.life})`);
        g.addColorStop(1, "rgba(255,255,255,0)");
        c.strokeStyle = g;
        c.lineWidth = 1.6;
        c.beginPath();
        c.moveTo(shoot.x, shoot.y);
        c.lineTo(shoot.x - len, shoot.y - len * 0.45);
        c.stroke();
        shoot.x += 9;
        shoot.y += 4;
        shoot.life -= 0.025;
      }
    },
  };
}

/* ---------------- ASCII engine ---------------- */
function ascii(field: (x: number, y: number, t: number, w: number, h: number) => number, color: (v: number, y: number, h: number, t: number) => string, bg: string): SceneImpl {
  const chars = " .·:-=+*%#@";
  return {
    fps: 18,
    draw(c, w, h, t) {
      c.fillStyle = bg;
      c.fillRect(0, 0, w, h);
      const cw = 10, ch = 17;
      c.font = `600 13px "Cascadia Code", Consolas, monospace`;
      c.textBaseline = "top";
      const cols = Math.ceil(w / cw), rows = Math.ceil(h / ch);
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const v = field(i, j, t, cols, rows);
          if (v < 0.06) continue;
          const k = Math.min(chars.length - 1, Math.floor(v * chars.length));
          c.fillStyle = color(v, j, rows, t);
          c.fillText(chars[k], i * cw, j * ch);
        }
      }
    },
  };
}

const waves = () =>
  ascii(
    (x, y, t, _w, h) => {
      const yy = y / h;
      const surface = 0.32 + 0.06 * Math.sin(x * 0.09 + t * 0.0011) + 0.04 * Math.sin(x * 0.23 - t * 0.0017);
      if (yy < surface) return Math.max(0, 0.18 - (surface - yy) * 2) * (0.5 + 0.5 * Math.sin(x * 1.3 + t * 0.002));
      const depth = yy - surface;
      const crest = Math.max(0, 1 - depth * 16) * 0.8;
      const swell = 0.5 + 0.5 * Math.sin(x * 0.18 + y * 0.6 - t * 0.0022) * Math.cos(x * 0.05 - t * 0.0007);
      return Math.min(1, crest * 0.95 + swell * 0.55 * (1 - depth));
    },
    (v, y, h) => {
      const p = y / h;
      return `rgba(${Math.round(lerp(150, 40, p))},${Math.round(lerp(230, 140, p))},${Math.round(lerp(255, 200, p))},${0.25 + v * 0.75})`;
    },
    "#04131c",
  );

const aurora = () =>
  ascii(
    (x, y, t, w, h) => {
      const xx = x / w, yy = y / h;
      const band = 0.38 + 0.12 * Math.sin(xx * 6 + t * 0.0006) + 0.06 * Math.sin(xx * 15 - t * 0.0011);
      const d = Math.abs(yy - band);
      const curtain = Math.max(0, 1 - d * 5.5) * (0.6 + 0.4 * Math.sin(x * 0.35 + t * 0.003));
      const stars = yy < band - 0.1 && Math.sin(x * 12.9898 + y * 78.233) > 0.985 ? 0.3 + 0.3 * Math.sin(t * 0.003 + x) : 0;
      const ground = yy > 0.86 ? 0.35 + 0.1 * Math.sin(x * 0.7) : 0;
      return Math.max(curtain, stars, ground);
    },
    (v, y, h, t) => {
      const p = y / h;
      if (p > 0.86) return `rgba(30,40,60,${0.7})`;
      const g = 0.5 + 0.5 * Math.sin(t * 0.0005 + p * 4);
      return `rgba(${Math.round(lerp(80, 190, 1 - g))},${Math.round(lerp(255, 120, p))},${Math.round(lerp(170, 255, 1 - g))},${0.2 + v * 0.8})`;
    },
    "#050912",
  );

/* ---------------- Rain on glass ---------------- */
function rain(): SceneImpl {
  let bokeh: HTMLCanvasElement | null = null;
  let drops: { x: number; y: number; v: number; l: number }[] = [];
  let beads: { x: number; y: number; r: number; v: number }[] = [];
  return {
    fps: 30,
    setup(w, h) {
      const R = rng(3);
      bokeh = document.createElement("canvas");
      bokeh.width = w;
      bokeh.height = h;
      const b = bokeh.getContext("2d")!;
      const g = b.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, "#0b1020");
      g.addColorStop(1, "#1a1424");
      b.fillStyle = g;
      b.fillRect(0, 0, w, h);
      const hues = ["255,180,90", "255,120,90", "120,170,255", "255,220,150", "200,120,255"];
      for (let i = 0; i < 70; i++) {
        const x = R() * w, y = h * (0.35 + R() * 0.6), r = 10 + R() * 46;
        const gr = b.createRadialGradient(x, y, 0, x, y, r);
        const col = hues[Math.floor(R() * hues.length)];
        gr.addColorStop(0, `rgba(${col},${0.18 + R() * 0.25})`);
        gr.addColorStop(0.7, `rgba(${col},${0.06})`);
        gr.addColorStop(1, `rgba(${col},0)`);
        b.fillStyle = gr;
        b.beginPath();
        b.arc(x, y, r, 0, Math.PI * 2);
        b.fill();
      }
      drops = Array.from({ length: 160 }, () => ({ x: R() * w, y: R() * h, v: 6 + R() * 8, l: 8 + R() * 16 }));
      beads = Array.from({ length: 60 }, () => ({ x: R() * w, y: R() * h, r: 1.5 + R() * 3.5, v: R() < 0.3 ? 0.4 + R() * 1.2 : 0 }));
    },
    draw(c, w, h) {
      if (bokeh) c.drawImage(bokeh, 0, 0);
      c.strokeStyle = "rgba(190,210,255,0.25)";
      c.lineWidth = 1;
      c.beginPath();
      for (const d of drops) {
        c.moveTo(d.x, d.y);
        c.lineTo(d.x - 1.5, d.y + d.l);
        d.y += d.v;
        d.x -= 0.2;
        if (d.y > h) {
          d.y = -20;
          d.x = Math.random() * w;
        }
      }
      c.stroke();
      for (const b of beads) {
        const g = c.createRadialGradient(b.x - b.r * 0.3, b.y - b.r * 0.3, 0, b.x, b.y, b.r);
        g.addColorStop(0, "rgba(255,255,255,0.55)");
        g.addColorStop(1, "rgba(160,190,255,0.08)");
        c.fillStyle = g;
        c.beginPath();
        c.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        c.fill();
        b.y += b.v;
        if (b.y > h + 10) {
          b.y = -10;
          b.x = Math.random() * w;
        }
      }
    },
  };
}

/* ---------------- Pixel night city ---------------- */
function city(): SceneImpl {
  const R = rng(11);
  const buildings = Array.from({ length: 34 }, (_, i) => ({ x: i * 10 - 4 + Math.floor(R() * 4), w: 7 + Math.floor(R() * 8), h: 30 + Math.floor(R() * 70), far: R() < 0.45 }));
  const lit = new Map<string, number>();
  return {
    pixel: [320, 180],
    fps: 12,
    draw(c, w, h, t) {
      for (let y = 0; y < h; y++) {
        c.fillStyle = mix([10, 10, 30], [60, 30, 70], y / h);
        c.fillRect(0, y, w, 1);
      }
      c.fillStyle = "rgb(245,236,210)";
      c.beginPath();
      const mx = Math.round(w * 0.76);
      c.arc(mx, 36, 11, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "rgb(14,12,34)";
      c.beginPath();
      c.arc(mx + 5, 33, 10, 0, Math.PI * 2);
      c.fill();
      const cloudX = ((t * 0.006) % (w + 120)) - 60;
      c.fillStyle = "rgba(120,90,140,0.35)";
      c.fillRect(Math.floor(cloudX), 52, 46, 3);
      c.fillRect(Math.floor(cloudX) + 8, 49, 26, 3);
      for (const pass of [true, false]) {
        for (const b of buildings.filter((x) => x.far === pass)) {
          const top = h - b.h - (pass ? 18 : 0);
          c.fillStyle = pass ? "rgb(32,24,56)" : "rgb(16,12,30)";
          c.fillRect(b.x, top, b.w, h - top);
          for (let wy = top + 3; wy < h - 6; wy += 4) {
            for (let wx = b.x + 1; wx < b.x + b.w - 1; wx += 3) {
              const key = `${wx},${wy}`;
              if (!lit.has(key)) lit.set(key, R());
              let v = lit.get(key)!;
              if (Math.random() < 0.0008) lit.set(key, (v = R()));
              if (v > (pass ? 0.75 : 0.62)) {
                c.fillStyle = v > 0.93 ? "rgb(140,200,255)" : `rgba(255,${200 + Math.floor(v * 40)},120,${pass ? 0.55 : 0.9})`;
                c.fillRect(wx, wy, 1, 2);
              }
            }
          }
        }
      }
    },
  };
}

/* ---------------- Pixel meadow (light) ---------------- */
function meadow(): SceneImpl {
  const R = rng(5);
  const flowers = Array.from({ length: 90 }, () => [Math.floor(R() * 320), 140 + Math.floor(R() * 40), Math.floor(R() * 3)]);
  return {
    pixel: [320, 180],
    fps: 12,
    draw(c, w, h, t) {
      for (let y = 0; y < h; y++) {
        c.fillStyle = mix([166, 205, 245], [236, 238, 226], y / 120);
        c.fillRect(0, y, w, 1);
      }
      for (let i = 0; i < 4; i++) {
        const x = ((t * (0.004 + i * 0.002) + i * 97) % (w + 80)) - 40, y = 18 + i * 13;
        c.fillStyle = "rgba(255,255,255,0.92)";
        c.fillRect(Math.floor(x), y, 30, 5);
        c.fillRect(Math.floor(x) + 6, y - 3, 16, 3);
        c.fillRect(Math.floor(x) + 3, y + 5, 22, 2);
      }
      const hills: [number, number, number, number[]][] = [
        [2.1, 12, 104, [150, 190, 140]],
        [4.4, 10, 120, [110, 168, 98]],
        [7.7, 7, 138, [84, 148, 76]],
      ];
      for (const [seed, amp, base, col] of hills) {
        c.fillStyle = `rgb(${col.join(",")})`;
        for (let x = 0; x < w; x++) {
          const top = Math.floor(ridge(x, seed, amp, base));
          c.fillRect(x, top, 1, h - top);
        }
      }
      const pal = ["rgb(255,250,240)", "rgb(255,200,90)", "rgb(240,130,160)"];
      for (const [x, y, k] of flowers) {
        const sway = Math.sin(t * 0.002 + x) > 0.6 ? 1 : 0;
        c.fillStyle = "rgb(70,130,64)";
        c.fillRect(x, y, 1, 2);
        c.fillStyle = pal[k];
        c.fillRect(x + sway, y - 1, 1, 1);
      }
    },
  };
}

const factories: Partial<Record<SceneKey, () => SceneImpl>> = { lake, astra, waves, aurora, rain, city, meadow };

export function SceneCanvas({ scene, image }: { scene: SceneKey; image?: string | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const make = factories[scene];
    const cv = ref.current;
    if (!make || !cv) return;
    const impl = make();
    const ctx = cv.getContext("2d")!;
    let raf = 0;
    let last = 0;
    const size = () => {
      const r = cv.getBoundingClientRect();
      const [pw, ph] = impl.pixel ?? [Math.max(1, Math.round(r.width)), Math.max(1, Math.round(r.height))];
      if (impl.pixel) {
        // keep the pixel buffer's aspect matching the element so nothing stretches
        const aspect = r.width / Math.max(1, r.height);
        cv.width = Math.round(ph * aspect);
        cv.height = ph;
      } else {
        cv.width = pw;
        cv.height = ph;
      }
      ctx.imageSmoothingEnabled = false;
      impl.setup?.(cv.width, cv.height);
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(cv);
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      if (document.hidden || t - last < 1000 / (impl.fps ?? 24)) return;
      last = t;
      impl.draw(ctx, cv.width, cv.height, t);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [scene]);

  if (scene === "paper") return null;
  if (scene === "custom")
    return image ? (
      <div className="absolute inset-0">
        <img src={image} alt="" className="size-full object-cover" style={{ animation: "fade-in 600ms ease" }} />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgb(0_0_0/0.15),rgb(0_0_0/0.55))]" />
      </div>
    ) : (
      <div className="absolute inset-0 bg-[#15151a]" />
    );
  return <canvas ref={ref} className="absolute inset-0 size-full" style={{ imageRendering: PIXEL.has(scene) ? "pixelated" : "auto" }} />;
}

const PIXEL = new Set<SceneKey>(["lake", "city", "meadow"]);

/** Small static preview for the scene picker. */
export function ScenePreview({ scene, image }: { scene: SceneKey; image?: string | null }) {
  return (
    <span className="relative block h-full w-full overflow-hidden rounded-[inherit] bg-surface-2">
      <SceneCanvas scene={scene} image={image} />
    </span>
  );
}
