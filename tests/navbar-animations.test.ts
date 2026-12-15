import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHAT_CHROME_ANIMATION, chatContainerMotion, navbarShardMotion } from '../shared/navbarAnimations';

describe('original chat chrome animation', () => {
  it('uses one fixed one point five second animation', () => {
    expect(CHAT_CHROME_ANIMATION).toEqual({
      durationMs: 1500,
      reducedDurationMs: 220,
      headerTranslateY: -72,
      navbarTranslateY: 120,
      navbarScale: 0.94,
      shardCount: 18,
    });
    expect(navbarShardMotion(0)).toEqual(navbarShardMotion(0));
    expect(navbarShardMotion(7).dy).toBeGreaterThan(0);
  });

  it('keeps the whole chat completely still', () => {
    expect(chatContainerMotion()).toEqual({
      transform: 'none', translateX: 0, translateY: 0, scale: 1, rotate: 0, opacity: 1,
    });
    const source = readFileSync('client/ChatTransition.tsx', 'utf8');
    expect(source).not.toContain('Animated.View');
    expect(source).not.toContain('transform');
    expect(source).toContain('CHAT_CHROME_ANIMATION.durationMs');
  });

  it('has no random or saved animation choice', () => {
    const immersive = readFileSync('shared/chatImmersive.ts', 'utf8');
    const layout = readFileSync('app/(tabs)/_layout.tsx', 'utf8');
    const motion = readFileSync('shared/navbarAnimations.ts', 'utf8');
    for (const source of [immersive, layout, motion]) {
      expect(source).not.toContain('NAVBAR_ANIMATIONS');
      expect(source).not.toContain('nextNavbarAnimation');
      expect(source).not.toContain('lastAnimation');
      expect(source).not.toContain('Math.random');
    }
    expect(immersive).not.toContain('AsyncStorage');
  });

  it('moves only the header upward and breaks only the navbar downward', () => {
    const layout = readFileSync('app/(tabs)/_layout.tsx', 'utf8');
    expect(layout).toContain('height: desktop ? 72 : 58');
    expect(layout).toContain('CHAT_CHROME_ANIMATION.headerTranslateY');
    expect(layout).toContain('CHAT_CHROME_ANIMATION.navbarTranslateY');
    expect(layout).toContain('navbarShardMotion(i)');
    expect(layout).toContain('[0, 425, 875, 1300]');
    expect(layout).toContain('[0, 200, 575, 1075]');
    expect(layout).toContain('subscribeChatFullBleed');
    expect(layout).toContain('marginTop: !desktop && fullBleed');
    expect(layout).not.toContain('navbarShardMotion(navbarAnimation');
    expect(layout).not.toContain('chromeMotion');
  });
});

describe('immersive chat header visibility', () => {
  it('does not leave a solid app header band over the chat header', () => {
    const layout = readFileSync('app/(tabs)/_layout.tsx', 'utf8');
    expect(layout).toContain("backgroundColor: 'transparent'");
    expect(layout).not.toContain('outputRange: [1, 0.72, 0, 0]');
    expect(layout).toContain("pointerEvents={immersive ? 'none' : 'auto'}");
    expect(layout).not.toContain("zIndex: 20, elevation: 20, backgroundColor: colors.bg");
  });
});
