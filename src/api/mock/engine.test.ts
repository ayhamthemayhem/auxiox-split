import { describe, expect, it, beforeEach } from 'vitest';
import type { EngineEvent, Job } from '../types';
import { MockEngine } from './engine';

const fast = { profile: 'mac' as const, timeScale: 0.01, demo: false, startCrashed: false, bootMs: 0 };
const until = async (cond: () => boolean, ms = 4000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 20));
  }
};

async function ready(engine: MockEngine) {
  for (let i = 0; i < 100; i++) {
    try {
      return await engine.health();
    } catch {
      await new Promise((r) => setTimeout(r, 20));
    }
  }
  throw new Error('engine never became ready');
}

describe('MockEngine', () => {
  beforeEach(() => localStorage.clear());

  it('runs a job from queued to done, downloading missing models first', async () => {
    const engine = new MockEngine(fast);
    await ready(engine);
    const statuses: Job['status'][] = [];
    engine.subscribe((e: EngineEvent) => e.type === 'job.status' && statuses.push(e.job.status));
    const { job_id } = await engine.createJob({
      input_path: '~/Music/Song.flac', preset_id: 'vocals', output_dir: '~/Music/Auxiox Split',
      format: 'wav24', overlap: 4, device: 'auto', tta: false,
    });
    await until(() => statuses.includes('done'));
    expect(statuses).toEqual(['queued', 'downloading_models', 'running', 'done']);
    const job = await engine.job(job_id);
    expect(job.outputs.map((o) => o.stem)).toEqual(['vocals', 'instrumental']);
    expect(job.outputs[0].path).toBe('~/Music/Auxiox Split/Song/Song - vocals.wav');
    expect((await engine.models()).find((m) => m.id === 'bs-roformer-viperx')?.installed).toBe(true);
  });

  it('cancels a running job well within 2 seconds', async () => {
    const engine = new MockEngine({ ...fast, timeScale: 1 });
    await ready(engine);
    let running = false;
    let cancelledAt = 0;
    engine.subscribe((e) => {
      if (e.type === 'job.status' && e.job.status === 'downloading_models') running = true;
      if (e.type === 'job.status' && e.job.status === 'cancelled') cancelledAt = Date.now();
    });
    const { job_id } = await engine.createJob({
      input_path: '~/a.wav', preset_id: 'classic-4', output_dir: '~/out', format: 'wav24', overlap: 4, device: 'auto', tta: false,
    });
    await until(() => running);
    const asked = Date.now();
    await engine.cancelJob(job_id);
    await until(() => cancelledAt > 0, 3000);
    expect(cancelledAt - asked).toBeLessThan(2000);
  });

  it('fails with an OOM error and a recovery hint', async () => {
    const engine = new MockEngine(fast);
    await ready(engine);
    let failed: Job | null = null;
    engine.subscribe((e) => e.type === 'job.status' && e.job.status === 'failed' && (failed = e.job));
    await engine.createJob({
      input_path: '~/Music/Big OOM Track.wav', preset_id: 'six-fast', output_dir: '~/out', format: 'wav24', overlap: 8, device: 'auto', tta: true,
    });
    await until(() => failed !== null);
    expect(failed!.error).toMatchObject({ error_code: 'OOM', hint: expect.stringMatching(/CPU/) });
  });

  it('keeps the queue across reloads', async () => {
    const a = new MockEngine({ ...fast, timeScale: 50 });
    await ready(a);
    await a.createJob({ input_path: '~/x.wav', preset_id: 'vocals', output_dir: '~/out', format: 'flac', overlap: 4, device: 'auto', tta: false });
    a.crash();
    const b = new MockEngine(fast);
    await ready(b);
    expect((await b.jobs()).map((j) => j.track_name)).toContain('x');
  });

  it('rejects requests while crashed', async () => {
    const engine = new MockEngine({ ...fast, startCrashed: true });
    await expect(engine.health()).rejects.toThrow(/not running/);
  });
});
