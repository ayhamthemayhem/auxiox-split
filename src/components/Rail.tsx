import { ArrowUpCircle, AudioWaveform, Boxes, HardDrive, Settings2, SlidersVertical, type LucideIcon } from 'lucide-react';
import { navigate, useRoute, type Screen } from '@/hooks/useRoute';
import { useEngineStatus } from '@/hooks/useEngineStatus';
import { useEngine } from '@/stores/engine';
import { useJobs } from '@/stores/jobs';
import { useUpdate } from '@/stores/update';
import { Mark } from './Mark';
import { cn } from '@/lib/cn';
import { osFamily } from '@/platform';
import { t } from '@/i18n';

const ITEMS: { screen: Screen; icon: LucideIcon; key: 'nav.separate' | 'nav.results' | 'nav.models' | 'nav.settings' }[] = [
  { screen: 'separate', icon: AudioWaveform, key: 'nav.separate' },
  { screen: 'results', icon: SlidersVertical, key: 'nav.results' },
  { screen: 'models', icon: Boxes, key: 'nav.models' },
  { screen: 'settings', icon: Settings2, key: 'nav.settings' },
];

export function Rail() {
  const appVersion = useUpdate((s) => s.current);
  const update = useUpdate((s) => (s.state.kind === 'available' || s.state.kind === 'failed' ? (s.state.info?.version ?? null) : null));
  const { screen } = useRoute();
  const { activeCount, queuedCount } = useEngineStatus();
  const unseen = useJobs((s) => s.unseen.length);
  const version = useEngine((s) => s.version);
  const machine = { mac: t('rail.thisMac'), windows: t('rail.thisPc'), linux: t('rail.thisComputer') }[osFamily()];

  return (
    <nav aria-label={t('nav.label')} className="flex h-full flex-col bg-rail text-rail-ink">
      <div className="flex h-14 items-center gap-2.5 px-5 max-[900px]:justify-center max-[900px]:px-0">
        <Mark />
        <span className="text-[17px] font-[700] tracking-[-0.01em] [font-stretch:112%] max-[900px]:hidden">Auxiox Split</span>
      </div>

      <ul className="mt-3 flex flex-col gap-0.5 px-3 max-[900px]:px-2">
        {ITEMS.map(({ screen: s, icon: Icon, key }) => {
          const active = s === screen;
          const count = s === 'separate' ? activeCount + queuedCount : s === 'results' ? unseen : 0;
          return (
            <li key={s}>
              <a
                href={`#/${s}`}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(s);
                }}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'group flex h-9 items-center gap-3 rounded-md px-2.5 text-[14px] font-[540] no-underline transition-colors duration-150 max-[900px]:justify-center',
                  active ? 'bg-rail-2 text-rail-ink' : 'text-rail-ink-2 hover:bg-rail-2/60 hover:text-rail-ink',
                )}
              >
                <Icon className={cn('size-[18px] shrink-0', active ? 'text-[var(--straw)]' : 'opacity-85')} strokeWidth={1.75} />
                <span className="max-[900px]:sr-only">{t(key)}</span>
                {count > 0 && (
                  <span
                    className={cn(
                      'nums ml-auto min-w-5 rounded-full px-1.5 text-center text-[11.5px] font-[640] leading-5 max-[900px]:hidden',
                      s === 'results' ? 'bg-[var(--straw)] text-[var(--straw-ink)]' : 'bg-rail-line text-rail-ink',
                    )}
                    aria-label={s === 'results' ? t('nav.newResults', { count }) : t('nav.inQueue', { count })}
                  >
                    {count}
                  </span>
                )}
              </a>
            </li>
          );
        })}
      </ul>

      <div className="mt-auto px-5 pb-5 text-[12px] leading-[17px] text-rail-ink-2 max-[900px]:hidden">
        <div className="flex items-start gap-2">
          <HardDrive className="mt-px size-3.5 shrink-0" strokeWidth={1.75} />
          <span>{t('rail.local', { machine })}</span>
        </div>
        <div className="nums mt-2 pl-[22px] opacity-75">{t('rail.version', { version: appVersion ?? version ?? '0.1.0' })}</div>
        {update && (
          <button
            onClick={() => useUpdate.getState().setPrompt(true)}
            className="nums -ml-1.5 mt-1.5 flex items-center gap-1.5 rounded px-1.5 py-0.5 text-[12px] font-[580] text-rail-ink hover:bg-rail-2"
          >
            <ArrowUpCircle className="size-3.5 shrink-0 text-[var(--straw)]" strokeWidth={2} />
            {t('rail.updateAvailable', { version: update })}
          </button>
        )}
      </div>
    </nav>
  );
}
