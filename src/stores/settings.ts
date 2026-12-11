import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/**
 * UI-side settings. Engine-side settings (output dir, default preset, format,
 * device, overlap) live in the engine behind GET/PUT /settings; see
 * useEngineSettings. Theme, TTA default, onboarding and update preferences stay in the UI so
 * the API contract is unchanged.
 */
export type Theme = 'system' | 'light' | 'dark';

interface UiSettingsState {
  theme: Theme;
  tta: boolean;
  onboarded: boolean;
  /** Look for a new release on launch. */
  checkUpdates: boolean;
  /** A release the user chose to skip; the launch prompt stays quiet for it. */
  skippedVersion: string | null;
  setTheme: (theme: Theme) => void;
  setTta: (tta: boolean) => void;
  setOnboarded: (onboarded: boolean) => void;
  setCheckUpdates: (checkUpdates: boolean) => void;
  setSkippedVersion: (skippedVersion: string | null) => void;
}

export const useUiSettings = create<UiSettingsState>()(
  persist(
    (set) => ({
      theme: 'system',
      tta: false,
      onboarded: false,
      checkUpdates: true,
      skippedVersion: null,
      setTheme: (theme) => set({ theme }),
      setTta: (tta) => set({ tta }),
      setOnboarded: (onboarded) => set({ onboarded }),
      setCheckUpdates: (checkUpdates) => set({ checkUpdates }),
      setSkippedVersion: (skippedVersion) => set({ skippedVersion }),
    }),
    { name: 'auxiox-split.ui' },
  ),
);
