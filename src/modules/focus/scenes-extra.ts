/** Second set of focus scenes: ASCII first, then pixel art. Same rules as scenes.tsx: plain canvas, zero assets. */
import { type SceneImpl, asciiGrid, clamp, DENSITY, hash, lerp, mix, ridge, rng } from "./scene-kit";

const glyph = (v: number) => DENSITY[Math.min(DENSITY.length - 1, Math.floor(clamp(v) * DENSITY.length))];

/* ============================== ASCII ============================== */

/** Spiral galaxy turning slowly around a warm core. */
export function galaxy(): SceneImpl {
  return {
    fps: 16,
    draw(c, w, h, t) {
      const { cols, rows, cw, ch } = asciiGrid(c, w, h, 9, 15, "#05060d");
      const scale = Math.max(w, h * 1.3) * 0.5;
      const spin = t * 0.00012;
      const cos = Math.cos(-0.42);
      const sin = Math.sin(-0.42);
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const px = (i * cw - w * 0.5) / scale;
          const py = (j * ch - h * 0.5) / scale;
          const x = px * cos - py * sin;
          const y = (px * sin + py * cos) / 0.44;
          const r = Math.hypot(x, y);
          const grain = hash(i, j);
          const core = Math.exp(-r * r * 60);
          const arm = Math.pow(0.5 + 0.5 * Math.cos(2 * (Math.atan2(y, x) + spin) + Math.log(r + 0.06) * 4.6), 1.7);
          const disk = Math.exp(-r * 1.9) * (0.16 + arm * 1.25) * (0.7 + grain * 0.6) * clamp((1.05 - r) * 4);
          const v = clamp(core + disk);
          if (v < 0.1) {
            if (grain > 0.992) {
              c.fillStyle = `rgba(205,215,250,${0.25 + 0.35 * Math.abs(Math.sin(t * 0.001 + i))})`;
              c.fillText("·", i * cw, j * ch);
            }
            continue;
          }
          const warm = clamp(core * 1.6 + (0.22 - r) * 2.4);
          const birth = arm > 0.75 && grain > 0.965;
          c.fillStyle = birth
            ? "rgba(255,150,190,0.95)"
            : `rgba(${Math.round(lerp(140, 255, warm))},${Math.round(lerp(168, 226, warm))},${Math.round(lerp(255, 184, warm))},${0.3 + v * 0.7})`;
          c.fillText(birth ? "*" : glyph(v), i * cw, j * ch);
        }
      }
    },
  };
}

/** Ringed planet with drifting bands and a small moon passing behind it. */
export function saturn(): SceneImpl {
  return {
    fps: 14,
    draw(c, w, h, t) {
      const { cols, rows, cw, ch } = asciiGrid(c, w, h, 7, 11, "#080810");
      const cx = w * 0.81;
      const cy = h * 0.27;
      const R = Math.min(w, h * 1.5) * 0.1;
      const cos = Math.cos(0.36);
      const sin = Math.sin(0.36);
      const time = t * 0.0003;
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const px = (i * cw - cx) / R;
          const py = (j * ch - cy) / R;
          const x = px * cos - py * sin;
          const y = px * sin + py * cos;
          const r = Math.hypot(x, y);
          const ring = Math.hypot(x, y / 0.27);
          const onRing = ring > 1.32 && ring < 2.35 && !(ring > 1.93 && ring < 2.02);
          // The near half of the ring crosses in front of the planet, the far half goes behind.
          if (onRing && (y > 0 || r > 1)) {
            const groove = 0.62 + 0.38 * Math.sin(ring * 34);
            const shadow = y < 0 && x > 0.1 && x < 1.25 ? 0.35 : 1;
            const v = clamp((0.42 + 0.4 * groove) * shadow * (ring > 2.02 ? 0.62 : 1) + (hash(i, j) - 0.5) * 0.12);
            c.fillStyle = `rgba(232,212,172,${0.18 + v * 0.7})`;
            c.fillText(v > 0.62 ? "=" : v > 0.4 ? "-" : "·", i * cw, j * ch);
          } else if (r < 1) {
            const z = Math.sqrt(1 - r * r);
            const light = clamp(-x * 0.62 - y * 0.35 + z * 0.62);
            const lat = y + z * 0.12;
            const band = 0.76 + 0.17 * Math.sin(lat * 15) + 0.07 * Math.sin(lat * 31 + x * 3 + time * 5);
            const v = clamp(light * band * 1.12);
            if (v < 0.05) continue;
            c.fillStyle = `rgb(${Math.round(lerp(70, 255, v))},${Math.round(lerp(46, 222, v))},${Math.round(lerp(52, 160, v))})`;
            c.fillText(glyph(0.12 + v * 0.88), i * cw, j * ch);
          } else if (hash(i, j) > 0.9925) {
            c.fillStyle = `rgba(222,224,245,${0.2 + 0.45 * Math.abs(Math.sin(t * 0.0009 + i * 1.7))})`;
            c.fillText(hash(j, i) > 0.85 ? "+" : "·", i * cw, j * ch);
          }
        }
      }
      const a = time * 1.6;
      if (Math.sin(a) > 0 || Math.abs(Math.cos(a)) > 0.4) {
        c.fillStyle = "rgba(235,235,245,0.95)";
        c.fillText("o", cx + Math.cos(a) * R * 2.75, cy + Math.sin(a) * R * 0.8 - Math.cos(a) * R * 0.9);
      }
    },
  };
}

