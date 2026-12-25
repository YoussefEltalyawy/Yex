/**
 * Synthesized UI sound kit (WebAudio, no assets). Each sound is rendered once
 * offline — layered mallet / glass partials with natural decays, a soft tactile
 * tap, gentle high-shelf and a small generated room — then normalized and cached
 * as a buffer, so playback is instant, consistent and never harsh.
 */
type SoundName = "tick" | "untick" | "nav" | "click" | "toggle" | "start" | "pause" | "complete" | "pop" | "grade" | "whoosh" | "error" | "flip";

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let roomBuf: AudioBuffer | null = null;
/** Fixed, so sounds can be made before the speakers are opened. */
const SAMPLE_RATE = 48_000;
const buffers = new Map<SoundName, AudioBuffer>();

const prefs = () => {
  try {
    return { on: localStorage.getItem("yex-sound") !== "off", vol: Number(localStorage.getItem("yex-sound-vol") ?? "0.6") };
  } catch {
    return { on: true, vol: 0.6 };
  }
};

export const soundPrefs = {
  get: prefs,
  set(on: boolean, vol?: number) {
    localStorage.setItem("yex-sound", on ? "on" : "off");
    if (vol != null) localStorage.setItem("yex-sound-vol", String(vol));
    if (master) master.gain.value = vol ?? prefs().vol;
  },
};

/** Opening the output takes a moment, so it is opened ahead; it stays silent until the first sound. */
function speakers() {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: "interactive" });
    master = ctx.createGain();
    master.gain.value = prefs().vol;
    master.connect(ctx.destination);
  }
  return ctx;
}

function audio() {
  const ctx = speakers();
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

/** The noise and the echo every sound is made from. */
function materials() {
  if (!noiseBuf) {
    const sr = SAMPLE_RATE;
    noiseBuf = new AudioBuffer({ numberOfChannels: 1, length: sr, sampleRate: sr });
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // Small, dark stereo room: decaying noise smoothed by a one-pole low-pass.
    const len = Math.floor(sr * 1.1);
    roomBuf = new AudioBuffer({ numberOfChannels: 2, length: len, sampleRate: sr });
    for (let ch = 0; ch < 2; ch++) {
      const out = roomBuf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        lp += 0.35 * (Math.random() * 2 - 1 - lp);
        out[i] = lp * Math.exp(-t * 6.5) * (t < 0.008 ? t / 0.008 : 1);
      }
    }
  }
}

/** The work behind the first sound, in small steps for quiet moments. Done inside a click, it was felt as a hitch. */
export function prepareSounds(): (() => unknown)[] {
  if (!prefs().on) return [];
  return [materials, render, speakers];
}

type V = { c: BaseAudioContext; out: AudioNode };

/** Additive voice: partial ratios/amps; higher partials die faster, like a real struck bar. */
function partials(v: V, f: number, at: number, dur: number, gain: number, ratios: number[], amps: number[], spread = 1.4, glide?: number) {
  ratios.forEach((r, i) => {
    const o = v.c.createOscillator();
    const g = v.c.createGain();
    o.frequency.setValueAtTime(f * r, at);
    if (glide) o.frequency.exponentialRampToValueAtTime(glide * r, at + Math.min(0.06, dur));
    const decay = dur / (1 + i * spread);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(gain * amps[i], at + 0.0025);
    g.gain.setTargetAtTime(0, at + 0.0025, decay / 4);
    o.connect(g).connect(v.out);
    o.start(at);
    o.stop(at + dur * 1.2 + 0.05);
  });
}

/** Warm wooden mallet (marimba-ish). */
const mallet = (v: V, f: number, at: number, dur = 0.35, gain = 1) => {
  partials(v, f, at, dur, gain, [1, 3.99, 9.9], [1, 0.16, 0.035], 2.2);
  noise(v, at, 0.006, gain * 0.12, 2400, 0.7, "lowpass");
};

