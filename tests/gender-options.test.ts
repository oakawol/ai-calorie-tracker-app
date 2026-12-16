import { describe, expect, it } from 'vitest';
import { calculationBasis, genderLabel, normalizeGenderProfile } from '../shared/gender';
import { calculateBmr, calculateDailyTargets, fiberGoalG } from '../shared/nutrition';
import type { Profile } from '../shared/types';

const base: Profile = { displayName: 'QA', age: 21, height: 178, weight: 68, targetWeight: 64, sex: 'male', activity: 1.45, goal: 'lose', weeklyRateKg: 0.5 };

describe('gender options', () => {
  it('keeps Male and Female BMR unchanged', () => {
    expect(calculateBmr(base)).toBe(1693);
    expect(calculateBmr({ ...base, sex: 'female' })).toBe(1527);
  });
  it('uses the private basis for Transgender and average by default', () => {
    expect(calculationBasis({ sex: 'transgender' })).toBe('average');
    expect(calculateBmr({ ...base, sex: 'transgender' })).toBe(1610);
    expect(calculateBmr({ ...base, sex: 'transgender', calculationBasis: 'male' })).toBe(1693);
    expect(calculateBmr({ ...base, sex: 'transgender', calculationBasis: 'female' })).toBe(1527);
  });
  it('uses average math for Attack Helicopter', () => {
    expect(genderLabel('attackHelicopter')).toBe('Attack Helicopter');
    expect(calculateBmr({ ...base, sex: 'attackHelicopter' })).toBe(1610);
    expect(fiberGoalG({ ...base, sex: 'attackHelicopter' })).toBe(28);
    expect(calculateDailyTargets({ ...base, sex: 'attackHelicopter' }).calories).toBeGreaterThan(1350);
  });
  it('migrates old profiles safely', () => {
    expect(normalizeGenderProfile(base)).toEqual({ ...base, calculationBasis: undefined });
    expect(normalizeGenderProfile({ ...base, sex: 'transgender' }).calculationBasis).toBe('average');
    expect(normalizeGenderProfile({ ...base, sex: 'attackHelicopter', calculationBasis: 'male' }).calculationBasis).toBeUndefined();
  });
});
