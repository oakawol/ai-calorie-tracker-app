import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');

describe('OTA smoothness team B', () => {
  it('keeps Android chrome on tint and iOS on real blur', () => {
    const guard = read('client/GuardedBlurView.tsx');
    expect(guard).toContain("tier === 'card' || Platform.OS === 'android'");
    expect(guard).toContain('Android chrome (header, navbar, composer, modal) is tint only');
    expect(guard).toContain("require('expo-blur')");
  });

  it('decodes images at view size with early resizing and priority', () => {
    const fastImage = read('client/FastImage.tsx');
    expect(fastImage).toContain('allowDownscaling');
    expect(fastImage).toContain('enforceEarlyResizing');
    expect(fastImage).toContain("priority = 'normal'");
    expect(fastImage).toContain('priority={priority}');
    expect(fastImage).toContain('resizeMethod="resize"');
  });

  it('defers non Home startup bridges past first paint', () => {
    const layout = read('app/_layout.tsx');
    expect(layout).toContain('bridgesReady');
    // Interactions settled and a minimum delay past the splash,
    // whichever is later, with a hard fallback so bridges always start.
    expect(layout).toContain('InteractionManager.runAfterInteractions(() => { interactionsDone = true; maybeStart(); })');
    expect(layout).toContain('setTimeout(() => { minDelayDone = true; maybeStart(); }, 1600)');
    expect(layout).toContain('setTimeout(start, 4000)');
    expect(layout).toContain('{bridgesReady && <UpdatePill />}');
    expect(layout).toContain('<ChatNotificationBridge />');
    expect(layout).not.toContain('{bridgesReady && <ChatNotificationBridge />}');
  });

  it('keeps tab pill on the native driver', () => {
    const tabs = read('app/(tabs)/_layout.tsx');
    expect(tabs).toContain('Animated.spring(pillX');
    expect(tabs).toContain('useNativeDriver: true');
    expect(tabs).not.toContain('useNativeDriver: false');
  });
});
