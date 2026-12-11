import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Job, JobProgress } from '@/api/types';

interface JobsState {
  byId: Record<string, Job>;
  /** Oldest first, matching the engine's queue order. */
  order: string[];
  loaded: boolean;
  /** Jobs finished since the user last opened Results. */
  unseen: string[];
  setAll: (jobs: Job[]) => void;
  upsert: (job: Job) => void;
  progress: (id: string, progress: JobProgress) => void;
  remove: (id: string) => void;
  markSeen: () => void;
}

export const useJobs = create<JobsState>()(
  persist(
    (set) => ({
  byId: {},
  order: [],
  loaded: false,
  unseen: [],
  setAll: (jobs) =>
    set({
      byId: Object.fromEntries(jobs.map((j) => [j.id, j])),
      order: jobs.map((j) => j.id),
      loaded: true,
    }),
  upsert: (job) =>
    set((s) => {
      const known = s.byId[job.id];
      const justFinished = job.status === 'done' && known && known.status !== 'done';
      return {
        byId: { ...s.byId, [job.id]: job },
        order: known ? s.order : [...s.order, job.id],
        unseen: justFinished ? [...s.unseen, job.id] : s.unseen,
      };
    }),
  progress: (id, progress) =>
    set((s) => {
      const job = s.byId[id];
      if (!job) return s;
      return { byId: { ...s.byId, [id]: { ...job, progress } } };
    }),
  remove: (id) =>
    set((s) => {
      const byId = { ...s.byId };
      delete byId[id];
      return { byId, order: s.order.filter((x) => x !== id), unseen: s.unseen.filter((x) => x !== id) };
    }),
  markSeen: () => set({ unseen: [] }),
    }),
    {
      // Last-known queue, shown while the engine is starting or stopped.
      name: 'auxiox-split.jobs',
      partialize: (s) => ({ byId: s.byId, order: s.order }),
    },
  ),
);

export const isActive = (job: Job) => job.status === 'running' || job.status === 'downloading_models';
