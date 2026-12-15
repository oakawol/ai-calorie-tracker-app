import React from 'react';
import { Image, View } from 'react-native';
import type { ThemeId } from '../src/theme/ThemeContext';

const ORIGINAL_LOGO = require('../assets/logos/logo-original-256.png');

export function themeLogoSource(_mode?: ThemeId): number {
  return ORIGINAL_LOGO;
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
        backgroundColor: '#6C4424',
        borderWidth: Math.max(1, size * 0.025),
        borderColor: '#3A2412',
      }}
    >
      <Image
        source={ORIGINAL_LOGO}
        accessibilityLabel="Oakawol wooden board apple logo"
        style={{ width: size, height: size, flexShrink: 0 }}
        resizeMode="cover"
        resizeMethod="resize"
        fadeDuration={0}
      />
    </View>
  );
}
