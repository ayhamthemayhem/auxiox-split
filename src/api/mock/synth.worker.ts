/// <reference lib="webworker" />
import { renderDemo } from './synth';
import type { StemName } from '../types';

self.onmessage = (e: MessageEvent<{ id: number; seed: number; stems: StemName[] }>) => {
  const { id, seed, stems } = e.data;
  const demo = renderDemo(seed, stems);
  const transfer = [demo.mix.buffer, ...Object.values(demo.stems).map((b) => b!.buffer)];
  (self as unknown as Worker).postMessage({ id, demo }, transfer);
};