const ROCKET = ["    /\\    ", "   /  \\   ", "  /    \\  ", "  |    |  ", "  | () |  ", "  |    |  ", "  | YX |  ", "  |    |  ", " /|    |\\ ", "/ |    | \\", "|_|____|_|", "   \\__/   "];

/** A rocket climbing through the stars, exhaust and all. */
export function liftoff(): SceneImpl {
  return {
    fps: 24,
    draw(c, w, h, t) {
      const { cols, rows, cw, ch } = asciiGrid(c, w, h, 10, 16, "#070a16");
      const rx = Math.round(cols * 0.78 + Math.sin(t * 0.0006) * 1.2);
      const ry = Math.round(rows * 0.2 + Math.sin(t * 0.0009) * 1.1);
      const nozzle = ry + ROCKET.length;
      for (let i = 0; i < cols; i++) {
        // One star per column, falling at its own depth's speed.
        const depth = hash(i, 3);
        if (depth < 0.45) continue;
        const y = (hash(i, 7) * rows * 1.3 + t * 0.001 * lerp(1.5, 15, Math.pow(depth, 3))) % (rows * 1.3);
        const near = depth > 0.93;
        c.fillStyle = `rgba(200,214,255,${0.12 + (depth - 0.45) * 0.75})`;
        c.fillText(near ? "|" : depth > 0.75 ? ":" : "·", i * cw, Math.floor(y) * ch);
        if (near) c.fillText("'", i * cw, Math.floor(y - 1) * ch);
      }
      const time = t * 0.006;
      for (let j = nozzle; j < rows; j++) {
        const d = (j - nozzle) / (rows - nozzle);
        const half = 1.3 + 10 * Math.pow(d, 1.25);
        for (let k = Math.floor(-half - 1); k <= half + 1; k++) {
          const off = Math.abs(k + Math.sin(time * 0.7 + j * 0.5) * d * 1.4) / half;
          if (off > 1) continue;
          const churn = 0.55 + 0.45 * Math.sin(k * 1.3 + j * 0.9 - time * 3) * Math.cos(k * 0.7 - j * 0.6 + time * 1.7);
          const fire = clamp((1 - off * 0.8) * (1 - d * 2.3) + 0.15 * churn);
          const smoke = clamp((1 - off) * (0.95 - d * 0.55) * churn);
          const v = Math.max(fire, smoke * 0.75);
          if (v < 0.1) continue;
          c.fillStyle = d < 0.4 ? `rgba(255,${Math.round(lerp(120, 246, fire))},${Math.round(lerp(50, 205, fire * fire))},${0.3 + v * 0.7})` : `rgba(196,200,222,${v * 0.75})`;
          c.fillText(glyph(v), (rx + k) * cw, j * ch);
        }
      }
      ROCKET.forEach((line, j) => {
        for (let k = 0; k < line.length; k++) {
          if (line[k] === " ") continue;
          c.fillStyle = j < 3 ? "rgb(255,138,112)" : line[k] === "(" || line[k] === ")" ? "rgb(140,214,255)" : "rgb(238,240,250)";
          c.fillText(line[k], (rx - 5 + k) * cw, (ry + j) * ch);
        }
      });
    },
  };
}

