import { isTauri } from './index';

/**
 * Updates, through the shell's updater plugin: it fetches the release
 * manifest (latest.json on the GitHub release), verifies the download against
 * the public key built into the app, swaps the app bundle and relaunches.
 * In a plain browser, `?update=1` stands in a fake release so the prompt can
 * be designed and tested against the mock engine.
 */

export interface UpdateInfo {
  version: string;
  current: string;
  notes: string | null;
  date: string | null;
}

export interface Pending {
  info: UpdateInfo;
  /** Download, verify and install; reports bytes as they arrive. */
  install: (onProgress: (received: number, total: number | null) => void) => Promise<void>;
}

/** Thrown when this build has no update endpoint (a dev build, or no git remote at build time). */
export class UpdatesNotConfigured extends Error {}

const MOCK_FLAG = 'auxiox-split.mock-updated';
const mockUpdate = () => typeof location !== 'undefined' && new URLSearchParams(location.search).has('update');

export const updatesSupported = () => isTauri() || mockUpdate();

export async function checkForUpdate(): Promise<Pending | null> {
  if (isTauri()) {
    const { check } = await import('@tauri-apps/plugin-updater');
    let update;
    try {
      update = await check({ timeout: 20_000 });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      // The plugin's EmptyEndpoints error: "Updater does not have any endpoints set."
      if (/does not have any endpoints/i.test(message)) throw new UpdatesNotConfigured(message);
      throw e instanceof Error ? e : new Error(message);
    }
    if (!update) return null;
    return {
      info: { version: update.version, current: update.currentVersion, notes: update.body ?? null, date: update.date ?? null },
      install: async (onProgress) => {
        let received = 0;
        let total: number | null = null;
        await update.downloadAndInstall((event) => {
          if (event.event === 'Started') total = event.data.contentLength ?? null;
          if (event.event === 'Progress') received += event.data.chunkLength;
          onProgress(received, total);
        });
      },
    };
  }

  if (!mockUpdate()) throw new UpdatesNotConfigured('updates need the desktop app');
  await new Promise((r) => setTimeout(r, 700));
  if (sessionStorage.getItem(MOCK_FLAG)) return null;
  return {
    info: {
      version: '0.1.1',
      current: '0.1.0',
      notes: 'Pick stems and quality instead of a preset list.\nModels table reads in one column.\nFixes a crash when a song had silent channels.',
      date: new Date().toISOString(),
    },
    install: async (onProgress) => {
      const total = 172_000_000;
      for (let received = 0; received < total; received += 6_400_000) {
        onProgress(received, total);
        await new Promise((r) => setTimeout(r, 80));
      }
      onProgress(total, total);
      sessionStorage.setItem(MOCK_FLAG, '1');
    },
  };
}

/** The app's own version (the one updates compare against); null outside the desktop app. */
export async function appVersion(): Promise<string | null> {
  if (!isTauri()) return null;
  const { getVersion } = await import('@tauri-apps/api/app');
  return getVersion();
}

export async function relaunch(): Promise<void> {
  if (isTauri()) {
    const { relaunch } = await import('@tauri-apps/plugin-process');
    await relaunch();
    return;
  }
  location.reload();
}
