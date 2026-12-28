/**
 * Generative focus scenes, drawn with plain HTML5 Canvas (zero external assets).
 * Pixel-art scenes render to a low-res buffer scaled with `image-rendering: pixelated`;
 * ASCII scenes render crisp character grids. Pauses automatically when hidden.
 */
import { drawLoop } from "@/lib/draw-loop";
import { cn, pageZoom } from "@/lib/utils";
import { useLayoutEffect, useRef } from "react";
import { clamp, DENSITY, lerp, mix, ridge, rng, type SceneImpl } from "./scene-kit";
import { bauhaus, bricks, circuit, daisies, dither, engraving, type GradientOptions, halftone, loops, mosaic, moss, origami, patchwork, ripples, sequins, stitch, weave } from "./scenes-gradients";
import { cabin, clouds, deepsea, galaxy, liftoff, lighthouse, saturn, train, waterfall, wheat } from "./scenes-extra";

export type BuiltinSceneKey =
  | "paper"
  | "blackhole"
  | "campfire"
  | "matrix"
  | "sumi"
  | "waves"
  | "aurora"
  | "lake"
  | "sakura"
  | "astra"
  | "rain"
  | "city"
  | "meadow"
  | "galaxy"
  | "saturn"
  | "liftoff"
  | "waterfall"
  | "wheat"
  | "clouds"
  | "cabin"
  | "lighthouse"
  | "train"
  | "deepsea"
  | "mosaic"
  | "halftone"
  | "circuit"
  | "bricks"
  | "moss"
  | "origami"
  | "loops"
  | "patchwork"
  | "dither"
  | "stitch"
  | "weave"
  | "ripples"
  | "sequins"
  | "engraving"
  | "daisies"
  | "bauhaus";

export type SceneCategory = "ascii" | "atmosphere" | "gradient";

export const SCENES: Record<BuiltinSceneKey, { label: string; dark: boolean; hint: string; category: SceneCategory }> = {
  paper: { label: "Paper", dark: false, hint: "Minimal canvas", category: "atmosphere" },
  blackhole: { label: "Gargantua", dark: true, hint: "ASCII black hole", category: "ascii" },
  campfire: { label: "Bonfire", dark: true, hint: "ASCII flames", category: "ascii" },
  matrix: { label: "Phosphor rain", dark: true, hint: "ASCII glyph stream", category: "ascii" },
  sumi: { label: "Ink peaks", dark: true, hint: "ASCII mountain mist", category: "ascii" },
  waves: { label: "Moonlit sea", dark: true, hint: "ASCII ocean swells", category: "ascii" },
  aurora: { label: "Aurora", dark: true, hint: "ASCII northern lights", category: "ascii" },
  galaxy: { label: "Andromeda", dark: true, hint: "ASCII spiral galaxy", category: "ascii" },
  saturn: { label: "Saturn", dark: true, hint: "ASCII ringed planet", category: "ascii" },
  liftoff: { label: "Liftoff", dark: true, hint: "ASCII rocket climb", category: "ascii" },
  waterfall: { label: "Waterfall", dark: true, hint: "ASCII falls & mist", category: "ascii" },
  wheat: { label: "Golden field", dark: false, hint: "ASCII wheat & wind", category: "ascii" },
  lake: { label: "Sunset lake", dark: true, hint: "Pixel twilight", category: "atmosphere" },
  sakura: { label: "Lantern shrine", dark: true, hint: "Pixel sakura dusk", category: "atmosphere" },
  astra: { label: "Ad astra", dark: true, hint: "Deep space", category: "atmosphere" },
  rain: { label: "Rain on glass", dark: true, hint: "Bokeh & raindrops", category: "atmosphere" },
  city: { label: "Night city", dark: true, hint: "Pixel skyline", category: "atmosphere" },
  meadow: { label: "Meadow", dark: false, hint: "Pixel daylight", category: "atmosphere" },
  clouds: { label: "Above the clouds", dark: false, hint: "Pixel sunrise flight", category: "atmosphere" },
  cabin: { label: "Winter cabin", dark: true, hint: "Pixel snowfall", category: "atmosphere" },
  lighthouse: { label: "Lighthouse", dark: true, hint: "Pixel night beacon", category: "atmosphere" },
  train: { label: "Night train", dark: true, hint: "Pixel viaduct", category: "atmosphere" },
  deepsea: { label: "Deep sea", dark: true, hint: "Pixel jellyfish", category: "atmosphere" },
  mosaic: { label: "Ember", dark: true, hint: "Glowing mosaic", category: "gradient" },
  halftone: { label: "Sunspots", dark: false, hint: "Halftone dots", category: "gradient" },
  circuit: { label: "Circuit", dark: true, hint: "Mint squares & sparks", category: "gradient" },
  bricks: { label: "Brickfall", dark: false, hint: "Drops into bricks", category: "gradient" },
  moss: { label: "Moss", dark: false, hint: "Scattered pixels", category: "gradient" },
  origami: { label: "Origami", dark: true, hint: "Folded triangles", category: "gradient" },
  loops: { label: "Loops", dark: false, hint: "Endless ink line", category: "gradient" },
  patchwork: { label: "Patchwork", dark: false, hint: "Squares in blue", category: "gradient" },
  dither: { label: "Dusk", dark: true, hint: "Dithered sunset", category: "gradient" },
  stitch: { label: "Cross-stitch", dark: true, hint: "Threads on navy", category: "gradient" },
  weave: { label: "Basket weave", dark: true, hint: "Over & under", category: "gradient" },
  ripples: { label: "Rain on a pond", dark: true, hint: "Spreading rings", category: "gradient" },
  sequins: { label: "Sequins", dark: true, hint: "Discs that turn gold", category: "gradient" },
  engraving: { label: "Engraving", dark: false, hint: "Banknote lines", category: "gradient" },
  daisies: { label: "Daisies", dark: false, hint: "Petals that open", category: "gradient" },
  bauhaus: { label: "Bauhaus", dark: false, hint: "Compass shapes", category: "gradient" },
};

