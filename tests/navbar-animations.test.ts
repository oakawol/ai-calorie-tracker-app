import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NAVBAR_ANIMATIONS, chatContainerMotion, headerNavbarMotion, navbarShardMotion, nextNavbarAnimation } from '../shared/navbarAnimations';
describe('chat transition animations', () => {
  it('has fifty unique variants and every one is reachable', () => {
    expect(NAVBAR_ANIMATIONS).toHaveLength(50);
    expect(new Set(NAVBAR_ANIMATIONS).size).toBe(50);
    const reached = new Set<string>();
    for (let i = 0; i < 49; i += 1) reached.add(nextNavbarAnimation('shatter', () => (i + 0.5) / 49));
    expect(reached.size).toBe(49);
    expect(nextNavbarAnimation(null, () => 0)).toBe('shatter');
  });
  it('never repeats immediately', () => {
    for (const item of NAVBAR_ANIMATIONS) {
      for (const value of [0, 0.25, 0.5, 0.75, 0.999]) expect(nextNavbarAnimation(item, () => value)).not.toBe(item);
    }
  });
  it('keeps the chat container completely still for every variant', () => {
    for (const item of NAVBAR_ANIMATIONS) {
      expect(chatContainerMotion(item)).toEqual({
        transform: 'none', translateX: 0, translateY: 0, scale: 1,
        rotate: 0, rotateX: 0, rotateY: 0, skewX: 0, opacity: 1,
      });
    }
    const source = readFileSync('client/ChatTransition.tsx', 'utf8');
    expect(source).not.toContain('Animated.View');
    expect(source).not.toContain('transform');
    expect(source).not.toContain('navbarShardMotion');
  });
  it('gives every variant distinct header and navbar motion', () => {
    const headers = NAVBAR_ANIMATIONS.map(item => JSON.stringify(headerNavbarMotion(item).header));
    const navbars = NAVBAR_ANIMATIONS.map(item => JSON.stringify(headerNavbarMotion(item).navbar));
    const pairs = NAVBAR_ANIMATIONS.map(item => JSON.stringify(headerNavbarMotion(item)));
    const shards = NAVBAR_ANIMATIONS.map(item => JSON.stringify([0, 7, 15, 37].map(i => navbarShardMotion(item, i))));
    expect(new Set(headers).size).toBe(50);
    expect(new Set(navbars).size).toBe(50);
    expect(new Set(pairs).size).toBe(50);
    expect(new Set(shards).size).toBe(50);
  });
  it('reserves header space so chat layout cannot move', () => {
    const source = readFileSync('app/(tabs)/_layout.tsx', 'utf8');
    expect(source).toContain("height: desktop ? 72 : 58");
    expect(source).not.toContain('outputRange: [58, 18, 0]');
    expect(source).toContain('chromeMotion.header');
    expect(source).toContain('chromeMotion.navbar');
  });
});
