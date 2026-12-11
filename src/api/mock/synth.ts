/**
 * Synthesised demo stems for the mock engine, so the Results mixer has real
 * audio to audition before the Python engine exists. Every sound is generated
 * here; nothing is sampled from real recordings. One seeded 8-bar loop per track.
 */

import type { StemName } from '../types';

export interface DemoAudio {
  sampleRate: number;
  duration: number;
  bpm: number;
  stems: Partial<Record<StemName, Float32Array>>;
  mix: Float32Array;
}

const SR = 44100;
const TABLE_SIZE = 4096;
const SINE = new Float32Array(TABLE_SIZE + 1);
for (let i = 0; i <= TABLE_SIZE; i++) SINE[i] = Math.sin((i / TABLE_SIZE) * Math.PI * 2);

/** Fast sine from a phase measured in cycles. */
function sin(cycles: number): number {
  const x = (cycles - Math.floor(cycles)) * TABLE_SIZE;
  const i = x | 0;
  return SINE[i] + (SINE[i + 1] - SINE[i]) * (x - i);
}

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 4294967296) * 2 - 1;
  };
}

const midiHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

// Minor-key loop: i – VI – III – VII, two bars each.
const CHORDS = [
  [0, 3, 7],
  [-4, 0, 3],
  [3, 7, 10],
  [-2, 2, 5],
];

// Melody as [beat offset within 8 bars, length in beats, scale degree semitones, vowel].
type Vowel = 'a' | 'o' | 'e' | 'u';
const MELODY: [number, number, number, Vowel][] = [
  [0.5, 1, 7, 'o'], [1.5, 0.5, 10, 'a'], [2, 1.5, 12, 'a'], [3.5, 0.5, 10, 'e'],
  [4, 2.5, 7, 'o'],
  [8.5, 0.5, 3, 'u'], [9, 1, 5, 'a'], [10, 1, 7, 'e'], [11, 0.5, 8, 'a'], [11.5, 0.5, 7, 'o'],
  [12, 3, 3, 'a'],
  [16.5, 1, 10, 'o'], [17.5, 0.5, 12, 'a'], [18, 1.5, 14, 'e'], [19.5, 0.5, 12, 'a'],
  [20, 2.5, 10, 'o'],
  [24.5, 0.5, 7, 'u'], [25, 1, 8, 'a'], [26, 1, 7, 'e'], [27, 1, 5, 'o'],
  [28, 3.5, 7, 'a'],
];

const FORMANTS: Record<Vowel, [number, number][]> = {
  a: [[800, 90], [1150, 110], [2900, 160]],
  o: [[450, 70], [800, 90], [2830, 150]],
  e: [[400, 60], [2000, 140], [2800, 160]],
  u: [[325, 60], [700, 80], [2530, 140]],
};

function formantGain(freq: number, vowel: Vowel) {
  let g = 0;
  for (const [f, bw] of FORMANTS[vowel]) {
    const d = (freq - f) / bw;
    g += 1 / (1 + d * d);
  }
  return g;
}

function onePole(buf: Float32Array, cutoff: number) {
  const a = Math.exp((-2 * Math.PI * cutoff) / SR);
  let y = 0;
  for (let i = 0; i < buf.length; i++) {
    y = (1 - a) * buf[i] + a * y;
    buf[i] = y;
  }
}

function normalise(buf: Float32Array, peak: number) {
  let max = 0;
  for (let i = 0; i < buf.length; i++) max = Math.max(max, Math.abs(buf[i]));
  if (max > 0) {
    const g = peak / max;
    for (let i = 0; i < buf.length; i++) buf[i] *= g;
  }
}