/* ============================================================================
 * ASCII SCENES
 * ========================================================================== */

/* 1. ASCII Gargantua — Relativistic lensed black hole & accretion disk */
function blackhole(): SceneImpl {
  return {
    fps: 20,
    draw(c, w, h, t) {
      c.fillStyle = "#06060a";
      c.fillRect(0, 0, w, h);
      const cw = 9;
      const ch = 15;
      c.font = `600 12.5px "Cascadia Code", Consolas, monospace`;
      c.textBaseline = "top";
      const cols = Math.ceil(w / cw);
      const rows = Math.ceil(h / ch);
      const cx = cols * 0.5;
      const cy = rows * 0.52;
      const scale = Math.min(cols * cw, rows * ch) * 0.42;
      const tilt = 0.24; // disk inclination
      const rot = -0.22; // slight diagonal tilt like Interstellar
      const cosR = Math.cos(rot);
      const sinR = Math.sin(rot);
      const time = t * 0.0014;

      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const px = (i - cx) * cw;
          const py = (j - cy) * ch;
          const rx = (px * cosR - py * sinR) / scale;
          const ry = (px * sinR + py * cosR) / scale;
          const r2 = rx * rx + ry * ry;
          const r = Math.sqrt(r2);

          // Event horizon shadow
          if (r < 0.27) continue;

          // Photon ring + gravitational lensed upper/lower halo
          const photonRing = Math.exp(-Math.pow((r - 0.305) / 0.032, 2)) * 0.95;

          // Equatorial accretion disk (front + lensed back arch)
          const lensedY = ry / (tilt + 0.16 / (r * r + 0.08));
          const diskR = Math.sqrt(rx * rx + lensedY * lensedY);
          let disk = 0;
          if (diskR > 0.32 && diskR < 1.35) {
            const radial = Math.exp(-Math.pow((diskR - 0.62) / 0.34, 2));
            const angle = Math.atan2(lensedY, rx);
            const swirl = 0.72 + 0.28 * Math.sin(angle * 3 - time * (2.4 / (diskR + 0.2)) + diskR * 9);
            // Relativistic Doppler beaming: brighter on left/approaching side
            const doppler = clamp(1 - rx * 0.48, 0.45, 1.45);
            const planeFade = Math.exp(-Math.pow(ry / (0.08 + 0.16 * Math.abs(rx)), 2));
            const haloArch = ry < 0 ? Math.exp(-Math.pow((r - 0.46) / 0.16, 2)) * Math.exp(-rx * rx * 1.6) * 0.75 : 0;
            disk = radial * swirl * doppler * Math.max(planeFade, haloArch);
          }

          // Background faint stars
          const starHash = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
          const starFrac = starHash - Math.floor(starHash);
          const star = r > 0.55 && starFrac > 0.994 ? 0.28 + 0.2 * Math.sin(time * 2 + i) : 0;

          const v = clamp(Math.max(photonRing, disk, star));
          if (v < 0.07) continue;
          const idx = Math.min(DENSITY.length - 1, Math.floor(v * DENSITY.length));
          // Color: warm ivory core -> amber gold -> deep copper outer edge
          const red = Math.round(lerp(185, 255, clamp(v * 1.25)));
          const grn = Math.round(lerp(95, 236, Math.pow(v, 1.35)));
          const blu = Math.round(lerp(45, 205, Math.pow(v, 2.2)));
          c.fillStyle = star > disk && star > photonRing ? `rgba(190,205,245,${v})` : `rgba(${red},${grn},${blu},${0.22 + v * 0.78})`;
          c.fillText(DENSITY[idx], i * cw, j * ch);
        }
      }
    },
  };
}

