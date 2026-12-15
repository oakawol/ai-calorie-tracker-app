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
  orange: string;
  red: string;
  purple: string;
  peach: string;
  lavender: string;
  periwinkle: string;
  pink: string;
  danger: string;
  dangerSurface: string;
  dangerSurfaceInner: string;
  onDanger: string;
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
  card: '#111111',
  cardInner: '#1B1B1B',
  line: '#2A2A2A',
  text: '#FFFFFF',
  muted: '#C7C7C7',
  coral: '#FF8A3D',
  green: '#55D98D',
  blue: '#7FB2FF',
  yellow: '#FFD166',
  orange: '#FF8A3D',
  red: '#FF5A5F',
  purple: '#B79CFF',
  peach: '#F2C49B',
  lavender: '#CDB4FF',
  periwinkle: '#9DB4FF',
  pink: '#FF7EB6',
  danger: '#FF8A7A',
  dangerSurface: '#2A1116',
  dangerSurfaceInner: '#3A151C',
  onDanger: '#2A0505',
  onAccent: '#000000',
};

export const PURE_WHITE_PALETTE: AppPalette = {
  bg: '#FFFFFF',
  card: '#FFFFFF',
  cardInner: '#F6F6F6',
  line: '#D9D9D9',
  text: '#000000',
  muted: '#595959',
  coral: '#E85D04',
  green: '#14804A',
  blue: '#2563EB',
  yellow: '#B7791F',
  orange: '#E85D04',
  red: '#D92D20',
  purple: '#7C3AED',
  peach: '#C05621',
  lavender: '#7E57C2',
  periwinkle: '#4F6BED',
  pink: '#DB2777',
  danger: '#B42318',
  dangerSurface: '#FFF1F0',
  dangerSurfaceInner: '#FFE4E0',
  onDanger: '#FFFFFF',
  onAccent: '#FFFFFF',
};

export const SYSTEM_THEMES: ThemeOption[] = [
  {
    id: 'pure_dark',
    label: 'Pure Black',
    subtitle: 'True black with premium colour detail',
    isDark: true,
    colors: PURE_BLACK_PALETTE,
  },
  {
    id: 'light',
    label: 'Pure White',
    subtitle: 'Clean white with premium colour detail',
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
