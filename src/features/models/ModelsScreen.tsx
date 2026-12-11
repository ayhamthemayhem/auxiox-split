import { ArrowDown, ArrowUp, Check, Download, FolderOpen, Info, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { engine, mockOptions, isMock } from '@/api';
import { MODEL_CACHE_DIR } from '@/api/mock/catalog';
import { qk, useModels, usePresets } from '@/api/queries';
import type { ModelInfo } from '@/api/types';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { Tooltip } from '@/components/ui/tooltip';
import { useDownloads } from '@/stores/downloads';
import { toast } from '@/stores/toast';
import { reveal } from '@/lib/actions';
import { cn } from '@/lib/cn';
import { formatBytes } from '@/lib/format';
import { useEngineStatus } from '@/hooks/useEngineStatus';
import { fileManagerName } from '@/platform';
import { t } from '@/i18n';

type Filter = 'all' | 'installed' | 'available';
type SortKey = 'name' | 'size';

function ModelAction({ model, presetNames }: { model: ModelInfo; presetNames: string[] }) {
  const qc = useQueryClient();
  const progress = useDownloads((s) => s.active[model.id]);
  const [confirming, setConfirming] = useState(false);

  if (progress) {
    const pct = Math.floor((progress.received / progress.total) * 100);
    return (
      <div className="w-[150px]" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={t('models.downloading', { name: model.name })}>
        <div className="h-1.5 overflow-hidden rounded-full bg-line">
          <div className="h-full bg-heat transition-[width] duration-150" style={{ width: `${pct}%` }} />
        </div>
        <div className="nums mt-1 text-[12px] text-ink-3">
          {t('models.progress', { received: formatBytes(progress.received), total: formatBytes(progress.total) })}
        </div>
      </div>
    );
  }

  if (!model.installed) {
    return (
      <Button
        size="sm"
        variant="secondary"
        onClick={() => {
          useDownloads.getState().update(model.id, { received: 0, total: model.size_bytes, error: null });
          void engine.downloadModel(model.id).catch((e: unknown) => {
            useDownloads.getState().finish(model.id);
            toast(t('models.downloadFailed', { name: model.name, reason: e instanceof Error ? e.message : String(e) }), 'danger');
          });
        }}
      >
        <Download />
        {t('models.download')}
      </Button>
    );
  }

  if (confirming) {
    return (
      <div className="flex items-center gap-1.5">
        <Button
          size="sm"
          variant="danger"
          autoFocus
          onClick={async () => {
            await engine.deleteModel(model.id);
            await qc.invalidateQueries({ queryKey: qk.models });
            toast(t('models.deleted', { name: model.name, size: formatBytes(model.size_bytes) }));
          }}
        >
          {t('models.confirmDelete', { size: formatBytes(model.size_bytes) })}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setConfirming(false)} onKeyDown={(e) => e.key === 'Escape' && setConfirming(false)}>
          {t('common.cancel')}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <span className="flex items-center gap-1.5 text-[13px] text-ink-2">
        <Check className="size-3.5 text-ok" strokeWidth={2.5} />
        {t('models.installed')}
      </span>
      <Tooltip content={presetNames.length ? t('models.deleteUsed', { presets: presetNames.join(', ') }) : t('models.delete')}>
        <Button size="icon-sm" variant="ghost" onClick={() => setConfirming(true)} aria-label={t('models.deleteModel', { name: model.name })}>
          <Trash2 />
        </Button>
      </Tooltip>
    </div>
  );
}

function SortHeader({ label, k, sort, onSort, className }: { label: string; k: SortKey; sort: [SortKey, 1 | -1]; onSort: (k: SortKey) => void; className?: string }) {
  const active = sort[0] === k;
  return (
    <th scope="col" aria-sort={active ? (sort[1] === 1 ? 'ascending' : 'descending') : 'none'} className={className}>
      <button onClick={() => onSort(k)} className={cn('stamp inline-flex items-center gap-1 hover:text-ink', active ? 'text-ink-2' : 'text-ink-3')}>
        {label}
        {active && (sort[1] === 1 ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
      </button>
    </th>
  );
}

export function ModelsScreen() {
  const { data: models } = useModels();
  const { status } = useEngineStatus();
  // A disabled query (engine still starting) is pending but not loading; both mean "no list yet".
  const pending = models === undefined;
  const { data: presets = [] } = usePresets();
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<[SortKey, 1 | -1]>(['name', 1]);
  const cacheDir = isMock() ? MODEL_CACHE_DIR[mockOptions.profile] : t('models.cacheDir');

  const rows = useMemo(() => {
    const list = (models ?? []).filter((m) => (filter === 'all' ? true : filter === 'installed' ? m.installed : !m.installed));
    return list.sort((a, b) => (sort[0] === 'size' ? a.size_bytes - b.size_bytes : a.name.localeCompare(b.name)) * sort[1]);
  }, [models, filter, sort]);

  const installed = (models ?? []).filter((m) => m.installed);
  const used = installed.reduce((s, m) => s + m.size_bytes, 0);
  const onSort = (k: SortKey) => setSort(([sk, dir]) => (sk === k ? [k, dir === 1 ? -1 : 1] : [k, 1]));

  return (
    <>
      <ScreenHeader title={t('nav.models')} />
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[1240px] px-8 pb-12 pt-6 max-[900px]:px-5">
          <div className="mb-5 flex flex-wrap items-center gap-x-6 gap-y-3">
            <div>
              {pending ? (
                <p className="flex h-[22px] items-center" aria-hidden>
                  <span className="h-3 w-56 rounded-[2px] bg-line" />
                </p>
              ) : (
                <p className="nums text-[15px] font-[580]">
                  {t('models.summary', { installed: installed.length, total: models.length, size: formatBytes(used) })}
                </p>
              )}
              <p className="mt-0.5 text-[12.5px] text-ink-3">{cacheDir}</p>
            </div>
            <Button size="sm" variant="ghost" onClick={() => void reveal(cacheDir)}>
              <FolderOpen />
              {t('common.reveal', { manager: fileManagerName() })}
            </Button>
            <Segmented<Filter>
              className="ml-auto"
              label={t('models.filter')}
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: t('models.all') },
                { value: 'installed', label: t('models.installedFilter') },
                { value: 'available', label: t('models.available') },
              ]}
            />
          </div>

          <div className="overflow-x-auto rounded-lg border border-line bg-panel">
            <table className="w-full min-w-[920px] border-collapse text-left">
              <thead>
                <tr className="h-10 border-b border-line">
                  <SortHeader label={t('models.colModel')} k="name" sort={sort} onSort={onSort} className="pl-5" />
                  <th scope="col" className="stamp w-[15%] text-ink-3">{t('models.colUsedBy')}</th>
                  <SortHeader label={t('models.colSize')} k="size" sort={sort} onSort={onSort} className="w-[8%] text-right" />
                  <th scope="col" className="stamp w-[11%] pl-6 text-ink-3">{t('models.colLicense')}</th>
                  <th scope="col" className="stamp w-[14%] text-ink-3">{t('models.colSource')}</th>
                  <th scope="col" className="w-[170px] pr-5">
                    <span className="sr-only">{t('models.colStatus')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {pending && status === 'error' && (
                  <tr>
                    <td colSpan={6} className="px-5 py-8 text-[13.5px] text-ink-2">
                      {t('models.unavailable')}
                    </td>
                  </tr>
                )}
                {pending &&
                  status !== 'error' &&
                  Array.from({ length: 4 }, (_, i) => (
                    <tr key={i} className="h-[88px] border-b border-line last:border-b-0" aria-hidden>
                      <td colSpan={6} className="px-5">
                        <div className="h-3 w-48 rounded-[2px] bg-line" />
                        <div className="mt-2.5 h-2.5 w-[46%] rounded-[2px] bg-line/60" />
                      </td>
                    </tr>
                  ))}
                {rows.map((m) => {
                  const presetNames = m.used_by.map((id) => presets.find((p) => p.id === id)?.name ?? id);
                  return (
                    <tr key={m.id} className="border-b border-line align-top last:border-b-0 hover:bg-panel-2/50">
                      <td className="py-3.5 pl-5 pr-8">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <span className="text-[14px] font-[580]">{m.name}</span>
                          <span className="text-[12.5px] text-ink-3">{m.role}</span>
                        </div>
                        <p className="mt-1 max-w-[62ch] text-pretty text-[13px] leading-[18px] text-ink-2">{m.notes}</p>
                        <div className="mt-1 max-w-[340px] truncate text-[12px] text-ink-3" title={m.filename}>
                          {m.filename}
                        </div>
                      </td>
                      <td className="py-3.5 pr-4 text-[13px] text-ink-2">{presetNames.length ? presetNames.join(', ') : <span className="text-ink-3">{t('models.unused')}</span>}</td>
                      <td className="nums py-3.5 text-right text-[13px]">{formatBytes(m.size_bytes)}</td>
                      <td className="py-3.5 pl-6 pr-4 text-[13px]">
                        {m.license === 'Unverified' ? (
                          <Tooltip content={t('models.unverifiedHint')}>
                            <span className="inline-flex items-center gap-1 text-ink-2 underline decoration-dotted underline-offset-[3px]">
                              {t('models.unverified')}
                              <Info className="size-3 text-ink-3" />
                            </span>
                          </Tooltip>
                        ) : (
                          <span className="text-ink-2">{m.license}</span>
                        )}
                      </td>
                      <td className="py-3.5 pr-4 text-[13px] leading-[18px]">
                        {m.source_url ? (
                          <a href={m.source_url} target="_blank" rel="noreferrer" className="text-ink-2 underline hover:text-ink">
                            {m.source}
                          </a>
                        ) : (
                          <span className="text-ink-2">{m.source}</span>
                        )}
                      </td>
                      <td className="py-3 pr-5">
                        <div className="flex min-h-7 items-center justify-end">
                          <ModelAction model={m} presetNames={presetNames} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {!pending && rows.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-5 py-8 text-[13.5px] text-ink-2">
                      {filter === 'installed' ? t('models.noneInstalled') : t('models.allInstalled')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="mt-4 max-w-[80ch] text-[12.5px] leading-[18px] text-ink-3">{t('models.footnote')}</p>
        </div>
      </main>
    </>
  );
}
