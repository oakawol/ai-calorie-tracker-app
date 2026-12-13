import { describe, expect, it } from 'vitest';
import { activityBurnBreakdown, balanceScores, nutrientOverview, stepsDistanceKm } from '../shared/insights';
import type { FoodLog, Profile } from '../shared/types';

const profile: Profile = { displayName: 'Aviral', age: 21, height: 178, weight: 68, targetWeight: 64, sex: 'male', activity: 1.45, goal: 'lose', dailyStepsGoal: 8000 };
const entry = (name: string, calories: number, protein: number): FoodLog => ({
  id: name, name, serving: '1 bowl', meal: 'lunch', date: '2026-12-13', createdAt: '2026-12-13T08:00:00Z',
  source: 'search', macros: { calories, protein, carbs: 20, fat: 8 },
});

describe('activity burn breakdown', () => {
  it('splits min burn into Base BMR NEAT buffer Activity and TEF', () => {
    const burn = activityBurnBreakdown(profile);
    expect(burn.slices.map(s => s.label)).toEqual(['Base BMR', 'NEAT buffer', 'Activity', 'TEF']);
    expect(burn.total).toBe(1777);
    expect(burn.slices[1]?.kcal).toBe(Math.floor((burn.slices[0]?.kcal ?? 0) * 0.05));
    expect(Math.abs(burn.slices.reduce((sum, s) => sum + s.kcal, 0) - burn.total)).toBeLessThanOrEqual(1);
    expect(burn.slices.every(s => s.kcal >= 0)).toBe(true);
  });
  it('estimates distance from steps and height', () => {
    expect(stepsDistanceKm(8000, 178)).toBeCloseTo(5.91, 1);
    expect(stepsDistanceKm(0, 178)).toBe(0);
  });
});

describe('nutrient overview and scores', () => {
  const entries = [entry('Paneer Sabzi', 320, 18), entry('Dal Tadka', 210, 11)];
  const microOf = (e: FoodLog) => e.name === 'Dal Tadka' ? { fiber_g: 6, sugar_g: 2, sodium_mg: 300 } : { fiber_g: 2, sugar_g: 3, sodium_mg: 400 };
  it('shows ranges status and top contributor', () => {
    const rows = nutrientOverview(entries, { calories: 1800, protein: 130, carbs: 180, fat: 60 }, 750, 2380, microOf);
    const protein = rows.find(r => r.key === 'protein')!;
    expect(protein.status).toBe('low');
    expect(protein.topFood).toBe('Paneer Sabzi');
    expect(rows.find(r => r.key === 'sodium')!.status).toBe('in range');
    expect(rows.find(r => r.key === 'water')!.rangeLabel).toContain('2,380');
  });
  it('scores stay within 0 and 100 and recovery can be partial', () => {
    const scores = balanceScores({ entries, goals: { calories: 1800, protein: 130, carbs: 180, fat: 60 }, waterMl: 2000, waterTargetMl: 2380, fiberG: 8, steps: 8000, stepsGoal: 8000, sleepMinutes: null, workouts: null });
    expect(scores.activity).toBe(100);
    expect(scores.recoveryPartial).toBe(true);
    expect(scores.nutrition).toBeGreaterThan(0);
    expect(scores.nutrition).toBeLessThanOrEqual(100);
  });
});
