import { useSyncExternalStore } from 'react';

export type Screen = 'separate' | 'results' | 'models' | 'settings';
export interface Route {
  screen: Screen;
  /** Results: the job being auditioned. */
  id: string | null;
}

const SCREENS: Screen[] = ['separate', 'results', 'models', 'settings'];

function parse(): Route {
  const [screen, id] = location.hash.replace(/^#\/?/, '').split('/');
  return { screen: SCREENS.includes(screen as Screen) ? (screen as Screen) : 'separate', id: id ? decodeURIComponent(id) : null };
}

let current = parse();
const listeners = new Set<() => void>();
window.addEventListener('hashchange', () => {
  current = parse();
  listeners.forEach((l) => l());
});

export function navigate(screen: Screen, id?: string | null) {
  location.hash = id ? `/${screen}/${encodeURIComponent(id)}` : `/${screen}`;
}

export function useRoute(): Route {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
  );
}
