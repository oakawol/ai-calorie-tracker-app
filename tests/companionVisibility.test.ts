import { describe, expect, it } from 'vitest';
import { COMPANION_PEEK_VISIBLE_PX, COMPANION_SPEAK_MS, companionPeekOffset, companionPeekSide } from '../shared/companionVisibility';

describe('companion peek behaviour', () => {
  it('speaks briefly then hides', () => {
    expect(COMPANION_SPEAK_MS).toBeGreaterThanOrEqual(4000);
    expect(COMPANION_SPEAK_MS).toBeLessThanOrEqual(6500);
  });
  it('peeks from the nearest side edge', () => {
    expect(companionPeekSide(0.03)).toBe('left');
    expect(companionPeekSide(0.58)).toBe('right');
  });
  it('peeks only from the screen edge without covering card text', () => {
    expect(COMPANION_PEEK_VISIBLE_PX).toBe(20);
    expect(companionPeekOffset(52)).toBe(-38);
  });
});
