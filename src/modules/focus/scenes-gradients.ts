/**
 * Pixel gradients: one slow field of light and dark, drawn sixteen ways. Every scene is a grid whose cell has a level
 * (how strong the field is there) and a variant (its own fixed bit of chance). Each combination is painted once onto a
 * sheet of tiles, and a frame only copies the tiles that changed, so they cost far less than redrawing the picture.
 */
import { clamp, hash, lerp, mix, rng, type SceneImpl } from "./scene-kit";

type Ctx = CanvasRenderingContext2D;
type Rgb = [number, number, number];
export interface GradientOptions {
  preview?: boolean;
  /** Build up tile by tile over the scene before it. */
  enter?: boolean;
}

const TAU = Math.PI * 2;
const ENTER_MS = 1000;
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const css = (c: Rgb) => `rgb(${c.join(",")})`;
/** A colour from an evenly spaced ramp. */
const ramp = (stops: Rgb[], k: number) => {
  const x = clamp(k) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  return mix(stops[i], stops[i + 1], x - i);
};

/* ============================== The field ============================== */

const PERM = (() => {
  const R = rng(41);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(R() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  return Uint8Array.from({ length: 512 }, (_, i) => p[i & 255]);
})();
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const grad = (h: number, x: number, y: number, z: number) => {
  const u = (h & 15) < 8 ? x : y;
  const v = (h & 15) < 4 ? y : (h & 15) === 12 || (h & 15) === 14 ? x : z;
  return (h & 1 ? -u : u) + (h & 2 ? -v : v);
};
/** Perlin noise, about -0.8..0.8. The third axis is time, so shapes melt into each other instead of sliding past. */
function noise(x: number, y: number, z: number) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const X = xi & 255, Y = yi & 255, Z = zi & 255;
  x -= xi;
  y -= yi;
  z -= zi;
  const u = fade(x), v = fade(y), w = fade(z);
  const A = PERM[X] + Y, B = PERM[X + 1] + Y;
  const AA = PERM[A & 255] + Z, AB = PERM[(A + 1) & 255] + Z, BA = PERM[B & 255] + Z, BB = PERM[(B + 1) & 255] + Z;
  const g = (p: number, dx: number, dy: number, dz: number) => grad(PERM[p & 255], x - dx, y - dy, z - dz);
  return lerp(
    lerp(lerp(g(AA, 0, 0, 0), g(BA, 1, 0, 0), u), lerp(g(AB, 0, 1, 0), g(BB, 1, 1, 0), u), v),
    lerp(lerp(g(AA + 1, 0, 0, 1), g(BA + 1, 1, 0, 1), u), lerp(g(AB + 1, 0, 1, 1), g(BB + 1, 1, 1, 1), u), v),
    w,
  );
}

/** Where words sit on the focus page: the clock and its buttons, and the four corners. The pattern settles there. */
function calm(x: number, y: number, w: number, h: number) {
  const zone = (cx: number, cy: number, rx: number, ry: number) => 1 - smooth(0.62, 1.25, Math.hypot((x - cx) / rx, (y - cy) / ry));
  return Math.max(
    zone(w / 2, h * 0.5, clamp(w * 0.36, 255, 400), clamp(h * 0.43, 240, 330)),
    zone(0, 0, 220, 92),
    zone(w, 0, 330, 92),
    zone(0, h, 420, 92),
    zone(w, h, 330, 92),
  );
}

