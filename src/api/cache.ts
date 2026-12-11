/**
 * Last-known engine data, kept so the window still shows the queue, presets and
 * settings while the engine is starting or has stopped. Never a source of truth:
 * every value is refetched as soon as the engine answers.
 */
const KEY = 'auxiox-split.cache.v1';

function readAll(): Record<string, unknown> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
  } catch {
    return {};
  }
}

export function readCache<T>(key: string): T | undefined {
  return readAll()[key] as T | undefined;
}

export function writeCache(key: string, value: unknown) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...readAll(), [key]: value }));
  } catch {
    /* storage full or unavailable: the cache is optional */
  }
}
