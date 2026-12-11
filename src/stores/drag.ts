import { create } from 'zustand';

/** Whether files are being dragged over the window (the whole window is a drop zone). */
export const useDrag = create<{ over: boolean; set: (over: boolean) => void }>((set) => ({
  over: false,
  set: (over) => set({ over }),
}));
