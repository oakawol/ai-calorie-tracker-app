import { requireOptionalNativeModule } from 'expo-modules-core';
import React from 'react';
import { Image, Platform, UIManager, type ImageStyle, type StyleProp, type ViewStyle } from 'react-native';

/**
 * Guarded expo image wrapper.
 *
 * Expo image decodes and downsamples off the JS thread and keeps a real
 * memory and disk cache, so scrolling lists of photos stays smooth at high
 * refresh rates. The native module already ships inside current builds as a
 * transitive dependency, and it is now also a direct dependency.
 *
 * Older installed builds without the native view must never crash on an OTA
 * that uses this wrapper, so the native module is probed first and the
 * plain React Native image is the fallback. The expo image package is only
 * required after the probe passes, never at module load time.
 */

type ExpoImageComponent = React.ComponentType<{
  source: { uri: string } | number;
  style?: StyleProp<ViewStyle>;
  contentFit?: 'cover' | 'contain' | 'fill' | 'none' | 'scale-down';
  cachePolicy?: 'none' | 'disk' | 'memory' | 'memory-disk';
  recyclingKey?: string;
  transition?: number;
  allowDownscaling?: boolean;
  enforceEarlyResizing?: boolean;
  priority?: 'low' | 'normal' | 'high';
  accessibilityLabel?: string;
  onLoad?: () => void;
}>;

let cachedExpoImage: ExpoImageComponent | null | undefined;

export function hasExpoImageNativeView(): boolean {
  if (Platform.OS === 'web') return false;
  try {
    if (!requireOptionalNativeModule('ExpoImage')) return false;
    const manager = UIManager as typeof UIManager & {
      hasViewManagerConfig?: (name: string) => boolean;
    };
    if (typeof manager.hasViewManagerConfig === 'function') {
      return manager.hasViewManagerConfig('ExpoImage');
    }
    return typeof UIManager.getViewManagerConfig === 'function'
      && Boolean(UIManager.getViewManagerConfig('ExpoImage'));
  } catch {
    return false;
  }
}

function loadExpoImage(): ExpoImageComponent | null {
  if (cachedExpoImage !== undefined) return cachedExpoImage;
  try {
    if (!hasExpoImageNativeView()) {
      cachedExpoImage = null;
      return cachedExpoImage;
    }
    const mod = require('expo-image') as { Image?: ExpoImageComponent };
    cachedExpoImage = mod.Image ?? null;
  } catch {
    cachedExpoImage = null;
  }
  return cachedExpoImage;
}

export interface FastImageProps {
  uri?: string | null;
  source?: number;
  style?: StyleProp<ViewStyle>;
  resizeMode?: 'cover' | 'contain' | 'stretch' | 'center';
  accessibilityLabel?: string;
  recyclingKey?: string;
  cachePolicy?: 'none' | 'disk' | 'memory' | 'memory-disk';
  priority?: 'low' | 'normal' | 'high';
  onLoad?: () => void;
}

function FastImage({ uri, source, style, resizeMode = 'cover', accessibilityLabel, recyclingKey, cachePolicy = 'memory-disk', priority = 'normal', onLoad }: FastImageProps) {
  const ExpoImage = loadExpoImage();
  if (ExpoImage) {
    return (
      <ExpoImage
        source={source ?? { uri: uri ?? '' }}
        style={style}
        contentFit={resizeMode === 'stretch' ? 'fill' : resizeMode === 'center' ? 'none' : resizeMode}
        cachePolicy={cachePolicy}
        recyclingKey={recyclingKey ?? uri ?? undefined}
        transition={0}
        allowDownscaling
        enforceEarlyResizing
        priority={priority}
        accessibilityLabel={accessibilityLabel}
        onLoad={onLoad}
      />
    );
  }
  return (
    <Image
      fadeDuration={0}
      source={source ?? { uri: uri ?? '' }}
      style={style as StyleProp<ImageStyle>}
      resizeMode={resizeMode}
      resizeMethod="resize"
      accessibilityLabel={accessibilityLabel}
      onLoad={onLoad}
    />
  );
}

export default React.memo(FastImage);
