import { describe, expect, it } from 'vitest';
import { calculateMacrosForCalories, calculateDailyTargets, proteinGoalG, fiberGoalG, resolveWaterGoalMl, waterGoalMl, resolveFiberGoalG } from '../shared/nutrition';
import { calculateAdaptiveTdee, smoothWeightTrend } from '../shared/algorithms';
import { DEFAULT_PROFILE } from '../shared/seed';
import { shiftDate } from '../shared/dates';
import { getBundledIndianFoods } from '../src/services/indianFoods';
import { indianFoodToFood, normalizeFoodName, searchIndianFoods } from '../src/utils/foodSearch';
import { waterTotalMlForDay } from '../shared/chatActions';
import type { FoodLog, Profile, WaterLog } from '../shared/types';

describe('nutrition input and hydration guard audit', () => {
  it.each([-1, 0, Infinity, NaN, 100000])('rejects invalid custom target %s rather than deriving invalid macros', value => {
    expect(() => proteinGoalG({ ...DEFAULT_PROFILE, proteinGoalG: value })).toThrow(RangeError);
    expect(() => fiberGoalG({ ...DEFAULT_PROFILE, fiberGoalG: value })).toThrow(RangeError);
    expect(() => waterGoalMl({ ...DEFAULT_PROFILE, waterGoalMl: value })).toThrow(RangeError);
    expect(Number.isFinite(resolveFiberGoalG({ ...DEFAULT_PROFILE, fiberGoalG: value }))).toBe(true);
  });
  it('does not produce a 20 litre automatic hydration target or override valid custom ones', () => {
    expect(waterGoalMl({ ...DEFAULT_PROFILE, weight: 400 })).toBeLessThanOrEqual(3700);
    expect(resolveWaterGoalMl({ ...DEFAULT_PROFILE, weight: 400 }, { calories: 2200, protein: 110, carbs: 200, fat: 60, waterMl: 20000 })).toBeLessThanOrEqual(3700);
    expect(resolveWaterGoalMl({ ...DEFAULT_PROFILE, waterGoalMl: 3100 })).toBe(3100);
  });
  it('ignores invalid water entries in AI and chat just like Home', () => {
    const date = '2026-12-21';
    const logs = [250, -5, Number.NaN, Infinity].map(amountMl => ({ date, amountMl } as WaterLog));
    const foods = [60, -5, Number.NaN, undefined].map(waterMl => ({ date, waterMl } as FoodLog));
    expect(waterTotalMlForDay(logs, foods, date)).toBe(310);
  });
  it('keeps low calorie targets consistent even with a large valid profile', () => {
    const profile: Profile = { ...DEFAULT_PROFILE, weight: 400, height: 250, targetWeight: 300 };
    const target = calculateMacrosForCalories(profile, 1500);
    const macroCalories = target.protein * 4 + target.carbs * 4 + target.fat * 9;
    expect(Math.abs(macroCalories - target.calories)).toBeLessThanOrEqual(8);
  });
});

describe('catalogue language and precision', () => {
  it('preserves Hindi vowel marks and Latin accent folding, and ranks exact local aliases', () => {
    expect(normalizeFoodName('पोहा')).toBe('पोहा');
    expect(normalizeFoodName('रोटी')).toBe('रोटी');
    expect(normalizeFoodName('Crème brûlée')).toBe('creme brulee');
    const foods = getBundledIndianFoods();
    expect(searchIndianFoods('पोहा', foods, [], 5)[0]?.name).toBe('Poha');
    expect(searchIndianFoods('रोटी', foods, [], 5)[0]?.name).toBe('Roti');
  });
  it('does not invent a gram basis for unknown serving weight', () => {
    const food = indianFoodToFood({ ...getBundledIndianFoods()[0]!, serving_grams: 0 });
    expect(food.servingGrams).toBeUndefined();
    expect(food.nutritionPer100g).toBeUndefined();
  });
});

describe('seeded algorithm invariants', () => {
  it('ordered and randomly shuffled weights produce identical trend and adaptive results', () => {
    let seed = 1234567;
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    const shuffle = <T,>(list: readonly T[]) => {
      const result = [...list];
      for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [result[i], result[j]] = [result[j]!, result[i]!];
      }
      return result;
    };
    for (let trial = 0; trial < 25; trial++) {
      const weights = Array.from({ length: 31 }, (_, i) => ({
        date: shiftDate('2026-11-20', i), weight: 65 + random() * 1.5 - i * 0.02,
      }));
      const intake = weights.map(({date}) => ({ date, calories: 1900 + Math.floor(random() * 300), complete: true }));
      const asOfDate = '2026-12-20';
      const ordered = calculateAdaptiveTdee({ profile: DEFAULT_PROFILE, weights, intake, asOfDate });
      expect(smoothWeightTrend(shuffle(weights))).toEqual(smoothWeightTrend(weights));
      expect(calculateAdaptiveTdee({ profile: DEFAULT_PROFILE, weights: shuffle(weights), intake: shuffle(intake), asOfDate })).toEqual(ordered);
      expect(Number.isFinite(ordered.tdee)).toBe(true);
    }
  });
  it('rejects massively out-of-range weights instead of overflow from duplicate readings', () => {
    expect(() => smoothWeightTrend([{ date: '2026-12-21', weight: Number.MAX_VALUE }, { date: '2026-12-21', weight: Number.MAX_VALUE }])).toThrow(RangeError);
  });
  it('accepted extreme profile combinations produce finite goals and nonnegative macros', () => {
    for (const weight of [30, 68, 400]) for (const height of [100, 175, 250]) {
      const p = { ...DEFAULT_PROFILE, weight, height, targetWeight: weight };
      const result = calculateDailyTargets(p);
      expect(Object.values(result).every(value => typeof value !== 'number' || (Number.isFinite(value) && value >= 0))).toBe(true);
      expect(Math.abs(result.protein * 4 + result.carbs * 4 + result.fat * 9 - result.calories)).toBeLessThanOrEqual(8);
    }
  });
});

it('restores a valid diary preference without carrying invalid optional targets', async () => {
  const { sanitizeRestoredNutritionTargets } = await import('../shared/profileTargets');
  const original = { ...DEFAULT_PROFILE, proteinGoalG: -5, fiberGoalG: 29, waterGoalMl: Infinity };
  const restored = sanitizeRestoredNutritionTargets(original);
  expect(restored.proteinGoalG).toBeUndefined();
  expect(restored.waterGoalMl).toBeUndefined();
  expect(restored.fiberGoalG).toBe(29);
  expect(original.proteinGoalG).toBe(-5);
  expect(calculateDailyTargets(restored).fiber).toBe(29);
});

it('keeps exact per-100g internal nutrition for valid serving weights', () => {
  const source = { ...getBundledIndianFoods()[0]!, serving_grams: 137, calories: 173, protein_g: 9.3 };
  const food = indianFoodToFood(source);
  expect(food.nutritionPer100g?.calories).toBeCloseTo(173 * 100 / 137, 10);
  expect(food.nutritionPer100g?.protein).toBeCloseTo(9.3 * 100 / 137, 10);
});

it('rejects malformed future dates while ignoring valid future days in historical adaptation', () => {
  const weights = [{ date: '2026-12-21', weight: 68 }, { date: 'not-a-date', weight: 70 }];
  expect(() => calculateAdaptiveTdee({ profile: DEFAULT_PROFILE, weights, intake: [], asOfDate: '2026-12-21' })).toThrow(RangeError);
});