export function renderDemo(seed: number, stems: StemName[]): DemoAudio {
  const rand = rng(seed);
  const bpm = 100 + (seed % 25);
  const root = 45 + (seed % 7); // A2..D#3
  const beat = 60 / bpm;
  const bars = 8;
  const duration = bars * 4 * beat;
  const n = Math.ceil(duration * SR);
  const at = (beats: number) => Math.round(beats * beat * SR);
  const chordAt = (beats: number) => CHORDS[Math.floor(beats / 8) % 4];

  // ── drums ───────────────────────────────────────────────────────────────
  const drums = new Float32Array(n);
  const hit = (start: number, len: number, fn: (t: number, i: number) => number) => {
    const s = at(start);
    const end = Math.min(n, s + Math.round(len * SR));
    for (let i = s; i < end; i++) drums[i] += fn((i - s) / SR, i);
  };
  for (let b = 0; b < bars * 4; b++) {
    const inBar = b % 4;
    if (inBar === 0 || inBar === 2) {
      let ph = 0;
      hit(b, 0.45, (t) => {
        ph += (48 + 110 * Math.exp(-t * 32)) / SR;
        return sin(ph) * Math.exp(-t * 6.5) * 0.95 + (t < 0.004 ? rand() * 0.3 : 0);
      });
    }
    if (inBar === 2 && b % 8 === 6) {
      let ph = 0;
      hit(b + 1.5, 0.35, (t) => {
        ph += (50 + 90 * Math.exp(-t * 30)) / SR;
        return sin(ph) * Math.exp(-t * 8) * 0.7;
      });
    }
    if (inBar === 1 || inBar === 3) {
      let prev = 0;
      let ph = 0;
      hit(b, 0.3, (t) => {
        const w = rand();
        const hp = w - prev;
        prev = w;
        ph += 190 / SR;
        return hp * Math.exp(-t * 16) * 0.45 + sin(ph) * Math.exp(-t * 28) * 0.4;
      });
    }
    for (const off of [0, 0.5]) {
      const open = inBar === 3 && off === 0.5 && b % 8 === 7;
      let prev = 0;
      hit(b + off, open ? 0.3 : 0.06, (t) => {
        const w = rand();
        const hp = w - prev;
        prev = w;
        return hp * Math.exp(-t * (open ? 9 : 70)) * (off ? 0.2 : 0.13);
      });
    }
  }

  // ── bass ────────────────────────────────────────────────────────────────
  const bass = new Float32Array(n);
  const bassPattern = [0, 0, 12, 0, 0, 7, 0, 12];
  for (let e = 0; e < bars * 8; e++) {
    const beats = e / 2;
    const chord = chordAt(beats);
    const note = root + chord[0] + bassPattern[e % 8] - 12 * Number(chord[0] > 2);
    const f = midiHz(note);
    const s = at(beats);
    const len = Math.round(beat * 0.5 * SR * 0.86);
    let ph = 0;
    for (let i = 0; i < len && s + i < n; i++) {
      const t = i / SR;
      ph += f / SR;
      const saw = 2 * (ph - Math.floor(ph)) - 1;
      const env = Math.min(1, t / 0.004) * (0.55 + 0.45 * Math.exp(-t * 9)) * (i > len - 200 ? (len - i) / 200 : 1);
      bass[s + i] += (saw * 0.6 + sin(ph) * 0.8) * env;
    }
  }
  onePole(bass, 520);
  onePole(bass, 900);

  // ── guitar (Karplus-Strong plucks) ──────────────────────────────────────
  const guitar = new Float32Array(n);
  const arp = [0, 1, 2, 1, 0, 2, 1, 2];
  for (let e = 0; e < bars * 8; e++) {
    if (e % 8 === 0 || e % 8 === 5) continue;
    const beats = e / 2;
    const chord = chordAt(beats);
    const note = root + 24 + chord[arp[e % 8]];
    const period = Math.max(2, Math.round(SR / midiHz(note)));
    const line = new Float32Array(period);
    for (let i = 0; i < period; i++) line[i] = rand() * 0.8;
    const s = at(beats);
    const len = Math.round(SR * 1.1);
    let idx = 0;
    for (let i = 0; i < len && s + i < n; i++) {
      const next = (idx + 1) % period;
      const out = line[idx];
      line[idx] = 0.4985 * (line[idx] + line[next]);
      idx = next;
      guitar[s + i] += out * (e % 2 ? 0.75 : 1);
    }
  }
  onePole(guitar, 3800);

  // ── piano (additive, inharmonic partials) ───────────────────────────────
  const piano = new Float32Array(n);
  const stabs = [0, 2.5, 8, 10.5, 16, 18.5, 24, 26.5];
  for (const st of stabs) {
    const chord = chordAt(st);
    for (const iv of chord) {
      const f = midiHz(root + 12 + iv + (iv < 0 ? 12 : 0));
      const s = at(st);
      const len = Math.round(SR * 2.2);
      const partials = [1, 0.45, 0.22, 0.12, 0.06];
      for (let i = 0; i < len && s + i < n; i++) {
        const t = i / SR;
        let v = 0;
        for (let k = 0; k < partials.length; k++) {
          const kk = k + 1;
          v += sin(f * kk * Math.sqrt(1 + 0.0004 * kk * kk) * t) * partials[k] * Math.exp(-t * (1.6 + k * 1.4));
        }
        piano[s + i] += v * Math.min(1, t / 0.003) * 0.35;
      }
    }
  }

  // ── vocals (formant-shaped additive voice with vibrato) ─────────────────
  const vocals = new Float32Array(n);
  for (const [startBeat, lenBeats, degree, vowel] of MELODY) {
    const f0 = midiHz(root + 24 + degree);
    const s = at(startBeat);
    const len = Math.round(lenBeats * beat * SR);
    const harmonics = Math.min(18, Math.floor(4200 / f0));
    const amps = new Float32Array(harmonics);
    for (let k = 1; k <= harmonics; k++) amps[k - 1] = (formantGain(f0 * k, vowel) * 0.9 + 0.08) / Math.sqrt(k);
    const phases = new Float64Array(harmonics);
    let prev = 0;
    for (let i = 0; i < len + 4000 && s + i < n; i++) {
      const t = i / SR;
      const vib = 1 + 0.012 * Math.min(1, t / 0.25) * sin(5.4 * t);
      const glide = i < 1600 ? 1 - 0.03 * (1 - i / 1600) : 1;
      const f = f0 * vib * glide;
      let v = 0;
      for (let k = 0; k < harmonics; k++) {
        phases[k] += ((k + 1) * f) / SR;
        v += sin(phases[k]) * amps[k];
      }
      const w = rand();
      const breath = (w - prev) * 0.04;
      prev = w;
      const attack = Math.min(1, t / 0.05);
      const release = i > len ? Math.exp(-((i - len) / SR) * 24) : 1;
      vocals[s + i] += (v * 0.22 + breath) * attack * release;
    }
  }

  // ── other (pad) ─────────────────────────────────────────────────────────
  const other = new Float32Array(n);
  for (let c = 0; c < 4; c++) {
    const chord = CHORDS[c];
    for (let rep = 0; rep < bars / 8; rep++) {
      const startBeat = c * 8 + rep * 32;
      const s = at(startBeat);
      const len = Math.round(8 * beat * SR);
      for (const iv of chord) {
        const f = midiHz(root + 24 + iv);
        for (const detune of [-0.004, 0.005]) {
          for (let i = 0; i < len && s + i < n; i++) {
            const t = i / SR;
            const env = Math.min(1, t / 0.7) * Math.min(1, (len - i) / (SR * 0.5));
            const ph = f * (1 + detune) * t;
            other[s + i] += (sin(ph) + sin(ph * 2) * 0.4 + sin(ph * 3) * 0.18) * env * 0.07;
          }
        }
      }
    }
  }
  onePole(other, 2400);

  const all: Record<Exclude<StemName, 'instrumental'>, Float32Array> = { vocals, drums, bass, guitar, piano, other };
  const level: Record<string, number> = { vocals: 0.82, drums: 0.9, bass: 0.72, guitar: 0.52, piano: 0.55, other: 0.48 };
  for (const [name, buf] of Object.entries(all)) normalise(buf, level[name]);

  const mix = new Float32Array(n);
  for (const buf of Object.values(all)) for (let i = 0; i < n; i++) mix[i] += buf[i] * 0.55;
  for (let i = 0; i < n; i++) mix[i] = Math.tanh(mix[i] * 1.1) * 0.9;

  const out: Partial<Record<StemName, Float32Array>> = {};
  for (const stem of stems) {
    if (stem === 'instrumental') {
      const inst = new Float32Array(n);
      for (const [name, buf] of Object.entries(all)) if (name !== 'vocals') for (let i = 0; i < n; i++) inst[i] += buf[i] * 0.55;
      normalise(inst, 0.85);
      out.instrumental = inst;
    } else if (stem === 'other' && !stems.includes('guitar')) {
      // 4-stem presets fold guitar and piano into "other".
      const folded = new Float32Array(n);
      for (let i = 0; i < n; i++) folded[i] = other[i] + guitar[i] * 0.8 + piano[i] * 0.8;
      normalise(folded, 0.7);
      out.other = folded;
    } else {
      out[stem] = all[stem];
    }
  }
  return { sampleRate: SR, duration, bpm, stems: out, mix };
}

/** 24-bit mono PCM WAV, for dragging a demo stem out of the browser. */
export function encodeWav24(samples: Float32Array, sampleRate: number): Blob {
  const bytes = samples.length * 3;
  const buf = new ArrayBuffer(44 + bytes);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + bytes, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 3, true);
  v.setUint16(32, 3, true);
  v.setUint16(34, 24, true);
  str(36, 'data');
  v.setUint32(40, bytes, true);
  let o = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    const x = Math.round(s * 8388607);
    v.setUint8(o++, x & 0xff);
    v.setUint8(o++, (x >> 8) & 0xff);
    v.setUint8(o++, (x >> 16) & 0xff);
  }
  return new Blob([buf], { type: 'audio/wav' });
}