/** Waterfall between dark cliffs, with mist and a rippling pool. */
export function waterfall(): SceneImpl {
  return {
    fps: 14,
    draw(c, w, h, t) {
      const { cols, rows, cw, ch } = asciiGrid(c, w, h, 10, 16, "#07110f");
      const mid = cols * 0.8;
      const lip = Math.floor(rows * 0.13);
      const pool = Math.floor(rows * 0.76);
      const half = Math.max(6, cols * 0.065);
      const time = t * 0.001;
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const dx = i - mid;
          const grain = hash(i, j);
          let v = 0;
          let color = "";
          let char = "";
          if (j >= pool) {
            const depth = (j - pool) / (rows - pool);
            const dist = Math.hypot(dx * 0.55, (j - pool) * 2.2);
            const near = Math.exp(-Math.abs(dx) / (half * (2 + depth * 3)));
            v = (0.5 + 0.5 * Math.sin(dist * 0.85 - time * 4.2 + grain * 0.6)) * (0.16 + near * 0.72);
            color = `rgba(150,226,218,${0.1 + v * 0.75})`;
            char = v > 0.5 ? "~" : v > 0.22 ? "-" : "·";
          } else if (j >= lip && Math.abs(dx) < half + (j - lip) * 0.05) {
            // Each strand falls at its own pace.
            const speed = 9 + hash(i, 1) * 8;
            const strand = 0.5 + 0.5 * Math.sin((j - time * speed) * 0.55 + hash(i, 2) * 6.28);
            v = 0.3 + strand * 0.65;
            color = `rgba(${Math.round(lerp(120, 236, v))},${Math.round(lerp(190, 252, v))},${Math.round(lerp(200, 250, v))},${0.25 + v * 0.7})`;
            char = v > 0.78 ? "|" : v > 0.5 ? ":" : "·";
          } else {
            const edge = Math.abs(dx) - half;
            const top = lip - 2 + 3 * Math.sin(i * 0.21) + 2 * Math.sin(i * 0.53);
            const reach = cols * (0.085 + 0.03 * Math.sin(j * 0.37) + (j / rows) * 0.05);
            if (j < top || edge > reach) continue;
            v = clamp((1 - edge / reach) * (0.3 + 0.55 * Math.abs(Math.sin(j * 0.8 + Math.sin(i * 0.4) * 2)) * grain));
            const moss = Math.sin(i * 0.5 + j * 0.23) > 0.45;
            color = moss ? `rgba(88,158,104,${0.25 + v * 0.7})` : `rgba(92,112,116,${0.22 + v * 0.7})`;
            char = moss ? (grain > 0.5 ? "%" : "*") : glyph(v);
          }
          const mist = Math.exp(-Math.pow((j - pool) / 3.2, 2)) * Math.exp(-Math.pow(dx / (half * 1.9), 2)) * (0.6 + 0.4 * Math.sin(i * 0.8 + j * 1.3 - time * 3));
          if (mist > 0.32) {
            color = `rgba(226,246,244,${mist * 0.8})`;
            char = grain > 0.5 ? "°" : "·";
          } else if (v < 0.07) continue;
          c.fillStyle = color;
          c.fillText(char, i * cw, j * ch);
        }
      }
    },
  };
}

/** Daylight ASCII: wind rolling through a wheat field, ink on paper. */
export function wheat(): SceneImpl {
  return {
    fps: 12,
    draw(c, w, h, t) {
      const { cols, rows, cw, ch } = asciiGrid(c, w, h, 9, 15, "#f8f3e4");
      const time = t * 0.001;
      const field = rows * 0.73;
      const sx = w * 0.78;
      const sy = h * 0.24;
      const sr = Math.min(w, h) * 0.085;
      for (let j = 0; j < field; j++) {
        for (let i = 0; i < cols; i++) {
          const d = Math.hypot(i * cw - sx, j * ch - sy) / sr;
          if (d < 1) {
            c.fillStyle = `rgba(226,140,52,${0.35 + (1 - d) * 0.5})`;
            c.fillText(d < 0.6 ? "@" : "*", i * cw, j * ch);
          } else if (d < 1.9 && (i + j) % 2 === 0) {
            c.fillStyle = `rgba(226,150,70,${(1.9 - d) * 0.3})`;
            c.fillText("·", i * cw, j * ch);
          }
        }
      }
      for (let i = 0; i < cols; i++) {
        const crest = field + 2.2 * Math.sin(i * 0.035 + 1) + 1.1 * Math.sin(i * 0.09);
        for (let j = Math.floor(crest); j < rows; j++) {
          const d = clamp((j - crest) / (rows - crest));
          const wind = Math.sin(i * 0.055 - time * 1.5 + j * 0.13) + 0.5 * Math.sin(i * 0.13 - time * 2.3);
          const grain = hash(i, j);
          const ear = (j + Math.floor(hash(i, 5) * 4)) % 4 === 0;
          c.fillStyle = mix([238, 208, 142], [206, 158, 88], d * 0.6 + grain * 0.25 - wind * 0.2);
          c.fillText(ear ? (wind > 0.3 ? "»" : "¥") : wind > 0.55 ? "/" : wind < -0.75 ? "\\" : "|", i * cw, j * ch);
        }
      }
      c.fillStyle = "rgba(60,66,90,0.7)";
      for (let k = 0; k < 5; k++) {
        const x = (((k * 0.021 + time * 0.012) % 1.15) - 0.08) * w;
        c.fillText(Math.sin(time * 5 + k * 1.4) > 0 ? "v" : "~", x + (k % 2) * 22, h * 0.17 + k * 13 + Math.sin(time + k) * 5);
      }
    },
  };
}

