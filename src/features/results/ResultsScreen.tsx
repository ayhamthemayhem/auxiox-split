import * as Menu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronDown, FolderOpen, Pause, Play, Repeat, RotateCcw, Volume2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { engine } from '@/api';
import { usePresets } from '@/api/queries';
import type { Job, OutputFormat, StemName } from '@/api/types';
import { ScreenHeader } from '@/components/ScreenHeader';
import { StemBands } from '@/components/SplitBar';
import { SplitFan } from '@/features/separate/SplitFan';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { Slider } from '@/components/ui/slider';
import { Tooltip } from '@/components/ui/tooltip';
import { navigate, useRoute } from '@/hooks/useRoute';
import { useResolvedTheme } from '@/hooks/useTheme';
import { useJobs } from '@/stores/jobs';
import { toast } from '@/stores/toast';
import { reveal } from '@/lib/actions';
import { cn } from '@/lib/cn';
import { FORMAT_LABEL, formatClock, formatDuration, formatRelative, formatSampleRate } from '@/lib/format';
import { sortStems, stemColor } from '@/lib/stems';
import { fileManagerName } from '@/platform';
import { t } from '@/i18n';
import type { LaneState, Source } from './mixer';
import { ACTION_COL, KEY_COL, LANE_HEIGHT, StemLane } from './StemLane';
import { useStemAudio, type StemAudio } from './useStemAudio';

const FORMATS: OutputFormat[] = ['wav24', 'wav16', 'flac', 'mp3_320'];

function useFinishedJobs() {
  const byId = useJobs((s) => s.byId);
  const order = useJobs((s) => s.order);
  return useMemo(
    () =>
      order
        .map((id) => byId[id])
        .filter((j): j is Job => !!j && j.status === 'done')
        .sort((a, b) => (b.finished_at ?? '').localeCompare(a.finished_at ?? '')),
    [byId, order],
  );
}

function tickStep(duration: number) {
  return duration <= 12 ? 1 : duration <= 30 ? 2 : duration <= 90 ? 5 : duration <= 240 ? 15 : 30;
}

/** Shared playhead, hover line and click/drag seeking across every lane. */
function Timeline({ audio, children, laneCount }: { audio: StemAudio; children: React.ReactNode; laneCount: number }) {
  const head = useRef<HTMLDivElement>(null);
  const hover = useRef<HTMLDivElement>(null);
  const hoverLabel = useRef<HTMLSpanElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const { mixer, duration } = audio;

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      if (head.current) head.current.style.left = `${(mixer.currentTime() / duration) * 100}%`;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [mixer, duration]);

  const timeAt = (clientX: number) => {
    const r = area.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * duration;
  };

  const step = tickStep(duration);
  const ticks = Array.from({ length: Math.floor(duration / step) + 1 }, (_, i) => i * step);

  return (
    <div className="relative">
      <div className="grid h-7 border-b border-line" style={{ gridTemplateColumns: `${KEY_COL}px minmax(0,1fr) ${ACTION_COL}px` }} aria-hidden>
        <div className="border-r border-line" />
        <div className="relative">
          {ticks.map((s) => (
            <span key={s} className="nums absolute top-0 flex h-full items-end pb-1 text-[11px] text-ink-3" style={{ left: `${(s / duration) * 100}%` }}>
              <span className="absolute bottom-0 h-1.5 w-px bg-line-strong" />
              <span className="ml-1.5">{formatDuration(s)}</span>
            </span>
          ))}
        </div>
        <div className="border-l border-line" />
      </div>

      {children}

      <div
        ref={area}
        className="absolute bottom-0 top-0 cursor-pointer touch-none"
        style={{ left: KEY_COL, right: ACTION_COL }}
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          mixer.seek(timeAt(e.clientX));
        }}
        onPointerMove={(e) => {
          const x = timeAt(e.clientX);
          if (hover.current && hoverLabel.current) {
            hover.current.style.left = `${(x / duration) * 100}%`;
            hover.current.style.opacity = '1';
            hoverLabel.current.textContent = formatClock(x);
          }
          if (dragging.current) mixer.seek(x);
        }}
        onPointerUp={() => (dragging.current = false)}
        onPointerLeave={() => {
          if (hover.current) hover.current.style.opacity = '0';
        }}
        role="slider"
        tabIndex={0}
        aria-label={t('results.position')}
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') mixer.seek(mixer.currentTime() + (e.shiftKey ? 5 : 1));
          if (e.key === 'ArrowLeft') mixer.seek(mixer.currentTime() - (e.shiftKey ? 5 : 1));
          if (e.key === 'Home') mixer.seek(0);
        }}
      >
        <div ref={hover} className="pointer-events-none absolute bottom-0 top-0 w-px bg-ink-3/60 opacity-0 transition-opacity duration-100">
          <span ref={hoverLabel} className="nums absolute left-1.5 top-1 rounded bg-panel-2 px-1 text-[11px] text-ink-2 dark:bg-line" />
        </div>
        <div ref={head} className="pointer-events-none absolute bottom-0 top-0 -ml-px w-[2px] bg-heat" style={{ left: 0 }}>
          <span className="absolute -left-[4px] top-0 size-0 border-x-[5px] border-t-[6px] border-x-transparent border-t-[var(--heat)]" />
        </div>
        <span className="sr-only">{t('results.laneCount', { count: laneCount })}</span>
      </div>
    </div>
  );
}

