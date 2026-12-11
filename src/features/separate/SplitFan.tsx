import type { StemName } from '@/api/types';
import { STEM_ORDER, stemColor } from '@/lib/stems';
import { t } from '@/i18n';

/**
 * What the chosen preset will make of a song: one mixed waveform fanning out
 * into a lane per stem, in the same colours the Results mixer uses.
 */

const W = 340;
const H = 156;
const MIX_X0 = 6;
const MIX_X1 = 118;
const SPLIT_X = 134;
const LANE_X0 = 176;
const LANE_X1 = 256;

function shape(stem: StemName | 'mix', x: number): number {
  const s = Math.sin;
  switch (stem) {
    case 'mix':
      return 0.35 + 0.4 * Math.abs(s(x * 0.9) * s(x * 0.23)) + 0.25 * Math.abs(s(x * 2.7));
    case 'drums':
      return x % 4 < 1 ? 1 : x % 2 < 1 ? 0.55 : 0.18;
    case 'bass':
      return 0.55 + 0.2 * s(x * 0.8);
    case 'vocals':
      return (Math.floor(x / 6) % 3 === 2 ? 0.08 : 0.4 + 0.5 * Math.abs(s(x * 0.7)));
    case 'guitar':
      return 0.25 + 0.6 * Math.abs(s(x * 1.9));
    case 'piano':
      return 0.3 + 0.6 * Math.exp(-(x % 5) * 0.7);
    case 'other':
      return 0.3 + 0.12 * s(x * 0.3);
    case 'instrumental':
      return 0.45 + 0.35 * Math.abs(s(x * 1.3) * s(x * 0.31));
  }
}

export function SplitFan({ stems, presetId }: { stems: StemName[]; presetId: string }) {
  const ordered = [...stems].sort((a, b) => STEM_ORDER.indexOf(a) - STEM_ORDER.indexOf(b));
  const n = ordered.length;
  const top = n > 2 ? 12 : 44;
  const bottom = H - top;
  const laneY = (i: number) => (n === 1 ? H / 2 : top + ((bottom - top) * i) / (n - 1));
  const laneAmp = n > 4 ? 7 : n > 2 ? 9 : 12;

  const mixBars = [];
  for (let x = MIX_X0, i = 0; x <= MIX_X1; x += 4, i++) {
    const env = Math.min(1, (x - MIX_X0) / 18, (MIX_X1 - x) / 10 + 0.4);
    const h = Math.max(2, shape('mix', i) * 54 * env);
    mixBars.push(<rect key={x} x={x} y={H / 2 - h / 2} width={2} height={h} rx={1} fill="var(--ink-3)" />);
  }

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-auto w-full max-w-[340px]"
      role="img"
      aria-label={t('separate.fanLabel', { stems: ordered.map((s) => t(`stems.${s}`)).join(', ') })}
    >
      <g>{mixBars}</g>
      <circle cx={SPLIT_X} cy={H / 2} r={3} fill="var(--ink-2)" />
      <line x1={MIX_X1 + 4} y1={H / 2} x2={SPLIT_X} y2={H / 2} stroke="var(--line-strong)" strokeWidth={1.25} />
      <g key={presetId} className="animate-[fade_260ms_ease-out]">
        {ordered.map((stem, li) => {
          const y = laneY(li);
          const bars = [];
          for (let x = LANE_X0, i = 0; x <= LANE_X1; x += 4, i++) {
            const h = Math.max(1.5, shape(stem, i + li * 3) * laneAmp * 2);
            bars.push(<rect key={x} x={x} y={y - h / 2} width={2} height={h} rx={1} fill={stemColor(stem)} />);
          }
          return (
            <g key={stem}>
              <path
                d={`M ${SPLIT_X} ${H / 2} C ${SPLIT_X + 22} ${H / 2}, ${LANE_X0 - 26} ${y}, ${LANE_X0 - 6} ${y}`}
                fill="none"
                stroke="var(--line-strong)"
                strokeWidth={1.25}
              />
              {bars}
              <text
                x={LANE_X1 + 10}
                y={y + 3.5}
                fill="var(--ink-2)"
                style={{ fontSize: 10, fontWeight: 640, fontStretch: '76%', letterSpacing: '0.085em', textTransform: 'uppercase' }}
              >
                {t(`stems.${stem}`)}
              </text>
            </g>
          );
        })}
      </g>
    </svg>
  );
}
