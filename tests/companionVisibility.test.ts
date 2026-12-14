import { describe, expect, it } from 'vitest';
import { COMPANION_LANE_BOTTOM_PX, COMPANION_PEEK_VISIBLE_PX, COMPANION_SPEAK_MS, companionPeekOffset, companionPeekSide, companionSpeechMaxWidth } from '../shared/companionVisibility';

describe('companion peek behaviour', () => {
  it('speaks briefly then hides', () => {
    expect(COMPANION_SPEAK_MS).toBe(4200);
  });
  it('always peeks from the left reserved lane away from the plus button', () => {
    expect(companionPeekSide(0.03)).toBe('left');
    expect(companionPeekSide(0.58)).toBe('left');
  });
  it('peeks from the edge without covering page chips or text', () => {
    expect(COMPANION_PEEK_VISIBLE_PX).toBe(26);
    expect(companionPeekOffset(52)).toBe(-32);
    expect(companionPeekOffset(52) + 58).toBeLessThan(42);
  });
  it('keeps speech clear of the floating plus button and bottom navigation', () => {
    expect(COMPANION_LANE_BOTTOM_PX).toBeGreaterThanOrEqual(178);
    expect(companionSpeechMaxWidth(390)).toBe(258);
    expect(8 + companionSpeechMaxWidth(390)).toBeLessThan(390 - 80);
  });
});
