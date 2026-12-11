import { describe, expect, it } from 'vitest';
import type { Job, Preset } from '@/api/types';
import { lastRun, locate, pick, stemTiers } from './presetTiers';

const preset = (id: string, stems: Preset['stems'], speed: Preset['speed']): Preset => ({
  id, name: id, description: '', stems, speed, pipeline: [], model_ids: [], is_default: false,
});

const PRESETS = [
  preset('ultimate', ['vocals', 'drums', 'bass', 'guitar', 'piano', 'other'], 'slowest'),
  preset('six-fast', ['vocals', 'drums', 'bass', 'guitar', 'piano', 'other'], 'fast'),
  preset('vocals', ['vocals', 'instrumental'], 'fastest'),
  preset('vocals-max', ['vocals', 'instrumental'], 'slow'),
  preset('classic-4', ['vocals', 'drums', 'bass', 'other'], 'fast'),
];

describe('preset tiers', () => {
  const tiers = stemTiers(PRESETS);

  it('groups by stem count, quickest is fast and slowest is best', () => {
    expect(tiers.map((x) => [x.count, x.fast.id, x.best?.id ?? null])).toEqual([
      [2, 'vocals', 'vocals-max'],
      [4, 'classic-4', null],
      [6, 'six-fast', 'ultimate'],
    ]);
  });

  it('locates a preset and keeps the quality across stem counts when it can', () => {
    expect(locate(tiers, 'ultimate')).toEqual({ count: 6, quality: 'best' });
    expect(pick(tiers, 2, 'best')?.id).toBe('vocals-max');
    expect(pick(tiers, 4, 'best')?.id).toBe('classic-4');
    expect(locate(tiers, 'nope')).toBeNull();
  });
});

describe('lastRun', () => {
  const job = (id: string, created: number, finished: number | null, extra: Partial<Job> = {}): Job => ({
    id, input_path: `~/${id}.wav`, track_name: id, preset_id: 'vocals', output_dir: '~/out', format: 'wav24', overlap: 4,
    device: 'auto', tta: false, status: 'done', progress: null, error: null, outputs: [], output_folder: null,
    duration_s: 200, sample_rate: 44100, created_at: new Date(created * 1000).toISOString(),
    finished_at: finished == null ? null : new Date(finished * 1000).toISOString(), ...extra,
  });
  const match = { presetId: 'vocals', overlap: 4 as const, tta: false, device: 'auto' };

  it('measures from when the job could start, not when it was queued', () => {
    // b was queued while a ran, so it started when a finished.
    const jobs = [job('a', 0, 100), job('b', 10, 160)];
    expect(lastRun(jobs, match)).toEqual({ seconds: 60, songSeconds: 200 });
  });

  it('ignores other presets, options and unfinished or implausible runs', () => {
    expect(lastRun([job('a', 0, 50, { preset_id: 'ultimate' })], match)).toBeNull();
    expect(lastRun([job('a', 0, 50, { tta: true })], match)).toBeNull();
    expect(lastRun([job('a', 0, null, { status: 'running' })], match)).toBeNull();
    expect(lastRun([job('a', 0, 3 * 3600)], match)).toBeNull();
  });
});
