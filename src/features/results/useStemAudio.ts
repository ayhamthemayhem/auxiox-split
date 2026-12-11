import { useEffect, useState } from 'react';
import { isMock } from '@/api';
import { loadDemoAudio } from '@/api/mock/demoAudio';
import type { Job, StemName } from '@/api/types';
import { previewSrc } from '@/platform';
import { sortStems } from '@/lib/stems';
import { Mixer, computePeaks } from './mixer';

export interface StemAudio {
  mixer: Mixer;
  peaks: Map<StemName, Float32Array>;
  /** Raw samples per stem, kept for drag-out in the browser preview. */
  samples: Map<StemName, Float32Array>;
  sampleRate: number;
  duration: number;
  /** True when the audio is the mock engine's synthesized demo, not the track. */
  synthetic: boolean;
}

type State = { status: 'loading' } | { status: 'ready'; audio: StemAudio } | { status: 'error'; message: string };

async function decode(ctx: AudioContext, path: string): Promise<AudioBuffer> {
  const res = await fetch(await previewSrc(path));
  if (!res.ok) throw new Error(`Could not read ${path}`);
  return ctx.decodeAudioData(await res.arrayBuffer());
}

function mono(buf: AudioBuffer): Float32Array {
  const out = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const ch = buf.getChannelData(c);
    for (let i = 0; i < ch.length; i++) out[i] += ch[i] / buf.numberOfChannels;
  }
  return out;
}

/** Loads a finished job's stems into a Mixer and computes waveform peaks. */
export function useStemAudio(job: Job | undefined): State {
  const [state, setState] = useState<State>({ status: 'loading' });

  useEffect(() => {
    if (!job || job.status !== 'done') return;
    let cancelled = false;
    let mixer: Mixer | null = null;
    setState({ status: 'loading' });
    const outputs = sortStems(job.outputs);

    (async () => {
      mixer = new Mixer();
      const peaks = new Map<StemName, Float32Array>();
      const samples = new Map<StemName, Float32Array>();
      let sampleRate = 44100;

      if (isMock()) {
        const demo = await loadDemoAudio(job.track_name, outputs.map((o) => o.stem));
        if (cancelled) return;
        // Copy: the cache keeps the originals and AudioBuffers take ownership of their own copy.
        const stems: Partial<Record<StemName, Float32Array>> = {};
        for (const o of outputs) {
          const data = demo.stems[o.stem];
          if (!data) continue;
          stems[o.stem] = data;
          samples.set(o.stem, data);
          peaks.set(o.stem, computePeaks(data));
        }
        mixer.load(stems, demo.mix, demo.sampleRate);
        sampleRate = demo.sampleRate;
      } else {
        const ctx = mixer.context;
        const decoded = new Map<StemName, AudioBuffer>();
        await Promise.all(
          outputs.map(async (o) => {
            const buf = await decode(ctx, o.path);
            decoded.set(o.stem, buf);
            const m = mono(buf);
            samples.set(o.stem, m);
            peaks.set(o.stem, computePeaks(m));
            sampleRate = buf.sampleRate;
          }),
        );
        const original = await decode(ctx, job.input_path).catch(() => null);
        if (cancelled) return;
        mixer.loadBuffers(decoded, original);
      }

      if (cancelled) return;
      setState({
        status: 'ready',
        audio: { mixer, peaks, samples, sampleRate, duration: mixer.duration, synthetic: isMock() },
      });
    })().catch((e: unknown) => {
      if (!cancelled) setState({ status: 'error', message: e instanceof Error ? e.message : String(e) });
    });

    return () => {
      cancelled = true;
      mixer?.dispose();
    };
  }, [job?.id, job?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  return state;
}
