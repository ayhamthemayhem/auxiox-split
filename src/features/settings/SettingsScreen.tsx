import { useEffect, useMemo, useState } from 'react';
import * as RadioGroup from '@radix-ui/react-radio-group';
import { Check, FolderOpen, RefreshCw, RotateCw, ScrollText } from 'lucide-react';
import type { ReactNode } from 'react';
import { useEngineSettings, usePresets, useSystem, useUpdateSettings } from '@/api/queries';
import type { DeviceId, OutputFormat, Overlap } from '@/api/types';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { Switch } from '@/components/ui/switch';
import { restartEngine } from '@/hooks/useEvents';
import { useEngine } from '@/stores/engine';
import { useUiSettings, type Theme } from '@/stores/settings';
import { useUpdate } from '@/stores/update';
import { updatesSupported } from '@/platform/updater';
import { reveal } from '@/lib/actions';
import { cn } from '@/lib/cn';
import { FORMAT_LABEL, formatMemory } from '@/lib/format';
import { pickFolder, getEngineInfo, isTauri, openLogsFolder } from '@/platform';
import { toast } from '@/stores/toast';
import { t } from '@/i18n';
import { PresetAxes } from '@/features/separate/PresetPicker';
import { stemTiers } from '@/features/separate/presetTiers';

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-line pt-5 first:border-t-0 first:pt-0">
      <h2 className="stamp text-ink-2">{title}</h2>
      <div className="mt-1 flex flex-col">{children}</div>
    </section>
  );
}