/** The field, worked out on a coarse grid and blended between: it is smooth, and small cells would repeat the work. */
function createField(seed: number, preview: boolean) {
  const STEP = preview ? 8 : 32;
  let cols = 0, rows = 0, w = 0, h = 0;
  let values = new Float32Array(0), quiet = new Float32Array(0);
  return {
    resize(nw: number, nh: number) {
      [w, h] = [nw, nh];
      cols = Math.ceil(w / STEP) + 2;
      rows = Math.ceil(h / STEP) + 2;
      values = new Float32Array(cols * rows);
      quiet = values.map((_, i) => (preview ? 0 : calm((i % cols) * STEP, Math.floor(i / cols) * STEP, w, h)));
    },
    update(ms: number) {
      const t = ms / 1000;
      const size = preview ? h * 1.05 : Math.max(360, Math.min(w, h * 1.4) * 0.5);
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) {
          const x = (i * STEP) / size + seed * 7.3, y = (j * STEP) / size + seed * 3.1;
          const bend = noise(x * 0.8 + 9, y * 0.8, t * 0.018) * 0.9;
          const n = noise(x + bend, y - bend - t * 0.008, t * 0.034) + noise(x * 2.1, y * 2.1 + 5, t * 0.05) * 0.32;
          values[j * cols + i] = clamp(0.46 + n * 1.25) * (1 - quiet[j * cols + i]);
        }
    },
    at(x: number, y: number) {
      const gx = clamp(x / STEP, 0, cols - 1.001), gy = clamp(y / STEP, 0, rows - 1.001);
      const i = Math.floor(gx), j = Math.floor(gy), p = j * cols + i;
      return lerp(lerp(values[p], values[p + 1], gx - i), lerp(values[p + cols], values[p + cols + 1], gx - i), gy - j);
    },
  };
}

/** When a tile at this place may first appear: from the clock outwards, a little out of order. */
const entrance = (x: number, y: number, w: number, h: number, chance: number) =>
  (Math.hypot(x - w / 2, y - h / 2) / Math.hypot(w / 2, h / 2)) * ENTER_MS * 0.68 + chance * ENTER_MS * 0.32;

const zoomFor = (h: number, preview?: boolean) => (preview ? 0.42 : clamp(h / 900, 0.85, 1.7));

/* ============================== Tiles ============================== */

interface Tiles {
  seed: number;
  /** Tile size on a 900px high window. */
  cell: [number, number];
  levels: number;
  variants: number;
  /** How much chance shifts a cell's level. */
  jitter?: number;
  /** Every other row starts half a tile in. */
  brick?: boolean;
  fps?: number;
  variant?: (i: number, j: number) => number;
  /** Paints one tile. `k` is the level 0..1 (0 is the calm ground), `v` the variant. It must fill the whole tile. */
  paint: (c: Ctx, w: number, h: number, k: number, v: number) => void;
}

const tiles = (s: Tiles) => ({ preview, enter }: GradientOptions = {}): SceneImpl => {
  const field = createField(s.seed, !!preview);
  let cw = 0, ch = 0, cols = 0, rows = 0, began = -1, building = !!enter;
  let sheet: HTMLCanvasElement | null = null;
  let shown = new Int32Array(0), kind = new Uint8Array(0), chance = new Float32Array(0), wait = new Float32Array(0);
  return {
    fps: s.fps ?? 12,
    setup(w, h) {
      const z = zoomFor(h, preview);
      const nw = Math.max(3, Math.round(s.cell[0] * z)), nh = Math.max(3, Math.round(s.cell[1] * z));
      if (!sheet || nw !== cw || nh !== ch) {
        [cw, ch] = [nw, nh];
        sheet = document.createElement("canvas");
        sheet.width = cw * s.variants;
        sheet.height = ch * s.levels;
        const c = sheet.getContext("2d")!;
        for (let l = 0; l < s.levels; l++)
          for (let v = 0; v < s.variants; v++) {
            c.save();
            c.translate(v * cw, l * ch);
            c.beginPath();
            c.rect(0, 0, cw, ch);
            c.clip();
            s.paint(c, cw, ch, l / (s.levels - 1), v);
            c.restore();
          }
      }
      cols = Math.ceil(w / cw) + 1;
      rows = Math.ceil(h / ch);
      const n = cols * rows;
      shown = new Int32Array(n).fill(-1);
      kind = new Uint8Array(n);
      chance = new Float32Array(n);
      wait = new Float32Array(n);
      for (let j = 0, p = 0; j < rows; j++)
        for (let i = 0; i < cols; i++, p++) {
          kind[p] = s.variant ? s.variant(i, j) : Math.floor(hash(i + 3, j + 11) * s.variants);
          chance[p] = hash(i + 71, j + 29);
          wait[p] = entrance(i * cw, j * ch, w, h, chance[p]);
        }
      field.resize(w, h);
    },
    draw(c, _w, _h, t) {
      if (began < 0) began = t;
      const age = t - began;
      field.update(t);
      for (let j = 0, p = 0; j < rows; j++) {
        const shift = s.brick && j & 1 ? Math.round(-cw / 2) : 0;
        for (let i = 0; i < cols; i++, p++) {
          if (building && age < wait[p]) continue;
          const x = i * cw + shift, y = j * ch;
          const f = field.at(x + cw / 2, y + ch / 2);
          // Chance fades with the field, so the calm ground stays clean.
          const k = clamp(f + (chance[p] - 0.5) * (s.jitter ?? 0) * Math.min(1, f * 5));
          const level = Math.round(k * (s.levels - 1));
          const key = level * s.variants + kind[p];
          if (key === shown[p]) continue;
          shown[p] = key;
          c.drawImage(sheet!, kind[p] * cw, level * ch, cw, ch, x, y, cw, ch);
        }
      }
      if (age > ENTER_MS) building = false;
    },
  };
};

