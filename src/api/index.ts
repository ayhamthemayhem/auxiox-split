import { HttpEngineClient, type EngineClient } from './client';
import { MockEngine } from './mock/engine';
import type { HardwareProfile } from './mock/catalog';
import { getEngineInfo, isTauri } from '@/platform';

/**
 * Picks the engine the UI talks to:
 *  1. Inside Tauri: the bundled engine, on the port and token the shell hands over.
 *  2. AUXIOX_SPLIT_ENGINE_URL set (dev): an engine you started yourself.
 *  3. Otherwise: the in-browser mock. URL flags shape it for development:
 *     ?hw=mac|nvidia|cpu   ?demo=1 (populated session)   ?speed=0.5   ?crash=1   ?boot=0 (ms)
 */

const params = new URLSearchParams(location.search);

export const mockOptions = {
  profile: ((): HardwareProfile => {
    const hw = params.get('hw');
    return hw === 'nvidia' || hw === 'cpu' ? hw : 'mac';
  })(),
  timeScale: Number(params.get('speed') ?? 1) || 1,
  demo: params.has('demo'),
  startCrashed: params.has('crash'),
  bootMs: Number(params.get('boot') ?? 1400),
};

let mock: MockEngine | null = null;

function createClient(): EngineClient {
  const devUrl = import.meta.env.AUXIOX_SPLIT_ENGINE_URL as string | undefined;
  if (devUrl) return new HttpEngineClient(devUrl, (import.meta.env.AUXIOX_SPLIT_ENGINE_TOKEN as string) ?? 'dev');
  if (isTauri()) {
    // The real client is created lazily once the shell reports the port.
    return lazyTauriClient();
  }
  mock = new MockEngine(mockOptions);
  if (import.meta.env.DEV) (window as unknown as { __auxioxSplit: unknown }).__auxioxSplit = { crash: () => mock?.crash() };
  return mock;
}

function lazyTauriClient(): EngineClient {
  let inner: Promise<HttpEngineClient> | null = null;
  const get = () => (inner ??= getEngineInfo().then(({ port, token }) => new HttpEngineClient(`http://127.0.0.1:${port}`, token)));
  return new Proxy({ kind: 'http' } as EngineClient, {
    get(target, prop: keyof EngineClient) {
      if (prop === 'kind') return target.kind;
      if (prop === 'subscribe') {
        return (...args: Parameters<EngineClient['subscribe']>) => {
          let off: (() => void) | null = null;
          let cancelled = false;
          void get().then((c) => {
            if (!cancelled) off = c.subscribe(...args);
          });
          return () => {
            cancelled = true;
            off?.();
          };
        };
      }
      return async (...args: unknown[]) => {
        const c = await get();
        return (c[prop] as (...a: unknown[]) => unknown)(...args);
      };
    },
  });
}

export const engine: EngineClient = createClient();

/** The mock instance, when the UI is running against it (for restart and demo audio). */
export const mockEngine = () => mock;
export const isMock = () => engine.kind === 'mock';
