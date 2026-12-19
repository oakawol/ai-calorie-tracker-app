import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('private meal photo hooks', () => {
  it('declares every hook before the empty source return', () => {
    const source = readFileSync('client/PrivateMealPhoto.tsx', 'utf8');
    const emptyReturn = source.indexOf('if (!source)');
    expect(emptyReturn).toBeGreaterThan(0);
    for (const hook of ['useState', 'useRef', 'useEffect']) {
      expect(source.lastIndexOf(hook)).toBeLessThan(emptyReturn);
    }
  });
});