const fill = (c: Ctx, w: number, h: number, color: string) => {
  c.fillStyle = color;
  c.fillRect(0, 0, w, h);
};
const dot = (c: Ctx, x: number, y: number, r: number, color: string) => {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, Math.max(0, r), 0, TAU);
  c.fill();
};

/* ============================== After Nolan's eight ============================== */

const EMBER: Rgb[] = [[24, 38, 104], [44, 66, 166], [84, 106, 214], [150, 148, 232], [214, 196, 222], [248, 208, 170], [244, 150, 104], [236, 104, 54]];
export const mosaic = tiles({
  seed: 1, cell: [18, 18], levels: 40, variants: 5, jitter: 0.16,
  paint(c, w, h, k, v) {
    fill(c, w, h, ramp(EMBER, k));
    fill(c, w, h, v < 2 ? `rgba(255,255,255,${0.025 * (v + 1)})` : `rgba(10,16,60,${0.025 * (v - 2)})`);
    c.fillStyle = "rgba(10,16,60,0.10)";
    c.fillRect(w - 1, 0, 1, h);
    c.fillRect(0, h - 1, w, 1);
  },
});

export const halftone = tiles({
  seed: 2, cell: [17, 17], levels: 44, variants: 1,
  paint(c, w, h, k) {
    fill(c, w, h, "rgb(253,212,72)");
    if (k < 0.1) return;
    const [r, color] = k < 0.56 ? [lerp(0.05, 0.43, (k - 0.1) / 0.46), "rgb(240,136,32)"] : k < 0.68 ? [lerp(0.45, 0.52, (k - 0.56) / 0.12), "rgb(200,58,28)"] : [lerp(0.55, 0.69, (k - 0.68) / 0.32), "rgb(28,26,22)"];
    dot(c, w / 2, h / 2, w * r, color);
  },
});

const MINT: Rgb[] = [[118, 232, 200], [168, 244, 222], [226, 252, 244], [246, 255, 252]];
export const circuit = tiles({
  seed: 3, cell: [13, 13], levels: 34, variants: 40, jitter: 0.3,
  paint(c, w, h, k, v) {
    fill(c, w, h, "rgb(5,13,12)");
    if (k < 0.12) return;
    const box = (size: number, color: string) => {
      const a = Math.max(1, Math.round(w * size)), o = Math.floor((w - a) / 2);
      c.fillStyle = color;
      c.fillRect(o, o, a, a);
    };
    if (v === 0 && k > 0.2) return box(0.78, "rgb(255,92,52)");
    if (k < 0.42) box(lerp(0.12, 0.52, (k - 0.12) / 0.3), "rgb(38,140,118)");
    else if (k < 0.6) {
      box(0.86, "rgb(128,226,198)");
      box(0.68, "rgb(8,44,38)");
      box(0.32, "rgb(128,226,198)");
    } else {
      fill(c, w, h, ramp(MINT, (k - 0.6) / 0.4 + ((v % 5) - 2) * 0.07));
    }
  },
});

