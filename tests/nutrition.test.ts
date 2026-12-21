import { describe, expect, it } from 'vitest';
import { calculateBmr, calculateTdee, calculateGoals, calculateWeeklySummary, scaleMacros, sumMacros } from '../shared/nutrition';
import { DEFAULT_PROFILE, DEFAULT_GOALS, createDemoLogs } from '../shared/seed';
import { localDate, parseLocalDate, shiftDate, weekDates } from '../shared/dates';

describe('Mifflin–St Jeor and macro targets', () => {
  it('calculates known male and female BMR and applies the activity multiplier', () => {
    const profile = { ...DEFAULT_PROFILE, weight: 80, height: 180, age: 30, activity: 1.45 as const };
    expect(calculateBmr(profile)).toBe(1780);
    expect(calculateBmr({ ...profile, sex: 'female' })).toBe(1614);
    expect(calculateTdee(profile)).toBe(2581);
  });
  it('adjusts calories by goal while preserving a coherent energy allocation', () => {
    const profile = { ...DEFAULT_PROFILE, weight: 80, height: 180, age: 30 };
    const lose = calculateGoals({ ...profile, goal: 'lose' });
    const maintain = calculateGoals({ ...profile, goal: 'maintain' });
    const gain = calculateGoals({ ...profile, goal: 'gain' });
    expect(maintain.calories - lose.calories).toBe(550);
    expect(gain.calories - maintain.calories).toBe(300);
    expect(calculateGoals({ ...profile, goal: 'gain', weeklyRateKg: 0.45 }).calories - maintain.calories).toBe(450);
    expect(calculateGoals({ ...profile, goal: 'gain', weeklyRateKg: 0.65 }).calories - maintain.calories).toBe(650);
    expect(gain.protein).toBe(160);
    expect(lose.protein).toBe(130);
    expect(Math.abs(lose.calories - (lose.protein * 4 + lose.carbs * 4 + lose.fat * 9))).toBeLessThanOrEqual(6);
  });
  it.each([{ age: 17 }, { age: Number.NaN }, { height: 0 }, { weight: 900 }, { targetWeight: 0 }])('rejects invalid adult inputs %j', change => {
    expect(() => calculateGoals({ ...DEFAULT_PROFILE, ...change })).toThrow(RangeError);
  });
  it('scales nutrition for fractional servings and rejects nonpositive multipliers', () => {
    expect(scaleMacros({ calories: 201, protein: 10.5, carbs: 20, fat: 4 }, 0.5)).toEqual({ calories: 101, protein: 5.3, carbs: 10, fat: 2 });
    for (const factor of [0, -1, Infinity, NaN]) expect(() => scaleMacros(DEFAULT_GOALS, factor)).toThrow();
  });
});

describe('calendar dates and adherence', () => {
  it('uses local components and navigates month/year/leap boundaries', () => {
    expect(localDate(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31');
    expect(shiftDate('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDate('2024-03-01', -1)).toBe('2024-02-29');
    expect(weekDates('2027-01-02')).toEqual(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(() => parseLocalDate('2026-02-30')).toThrow();
  });
  it('does not misrepresent missing days as zero-calorie logged days', () => {
    const food = createDemoLogs('2026-12-13')[0]!;
    const result = calculateWeeklySummary([{ ...food, macros: { ...DEFAULT_GOALS } }], DEFAULT_GOALS, '2026-12-13');
    expect(result.days).toHaveLength(7);
    expect(result.loggedDays).toBe(1);
    expect(result.average).toEqual(DEFAULT_GOALS);
    expect(result.adherence).toBe(100);
    expect(result.days.filter(day => !day.logged)).toHaveLength(6);
    expect(calculateWeeklySummary([], DEFAULT_GOALS, '2026-12-13').adherence).toBeNull();
  });
  it('sums only the selected day and does not mutate seeded meals', () => {
    const logs = createDemoLogs('2026-12-13');
    expect(sumMacros(logs.filter(log => log.date === '2026-12-13'))).toEqual({ calories: 1450, protein: 95, carbs: 143, fat: 56 });
    expect(sumMacros([])).toEqual({ calories: 0, protein: 0, carbs: 0, fat: 0 });
  });
});

describe('reference profile match', () => {
  it('matches the checked profile numbers within rounding', async () => {
    const { calculateMinBurnToday, proteinGoalG, fatGoalG, fiberGoalG, waterGoalMl, stepsKcal } = await import('../shared/nutrition');
    const profile = { displayName: 'QA', age: 21, height: 178, weight: 68, targetWeight: 62, sex: 'male' as const, activity: 1.45 as const, goal: 'lose' as const, weeklyRateKg: 0.6, dailyStepsGoal: 10000 };
    expect(calculateBmr(profile)).toBe(1693);
    expect(proteinGoalG(profile)).toBe(110);
    expect(fatGoalG(profile)).toBe(47);
    expect(fiberGoalG(profile)).toBe(30);
    expect(waterGoalMl(profile)).toBe(3500);
    expect(stepsKcal(1612, 68)).toBe(76);
    expect(stepsKcal(2778, 68)).toBe(132);
    const burn = calculateMinBurnToday(profile, { steps: 1612, eaten: { calories: 617, protein: 27.6, carbs: 54, fat: 34 } });
    expect(burn.baseBmr).toBe(1692);
    expect(burn.neatBuffer).toBe(84);
    expect(burn.steps).toBe(76);
    expect(Math.abs(burn.tef - 50)).toBeLessThanOrEqual(2);
    expect(Math.abs(burn.total - (burn.baseBmr + burn.neatBuffer + burn.activity + burn.tef))).toBeLessThanOrEqual(1);
  });
});
