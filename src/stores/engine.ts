import { create } from 'zustand';
import type { SystemInfo } from '@/api/types';
import { readCache, writeCache } from '@/api/cache';

/** Connection to the engine process. "Busy" is derived from jobs, see useEngineStatus. */
export type EngineConnection = 'starting' | 'ready' | 'error';

interface EngineState {
  connection: EngineConnection;
  /** Whether the engine has answered at least once since launch. */
  everReady: boolean;
  version: string | null;
  system: SystemInfo | null;
  error: string | null;
  setStarting: () => void;
  setReady: (version: string) => void;
  setError: (message: string) => void;
  setSystem: (system: SystemInfo) => void;
}

export const useEngine = create<EngineState>((set) => ({
  connection: 'starting',
  everReady: false,
  version: null,
  system: readCache<SystemInfo>('system') ?? null,
  error: null,
  setStarting: () => set({ connection: 'starting', error: null }),
  setReady: (version) => set({ connection: 'ready', everReady: true, version, error: null }),
  setError: (message) => set({ connection: 'error', error: message }),
  setSystem: (system) => {
    writeCache('system', system);
    set({ system });
  },
}));
