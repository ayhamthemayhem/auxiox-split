import { AlertTriangle, FolderOpen, Headphones, RotateCcw, X } from 'lucide-react';
import { useMemo } from 'react';
import { engine } from '@/api';
import type { Job, Preset } from '@/api/types';
import { JobBar } from '@/components/SplitBar';
import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/tooltip';
import { navigate } from '@/hooks/useRoute';
import { useJobs } from '@/stores/jobs';
import { useEngine } from '@/stores/engine';
import { reveal } from '@/lib/actions';
import { FORMAT_LABEL, formatEta, formatRelative } from '@/lib/format';
import { fileManagerName } from '@/platform';
import { toast } from '@/stores/toast';
import { cn } from '@/lib/cn';
import { t } from '@/i18n';

const RANK: Record<Job['status'], number> = { running: 0, downloading_models: 0, queued: 1, failed: 2, done: 2, cancelled: 2 };

function sortQueue(jobs: Job[]) {
  return [...jobs].sort((a, b) => {
    const r = RANK[a.status] - RANK[b.status];
    if (r) return r;
    if (RANK[a.status] < 2) return a.created_at.localeCompare(b.created_at);
    return (b.finished_at ?? b.created_at).localeCompare(a.finished_at ?? a.created_at);
  });
}

async function retry(job: Job, patch: Partial<Job> = {}) {
  const next = { ...job, ...patch };
  await engine.createJob({
    input_path: next.input_path,
    preset_id: next.preset_id,
    output_dir: next.output_dir,
    format: next.format,
    overlap: next.overlap,
    device: next.device,
    tta: next.tta,
  });
  await engine.deleteJob(job.id);
  useJobs.getState().remove(job.id);
}

function statusLine(job: Job, presetName: string, engineDown: boolean): { text: string; eta: string | null } {
  const p = job.progress;
  if (engineDown && (job.status === 'queued' || job.status === 'running' || job.status === 'downloading_models')) {
    return { text: t('queue.paused'), eta: p ? t('queue.step', { index: p.stage_index + 1, count: p.stage_count }) : null };
  }
  switch (job.status) {
    case 'queued':
      return { text: t('queue.queued'), eta: null };
    case 'downloading_models':
    case 'running': {
      if (!p) return { text: t('queue.starting'), eta: null };
      const step = t('queue.step', { index: p.stage_index + 1, count: p.stage_count });
      const eta = formatEta(p.eta_s);
      return { text: t('queue.stage', { stage: p.stage, percent: Math.floor(p.percent) }), eta: eta ? `${step} · ${eta}` : step };
    }
    case 'done':
      return { text: t('queue.done', { count: job.outputs.length, preset: presetName }), eta: job.finished_at ? formatRelative(job.finished_at) : null };
    case 'cancelled':
      return { text: t('queue.cancelled'), eta: null };
    case 'failed':
      return { text: job.error?.message ?? t('queue.failed'), eta: null };
  }
}

