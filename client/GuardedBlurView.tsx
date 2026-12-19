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
  // Parent already paints this surface. On Android the extra tint layer
  // is pure overdraw, so render nothing. iOS still gets real blur.
  androidParentSurface?: boolean;
}

// Android chrome surfaces (navbar, topbar, sheets, composer) sit over
// scrolling content. A fallback that is already meant as a surface
// (alpha 0.5 or more, or a solid colour) is raised to near opaque so
// the GPU does not blend it with every row passing underneath. Low
// alpha glass over wallpaper or photos is left exactly as authored.
export function androidChromeColor(fallbackColor: string): { color: string; opacity: number } {
  const match = /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([0-9.]+)\s*\)$/.exec(fallbackColor);
  if (!match) return { color: fallbackColor, opacity: 0.96 };
  const alpha = Number(match[4]);
  if (!Number.isFinite(alpha) || alpha < 0.5) return { color: fallbackColor, opacity: 1 };
  return { color: `rgba(${match[1]},${match[2]},${match[3]},0.96)`, opacity: 1 };
}

function GuardedBlurView({ intensity = 65, tint = 'dark', fallbackColor, tier = 'chrome', androidParentSurface = false }: GuardedBlurViewProps) {
  if (androidParentSurface && Platform.OS === 'android') return null;
  // Android cards already carry a near opaque surface, so a second tint
  // layer per card is pure overdraw during scroll. Render nothing.
  if (tier === 'card' && Platform.OS === 'android') return null;
  if (tier === 'card' || Platform.OS === 'android') {
    // Blur budget: real blur is chrome only (header, navbar, composer,
    // modal). Cards and list rows use a translucent tint on every
    // platform. Parents already carry a glass surface, so a light tint
    // keeps the dark frosted look without a blur layer per card or row.
    const chrome = Platform.OS === 'android' && tier === 'chrome' ? androidChromeColor(fallbackColor) : null;
    const tintOpacity = tier === 'card' ? 0.28 : chrome ? chrome.opacity : fallbackColor.startsWith('rgba') ? 1 : 0.72;
    // Android chrome (header, navbar, composer, modal) is tint only, never
    // real blur. A hairline top highlight keeps the premium glass edge.
    const highlight = Platform.OS === 'android' && tier === 'chrome'
      ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: tint === 'dark' ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.55)' }
      : null;
    return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: chrome ? chrome.color : fallbackColor, opacity: tintOpacity }, highlight]} />;
  }
  const BlurView = loadBlurView();
  if (BlurView) {
    return <BlurView intensity={intensity} tint={tint} style={StyleSheet.absoluteFill} pointerEvents="none" />;
  }
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: fallbackColor }]} />;
}

export default React.memo(GuardedBlurView);
