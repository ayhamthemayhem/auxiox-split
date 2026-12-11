import { X } from 'lucide-react';
import { useToast } from '@/stores/toast';
import { cn } from '@/lib/cn';
import { t } from '@/i18n';

export function Toaster() {
  const toasts = useToast((s) => s.toasts);
  const dismiss = useToast((s) => s.dismiss);
  return (
    <div aria-live="polite" className="pointer-events-none fixed bottom-5 right-5 z-50 flex flex-col items-end gap-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={cn(
            'pointer-events-auto flex max-w-[420px] items-start gap-3 rounded-lg border bg-panel py-2.5 pl-3.5 pr-2 text-[13px] leading-[18px] shadow-pop animate-[enter-row_200ms_var(--ease-out-expo)]',
            toast.tone === 'danger' ? 'border-danger/60 text-danger-text' : 'border-line-strong text-ink',
          )}
        >
          <span className="py-0.5">{toast.message}</span>
          <button
            onClick={() => dismiss(toast.id)}
            aria-label={t('common.dismiss')}
            className="rounded p-1 text-ink-3 hover:bg-panel-2 hover:text-ink"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
