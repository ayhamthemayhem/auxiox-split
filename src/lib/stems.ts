import type { StemName } from '@/api/types';

/** Spec order for lanes and bands. */
export const STEM_ORDER: StemName[] = ['vocals', 'drums', 'bass', 'guitar', 'piano', 'other', 'instrumental'];

/** Tempering-scale colour per stem, as a CSS value that follows the theme. */
export function stemColor(stem: StemName): string {
  return stem === 'instrumental' ? 'var(--stem-piano)' : `var(--stem-${stem})`;
}

export const sortStems = <T extends { stem: StemName }>(items: T[]) =>
  [...items].sort((a, b) => STEM_ORDER.indexOf(a.stem) - STEM_ORDER.indexOf(b.stem));
