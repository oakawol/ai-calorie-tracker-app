import { describe, expect, it } from 'vitest';
import { ALL_COMPANION_LINES, COMPANION_LINES, pickCompanionLine } from '../shared/companionLines';

describe('companion lines', () => {
  it('has more than five hundred unique friendly lines', () => {
    expect(ALL_COMPANION_LINES.length).toBeGreaterThan(500);
    expect(new Set(ALL_COMPANION_LINES).size).toBe(ALL_COMPANION_LINES.length);
  });

  it('does not repeat until the category pool is exhausted', () => {
    let seen: string[] = [];
    const picked = new Set<string>();
    for (let i = 0; i < COMPANION_LINES.water.length; i++) {
      const result = pickCompanionLine('water', seen, () => 0);
      expect(picked.has(result.id)).toBe(false);
      picked.add(result.id);
      seen = result.seen;
    }
    const afterExhaustion = pickCompanionLine('water', seen, () => 0);
    expect(afterExhaustion.seen).toHaveLength(1);
  });
});