const BRICK: Rgb[] = [[242, 140, 52], [222, 74, 44], [150, 34, 62], [88, 24, 66], [40, 16, 44]];
export const bricks = tiles({
  seed: 4, cell: [26, 13], levels: 36, variants: 1, brick: true, jitter: 0.05,
  paint(c, w, h, k) {
    fill(c, w, h, "rgb(248,239,227)");
    if (k < 0.12) return;
    const g = (k - 0.12) / 0.88;
    const bw = w * lerp(0.08, 0.93, Math.pow(g, 0.72)), bh = h * lerp(0.42, 0.74, Math.min(1, g * 2.4));
    c.fillStyle = ramp(BRICK, g);
    c.beginPath();
    c.roundRect((w - bw) / 2, (h - bh) / 2, bw, bh, Math.min(bw, bh) / 2.4);
    c.fill();
  },
});

const MOSS: Rgb[] = [[176, 220, 142], [92, 184, 92], [34, 138, 78], [14, 98, 66], [8, 66, 54]];
export const moss = tiles({
  seed: 5, cell: [10, 10], levels: 24, variants: 48,
  paint(c, w, h, k, v) {
    const grows = v / 48 < Math.pow(k, 1.25) * 1.35 - 0.04;
    fill(c, w, h, grows ? ramp(MOSS, k * 1.1 - 0.06 + ((v % 7) - 3) * 0.035) : "rgb(244,246,234)");
  },
});

const FOLD: Rgb[] = [[42, 17, 45], [120, 38, 84], [216, 80, 112], [244, 164, 134], [252, 233, 212]];
export const origami = tiles({
  seed: 6, cell: [34, 34], levels: 26, variants: 32,
  paint(c, w, h, k, v) {
    const side = (o: number) => css(FOLD[Math.round(clamp(k * 4 + o * Math.min(1, k * 4), 0, 4))]);
    fill(c, w, h, side(((v >> 1) & 3) * 0.4 - 0.6));
    c.fillStyle = side(((v >> 3) & 3) * 0.4 - 0.6);
    c.beginPath();
    if (v & 1) (c.moveTo(0, 0), c.lineTo(w, h), c.lineTo(0, h));
    else (c.moveTo(w, 0), c.lineTo(w, h), c.lineTo(0, h));
    c.fill();
  },
});

/** One line that never ends. Its thickness is read where it crosses from tile to tile, so it swells without a step. */
export const loops = ({ preview, enter }: GradientOptions = {}): SceneImpl => {
  const STEPS = 60, ARC = 10;
  const field = createField(7, !!preview);
  let s = 0, cols = 0, rows = 0, began = -1, building = !!enter, W = 0, H = 0;
  let shown = new Int32Array(0);
  const half = (k: number) => s * lerp(0.011, 0.33, Math.pow(k / STEPS, 1.5));
  const ink = (k: number) => `rgba(12,13,11,${lerp(0.16, 1, Math.min(1, (k / STEPS) * 3.2)).toFixed(3)})`;
  /** A quarter turn round a corner, from thickness `from` to `to`. */
  const bend = (c: Ctx, x: number, y: number, start: number, from: number, to: number) => {
    const end = start + TAU / 4;
    const r = s / 2;
    c.beginPath();
    for (let n = 0; n <= ARC; n++) {
      const a = lerp(start, end, n / ARC), d = r + lerp(half(from), half(to), n / ARC);
      c.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
    }
    for (let n = ARC; n >= 0; n--) {
      const a = lerp(start, end, n / ARC), d = r - lerp(half(from), half(to), n / ARC);
      c.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
    }
    const tone = c.createLinearGradient(x + Math.cos(start) * r, y + Math.sin(start) * r, x + Math.cos(end) * r, y + Math.sin(end) * r);
    tone.addColorStop(0, ink(from));
    tone.addColorStop(1, ink(to));
    c.fillStyle = tone;
    c.fill();
  };
  return {
    fps: 12,
    setup(w, h) {
      [W, H] = [w, h];
      s = Math.max(6, Math.round(22 * zoomFor(h, preview)) * 2);
      cols = Math.ceil(w / s);
      rows = Math.ceil(h / s);
      shown = new Int32Array(cols * rows).fill(-1);
      field.resize(w, h);
    },
    draw(c, _w, _h, t) {
      if (began < 0) began = t;
      const age = t - began;
      field.update(t);
      const at = (x: number, y: number) => Math.round(field.at(x, y) * STEPS);
      for (let j = 0, p = 0; j < rows; j++)
        for (let i = 0; i < cols; i++, p++) {
          const x = i * s, y = j * s;
          if (building && age < entrance(x, y, W, H, hash(i + 71, j + 29))) continue;
          const top = at(x + s / 2, y), right = at(x + s, y + s / 2), bottom = at(x + s / 2, y + s), left = at(x, y + s / 2);
          const key = top | (right << 6) | (bottom << 12) | (left << 18);
          if (key === shown[p]) continue;
          shown[p] = key;
          c.fillStyle = "rgb(245,245,241)";
          c.fillRect(x, y, s, s);
          if (hash(i + 3, j + 11) < 0.5) {
            bend(c, x, y, 0, top, left);
            bend(c, x + s, y + s, TAU / 2, bottom, right);
          } else {
            bend(c, x + s, y, TAU / 4, right, top);
            bend(c, x, y + s, -TAU / 4, left, bottom);
          }
        }
      if (age > ENTER_MS) building = false;
    },
  };
};