/* ============================== Pixel ============================== */

/** Above the clouds at sunrise, with a small plane drawing its trail. */
export function clouds(): SceneImpl {
  const layers = [
    { base: 104, amp: 9, step: 30, speed: 0.0012, top: [255, 226, 204], low: [240, 178, 178] },
    { base: 122, amp: 12, step: 42, speed: 0.0028, top: [255, 240, 224], low: [232, 184, 196] },
    { base: 146, amp: 15, step: 58, speed: 0.0056, top: [255, 252, 246], low: [214, 192, 220] },
  ];
  const BANDS = 7;
  const shades = layers.map((l) => Array.from({ length: BANDS }, (_, k) => mix(l.top, l.low, k / (BANDS - 1))));
  return {
    pixel: [320, 180],
    fps: 15,
    draw(c, w, h, t) {
      for (let y = 0; y < h; y++) {
        const p = y / 120;
        c.fillStyle = p < 0.55 ? mix([122, 170, 222], [204, 212, 232], p / 0.55) : mix([204, 212, 232], [255, 208, 170], (p - 0.55) / 0.45);
        c.fillRect(0, y, w, 1);
      }
      const sx = Math.round(w * 0.77);
      for (const [r, a] of [[30, 0.16], [22, 0.28], [14, 1]]) {
        c.fillStyle = `rgba(255,${a === 1 ? 246 : 226},${a === 1 ? 214 : 170},${a})`;
        for (let y = -r; y <= r; y++) {
          const half = Math.round(Math.sqrt(r * r - y * y));
          c.fillRect(sx - half, 84 + y, half * 2, 1);
        }
      }
      const px = Math.floor(((t * 0.007) % (w + 160)) - 20);
      const py = Math.floor(44 - px * 0.05);
      for (let k = 0; k < 90; k++) {
        c.fillStyle = `rgba(255,255,255,${0.75 * (1 - k / 90)})`;
        c.fillRect(px - 5 - k, py + 1 + Math.floor(k * 0.05), 1, 1);
      }
      c.fillStyle = "rgb(250,250,255)";
      c.fillRect(px - 4, py, 9, 2);
      c.fillStyle = "rgb(110,122,158)";
      c.fillRect(px - 1, py + 1, 3, 3);
      c.fillRect(px - 5, py - 2, 2, 2);
      layers.forEach((l, n) => {
        for (let x = 0; x < w; x++) {
          const u = x + t * l.speed;
          // Round puffs: a row of arcs with a second, smaller row on top.
          const puff = (step: number, seed: number) => {
            const cell = Math.floor(u / step + seed);
            const f = ((u / step + seed) % 1) * 2 - 1;
            return Math.sqrt(1 - f * f) * (0.45 + 0.55 * hash(cell, n + 11));
          };
          const top = Math.round(l.base - l.amp * Math.max(puff(l.step, 40), puff(l.step * 0.62, 71.4) * 0.9) + 4);
          for (let k = 0; k < BANDS; k++) {
            c.fillStyle = shades[n][k];
            c.fillRect(x, top + k * 6, 1, k === BANDS - 1 ? h : 6);
          }
        }
      });
    },
  };
}

