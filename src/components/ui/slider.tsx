import * as SliderPrimitive from '@radix-ui/react-slider';
import { cn } from '@/lib/cn';

interface SliderProps {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  label: string;
  /** Fill colour; defaults to ink. */
  color?: string;
  disabled?: boolean;
  className?: string;
}

export function Slider({ value, onChange, min = 0, max = 1, step = 0.01, label, color, disabled, className }: SliderProps) {
  return (
    <SliderPrimitive.Root
      className={cn('relative flex h-5 touch-none select-none items-center data-[disabled]:opacity-40', className)}
      value={[value]}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      onValueChange={([v]) => onChange(v)}
      aria-label={label}
    >
      <SliderPrimitive.Track className="relative h-[3px] grow overflow-hidden rounded-full bg-line-strong">
        <SliderPrimitive.Range className="absolute h-full rounded-full" style={{ background: color ?? 'var(--ink-2)' }} />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        aria-label={label}
        className="block size-3.5 rounded-full border-2 border-ground bg-ink shadow-[0_1px_3px_oklch(0_0_0/0.35)] transition-transform duration-150 hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      />
    </SliderPrimitive.Root>
  );
}
