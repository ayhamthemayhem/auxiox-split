import { ArrowRight, FolderOpen } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { engine } from '@/api';
import { useEngineSettings, useModels, usePresets, useUpdateSettings } from '@/api/queries';
import type { Overlap } from '@/api/types';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/tooltip';
import { navigate } from '@/hooks/useRoute';
import { useEngineStatus } from '@/hooks/useEngineStatus';
import { useJobs } from '@/stores/jobs';
import { useStaging } from '@/stores/staging';
import { useUiSettings } from '@/stores/settings';
import { toast } from '@/stores/toast';
import { FORMAT_LABEL, shortPath } from '@/lib/format';
import { modKey, pickFolder } from '@/platform';
import { t } from '@/i18n';
import { DropField } from './DropField';
import { PresetPicker } from './PresetPicker';
import { Queue } from './Queue';

export function SeparateScreen() {
  const { data: presets = [] } = usePresets();
  const { data: models } = useModels();
  const { data: settings } = useEngineSettings();
  const updateSettings = useUpdateSettings();
  const files = useStaging((s) => s.files);
  const clear = useStaging((s) => s.clear);
  const ttaDefault = useUiSettings((s) => s.tta);
  const { status } = useEngineStatus();
  const jobsById = useJobs((s) => s.byId);
  const jobs = useMemo(() => Object.values(jobsById), [jobsById]);

  const [presetId, setPresetId] = useState<string | null>(null);
  const [overlap, setOverlap] = useState<Overlap | null>(null);
  const [tta, setTta] = useState<boolean | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const activePreset = presetId ?? settings?.default_preset ?? presets.find((p) => p.is_default)?.id ?? 'ultimate';
  const runOverlap = overlap ?? settings?.overlap ?? 4;
  const runTta = tta ?? ttaDefault;
  const ready = status === 'ready' || status === 'busy';

  const separate = async () => {
    if (!settings || !files.length || !ready) return;
    setSubmitting(true);
    try {
      for (const f of files) {
        await engine.createJob({
          input_path: f.path,
          preset_id: activePreset,
          output_dir: settings.output_dir,
          format: settings.format,
          overlap: runOverlap,
          device: settings.device,
          tta: runTta,
        });
      }
      clear();
      document.getElementById('queue-heading')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) {
      toast(t('separate.submitFailed', { reason: e instanceof Error ? e.message : String(e) }), 'danger');
    } finally {
      setSubmitting(false);
    }
  };

  // Cmd/Ctrl+Enter separates what's staged.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        void separate();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const changeFolder = async () => {
    if (!settings) return;
    const dir = await pickFolder(settings.output_dir);
    if (dir) updateSettings.mutate({ output_dir: dir });
    else navigate('settings');
  };

  const canSeparate = files.length > 0 && ready && !submitting && !!settings;
  const buttonLabel =
    status === 'starting'
      ? t('separate.waitEngine')
      : status === 'error'
        ? t('separate.engineStopped')
        : files.length
        ? t('separate.goCount', { count: files.length })
        : t('separate.go');

  return (
    <>
      <ScreenHeader title={t('nav.separate')} />
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[1240px] flex-col gap-7 px-8 pb-12 pt-6 max-[900px]:px-5">
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)] gap-5 max-[1100px]:grid-cols-1">
            <DropField className="min-h-[260px]" />
            {presets.length > 0 && settings ? (
              <PresetPicker
                presets={presets}
                models={models}
                jobs={jobs}
                device={settings.device}
                value={activePreset}
                onChange={setPresetId}
                defaultId={settings.default_preset}
                overlap={runOverlap}
                onOverlap={setOverlap}
                tta={runTta}
                onTta={setTta}
              />
            ) : status === 'error' ? (
              <p className="rounded-xl border border-line px-6 py-6 text-[13.5px] text-ink-2">{t('presets.unavailable')}</p>
            ) : (
              <div className="flex flex-col gap-4 rounded-xl border border-line bg-panel/60 px-6 py-5" aria-hidden>
                <span className="h-3.5 w-24 rounded-[2px] bg-line" />
                <span className="h-12 rounded-md bg-line/60" />
                <span className="h-12 rounded-md bg-line/60" />
                <span className="mt-2 h-3 rounded-[2px] bg-line" />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-y border-line py-4">
            <Tooltip content={settings?.output_dir ?? t('separate.folderUnknown')}>
              <button
                onClick={() => void changeFolder()}
                disabled={!settings}
                className="flex h-9 min-w-0 max-w-[340px] items-center gap-2 rounded-md border border-line bg-panel px-3 text-[13.5px] enabled:hover:border-line-strong enabled:hover:bg-panel-2 disabled:text-ink-3"
                aria-label={t('separate.outputFolder', { path: settings?.output_dir ?? '' })}
              >
                <FolderOpen className="size-4 shrink-0 text-ink-3" strokeWidth={1.75} />
                <span className="truncate font-[540]">{settings ? shortPath(settings.output_dir) : t('separate.folderUnknown')}</span>
              </button>
            </Tooltip>
            {settings && (
              <span className="text-[13px] text-ink-2">
                {FORMAT_LABEL[settings.format]}
                <span className="text-ink-3"> · {t('separate.sampleRateKept')}</span>
              </span>
            )}
            <div className="ml-auto flex items-center gap-3">
              {files.length > 0 && ready && <kbd className="nums font-sans text-[12.5px] text-ink-3">{modKey()}↵</kbd>}
              <Button size="lg" variant="primary" disabled={!canSeparate} onClick={() => void separate()}>
                {buttonLabel}
                {canSeparate && <ArrowRight />}
              </Button>
            </div>
          </div>

          <Queue presets={presets} />
        </div>
      </main>
    </>
  );
}
