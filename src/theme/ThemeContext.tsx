import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import { AppSettings, MorphismStyle } from '../types/models';
import { DEFAULT_APP_SETTINGS, loadAppSettings, saveAppSettings } from '../db/settingsRepo';
import { buildThemeTokens, ThemeTokens } from './morphisms';
import { setHapticsEnabledPreference } from '../utils/haptics';

interface ThemeContextValue {
  settings: AppSettings;
  tokens: ThemeTokens;
  previewMorphism: MorphismStyle | null;
  setPreviewMorphism: (style: MorphismStyle | null) => void;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  reloadSettings: () => Promise<void>;
  isReady: boolean;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [previewMorphism, setPreviewMorphism] = useState<MorphismStyle | null>(null);
  const [isReady, setIsReady] = useState(false);

  const reloadSettings = useCallback(async () => {
    const loaded = await loadAppSettings();
    setHapticsEnabledPreference(loaded.hapticsEnabled ?? true);
    setSettings(loaded);
    setIsReady(true);
  }, []);

  useEffect(() => {
    reloadSettings();
  }, [reloadSettings]);

  const updateSettings = useCallback(async (patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      setHapticsEnabledPreference(next.hapticsEnabled ?? true);
      saveAppSettings(next).catch(() => {});
      return next;
    });
  }, []);

  const tokens = useMemo(
    () =>
      buildThemeTokens(
        settings,
        systemScheme === 'dark',
        settings.themeMode,
        previewMorphism ?? undefined,
      ),
    [settings, systemScheme, previewMorphism],
  );

  const value = useMemo(
    () => ({
      settings,
      tokens,
      previewMorphism,
      setPreviewMorphism,
      updateSettings,
      reloadSettings,
      isReady,
    }),
    [settings, tokens, previewMorphism, updateSettings, reloadSettings, isReady],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