/** Soft glass / kalimba bell with a little shimmer. */
const glass = (v: V, f: number, at: number, dur = 0.9, gain = 1) => {
  partials(v, f, at, dur, gain, [1, 2.0, 2.76, 5.4], [1, 0.22, 0.12, 0.04], 1.1);
  partials(v, f * 1.003, at, dur * 0.8, gain * 0.25, [1], [1]);
};

function noise(v: V, at: number, dur: number, gain: number, freq: number, q = 1, type: BiquadFilterType = "bandpass", sweepTo?: number, attack = 0.002) {
  const s = v.c.createBufferSource();
  s.buffer = noiseBuf;
  const f = v.c.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(freq, at);
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, at + dur);
  f.Q.value = q;
  const g = v.c.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(gain, at + attack);
  g.gain.setTargetAtTime(0, at + attack, Math.max(0.002, (dur - attack) / 4));
  s.connect(f).connect(g).connect(v.out);
  s.start(at, Math.random() * 0.5);
  s.stop(at + dur * 1.5 + 0.05);
}

/** Tactile trackpad-like tap: tiny filtered click on a soft low thump. */
function tap(v: V, at: number, gain = 1, freq = 2200) {
  noise(v, at, 0.009, gain * 0.5, freq, 0.9);
  partials(v, 170, at, 0.035, gain * 0.55, [1], [1], 0, 95);
}

type Recipe = { len: number; level: number; wet: number; run: (v: V, t: number) => void };

// Notes (D major pentatonic, warm register).
const D4 = 293.66, A4 = 440, B4 = 493.88, D5 = 587.33, E5 = 659.25, Fs5 = 739.99, A5 = 880, B5 = 987.77, D6 = 1174.66;

const recipes: Record<SoundName, Recipe> = {
  // Task done: a soft tap and a bright little two-note lift.
  tick: { len: 0.6, level: 0.5, wet: 0.16, run: (v, t) => { tap(v, t, 0.7); glass(v, E5, t + 0.012, 0.45, 0.7); glass(v, B5, t + 0.07, 0.6, 0.55); } },
  untick: { len: 0.35, level: 0.3, wet: 0.08, run: (v, t) => { tap(v, t, 0.7, 1700); mallet(v, B4, t + 0.008, 0.22, 0.6); } },
  // Page switch: barely-there tactile tock.
  nav: { len: 0.12, level: 0.16, wet: 0.04, run: (v, t) => tap(v, t, 1, 1500) },
  click: { len: 0.08, level: 0.2, wet: 0.02, run: (v, t) => tap(v, t, 1, 2600) },
  toggle: { len: 0.25, level: 0.26, wet: 0.06, run: (v, t) => { tap(v, t, 0.8, 2000); mallet(v, A5, t + 0.006, 0.14, 0.45); } },
  // Timer start: rising pair with a soft bell on top.
  start: { len: 1.1, level: 0.45, wet: 0.24, run: (v, t) => { mallet(v, D5, t, 0.35, 0.8); mallet(v, A5, t + 0.09, 0.4, 0.75); glass(v, D6, t + 0.18, 0.8, 0.35); } },
  pause: { len: 0.6, level: 0.36, wet: 0.16, run: (v, t) => { mallet(v, A4, t, 0.3, 0.8); mallet(v, D4, t + 0.1, 0.4, 0.7); } },
  // Focus session complete: open glass arpeggio that rings out.
  complete: {
    len: 2.4,
    level: 0.6,
    wet: 0.32,
    run: (v, t) => {
      [D5, Fs5, A5, D6].forEach((f, i) => glass(v, f, t + i * 0.11, 1.6, 0.6));
      glass(v, A5 * 2, t + 0.46, 1.4, 0.12);
    },
  },
  // Soft bubble.
  pop: { len: 0.2, level: 0.3, wet: 0.08, run: (v, t) => { partials(v, 420, t, 0.09, 1, [1, 2], [1, 0.12], 1, 820); noise(v, t, 0.008, 0.08, 3000, 0.8); } },
  grade: { len: 0.6, level: 0.4, wet: 0.16, run: (v, t) => { mallet(v, A5, t, 0.25, 0.7); glass(v, D6, t + 0.06, 0.45, 0.45); } },
  // Airy swell.
  whoosh: { len: 0.55, level: 0.22, wet: 0.2, run: (v, t) => noise(v, t, 0.38, 1, 380, 0.6, "lowpass", 2600, 0.16) },
  // Gentle "not quite": two low wooden notes falling, never a buzzer.
  error: { len: 0.5, level: 0.34, wet: 0.1, run: (v, t) => { mallet(v, 311.13, t, 0.22, 0.8); mallet(v, D4, t + 0.09, 0.3, 0.8); } },
  // Flip-clock leaf: crisp paper flap.
  flip: { len: 0.12, level: 0.14, wet: 0.03, run: (v, t) => { noise(v, t, 0.02, 0.8, 3800, 0.7, "highpass"); noise(v, t + 0.016, 0.018, 0.5, 1600, 1.2); } },
};

