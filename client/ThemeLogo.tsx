import React, { useState } from 'react';
import { Image, Text, View } from 'react-native';
import type { ThemeId } from '../src/theme/ThemeContext';

const PRIMARY_LOGO = require('../assets/logos/logo-primary-256.png');

export function themeLogoSource(_mode?: ThemeId): number {
  return PRIMARY_LOGO;
}

export default function ThemeLogo({ size = 56 }: { size?: number; mode?: ThemeId }) {
  const [failed, setFailed] = useState(false);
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
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {failed ? (
        <Text style={{ fontSize: Math.max(14, size * 0.55), lineHeight: Math.max(16, size * 0.65) }}>🍎</Text>
      ) : (
        <Image
          source={PRIMARY_LOGO}
          defaultSource={PRIMARY_LOGO}
          accessibilityLabel="Oakawol primary app icon logo"
          accessibilityRole="image"
          onError={() => setFailed(true)}
          style={{ width: size, height: size, flexShrink: 0 }}
          resizeMode="cover"
          resizeMethod="resize"
          fadeDuration={0}
        />
      )}
    </View>
  );
}
