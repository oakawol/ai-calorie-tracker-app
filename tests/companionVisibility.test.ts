import { describe, expect, it } from 'vitest';
import {
  COMPANION_EXIT_MS,
  COMPANION_LANE_BOTTOM_PX,
  COMPANION_SPEAK_MS,
  companionHiddenOffset,
  companionSpeechMaxWidth,
  isCompanionEligibleRoute,
  nextCompanionVisibility,
} from '../shared/companionVisibility';

describe('companion visibility', () => {
  it('speaks briefly then leaves', () => {
    expect(COMPANION_SPEAK_MS).toBe(4200);
    expect(COMPANION_EXIT_MS).toBeGreaterThan(0);
    expect(COMPANION_EXIT_MS).toBeLessThan(700);
  });

  it('goes hidden after leaving and never rests in a peek state', () => {
    expect(nextCompanionVisibility('hidden', 'speak')).toBe('speaking');
    expect(nextCompanionVisibility('speaking', 'speechFinished')).toBe('leaving');
    expect(nextCompanionVisibility('leaving', 'exitFinished')).toBe('hidden');
    expect(nextCompanionVisibility('hidden', 'speechFinished')).toBe('hidden');
    expect(nextCompanionVisibility('hidden', 'exitFinished')).toBe('hidden');
  });

  it('can return while leaving when a meaningful event speaks', () => {
    expect(nextCompanionVisibility('leaving', 'speak')).toBe('speaking');
    expect(nextCompanionVisibility('speaking', 'exitFinished')).toBe('speaking');
  });

  it('slides fully past the left edge', () => {
    const width = companionSpeechMaxWidth(390);
    expect(companionHiddenOffset(width) + width).toBeLessThan(0);
    expect(companionHiddenOffset(258)).toBe(-290);
  });

  it('keeps speech clear of the floating plus button and bottom navigation', () => {
    expect(COMPANION_LANE_BOTTOM_PX).toBeGreaterThanOrEqual(178);
    expect(companionSpeechMaxWidth(390)).toBe(258);
    expect(8 + companionSpeechMaxWidth(390)).toBeLessThan(390 - 80);
  });

  it('only shows on main routes', () => {
    expect(isCompanionEligibleRoute('/')).toBe(true);
    expect(isCompanionEligibleRoute('/log')).toBe(true);
    expect(isCompanionEligibleRoute('/onboarding')).toBe(false);
    expect(isCompanionEligibleRoute('/auth')).toBe(false);
  });
});