/* 2. ASCII Bonfire — Warm flickering flames, embers & starry night */
function campfire(): SceneImpl {
  const R = rng(19);
  const sparks = Array.from({ length: 28 }, () => ({ x: (R() - 0.5) * 0.35, y: R(), v: 0.15 + R() * 0.3, drift: R() * 6.28 }));
  return {
    fps: 20,
    draw(c, w, h, t) {
      c.fillStyle = "#09070a";
      c.fillRect(0, 0, w, h);
      const cw = 10;
      const ch = 16;
      c.font = `600 13px "Cascadia Code", Consolas, monospace`;
      c.textBaseline = "top";
      const cols = Math.ceil(w / cw);
      const rows = Math.ceil(h / ch);
      const time = t * 0.004;
      const baseRow = Math.floor(rows * 0.84);
      const midCol = cols * 0.5;

      for (let j = 0; j < rows; j++) {
        const ny = (baseRow - j) / (rows * 0.62); // 0 at base, 1 high up
        for (let i = 0; i < cols; i++) {
          const nx = (i - midCol) / Math.max(12, cols * 0.22);

          // Ground & logs
          if (j >= baseRow) {
            const d = Math.abs(nx);
            if (j <= baseRow + 2 && d < 0.72) {
              const glow = clamp(1 - d * 1.2) * (0.55 + 0.25 * Math.sin(time * 2 + i));
              c.fillStyle = `rgba(${Math.round(130 + glow * 120)},${Math.round(55 + glow * 45)},30,0.9)`;
              c.fillText((i + j) % 2 ? "=" : "#", i * cw, j * ch);
            } else if (j === baseRow + 3 && d < 1.8) {
              c.fillStyle = "rgba(60,45,42,0.55)";
              c.fillText("~", i * cw, j * ch);
            }
            continue;
          }

          // Night sky stars far from plume
          if (ny > 0.35 && Math.abs(nx) > 0.7) {
            const sh = Math.sin(i * 91.7 + j * 217.3) * 19731.3;
            if (sh - Math.floor(sh) > 0.993) {
              const tw = 0.25 + 0.35 * Math.abs(Math.sin(time * 0.4 + i));
              c.fillStyle = `rgba(225,220,235,${tw})`;
              c.fillText("·", i * cw, j * ch);
            }
          }

          if (ny < 0 || ny > 1.05) continue;
          const sway = 0.14 * ny * Math.sin(time * 0.9 + ny * 4.5) + 0.07 * ny * Math.cos(time * 1.7 - ny * 7);
          const halfWidth = Math.max(0.05, (1 - Math.pow(ny, 0.82)) * 0.72);
          const dist = Math.abs(nx - sway) / halfWidth;
          if (dist > 1.15) continue;

          const turb =
            0.5 +
            0.28 * Math.sin(nx * 9 + ny * 11 - time * 2.6) +
            0.22 * Math.cos(nx * 15 - ny * 16 + time * 3.4);
          const heat = clamp((1 - dist) * (1 - ny * 0.78) * (0.7 + turb * 0.65));
          if (heat < 0.08) continue;

          const idx = Math.min(DENSITY.length - 1, Math.floor(heat * DENSITY.length));
          const r = 255;
          const g = Math.round(clamp(heat * 1.45 - 0.15) * 230);
          const b = Math.round(clamp(heat * 2.1 - 1.1) * 185);
          c.fillStyle = `rgba(${r},${g},${b},${0.25 + heat * 0.75})`;
          c.fillText(DENSITY[idx], i * cw, j * ch);
        }
      }

      // Rising ASCII embers
      for (const sp of sparks) {
        const yProg = (sp.y + time * 0.08 * sp.v) % 1;
        const row = baseRow - Math.floor(yProg * rows * 0.75);
        const col = Math.round(midCol + (sp.x + 0.08 * Math.sin(time * 0.8 + sp.drift + yProg * 6)) * cols * 0.45);
        const alpha = (1 - yProg) * 0.85;
        if (alpha > 0.1) {
          c.fillStyle = `rgba(255,${Math.round(160 + (1 - yProg) * 80)},90,${alpha})`;
          c.fillText(yProg > 0.6 ? "·" : "*", col * cw, row * ch);
        }
      }
    },
  };
}

