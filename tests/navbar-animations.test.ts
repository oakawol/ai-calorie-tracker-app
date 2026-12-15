import { describe, expect, it } from 'vitest';
import { NAVBAR_ANIMATIONS, chatTransitionMotion, navbarShardMotion, nextNavbarAnimation } from '../shared/navbarAnimations';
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
  it('gives every variant a distinct chat motion and shard motion', () => {
    const chat = NAVBAR_ANIMATIONS.map(item => JSON.stringify(chatTransitionMotion(item)));
    const shards = NAVBAR_ANIMATIONS.map(item => JSON.stringify([0, 7, 15].map(i => navbarShardMotion(item, i))));
    expect(new Set(chat).size).toBe(50);
    expect(new Set(shards).size).toBe(50);
  });
});
