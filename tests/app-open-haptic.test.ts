import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  APP_OPEN_HAPTIC_SUPPRESS_WINDOW_MS,
  isAppOpenHapticSuppressed,
  shouldFireWarmOpenHaptic,
} from '../shared/appOpenHaptic';

const read = (path: string) => readFileSync(path, 'utf8');

describe('Android app open haptic rules', () => {
  it('fires only on a real background to active warm reopen', () => {
    expect(shouldFireWarmOpenHaptic('background', 'active', true)).toBe(true);
    expect(shouldFireWarmOpenHaptic('inactive', 'active', true)).toBe(false);
    expect(shouldFireWarmOpenHaptic('active', 'active', true)).toBe(false);
    expect(shouldFireWarmOpenHaptic('background', 'inactive', true)).toBe(false);
    expect(shouldFireWarmOpenHaptic(null, 'active', true)).toBe(false);
  });

  it('never double fires for the first active state of a cold start', () => {
    expect(shouldFireWarmOpenHaptic('background', 'active', false)).toBe(false);
  });

  it('suppresses only a fresh OTA reload marker', () => {
    const now = 1_000_000;
    expect(isAppOpenHapticSuppressed(String(now), now)).toBe(true);
    expect(isAppOpenHapticSuppressed(String(now - APP_OPEN_HAPTIC_SUPPRESS_WINDOW_MS), now)).toBe(true);
    expect(isAppOpenHapticSuppressed(String(now - APP_OPEN_HAPTIC_SUPPRESS_WINDOW_MS - 1), now)).toBe(false);
    expect(isAppOpenHapticSuppressed(String(now + 1), now)).toBe(false);
    expect(isAppOpenHapticSuppressed('not-a-time', now)).toBe(false);
    expect(isAppOpenHapticSuppressed(null, now)).toBe(false);
  });

  it('wires the splash pulse and the warm reopen bridge in the root layout', () => {
    const layout = read('app/_layout.tsx');
    expect(layout).toContain('function AppOpenHapticBridge()');
    expect(layout).toContain('shouldFireWarmOpenHaptic(previousState.current, nextState, hasBeenActive.current)');
    expect(layout).toContain('if (!openHapticSuppressed) void hapticAppOpenStrong();');
    expect(layout).toContain('<AppOpenHapticBridge />');
  });

  it('stores the suppression marker before an OTA reload', () => {
    const updates = read('src/services/appUpdates.ts');
    const marker = updates.indexOf('APP_OPEN_HAPTIC_SUPPRESS_KEY, String(Date.now())');
    const reload = updates.indexOf('await Updates.reloadAsync();');
    expect(marker).toBeGreaterThan(-1);
    expect(reload).toBeGreaterThan(marker);
  });
});
