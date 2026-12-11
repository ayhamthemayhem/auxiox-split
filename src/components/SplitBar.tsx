import { useEffect, useRef, useState } from 'react';
import type { Job, StemName } from '@/api/types';
import { cn } from '@/lib/cn';
import { STEM_ORDER, stemColor } from '@/lib/stems';

/**
 * The split bar: Auxiox Split's signature. One bar per job that
 *  - previews a preset as its stem bands,
 *  - fills as one continuous heated bar, ticked per step, while the engine works,
 *  - splits into one tempering-colour band per stem when the job lands.
 */

interface BandsProps {
  stems: StemName[];
  className?: string;
  /** Animate from a single straw bar into bands (the moment a job finishes). */
  quench?: boolean;
}

export function StemBands({ stems, className, quench }: BandsProps) {
  const ordered = [...stems].sort((a, b) => STEM_ORDER.indexOf(a) - STEM_ORDER.indexOf(b));
  return (
    <div className={cn('flex h-2 w-full gap-[3px]', quench && 'animate-[part_520ms_var(--ease-out-expo)_both]', className)} aria-hidden>
      {ordered.map((stem, i) => (
        <span
          key={stem}
          className={cn('h-full flex-1 rounded-[2px]', quench && 'animate-[quench_640ms_ease-out_both]')}
          style={{ background: stemColor(stem), animationDelay: quench ? `${120 + i * 55}ms` : undefined }}
        />
      ))}
    </div>
  );
}

interface JobBarProps {
  job: Job;
  stems: StemName[];
  className?: string;
}

export function JobBar({ job, stems, className }: JobBarProps) {
  const prevStatus = useRef(job.status);
  const [quench, setQuench] = useState(false);

  useEffect(() => {
    if (job.status === 'done' && prevStatus.current !== 'done') setQuench(true);
    prevStatus.current = job.status;
  }, [job.status]);

  if (job.status === 'done') return <StemBands stems={stems} quench={quench} className={className} />;

  // While working, the bar is ONE continuous piece of steel with hairline step
  // ticks; it only parts into gapped stem bands when the job lands.
  const p = job.progress;
  const count = p?.stage_count ?? 1;
  const overall = p ? Math.min(1, (p.stage_index + p.percent / 100) / p.stage_count) : 0;

  return (
    <div
      className={cn('relative h-2 w-full overflow-hidden rounded-[2px]', job.status === 'failed' ? 'bg-danger/35' : 'bg-line', className)}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(overall * 100)}
    >
      <span
        className={cn(
          'absolute inset-y-0 left-0 transition-[width] duration-200 ease-linear',
          job.status === 'cancelled' ? 'bg-ink-3' : job.status === 'failed' ? 'bg-danger' : 'bg-heat',
        )}
        style={{ width: `${overall * 100}%` }}
      />
      {count > 1 &&
        Array.from({ length: count - 1 }, (_, i) => (
          <span key={i} className="absolute inset-y-0 w-px bg-panel" style={{ left: `${((i + 1) / count) * 100}%` }} aria-hidden />
        ))}
    </div>
  );
}
