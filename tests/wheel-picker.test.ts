import { describe, expect, it } from 'vitest';
import { wheelValues } from '../shared/wheel';

describe('Apple style wheel values', () => {
  it('builds age height and weight ranges', () => {
    expect(wheelValues(18, 100)[0]).toBe(18);
    expect(wheelValues(100, 250).at(-1)).toBe(250);
    expect(wheelValues(30, 200)).toContain(64);
  });
});
