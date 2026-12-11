/**
 * The UI's only door to the OS. In the Tauri shell these call the Rust
 * commands from the spec (get_engine_info, restart_engine, pick_files,
 * pick_folder, reveal_in_file_manager); in a plain browser they fall back to
 * web APIs so the UI can be developed against the mock engine.
 */

export interface PickedFile {
  path: string;
  name: string;
  size: number | null;
}

export const AUDIO_EXTENSIONS = ['mp3', 'm4a', 'flac', 'wav', 'aif', 'aiff', 'ogg'];

export const isTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const core = await import('@tauri-apps/api/core');
  return core.invoke<T>(cmd, args);
}

export type OsFamily = 'mac' | 'windows' | 'linux';

export function osFamily(): OsFamily {
  const hw = new URLSearchParams(location.search).get('hw');
  if (hw === 'nvidia') return 'windows';
  if (hw === 'cpu') return 'linux';
  const ua = navigator.userAgent;
  if (/Windows/i.test(ua)) return 'windows';
  if (/Linux/i.test(ua) && !/Android/i.test(ua)) return 'linux';
  return 'mac';
}

export const fileManagerName = (): string =>
  ({ mac: 'Finder', windows: 'Explorer', linux: 'Files' })[osFamily()];

export const modKey = (): string => (osFamily() === 'mac' ? '⌘' : 'Ctrl+');

export function isAudioName(name: string) {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return AUDIO_EXTENSIONS.includes(ext);
}

/** Browser files have no real path; the mock engine only needs a stable name. */
export function fileFromBrowser(file: File): PickedFile {
  return { path: `~/Music/${file.name}`, name: file.name, size: file.size };
}

export async function pickFiles(): Promise<PickedFile[]> {
  if (isTauri()) {
    const paths = await invoke<string[]>('pick_files');
    return paths.map(pickedFromPath);
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = AUDIO_EXTENSIONS.map((e) => `.${e}`).join(',');
    input.onchange = () => resolve([...(input.files ?? [])].filter((f) => isAudioName(f.name)).map(fileFromBrowser));
    input.oncancel = () => resolve([]);
    input.click();
  });
}

export async function pickFolder(current: string): Promise<string | null> {
  if (isTauri()) return invoke<string | null>('pick_folder');
  const picker = (window as unknown as { showDirectoryPicker?: () => Promise<{ name: string }> }).showDirectoryPicker;
  if (!picker) return null;
  try {
    const handle = await picker();
    const parent = current.replace(/[\\/][^\\/]*$/, '');
    return `${parent}/${handle.name}`;
  } catch {
    return null;
  }
}

/** Opens the shell's log folder; false in the browser preview. */
export async function openLogsFolder(): Promise<boolean> {
  if (!isTauri()) return false;
  await invoke('open_logs_folder');
  return true;
}

/** Returns false when the platform can't reveal files (browser preview). */
export async function revealInFileManager(path: string): Promise<boolean> {
  if (isTauri()) {
    await invoke('reveal_in_file_manager', { path });
    return true;
  }
  return false;
}

export interface EngineInfo {
  port: number;
  token: string;
  log_dir: string;
}

export async function getEngineInfo(): Promise<EngineInfo> {
  return invoke<EngineInfo>('get_engine_info');
}

/** The shell reports an unexpected engine exit at once (faster than a dropped socket). */
export function onEngineExit(handler: (message: string) => void): () => void {
  if (!isTauri()) return () => {};
  let off: (() => void) | null = null;
  let cancelled = false;
  void import('@tauri-apps/api/event').then(({ listen }) =>
    listen<{ code: number | null; message: string }>('engine://exited', (e) => handler(e.payload.message)).then((un) => {
      if (cancelled) un();
      else off = un;
    }),
  );
  return () => {
    cancelled = true;
    off?.();
  };
}

export interface FileDropHandlers {
  over: (active: boolean) => void;
  drop: (paths: string[]) => void;
}

/**
 * Tauri intercepts OS file drops before the page sees them, and hands over real paths.
 * Returns an unsubscribe function; a no-op in the browser (HTML5 drop events are used there).
 */
export function onNativeFileDrop(handlers: FileDropHandlers): () => void {
  if (!isTauri()) return () => {};
  let off: (() => void) | null = null;
  let cancelled = false;
  void import('@tauri-apps/api/webview').then(({ getCurrentWebview }) =>
    getCurrentWebview()
      .onDragDropEvent((e) => {
        const p = e.payload;
        if (p.type === 'enter' || p.type === 'over') handlers.over(true);
        else if (p.type === 'leave') handlers.over(false);
        else if (p.type === 'drop') {
          handlers.over(false);
          handlers.drop(p.paths);
        }
      })
      .then((un) => {
        if (cancelled) un();
        else off = un;
      }),
  );
  return () => {
    cancelled = true;
    off?.();
  };
}

export function pickedFromPath(path: string): PickedFile {
  return { path, name: path.split(/[\\/]/).pop() ?? path, size: null };
}

export async function restartEngineProcess(): Promise<void> {
  await invoke('restart_engine');
}

/** URL the webview can load a local stem from (Tauri asset protocol, scoped per file). */
export async function previewSrc(path: string): Promise<string> {
  await invoke('allow_preview', { paths: [path] });
  const core = await import('@tauri-apps/api/core');
  return core.convertFileSrc(path);
}

export async function notify(title: string, body: string) {
  if (isTauri()) {
    const n = await import('@tauri-apps/plugin-notification');
    let granted = await n.isPermissionGranted();
    if (!granted) granted = (await n.requestPermission()) === 'granted';
    if (granted) n.sendNotification({ title, body });
    return;
  }
  if (!('Notification' in window)) return;
  if (Notification.permission === 'default') await Notification.requestPermission();
  if (Notification.permission === 'granted') new Notification(title, { body, silent: false });
}

/**
 * Drag the real file on disk into Finder or a DAW. The shell starts a native drag session while the
 * mouse is still down (macOS); resolves false where the shell can't, so callers keep "Reveal".
 */
export async function startNativeDrag(path: string): Promise<boolean> {
  if (!isTauri()) return false;
  try {
    await invoke('start_drag', { path });
    return true;
  } catch {
    return false;
  }
}
