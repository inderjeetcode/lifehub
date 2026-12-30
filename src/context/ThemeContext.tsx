import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { THEME_PRESETS, type ThemeMode, type ThemeTokens } from '../shared/constants.ts';
import { apiRequest } from '../lib/api.ts';

const GLASS_STORAGE_KEY = 'lh_glassmorphism_enabled';

function readStoredGlass(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(GLASS_STORAGE_KEY);
    if (raw === 'false') return false;
    if (raw === 'true') return true;
  } catch {
    // localStorage may be unavailable in restricted sandboxes
  }
  return true;
}

function writeStoredGlass(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(GLASS_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage quota / privacy errors
  }
}

interface ThemeContextValue {
  theme: ThemeTokens;
  effectiveDark: boolean;
  glassmorphismEnabled: boolean;
  setPreviewTheme: (next: Partial<ThemeTokens>) => void;
  toggleGlassmorphism: (enabled?: boolean, persistToServer?: boolean) => Promise<void>;
  applyPreset: (presetId: string) => void;
  saveTheme: (next?: ThemeTokens) => Promise<void>;
  resetTheme: () => Promise<void>;
  hydrateTheme: (serverTheme: Partial<ThemeTokens> | null) => void;
}

const DEFAULT_THEME: ThemeTokens = {
  themeMode: 'light',
  themePreset: 'ocean',
  glassmorphismEnabled: true,
  ...THEME_PRESETS[0]!.tokens,
};

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(255, 255, 255, ${alpha})`;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function isColorDark(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum < 0.45;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<ThemeTokens>(() => ({
    ...DEFAULT_THEME,
    glassmorphismEnabled: readStoredGlass(),
  }));
  const [systemDark, setSystemDark] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches,
  );

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const effectiveDark =
    theme.themeMode === 'dark'
      ? true
      : theme.themeMode === 'system'
        ? systemDark
        : theme.themeMode === 'custom'
          ? isColorDark(theme.backgroundColor)
          : false;

  const glassmorphismEnabled = theme.glassmorphismEnabled !== false;

  useEffect(() => {
    const root = document.documentElement;
    if (effectiveDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }

    root.setAttribute('data-glass', glassmorphismEnabled ? 'on' : 'off');
    writeStoredGlass(glassmorphismEnabled);

    const activePreset =
      theme.themeMode === 'dark'
        ? THEME_PRESETS.find((p) => p.id === theme.themePreset && p.mode === 'dark') ??
          THEME_PRESETS.find((p) => p.id === 'midnight')!
        : theme.themeMode === 'light'
          ? THEME_PRESETS.find((p) => p.id === theme.themePreset && p.mode === 'light') ??
            THEME_PRESETS[0]!
          : theme.themeMode === 'system'
            ? systemDark
              ? THEME_PRESETS.find((p) => p.id === 'midnight')!
              : THEME_PRESETS[0]!
            : null;

    const tokens = activePreset ? activePreset.tokens : theme;
    const darkActive = activePreset ? activePreset.mode === 'dark' : isColorDark(tokens.backgroundColor);

    root.style.setProperty('--lh-primary', tokens.primaryColor);
    root.style.setProperty('--lh-secondary', tokens.secondaryColor);
    root.style.setProperty('--lh-accent', tokens.accentColor);
    root.style.setProperty('--lh-bg', tokens.backgroundColor);

    root.style.setProperty('--lh-card-solid', tokens.cardColor);
    root.style.setProperty('--lh-sidebar-solid', tokens.sidebarColor);
    root.style.setProperty('--lh-border-solid', tokens.borderColor);

    if (glassmorphismEnabled) {
      const baseSurface = darkActive ? 0.56 : 0.54;
      root.style.setProperty('--lh-card', hexToRgba(tokens.cardColor, baseSurface));
      root.style.setProperty('--lh-surface-elevated', hexToRgba(tokens.cardColor, darkActive ? 0.78 : 0.76));
      root.style.setProperty('--lh-tile-bg', hexToRgba(tokens.cardColor, darkActive ? 0.44 : 0.46));
      root.style.setProperty('--lh-control-bg', hexToRgba(tokens.cardColor, darkActive ? 0.5 : 0.54));
      root.style.setProperty('--lh-control-hover', hexToRgba(tokens.cardColor, darkActive ? 0.7 : 0.82));
      root.style.setProperty('--lh-sidebar', hexToRgba(tokens.sidebarColor, darkActive ? 0.62 : 0.58));
      root.style.setProperty('--lh-header-bg', hexToRgba(tokens.sidebarColor, darkActive ? 0.62 : 0.6));
      root.style.setProperty('--lh-input-bg', hexToRgba(tokens.cardColor, darkActive ? 0.6 : 0.62));
      root.style.setProperty('--lh-surface-tooltip', hexToRgba(tokens.cardColor, darkActive ? 0.92 : 0.9));
      root.style.setProperty(
        '--lh-border',
        activePreset
          ? darkActive
            ? 'rgba(255, 255, 255, 0.15)'
            : 'rgba(255, 255, 255, 0.7)'
          : hexToRgba(tokens.borderColor, darkActive ? 0.55 : 0.72),
      );
      root.style.setProperty(
        '--lh-border-outer',
        darkActive ? 'rgba(2, 6, 23, 0.5)' : 'rgba(15, 23, 42, 0.08)',
      );
    } else {
      root.style.setProperty('--lh-card', tokens.cardColor);
      root.style.setProperty('--lh-surface-elevated', tokens.cardColor);
      root.style.setProperty('--lh-tile-bg', `color-mix(in srgb, ${tokens.backgroundColor} 55%, ${tokens.cardColor})`);
      root.style.setProperty('--lh-control-bg', tokens.cardColor);
      root.style.setProperty('--lh-control-hover', `color-mix(in srgb, ${tokens.primaryColor} ${darkActive ? '12%' : '8%'}, ${tokens.cardColor})`);
      root.style.setProperty('--lh-sidebar', tokens.sidebarColor);
      root.style.setProperty('--lh-header-bg', tokens.sidebarColor);
      root.style.setProperty('--lh-input-bg', tokens.cardColor);
      root.style.setProperty('--lh-surface-tooltip', tokens.cardColor);
      root.style.setProperty('--lh-border', tokens.borderColor);
      root.style.setProperty('--lh-border-outer', 'transparent');
    }

    root.style.setProperty('--lh-text', tokens.textColor);
    root.style.setProperty('--lh-text-muted', darkActive ? '#9aaac0' : '#4e5f75');
    root.style.setProperty('--lh-button', tokens.buttonColor);
    root.style.setProperty('--lh-button-text', isColorDark(tokens.buttonColor) ? '#ffffff' : '#0f172a');
  }, [theme, effectiveDark, systemDark, glassmorphismEnabled]);

  const setPreviewTheme = useCallback((next: Partial<ThemeTokens>) => {
    setTheme((prev) => ({ ...prev, ...next }));
  }, []);

  const toggleGlassmorphism = useCallback(
    async (enabled?: boolean, persistToServer = true) => {
      const nextVal = enabled !== undefined ? enabled : !(theme.glassmorphismEnabled !== false);
      setTheme((prev) => ({ ...prev, glassmorphismEnabled: nextVal }));
      writeStoredGlass(nextVal);
      if (persistToServer) {
        try {
          await apiRequest('/settings', {
            method: 'PATCH',
            body: JSON.stringify({ glassmorphismEnabled: nextVal }),
          });
        } catch {
          // Keep instant UI & localStorage preference even if signed out or offline
        }
      }
    },
    [theme.glassmorphismEnabled],
  );

  const applyPreset = useCallback((presetId: string) => {
    const preset = THEME_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setTheme((prev) => ({
      themeMode: preset.mode as ThemeMode,
      themePreset: preset.id,
      glassmorphismEnabled: prev.glassmorphismEnabled !== false,
      ...preset.tokens,
    }));
  }, []);

  const saveTheme = useCallback(
    async (next?: ThemeTokens) => {
      const payload = next ?? theme;
      writeStoredGlass(payload.glassmorphismEnabled !== false);
      await apiRequest('/settings', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      if (next) setTheme(next);
    },
    [theme],
  );

  const resetTheme = useCallback(async () => {
    setTheme(DEFAULT_THEME);
    writeStoredGlass(true);
    await apiRequest('/settings', {
      method: 'PATCH',
      body: JSON.stringify(DEFAULT_THEME),
    });
  }, []);

  const hydrateTheme = useCallback((serverTheme: Partial<ThemeTokens> | null) => {
    if (!serverTheme) return;
    setTheme((prev) => {
      const nextGlass =
        typeof serverTheme.glassmorphismEnabled === 'boolean'
          ? serverTheme.glassmorphismEnabled
          : prev.glassmorphismEnabled !== false;
      writeStoredGlass(nextGlass);
      return {
        ...prev,
        ...serverTheme,
        themeMode: (serverTheme.themeMode as ThemeMode) || prev.themeMode,
        glassmorphismEnabled: nextGlass,
      };
    });
  }, []);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        effectiveDark,
        glassmorphismEnabled,
        setPreviewTheme,
        toggleGlassmorphism,
        applyPreset,
        saveTheme,
        resetTheme,
        hydrateTheme,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
