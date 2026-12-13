import { describe, expect, it } from 'vitest';
import { calculateMinBurnToday, calculateTdee, calculateTdeeBreakdown, fatGoalG, fiberGoalG, proteinGoalG, waterGoalMl } from '../shared/nutrition';
import { DEFAULT_PROFILE } from '../shared/seed';

describe('reference calculation model', () => {
  it('maintenance is BMR times activity factor only', () => {
    const result = calculateTdeeBreakdown({ ...DEFAULT_PROFILE, dailyStepsGoal: 8000 });
    expect(result.maintenance).toBe(Math.round(result.bmr * 1.45));
    expect(result.neatBuffer).toBe(Math.floor(result.bmr * 0.05));
    expect(result.steps).toBe(0);
    expect(result.exercise).toBe(0);
    expect(result.tef).toBe(0);
    expect(result.maintenance).toBe(calculateTdee({ ...DEFAULT_PROFILE, dailyStepsGoal: 8000 }));
  });

  it('step goal does not inflate maintenance', () => {
    expect(calculateTdee({ ...DEFAULT_PROFILE, dailyStepsGoal: 16000 })).toBe(calculateTdee({ ...DEFAULT_PROFILE, dailyStepsGoal: 4000 }));
  });

  it('matches the checked profile at zero steps and no food', () => {
    const profile = { ...DEFAULT_PROFILE, age: 21, height: 178, weight: 68, targetWeight: 62, sex: 'male' as const, activity: 1.375 as const, goal: 'lose' as const };
    const burn = calculateMinBurnToday(profile, { steps: 0, cardioKcal: 0, strengthKcal: 0 });
    expect(burn.baseBmr).toBe(1692);
    expect(burn.neatBuffer).toBe(84);
    expect(burn.activity).toBe(0);
    expect(burn.tef).toBe(0);
    expect(burn.total).toBe(1777);
    expect(proteinGoalG(profile)).toBe(110);
    expect(fatGoalG(profile)).toBe(47);
    expect(fiberGoalG(profile)).toBe(30);
    expect(waterGoalMl(profile)).toBe(3500);
  });
});