/** Room for a sound's echo to end, and silence before the next one so none leaks into another. */
const TAIL = 0.6;
const APART = 1.2;
/** The engine works in steps of 128 samples; a sound that starts between two of them comes out slightly different. */
const STEP = 128 / SAMPLE_RATE;
let made: Promise<void> | null = null;

/** Makes every sound in one pass through one room, then cuts them apart. A room for each held about 10 MB. */
function render() {
  return (made ??= (async () => {
    materials();
    const sr = SAMPLE_RATE;
    const names = Object.keys(recipes) as SoundName[];
    const at = new Map<SoundName, number>();
    let end = 0;
    for (const name of names) {
      at.set(name, end);
      end += Math.ceil((recipes[name].len + TAIL + APART) / STEP) * STEP;
    }
    const off = new OfflineAudioContext(2, Math.ceil(sr * end), sr);
    const conv = off.createConvolver();
    conv.buffer = roomBuf;
    conv.connect(off.destination);
    for (const name of names) {
      const r = recipes[name];
      const bus = off.createGain();
      const shelf = off.createBiquadFilter();
      shelf.type = "highshelf";
      shelf.frequency.value = 5200;
      shelf.gain.value = -5;
      const hp = off.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 70;
      bus.connect(hp).connect(shelf).connect(off.destination);
      const wet = off.createGain();
      wet.gain.value = r.wet;
      shelf.connect(wet).connect(conv);
      r.run({ c: off, out: bus }, at.get(name)! + 0.003);
    }
    const all = await off.startRendering();
    for (const name of names) {
      const r = recipes[name];
      const buf = new AudioBuffer({ numberOfChannels: 2, length: Math.ceil(sr * (r.len + TAIL)), sampleRate: sr });
      const from = Math.round(at.get(name)! * sr);
      const parts = [0, 1].map((ch) => all.getChannelData(ch).subarray(from, from + buf.length));
      let peak = 0;
      for (const d of parts) for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
      const k = peak > 0 ? r.level / peak : 1;
      parts.forEach((d, ch) => {
        const to = buf.getChannelData(ch);
        for (let i = 0; i < d.length; i++) to[i] = d[i] * k;
      });
      buffers.set(name, buf);
    }
  })());
}

let last: Partial<Record<SoundName, number>> = {};

function start(c: AudioContext, name: SoundName, buf: AudioBuffer) {
  const s = c.createBufferSource();
  s.buffer = buf;
  // A hair of pitch variation keeps repeated taps from sounding machine-gunned.
  if (name === "click" || name === "nav" || name === "flip" || name === "pop") s.playbackRate.value = 0.97 + Math.random() * 0.06;
  s.connect(master!);
  s.start();
}

export function play(name: SoundName) {
  const p = prefs();
  if (!p.on) return;
  try {
    const c = audio();
    const now = c.currentTime;
    if ((last[name] ?? 0) > now - 0.04) return; // de-bounce bursts
    last = { ...last, [name]: now };
    const buf = buffers.get(name);
    if (buf) return start(c, name, buf);
    // Only in the first moments after opening. A sound that comes late is worse than none.
    void render()
      .then(() => c.currentTime - now < 0.15 && start(c, name, buffers.get(name)!))
      .catch(() => {});
  } catch {
    /* audio is best-effort */
  }
}