/* 3. ASCII Phosphor Rain — Crisp cyber glyph columns */
function matrix(): SceneImpl {
  const GLYPH_SET = "012345789ABCDEF+-=:·*<>λΔΩΣπ";
  let drops: { y: number; speed: number; len: number; seed: number }[] = [];
  return {
    fps: 22,
    setup(w, h) {
      const R = rng(101);
      const cols = Math.ceil(w / 14);
      const rows = Math.ceil(h / 18);
      drops = Array.from({ length: cols }, () => ({
        y: R() * rows * 1.4,
        speed: 0.18 + R() * 0.38,
        len: 8 + Math.floor(R() * 18),
        seed: Math.floor(R() * 1000),
      }));
    },
    draw(c, w, h, t) {
      c.fillStyle = "#050b09";
      c.fillRect(0, 0, w, h);
      const cw = 14;
      const ch = 18;
      c.font = `600 13px "Cascadia Code", Consolas, monospace`;
      c.textBaseline = "top";
      const rows = Math.ceil(h / ch);
      const tick = Math.floor(t / 90);

      for (let i = 0; i < drops.length; i++) {
        const d = drops[i];
        d.y += d.speed;
        if (d.y - d.len > rows) {
          d.y = -Math.random() * 14;
        }
        const head = Math.floor(d.y);
        for (let k = 0; k < d.len; k++) {
          const r = head - k;
          if (r < 0 || r >= rows) continue;
          const fade = 1 - k / d.len;
          const idx = Math.abs((d.seed + r * 17 + (k === 0 ? tick : Math.floor(tick / 6))) % GLYPH_SET.length);
          if (k === 0) {
            c.fillStyle = "rgba(225,255,240,0.95)";
          } else if (k < 3) {
            c.fillStyle = `rgba(110,245,185,${fade * 0.85})`;
          } else {
            c.fillStyle = `rgba(38,175,120,${fade * fade * 0.65})`;
          }
          c.fillText(GLYPH_SET[idx], i * cw, r * ch);
        }
      }
    },
  };
}

/* 4. ASCII Ink Peaks — Serene Japanese sumi-e mountains & drifting mist */
function sumi(): SceneImpl {
  return {
    fps: 16,
    draw(c, w, h, t) {
      c.fillStyle = "#0e1014";
      c.fillRect(0, 0, w, h);
      const cw = 10;
      const ch = 16;
      c.font = `500 13px "Cascadia Code", Consolas, monospace`;
      c.textBaseline = "top";
      const cols = Math.ceil(w / cw);
      const rows = Math.ceil(h / ch);
      const time = t * 0.0005;

      // Pale ASCII moon
      const mx = cols * 0.74;
      const my = rows * 0.22;
      const mr = Math.min(cols, rows) * 0.11;

      const ranges = [
        { base: 0.44, amp: 0.13, freq: 0.045, seed: 1.1, shade: 0.3 },
        { base: 0.58, amp: 0.15, freq: 0.06, seed: 3.7, shade: 0.52 },
        { base: 0.74, amp: 0.12, freq: 0.08, seed: 6.4, shade: 0.8 },
      ];

      for (let j = 0; j < rows; j++) {
        const yy = j / rows;
        for (let i = 0; i < cols; i++) {
          // Moon check
          const dx = (i - mx) * (cw / ch);
          const dy = j - my;
          const md = Math.sqrt(dx * dx + dy * dy);
          if (md < mr) {
            const edge = 1 - md / mr;
            c.fillStyle = `rgba(235,232,220,${0.25 + edge * 0.5})`;
            c.fillText(edge > 0.45 ? ":" : "·", i * cw, j * ch);
            continue;
          }

          // Mountain layers back-to-front
          let hit: { depth: number; shade: number } | null = null;
          for (const rg of ranges) {
            const hLine =
              rg.base -
              rg.amp *
                (0.55 * Math.sin(i * rg.freq + rg.seed) +
                  0.3 * Math.sin(i * rg.freq * 2.3 - rg.seed * 1.7) +
                  0.15 * Math.cos(i * rg.freq * 4.7 + rg.seed));
            if (yy >= hLine) {
              hit = { depth: (yy - hLine) / 0.22, shade: rg.shade };
            }
          }

          // Drifting mist ribbons between ridges
          const mist =
            Math.exp(-Math.pow((yy - 0.55) / 0.045, 2)) * (0.5 + 0.5 * Math.sin(i * 0.09 - time * 3.2)) +
            Math.exp(-Math.pow((yy - 0.72) / 0.05, 2)) * (0.5 + 0.5 * Math.cos(i * 0.07 + time * 2.4));

          if (mist > 0.42) {
            c.fillStyle = `rgba(205,212,222,${(mist - 0.35) * 0.55})`;
            c.fillText(mist > 0.68 ? "~" : "-", i * cw, j * ch);
            continue;
          }

          if (!hit) continue;
          // Sumi ink: darker/denser near the ridge crest, fading into mist below
          const crest = Math.exp(-hit.depth * 2.4);
          const v = clamp(crest * hit.shade);
          if (v < 0.08) continue;
          const idx = Math.min(DENSITY.length - 1, Math.floor(v * DENSITY.length));
          c.fillStyle = `rgba(185,196,210,${0.18 + v * 0.68})`;
          c.fillText(DENSITY[idx], i * cw, j * ch);
        }
      }
    },
  };
}