/** Snowfall over a cabin with a lit window. */
export function cabin(): SceneImpl {
  const R = rng(61);
  const flakes = Array.from({ length: 150 }, () => ({ x: R(), y: R(), v: 0.03 + R() * 0.07, s: R(), p: R() * 6.28 }));
  const pines = Array.from({ length: 26 }, () => ({ x: R(), h: 16 + R() * 22, y: R() * 8 })).sort((a, b) => a.y - b.y);
  const snow = Array.from({ length: 9 }, (_, k) => mix([226, 234, 252], [140, 156, 204], k / 9));
  return {
    pixel: [320, 180],
    fps: 18,
    draw(c, w, h, t) {
      for (let y = 0; y < h; y++) {
        c.fillStyle = mix([14, 20, 48], [74, 88, 136], y / 130);
        c.fillRect(0, y, w, 1);
      }
      for (let k = 0; k < 60; k++) {
        c.fillStyle = `rgba(235,240,255,${0.2 + 0.5 * Math.abs(Math.sin(t * 0.0008 + k * 2.1))})`;
        c.fillRect(Math.floor(hash(k, 1) * w), Math.floor(hash(k, 2) * 70), 1, 1);
      }
      for (const [seed, amp, base, col] of [[1.6, 18, 116, [56, 70, 118]], [5.2, 12, 128, [92, 110, 160]]] as [number, number, number, number[]][]) {
        for (let x = 0; x < w; x++) {
          const top = Math.floor(ridge(x, seed, amp, base));
          c.fillStyle = `rgb(${col.join(",")})`;
          c.fillRect(x, top, 1, h - top);
          c.fillStyle = "rgba(222,232,255,0.55)";
          c.fillRect(x, top, 1, 2 + Math.floor(hash(x, seed) * 3));
        }
      }
      const cx = Math.round(w * 0.76);
      const ground = (x: number) => Math.floor(ridge(x, 3.1, 5, 146));
      for (const p of pines) {
        const x = Math.floor(p.x * w);
        if (Math.abs(x - cx) < 30) continue;
        const foot = ground(x) + 2 + Math.floor(p.y / 3);
        for (let k = 0; k < p.h; k++) {
          const half = Math.floor((k % 7) * 0.55 + (k / p.h) * 5);
          c.fillStyle = k % 7 < 2 ? "rgb(206,220,246)" : "rgb(26,44,66)";
          c.fillRect(x - half, Math.floor(foot - p.h + k), half * 2 + 1, 1);
        }
      }
      for (let x = 0; x < w; x++) {
        const top = ground(x);
        for (let k = 0; k < 9; k++) {
          c.fillStyle = snow[k];
          c.fillRect(x, top + k * 4, 1, k === 8 ? h : 4);
        }
      }
      const by = ground(cx) + 4;
      const glow = 0.88 + 0.12 * Math.sin(t * 0.005) * Math.sin(t * 0.0023);
      const g = c.createRadialGradient(cx, by - 8, 0, cx, by - 8, 44);
      g.addColorStop(0, `rgba(255,190,100,${0.45 * glow})`);
      g.addColorStop(1, "rgba(255,170,80,0)");
      c.fillStyle = g;
      c.fillRect(cx - 44, by - 52, 88, 80);
      c.fillStyle = "rgb(74,46,42)";
      c.fillRect(cx - 17, by - 17, 34, 18);
      c.fillStyle = "rgb(56,34,34)";
      for (let y = by - 14; y < by; y += 4) c.fillRect(cx - 17, y, 34, 1);
      c.fillRect(cx + 8, by - 34, 5, 12);
      for (let k = 0; k < 13; k++) {
        c.fillStyle = k < 10 ? "rgb(236,242,255)" : "rgb(168,182,220)";
        c.fillRect(cx - 8 - k, by - 29 + k, 17 + k * 2, 1);
      }
      c.fillStyle = `rgba(255,206,120,${glow})`;
      c.fillRect(cx - 12, by - 12, 8, 7);
      c.fillRect(cx + 4, by - 12, 8, 13);
      c.fillStyle = "rgb(74,46,42)";
      c.fillRect(cx - 8, by - 12, 1, 7);
      c.fillRect(cx - 12, by - 9, 8, 1);
      for (let k = 0; k < 9; k++) {
        const p = (t * 0.00012 + k / 9) % 1;
        const size = 2 + Math.floor(p * 5);
        c.fillStyle = `rgba(210,218,240,${0.4 * (1 - p)})`;
        c.fillRect(Math.floor(cx + 9 + p * 14 + Math.sin(p * 9 + k) * 2), Math.floor(by - 36 - p * 40), size, size);
      }
      const sec = t * 0.001;
      for (const f of flakes) {
        const x = (((f.x + sec * 0.008 + 0.012 * Math.sin(sec + f.p)) % 1) + 1) % 1;
        c.fillStyle = `rgba(255,255,255,${0.45 + f.s * 0.5})`;
        const size = f.s > 0.85 ? 2 : 1;
        c.fillRect(Math.floor(x * w), Math.floor(((f.y + sec * f.v) % 1) * h), size, size);
      }
    },
  };
}

