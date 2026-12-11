import { ArrowRight, Info } from 'lucide-react';
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { formatBytes } from '@/lib/format';
import { updatesSupported } from '@/platform/updater';
import { useJobs } from '@/stores/jobs';
import { useUiSettings } from '@/stores/settings';
import { useUpdate } from '@/stores/update';
import { t } from '@/i18n';

/** Once per launch, a few seconds in: ask for the latest release and offer it if it's new and not skipped. */
export function useLaunchUpdateCheck() {
  useEffect(() => {
    const ui = useUiSettings.getState();
    if (!updatesSupported() || !ui.checkUpdates) return;
    const timer = setTimeout(async () => {
      await useUpdate.getState().check({ manual: false });
      const { state } = useUpdate.getState();
      const { skippedVersion, onboarded } = useUiSettings.getState();
      if (state.kind === 'available' && state.info.version !== skippedVersion && onboarded) useUpdate.getState().setPrompt(true);
    }, 2500);
    return () => clearTimeout(timer);
  }, []);
}

function releasedOn(iso: string | null) {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function UpdatePrompt() {
  const state = useUpdate((s) => s.state);
  const open = useUpdate((s) => s.prompt);
  const setPrompt = useUpdate((s) => s.setPrompt);
  const install = useUpdate((s) => s.install);
  const skip = useUiSettings((s) => s.setSkippedVersion);
  const active = useJobs((s) => s.order.filter((id) => ['queued', 'running'].includes(s.byId[id]?.status ?? '')).length);

  const info = 'info' in state ? state.info : null;
  const working = state.kind === 'downloading' || state.kind === 'restarting';
  if (!info) return null;

  const date = releasedOn(info.date);
  const pct = state.kind === 'downloading' && state.total ? Math.min(100, (state.received / state.total) * 100) : null;

  return (
    <Dialog open={open} onOpenChange={(o) => !working && setPrompt(o)}>
      <DialogContent
        className="p-6"
        onEscapeKeyDown={(e) => working && e.preventDefault()}
        onInteractOutside={(e) => working && e.preventDefault()}
      >
        <DialogTitle className="title">{t('update.title', { version: info.version })}</DialogTitle>
        <DialogDescription className="nums mt-1 text-[13.5px] text-ink-2">
          {date ? t('update.subtitleDated', { current: info.current, date }) : t('update.subtitle', { current: info.current })}
        </DialogDescription>

        {info.notes && (
          <div className="mt-5">
            <h3 className="stamp text-ink-3">{t('update.notes')}</h3>
            <div className="mt-2 max-h-[200px] overflow-y-auto whitespace-pre-line rounded-lg border border-line bg-sunk px-4 py-3 text-[13.5px] leading-[20px] text-ink">
              {info.notes}
            </div>
          </div>
        )}

        {active > 0 && !working && (
          <p className="mt-4 flex gap-2 text-[13px] leading-[19px] text-ink-2">
            <Info className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
            {t('update.jobsResume', { count: active })}
          </p>
        )}

        {working && (
          <div className="mt-5" role="status">
            <div
              className="relative h-2 overflow-hidden rounded-[2px] bg-line"
              role="progressbar"
              aria-label={t('update.downloadLabel', { version: info.version })}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct == null ? undefined : Math.round(pct)}
            >
              {pct == null && state.kind !== 'restarting' ? (
                <span className="absolute inset-y-0 w-1/3 animate-[sweep_1.2s_ease-in-out_infinite] bg-heat" />
              ) : (
                <span className="absolute inset-y-0 left-0 bg-heat transition-[width] duration-150 ease-linear" style={{ width: `${pct ?? 100}%` }} />
              )}
            </div>
            <p className="nums mt-2 text-[12.5px] text-ink-3">
              {state.kind === 'restarting'
                ? t('update.restarting')
                : state.total
                  ? t('update.progress', { received: formatBytes(state.received), total: formatBytes(state.total) })
                  : t('update.downloading')}
            </p>
          </div>
        )}

        {state.kind === 'failed' && <p className="mt-4 text-[13px] leading-[19px] text-danger-text">{t('update.failed', { reason: state.message })}</p>}

        <div className="mt-6 flex items-center gap-2">
          {!working && (
            <Button
              variant="ghost"
              className="-ml-3"
              onClick={() => {
                skip(info.version);
                setPrompt(false);
              }}
            >
              {t('update.skip')}
            </Button>
          )}
          <div className="ml-auto flex items-center gap-2">
            {!working && (
              <Button variant="secondary" onClick={() => setPrompt(false)}>
                {t('update.later')}
              </Button>
            )}
            <Button variant="primary" disabled={working} onClick={() => void install()} autoFocus>
              {state.kind === 'failed' ? t('update.retry') : working ? t('update.installing') : t('update.install')}
              {!working && <ArrowRight />}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
