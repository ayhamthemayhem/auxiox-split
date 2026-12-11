import { create } from 'zustand';
import type { PickedFile } from '@/platform';

/** Files dropped or picked but not yet sent to the engine. */
interface StagingState {
  files: PickedFile[];
  add: (files: PickedFile[]) => void;
  remove: (path: string) => void;
  clear: () => void;
}

export const useStaging = create<StagingState>((set) => ({
  files: [],
  add: (files) =>
    set((s) => {
      const known = new Set(s.files.map((f) => f.path));
      return { files: [...s.files, ...files.filter((f) => !known.has(f.path))] };
    }),
  remove: (path) => set((s) => ({ files: s.files.filter((f) => f.path !== path) })),
  clear: () => set({ files: [] }),
}));
