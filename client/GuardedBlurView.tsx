import { requireOptionalNativeModule } from 'expo-modules-core';
import React from 'react';
import { Platform, StyleSheet, UIManager, View, type StyleProp, type ViewStyle } from 'react-native';

/**
 * Guarded expo blur layer for the tab bar.
 *
 * Real blur needs the ExpoBlur native view, which only ships in fresh
 * native builds from 1.6.0 Build 7. Older installed builds must never
 * crash on an OTA that uses this layer, so the native module is probed
 * first and a solid card colour view is the fallback. The expo blur
 * package is only required after the probe passes, never at module
 * load time.
 */

type BlurViewComponent = React.ComponentType<{
  intensity?: number;
  tint?: 'dark' | 'light' | 'default';
  style?: StyleProp<ViewStyle>;
  pointerEvents?: 'none' | 'auto' | 'box-none' | 'box-only';
}>;

let cachedBlurView: BlurViewComponent | null | undefined;

export function hasExpoBlurNativeView(): boolean {
  if (Platform.OS === 'web') return false;
  try {
    if (!requireOptionalNativeModule('ExpoBlur')) return false;
    const manager = UIManager as typeof UIManager & {
      hasViewManagerConfig?: (name: string) => boolean;
    };
    if (typeof manager.hasViewManagerConfig === 'function') {
      return manager.hasViewManagerConfig('ExpoBlurView');
    }
    return typeof UIManager.getViewManagerConfig === 'function'
      && Boolean(UIManager.getViewManagerConfig('ExpoBlurView'));
  } catch {
    return false;
  }
}

function loadBlurView(): BlurViewComponent | null {
  if (cachedBlurView !== undefined) return cachedBlurView;
  try {
    if (!hasExpoBlurNativeView()) {
      cachedBlurView = null;
      return cachedBlurView;
    }
    const mod = require('expo-blur') as { BlurView?: BlurViewComponent };
    cachedBlurView = mod.BlurView ?? null;
  } catch {
    cachedBlurView = null;
  }
  return cachedBlurView;
}

export interface GuardedBlurViewProps {
  intensity?: number;
  tint?: 'dark' | 'light';
  fallbackColor: string;
  tier?: 'chrome' | 'card';
}

function GuardedBlurView({ intensity = 65, tint = 'dark', fallbackColor, tier = 'chrome' }: GuardedBlurViewProps) {
  if (Platform.OS === 'android') {
    // Card parents already carry a translucent glass surface. A full tint
    // on top made Android cards nearly solid and killed the frosted look.
    const androidOpacity = tier === 'card' ? 0.28 : fallbackColor.startsWith('rgba') ? 1 : 0.72;
    return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: fallbackColor, opacity: androidOpacity }]} />;
  }
  const BlurView = loadBlurView();
  if (BlurView) {
    return <BlurView intensity={intensity} tint={tint} style={StyleSheet.absoluteFill} pointerEvents="none" />;
  }
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: fallbackColor }]} />;
}

export default React.memo(GuardedBlurView);
