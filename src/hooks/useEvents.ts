import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { engine, isMock, mockEngine } from '@/api';
import { loadDemoAudio } from '@/api/mock/demoAudio';
import { qk } from '@/api/queries';
import { useEngine } from '@/stores/engine';
import { useJobs } from '@/stores/jobs';
import { useDownloads } from '@/stores/downloads';
import { notify, isTauri, onEngineExit, restartEngineProcess } from '@/platform';
import { t } from '@/i18n';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Poll /health until the engine answers (first launch can take a while). */
async function waitForEngine(timeoutMs = 60_000) {
  const until = Date.now() + timeoutMs;
  let delay = 250;
  while (Date.now() < until) {
    try {
      return await engine.health();
    } catch {
      // The mock reports a dead process at once; the shell would via the sidecar's exit.
      if (mockEngine()?.isCrashed) throw new Error(t('engine.crashed'));
      await sleep(delay);
      delay = Math.min(1500, delay * 1.5);
    }
  }
  throw new Error(t('engine.timeout'));
}

async function connect() {
  const { setReady, setError, setSystem } = useEngine.getState();
  try {
    const health = await waitForEngine();
    setReady(health.version);
    const [jobs, system] = await Promise.all([engine.jobs(), engine.system()]);
    useJobs.getState().setAll(jobs);
    setSystem(system);
    // Warm the newest result's demo audio so Results opens ready to play.
    const latest = jobs.filter((j) => j.status === 'done').sort((a, b) => (b.finished_at ?? '').localeCompare(a.finished_at ?? ''))[0];
    if (isMock() && latest) void loadDemoAudio(latest.track_name, latest.outputs.map((o) => o.stem));
  } catch (e) {
    // Only the authored lines reach the banner; transport errors ("Failed to fetch") never do.
    const authored = [t('engine.crashed'), t('engine.timeout')];
    const message = e instanceof Error && authored.includes(e.message) ? e.message : t('engine.crashed');
    setError(useEngine.getState().everReady ? message : t('engine.didntStart'));
  }
}

export async function restartEngine() {
  useEngine.getState().setStarting();
  if (isTauri()) await restartEngineProcess();
  else await mockEngine()?.restart();
  await connect();
}

/**
 * Owns the engine event stream (WebSocket in the shell, an emitter for the
 * mock), reconnects with backoff, and writes into the stores.
 */
export function useEvents() {
  const qc = useQueryClient();

  useEffect(() => {
    void connect();

    const off = engine.subscribe(
      (event) => {
        switch (event.type) {
          case 'job.status': {
            const prev = useJobs.getState().byId[event.job.id];
            useJobs.getState().upsert(event.job);
            if (event.job.status === 'done' && prev?.status !== 'done' && (document.hidden || !document.hasFocus())) {
              void notify(t('notify.doneTitle'), t('notify.doneBody', { track: event.job.track_name, count: event.job.outputs.length }));
            }
            if (event.job.status === 'downloading_models' || event.job.status === 'done') {
              void qc.invalidateQueries({ queryKey: qk.models });
            }
            break;
          }
          case 'job.progress':
            useJobs.getState().progress(event.job_id, event.progress);
            break;
          case 'model.download':
            if (event.done || event.error) {
              useDownloads.getState().finish(event.model_id);
              void qc.invalidateQueries({ queryKey: qk.models });
            } else {
              useDownloads.getState().update(event.model_id, {
                received: event.received_bytes,
                total: event.total_bytes,
                error: event.error,
              });
            }
            break;
          case 'log':
            if (import.meta.env.DEV) console.debug(`[engine] ${event.message}`);
            break;
        }
      },
      (state) => {
        if (state === 'open') {
          // Back after a drop: pick up anything that changed while we weren't listening.
          if (useEngine.getState().connection === 'ready') {
            void engine.jobs().then((jobs) => useJobs.getState().setAll(jobs)).catch(() => {});
          }
          return;
        }
        if (state !== 'reconnecting') return;
        // The socket dropped: if /health stops answering, the engine is gone.
        void engine.health().catch(() => useEngine.getState().setError(t('engine.crashed')));
      },
    );
    // The shell sees the process exit before the socket notices.
    const offExit = onEngineExit(() => useEngine.getState().setError(t('engine.crashed')));
    return () => {
      off();
      offExit();
    };
  }, [qc]);
}
