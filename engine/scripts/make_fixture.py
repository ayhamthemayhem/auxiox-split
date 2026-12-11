"""Generate fixtures/synth-10s: a self-made 10 s clip plus its true stems (no third-party audio).

    uv run python scripts/make_fixture.py

Deterministic (fixed seed), 44.1 kHz stereo FLAC: mix.flac and vocals/drums/bass/other.flac,
where mix = vocals + drums + bass + other exactly (before 24-bit quantisation).
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import soundfile as sf

SR = 44100
SECONDS = 10.0
BPM = 112
OUT = Path(__file__).resolve().parents[2] / "fixtures" / "synth-10s"

rng = np.random.default_rng(20261209)
n = int(SR * SECONDS)
t = np.arange(n) / SR
beat = 60 / BPM


def env(length: int, attack: float, decay: float) -> np.ndarray:
    a = max(1, int(attack * SR))
    e = np.exp(-np.arange(length) / (decay * SR))
    e[:a] *= np.linspace(0, 1, a)
    return e


def place(buf: np.ndarray, start: float, sig: np.ndarray) -> None:
    i = int(start * SR)
    j = min(n, i + len(sig))
    if i < n:
        buf[i:j] += sig[: j - i]


def midi(m: float) -> float:
    return 440.0 * 2 ** ((m - 69) / 12)


# Drums: kick on 1 and 3, snare on 2 and 4, closed hats on eighths.
drums = np.zeros(n)
for k in range(int(SECONDS / beat) + 1):
    at = k * beat
    if k % 2 == 0:
        L = int(0.35 * SR)
        tt = np.arange(L) / SR
        f = 50 + 90 * np.exp(-tt * 30)
        place(drums, at, 0.9 * np.sin(2 * np.pi * np.cumsum(f) / SR) * env(L, 0.002, 0.12))
    else:
        L = int(0.25 * SR)
        noise = rng.standard_normal(L)
        tone = np.sin(2 * np.pi * 185 * np.arange(L) / SR)
        place(drums, at, (0.35 * noise + 0.3 * tone) * env(L, 0.001, 0.07))
    for half in (0.0, 0.5):
        L = int(0.06 * SR)
        hat = np.diff(rng.standard_normal(L + 1))  # crude high-pass
        place(drums, at + half * beat, 0.12 * hat * env(L, 0.0005, 0.015))

# Bass: root notes, one per bar, plucked saw (band-limited by a few harmonics).
bass = np.zeros(n)
roots = [40, 40, 43, 38, 40, 45]
bar = 4 * beat
for b, root in enumerate(roots):
    for q in range(4):
        start = b * bar + q * beat
        L = int(beat * 0.95 * SR)
        tt = np.arange(L) / SR
        f = midi(root)
        sig = sum(np.sin(2 * np.pi * f * h * tt) / h for h in range(1, 7))
        place(bass, start, 0.32 * sig * env(L, 0.004, 0.35))

# Other: soft electric-piano chords (additive, bell-ish decay).
other = np.zeros(n)
chords = [[52, 56, 59], [52, 56, 59], [55, 59, 62], [50, 54, 57], [52, 56, 59], [57, 60, 64]]
for b, chord in enumerate(chords):
    for hit in (0.0, 2.0):
        start = b * bar + hit * beat
        L = int(2 * beat * SR)
        tt = np.arange(L) / SR
        sig = np.zeros(L)
        for m in chord:
            f = midi(m)
            sig += np.sin(2 * np.pi * f * tt) + 0.3 * np.sin(2 * np.pi * 2 * f * tt) * np.exp(-tt * 6)
        place(other, start, 0.07 * sig * env(L, 0.01, 0.9))

# Vocals: a sung "ah" melody — glottal pulse train through three vowel formants, with vibrato.
vocals = np.zeros(n)
melody = [
    (64, 1.0),
    (66, 1.0),
    (68, 2.0),
    (66, 1.0),
    (64, 1.0),
    (61, 2.0),
    (64, 2.0),
    (68, 1.0),
    (69, 1.0),
    (71, 2.0),
    (68, 2.0),
    (66, 2.0),
]
cursor = 2 * beat
formants = [(700, 110, 1.0), (1220, 120, 0.5), (2600, 160, 0.25)]
for note, beats in melody:
    L = int(beats * beat * 0.92 * SR)
    tt = np.arange(L) / SR
    f0 = midi(note) * (1 + 0.012 * np.sin(2 * np.pi * 5.5 * tt) * np.clip(tt * 3, 0, 1))
    phase = np.cumsum(f0) / SR
    pulse = np.zeros(L)
    for h in range(1, 40):
        fh = h * f0
        gain = sum(a / (1 + ((fh - fc) / bw) ** 2) for fc, bw, a in formants)
        pulse += gain * np.sin(2 * np.pi * h * phase) / h**0.6
    breath = 0.02 * rng.standard_normal(L)
    place(vocals, cursor, 0.18 * (pulse + breath) * env(L, 0.04, 1.2))
    cursor += beats * beat
    if cursor > SECONDS - 0.5:
        break


def stereo(x: np.ndarray, pan: float, width: float = 0.0) -> np.ndarray:
    left = x * np.cos((pan + 1) * np.pi / 4)
    right = x * np.sin((pan + 1) * np.pi / 4)
    if width:
        d = int(width * SR)
        right = np.concatenate([np.zeros(d), right[:-d]])
    return np.stack([left, right], axis=1)


stems = {
    "vocals": stereo(vocals, 0.0),
    "drums": stereo(drums, 0.1),
    "bass": stereo(bass, 0.0),
    "other": stereo(other, -0.3, width=0.012),
}
mix = sum(stems.values())
peak = np.max(np.abs(mix))
scale = 0.89 / peak
OUT.mkdir(parents=True, exist_ok=True)
for name, x in {**stems, "mix": mix}.items():
    sf.write(OUT / f"{name}.flac", (x * scale).astype(np.float32), SR, subtype="PCM_24")
print(f"wrote {OUT} (peak {peak * scale:.2f})")