function Row({ label, help, htmlFor, children }: { label: string; help?: ReactNode; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,260px)_minmax(0,1fr)] items-start gap-x-10 gap-y-2 py-4 max-[760px]:grid-cols-1">
      <div>
        <label htmlFor={htmlFor} className="text-[14px] font-[580]">
          {label}
        </label>
        {help && <p className="mt-1 text-[12.5px] leading-[18px] text-ink-3">{help}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function UpdatesGroup() {
  const checkUpdates = useUiSettings((s) => s.checkUpdates);
  const setCheckUpdates = useUiSettings((s) => s.setCheckUpdates);
  const state = useUpdate((s) => s.state);
  const check = useUpdate((s) => s.check);
  const setPrompt = useUpdate((s) => s.setPrompt);
  const current = useUpdate((s) => s.current);
  const engineVersion = useEngine((s) => s.version);

  const status = (() => {
    switch (state.kind) {
      case 'checking':
        return <span className="text-ink-3">{t('update.checking')}</span>;
      case 'current':
        return (
          <span className="flex items-center gap-1.5 text-ink-2">
            <Check className="size-3.5 text-ok" strokeWidth={2.5} />
            {t('update.current')}
          </span>
        );
      case 'unconfigured':
        return <span className="text-ink-3">{t('update.unconfigured')}</span>;
      case 'available':
      case 'downloading':
      case 'restarting':
        return (
          <Button size="sm" variant="primary" onClick={() => setPrompt(true)}>
            {t('update.availableAction', { version: state.info.version })}
          </Button>
        );
      case 'failed':
        return state.info ? (
          <Button size="sm" variant="primary" onClick={() => setPrompt(true)}>
            {t('update.availableAction', { version: state.info.version })}
          </Button>
        ) : (
          <span className="text-danger-text">{t('update.checkFailed', { reason: state.message })}</span>
        );
      default:
        return null;
    }
  })();

  return (
    <Group title={t('settings.updates')}>
      <Row label={t('settings.checkUpdates')} help={t('settings.checkUpdatesHelp')} htmlFor="check-updates">
        <Switch id="check-updates" checked={checkUpdates} onCheckedChange={setCheckUpdates} />
      </Row>
      <Row label={t('settings.latest')} help={t('settings.youHave', { version: current ?? engineVersion ?? '—' })}>
        <div className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-2 text-[13.5px]">
          <Button onClick={() => void check({ manual: true })} disabled={state.kind === 'checking' || state.kind === 'downloading' || state.kind === 'restarting'}>
            <RefreshCw className={cn(state.kind === 'checking' && 'animate-spin')} />
            {t('update.checkNow')}
          </Button>
          <span aria-live="polite" className="min-w-0">
            {status}
          </span>
        </div>
      </Row>
    </Group>
  );
}

const DEVICE_LABEL: Record<Exclude<DeviceId, 'auto'>, string> = { mps: 'MPS', mlx: 'MLX', cpu: 'CPU', 'cuda:0': 'CUDA' };

export function SettingsScreen() {
  const { data: settings } = useEngineSettings();
  const { data: presets = [] } = usePresets();
  const { data: system } = useSystem();
  const update = useUpdateSettings();
  const ui = useUiSettings();
  const version = useEngine((s) => s.version);

  const tiers = useMemo(() => stemTiers(presets), [presets]);
  const auto = system?.devices.find((d) => d.id === system.chosen_device);
  // The shell knows the real log folder; the browser preview shows where it would be.
  const [shellLogDir, setShellLogDir] = useState<string | null>(null);
  useEffect(() => {
    if (isTauri()) void getEngineInfo().then((i) => setShellLogDir(i.log_dir)).catch(() => {});
  }, []);
  const logsDir =
    shellLogDir ??
    (system?.os.startsWith('macOS')
      ? '~/Library/Logs/com.auxiox.split'
      : system?.os.startsWith('Windows')
        ? '%LOCALAPPDATA%\\com.auxiox.split\\logs'
        : '~/.local/share/com.auxiox.split/logs');
  const openLogs = async () => {
    if (!(await openLogsFolder())) await reveal(logsDir);
  };

  const changeFolder = async () => {
    if (!settings) return;
    const dir = await pickFolder(settings.output_dir);
    if (dir) update.mutate({ output_dir: dir });
    else toast(t('settings.folderBrowser'));
  };

  return (
    <>
      <ScreenHeader title={t('nav.settings')} />
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[880px] flex-col gap-8 px-8 pb-16 pt-7 max-[900px]:px-5">
          <Group title={t('settings.output')}>
            <Row label={t('settings.folder')} help={t('settings.folderHelp')}>
              <div className="flex items-center gap-2">
                <div className="flex h-8 min-w-0 flex-1 items-center rounded-md border border-line bg-sunk px-3 text-[13.5px]">
                  <span className="truncate" title={settings?.output_dir}>
                    {settings?.output_dir ?? '…'}
                  </span>
                </div>
                <Button onClick={() => void changeFolder()}>
                  <FolderOpen />
                  {t('settings.change')}
                </Button>
              </div>
            </Row>
            <Row label={t('settings.format')} help={t('settings.formatHelp')}>
              {settings && (
                <Segmented<OutputFormat>
                  label={t('settings.format')}
                  value={settings.format}
                  onChange={(format) => update.mutate({ format })}
                  options={(['wav16', 'wav24', 'flac', 'mp3_320'] as OutputFormat[]).map((f) => ({ value: f, label: FORMAT_LABEL[f] }))}
                />
              )}
            </Row>
          </Group>

          <Group title={t('settings.separation')}>
            <Row label={t('settings.defaultPreset')} help={t('settings.defaultPresetHelp')}>
              {settings && tiers.length > 0 && (
                <div className="max-w-[440px]">
                  <PresetAxes tiers={tiers} value={settings.default_preset} onChange={(default_preset) => update.mutate({ default_preset })} compact />
                </div>
              )}
            </Row>
            <Row label={t('settings.overlap')} help={t('settings.overlapHelp')}>
              {settings && (
                <Segmented<`${Overlap}`>
                  label={t('settings.overlap')}
                  value={String(settings.overlap) as `${Overlap}`}
                  onChange={(v) => update.mutate({ overlap: Number(v) as Overlap })}
                  options={[
                    { value: '2', label: t('settings.overlapFast') },
                    { value: '4', label: t('settings.overlapDefault') },
                    { value: '8', label: t('settings.overlapMax') },
                  ]}
                />
              )}
            </Row>
            <Row label={t('settings.tta')} help={t('settings.ttaHelp')} htmlFor="tta">
              <Switch id="tta" checked={ui.tta} onCheckedChange={ui.setTta} />
            </Row>
          </Group>

          <Group title={t('settings.hardware')}>
            <Row label={t('settings.device')} help={t('settings.deviceHelp')}>
              {settings && system && (
                <RadioGroup.Root
                  value={settings.device}
                  onValueChange={(v) => update.mutate({ device: v as DeviceId })}
                  aria-label={t('settings.device')}
                  className="flex flex-col overflow-hidden rounded-lg border border-line"
                >
                  {[{ id: 'auto' as const, name: t('settings.deviceAuto', { device: auto?.name ?? '' }), memory_bytes: null, available: true, reason: null }, ...system.devices].map((d) => (
                    <RadioGroup.Item
                      key={d.id}
                      value={d.id}
                      disabled={!d.available}
                      className={cn(
                        'flex items-center gap-3 border-b border-line px-3.5 py-2.5 text-left last:border-b-0 disabled:cursor-not-allowed',
                        settings.device === d.id ? 'bg-straw-tint' : 'bg-panel enabled:hover:bg-panel-2',
                      )}
                    >
                      <span
                        className={cn(
                          'grid size-4 shrink-0 place-items-center rounded-full border',
                          settings.device === d.id ? 'border-straw-edge' : 'border-line-strong',
                          !d.available && 'opacity-50',
                        )}
                      >
                        <RadioGroup.Indicator className="size-2 rounded-full bg-straw-edge dark:bg-straw" />
                      </span>
                      <span className={cn('min-w-0 flex-1', !d.available && 'text-ink-3')}>
                        <span className="text-[13.5px] font-[560]">
                          {d.id === 'auto' ? t('settings.auto') : DEVICE_LABEL[d.id]}
                          {d.id === 'mlx' && <span className="stamp ml-2 text-ink-3">{t('settings.experimental')}</span>}
                        </span>
                        <span className="block truncate text-[12.5px] text-ink-3">
                          {d.available ? [d.name, formatMemory(d.memory_bytes)].filter(Boolean).join(' · ') : d.reason}
                        </span>
                      </span>
                    </RadioGroup.Item>
                  ))}
                </RadioGroup.Root>
              )}
            </Row>
          </Group>

          <Group title={t('settings.appearance')}>
            <Row label={t('settings.theme')}>
              <Segmented<Theme>
                label={t('settings.theme')}
                value={ui.theme}
                onChange={ui.setTheme}
                options={[
                  { value: 'system', label: t('settings.themeSystem') },
                  { value: 'light', label: t('settings.themeLight') },
                  { value: 'dark', label: t('settings.themeDark') },
                ]}
              />
            </Row>
          </Group>

          {updatesSupported() && <UpdatesGroup />}

          <Group title={t('settings.troubleshooting')}>
            <Row label={t('settings.logs')} help={logsDir}>
              <Button onClick={() => void openLogs()}>
                <ScrollText />
                {t('settings.openLogs')}
              </Button>
            </Row>
            <Row label={t('settings.engine')} help={t('settings.engineHelp', { version: version ?? '—', os: system ? `${system.os} (${system.arch})` : '—' })}>
              <Button onClick={() => void restartEngine()}>
                <RotateCw />
                {t('engine.restart')}
              </Button>
            </Row>
          </Group>
        </div>
      </main>
    </>
  );
}
