import { useEngine } from '@/stores/engine';
import { useEngineStatus } from '@/hooks/useEngineStatus';
import { Tooltip } from './ui/tooltip';
import { cn } from '@/lib/cn';
import { t } from '@/i18n';

const DEVICE_SHORT: Record<string, string> = { mps: 'MPS', mlx: 'MLX', cpu: 'CPU', 'cuda:0': 'CUDA' };

export function EnginePill() {
  const { status, activeCount, queuedCount } = useEngineStatus();
  const system = useEngine((s) => s.system);
  const error = useEngine((s) => s.error);
  const device = system?.devices.find((d) => d.id === system.chosen_device);

  const label =
    status === 'starting'
      ? t('engine.starting')
      : status === 'error'
        ? t('engine.error')
        : status === 'busy'
          ? t('engine.busy', { count: activeCount + queuedCount })
          : t('engine.ready');

  const detail = device && (status === 'ready' || status === 'busy') ? `${device.name} · ${DEVICE_SHORT[device.id] ?? device.id}` : null;

  return (
    <div className="flex items-center gap-2">
      <Tooltip content={status === 'error' ? error : detail ?? label} side="bottom">
        <div
          role="status"
          aria-live="polite"
          className={cn(
            'flex h-7 items-center gap-2 rounded-full border px-3 text-[12.5px] font-[540]',
            status === 'error' ? 'border-danger/60 bg-danger-tint text-danger-text' : 'border-line bg-panel text-ink-2',
          )}
        >
          <span
            className={cn(
              'size-[7px] rounded-full',
              status === 'starting' && 'animate-[breathe_1.6s_ease-in-out_infinite] bg-ink-3',
              status === 'ready' && 'bg-ok',
              status === 'busy' && 'bg-straw',
              status === 'error' && 'bg-danger',
            )}
          />
          <span className="text-ink">{label}</span>
          {detail && <span className="hidden max-w-[220px] truncate text-ink-3 lg:inline">{detail}</span>}
        </div>
      </Tooltip>
    </div>
  );
}
