import React, { useState } from 'react';
import { Image, Text, View } from 'react-native';
import type { ThemeId } from '../src/theme/ThemeContext';
import type { AppIconSlug } from '../src/data/appIcons';
import { APP_ICON_SOURCES } from './appIconSources';

const PRIMARY_LOGO = require('../assets/app-icons/thumbs/default.webp');

export function themeLogoSource(_mode?: ThemeId): number {
  return PRIMARY_LOGO;
}

export default function ThemeLogo({ size = 56, iconSlug }: { size?: number; mode?: ThemeId; iconSlug?: AppIconSlug }) {
  const source = iconSlug ? APP_ICON_SOURCES[iconSlug] : PRIMARY_LOGO;
  // Failure is tied to the source that failed. A new icon slug
  // gets a fresh try instead of staying on the fallback forever.
  const [failedSource, setFailedSource] = useState<number | null>(null);
  const failed = failedSource === source;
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
        backgroundColor: iconSlug ? 'transparent' : '#E8C48F',
        borderWidth: Math.max(1, size * 0.025),
        borderColor: iconSlug ? 'transparent' : '#8A5A2B',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {failed ? (
        <Text style={{ fontSize: Math.max(14, size * 0.55), lineHeight: Math.max(16, size * 0.65) }}>🍎</Text>
      ) : (
        <Image
          source={source}
          defaultSource={source}
          accessibilityLabel="Oakawol app icon logo"
          accessibilityRole="image"
          onError={() => setFailedSource(source)}
          style={{ width: size, height: size, flexShrink: 0 }}
          resizeMode="cover"
          resizeMethod="resize"
          fadeDuration={0}
        />
      )}
    </View>
  );
}
