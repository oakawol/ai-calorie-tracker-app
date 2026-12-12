import { describe, expect, it } from 'vitest';
import { PIXEL_SPRITES, pickDefaultSprite } from '../src/data/pixelSprites';

describe('Stardew-style Pixel Avatar', () => {
  it('deterministically assigns a valid sprite for any user seed', () => {
    const validIds = new Set(PIXEL_SPRITES.map((s) => s.id));
    const a1 = pickDefaultSprite('user-123');
    const a2 = pickDefaultSprite('user-123');
    const empty = pickDefaultSprite('   ');

    expect(validIds.has(a1)).toBe(true);
    expect(a1).toBe(a2);
    expect(validIds.has(empty)).toBe(true);
  });

  it('provides 6 distinct Stardew-style pixel archetypes', () => {
    expect(PIXEL_SPRITES).toHaveLength(6);
  });
});
