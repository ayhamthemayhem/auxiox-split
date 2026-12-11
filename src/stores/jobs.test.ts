import { describe, expect, it } from 'vitest';
import type { Job } from '@/api/types';
import { useJobs } from './jobs';

const job = (id: string, status: Job['status']): Job => ({
  id, input_path: `~/${id}.wav`, track_name: id, preset_id: 'vocals', output_dir: '~/out', format: 'wav24', overlap: 4,
  device: 'auto', tta: false, status, progress: null, error: null, outputs: [], output_folder: null,
  duration_s: 200, sample_rate: 44100, created_at: new Date().toISOString(), finished_at: null,
});

describe('jobs store', () => {
  it('tracks progress and marks newly finished jobs as unseen', () => {
    useJobs.getState().setAll([job('a', 'running')]);
    useJobs.getState().progress('a', { stage: 'Model 1/1', stage_index: 1, stage_count: 3, percent: 40, eta_s: 9 });
    expect(useJobs.getState().byId.a.progress?.percent).toBe(40);
    useJobs.getState().upsert(job('a', 'done'));
    expect(useJobs.getState().unseen).toEqual(['a']);
    useJobs.getState().markSeen();
    useJobs.getState().remove('a');
    expect(useJobs.getState().order).toEqual([]);
  });
});