/** Squares that split where the field is busy. Not a plain grid, so it keeps its own books. */
const BLUES = ["rgb(253,243,219)", "rgb(186,224,247)", "rgb(86,166,243)", "rgb(30,72,200)", "rgb(12,28,72)"];
export const patchwork = ({ preview, enter }: GradientOptions = {}): SceneImpl => {
  const DEPTH = 3;
  const field = createField(8, !!preview), detail = createField(19, !!preview);
  let unit = 0, cols = 0, rows = 0, began = -1, building = !!enter, W = 0, H = 0;
  let shown = new Int16Array(0);
  return {
    fps: 10,
    setup(w, h) {
      [W, H] = [w, h];
      unit = Math.max(2, Math.round(12 * zoomFor(h, preview)));
      cols = Math.ceil(w / unit / 8) * 8;
      rows = Math.ceil(h / unit / 8) * 8;
      shown = new Int16Array(cols * rows).fill(-1);
      field.resize(w, h);
      detail.resize(w, h);
    },
    draw(c, _w, _h, t) {
      if (began < 0) began = t;
      const age = t - began;
      field.update(t);
      detail.update(t * 0.7);
      const square = (i: number, j: number, depth: number) => {
        const n = 8 >> depth, size = n * unit, x = i * unit, y = j * unit;
        const chance = hash(i + depth * 13, j + 5);
        // A large square goes by the calmest place in it, so it never covers words with colour.
        let f = field.at(x + size / 2, y + size / 2);
        if (n > 2) for (const [a, b] of [[0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]]) f = Math.min(f, field.at(x + size * a, y + size * b));
        // The calm ground stays in large squares; elsewhere the second field decides how fine it gets.
        const busy = Math.min(detail.at(x + size / 2, y + size / 2) * 1.5, f * 4);
        if (depth < DEPTH && busy > 0.3 + depth * 0.2 + chance * 0.22) {
          const m = n / 2;
          square(i, j, depth + 1);
          square(i + m, j, depth + 1);
          square(i, j + m, depth + 1);
          square(i + m, j + m, depth + 1);
          return;
        }
        if (building && age < entrance(x, y, W, H, chance)) return;
        const color = Math.round(clamp(f * 4.1 + (chance - 0.5) * 1.7 * Math.min(1, f * 4), 0, 4));
        const key = depth * 8 + color;
        // The first cell speaks for the whole square: painting one marks every cell under it.
        if (shown[j * cols + i] === key) return;
        for (let y2 = j; y2 < j + n; y2++) shown.fill(key, y2 * cols + i, y2 * cols + i + n);
        c.fillStyle = BLUES[color];
        c.fillRect(x, y, size, size);
        c.fillStyle = color > 2 ? "rgba(255,255,255,0.09)" : "rgba(20,50,110,0.13)";
        c.fillRect(x + size - 1, y, 1, size);
        c.fillRect(x, y + size - 1, size, 1);
      };
      for (let j = 0; j < rows; j += 8) for (let i = 0; i < cols; i += 8) square(i, j, 0);
      if (age > ENTER_MS) building = false;
    },
  };
};

