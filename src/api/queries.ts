import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { engine } from './index';
import { readCache, writeCache } from './cache';
import type { EngineSettings } from './types';
import { useEngine } from '@/stores/engine';

export const qk = {
  system: ['system'] as const,
  presets: ['presets'] as const,
  models: ['models'] as const,
  settings: ['settings'] as const,
};

const useReady = () => useEngine((s) => s.connection === 'ready');

/** Serve last-known data until the engine answers; refetch as soon as it does. */
function cached<T>(key: string, fetcher: () => Promise<T>) {
  return {
    queryFn: async () => {
      const data = await fetcher();
      writeCache(key, data);
      return data;
    },
    initialData: () => readCache<T>(key),
    initialDataUpdatedAt: 0,
  };
}

export function usePresets() {
  return useQuery({ queryKey: qk.presets, ...cached('presets', engine.presets), enabled: useReady(), staleTime: Infinity });
}

export function useModels() {
  return useQuery({ queryKey: qk.models, ...cached('models', engine.models), enabled: useReady() });
}

export function useSystem() {
  return useQuery({ queryKey: qk.system, ...cached('system', engine.system), enabled: useReady(), staleTime: Infinity });
}

export function useEngineSettings() {
  return useQuery({ queryKey: qk.settings, ...cached('settings', engine.settings), enabled: useReady(), staleTime: Infinity });
}

export function useUpdateSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<EngineSettings>) => engine.updateSettings(patch),
    onMutate: async (patch) => {
      await qc.cancelQueries({ queryKey: qk.settings });
      const prev = qc.getQueryData<EngineSettings>(qk.settings);
      if (prev) qc.setQueryData(qk.settings, { ...prev, ...patch });
      return { prev };
    },
    onError: (_e, _p, ctx) => ctx?.prev && qc.setQueryData(qk.settings, ctx.prev),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.settings }),
  });
}