/* 5. ASCII Moonlit Sea — Rolling ocean swells + lunar shimmer */
function waves(): SceneImpl {
  return {
    fps: 18,
    draw(c, w, h, t) {
      c.fillStyle = "#04111a";
      c.fillRect(0, 0, w, h);
      const cw = 10;
      const ch = 16;
      c.font = `600 13px "Cascadia Code", Consolas, monospace`;
      c.textBaseline = "top";
      const cols = Math.ceil(w / cw);
      const rows = Math.ceil(h / ch);
      const horizon = 0.38;
      const moonX = cols * 0.65;

      for (let j = 0; j < rows; j++) {
        const yy = j / rows;
        for (let i = 0; i < cols; i++) {
          if (yy < horizon) {
            // Stars in sky
            const sh = Math.sin(i * 73.1 + j * 191.7) * 31415.9;
            if (sh - Math.floor(sh) > 0.991) {
              const a = 0.25 + 0.45 * Math.abs(Math.sin(t * 0.0015 + i));
              c.fillStyle = `rgba(200,230,255,${a})`;
              c.fillText("·", i * cw, j * ch);
            }
            continue;
          }
          const depth = (yy - horizon) / (1 - horizon);
          const freq = 0.22 / (0.25 + depth);
          const wave =
            Math.sin(i * freq + depth * 16 - t * 0.0026) * 0.55 +
            Math.cos(i * freq * 0.6 - depth * 9 - t * 0.0017) * 0.45;
          const moonCol = Math.exp(-Math.pow((i - moonX) / (4 + depth * 16), 2)) * (0.45 + 0.55 * Math.sin(t * 0.004 + j * 1.9));
          const v = clamp((wave * 0.5 + 0.5) * (0.35 + 0.55 * (1 - depth * 0.5)) + moonCol * 0.65);
          if (v < 0.16) continue;
          const idx = Math.min(DENSITY.length - 1, Math.floor(v * DENSITY.length));
          const r = Math.round(lerp(45, 210, moonCol * 0.7 + v * 0.3));
          const g = Math.round(lerp(135, 240, v));
          const b = Math.round(lerp(185, 255, v));
          c.fillStyle = `rgba(${r},${g},${b},${0.2 + v * 0.72})`;
          c.fillText(v > 0.78 ? "~" : DENSITY[idx], i * cw, j * ch);
        }
      }
    },
  };
}

/* 6. ASCII Aurora — Tall vertical ray curtains rippling across the sky */
function aurora(): SceneImpl {
  const RAY_CHARS = " ·:;|!I";
  return {
    // Thousands of characters a frame, and slow to change.
    fps: 10,
    draw(c, w, h, t) {
      c.fillStyle = "#040812";
      c.fillRect(0, 0, w, h);
      const cw = 9;
      const ch = 16;
      c.font = `600 13px "Cascadia Code", Consolas, monospace`;
      c.textBaseline = "top";
      const cols = Math.ceil(w / cw);
      const rows = Math.ceil(h / ch);
      const time = t * 0.0009;

      for (let i = 0; i < cols; i++) {
        const xx = i / cols;
        // Two flowing aurora ribbon bases
        const base1 = 0.52 + 0.1 * Math.sin(xx * 5.2 + time) + 0.05 * Math.cos(xx * 11 - time * 1.4);
        const base2 = 0.38 + 0.08 * Math.cos(xx * 4.1 - time * 0.8) + 0.04 * Math.sin(xx * 9 + time * 1.1);
        const ray1 = 0.55 + 0.45 * Math.sin(i * 0.55 + time * 3.2) * Math.cos(i * 0.23 - time * 2.1);
        const ray2 = 0.5 + 0.5 * Math.cos(i * 0.42 - time * 2.6);

        for (let j = 0; j < rows; j++) {
          const yy = j / rows;
          if (yy > 0.88) {
            const tree = 0.9 + 0.04 * Math.sin(i * 1.7);
            if (yy > tree) {
              c.fillStyle = "rgba(18,32,38,0.9)";
              c.fillText("^", i * cw, j * ch);
            }
            continue;
          }
          //Curtain extends UPWARD from base, sharp bottom edge, soft top fade
          const c1 = yy <= base1 ? Math.exp(-Math.pow((base1 - yy) / 0.24, 1.5)) * ray1 : Math.exp(-Math.pow((yy - base1) / 0.025, 2)) * ray1;
          const c2 = yy <= base2 ? Math.exp(-Math.pow((base2 - yy) / 0.18, 1.5)) * ray2 * 0.75 : 0;
          const v = clamp(Math.max(c1, c2));

          if (v < 0.12) {
            const sh = Math.sin(i * 97.3 + j * 251.1) * 43758.5;
            if (sh - Math.floor(sh) > 0.994) {
              c.fillStyle = `rgba(215,228,255,${0.25 + 0.3 * Math.abs(Math.sin(time * 2 + i))})`;
              c.fillText("·", i * cw, j * ch);
            }
            continue;
          }

          const alt = clamp((base1 - yy) / 0.28);
          // Bottom edge emerald green -> upper curtain violet/cyan
          const r = Math.round(lerp(45, 165, alt));
          const g = Math.round(lerp(245, 115, alt * 0.85));
          const b = Math.round(lerp(165, 250, alt));
          const idx = Math.min(RAY_CHARS.length - 1, Math.floor(v * RAY_CHARS.length));
          c.fillStyle = `rgba(${r},${g},${b},${0.18 + v * 0.78})`;
          c.fillText(RAY_CHARS[idx], i * cw, j * ch);
        }
      }
    },
  };
}

