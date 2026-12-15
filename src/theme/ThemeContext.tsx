import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import React, { createContext, useContext, useEffect } from 'react';
import { Appearance, useColorScheme } from 'react-native';

export type ThemeId = 'pure_dark' | 'light';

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

export const PURE_BLACK_PALETTE: AppPalette = {
  bg: '#000000',
  card: '#0A0A0A',
  cardInner: '#111111',
  line: '#2A2A2A',
  text: '#FFFFFF',
  muted: '#C7C7C7',
  coral: '#FFFFFF',
  green: '#D4D4D4',
  blue: '#A3A3A3',
  yellow: '#E5E5E5',
  danger: '#FF8A7A',
  onAccent: '#000000',
};

export const PURE_WHITE_PALETTE: AppPalette = {
  bg: '#FFFFFF',
  card: '#FFFFFF',
  cardInner: '#F5F5F5',
  line: '#D9D9D9',
  text: '#000000',
  muted: '#595959',
  coral: '#000000',
  green: '#262626',
  blue: '#525252',
  yellow: '#404040',
  danger: '#B42318',
  onAccent: '#FFFFFF',
};

export const SYSTEM_THEMES: ThemeOption[] = [
  {
    id: 'pure_dark',
    label: 'Pure Black',
    subtitle: 'True black with clean white detail',
    isDark: true,
    colors: PURE_BLACK_PALETTE,
  },
  {
    id: 'light',
    label: 'Pure White',
    subtitle: 'Clean white with sharp black detail',
    isDark: false,
    colors: PURE_WHITE_PALETTE,
  },
];

export function themeForSystemScheme(scheme: string | null | undefined): ThemeId {
  return scheme === 'light' ? 'light' : 'pure_dark';
}

export const DARK_PALETTE = PURE_BLACK_PALETTE;
let currentPalette: AppPalette = PURE_BLACK_PALETTE;
export function getCurrentPalette(): AppPalette { return currentPalette; }
function setCurrentPalette(palette: AppPalette) { currentPalette = palette; }

interface ThemeContextValue {
  mode: ThemeId;
  isDark: boolean;
  colors: AppPalette;
}

const ThemeContext = createContext<ThemeContextValue>({
  mode: 'pure_dark',
  isDark: true,
  colors: PURE_BLACK_PALETTE,
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const mode = themeForSystemScheme(systemScheme);
  const current = SYSTEM_THEMES.find((theme) => theme.id === mode) ?? SYSTEM_THEMES[0]!;
  setCurrentPalette(current.colors);

  useEffect(() => {
    try { Appearance.setColorScheme('unspecified'); } catch { /* Native automatic style still applies on new builds. */ }
    void AsyncStorage.multiRemove(['reshape.theme_id']).catch(() => undefined);
    try { SecureStore.deleteItemAsync('oakawol.theme_id').catch(() => undefined); } catch { /* Nothing saved to remove. */ }
  }, []);

  return (
    <ThemeContext.Provider value={{ mode, isDark: current.isDark, colors: current.colors }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useAppTheme() {
  return useContext(ThemeContext);
}
