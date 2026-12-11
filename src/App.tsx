import { AlertTriangle, RotateCw } from 'lucide-react';
import { useEffect } from 'react';
import { Rail } from '@/components/Rail';
import { Toaster } from '@/components/Toaster';
import { Button } from '@/components/ui/button';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ModelsScreen } from '@/features/models/ModelsScreen';
import { Onboarding } from '@/features/onboarding/Onboarding';
import { UpdatePrompt, useLaunchUpdateCheck } from '@/features/update/UpdatePrompt';
import { ResultsScreen } from '@/features/results/ResultsScreen';
import { SeparateScreen } from '@/features/separate/SeparateScreen';
import { SettingsScreen } from '@/features/settings/SettingsScreen';
import { restartEngine, useEvents } from '@/hooks/useEvents';
import { navigate, useRoute } from '@/hooks/useRoute';
import { useApplyTheme } from '@/hooks/useTheme';
import { useDrag } from '@/stores/drag';
import { useEngine } from '@/stores/engine';
import { useJobs } from '@/stores/jobs';
import { useStaging } from '@/stores/staging';
import { toast } from '@/stores/toast';
import { fileFromBrowser, isAudioName, pickFiles, onNativeFileDrop, pickedFromPath } from '@/platform';
import { t } from '@/i18n';

/** The whole window accepts audio drops; anything dropped lands on Separate. */
function useWindowDrop() {
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes('Files');
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      useDrag.getState().set(true);
    };
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) useDrag.getState().set(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      useDrag.getState().set(false);
      const all = [...(e.dataTransfer?.files ?? [])];
      const audio = all.filter((f) => isAudioName(f.name));
      if (audio.length) {
        useStaging.getState().add(audio.map(fileFromBrowser));
        navigate('separate');
      }
      if (audio.length < all.length) toast(t('separate.skipped', { count: all.length - audio.length }));
    };
    // In the shell, OS drops arrive as real paths through Tauri instead of HTML5 events.
    const offNative = onNativeFileDrop({
      over: (active) => useDrag.getState().set(active),
      drop: (paths) => {
        const audio = paths.filter(isAudioName);
        if (audio.length) {
          useStaging.getState().add(audio.map(pickedFromPath));
          navigate('separate');
        }
        if (audio.length < paths.length) toast(t('separate.skipped', { count: paths.length - audio.length }));
      },
    });
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      offNative();
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, []);
}

/** Cmd/Ctrl+O opens files from anywhere. */
function useOpenShortcut() {
  useEffect(() => {
    const onKey = async (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        const files = await pickFiles();
        if (files.length) {
          useStaging.getState().add(files);
          navigate('separate');
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

function EngineDown() {
  const connection = useEngine((s) => s.connection);
  const error = useEngine((s) => s.error);
  const hasQueue = useJobs((s) => s.order.length > 0);
  if (connection !== 'error') return null;
  return (
    <div role="alert" className="flex items-center gap-3 border-b border-danger/40 bg-danger-tint px-8 py-2.5 text-[13.5px] max-[900px]:px-5">
      <AlertTriangle className="size-4 shrink-0 text-danger-text" />
      <span className="min-w-0 flex-1">
        <span className="font-[580] text-danger-text">{error ?? t('engine.crashed')}</span>
        <span className="text-ink-2"> {hasQueue ? t('engine.queueSafe') : t('engine.restartToBegin')}</span>
      </span>
      <Button size="sm" variant="secondary" onClick={() => void restartEngine()}>
        <RotateCw />
        {t('engine.restart')}
      </Button>
    </div>
  );
}

export function App() {
  useEvents();
  useApplyTheme();
  useWindowDrop();
  useOpenShortcut();
  useLaunchUpdateCheck();
  const { screen } = useRoute();

  return (
    <TooltipProvider delayDuration={350}>
      <div className="grid h-full grid-cols-[208px_minmax(0,1fr)] max-[900px]:grid-cols-[60px_minmax(0,1fr)]">
        <Rail />
        <div className="flex min-h-0 min-w-0 flex-col">
          <EngineDown />
          {screen === 'separate' && <SeparateScreen />}
          {screen === 'results' && <ResultsScreen />}
          {screen === 'models' && <ModelsScreen />}
          {screen === 'settings' && <SettingsScreen />}
        </div>
      </div>
      <Onboarding />
      <UpdatePrompt />
      <Toaster />
    </TooltipProvider>
  );
}
