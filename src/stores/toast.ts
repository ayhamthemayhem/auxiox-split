import { create } from 'zustand';

export interface Toast {
  id: number;
  message: string;
  tone: 'neutral' | 'danger';
}

interface ToastState {
  toasts: Toast[];
  show: (message: string, tone?: Toast['tone']) => void;
  dismiss: (id: number) => void;
}

let id = 0;
export const useToast = create<ToastState>((set, get) => ({
  toasts: [],
  show: (message, tone = 'neutral') => {
    const toast = { id: ++id, message, tone };
    set((s) => ({ toasts: [...s.toasts.slice(-2), toast] }));
    setTimeout(() => get().dismiss(toast.id), 4200);
  },
  dismiss: (tid) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== tid) })),
}));

export const toast = (message: string, tone?: Toast['tone']) => useToast.getState().show(message, tone);
