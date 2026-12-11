import { fileManagerName, revealInFileManager } from '@/platform';
import { toast } from '@/stores/toast';
import { t } from '@/i18n';

/** Reveal a file or folder; in the browser preview, copy the path instead and say so. */
export async function reveal(path: string) {
  try {
    if (await revealInFileManager(path)) return;
    await navigator.clipboard?.writeText(path).catch(() => undefined);
    toast(t('reveal.browser', { manager: fileManagerName() }));
  } catch (e) {
    toast(t('reveal.failed', { manager: fileManagerName(), reason: e instanceof Error ? e.message : String(e) }), 'danger');
  }
}
