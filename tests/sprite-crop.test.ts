import { describe, expect, it } from 'vitest';
import { SPRITE_CELL_INSET_TOP, spriteSheetCrop } from '../shared/spriteCrop';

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
