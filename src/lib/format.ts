import type { OutputFormat } from '@/api/types';

export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(bytes >= 1e10 ? 0 : 1)} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  if (bytes >= 1e3) return `${Math.round(bytes / 1e3)} KB`;
  return `${bytes} B`;
}

export function formatMemory(bytes: number | null): string {
  if (!bytes) return '';
  return `${Math.round(bytes / 1024 ** 3)} GB`;
}

/** 3:58 */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

/** "41 s", "2 min 41 s", "14 min": how long something took. */
export function formatSpan(seconds: number): string {
  const s = Math.max(1, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return m >= 10 || s % 60 === 0 ? `${Math.round(s / 60)} min` : `${m} min ${s % 60} s`;
}

/** 1:02.4 — playback position with tenths. */
export function formatClock(seconds: number): string {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  return `${m}:${rest.toFixed(1).padStart(4, '0')}`;
}

/** "about 2 min left", "12 s left". */
export function formatEta(seconds: number | null): string | null {
  if (seconds == null || !Number.isFinite(seconds)) return null;
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} s left`;
  return `${Math.round(seconds / 60)} min left`;
}

export function formatRelative(iso: string, now = Date.now()): string {
  const diff = Math.round((now - new Date(iso).getTime()) / 1000);
  if (diff < 45) return 'just now';
  if (diff < 3600) return `${Math.round(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.round(diff / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export const FORMAT_LABEL: Record<OutputFormat, string> = {
  wav16: 'WAV 16-bit',
  wav24: 'WAV 24-bit',
  flac: 'FLAC',
  mp3_320: 'MP3 320',
};

export function formatSampleRate(sr: number | null) {
  if (!sr) return '';
  return `${(sr / 1000).toFixed(sr % 1000 ? 1 : 0)} kHz`;
}

/** Shorten a path for chips: keep the last two segments. */
export function shortPath(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  if (parts.length <= 3) return path;
  const sep = path.includes('\\') ? '\\' : '/';
  return `…${sep}${parts.slice(-2).join(sep)}`;
}
