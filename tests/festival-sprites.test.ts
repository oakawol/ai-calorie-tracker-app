import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const slugs = ['diwali', 'holi', 'navratri', 'eid', 'ramadan', 'christmas', 'raksha-bandhan', 'valentine'];
const spriteIds = ['male-01', 'male-02', 'male-03', 'female-01', 'female-02', 'female-03'];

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
    expect(total).toBeLessThan(900000);
  });

  it('keeps fallback behaviour for festivals without a dress', () => {
    const source = readFileSync('client/FestivalSprite.ts', 'utf8');
    expect(source).toContain('return set?.[spriteId] ?? null');
    expect(source).not.toContain('new-year');
  });
});
