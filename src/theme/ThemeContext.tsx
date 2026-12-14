import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import React, { createContext, useContext, useEffect, useState } from 'react';
import { View } from 'react-native';

export type ThemeId = 'stardew_dark' | 'pure_dark' | 'light' | 'matcha_forest';

export interface AppPalette {
  bg: string;
  card: string;
  cardInner: string;
  line: string;
  text: string;
  muted: string;
  coral: string;
  green: string;
  blue: string;
  yellow: string;
  danger: string;
  onAccent: string;
}

export interface ThemeOption {
  id: ThemeId;
  label: string;
  subtitle: string;
  isDark: boolean;
  colors: AppPalette;
}

export const STARDEW_DARK_PALETTE: AppPalette = {
  bg: '#1B1220',
  card: 'rgba(43, 30, 43, 0.96)',
  cardInner: '#37263A',
  line: 'rgba(245, 184, 65, 0.22)',
  text: '#FFF8EC',
  muted: '#D8C3B0',
  coral: '#F5B841',
  green: '#6EE7B7',
  blue: '#7DD3FC',
  yellow: '#FBBF24',
  danger: '#FF967D',
  onAccent: '#15100F',
};

export const PURE_DARK_PALETTE: AppPalette = {
  bg: '#000000',
  card: 'rgba(16, 16, 20, 0.97)',
  cardInner: '#1C1C22',
  line: 'rgba(255,255,255,0.11)',
  text: '#F6F5F8',
  muted: '#B4B4C2',
  coral: '#FF6B4A',
  green: '#4ADE80',
  blue: '#60A5FA',
  yellow: '#FBBF24',
  danger: '#FF967D',
  onAccent: '#15100F',
};

export const LIGHT_PALETTE: AppPalette = {
  bg: '#FAF6EE',
  card: 'rgba(255, 255, 255, 0.94)',
  cardInner: '#F1EAE0',
  line: 'rgba(120, 90, 58, 0.16)',
  text: '#2B2118',
  muted: '#66523F',
  coral: '#B94727',
  green: '#1F6B43',
  blue: '#2F639F',
  yellow: '#8A5A00',
  danger: '#B42318',
  onAccent: '#FFFFFF',
};

export const MATCHA_FOREST_PALETTE: AppPalette = {
  bg: '#0A1F16',
  card: 'rgba(18, 42, 31, 0.96)',
  cardInner: '#173527',
  line: 'rgba(74, 222, 128, 0.18)',
  text: '#ECFDF5',
  muted: '#A9CCB6',
  coral: '#4ADE80',
  green: '#34D399',
  blue: '#38BDF8',
  yellow: '#FBBF24',
  danger: '#FF967D',
  onAccent: '#07130D',
};

export const THEME_OPTIONS: ThemeOption[] = [
  {
    id: 'stardew_dark',
    label: '🌾 Stardew Night',
    subtitle: 'Berry wood, warm gold and farmhouse dusk',
    isDark: true,
    colors: STARDEW_DARK_PALETTE,
  },
  {
    id: 'pure_dark',
    label: '🌙 Midnight Farm',
    subtitle: 'True black OLED with harvest coral',
    isDark: true,
    colors: PURE_DARK_PALETTE,
  },
  {
    id: 'light',
    label: '☀️ Parchment Day',
    subtitle: 'Cream paper, clay red and leaf green',
    isDark: false,
    colors: LIGHT_PALETTE,
  },
  {
    id: 'matcha_forest',
    label: '🍵 Matcha Forest',
    subtitle: 'Deep forest, matcha and morning dew',
    isDark: true,
    colors: MATCHA_FOREST_PALETTE,
  },
];

export const DARK_PALETTE = STARDEW_DARK_PALETTE;
const STORAGE_KEY = 'reshape.theme_id';
let currentPalette: AppPalette = STARDEW_DARK_PALETTE;
export function getCurrentPalette(): AppPalette { return currentPalette; }
function setCurrentPalette(palette: AppPalette) { currentPalette = palette; }

interface ThemeContextValue {
  mode: ThemeId;
  isDark: boolean;
  colors: AppPalette;
  setMode: (mode: ThemeId) => Promise<void>;
  toggleMode: () => Promise<void>;
}

const ThemeContext = createContext<ThemeContextValue>({
  mode: 'stardew_dark',
  isDark: true,
  colors: STARDEW_DARK_PALETTE,
  setMode: async () => {},
  toggleMode: async () => {},
});

const SYNC_THEME_KEY = 'oakawol.theme_id';

function readSyncTheme(): ThemeId | null {
  try {
    const saved = SecureStore.getItem(SYNC_THEME_KEY);
    return saved && THEME_OPTIONS.some((t) => t.id === saved) ? (saved as ThemeId) : null;
  } catch {
    return null;
  }
}

function writeSyncTheme(next: ThemeId) {
  try {
    SecureStore.setItem(SYNC_THEME_KEY, next);
  } catch {
    // AsyncStorage below remains the fallback record.
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  // Synchronous mirror so the saved theme paints from the first JS frame.
  const [syncTheme] = useState<ThemeId | null>(() => readSyncTheme());
  const [mode, setModeState] = useState<ThemeId>(syncTheme ?? 'stardew_dark');
  const [themeReady, setThemeReady] = useState(syncTheme !== null);

  useEffect(() => {
    void AsyncStorage.getItem(STORAGE_KEY).then((saved) => {
      if (saved && THEME_OPTIONS.some((t) => t.id === saved)) {
        setModeState(saved as ThemeId);
        writeSyncTheme(saved as ThemeId);
      }
    }).catch(() => undefined).finally(() => setThemeReady(true));
  }, []);

  const setMode = async (next: ThemeId) => {
    const option = THEME_OPTIONS.find((t) => t.id === next) ?? THEME_OPTIONS[0]!;
    setCurrentPalette(option.colors);
    setModeState(next);
    writeSyncTheme(next);
    await AsyncStorage.setItem(STORAGE_KEY, next);
  };

  const toggleMode = async () => {
    await setMode(mode === 'light' ? 'stardew_dark' : 'light');
  };

  const current = THEME_OPTIONS.find((t) => t.id === mode) ?? THEME_OPTIONS[0]!;
  setCurrentPalette(current.colors);

  // Hold the native splash colour until the saved theme is known. Without
  // this gate the default dark logo flashed first and the saved theme logo
  // replaced it a moment later, which looked uneven on app open.
  if (!themeReady) return <View style={{ flex: 1, backgroundColor: '#1B1220' }} />;
  return (
    <ThemeContext.Provider
      value={{ mode, isDark: current.isDark, colors: current.colors, setMode, toggleMode }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useAppTheme() {
  return useContext(ThemeContext);
}
