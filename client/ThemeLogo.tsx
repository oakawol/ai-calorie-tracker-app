import React from 'react';
import { Image, View } from 'react-native';
import { useAppTheme, type ThemeId } from '../src/theme/ThemeContext';

const LOGOS: Record<ThemeId, number> = {
  pure_dark: require('../assets/logos/logo-black.png'),
  light: require('../assets/logos/logo-white.png'),
};

export function themeLogoSource(mode: ThemeId): number {
  return LOGOS[mode] ?? LOGOS.pure_dark;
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
        backgroundColor: theme.isDark ? '#000000' : '#FFFFFF',
        borderWidth: Math.max(1, size * 0.025),
        borderColor: theme.colors.line,
      }}
    >
      <Image
        source={themeLogoSource(mode ?? theme.mode)}
        accessibilityLabel="Oakawol apple logo"
        style={{ width: '100%', height: '100%' }}
        resizeMode="cover"
      />
    </View>
  );
}
