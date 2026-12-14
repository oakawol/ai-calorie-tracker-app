import { describe, expect, it } from 'vitest';
import { PIXEL_SPRITES, avatarSpritesForSex, normalizeAvatarSpriteId, pickDefaultSprite } from '../src/data/pixelSprites';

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

describe('CraftPix avatar set', () => {
  it('keeps only three sprites per sex', () => {
    expect(avatarSpritesForSex('male')).toHaveLength(3);
    expect(avatarSpritesForSex('female')).toHaveLength(3);
  });
  it('migrates old avatar ids safely', () => {
    expect(normalizeAvatarSpriteId('male-12')).toBe('male-03');
    expect(normalizeAvatarSpriteId('female-04')).toBe('female-01');
    expect(normalizeAvatarSpriteId('male-02')).toBe('male-02');
    expect(normalizeAvatarSpriteId('nope')).toBeUndefined();
  });
});
