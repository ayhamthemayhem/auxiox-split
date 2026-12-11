import { FileAudio, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useStaging } from '@/stores/staging';
import { useDrag } from '@/stores/drag';
import { isMock } from '@/api';
import { formatBytes } from '@/lib/format';
import { modKey, osFamily, pickFiles } from '@/platform';
import { cn } from '@/lib/cn';
import { t } from '@/i18n';

export const DEMO_FILE = { path: '~/Music/Auxiox Split Demo/Northbound (synth demo).wav', name: 'Northbound (synth demo).wav', size: 41_200_000 };

/** The unsplit song, drawn as one grey waveform: what the panel beside it splits into colour. */
function MixStrip({ active }: { active: boolean }) {
  const W = 480;
  const H = 56;
  const bars = [];
  for (let x = 0, i = 0; x < W; x += 4, i++) {
    const env = Math.min(1, (x + 8) / 60, (W - x) / 40);
    const v = 0.3 + 0.42 * Math.abs(Math.sin(i * 0.9) * Math.sin(i * 0.23)) + 0.28 * Math.abs(Math.sin(i * 2.7));
    const h = Math.max(2, v * H * env);
    bars.push(<rect key={x} x={x} y={(H - h) / 2} width={2} height={h} rx={1} />);
  }
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      className={cn('mt-auto h-14 w-full transition-[fill] duration-150', active ? 'fill-ink-3' : 'fill-line-strong')}
      aria-hidden
    >
      {bars}
    </svg>
  );
}

export function DropField({ className }: { className?: string }) {
  const files = useStaging((s) => s.files);
  const add = useStaging((s) => s.add);
  const remove = useStaging((s) => s.remove);
  const dragging = useDrag((s) => s.over);
  const machine = { mac: t('rail.thisMac'), windows: t('rail.thisPc'), linux: t('rail.thisComputer') }[osFamily()];

  const choose = async () => add(await pickFiles());

  return (
    <section
      aria-label={t('separate.dropLabel')}
      className={cn(
        'flex min-w-0 flex-col rounded-xl border bg-sunk px-7 py-6 transition-[background-color,border-color] duration-150 max-[900px]:px-5',
        dragging ? 'border-straw-edge bg-straw-tint' : 'border-line',
        className,
      )}
    >
      <div className="min-w-0">
        {files.length === 0 ? (
          <>
            <h2 className="display max-w-[22ch] text-balance">{dragging ? t('separate.dropRelease') : t('separate.dropTitle')}</h2>
            <p className="mt-2 max-w-[56ch] text-pretty text-[14px] leading-[21px] text-ink-2">{t('separate.dropBody', { machine })}</p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Button size="lg" variant="secondary" onClick={() => void choose()}>
                <FileAudio />
                {t('separate.choose')}
                <kbd className="nums ml-1 font-sans text-[12.5px] font-[500] text-ink-3">{modKey()}O</kbd>
              </Button>
              {isMock() && (
                <Button size="lg" variant="ghost" onClick={() => add([DEMO_FILE])}>
                  {t('separate.demo')}
                </Button>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="title">{t('separate.staged', { count: files.length })}</h2>
              <Button size="sm" variant="ghost" onClick={() => void choose()}>
                <Plus />
                {t('separate.addMore')}
              </Button>
            </div>
            <ul className="mt-3 flex max-h-[268px] flex-col overflow-y-auto rounded-lg border border-line bg-panel">
              {files.map((f) => (
                <li key={f.path} className="flex h-11 items-center gap-3 border-b border-line px-3.5 last:border-b-0 animate-[enter-row_200ms_var(--ease-out-expo)]">
                  <FileAudio className="size-4 shrink-0 text-ink-3" strokeWidth={1.75} />
                  <span className="min-w-0 flex-1 truncate font-[540]" title={f.path}>
                    {f.name}
                  </span>
                  {f.size != null && <span className="nums text-[12.5px] text-ink-3">{formatBytes(f.size)}</span>}
                  <Button size="icon-sm" variant="ghost" onClick={() => remove(f.path)} aria-label={t('separate.removeFile', { name: f.name })}>
                    <X />
                  </Button>
                </li>
              ))}
            </ul>
            <p className="mt-2.5 text-[12.5px] text-ink-3">{dragging ? t('separate.dropRelease') : t('separate.dropMore')}</p>
          </>
        )}
      </div>
      <div className="mt-auto pt-8">
        <MixStrip active={dragging} />
      </div>
    </section>
  );
}
