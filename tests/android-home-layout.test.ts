import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('Android home layout guards', () => {
  it('does not clip Android page content while scrolling', () => {
    const ui = readFileSync('client/ui.tsx', 'utf8');
    expect(ui).toContain('removeClippedSubviews={false}');
    expect(ui).toContain("elevation: Platform.OS === 'android' ? 0");
  });

  it('does not force every pressable child to full height', () => {
    const motion = readFileSync('client/Motion.tsx', 'utf8');
    expect(motion).toContain('<AnimatedPressable');
    expect(motion).not.toContain("width: '100%', height: '100%', opacity");
  });

  it('keeps routine input and button in one row', () => {
    const today = readFileSync('client/screens/TodayScreen.tsx', 'utf8');
    expect(today).toContain("flexDirection: 'row', gap: 10, alignItems: 'center'");
    expect(today).toContain("width: compact ? 112 : 128");
    expect(today).toContain("rgba(255,255,255,0.20)");
  });
});

describe('Android framing guards', () => {
  it('uses translucent tint instead of native blur on Android', () => {
    const blur = readFileSync('client/GuardedBlurView.tsx', 'utf8');
    expect(blur).toContain("Platform.OS === 'android'");
    expect(blur).toContain('opacity: fallbackColor.startsWith');
  });
  it('does not dim the whole tab screen during navigation', () => {
    const layout = readFileSync('app/(tabs)/_layout.tsx', 'utf8');
    expect(layout).not.toContain('screenFade.setValue(0.35)');
    expect(layout).not.toContain('? 18 : -18');
    expect(layout).toContain('translateX: 0');
    expect(layout).not.toContain('Open notification settings');
  });
});