/* ============================================================================
 * PIXEL & ATMOSPHERIC SCENES
 * ========================================================================== */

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
        for (let x = 0; x < w; x += 8) {
          const d = ((x & 1) + ((y & 1) << 1)) / 4;
          c.fillStyle = mix(sky[seg], sky[seg + 1], local + (d - 0.375) * 0.25 > 0.5 ? Math.min(1, local + 0.08) : local);
          c.fillRect(x, y, 8, 1);
        }
      }
      for (const [x, y, s] of stars) {
        const a = 0.35 + 0.65 * Math.abs(Math.sin(t * 0.0012 + s * 40));
        if (y < 60) {
          c.fillStyle = `rgba(255,240,220,${a * (1 - y / 70)})`;
          c.fillRect(Math.floor((x / 320) * w), Math.floor(y), 1, 1);
        }
      }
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
      c.fillStyle = "rgb(16,10,26)";
      for (let i = 0; i < 18; i++) {
        const x = ((i * 23 + 7) % (w + 10)) - 5, th = 14 + ((i * 37) % 12), base = h - 22 + ((i * 13) % 6);
        for (let k = 0; k < th; k++) c.fillRect(x - Math.floor(k / 3), base - th + k, 1 + Math.floor(k / 3) * 2, 1);
      }
      c.fillRect(0, h - 18, w, 18);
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

/* 8. Pixel Lantern Shrine — Dusk torii silhouette, warm lantern glow & drifting sakura petals */
function sakura(): SceneImpl {
  const R = rng(29);
  const petals = Array.from({ length: 55 }, () => ({ x: R(), y: R(), vx: 0.015 + R() * 0.025, vy: 0.012 + R() * 0.02, phase: R() * 6.28, shade: R() }));
  const stars = Array.from({ length: 45 }, () => [R(), R() * 0.5, R()]);
  return {
    pixel: [320, 180],
    fps: 20,
    draw(c, w, h, t) {
      // Indigo -> plum dusk sky
      for (let y = 0; y < h; y++) {
        const p = y / h;
        c.fillStyle = p < 0.55 ? mix([20, 18, 46], [76, 42, 88], p / 0.55) : mix([76, 42, 88], [138, 74, 106], (p - 0.55) / 0.45);
        c.fillRect(0, y, w, 1);
      }
      for (const [sx, sy, sp] of stars) {
        const a = 0.25 + 0.55 * Math.abs(Math.sin(t * 0.001 + sp * 20));
        c.fillStyle = `rgba(255,235,245,${a})`;
        c.fillRect(Math.floor(sx * w), Math.floor(sy * h), 1, 1);
      }
      // Distant misty mountains
      for (const [seed, amp, base, col] of [[2.2, 16, 118, [52, 30, 68]], [4.8, 11, 132, [34, 20, 48]]] as [number, number, number, number[]][]) {
        c.fillStyle = `rgb(${col.join(",")})`;
        for (let x = 0; x < w; x++) {
          const top = Math.floor(ridge(x, seed, amp, base));
          c.fillRect(x, top, 1, h - top);
        }
      }
      // Foreground hill & torii gate silhouette on the right-third
      c.fillStyle = "rgb(18,12,28)";
      c.fillRect(0, h - 24, w, 24);
      const tx = Math.round(w * 0.74);
      const ty = h - 24;
      // Pillars + kasagi top beam + nuki crossbeam
      c.fillRect(tx - 15, ty - 40, 4, 40);
      c.fillRect(tx + 11, ty - 40, 4, 40);
      c.fillRect(tx - 23, ty - 43, 46, 3);
      c.fillRect(tx - 25, ty - 45, 50, 2);
      c.fillRect(tx - 18, ty - 33, 36, 3);
      // Warm hanging lantern glow
      const flicker = 0.85 + 0.15 * Math.sin(t * 0.008);
      for (const lx of [tx - 28, tx + 28]) {
        const g = c.createRadialGradient(lx, ty - 12, 0, lx, ty - 12, 16);
        g.addColorStop(0, `rgba(255,195,110,${0.45 * flicker})`);
        g.addColorStop(1, "rgba(255,150,80,0)");
        c.fillStyle = g;
        c.fillRect(lx - 16, ty - 28, 32, 32);
        c.fillStyle = "rgb(22,14,32)";
        c.fillRect(lx - 2, ty - 10, 5, 10);
        c.fillRect(lx - 4, ty - 15, 9, 2);
        c.fillStyle = `rgba(255,220,145,${flicker})`;
        c.fillRect(lx - 1, ty - 13, 3, 3);
      }
      // Sakura tree near the left edge, clear of the strip an open sidebar covers
      c.fillStyle = "rgb(20,12,30)";
      c.fillRect(38, ty - 48, 6, 48);
      c.fillRect(42, ty - 38, 18, 3);
      for (let i = 0; i < 42; i++) {
        const cx = 26 + ((i * 19) % 58);
        const cy = ty - 68 + ((i * 29) % 34);
        c.fillStyle = i % 3 === 0 ? "rgba(245,165,198,0.85)" : "rgba(215,120,165,0.75)";
        c.fillRect(cx, cy, 6, 4);
      }
      // Drifting sakura petals
      const sec = t * 0.001;
      for (const p of petals) {
        const px = ((p.x + sec * p.vx + 0.02 * Math.sin(sec * 1.8 + p.phase)) % 1) * w;
        const py = ((p.y + sec * p.vy) % 1) * (h - 18);
        c.fillStyle = p.shade > 0.5 ? "rgba(255,196,218,0.9)" : "rgba(245,152,188,0.8)";
        c.fillRect(Math.floor(px), Math.floor(py), 2, 1);
      }
    },
  };
}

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
        c.fillStyle = `rgba(${220 + st.s * 35},225,255,${a * st.z})`;
        c.beginPath();
        c.arc(x, st.y, r, 0, Math.PI * 2);
        c.fill();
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
        gr.addColorStop(0.7, `rgba(${col},0.06)`);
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

