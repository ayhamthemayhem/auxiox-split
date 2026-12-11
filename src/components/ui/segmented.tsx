import * as RadioGroup from '@radix-ui/react-radio-group';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
  title?: string;
}

interface SegmentedProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: SegmentOption<T>[];
  label: string;
  size?: 'sm' | 'md';
  className?: string;
}

/** A row of mutually exclusive options (radio group semantics, arrow-key navigation). */
export function Segmented<T extends string>({ value, onChange, options, label, size = 'md', className }: SegmentedProps<T>) {
  return (
    <RadioGroup.Root
      value={value}
      onValueChange={(v) => onChange(v as T)}
      aria-label={label}
      orientation="horizontal"
      className={cn('inline-flex rounded-md border border-line bg-sunk p-[3px]', className)}
    >
      {options.map((o) => (
        <RadioGroup.Item
          key={o.value}
          value={o.value}
          disabled={o.disabled}
          title={o.title}
          className={cn(
            'rounded-[4px] px-3 font-[540] text-ink-2 transition-colors duration-150 hover:text-ink disabled:opacity-40 disabled:hover:text-ink-2 data-[state=checked]:bg-panel-2 data-[state=checked]:text-ink data-[state=checked]:shadow-[0_1px_2px_oklch(0_0_0/0.18)] dark:data-[state=checked]:bg-line',
            size === 'sm' ? 'h-6 text-[12.5px]' : 'h-7 text-[13px]',
          )}
        >
          {o.label}
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  );
}
