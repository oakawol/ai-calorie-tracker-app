import { describe, expect, it } from 'vitest';
import { bulkBodyweightCapRateKg, bulkPlan, bulkSurplusKcal, BULK_TIERS, paceDifficulty, paceNeedsAcknowledgement, paceWarning, snapPace } from '../shared/pace';

describe('onboarding pace slider', () => {
  it('snaps to five hundredths and clamps the range', () => {
    expect(snapPace(0)).toBe(0.1);
    expect(snapPace(0.52)).toBe(0.5);
    expect(snapPace(0.53)).toBe(0.55);
    expect(snapPace(2)).toBe(1);
  });
  it('labels difficulty under the slider', () => {
    expect(paceDifficulty(0.25)).toBe('Gentle');
    expect(paceDifficulty(0.5)).toBe('Steady');
    expect(paceDifficulty(0.75)).toBe('Fast');
    expect(paceDifficulty(1)).toBe('Very Fast');
    expect(paceDifficulty(0.3, 'gain')).toBe('Lean Bulk');
    expect(paceDifficulty(0.45, 'gain')).toBe('Steady Bulk');
    expect(paceDifficulty(0.65, 'gain')).toBe('Fast Bulk');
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


describe('science based bulk tiers', () => {
  it('uses exact tier ranges defaults and surplus formula', () => {
    expect(BULK_TIERS.map(tier => [tier.label, tier.minRate, tier.maxRate, tier.defaultRate, tier.minSurplus, tier.maxSurplus, tier.defaultSurplus])).toEqual([
      ['Lean Bulk', 0.25, 0.35, 0.3, 250, 350, 300],
      ['Steady Bulk', 0.4, 0.5, 0.45, 400, 500, 450],
      ['Fast Bulk', 0.55, 0.75, 0.65, 550, 750, 650],
    ]);
    expect([0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.65, 0.75].map(bulkSurplusKcal)).toEqual([250, 300, 350, 400, 450, 500, 550, 650, 750]);
    expect(snapPace(0.1, 'gain')).toBe(0.25);
    expect(snapPace(1, 'gain')).toBe(0.75);
  });
  it('caps effective gain by bodyweight and training experience when saved', () => {
    expect(bulkBodyweightCapRateKg(80, 'beginner')).toBe(0.4);
    expect(bulkBodyweightCapRateKg(80, 'intermediate')).toBe(0.32);
    expect(bulkBodyweightCapRateKg(80, 'advanced')).toBe(0.2);
    expect(bulkPlan(0.65, 80, 'advanced')).toMatchObject({ tier: 'Fast Bulk', effectiveRateKg: 0.2, surplusKcal: 200, cappedByBodyweight: true });
    expect(bulkPlan(0.65, 80)).toMatchObject({ effectiveRateKg: 0.65, surplusKcal: 650, cappedByBodyweight: false });
  });
});