/* ============================== Eight more ============================== */

const DUSK: Rgb[] = [[22, 15, 48], [70, 28, 100], [166, 50, 120], [240, 108, 98], [255, 198, 122]];
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** The dithering of old games: five colours, and a fixed pattern that fakes everything between them. */
export const dither = tiles({
  seed: 9, cell: [7, 7], levels: 49, variants: 16, fps: 10,
  variant: (i, j) => BAYER[(j & 3) * 4 + (i & 3)],
  paint(c, w, h, k, v) {
    fill(c, w, h, css(DUSK[Math.min(4, Math.floor(k * 4 + (v + 0.5) / 16))]));
  },
});

const THREAD: Rgb[] = [[60, 52, 112], [148, 62, 134], [232, 92, 112], [250, 168, 92], [255, 226, 150]];
export const stitch = tiles({
  seed: 10, cell: [15, 15], levels: 30, variants: 1, jitter: 0.08,
  paint(c, w, h, k) {
    fill(c, w, h, "rgb(23,22,46)");
    c.lineCap = "round";
    if (k < 0.1) return dot(c, w / 2, h / 2, w * 0.045, "rgb(48,46,84)");
    const g = (k - 0.1) / 0.9, r = w * lerp(0.1, 0.36, Math.min(1, g * 1.6));
    c.strokeStyle = ramp(THREAD, g);
    c.lineWidth = w * lerp(0.13, 0.27, g);
    for (const d of [1, -1]) {
      c.beginPath();
      c.moveTo(w / 2 - r, h / 2 - r * d);
      c.lineTo(w / 2 + r, h / 2 + r * d);
      c.stroke();
    }
  },
});

const STRAW: Rgb[] = [[34, 62, 72], [40, 104, 108], [92, 156, 134], [204, 196, 134], [246, 220, 162]];
export const weave = tiles({
  seed: 11, cell: [24, 24], levels: 30, variants: 2, jitter: 0.06,
  variant: (i, j) => (i + j) & 1,
  paint(c, w, h, k, v) {
    fill(c, w, h, "rgb(14,28,36)");
    if (v) {
      c.translate(w, 0);
      c.rotate(Math.PI / 2);
    }
    // Two or three strands side by side, passing over the neighbours that run the other way.
    const strand = (h / 3) * lerp(0.2, 0.86, k);
    for (let n = 0; n < 3; n++) {
      const y = (h / 3) * (n + 0.5) - strand / 2;
      c.fillStyle = ramp(STRAW, k + (n - 1) * 0.05);
      c.fillRect(0, y, w, strand);
    }
    const shade = c.createLinearGradient(0, 0, w, 0);
    shade.addColorStop(0, "rgba(14,28,36,0.62)");
    shade.addColorStop(0.26, "rgba(14,28,36,0)");
    shade.addColorStop(0.74, "rgba(14,28,36,0)");
    shade.addColorStop(1, "rgba(14,28,36,0.62)");
    c.fillStyle = shade;
    c.fillRect(0, 0, w, h);
  },
});

const WATER: Rgb[] = [[30, 74, 118], [40, 132, 170], [98, 204, 208], [214, 248, 234]];
export const ripples = tiles({
  seed: 12, cell: [38, 38], levels: 40, variants: 1, brick: true, jitter: 0.1,
  paint(c, w, h, k) {
    fill(c, w, h, "rgb(9,26,46)");
    dot(c, w / 2, h / 2, w * 0.03, "rgb(34,70,104)");
    // Rings spread from the middle one after another, like rain on a pond.
    for (let n = 3; n >= 0; n--) {
      const g = clamp(k * 4.4 - 0.35 - n);
      if (!g) continue;
      c.strokeStyle = ramp(WATER, k * 1.15 - n * 0.14);
      c.globalAlpha = g;
      c.lineWidth = w * lerp(0.02, 0.066, g);
      c.beginPath();
      c.arc(w / 2, h / 2, w * (0.075 + n * 0.12) * lerp(0.8, 1, g), 0, TAU);
      c.stroke();
    }
    c.globalAlpha = 1;
  },
});