function JobRow({ job, preset }: { job: Job; preset: Preset | undefined }) {
  const presetName = preset?.name ?? job.preset_id;
  const engineDown = useEngine((s) => s.connection !== 'ready');
  const { text, eta } = statusLine(job, presetName, engineDown);
  const terminal = job.status === 'done' || job.status === 'failed' || job.status === 'cancelled';
  const cpuAvailable = useEngine((s) => s.system?.devices.some((d) => d.id === 'cpu' && d.available));

  const remove = async () => {
    await engine.deleteJob(job.id);
    useJobs.getState().remove(job.id);
  };

  return (
    <li
      className={cn(
        'grid grid-cols-[minmax(160px,1.1fr)_minmax(220px,2fr)_236px] items-center gap-x-6 gap-y-2 border-b border-line px-5 py-3.5 last:border-b-0 animate-[enter-row_220ms_var(--ease-out-expo)] max-[900px]:grid-cols-1',
        job.status === 'failed' && 'bg-danger-tint',
      )}
    >
      <div className="min-w-0">
        <div className="truncate text-[14px] font-[580]" title={job.input_path}>
          {job.track_name}
        </div>
        <div className="mt-0.5 truncate text-[12.5px] text-ink-3">
          {presetName} · {FORMAT_LABEL[job.format]}
          {job.tta ? ` · ${t('queue.tta')}` : ''}
        </div>
      </div>

      <div className="min-w-0">
        <JobBar job={job} stems={preset?.stems ?? []} />
        <div className="mt-1.5 flex items-baseline justify-between gap-3 text-[12.5px] leading-[17px]">
          <span className={cn('nums min-w-0 truncate', job.status === 'failed' ? 'text-danger-text' : 'text-ink-2')}>
            {job.status === 'failed' && <AlertTriangle className="mr-1.5 inline size-3.5 -translate-y-px" />}
            {text}
          </span>
          {eta && <span className="nums shrink-0 text-ink-3">{eta}</span>}
        </div>
        {job.status === 'failed' && job.error?.hint && <div className="mt-1 text-[12.5px] text-ink-2">{job.error.hint}</div>}
      </div>

      <div className="flex items-center justify-end gap-1.5">
        {!terminal && !engineDown && (
          <Button size="sm" variant="ghost" onClick={() => void engine.cancelJob(job.id)} aria-label={t('queue.cancelTrack', { track: job.track_name })}>
            <X />
            {t('queue.cancel')}
          </Button>
        )}
        {job.status === 'done' && (
          <>
            <Button size="sm" variant="secondary" onClick={() => navigate('results', job.id)}>
              <Headphones />
              {t('queue.audition')}
            </Button>
            <Tooltip content={t('common.reveal', { manager: fileManagerName() })}>
              <Button size="icon-sm" variant="ghost" onClick={() => void reveal(job.output_folder ?? job.output_dir)} aria-label={t('common.reveal', { manager: fileManagerName() })}>
                <FolderOpen />
              </Button>
            </Tooltip>
          </>
        )}
        {!engineDown && job.status === 'failed' && job.error?.error_code === 'OOM' && cpuAvailable && job.device !== 'cpu' && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              void retry(job, { device: 'cpu', overlap: 2, tta: false }).then(() => toast(t('queue.retriedCpu', { track: job.track_name })))
            }
          >
            {t('queue.retryCpu')}
          </Button>
        )}
        {!engineDown && (job.status === 'failed' || job.status === 'cancelled') && (
          <Button size="sm" variant={job.status === 'failed' ? 'ghost' : 'secondary'} onClick={() => void retry(job)}>
            <RotateCcw />
            {t('queue.retry')}
          </Button>
        )}
        {terminal && !engineDown && (
          <Tooltip content={t('queue.remove')}>
            <Button size="icon-sm" variant="ghost" onClick={() => void remove()} aria-label={t('queue.removeTrack', { track: job.track_name })}>
              <X />
            </Button>
          </Tooltip>
        )}
      </div>
    </li>
  );
}

export function Queue({ presets }: { presets: Preset[] }) {
  const byId = useJobs((s) => s.byId);
  const order = useJobs((s) => s.order);
  const loaded = useJobs((s) => s.loaded);
  const engineDown = useEngine((s) => s.connection === 'error');
  const device = useEngine((s) => s.system?.devices.find((d) => d.id === s.system?.chosen_device)?.name);
  const jobs = useMemo(() => sortQueue(order.map((id) => byId[id]).filter(Boolean)), [order, byId]);
  const finished = jobs.filter((j) => j.status === 'done' || j.status === 'cancelled');

  const clearFinished = async () => {
    for (const j of finished) {
      await engine.deleteJob(j.id);
      useJobs.getState().remove(j.id);
    }
  };

  return (
    <section aria-labelledby="queue-heading">
      <div className="mb-3 flex items-center justify-between">
        <h2 id="queue-heading" className="stamp text-ink-2">
          {t('queue.heading')}
          {jobs.length > 0 && <span className="nums ml-2 text-ink-3">{jobs.length}</span>}
        </h2>
        {finished.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => void clearFinished()}>
            {t('queue.clearFinished')}
          </Button>
        )}
      </div>
      {jobs.length === 0 ? (
        !loaded && !engineDown ? null : 
        <div className="rounded-lg border border-line px-5 py-6 text-[13.5px] text-ink-2">
          {t('queue.empty', { device: device ?? t('queue.thisMachine') })}
        </div>
      ) : (
        <ul className="overflow-hidden rounded-lg border border-line bg-panel">
          {jobs.map((job) => (
            <JobRow key={job.id} job={job} preset={presets.find((p) => p.id === job.preset_id)} />
          ))}
        </ul>
      )}
    </section>
  );
}
