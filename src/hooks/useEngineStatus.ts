import { useEngine } from '@/stores/engine';
import { useJobs, isActive } from '@/stores/jobs';

export type EngineStatus = 'starting' | 'ready' | 'busy' | 'error';

export function useEngineStatus(): { status: EngineStatus; activeCount: number; queuedCount: number } {
  const connection = useEngine((s) => s.connection);
  const activeCount = useJobs((s) => s.order.filter((id) => isActive(s.byId[id])).length);
  const queuedCount = useJobs((s) => s.order.filter((id) => s.byId[id].status === 'queued').length);
  const status: EngineStatus = connection !== 'ready' ? connection : activeCount ? 'busy' : 'ready';
  return { status, activeCount, queuedCount };
}
