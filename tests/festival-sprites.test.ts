import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const slugs = ['diwali', 'holi', 'navratri', 'eid', 'ramadan', 'christmas', 'raksha-bandhan', 'valentine'];
const spriteIds = ['male-01'];

describe('approved festival sprite dresses', () => {
  it('bundles one optimized dress for every selected sprite identity', () => {
    let total = 0;
    for (const slug of slugs) {
      for (const spriteId of spriteIds) {
        const file = `assets/festival-sprites/${slug}-${spriteId}.webp`;
        expect(existsSync(file), file).toBe(true);
        total += statSync(file).size;
      }
    }
    expect(total).toBeLessThan(200000);
  });

  it('keeps fallback behaviour for festivals without a dress', () => {
    const source = readFileSync('client/FestivalSprite.ts', 'utf8');
    expect(source).toContain('return FESTIVAL_SPRITES[slug as FestivalDressSlug] ?? null');
    expect(source).not.toContain('new-year');
  });
});
