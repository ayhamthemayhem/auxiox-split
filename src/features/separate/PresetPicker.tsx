import * as RadioGroup from '@radix-ui/react-radio-group';
import { ChevronDown, Download } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { Job, ModelInfo, Overlap, Preset, StemName } from '@/api/types';
import { StemBands } from '@/components/SplitBar';
import { Segmented } from '@/components/ui/segmented';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/cn';
import { formatBytes, formatDuration, formatSpan } from '@/lib/format';
import { STEM_ORDER, stemColor } from '@/lib/stems';
import { t } from '@/i18n';
import { lastRun, locate, missingBytes, modelBytes, pick, stemTiers, type Quality, type StemTier } from './presetTiers';

const tile =
  'relative flex min-w-0 flex-1 flex-col items-stretch rounded-md border text-left transition-[border-color,background-color] duration-150 data-[state=checked]:border-straw-edge data-[state=checked]:bg-straw-tint enabled:data-[state=unchecked]:hover:border-line-strong enabled:data-[state=unchecked]:hover:bg-panel-2 data-[state=unchecked]:border-line disabled:cursor-not-allowed disabled:border-dashed';

const stemList = (stems: StemName[]) =>
  [...stems].sort((a, b) => STEM_ORDER.indexOf(a) - STEM_ORDER.indexOf(b)).map((s) => t(`stems.${s}`));

interface AxesProps {
  tiers: StemTier[];
  value: string;
  onChange: (presetId: string) => void;
  compact?: boolean;
}

/** Stems × quality: the two questions that pick a preset. Shared by Separate and Settings. */
export function PresetAxes({ tiers, value, onChange, compact }: AxesProps) {
  const id = useId();
  const at = locate(tiers, value) ?? { count: tiers[0]?.count ?? 0, quality: 'fast' as Quality };
  const tier = tiers.find((x) => x.count === at.count);

  const setCount = (count: number) => {
    const p = pick(tiers, count, at.quality);
    if (p) onChange(p.id);
  };
  const setQuality = (quality: Quality) => {
    const p = pick(tiers, at.count, quality);
    if (p) onChange(p.id);
  };

  return (
    <div className={cn('grid grid-cols-[auto_minmax(0,1fr)] items-center', compact ? 'gap-x-4 gap-y-2' : 'gap-x-5 gap-y-2.5')}>
      <span id={`${id}-stems`} className="stamp text-ink-3">
        {t('presets.stems')}
      </span>
      <RadioGroup.Root
        value={String(at.count)}
        onValueChange={(v) => setCount(Number(v))}
        aria-labelledby={`${id}-stems`}
        orientation="horizontal"
        className="flex gap-2"
      >
        {tiers.map((x) => (
          <RadioGroup.Item
            key={x.count}
            value={String(x.count)}
            aria-label={t('presets.stemsOption', { count: x.count, stems: stemList(x.fast.stems).join(', ') })}
            className={cn(tile, compact ? 'px-2.5 py-1.5' : 'px-3 pb-2.5 pt-2')}
          >
            <span className="flex items-baseline gap-1.5">
              <span className={cn('nums font-[640] leading-none', compact ? 'text-[14px]' : 'text-[17px]')}>{x.count}</span>
              <span className="text-[12.5px] text-ink-2">{t('presets.stemsUnit', { count: x.count })}</span>
            </span>
            <StemBands stems={x.fast.stems} className={cn('gap-[2px]', compact ? 'mt-1.5 h-1' : 'mt-2 h-1.5')} />
          </RadioGroup.Item>
        ))}
      </RadioGroup.Root>

      <span id={`${id}-quality`} className="stamp text-ink-3">
        {t('presets.quality')}
      </span>
      <RadioGroup.Root
        value={at.quality}
        onValueChange={(v) => setQuality(v as Quality)}
        aria-labelledby={`${id}-quality`}
        orientation="horizontal"
        className="flex gap-2"
      >
        {(['fast', 'best'] as const).map((q) => {
          const preset = q === 'fast' ? tier?.fast : tier?.best;
          return (
            <RadioGroup.Item
              key={q}
              value={q}
              disabled={!preset}
              aria-label={preset ? `${t(`presets.${q}`)}: ${preset.name}` : t('presets.noBest', { count: at.count })}
              className={cn(tile, compact ? 'px-2.5 py-1.5' : 'px-3 py-2')}
            >
              <span className={cn('font-[600] leading-[18px]', compact ? 'text-[13px]' : 'text-[13.5px]', !preset && 'text-ink-3')}>
                {t(`presets.${q}`)}
              </span>
              <span className="truncate text-[12px] leading-[16px] text-ink-3">
                {preset ? preset.name : t('presets.noBestShort', { count: at.count })}
              </span>
            </RadioGroup.Item>
          );
        })}
      </RadioGroup.Root>
    </div>
  );
}

