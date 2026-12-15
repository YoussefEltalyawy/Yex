#!/usr/bin/env python3
"""Synthesizes the short UI sounds in YEX/Sounds (mono 44.1 kHz 16-bit WAV)."""
import math, os, random, struct, wave
RATE = 44100
OUT = os.path.join(os.path.dirname(__file__), "..", "YEX", "Sounds")

def tone(freq, dur, vol=0.5, attack=0.004, decay=None, harmonics=((1, 1.0),), glide=0.0):
    n = int(RATE * dur); decay = decay or dur
    out = []
    phase = 0.0
    for i in range(n):
        t = i / RATE
        f = freq * (1 + glide * t / dur)
        phase += 2 * math.pi * f / RATE
        env = min(1, t / attack) * math.exp(-t / (decay / 4))
        out.append(vol * env * sum(a * math.sin(phase * h) for h, a in harmonics))
    return out

def mix(*parts):
    n = max(off + len(p) for off, p in parts)
    out = [0.0] * n
    for off, p in parts:
        for i, v in enumerate(p): out[off + i] += v
    return out

def at(sec): return int(RATE * sec)

def save(name, samples, gain=0.9):
    peak = max(1e-6, max(abs(s) for s in samples))
    with wave.open(os.path.join(OUT, name + ".wav"), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(RATE)
        w.writeframes(b"".join(struct.pack("<h", int(32767 * gain * s / peak)) for s in samples))

bell = ((1, 1.0), (2, 0.35), (3, 0.12))
random.seed(7)
save("tick", tone(1760, 0.09, harmonics=((1, 1), (2.7, 0.25)), decay=0.07), 0.55)
save("pop", tone(520, 0.11, harmonics=((1, 1), (2, 0.2)), glide=0.9, decay=0.09), 0.5)
save("correct", mix((0, tone(880, 0.35, harmonics=bell)), (at(0.08), tone(1318.5, 0.45, harmonics=bell))), 0.6)
save("wrong", mix((0, tone(196, 0.28, harmonics=((1, 1), (2, 0.3)), glide=-0.15)), (at(0.05), tone(185, 0.3, harmonics=((1, 1),), glide=-0.2))), 0.6)
noise = [random.uniform(-1, 1) * math.sin(math.pi * i / at(0.16)) ** 2 for i in range(at(0.16))]
smooth, prev = [], 0.0
for v in noise: prev = prev * 0.82 + v * 0.18; smooth.append(prev)
save("swish", smooth, 0.4)
save("success", mix(*[(at(0.09 * i), tone(f, 0.5, harmonics=bell)) for i, f in enumerate([523.25, 659.25, 783.99, 1046.5])]), 0.6)
save("chime", mix((0, tone(1046.5, 0.5, harmonics=bell)), (at(0.06), tone(1568, 0.5, harmonics=bell, vol=0.35))), 0.5)
