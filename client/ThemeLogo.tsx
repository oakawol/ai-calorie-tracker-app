import React from 'react';
import { Image } from 'react-native';
import { useAppTheme, type ThemeId } from '../src/theme/ThemeContext';

const LOGOS: Record<ThemeId, number> = {
  stardew_dark: require('../assets/logos/logo-stardew.png'),
  pure_dark: require('../assets/logos/logo-midnight.png'),
  light: require('../assets/logos/logo-parchment.png'),
  matcha_forest: require('../assets/logos/logo-matcha.png'),
};

export function themeLogoSource(mode: ThemeId): number {
  return LOGOS[mode] ?? LOGOS.stardew_dark;
}

export default function ThemeLogo({ size = 56, mode }: { size?: number; mode?: ThemeId }) {
  const theme = useAppTheme();
  return (
    <Image
      source={themeLogoSource(mode ?? theme.mode)}
      accessibilityLabel="Oakawol wooden board apple logo"
      style={{ width: size, height: size, borderRadius: Math.max(6, size * 0.16) }}
      resizeMode="cover"
    />
  );
}