/** Lighthouse sweeping its beam over a dark sea. */
export function lighthouse(): SceneImpl {
  return {
    pixel: [320, 180],
    fps: 20,
    draw(c, w, h, t) {
      const sea = 122;
      for (let y = 0; y < sea; y++) {
        c.fillStyle = mix([10, 18, 40], [44, 74, 104], y / sea);
        c.fillRect(0, y, w, 1);
      }
      for (let k = 0; k < 70; k++) {
        c.fillStyle = `rgba(225,236,255,${0.18 + 0.5 * Math.abs(Math.sin(t * 0.0009 + k * 1.9))})`;
        c.fillRect(Math.floor(hash(k, 21) * w), Math.floor(hash(k, 22) * 88), 1, 1);
      }
      const lx = Math.round(w * 0.79);
      const ly = 62;
      // The lamp turns: seen from here its beam swings wide, narrows as it faces us, then swings the other way.
      const a = t * 0.0005;
      for (const turn of [a, a + Math.PI]) {
        const side = Math.cos(turn);
        const reach = side * w * 1.1;
        const strength = 0.1 + 0.3 * Math.max(0, Math.sin(turn) * 0.5 + 0.5);
        const spread = 10 + 20 * Math.abs(side);
        const g = c.createLinearGradient(lx, 0, lx + (reach || 1), 0);
        g.addColorStop(0, `rgba(255,240,190,${strength})`);
        g.addColorStop(1, "rgba(255,240,190,0)");
        c.fillStyle = g;
        c.beginPath();
        c.moveTo(lx, ly - 2);
        c.lineTo(lx + reach, ly - spread);
        c.lineTo(lx + reach, ly + spread);
        c.lineTo(lx, ly + 2);
        c.fill();
      }
      for (let y = sea; y < h; y++) {
        const d = (y - sea) / (h - sea);
        c.fillStyle = mix([34, 68, 94], [8, 18, 36], d);
        c.fillRect(0, y, w, 1);
        const n = 7 + Math.floor(d * 5);
        for (let k = 0; k < n; k++) {
          const x = (hash(k, y) * w + Math.sin(t * 0.0011 + y * 0.7 + k) * (3 + d * 9) + w) % w;
          const lit = Math.exp(-Math.abs(x - lx) / 34);
          c.fillStyle = `rgba(${Math.round(lerp(120, 255, lit))},${Math.round(lerp(170, 226, lit))},${Math.round(lerp(200, 160, lit))},${0.16 + lit * 0.5})`;
          c.fillRect(Math.floor(x), y, 3 + Math.floor(d * 7), 1);
        }
      }
      for (let k = 0; k < 24; k++) {
        const half = 13 + k * 1.5 + Math.floor(hash(k, 9) * 4);
        c.fillStyle = k % 5 === 0 ? "rgb(40,46,62)" : "rgb(22,26,40)";
        c.fillRect(Math.floor(lx - half), sea - 10 + k, Math.floor(half * 2), 1);
      }
      const foam = Math.floor(Math.sin(t * 0.0016) * 2);
      c.fillStyle = "rgba(214,234,244,0.55)";
      for (let x = -50; x < 50; x += 3) c.fillRect(lx + x + foam, sea + 14 + Math.floor(hash(x, 4) * 3), 2, 1);
      for (let y = 68; y < sea - 8; y++) {
        const half = Math.round(5 + (y - 68) * 0.09);
        c.fillStyle = Math.floor((y - 68) / 9) % 2 ? "rgb(206,74,70)" : "rgb(236,232,224)";
        c.fillRect(lx - half, y, half * 2 + 1, 1);
        c.fillStyle = "rgba(10,16,36,0.35)";
        c.fillRect(lx + Math.floor(half / 3), y, half - Math.floor(half / 3) + 1, 1);
      }
      c.fillStyle = "rgb(24,28,42)";
      c.fillRect(lx - 7, 66, 15, 2);
      c.fillRect(lx - 5, 56, 11, 2);
      c.fillRect(lx - 3, 54, 7, 2);
      c.fillRect(lx, 51, 1, 3);
      const flash = 0.65 + 0.35 * Math.max(0, Math.sin(a) ** 2);
      const halo = c.createRadialGradient(lx, ly, 0, lx, ly, 20);
      halo.addColorStop(0, `rgba(255,236,170,${0.8 * flash})`);
      halo.addColorStop(1, "rgba(255,220,140,0)");
      c.fillStyle = halo;
      c.fillRect(lx - 20, ly - 20, 40, 40);
      c.fillStyle = `rgba(255,246,206,${flash})`;
      c.fillRect(lx - 4, 58, 9, 8);
      c.fillStyle = "rgb(24,28,42)";
      c.fillRect(lx - 2, 58, 1, 8);
      c.fillRect(lx + 2, 58, 1, 8);
    },
  };
}

