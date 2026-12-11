import type { StemName } from '@/api/types';

/**
 * Sample-locked stem playback. Every stem plays from its own buffer source,
 * all started at the same AudioContext time, so solo/mute and A/B against the
 * original never drift. wavesurfer.js only draws; this owns the sound.
 */

export interface LaneState {
  volume: number;
  muted: boolean;
  soloed: boolean;
}

export type Source = 'stems' | 'original';

const RAMP = 0.012;

export class Mixer {
  private ctx = new AudioContext({ latencyHint: 'interactive' });
  private master = this.ctx.createGain();
  private stemGains = new Map<StemName, GainNode>();
  private buffers = new Map<StemName, AudioBuffer>();
  private original: AudioBuffer | null = null;
  private originalGain = this.ctx.createGain();
  private sources: AudioBufferSourceNode[] = [];
  private lanes = new Map<StemName, LaneState>();
  private source: Source = 'stems';
  private startedAt = 0;
  private offset = 0;
  private _playing = false;
  loop = true;
  duration = 0;
  onEnded: (() => void) | null = null;

  constructor() {
    this.master.connect(this.ctx.destination);
    this.originalGain.connect(this.master);
    this.originalGain.gain.value = 0;
  }

  load(stems: Partial<Record<StemName, Float32Array>>, mix: Float32Array | null, sampleRate: number) {
    const toBuffer = (data: Float32Array) => {
      const buf = this.ctx.createBuffer(1, data.length, sampleRate);
      buf.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
      return buf;
    };
    for (const [stem, data] of Object.entries(stems) as [StemName, Float32Array][]) {
      this.buffers.set(stem, toBuffer(data));
      const g = this.ctx.createGain();
      g.connect(this.master);
      this.stemGains.set(stem, g);
      this.lanes.set(stem, { volume: 1, muted: false, soloed: false });
    }
    this.original = mix ? toBuffer(mix) : null;
    this.duration = Math.max(...[...this.buffers.values()].map((b) => b.duration));
    this.applyGains(true);
  }

  /** Decoded buffers from real files (Tauri). */
  loadBuffers(stems: Map<StemName, AudioBuffer>, original: AudioBuffer | null) {
    for (const [stem, buf] of stems) {
      this.buffers.set(stem, buf);
      const g = this.ctx.createGain();
      g.connect(this.master);
      this.stemGains.set(stem, g);
      this.lanes.set(stem, { volume: 1, muted: false, soloed: false });
    }
    this.original = original;
    this.duration = Math.max(...[...stems.values()].map((b) => b.duration));
    this.applyGains(true);
  }

  get context() {
    return this.ctx;
  }

  get playing() {
    return this._playing;
  }

  get hasOriginal() {
    return this.original !== null;
  }

  currentTime(): number {
    if (!this._playing) return this.offset;
    const t = this.offset + (this.ctx.currentTime - this.startedAt);
    return this.loop ? t % this.duration : Math.min(t, this.duration);
  }

  private stopSources() {
    for (const s of this.sources) {
      s.onended = null;
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
      s.disconnect();
    }
    this.sources = [];
  }

  async play() {
    if (this._playing || !this.duration) return;
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    if (this.offset >= this.duration - 0.01) this.offset = 0;
    const when = this.ctx.currentTime + 0.03;
    const start = (buffer: AudioBuffer, dest: AudioNode) => {
      const s = this.ctx.createBufferSource();
      s.buffer = buffer;
      s.loop = this.loop;
      s.connect(dest);
      s.start(when, this.offset);
      this.sources.push(s);
      return s;
    };
    for (const [stem, buf] of this.buffers) start(buf, this.stemGains.get(stem)!);
    if (this.original) start(this.original, this.originalGain);
    const first = this.sources[0];
    if (first && !this.loop) {
      first.onended = () => {
        this._playing = false;
        this.offset = this.duration;
        this.stopSources();
        this.onEnded?.();
      };
    }
    this.startedAt = when;
    this._playing = true;
  }

  pause() {
    if (!this._playing) return;
    this.offset = this.currentTime();
    this._playing = false;
    this.stopSources();
  }

  async toggle() {
    if (this._playing) this.pause();
    else await this.play();
  }

  seek(time: number) {
    const wasPlaying = this._playing;
    if (wasPlaying) this.pause();
    this.offset = Math.max(0, Math.min(time, this.duration));
    if (wasPlaying) void this.play();
  }

  setLoop(loop: boolean) {
    const t = this.currentTime();
    const wasPlaying = this._playing;
    if (wasPlaying) this.pause();
    this.loop = loop;
    this.offset = t;
    if (wasPlaying) void this.play();
  }

  setLane(stem: StemName, patch: Partial<LaneState>) {
    const lane = this.lanes.get(stem);
    if (!lane) return;
    Object.assign(lane, patch);
    this.applyGains();
  }

  setSource(source: Source) {
    this.source = source;
    this.applyGains();
  }

  setMaster(volume: number) {
    this.master.gain.setTargetAtTime(volume, this.ctx.currentTime, RAMP);
  }

  private applyGains(immediate = false) {
    const anySolo = [...this.lanes.values()].some((l) => l.soloed);
    const now = this.ctx.currentTime;
    for (const [stem, lane] of this.lanes) {
      const audible = this.source === 'stems' && !lane.muted && (!anySolo || lane.soloed);
      const g = this.stemGains.get(stem)!.gain;
      const target = audible ? lane.volume : 0;
      if (immediate) g.value = target;
      else g.setTargetAtTime(target, now, RAMP);
    }
    const og = this.source === 'original' ? 1 : 0;
    if (immediate) this.originalGain.gain.value = og;
    else this.originalGain.gain.setTargetAtTime(og, now, RAMP);
  }

  dispose() {
    this.stopSources();
    void this.ctx.close();
  }
}

/** Peaks for drawing: the absolute maximum per bucket. */
export function computePeaks(data: Float32Array, buckets = 2400): Float32Array {
  const size = Math.max(1, Math.floor(data.length / buckets));
  const out = new Float32Array(Math.ceil(data.length / size));
  for (let b = 0; b < out.length; b++) {
    let max = 0;
    const end = Math.min(data.length, (b + 1) * size);
    for (let i = b * size; i < end; i++) {
      const v = Math.abs(data[i]);
      if (v > max) max = v;
    }
    out[b] = max;
  }
  return out;
}

/** Linear gain to a dB readout for the volume sliders. */
export function gainToDb(g: number): string {
  if (g <= 0.0001) return '−∞';
  const db = 20 * Math.log10(g);
  const rounded = Math.round(db * 10) / 10;
  return `${rounded > 0 ? '+' : rounded < 0 ? '−' : ''}${Math.abs(rounded).toFixed(1)}`;
}
