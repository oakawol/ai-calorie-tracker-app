import { describe, expect, it } from 'vitest';
import { SPRITE_CELL_INSET_TOP, spriteSheetCrop } from '../shared/spriteCrop';
import { SPRITE_ANCHORS } from '../shared/spriteAnchors';

describe('sprite sheet crop', () => {
  it('insets every cell so neighbouring frames cannot bleed in', () => {
    expect(SPRITE_CELL_INSET_TOP).toBeGreaterThanOrEqual(0.06);
    for (let cell = 0; cell < 16; cell += 1) {
      const crop = spriteSheetCrop(cell, 64);
      const column = cell % 4;
      const row = Math.floor(cell / 4);
      expect(crop.translateX).toBeLessThan(-column * 64);
      expect(crop.translateY).toBeLessThan(-row * 64);
      expect(crop.width).toBeGreaterThan(256);
      expect(crop.height).toBeGreaterThan(256);
    }
  });
});

describe('sprite anchors', () => {
  it('covers all 24 sprites with bounded stabilisation', () => {
    expect(Object.keys(SPRITE_ANCHORS)).toHaveLength(24);
    for (const poses of Object.values(SPRITE_ANCHORS)) {
      expect(poses.sitting).toHaveLength(2);
      expect(poses.standing).toHaveLength(2);
      expect(poses.walking).toHaveLength(4);
      expect(poses.running).toHaveLength(4);
      for (const anchor of Object.values(poses).flat()) {
        expect(Math.abs(anchor[0])).toBeLessThanOrEqual(0.09);
        expect(Math.abs(anchor[1])).toBeLessThanOrEqual(0.071);
        expect(anchor[2]).toBeGreaterThanOrEqual(0.94);
        expect(anchor[2]).toBeLessThanOrEqual(1.06);
      }
    }
  });
});