/** A night train crossing a viaduct while the land slides past. */
export function train(): SceneImpl {
  return {
    pixel: [320, 180],
    fps: 20,
    draw(c, w, h, t) {
      for (let y = 0; y < h; y++) {
        c.fillStyle = mix([18, 20, 52], [128, 84, 128], y / 135);
        c.fillRect(0, y, w, 1);
      }
      for (let k = 0; k < 60; k++) {
        c.fillStyle = `rgba(255,240,250,${0.2 + 0.45 * Math.abs(Math.sin(t * 0.001 + k * 2.7))})`;
        c.fillRect(Math.floor(hash(k, 31) * w), Math.floor(hash(k, 32) * 80), 1, 1);
      }
      const mx = Math.round(w * 0.2);
      c.fillStyle = "rgb(250,232,214)";
      for (let y = -12; y <= 12; y++) {
        const half = Math.round(Math.sqrt(144 - y * y));
        c.fillRect(mx - half, 38 + y, half * 2, 1);
      }
      for (const [seed, amp, base, speed, col] of [[2.4, 24, 98, 0.0015, [84, 62, 114]], [6.1, 16, 118, 0.005, [52, 42, 84]]] as [number, number, number, number, number[]][]) {
        c.fillStyle = `rgb(${col.join(",")})`;
        for (let x = 0; x < w; x++) {
          const top = Math.floor(ridge(x + t * speed, seed, amp, base));
          c.fillRect(x, top, 1, h - top);
        }
      }
      // The camera rides along, so the bridge slides by and the train only sways.
      const deck = 142;
      const slide = t * 0.03;
      c.fillStyle = "rgb(26,22,46)";
      c.fillRect(0, deck, w, 6);
      for (let x = 0; x < w; x++) {
        const f = (((x + slide) % 44) / 44) * 2 - 1;
        const arch = Math.abs(f) > 0.82 ? h : deck + 6 + Math.round((1 - Math.sqrt(1 - (f / 0.82) ** 2)) * 16);
        c.fillStyle = "rgb(26,22,46)";
        c.fillRect(x, deck + 6, 1, Math.min(h, arch) - deck - 6);
        if ((x + Math.floor(slide)) % 11 === 0) c.fillRect(x, deck - 3, 1, 3);
      }
      const car = 46;
      const nose = Math.round(w * 0.9 + Math.sin(t * 0.0005) * 5);
      const y = deck - 17 + (Math.sin(t * 0.018) > 0.93 ? 1 : 0);
      for (let n = 0; n < 5; n++) {
        const x = nose - (n + 1) * (car + 2);
        c.fillStyle = "rgb(20,24,48)";
        c.fillRect(x, y, car, 15);
        c.fillStyle = "rgb(226,92,84)";
        c.fillRect(x, y + 11, car, 1);
        c.fillStyle = "rgb(52,58,92)";
        c.fillRect(x + 1, y, car - 2, 1);
        for (let k = 0; k < 6; k++) {
          const on = hash(n, k + 40) > 0.15;
          c.fillStyle = on ? "rgb(255,218,146)" : "rgb(58,58,92)";
          c.fillRect(x + 4 + k * 7, y + 4, 4, 5);
          if (on && hash(k, n + 50) > 0.6) {
            c.fillStyle = "rgb(94,62,72)";
            c.fillRect(x + 5 + k * 7, y + 6, 2, 3);
          }
        }
      }
      c.fillStyle = "rgb(20,24,48)";
      for (let k = 0; k < 15; k++) c.fillRect(nose - 2, y + k, 3 + Math.floor(k * 0.6), 1);
      const beam = c.createLinearGradient(nose + 8, 0, nose + 80, 0);
      beam.addColorStop(0, "rgba(255,236,180,0.5)");
      beam.addColorStop(1, "rgba(255,236,180,0)");
      c.fillStyle = beam;
      c.beginPath();
      c.moveTo(nose + 7, y + 10);
      c.lineTo(nose + 80, y + 2);
      c.lineTo(nose + 80, y + 20);
      c.lineTo(nose + 7, y + 13);
      c.fill();
    },
  };
}