function city(): SceneImpl {
  const R = rng(11);
  const buildings = Array.from({ length: 38 }, (_, i) => ({ x: i * 10 - 4 + Math.floor(R() * 4), w: 7 + Math.floor(R() * 8), h: 30 + Math.floor(R() * 70), far: R() < 0.45 }));
  const lit = new Map<string, number>();
  return {
    pixel: [320, 180],
    fps: 12,
    draw(c, w, h, t) {
      for (let y = 0; y < h; y++) {
        c.fillStyle = mix([10, 10, 30], [60, 30, 70], y / h);
        c.fillRect(0, y, w, 1);
      }
      const mx = Math.round(w * 0.76);
      c.fillStyle = "rgb(245,236,210)";
      c.beginPath();
      c.arc(mx, 36, 11, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "rgb(22,16,42)";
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

function meadow(): SceneImpl {
  const R = rng(5);
  const flowers = Array.from({ length: 90 }, () => [R(), 140 + Math.floor(R() * 40), Math.floor(R() * 3)] as const);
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
      for (const [fx, y, k] of flowers) {
        const x = Math.floor(fx * w);
        const sway = Math.sin(t * 0.002 + x) > 0.6 ? 1 : 0;
        c.fillStyle = "rgb(70,130,64)";
        c.fillRect(x, y, 1, 2);
        c.fillStyle = pal[k];
        c.fillRect(x + sway, y - 1, 1, 1);
      }
    },
  };
}

const factories: Partial<Record<BuiltinSceneKey, (o: GradientOptions) => SceneImpl>> = {
  blackhole,
  campfire,
  matrix,
  sumi,
  waves,
  aurora,
  lake,
  sakura,
  astra,
  rain,
  city,
  meadow,
  galaxy,
  saturn,
  liftoff,
  waterfall,
  wheat,
  clouds,
  cabin,
  lighthouse,
  train,
  deepsea,
  mosaic,
  halftone,
  circuit,
  bricks,
  moss,
  origami,
  loops,
  patchwork,
  dither,
  stitch,
  weave,
  ripples,
  sequins,
  engraving,
  daisies,
  bauhaus,
};

/** Width of the closed sidebar (`w-[60px]` in Sidebar.tsx), which is when the page is at its widest. */
const SIDEBAR_CLOSED = 60;

const PIXEL = new Set<BuiltinSceneKey>(["lake", "sakura", "city", "meadow", "clouds", "cabin", "lighthouse", "train", "deepsea"]);

export function SceneCanvas({ scene, imageUrl, preview }: { scene: BuiltinSceneKey | "custom"; imageUrl?: string | null; preview?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const ref = useRef<HTMLCanvasElement>(null);
  /** The last picture of the scene being left. */
  const last = useRef<HTMLCanvasElement | null>(null);
  // Layout effect: the old picture must be in place before the new scene is first seen.
  useLayoutEffect(() => {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const gradient = scene !== "custom" && SCENES[scene].category === "gradient";
    const left = last.current;
    last.current = null;
    if (left && host.current && !calm) {
      // A gradient builds up tile by tile over the old scene; any other scene shows as the old one fades.
      if (gradient) host.current.prepend(left);
      else host.current.append(left);
      const out = left.animate(gradient ? [{ opacity: 1 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }], { duration: gradient ? 1300 : 480, easing: "ease-out", fill: "forwards" });
      out.onfinish = () => left.remove();
    }
    if (scene === "paper" || scene === "custom") return;
    const make = factories[scene];
    const cv = ref.current;
    if (!make || !cv) return;
    const impl = make({ preview, enter: gradient && !preview && !calm });
    const ctx = cv.getContext("2d")!;
    const targetFps = preview ? 8 : (impl.fps ?? 24);
    let ready = "";
    /** The scene's own time, which stands still while it rests. */
    let clock = performance.now();
    let width = 0, height = 0;
    let drawnAt = 0, cost = 0, later = 0;
    /** Starts the scene over at the new size: up to 50 ms of work for the pixel gradients. */
    const redraw = () => {
      const from = performance.now();
      const [pw, ph] = impl.pixel ?? [Math.max(1, Math.round(width)), Math.max(1, Math.round(height))];
      if (impl.pixel) {
        const aspect = width / Math.max(1, height);
        cv.width = Math.max(1, Math.round(ph * aspect));
        cv.height = ph;
      } else {
        // Scale down canvas slightly inside small picker thumbnails so 12 previews stay silky
        const scale = preview ? 1.35 : 1;
        cv.width = Math.max(1, Math.round(pw * scale));
        cv.height = Math.max(1, Math.round(ph * scale));
      }
      ctx.imageSmoothingEnabled = false;
      impl.setup?.(cv.width, cv.height);
      impl.draw(ctx, cv.width, cv.height, clock);
      drawnAt = performance.now();
      cost = drawnAt - from;
    };
    /**
     * The picture is as wide as the page gets with the sidebar closed, and centred like the clock. So the sidebar only
     * uncovers more of it, and nothing is drawn again while it slides.
     */
    const size = () => {
      const r = host.current!.getBoundingClientRect();
      const z = pageZoom();
      width = preview ? r.width : Math.round(Math.max(r.width, window.innerWidth - SIDEBAR_CLOSED * z));
      height = r.height;
      // The observer reports once straight away: starting over then would only repeat the work.
      if (ready === `${width} ${height}`) return;
      ready = `${width} ${height}`;
      if (!preview) {
        cv.style.width = `${width / z}px`;
        cv.style.marginLeft = `${-width / z / 2}px`;
      }
      // While the window is dragged to a new size, drawing gets at most a third of the time.
      window.clearTimeout(later);
      const wait = drawnAt ? drawnAt + cost * 3 - performance.now() : 0;
      if (wait > 0) later = window.setTimeout(redraw, wait);
      else redraw();
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(host.current!);
    let stop: (() => void) | null = null;
    // The picker holds dozens of previews: only those scrolled into view move.
    const seen = new IntersectionObserver((entries) => {
      if (entries[entries.length - 1].isIntersecting) stop ??= drawLoop(targetFps, (t) => impl.draw(ctx, cv.width, cv.height, (clock = t)), clock);
      else stop = (stop?.(), null);
    });
    seen.observe(cv);
    return () => {
      stop?.();
      window.clearTimeout(later);
      seen.disconnect();
      ro.disconnect();
      if (preview) return;
      const copy = document.createElement("canvas");
      copy.width = cv.width;
      copy.height = cv.height;
      copy.className = cv.className;
      copy.style.cssText = cv.style.cssText;
      copy.getContext("2d")!.drawImage(cv, 0, 0);
      last.current = copy;
    };
  }, [scene, preview]);

  return (
    <div ref={host} className="absolute inset-0">
      {scene === "paper" ? null : scene !== "custom" ? (
        <canvas ref={ref} className={cn("absolute top-0 h-full", preview ? "left-0 w-full" : "left-1/2 max-w-none")} style={{ imageRendering: PIXEL.has(scene) ? "pixelated" : "auto" }} />
      ) : imageUrl ? (
        <div className="absolute inset-0">
          <img src={imageUrl} alt="" className="size-full object-cover" style={{ animation: "fade-in 350ms ease" }} />
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgb(0_0_0/0.12),rgb(0_0_0/0.48))]" />
        </div>
      ) : (
        <div className="absolute inset-0 bg-[#15151a]" />
      )}
    </div>
  );
}

/** Measure average image brightness so bright wallpapers default to dark text and dark ones to white text. */
export function detectImageDark(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const cv = document.createElement("canvas");
        cv.width = 24;
        cv.height = 24;
        const c = cv.getContext("2d")!;
        c.drawImage(img, 0, 0, 24, 24);
        const d = c.getImageData(0, 0, 24, 24).data;
        let sum = 0;
        for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        resolve(sum / (d.length / 4) < 150);
      } catch {
        resolve(true);
      }
    };
    img.onerror = () => resolve(true);
    img.src = url;
  });
}
