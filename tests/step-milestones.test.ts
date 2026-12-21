import { describe, expect, it } from 'vitest';
import { crossedStepMilestones, highestFreshStepMilestone } from '../shared/stepMilestones';

describe('step milestones', () => {
  it('crosses goal percentages and every 2000 steps', () => {
    expect(crossedStepMilestones(2600, 10000)).toEqual(['pct-25', 'steps-2000']);
    expect(crossedStepMilestones(10000, 10000)).toEqual([
      'pct-25', 'pct-50', 'pct-75', 'pct-100',
      'steps-2000', 'steps-4000', 'steps-6000', 'steps-8000', 'steps-10000',
    ]);
  });

  it('handles no goal, zero and invalid steps', () => {
    expect(crossedStepMilestones(4500, 0)).toEqual(['steps-2000', 'steps-4000']);
    expect(crossedStepMilestones(0, 10000)).toEqual([]);
    expect(crossedStepMilestones(Number.NaN, 10000)).toEqual([]);
  });

  it('notifies only the highest fresh milestone', () => {
    // Rank is the real threshold. 75 percent of 10000 is 7500
    // steps, above the 6000 step mark.
    expect(highestFreshStepMilestone(7600, 10000, [])).toBe('pct-75');
    expect(highestFreshStepMilestone(7600, 10000, ['pct-25', 'pct-50', 'steps-2000', 'steps-4000'])).toBe('pct-75');
    // 100 percent and the 10000 step mark tie at 10000. Goal wins.
    expect(highestFreshStepMilestone(10100, 10000, crossedStepMilestones(7600, 10000))).toBe('pct-100');
  });

  it('dedupes milestones already seen today', () => {
    const seen = crossedStepMilestones(5000, 10000);
    expect(highestFreshStepMilestone(5100, 10000, seen)).toBeNull();
    expect(highestFreshStepMilestone(5000, 10000, new Set(seen))).toBeNull();
  });
});
