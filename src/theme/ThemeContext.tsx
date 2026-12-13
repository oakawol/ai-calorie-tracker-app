import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useState } from 'react';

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
  bg: '#141118',
  card: 'rgba(31, 26, 36, 0.90)',
  cardInner: '#282130',
  line: 'rgba(245, 184, 65, 0.22)',
  text: '#FFF8EC',
  muted: '#B8A89A',
  coral: '#F5B841',
  green: '#6EE7B7',
  blue: '#7DD3FC',
  yellow: '#FBBF24',
  danger: '#FF967D',
  onAccent: '#15100F',
};

export const PURE_DARK_PALETTE: AppPalette = {
  bg: '#000000',
  card: 'rgba(18, 18, 22, 0.88)',
  cardInner: '#0C0C10',
  line: 'rgba(255,255,255,0.11)',
  text: '#F6F5F8',
  muted: '#90909E',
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
  bg: '#0C1612',
  card: 'rgba(20, 35, 29, 0.88)',
  cardInner: '#111F19',
  line: 'rgba(74, 222, 128, 0.18)',
  text: '#ECFDF5',
  muted: '#86A898',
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
    label: '🌾 Stardew Dark',
    subtitle: 'Cozy pixel-warm berry & gold',
    isDark: true,
    colors: STARDEW_DARK_PALETTE,
  },
  {
    id: 'pure_dark',
    label: '🖤 Pure OLED',
    subtitle: 'Sleek black Liquid Glass',
    isDark: true,
    colors: PURE_DARK_PALETTE,
  },
  {
    id: 'light',
    label: '☀️ Cozy White',
    subtitle: 'Warm parchment daylight',
    isDark: false,
    colors: LIGHT_PALETTE,
  },
  {
    id: 'matcha_forest',
    label: '🍵 Matcha Forest',
    subtitle: 'Calm sage & emerald',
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

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<ThemeId>('stardew_dark');

  useEffect(() => {
    void AsyncStorage.getItem(STORAGE_KEY).then((saved) => {
      if (saved && THEME_OPTIONS.some((t) => t.id === saved)) {
        setModeState(saved as ThemeId);
      }
    });
  }, []);

  const setMode = async (next: ThemeId) => {
    const option = THEME_OPTIONS.find((t) => t.id === next) ?? THEME_OPTIONS[0]!;
    setCurrentPalette(option.colors);
    setModeState(next);
    await AsyncStorage.setItem(STORAGE_KEY, next);
  };

  const toggleMode = async () => {
    await setMode(mode === 'light' ? 'stardew_dark' : 'light');
  };

  const current = THEME_OPTIONS.find((t) => t.id === mode) ?? THEME_OPTIONS[0]!;
  setCurrentPalette(current.colors);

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
