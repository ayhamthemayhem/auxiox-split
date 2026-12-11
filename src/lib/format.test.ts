import { describe, expect, it } from 'vitest';
import { formatBytes, formatClock, formatEta, shortPath } from './format';
import { computePeaks, gainToDb } from '@/features/results/mixer';

describe('format', () => {
  it('formats sizes, clocks and ETAs', () => {
    expect(formatBytes(639_000_000)).toBe('639 MB');
    expect(formatBytes(2_200_000_000)).toBe('2.2 GB');
    expect(formatClock(62.44)).toBe('1:02.4');
    expect(formatEta(12)).toBe('12 s left');
    expect(formatEta(150)).toBe('3 min left');
    expect(formatEta(null)).toBeNull();
    expect(shortPath('~/Music/Auxiox Split/Low Tide/Low Tide - vocals.wav')).toBe('…/Low Tide/Low Tide - vocals.wav');
  });

  it('reads gain as dB and downsamples peaks', () => {
    expect(gainToDb(1)).toBe('0.0');
    expect(gainToDb(0.5)).toBe('−6.0');
    expect(gainToDb(0)).toBe('−∞');
    const peaks = computePeaks(new Float32Array([0.1, -0.9, 0.2, 0.3]), 2);
    expect([...peaks].map((v) => +v.toFixed(2))).toEqual([0.9, 0.3]);
  });
});
