import { create } from 'zustand';
import { appVersion, checkForUpdate, relaunch, UpdatesNotConfigured, type Pending, type UpdateInfo } from '@/platform/updater';

export type UpdateState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'current' }
  | { kind: 'unconfigured' }
  | { kind: 'available'; info: UpdateInfo }
  | { kind: 'downloading'; info: UpdateInfo; received: number; total: number | null }
  | { kind: 'restarting'; info: UpdateInfo }
  | { kind: 'failed'; message: string; info: UpdateInfo | null };

interface UpdateStore {
  state: UpdateState;
  /** The desktop app's version; null in the browser, where the engine's stands in. */
  current: string | null;
  /** The prompt is open. It opens on its own only after a launch check finds a release. */
  prompt: boolean;
  setPrompt: (open: boolean) => void;
  check: (opts: { manual: boolean }) => Promise<void>;
  install: () => Promise<void>;
}

let pending: Pending | null = null;

export const useUpdate = create<UpdateStore>()((set, get) => ({
  state: { kind: 'idle' },
  current: null,
  prompt: false,
  setPrompt: (prompt) => set({ prompt }),

  check: async ({ manual }) => {
    const busy = get().state.kind;
    if (busy === 'checking' || busy === 'downloading' || busy === 'restarting') return;
    set({ state: { kind: 'checking' } });
    try {
      pending = await checkForUpdate();
      set({ state: pending ? { kind: 'available', info: pending.info } : { kind: 'current' } });
    } catch (e) {
      pending = null;
      if (e instanceof UpdatesNotConfigured) set({ state: { kind: 'unconfigured' } });
      // A launch check that fails (offline, GitHub unreachable) stays quiet; Settings shows it when asked.
      else set({ state: manual ? { kind: 'failed', message: e instanceof Error ? e.message : String(e), info: null } : { kind: 'idle' } });
    }
  },

  install: async () => {
    const s = get().state;
    if (!pending || (s.kind !== 'available' && s.kind !== 'failed')) return;
    const info = pending.info;
    set({ state: { kind: 'downloading', info, received: 0, total: null } });
    try {
      await pending.install((received, total) => set({ state: { kind: 'downloading', info, received, total } }));
      set({ state: { kind: 'restarting', info } });
      await relaunch();
    } catch (e) {
      set({ state: { kind: 'failed', message: e instanceof Error ? e.message : String(e), info } });
    }
  },
}));

void appVersion()
  .then((current) => current && useUpdate.setState({ current }))
  .catch(() => {});
