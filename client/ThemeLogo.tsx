import React from 'react';
import { Image, View } from 'react-native';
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
  const radius = Math.max(6, size * 0.18);
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        overflow: 'hidden',
        backgroundColor: '#6C4424',
        borderWidth: Math.max(1, size * 0.025),
        borderColor: '#3A2412',
      }}
    >
      <Image
        source={themeLogoSource(mode ?? theme.mode)}
        accessibilityLabel="Oakawol wooden board apple logo"
        style={{ width: '100%', height: '100%' }}
        resizeMode="cover"
      />
    </View>
  );
}
