import { describe, expect, it } from 'vitest';
import { calculateTdee, calculateTdeeBreakdown } from '../shared/nutrition';
import { DEFAULT_PROFILE } from '../shared/seed';

describe('TDEE breakdown', () => {
  it('sums BMR TEF steps NEAT buffer and exercise exactly', () => {
    const result = calculateTdeeBreakdown({ ...DEFAULT_PROFILE, dailyStepsGoal: 8000 });
    expect(result.bmr + result.tef + result.steps + result.neatBuffer + result.exercise).toBe(result.maintenance);
    expect(result.neatBuffer).toBe(Math.floor(result.bmr * 0.05));
    expect(result.neatAndExercise).toBe(result.neatBuffer + result.exercise);
    expect(result.maintenance).toBe(calculateTdee({ ...DEFAULT_PROFILE, dailyStepsGoal: 8000 }));
  });

  it('does not add baseline steps twice', () => {
    const withoutSteps = calculateTdee(DEFAULT_PROFILE);
    const baselineSteps = calculateTdee({ ...DEFAULT_PROFILE, dailyStepsGoal: 8000 });
    expect(baselineSteps).toBe(withoutSteps);
  });

  it('only adjusts for steps beyond the activity baseline', () => {
    const base = calculateTdeeBreakdown({ ...DEFAULT_PROFILE, weight: 80, dailyStepsGoal: 8000 });
    const more = calculateTdeeBreakdown({ ...DEFAULT_PROFILE, weight: 80, dailyStepsGoal: 10000 });
    expect(more.maintenance - base.maintenance).toBe(122);
    expect(more.steps - base.steps).toBe(112);
    expect(more.neatBuffer).toBe(base.neatBuffer);
    expect(more.maintenance - base.maintenance).toBe((more.steps - base.steps) + (more.tef - base.tef) + (more.exercise - base.exercise));
  });

  it('keeps the full NEAT buffer and nonnegative exercise for sedentary high step goals', () => {
    const result = calculateTdeeBreakdown({ ...DEFAULT_PROFILE, activity: 1.2, dailyStepsGoal: 16000 });
    expect(result.neatBuffer).toBe(Math.floor(result.bmr * 0.05));
    expect(result.exercise).toBeGreaterThanOrEqual(0);
    expect(result.bmr + result.tef + result.steps + result.neatBuffer + result.exercise).toBe(result.maintenance);
  });
});
