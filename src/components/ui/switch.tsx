import * as SwitchPrimitive from '@radix-ui/react-switch';
import { cn } from '@/lib/cn';

interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  id?: string;
  label?: string;
  disabled?: boolean;
  className?: string;
}

export function Switch({ checked, onCheckedChange, id, label, disabled, className }: SwitchProps) {
  return (
    <SwitchPrimitive.Root
      id={id}
      checked={checked}
      onCheckedChange={onCheckedChange}
      aria-label={label}
      disabled={disabled}
      className={cn(
        'relative inline-flex h-[20px] w-[34px] shrink-0 items-center rounded-full border border-line-strong bg-sunk transition-colors duration-150 data-[state=checked]:border-straw-edge data-[state=checked]:bg-straw disabled:opacity-45',
        className,
      )}
    >
      <SwitchPrimitive.Thumb className="block size-[14px] translate-x-[2px] rounded-full bg-ink-2 shadow-[0_1px_2px_oklch(0_0_0/0.3)] transition-transform duration-200 ease-[var(--ease-out-expo)] data-[state=checked]:translate-x-[16px] data-[state=checked]:bg-straw-ink" />
    </SwitchPrimitive.Root>
  );
}
