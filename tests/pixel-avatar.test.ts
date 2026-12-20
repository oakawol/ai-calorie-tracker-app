import { describe, expect, it } from 'vitest';
import { PIXEL_SPRITES, avatarSpritesForSex, normalizeAvatarSpriteId, pickDefaultSprite } from '../src/data/pixelSprites';

describe('generated Pixel Avatar', () => {
  it('deterministically assigns a valid sprite for any user seed', () => {
    const validIds = new Set(PIXEL_SPRITES.map((s) => s.id));
    const a1 = pickDefaultSprite('user-123');
    const a2 = pickDefaultSprite('user-123');
    const empty = pickDefaultSprite('   ');

    expect(validIds.has(a1)).toBe(true);
    expect(a1).toBe(a2);
    expect(validIds.has(empty)).toBe(true);
  });

  it('keeps only the male 01 sprite sheet', () => {
    expect(PIXEL_SPRITES).toHaveLength(1);
    expect(PIXEL_SPRITES[0]?.id).toBe('male-01');
  });
});

describe('generated avatar set', () => {
  it('maps every sex to the one kept sprite', () => {
    expect(avatarSpritesForSex('male')).toHaveLength(1);
    expect(avatarSpritesForSex('female')).toHaveLength(1);
    expect(avatarSpritesForSex('female')[0]?.id).toBe('male-01');
  });
  it('migrates old avatar ids to male 01', () => {
    expect(normalizeAvatarSpriteId('male-12')).toBe('male-01');
    expect(normalizeAvatarSpriteId('female-04')).toBe('male-01');
    expect(normalizeAvatarSpriteId('male-02')).toBe('male-01');
    expect(normalizeAvatarSpriteId('female-01')).toBe('male-01');
    expect(normalizeAvatarSpriteId('nope')).toBeUndefined();
  });
});