function Transport({ audio, source, onSource, playing, onToggle, loop, onLoop, master, onMaster, onReset, dirty }: {
  audio: StemAudio;
  source: Source;
  onSource: (s: Source) => void;
  playing: boolean;
  onToggle: () => void;
  loop: boolean;
  onLoop: () => void;
  master: number;
  onMaster: (v: number) => void;
  onReset: () => void;
  dirty: boolean;
}) {
  const clock = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      if (clock.current) clock.current.textContent = formatClock(audio.mixer.currentTime());
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [audio]);

  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-b border-line bg-panel px-4 py-3">
      <Tooltip content={t('results.playHint')}>
        <button
          onClick={onToggle}
          aria-label={playing ? t('results.pause') : t('results.play')}
          className="grid size-10 place-items-center rounded-md border border-straw-edge bg-straw text-straw-ink transition-colors hover:bg-straw-hover active:translate-y-px"
        >
          {playing ? <Pause className="size-[18px]" fill="currentColor" /> : <Play className="ml-0.5 size-[18px]" fill="currentColor" />}
        </button>
      </Tooltip>
      <div className="nums text-[15px] font-[560]">
        <span ref={clock}>0:00.0</span>
        <span className="text-ink-3"> / {formatClock(audio.duration)}</span>
      </div>
      <Segmented<Source>
        label={t('results.compare')}
        value={source}
        onChange={onSource}
        options={[
          { value: 'stems', label: t('results.stems') },
          { value: 'original', label: t('results.original'), disabled: !audio.mixer.hasOriginal },
        ]}
      />
      <Tooltip content={loop ? t('results.loopOn') : t('results.loopOff')}>
        <Button size="icon" variant="ghost" aria-pressed={loop} aria-label={t('results.loop')} onClick={onLoop} className={cn(loop && 'text-straw-text')}>
          <Repeat />
        </Button>
      </Tooltip>
      {dirty && (
        <Button size="sm" variant="ghost" onClick={onReset}>
          <RotateCcw />
          {t('results.resetMix')}
        </Button>
      )}
      <div className="ml-auto flex w-[180px] items-center gap-2.5">
        <Volume2 className="size-4 shrink-0 text-ink-3" />
        <Slider value={master} onChange={onMaster} label={t('results.master')} max={1} className="flex-1" />
      </div>
    </div>
  );
}

