import { describe, expect, it } from 'vitest';
import { NAVBAR_ANIMATIONS, navbarShardMotion, nextNavbarAnimation } from '../shared/navbarAnimations';
describe('navbar animations', () => {
  it('has twenty variants and never repeats immediately', () => {
    expect(NAVBAR_ANIMATIONS).toHaveLength(20);
    for (const item of NAVBAR_ANIMATIONS) expect(nextNavbarAnimation(item, () => 0)).not.toBe(item);
  });
  it('gives every variant real motion', () => {
    for (const item of NAVBAR_ANIMATIONS) {
      const motion = navbarShardMotion(item, 7);
      expect(Math.abs(motion.dx) + Math.abs(motion.dy) + Math.abs(motion.rotate)).toBeGreaterThan(0);
    }
  });
});