/** The output, at size: one band per stem, named, parting as the choice changes. */
function SplitPreview({ preset }: { preset: Preset }) {
  const stems = [...preset.stems].sort((a, b) => STEM_ORDER.indexOf(a) - STEM_ORDER.indexOf(b));
  return (
    <div
      key={preset.id}
      className="flex gap-[3px] animate-[part_520ms_var(--ease-out-expo)_both]"
      role="img"
      aria-label={t('presets.previewLabel', { stems: stemList(preset.stems).join(', ') })}
    >
      {stems.map((stem, i) => (
        <div key={stem} className="min-w-0 flex-1 animate-[fade_260ms_ease-out_both]" style={{ animationDelay: `${i * 35}ms` }}>
          <span className="block h-3 rounded-[2px]" style={{ background: stemColor(stem) }} />
          <span className="stamp mt-2 block truncate text-ink-2">{t(`stems.${stem}`)}</span>
        </div>
      ))}
    </div>
  );
}

interface PresetPickerProps {
  presets: Preset[];
  models: ModelInfo[] | undefined;
  jobs: Job[];
  device: string;
  value: string;
  onChange: (id: string) => void;
  defaultId: string | undefined;
  overlap: Overlap;
  onOverlap: (o: Overlap) => void;
  tta: boolean;
  onTta: (v: boolean) => void;
  className?: string;
}

export function PresetPicker({
  presets,
  models,
  jobs,
  device,
  value,
  onChange,
  defaultId,
  overlap,
  onOverlap,
  tta,
  onTta,
  className,
}: PresetPickerProps) {
  const [options, setOptions] = useState(false);
  const tiers = useMemo(() => stemTiers(presets), [presets]);
  const selected = presets.find((p) => p.id === value) ?? presets[0];
  const missing = missingBytes(selected, models);
  const total = modelBytes(selected, models);
  const past = lastRun(jobs, { presetId: selected.id, overlap, tta, device });

  return (
    <section aria-labelledby="preset-heading" className={cn('flex flex-col rounded-xl border border-line bg-panel px-6 pb-5 pt-5', className)}>
      <div className="flex items-center justify-between gap-4">
        <h2 id="preset-heading" className="stamp text-ink-2">
          {t('presets.heading')}
        </h2>
        <button
          onClick={() => setOptions((o) => !o)}
          aria-expanded={options}
          aria-controls="preset-options"
          className="-mr-1.5 flex items-center gap-1 rounded px-1.5 py-0.5 text-[13px] font-[540] text-ink-2 hover:text-ink"
        >
          {t('presets.options')}
          <ChevronDown className={cn('size-4 transition-transform duration-200', options && 'rotate-180')} />
        </button>
      </div>

      <div className="mt-4">
        <PresetAxes tiers={tiers} value={selected.id} onChange={onChange} />
      </div>

      <div className="mt-6">
        <SplitPreview preset={selected} />
      </div>

      <div className="mt-5 border-t border-line pt-4">
        <div className="flex items-baseline gap-3">
          <h3 className="text-[14.5px] font-[620]">{selected.name}</h3>
          {selected.id === defaultId && <span className="stamp text-ink-3">{t('presets.default')}</span>}
        </div>
        <p className="mt-0.5 text-pretty text-[13px] leading-[19px] text-ink-2">{selected.description}</p>
        <ol className="mt-3 flex flex-col gap-1" aria-label={t('presets.pipeline', { name: selected.name })}>
          {selected.pipeline.map((step, i) => (
            <li key={step} className="flex gap-2.5 text-[13px] leading-[19px]">
              <span className="nums w-3 shrink-0 text-right text-ink-3">{i + 1}</span>
              <span className="min-w-0">{step}</span>
            </li>
          ))}
        </ol>
        <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] leading-[18px] text-ink-3">
          {total > 0 && (
            <span>{t('presets.models', { count: selected.model_ids.length, size: formatBytes(total) })}</span>
          )}
          {past && (
            <>
              <span aria-hidden>·</span>
              <span>{t('presets.lastRun', { time: formatSpan(past.seconds), song: formatDuration(past.songSeconds) })}</span>
            </>
          )}
          {missing > 0 && (
            <>
              <span aria-hidden>·</span>
              <span className="flex items-center gap-1.5 text-ink-2">
                <Download className="size-3" />
                {t('presets.needsDownload', { size: formatBytes(missing) })}
              </span>
            </>
          )}
        </p>
      </div>

      {options && (
        <div id="preset-options" className="mt-4 flex flex-col gap-4 border-t border-line pt-4 animate-[enter-row_200ms_var(--ease-out-expo)]">
          <div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-[13.5px] font-[560]">{t('settings.overlap')}</span>
              <Segmented<`${Overlap}`>
                size="sm"
                label={t('settings.overlap')}
                value={String(overlap) as `${Overlap}`}
                onChange={(v) => onOverlap(Number(v) as Overlap)}
                options={[
                  { value: '2', label: t('settings.overlapFast') },
                  { value: '4', label: t('settings.overlapDefault') },
                  { value: '8', label: t('settings.overlapMax') },
                ]}
              />
            </div>
            <p className="mt-1 text-[12.5px] text-ink-3">{t('settings.overlapHelp')}</p>
          </div>
          <div>
            <div className="flex items-center justify-between gap-4">
              <label htmlFor="run-tta" className="text-[13.5px] font-[560]">
                {t('settings.tta')}
              </label>
              <Switch id="run-tta" checked={tta} onCheckedChange={onTta} />
            </div>
            <p className="mt-1 text-[12.5px] text-ink-3">{t('settings.ttaHelp')}</p>
          </div>
        </div>
      )}
    </section>
  );
}
