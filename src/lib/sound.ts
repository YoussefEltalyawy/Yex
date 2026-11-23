/**
 * Tiny synthesized UI sound kit (WebAudio, no assets). Each sound is a few
 * milliseconds of shaped oscillators / filtered noise — tactile, quiet, warm.
 */
type SoundName = "tick" | "untick" | "nav" | "click" | "toggle" | "start" | "pause" | "complete" | "pop" | "grade" | "whoosh" | "error" | "flip";

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;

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
    if (master) master.gain.value = (vol ?? prefs().vol) * 0.9;
  },
};

function audio() {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = prefs().vol * 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    master.connect(comp).connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

function tone(freq: number, at: number, dur: number, gain: number, type: OscillatorType = "sine", glide?: number) {
  const c = audio();
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  if (glide) o.frequency.exponentialRampToValueAtTime(glide, at + dur);
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(gain, at + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(master!);
  o.start(at);
  o.stop(at + dur + 0.02);
}

function noise(at: number, dur: number, gain: number, freq: number, q = 1, type: BiquadFilterType = "bandpass", sweepTo?: number) {
  const c = audio();
  const s = c.createBufferSource();
  s.buffer = noiseBuf;
  const f = c.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(freq, at);
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, at + dur);
  f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(gain, at + Math.min(0.01, dur / 3));
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  s.connect(f).connect(g).connect(master!);
  s.start(at);
  s.stop(at + dur + 0.02);
}

const recipes: Record<SoundName, (t: number) => void> = {
  // Satisfying "done": a soft mechanical click followed by a bright two-note bloom.
  tick: (t) => {
    noise(t, 0.025, 0.25, 3200, 3);
    tone(1046.5, t + 0.012, 0.18, 0.16, "triangle");
    tone(1568, t + 0.06, 0.32, 0.12, "sine");
    tone(2093, t + 0.06, 0.22, 0.03, "sine");
  },
  untick: (t) => {
    noise(t, 0.02, 0.18, 1800, 2);
    tone(523, t + 0.01, 0.12, 0.08, "triangle", 392);
  },
  // Page switch: a short airy whoosh with a soft landing tap.
  nav: (t) => {
    noise(t, 0.12, 0.08, 900, 0.8, "bandpass", 3800);
    tone(880, t + 0.05, 0.05, 0.035, "sine");
  },
  whoosh: (t) => noise(t, 0.28, 0.12, 400, 0.7, "bandpass", 5200),
  click: (t) => {
    noise(t, 0.014, 0.22, 4200, 4);
    tone(1900, t, 0.03, 0.04, "square");
  },
  toggle: (t) => {
    noise(t, 0.02, 0.2, 2600, 3);
    tone(740, t + 0.005, 0.06, 0.06, "triangle");
  },
  // Timer start: a little wind-up ratchet then a bell.
  start: (t) => {
    for (let i = 0; i < 4; i++) noise(t + i * 0.035, 0.012, 0.22, 3000 + i * 400, 5);
    tone(659.25, t + 0.16, 0.4, 0.1, "sine");
    tone(987.77, t + 0.2, 0.5, 0.07, "sine");
  },
  pause: (t) => {
    noise(t, 0.04, 0.2, 900, 1.2);
    tone(330, t, 0.16, 0.08, "triangle", 247);
  },
  complete: (t) => {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, t + i * 0.09, 0.9, 0.09, "sine"));
    tone(2093, t + 0.36, 1.2, 0.025, "sine");
  },
  pop: (t) => {
    tone(600, t, 0.09, 0.12, "sine", 1100);
    noise(t, 0.02, 0.12, 2500, 2);
  },
  grade: (t) => {
    tone(784, t, 0.12, 0.08, "triangle");
    tone(1175, t + 0.05, 0.2, 0.06, "sine");
  },
  error: (t) => {
    tone(220, t, 0.14, 0.1, "square", 180);
  },
  // Flip-clock leaf: crisp paper flap.
  flip: (t) => {
    noise(t, 0.03, 0.14, 2200, 1.5, "highpass");
    noise(t + 0.018, 0.02, 0.08, 1200, 2);
  },
};

let last: Partial<Record<SoundName, number>> = {};

export function play(name: SoundName) {
  const p = prefs();
  if (!p.on) return;
  try {
    const c = audio();
    const now = c.currentTime;
    if ((last[name] ?? 0) > now - 0.04) return; // de-bounce bursts
    last = { ...last, [name]: now };
    recipes[name](now + 0.005);
  } catch {
    /* audio is best-effort */
  }
}
