import { describe, expect, it } from 'vitest';
import { paceDifficulty, paceNeedsAcknowledgement, paceWarning, snapPace } from '../shared/pace';

describe('onboarding pace slider', () => {
  it('snaps to five hundredths and clamps the range', () => {
    expect(snapPace(0)).toBe(0.1);
    expect(snapPace(0.52)).toBe(0.5);
    expect(snapPace(0.53)).toBe(0.55);
    expect(snapPace(2)).toBe(1);
  });
  it('labels difficulty under the slider', () => {
    expect(paceDifficulty(0.25)).toBe('Easy');
    expect(paceDifficulty(0.5)).toBe('Moderate');
    expect(paceDifficulty(0.75)).toBe('Hard');
    expect(paceDifficulty(1)).toBe('Very hard');
  });
  it('requires a check only for a fast pace', () => {
    expect(paceNeedsAcknowledgement('lose', 0.7)).toBe(false);
    expect(paceNeedsAcknowledgement('lose', 0.75)).toBe(true);
    expect(paceNeedsAcknowledgement('lose', 1)).toBe(true);
    expect(paceNeedsAcknowledgement('maintain', 1)).toBe(false);
  });
  it('warns that losing one kilogram a week can be harmful', () => {
    expect(paceWarning('lose', 1)).toContain('hard to sustain');
    expect(paceWarning('lose', 1)).toContain('gallstone risk');
    expect(paceWarning('lose', 0.5)).toBeNull();
  });
});
