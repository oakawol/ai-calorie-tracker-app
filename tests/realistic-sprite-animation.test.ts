import { describe, expect, it } from 'vitest';
import {
  REALISTIC_SPRITE_ACTIVITIES,
  realisticFrameAt,
  realisticSpriteAsset,
  realisticSpriteAssetUrl,
} from '../shared/realisticSpriteAnimation';
import { COMPANION_INTRO_SCENES } from '../shared/companionIntro';

describe('realistic sprite animation assets', () => {
  it('covers every companion scene plus alert for all six sprites', () => {
    expect(REALISTIC_SPRITE_ACTIVITIES).toHaveLength(31);
    for (const scene of COMPANION_INTRO_SCENES) {
      expect(REALISTIC_SPRITE_ACTIVITIES).toContain(scene);
    }
    for (const sprite of ['male-01', 'male-02', 'male-03', 'female-01', 'female-02', 'female-03']) {
      for (const activity of REALISTIC_SPRITE_ACTIVITIES) {
        const asset = realisticSpriteAsset(sprite, activity);
        expect(asset, `${sprite} ${activity}`).not.toBeNull();
        expect(asset?.fps).toBe(60);
        expect(asset?.frames).toBe(120);
        expect(asset?.file).toMatch(new RegExp(`^${activity}\\.[a-f0-9]{16}\\.webp$`));
        expect(realisticSpriteAssetUrl('https://oakawol.online/calorie-api/', sprite, activity))
          .toContain(`/sprite-animations/`);
      }
    }
  });

  it('steps frames at sixty frames per second', () => {
    expect(realisticFrameAt(0, 120, 60)).toBe(0);
    expect(realisticFrameAt(16, 120, 60)).toBe(0);
    expect(realisticFrameAt(17, 120, 60)).toBe(1);
    expect(realisticFrameAt(1000, 120, 60)).toBe(60);
    expect(realisticFrameAt(2000, 120, 60)).toBe(0);
  });
});
