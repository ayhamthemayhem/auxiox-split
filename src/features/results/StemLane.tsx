import { FolderOpen, GripVertical } from 'lucide-react';
import { memo, useEffect, useRef } from 'react';
import WaveSurfer from 'wavesurfer.js';
import type { JobOutput, StemName } from '@/api/types';
import { encodeWav24 } from '@/api/mock/synth';
import { Slider } from '@/components/ui/slider';
import { Tooltip } from '@/components/ui/tooltip';
import { Button } from '@/components/ui/button';
import { reveal } from '@/lib/actions';
import { cn } from '@/lib/cn';
import { formatBytes } from '@/lib/format';
import { stemColor } from '@/lib/stems';
import { fileManagerName, isTauri, startNativeDrag } from '@/platform';
import { t } from '@/i18n';
import { gainToDb, type LaneState } from './mixer';

export const KEY_COL = 212;
export const ACTION_COL = 116;
export const LANE_HEIGHT = 76;

function resolveColor(stem: StemName) {
  const v = stemColor(stem).match(/var\((--[\w-]+)\)/)?.[1];
  return v ? getComputedStyle(document.documentElement).getPropertyValue(v).trim() : '#999';
}

/** wavesurfer.js draws the stem; playback lives in the Mixer. */
const Waveform = memo(function Waveform({ stem, peaks, duration, theme }: { stem: StemName; peaks: Float32Array; duration: number; theme: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const color = resolveColor(stem);
    const ws = WaveSurfer.create({
      container: ref.current,
      height: LANE_HEIGHT - 20,
      waveColor: color,
      progressColor: color,
      cursorWidth: 0,
      barWidth: 2,
      barGap: 1,
      barRadius: 1,
      barMinHeight: 1,
      peaks: [peaks],
      duration,
      interact: false,
      normalize: false,
      maxPeak: 0.9,
      hideScrollbar: true,
    });
    return () => ws.destroy();
  }, [stem, peaks, duration, theme]);
  return <div ref={ref} className="w-full" aria-hidden />;
});

function LaneToggle({ active, onClick, label, letter, tone }: { active: boolean; onClick: () => void; label: string; letter: string; tone: 'solo' | 'mute' }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      aria-label={label}
      title={label}
      className={cn(
        'stamp grid h-[22px] w-[26px] place-items-center rounded-[4px] border text-[11px] transition-colors duration-100',
        !active && 'border-line-strong text-ink-3 hover:border-ink-3 hover:text-ink',
        active && tone === 'solo' && 'border-straw-edge bg-straw text-straw-ink',
        active && tone === 'mute' && 'border-ink-3 bg-ink-3 text-ground',
      )}
    >
      {letter}
    </button>
  );
}

interface StemLaneProps {
  output: JobOutput;
  index: number;
  lane: LaneState;
  audible: boolean;
  peaks: Float32Array | undefined;
  samples: Float32Array | undefined;
  sampleRate: number;
  duration: number;
  theme: string;
  onLane: (patch: Partial<LaneState>) => void;
}

export function StemLane({ output, index, lane, audible, peaks, samples, sampleRate, duration, theme, onLane }: StemLaneProps) {
  const name = t(`stems.${output.stem}`);
  const fileName = output.path.split(/[\\/]/).pop() ?? output.path;
  const blobUrl = useRef<string | null>(null);

  useEffect(() => () => {
    if (blobUrl.current) URL.revokeObjectURL(blobUrl.current);
  }, []);

  const onDragStart = (e: React.DragEvent) => {
    if (isTauri()) {
      // The webview can't hand a real file to the OS; the shell's drag plugin does.
      e.preventDefault();
      void startNativeDrag(output.path);
      return;
    }
    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.setData('text/plain', output.path);
    if (samples) {
      blobUrl.current ??= URL.createObjectURL(encodeWav24(samples, sampleRate));
      e.dataTransfer.setData('DownloadURL', `audio/wav:${fileName.replace(/\.\w+$/, '.wav')}:${blobUrl.current}`);
      e.dataTransfer.setData('text/uri-list', blobUrl.current);
    }
  };

  return (
    <li className="grid border-b border-line last:border-b-0" style={{ gridTemplateColumns: `${KEY_COL}px minmax(0,1fr) ${ACTION_COL}px`, height: LANE_HEIGHT }}>
      <div className="flex flex-col justify-center gap-2.5 border-r border-line px-3.5">
        <div className="flex items-center gap-2.5">
          <span className="size-2.5 shrink-0 rounded-[2px]" style={{ background: stemColor(output.stem) }} aria-hidden />
          <span className={cn('stamp text-[11.5px] transition-colors', audible ? 'text-ink' : 'text-ink-3')}>{name}</span>
          <div className="ml-auto flex gap-1">
            <LaneToggle tone="solo" letter="S" active={lane.soloed} onClick={() => onLane({ soloed: !lane.soloed })} label={t('results.solo', { stem: name, key: index + 1 })} />
            <LaneToggle tone="mute" letter="M" active={lane.muted} onClick={() => onLane({ muted: !lane.muted })} label={t('results.mute', { stem: name })} />
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <Slider
            value={lane.volume}
            onChange={(v) => onLane({ volume: v })}
            min={0}
            max={1.41}
            step={0.01}
            label={t('results.volume', { stem: name })}
            color={stemColor(output.stem)}
            className="flex-1"
          />
          <span className="nums w-[40px] text-right text-[11.5px] text-ink-3" aria-hidden>
            {gainToDb(lane.volume)}
          </span>
        </div>
      </div>

      <div className={cn('relative flex items-center bg-lane px-0 transition-opacity duration-150', !audible && 'opacity-30')}>
        {peaks ? <Waveform stem={output.stem} peaks={peaks} duration={duration} theme={theme} /> : <div className="mx-3 h-px w-full bg-line" />}
      </div>

      <div className="flex items-center justify-end gap-0.5 border-l border-line px-2">
        <Tooltip content={t('results.dragHint', { file: fileName })}>
          <div
            draggable
            onDragStart={onDragStart}
            role="button"
            tabIndex={0}
            aria-label={t('results.dragLabel', { file: fileName })}
            className="flex h-8 cursor-grab select-none items-center gap-1 whitespace-nowrap rounded-md border border-line-strong bg-panel px-2 text-[12.5px] font-[560] text-ink-2 hover:border-ink-3 hover:text-ink active:cursor-grabbing"
          >
            <GripVertical className="size-3.5 shrink-0 text-ink-3" />
            <span className="nums">{formatBytes(output.size_bytes)}</span>
          </div>
        </Tooltip>
        <Tooltip content={t('common.reveal', { manager: fileManagerName() })}>
          <Button size="icon-sm" variant="ghost" onClick={() => void reveal(output.path)} aria-label={t('results.revealStem', { stem: name, manager: fileManagerName() })}>
            <FolderOpen />
          </Button>
        </Tooltip>
      </div>
    </li>
  );
}
