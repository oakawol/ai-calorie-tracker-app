import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');

describe('guarded tab bar blur', () => {
  it('never imports expo blur at module load time', () => {
    const layout = read('app/(tabs)/_layout.tsx');
    expect(layout).not.toContain("from 'expo-blur'");
    expect(layout).not.toContain('GuardedBlurView');
    expect(layout).toContain('backgroundColor: colors.card, borderColor: colors.line');
  });

  it('probes the native view before requiring expo blur', () => {
    const guard = read('client/GuardedBlurView.tsx');
    expect(guard).toContain("requireOptionalNativeModule('ExpoBlur')");
    expect(guard).toContain("hasViewManagerConfig('ExpoBlurView')");
    expect(guard.indexOf('hasExpoBlurNativeView()')).toBeLessThan(guard.indexOf("require('expo-blur')"));
    expect(guard).toContain('backgroundColor: fallbackColor');
  });

  it('pins expo blur to the SDK 55 line and drops the unused web lottie dep', () => {
    const packageJson = JSON.parse(read('package.json'));
    expect(packageJson.dependencies['expo-blur']).toBe('~55.0.18');
    expect(packageJson.dependencies['@lottiefiles/dotlottie-react']).toBeUndefined();
    const lock = read('package-lock.json');
    expect(lock).not.toContain('node_modules/@lottiefiles/dotlottie-react');
    expect(lock).toContain('"node_modules/expo-blur"');
  });

  it('stops the PixelGarden harvest pulse for reduced motion', () => {
    const garden = read('client/PixelGardenCard.tsx');
    expect(garden).toContain('useReducedMotion');
    expect(garden).toContain('stage === 3 && !reducedMotion');
  });
});