/** Jellyfish drifting through shafts of light. */
export function deepsea(): SceneImpl {
  const R = rng(77);
  const jellies = Array.from({ length: 8 }, (_, i) => ({ x: (i + 0.2 + R() * 0.6) / 8, y: R(), r: 6 + R() * 9, v: 0.012 + R() * 0.012, p: R() * 6.28, hue: [[255, 160, 210], [150, 220, 255], [200, 170, 255]][i % 3] }));
  const motes = Array.from({ length: 80 }, () => ({ x: R(), y: R(), v: 0.004 + R() * 0.012, s: R() }));
  return {
    pixel: [320, 180],
    fps: 18,
    draw(c, w, h, t) {
      const sec = t * 0.001;
      for (let y = 0; y < h; y++) {
        c.fillStyle = mix([22, 108, 138], [5, 14, 42], Math.pow(y / h, 0.7));
        c.fillRect(0, y, w, 1);
      }
      for (let k = 0; k < 6; k++) {
        const x = ((k + 0.4) / 6) * w + Math.sin(sec * 0.16 + k * 2) * 14;
        const g = c.createLinearGradient(0, 0, 0, h * 0.85);
        g.addColorStop(0, `rgba(160,236,240,${0.13 + 0.07 * Math.sin(sec * 0.4 + k * 1.7)})`);
        g.addColorStop(1, "rgba(160,236,240,0)");
        c.fillStyle = g;
        c.beginPath();
        c.moveTo(x - 7, 0);
        c.lineTo(x + 9, 0);
        c.lineTo(x - 18, h);
        c.lineTo(x - 58, h);
        c.fill();
      }
      for (const m of motes) {
        c.fillStyle = `rgba(200,240,255,${0.12 + m.s * 0.4 * Math.abs(Math.sin(sec * 0.6 + m.s * 20))})`;
        c.fillRect(Math.floor(((m.x + Math.sin(sec * 0.2 + m.s * 9) * 0.01 + 1) % 1) * w), Math.floor((1 - ((m.y + sec * m.v) % 1)) * h), 1, 1);
      }
      for (const j of jellies) {
        const span = h + 90;
        const beat = Math.sin(sec * 1.5 + j.p);
        const x = Math.floor(j.x * w + Math.sin(sec * 0.3 + j.p) * 9);
        const y = Math.floor(h + 30 - ((j.y + sec * j.v) % 1) * span - beat * 2);
        const rx = j.r * (1 + beat * 0.12);
        const ry = j.r * (0.85 - beat * 0.1);
        const [r, g, b] = j.hue;
        const glow = c.createRadialGradient(x, y, 0, x, y, j.r * 2.4);
        glow.addColorStop(0, `rgba(${r},${g},${b},0.28)`);
        glow.addColorStop(1, `rgba(${r},${g},${b},0)`);
        c.fillStyle = glow;
        c.fillRect(x - j.r * 3, y - j.r * 3, j.r * 6, j.r * 6);
        for (let k = 0; k < 6; k++) {
          const from = (k / 5 - 0.5) * rx * 1.5;
          for (let n = 0; n < j.r * 2.3; n++) {
            c.fillStyle = `rgba(${r},${g},${b},${0.55 * (1 - n / (j.r * 2.3))})`;
            c.fillRect(Math.floor(x + from + Math.sin(n * 0.28 - sec * 2.4 + k + j.p) * (n * 0.12)), y + n, 1, 1);
          }
        }
        for (let n = 0; n <= ry; n++) {
          const half = Math.floor(rx * Math.sqrt(Math.max(0, 1 - (n / ry) ** 2)));
          c.fillStyle = `rgba(${r},${g},${b},${0.42 + 0.35 * (n / ry)})`;
          c.fillRect(x - half, y - n, half * 2 + 1, 1);
        }
        c.fillStyle = "rgba(255,255,255,0.6)";
        c.fillRect(x - Math.floor(rx * 0.45), y - Math.floor(ry * 0.6), 2, 1);
      }
    },
  };
}
