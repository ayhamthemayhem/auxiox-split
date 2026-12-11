import type { DemoAudio } from './synth';
import type { StemName } from '../types';

/** Renders demo stems off the main thread and caches them per track. */
let worker: Worker | null = null;
let nextId = 0;
const pending = new Map<number, (demo: DemoAudio) => void>();
const cache = new Map<string, Promise<DemoAudio>>();

function seedFor(name: string) {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function loadDemoAudio(trackName: string, stems: StemName[]): Promise<DemoAudio> {
  const key = `${trackName}|${stems.join(',')}`;
  const hit = cache.get(key);
  if (hit) return hit;
  if (!worker) {
    worker = new Worker(new URL('./synth.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; demo: DemoAudio }>) => {
      pending.get(e.data.id)?.(e.data.demo);
      pending.delete(e.data.id);
    };
  }
  const id = nextId++;
  const promise = new Promise<DemoAudio>((resolve) => pending.set(id, resolve));
  worker.postMessage({ id, seed: seedFor(trackName), stems });
  cache.set(key, promise);
  return promise;
}