const GOLD: Rgb[] = [[44, 24, 38], [116, 46, 44], [204, 110, 46], [250, 196, 88], [255, 240, 190]];
export const sequins = tiles({
  seed: 13, cell: [23, 23], levels: 40, variants: 3, jitter: 0.12,
  paint(c, w, h, k, v) {
    fill(c, w, h, "rgb(28,16,27)");
    const r = w * 0.46, turn = lerp(-0.6, 2.3, k) + (v - 1) * 0.16;
    dot(c, w / 2, h / 2, r, ramp(GOLD, k * 0.86));
    // Each disc tilts as the field passes: the lit half swings round.
    c.fillStyle = ramp(GOLD, k * 0.86 + Math.min(0.2, k * 0.6));
    c.beginPath();
    c.arc(w / 2, h / 2, r, turn, turn + Math.PI);
    c.fill();
    if (k > 0.6) dot(c, w / 2 + Math.cos(turn + 1.57) * r * 0.55, h / 2 + Math.sin(turn + 1.57) * r * 0.55, w * 0.07 * ((k - 0.6) / 0.4), "rgb(255,252,238)");
  },
});

export const engraving = tiles({
  seed: 14, cell: [11, 5], levels: 40, variants: 1,
  paint(c, w, h, k) {
    fill(c, w, h, "rgb(244,240,229)");
    c.fillStyle = mix([150, 156, 176], [20, 38, 84], k * 3);
    const line = w * lerp(0.07, 0.9, Math.pow(k, 1.15));
    c.fillRect((w - line) / 2, 0, line, h);
  },
});

const PETAL: Rgb[] = [[252, 206, 190], [246, 150, 142], [228, 84, 104], [162, 40, 86]];
export const daisies = tiles({
  seed: 15, cell: [30, 30], levels: 34, variants: 2, jitter: 0.12,
  paint(c, w, h, k, v) {
    fill(c, w, h, "rgb(253,244,236)");
    if (k < 0.1) return dot(c, w / 2, h / 2, w * 0.03, "rgb(240,214,200)");
    const g = (k - 0.1) / 0.9, r = w * lerp(0.05, 0.225, Math.pow(g, 0.7)), out = r * 1.08;
    for (let n = 0; n < 4; n++) {
      const a = (n * TAU) / 4 + (v ? TAU / 8 : 0);
      dot(c, w / 2 + Math.cos(a) * out, h / 2 + Math.sin(a) * out, r, ramp(PETAL, g));
    }
    dot(c, w / 2, h / 2, r * 0.62, g > 0.75 ? "rgb(255,214,120)" : "rgb(242,176,64)");
  },
});

const SHAPES = ["rgb(244,184,64)", "rgb(232,96,72)", "rgb(38,132,128)", "rgb(26,46,92)"];
export const bauhaus = tiles({
  seed: 16, cell: [42, 42], levels: 22, variants: 24,
  paint(c, w, h, k, v) {
    const turn = v & 3, kindOf = v >> 2;
    const n = Math.floor(k * 4.6 + (kindOf - 2.5) * 0.16 * Math.min(1, k * 4));
    fill(c, w, h, n >= 4 ? SHAPES[(kindOf + 1) % 3] : "rgb(248,241,226)");
    if (n < 1) return;
    c.translate(w / 2, h / 2);
    c.rotate((turn * Math.PI) / 2);
    c.translate(-w / 2, -h / 2);
    c.fillStyle = SHAPES[Math.min(3, n - 1)];
    c.beginPath();
    // Quarter circle, half circle or leaf: three shapes cut from the same compass.
    if (kindOf % 3 === 0) (c.moveTo(0, 0), c.arc(0, 0, w, 0, TAU / 4));
    else if (kindOf % 3 === 1) c.arc(w / 2, 0, w / 2, 0, TAU / 2);
    else {
      c.arc(0, h, w, -TAU / 4, 0);
      c.arc(w, 0, w, TAU / 4, TAU / 2);
    }
    c.fill();
  },
});
