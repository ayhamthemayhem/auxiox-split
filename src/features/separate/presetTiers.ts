import type { Job, ModelInfo, Overlap, Preset, PresetSpeed } from '@/api/types';

/**
 * The preset picker asks two questions instead of listing every preset:
 * how many stems, then fast or best. Both answers come from the engine's
 * catalogue: presets are grouped by stem count and ordered by speed, the
 * quickest in a group is "fast" and the slowest is "best".
 */

export type Quality = 'fast' | 'best';

export interface StemTier {
  count: number;
  fast: Preset;
  /** Null when the catalogue has one preset with this many stems. */
  best: Preset | null;
}

const SPEED_RANK: Record<PresetSpeed, number> = { fastest: 0, fast: 1, slow: 2, slowest: 3 };

export function stemTiers(presets: Preset[]): StemTier[] {
  const groups = new Map<number, Preset[]>();
  for (const p of presets) groups.set(p.stems.length, [...(groups.get(p.stems.length) ?? []), p]);
  return [...groups.entries()]
    .sort(([a], [b]) => a - b)
    .map(([count, group]) => {
      // A group of three or more keeps its two ends; the catalogue has at most two per count.
      const ordered = [...group].sort((a, b) => SPEED_RANK[a.speed] - SPEED_RANK[b.speed]);
      return { count, fast: ordered[0], best: ordered.length > 1 ? ordered[ordered.length - 1] : null };
    });
}

export function locate(tiers: StemTier[], presetId: string): { count: number; quality: Quality } | null {
  for (const tier of tiers) {
    if (tier.fast.id === presetId) return { count: tier.count, quality: 'fast' };
    if (tier.best?.id === presetId) return { count: tier.count, quality: 'best' };
  }
  return null;
}

/** The preset for a stem count, keeping the quality when that tier offers it. */
export function pick(tiers: StemTier[], count: number, quality: Quality): Preset | undefined {
  const tier = tiers.find((x) => x.count === count);
  if (!tier) return undefined;
  return quality === 'best' && tier.best ? tier.best : tier.fast;
}

export function missingBytes(preset: Preset, models: ModelInfo[] | undefined) {
  if (!models) return 0;
  return preset.model_ids.reduce((sum, id) => {
    const m = models.find((x) => x.id === id);
    return m && !m.installed ? sum + m.size_bytes : sum;
  }, 0);
}

export function modelBytes(preset: Preset, models: ModelInfo[] | undefined) {
  if (!models) return 0;
  return preset.model_ids.reduce((sum, id) => sum + (models.find((x) => x.id === id)?.size_bytes ?? 0), 0);
}

export interface PastRun {
  /** Wall-clock seconds the separation took. */
  seconds: number;
  /** Length of that song. */
  songSeconds: number;
}

/** Longer than this and the run most likely spanned a quit and resume, so it says nothing about speed. */
const MAX_PLAUSIBLE_S = 2 * 3600;

/**
 * The most recent finished run of this preset with the same options on this
 * machine, measured from the job history: one worker runs jobs in order, so a
 * job started when it was queued or when the job before it ended, whichever
 * came later. No history, no figure.
 */
export function lastRun(
  jobs: Job[],
  match: { presetId: string; overlap: Overlap; tta: boolean; device: string },
): PastRun | null {
  const byCreated = [...jobs].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  let prevEnd = 0;
  let found: PastRun | null = null;
  for (const job of byCreated) {
    const created = Date.parse(job.created_at);
    const finished = job.finished_at ? Date.parse(job.finished_at) : NaN;
    const started = Math.max(created, prevEnd);
    if (
      job.status === 'done' &&
      job.preset_id === match.presetId &&
      job.overlap === match.overlap &&
      job.tta === match.tta &&
      job.device === match.device &&
      job.duration_s &&
      Number.isFinite(finished)
    ) {
      const seconds = (finished - started) / 1000;
      if (seconds > 0 && seconds <= MAX_PLAUSIBLE_S) found = { seconds, songSeconds: job.duration_s };
    }
    if (Number.isFinite(finished)) prevEnd = Math.max(prevEnd, finished);
  }
  return found;
}
