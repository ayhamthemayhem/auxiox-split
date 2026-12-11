import { create } from 'zustand';

export interface DownloadProgress {
  received: number;
  total: number;
  error: string | null;
}

interface DownloadsState {
  active: Record<string, DownloadProgress>;
  update: (id: string, p: DownloadProgress) => void;
  finish: (id: string) => void;
}

export const useDownloads = create<DownloadsState>((set) => ({
  active: {},
  update: (id, p) => set((s) => ({ active: { ...s.active, [id]: p } })),
  finish: (id) =>
    set((s) => {
      const active = { ...s.active };
      delete active[id];
      return { active };
    }),
}));
