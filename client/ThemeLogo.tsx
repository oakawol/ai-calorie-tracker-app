import React from 'react';
import { Image, View } from 'react-native';
import type { ThemeId } from '../src/theme/ThemeContext';

const PRIMARY_LOGO = require('../assets/logos/logo-primary-256.png');

export function themeLogoSource(_mode?: ThemeId): number {
  return PRIMARY_LOGO;
}

export default function ThemeLogo({ size = 56 }: { size?: number; mode?: ThemeId }) {
  const radius = Math.max(6, size * 0.18);
  return (
    <View
      style={{
        width: size,
        height: size,
        flexShrink: 0,
        flexGrow: 0,
        borderRadius: radius,
        overflow: 'hidden',
        backgroundColor: '#E8C48F',
        borderWidth: Math.max(1, size * 0.025),
        borderColor: '#8A5A2B',
      }}
    >
      <Image
        source={PRIMARY_LOGO}
        accessibilityLabel="Oakawol primary app icon logo"
        style={{ width: size, height: size, flexShrink: 0 }}
        resizeMode="cover"
        resizeMethod="resize"
        fadeDuration={0}
      />
    </View>
  );
}
