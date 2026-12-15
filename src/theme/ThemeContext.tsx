import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Appearance, Easing, View, useColorScheme, useWindowDimensions } from 'react-native';
import { nextThemeWaveAnimation, themeWaveDelay, themeWaveLineIsVertical, type ThemeWaveAnimation } from '../../shared/themeWave';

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
  card: 'rgba(12, 12, 12, 0.98)',
  cardInner: '#171717',
  line: 'rgba(255,255,255,0.14)',
  text: '#FFFFFF',
  muted: '#B8B8B8',
  coral: '#FFFFFF',
  green: '#D4D4D4',
  blue: '#A3A3A3',
  yellow: '#E5E5E5',
  danger: '#FF8A7A',
  onAccent: '#000000',
};

export const PURE_WHITE_PALETTE: AppPalette = {
  bg: '#FFFFFF',
  card: 'rgba(255,255,255,0.98)',
  cardInner: '#F2F2F2',
  line: 'rgba(0,0,0,0.14)',
  text: '#000000',
  muted: '#5F5F5F',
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
  const [wave, setWave] = useState<{ id: number; from: AppPalette; accent: string; animation: ThemeWaveAnimation } | null>(null);
  const waveProgress = useRef(new Animated.Value(0)).current;
  const lastWave = useRef<ThemeWaveAnimation | null>(null);
  const previousMode = useRef<ThemeId>(mode);
  setCurrentPalette(current.colors);

  useEffect(() => {
    try { Appearance.setColorScheme('unspecified'); } catch { /* Native automatic style still applies on new builds. */ }
    void AsyncStorage.multiRemove(['reshape.theme_id']).catch(() => undefined);
    try { SecureStore.deleteItemAsync('oakawol.theme_id').catch(() => undefined); } catch { /* Nothing saved to remove. */ }
  }, []);

  useEffect(() => {
    if (previousMode.current === mode) return;
    const from = (SYSTEM_THEMES.find((theme) => theme.id === previousMode.current) ?? SYSTEM_THEMES[0]!).colors;
    previousMode.current = mode;
    const animation = nextThemeWaveAnimation(lastWave.current);
    lastWave.current = animation;
    waveProgress.stopAnimation();
    waveProgress.setValue(0);
    const waveId = Date.now();
    setWave({ id: waveId, from, accent: current.colors.coral, animation });
    let cancelled = false;
    void AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then((reduced) => {
      if (cancelled) return;
      const duration = reduced ? 220 : 980;
      const clearWave = () => setWave((active) => active?.id === waveId ? null : active);
      setTimeout(clearWave, duration + 250);
      Animated.timing(waveProgress, {
        toValue: 1,
        duration,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }).start(clearWave);
    });
    return () => { cancelled = true; };
  }, [current.colors.coral, mode, waveProgress]);

  return (
    <ThemeContext.Provider value={{ mode, isDark: current.isDark, colors: current.colors }}>
      {children}
      {wave ? <ThemeWaveOverlay key={wave.id} wave={wave} progress={waveProgress} /> : null}
    </ThemeContext.Provider>
  );
}

const WAVE_ROWS = 8;
const WAVE_COLS = 5;

function ThemeWaveOverlay({ wave, progress }: {
  wave: { from: AppPalette; accent: string; animation: ThemeWaveAnimation };
  progress: Animated.Value;
}) {
  const { width, height } = useWindowDimensions();
  const vertical = themeWaveLineIsVertical(wave.animation);
  const cells = [];
  for (let row = 0; row < WAVE_ROWS; row += 1) {
    for (let col = 0; col < WAVE_COLS; col += 1) {
      const delay = themeWaveDelay(wave.animation, row, col, WAVE_ROWS, WAVE_COLS);
      cells.push(
        <Animated.View
          key={`${row}-${col}`}
          style={{
            position: 'absolute',
            left: (col * width) / WAVE_COLS,
            top: (row * height) / WAVE_ROWS,
            width: width / WAVE_COLS + 1,
            height: height / WAVE_ROWS + 1,
            backgroundColor: wave.from.bg,
            opacity: progress.interpolate({ inputRange: [delay, delay + 0.24], outputRange: [1, 0], extrapolate: 'clamp' }),
            transform: [
              { scale: progress.interpolate({ inputRange: [delay, delay + 0.24], outputRange: [1, 0.96], extrapolate: 'clamp' }) },
            ],
          }}
        />,
      );
    }
  }
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, zIndex: 999, elevation: 999 }}>
      {cells}
      <Animated.View
        style={{
          position: 'absolute',
          backgroundColor: wave.accent,
          shadowColor: wave.accent,
          shadowOpacity: 0.9,
          shadowRadius: 14,
          opacity: progress.interpolate({ inputRange: [0, 0.08, 0.82, 1], outputRange: [0, 1, 1, 0] }),
          ...(vertical
            ? { top: 0, bottom: 0, width: 3, transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [wave.animation === 'left-right' ? 0 : width, wave.animation === 'left-right' ? width : 0] }) }] }
            : { left: 0, right: 0, height: 3, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [wave.animation === 'bottom-up' || wave.animation === 'edges-in' ? height : 0, wave.animation === 'bottom-up' || wave.animation === 'edges-in' ? 0 : height] }) }] }),
        }}
      />
    </View>
  );
}

export function useAppTheme() {
  return useContext(ThemeContext);
}
