import { useEffect, useSyncExternalStore } from 'react';
import { useUiSettings } from '@/stores/settings';

const media = window.matchMedia('(prefers-color-scheme: dark)');

/** Applies the chosen theme to <html data-theme> and follows the OS when set to system. */
export function useApplyTheme() {
  const theme = useUiSettings((s) => s.theme);
  useEffect(() => {
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && media.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);
}

const observe = (cb: () => void) => {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => mo.disconnect();
};

export function useResolvedTheme(): string {
  return useSyncExternalStore(observe, () => document.documentElement.dataset.theme ?? 'dark');
}
