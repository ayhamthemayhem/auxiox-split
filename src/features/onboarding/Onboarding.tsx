import { Check, Cpu } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { engine } from '@/api';
import { useModels, usePresets, useSystem, useUpdateSettings } from '@/api/queries';
import { StemBands } from '@/components/SplitBar';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useDownloads } from '@/stores/downloads';
import { useEngine } from '@/stores/engine';
import { useUiSettings } from '@/stores/settings';
import { formatBytes, formatMemory } from '@/lib/format';
import { osFamily } from '@/platform';
import { t } from '@/i18n';

const BACKEND: Record<string, string> = { mps: 'Metal (MPS)', mlx: 'MLX', 'cuda:0': 'CUDA', cpu: 'CPU' };

/** First run: detect hardware, recommend a preset, offer its models. */
export function Onboarding() {
  const onboarded = useUiSettings((s) => s.onboarded);
  const setOnboarded = useUiSettings((s) => s.setOnboarded);
  const connection = useEngine((s) => s.connection);
  const { data: system } = useSystem();
  const { data: presets } = usePresets();
  const { data: models } = useModels();
  const updateSettings = useUpdateSettings();
  const downloads = useDownloads((s) => s.active);
  const [phase, setPhase] = useState<'offer' | 'downloading'>('offer');
  const [open, setOpen] = useState(!onboarded);
  const titleRef = useRef<HTMLHeadingElement>(null);

  const device = system?.devices.find((d) => d.id === system.chosen_device);
  const gpu = system && system.chosen_device !== 'cpu';
  const recommended = presets?.find((p) => p.id === (gpu ? 'ultimate' : 'classic-4'));
  const needed = useMemo(
    () => (recommended && models ? recommended.model_ids.map((id) => models.find((m) => m.id === id)!).filter(Boolean) : []),
    [recommended, models],
  );
  const missing = needed.filter((m) => !m.installed);
  const total = missing.reduce((s, m) => s + m.size_bytes, 0);
  const allInstalled = needed.length > 0 && needed.every((m) => m.installed);
  const machine = { mac: t('rail.thisMac'), windows: t('rail.thisPc'), linux: t('rail.thisComputer') }[osFamily()];

  const finish = () => {
    if (recommended) updateSettings.mutate({ default_preset: recommended.id });
    setOnboarded(true);
    setOpen(false);
  };

  const start = () => {
    setPhase('downloading');
    for (const m of missing) {
      useDownloads.getState().update(m.id, { received: 0, total: m.size_bytes, error: null });
      void engine.downloadModel(m.id);
    }
  };

  useEffect(() => {
    if (phase === 'downloading' && allInstalled) {
      const timer = setTimeout(finish, 900);
      return () => clearTimeout(timer);
    }
  }, [phase, allInstalled]); // eslint-disable-line react-hooks/exhaustive-deps

  if (onboarded) return null;
  const detecting = connection !== 'ready' || !system || !recommended || !models;

  return (
    // Stand aside while the engine is down so its error and Restart stay reachable.
    <Dialog open={open && connection !== 'error'} onOpenChange={(o) => (o ? setOpen(true) : finish())}>
      <DialogContent
        aria-describedby="onboarding-desc"
        onOpenAutoFocus={(e) => {
          // Land on the title, not on "Choose later", so the primary reads as the primary.
          e.preventDefault();
          titleRef.current?.focus();
        }}
      >
        <div className="px-7 pb-6 pt-7">
          <DialogTitle ref={titleRef} tabIndex={-1} className="title outline-none">{t('onboarding.title', { machine })}</DialogTitle>
          <DialogDescription id="onboarding-desc" className="mt-1.5 text-[14px] leading-[21px] text-ink-2">
            {t('onboarding.body')}
          </DialogDescription>

          <div className="mt-6 rounded-lg border border-line bg-sunk p-4">
            <div className="flex items-center gap-3">
              <Cpu className="size-5 shrink-0 text-ink-3" strokeWidth={1.75} />
              {detecting ? (
                <div className="flex-1">
                  <div className="text-[13.5px] text-ink-2">{t('onboarding.detecting')}</div>
                  <div className="relative mt-2 h-1 overflow-hidden rounded-full bg-line">
                    <div className="absolute inset-y-0 w-1/3 animate-[sweep_1.2s_ease-in-out_infinite] bg-ink-3" />
                  </div>
                </div>
              ) : (
                <div className="min-w-0">
                  <div className="text-[14px] font-[580]">{device?.name}</div>
                  <div className="text-[12.5px] text-ink-3">
                    {[BACKEND[device?.id ?? ''], formatMemory(device?.memory_bytes ?? null)].filter(Boolean).join(' · ')}
                  </div>
                </div>
              )}
            </div>
          </div>

          {!detecting && recommended && (
            <div className="mt-5">
              <div className="flex items-baseline justify-between gap-4">
                <h3 className="text-[16px] font-[620]">
                  {gpu ? t('onboarding.recommendedGpu', { name: recommended.name }) : t('onboarding.recommendedCpu', { name: recommended.name })}
                </h3>
                <span className="text-[12.5px] text-ink-3">{t('presets.stemCount', { count: recommended.stems.length })}</span>
              </div>
              <StemBands stems={recommended.stems} className="mt-2 h-1.5" />
              <p className="mt-2.5 text-[13.5px] leading-[20px] text-ink-2">{gpu ? t('onboarding.whyGpu') : t('onboarding.whyCpu')}</p>

              <ul className="mt-4 flex flex-col divide-y divide-line rounded-lg border border-line">
                {needed.map((m) => {
                  const d = downloads[m.id];
                  const pct = d ? Math.floor((d.received / d.total) * 100) : m.installed ? 100 : 0;
                  return (
                    <li key={m.id} className="px-3.5 py-2.5">
                      <div className="flex items-center justify-between gap-3 text-[13px]">
                        <span className="min-w-0 truncate font-[540]">{m.name}</span>
                        <span className="nums shrink-0 text-ink-3">
                          {m.installed ? (
                            <span className="inline-flex items-center gap-1 text-ink-2">
                              <Check className="size-3.5 text-ok" strokeWidth={2.5} />
                              {t('models.installed')}
                            </span>
                          ) : d ? (
                            `${pct}%`
                          ) : (
                            formatBytes(m.size_bytes)
                          )}
                        </span>
                      </div>
                      {phase === 'downloading' && !m.installed && (
                        <div className="mt-2 h-1 overflow-hidden rounded-full bg-line">
                          <div className="h-full bg-heat transition-[width] duration-150" style={{ width: `${pct}%` }} />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line px-7 py-4">
          {phase === 'offer' ? (
            <>
              <Button variant="ghost" onClick={finish}>
                {t('onboarding.later')}
              </Button>
              <Button variant="primary" disabled={detecting} onClick={missing.length ? start : finish}>
                {missing.length ? t('onboarding.download', { size: formatBytes(total) }) : t('onboarding.start')}
              </Button>
            </>
          ) : (
            <Button variant={allInstalled ? 'primary' : 'secondary'} onClick={finish}>
              {allInstalled ? t('onboarding.start') : t('onboarding.background')}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