function ExportMenu({ job }: { job: Job }) {
  const run = async (format: OutputFormat) => {
    toast(t('results.exporting', { format: FORMAT_LABEL[format] }));
    try {
      await engine.exportJob(job.id, format);
      toast(t('results.exported', { count: job.outputs.length, format: FORMAT_LABEL[format] }));
    } catch (e) {
      toast(t('results.exportFailed', { reason: e instanceof Error ? e.message : String(e) }), 'danger');
    }
  };
  return (
    <Menu.Root>
      <Menu.Trigger asChild>
        <Button size="md" variant="secondary">
          {t('results.export')}
          <ChevronDown />
        </Button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={6} className="z-50 min-w-[200px] rounded-lg border border-line-strong bg-panel p-1 shadow-pop">
          <Menu.Label className="stamp px-2.5 pb-1 pt-1.5 text-ink-3">{t('results.exportAs')}</Menu.Label>
          {FORMATS.map((f) => (
            <Menu.Item
              key={f}
              onSelect={() => void run(f)}
              className="flex h-8 cursor-pointer items-center justify-between gap-3 rounded-md px-2.5 text-[13.5px] outline-none data-[highlighted]:bg-panel-2"
            >
              {FORMAT_LABEL[f]}
              {f === job.format && <span className="text-[12px] text-ink-3">{t('results.current')}</span>}
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

const freshLanes = (stems: StemName[]) => Object.fromEntries(stems.map((s) => [s, { volume: 1, muted: false, soloed: false }])) as Record<StemName, LaneState>;

function Mixdesk({ job }: { job: Job }) {
  const state = useStemAudio(job);
  const theme = useResolvedTheme();
  const outputs = useMemo(() => sortStems(job.outputs), [job.outputs]);
  const [lanes, setLanes] = useState(() => freshLanes(outputs.map((o) => o.stem)));
  const [source, setSource] = useState<Source>('stems');
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(true);
  const [master, setMaster] = useState(0.9);
  const audio = state.status === 'ready' ? state.audio : null;

  useEffect(() => {
    setLanes(freshLanes(outputs.map((o) => o.stem)));
    setSource('stems');
    setPlaying(false);
  }, [job.id, outputs]);

  useEffect(() => {
    if (!audio) return;
    audio.mixer.setMaster(master);
    audio.mixer.onEnded = () => setPlaying(false);
  }, [audio, master]);

  const setLane = useCallback(
    (stem: StemName, patch: Partial<LaneState>) => {
      setLanes((l) => ({ ...l, [stem]: { ...l[stem], ...patch } }));
      audio?.mixer.setLane(stem, patch);
    },
    [audio],
  );

  const toggle = useCallback(async () => {
    if (!audio) return;
    await audio.mixer.toggle();
    setPlaying(audio.mixer.playing);
  }, [audio]);

  const reset = () => {
    for (const o of outputs) setLane(o.stem, { volume: 1, muted: false, soloed: false });
  };

  // Space plays/pauses; 1–9 toggle solo on a stem; 0 clears every solo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, [contenteditable="true"]') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (el.closest('[role="dialog"], [role="menu"]')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        void toggle();
      } else if (/^Digit[1-9]$/.test(e.code)) {
        const o = outputs[Number(e.code.slice(5)) - 1];
        if (o) setLane(o.stem, { soloed: !lanes[o.stem]?.soloed });
      } else if (e.code === 'Digit0') {
        for (const o of outputs) setLane(o.stem, { soloed: false });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggle, outputs, lanes, setLane]);

  const anySolo = Object.values(lanes).some((l) => l.soloed);
  const dirty = Object.values(lanes).some((l) => l.muted || l.soloed || l.volume !== 1);

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-panel">
      {audio ? (
        <Transport
          audio={audio}
          source={source}
          onSource={(s) => {
            setSource(s);
            audio.mixer.setSource(s);
          }}
          playing={playing}
          onToggle={() => void toggle()}
          loop={loop}
          onLoop={() => {
            audio.mixer.setLoop(!loop);
            setLoop(!loop);
          }}
          master={master}
          onMaster={setMaster}
          onReset={reset}
          dirty={dirty}
        />
      ) : (
        <div className="flex h-[65px] items-center border-b border-line bg-panel px-4 text-[13px] text-ink-3">
          {state.status === 'error' ? <span className="text-danger-text">{t('results.loadFailed', { reason: state.message })}</span> : t('results.loading')}
        </div>
      )}

      {audio ? (
        <div className={cn('transition-opacity duration-150', source === 'original' && 'opacity-45')}>
          <Timeline audio={audio} laneCount={outputs.length}>
            <ul>
              {outputs.map((o, i) => {
                const lane = lanes[o.stem] ?? { volume: 1, muted: false, soloed: false };
                return (
                  <StemLane
                    key={o.stem}
                    output={o}
                    index={i}
                    lane={lane}
                    audible={!lane.muted && (!anySolo || lane.soloed)}
                    peaks={audio.peaks.get(o.stem)}
                    samples={audio.samples.get(o.stem)}
                    sampleRate={audio.sampleRate}
                    duration={audio.duration}
                    theme={theme}
                    onLane={(patch) => setLane(o.stem, patch)}
                  />
                );
              })}
            </ul>
          </Timeline>
        </div>
      ) : (
        // The lanes that are on their way: named and coloured from the job, the
        // centre line pulsing until the waveforms are decoded.
        <ul aria-hidden>
          <li className="h-7 border-b border-line" />
          {outputs.map((o, i) => (
            <li key={o.stem} className="grid border-b border-line last:border-b-0" style={{ gridTemplateColumns: `${KEY_COL}px 1fr ${ACTION_COL}px`, height: LANE_HEIGHT }}>
              <div className="flex items-center gap-2.5 border-r border-line px-3.5">
                <span className="size-2.5 shrink-0 rounded-[2px]" style={{ background: stemColor(o.stem) }} />
                <span className="stamp text-[11.5px] text-ink-3">{t(`stems.${o.stem}`)}</span>
              </div>
              <div className="flex items-center bg-lane px-3">
                <span
                  className={cn('h-0.5 w-full rounded-full opacity-40', state.status !== 'error' && 'animate-[breathe_1.6s_ease-in-out_infinite]')}
                  style={{ background: stemColor(o.stem), animationDelay: `${i * 120}ms` }}
                />
              </div>
              <div className="border-l border-line" />
            </li>
          ))}
        </ul>
      )}
      {audio?.synthetic && (
        <p className="border-t border-line px-4 py-2.5 text-[12.5px] text-ink-3">{t('results.syntheticNote', { duration: formatDuration(audio.duration) })}</p>
      )}
    </div>
  );
}

export function ResultsScreen() {
  const { id } = useRoute();
  const finished = useFinishedJobs();
  const { data: presets = [] } = usePresets();
  const markSeen = useJobs((s) => s.markSeen);
  const job = finished.find((j) => j.id === id) ?? finished[0];

  useEffect(() => {
    markSeen();
  }, [markSeen, job?.id]);

  if (!finished.length) {
    return (
      <>
        <ScreenHeader title={t('nav.results')} />
        <main className="flex flex-1 items-center justify-center px-8">
          <div className="flex max-w-[760px] items-center gap-12 max-[900px]:flex-col max-[900px]:items-start max-[900px]:gap-6">
            <div className="w-[300px] shrink-0 opacity-80">
              <SplitFan stems={['vocals', 'drums', 'bass', 'guitar', 'piano', 'other']} presetId="empty" />
            </div>
            <div className="max-w-[380px]">
            <h2 className="title">{t('results.emptyTitle')}</h2>
            <p className="mt-2 text-ink-2">{t('results.emptyBody')}</p>
            <Button className="mt-5" variant="secondary" onClick={() => navigate('separate')}>
              {t('results.emptyAction')}
            </Button>
            </div>
          </div>
        </main>
      </>
    );
  }

  const preset = presets.find((p) => p.id === job.preset_id);

  return (
    <>
      <ScreenHeader title={t('nav.results')} />
      <main className="flex min-h-0 flex-1">
        {finished.length > 1 && (
          <aside aria-label={t('results.listLabel')} className="w-[216px] shrink-0 overflow-y-auto border-r border-line py-4 max-[1100px]:hidden">
            <h2 className="stamp px-4 pb-2 text-ink-3">{t('results.listHeading')}</h2>
            <ul className="flex flex-col gap-0.5 px-2">
              {finished.map((j) => {
                const selected = j.id === job.id;
                const p = presets.find((x) => x.id === j.preset_id);
                return (
                  <li key={j.id}>
                    <button
                      onClick={() => navigate('results', j.id)}
                      aria-current={selected ? 'true' : undefined}
                      className={cn(
                        'flex w-full flex-col gap-2 rounded-md border px-3 py-2.5 text-left transition-colors',
                        selected ? 'border-line-strong bg-panel' : 'border-transparent hover:bg-panel/70',
                      )}
                    >
                      <span className="truncate text-[13.5px] font-[580]">{j.track_name}</span>
                      <StemBands stems={j.outputs.map((o) => o.stem)} className="h-1" />
                      <span className="text-[12px] text-ink-3">
                        {p?.name ?? j.preset_id} · {j.finished_at ? formatRelative(j.finished_at) : ''}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>
        )}

        <div className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[1320px] px-6 pb-12 pt-6 max-[900px]:px-4">
            <div className="mb-5 flex flex-wrap items-end gap-x-6 gap-y-3">
              <div className="min-w-0">
                <h2 className="display truncate">{job.track_name}</h2>
                <p className="nums mt-1 text-[13px] text-ink-2">
                  {preset?.name ?? job.preset_id} · {t('presets.stemCount', { count: job.outputs.length })} · {job.duration_s ? formatDuration(job.duration_s) : ''} ·{' '}
                  {formatSampleRate(job.sample_rate)} · {FORMAT_LABEL[job.format]}
                </p>
              </div>
              <div className="ml-auto flex items-center gap-2">
                <Button size="md" variant="ghost" onClick={() => void reveal(job.output_folder ?? job.output_dir)}>
                  <FolderOpen />
                  {t('common.reveal', { manager: fileManagerName() })}
                </Button>
                <ExportMenu job={job} />
              </div>
            </div>

            <Mixdesk key={job.id} job={job} />

            <p className="mt-4 flex items-center gap-2 text-[12.5px] text-ink-3">
              <Check className="size-3.5" />
              <span className="min-w-0 truncate" title={job.output_folder ?? ''}>
                {t('results.savedIn', { path: job.output_folder ?? job.output_dir })}
              </span>
            </p>
          </div>
        </div>
      </main>
    </>
  );
}
