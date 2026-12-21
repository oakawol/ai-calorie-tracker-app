import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { normalizeProduct } from '../shared/normalizeFood';
import {
  checkedFoodNutrition,
  resolveFiberGoalG,
  weeklyCompletedMessage,
} from '../shared/nutrition';
import { cleanPacketSearchCandidate } from '../shared/packetSearch';
import { DEFAULT_GOALS, DEFAULT_PROFILE } from '../shared/seed';
import type { Food } from '../shared/types';
import {
  applyCookingStyle,
  cookingStyleFatDeltaG,
  cookingStyleServingGrams,
  saturatedFatForCookingStyle,
} from '../src/utils/cookingModifiers';

const read = (path: string) => readFileSync(path, 'utf8');

const baseFood: Food = {
  id: 'food-1',
  name: 'Test food',
  serving: '30 g',
  servingGrams: 30,
  source: 'manual',
  macros: { calories: 150, protein: 2, carbs: 20, fat: 6 },
};

describe('round 22 main fixes', () => {
  it('fiber goal resolves the same on Today, Nutrition and Profile', () => {
    const custom = { ...DEFAULT_PROFILE, fiberGoalG: 42 };
    const stale = { ...DEFAULT_GOALS, fiber: 30 };
    expect(resolveFiberGoalG(custom, stale)).toBe(42);
    expect(resolveFiberGoalG(DEFAULT_PROFILE, { ...DEFAULT_GOALS, fiber: 38 })).toBe(38);
    expect(resolveFiberGoalG({ ...DEFAULT_PROFILE, sex: 'female' as const }, DEFAULT_GOALS)).toBe(25);

    const today = read('client/screens/TodayScreen.tsx');
    expect(today).toContain('resolveFiberGoalG(n.profile, goal)');
    expect(today).not.toContain('if (goal.fiber) return goal.fiber;');
    const log = read('client/screens/LogScreen.tsx');
    expect(log).toContain('resolveFiberGoalG(n.profile, selectedGoals)');
    expect(log).not.toContain('if (selectedGoals.fiber) return selectedGoals.fiber;');
    const profile = read('client/screens/ProfileScreen.tsx');
    expect(profile).toContain('fiberGoal: String(resolveFiberGoalG(n.profile, n.baseGoals))');
    expect(profile).toContain('fiber: resolveFiberGoalG(n.profile, n.baseGoals)');
    expect(profile).not.toContain('n.baseGoals.fiber ?? n.profile.fiberGoalG');
  });

  it('Less Oil cut is capped at the fat in the food when switching style', () => {
    const lowFat = { calories: 200, protein: 10, carbs: 30, fat: 3 };
    // Only three grams of fat can leave, so about twenty seven
    // kilocalories leave with it, not the full forty five.
    expect(applyCookingStyle(lowFat, 'less_oil')).toEqual({ ...lowFat, calories: 173, fat: 0 });
    expect(cookingStyleFatDeltaG('less_oil', 1, 3)).toBe(-3);
    expect(cookingStyleFatDeltaG('less_oil', 2, 6)).toBe(-6);
    expect(cookingStyleFatDeltaG('less_oil', 1, 12)).toBe(-5);
    // Enough fat keeps the full cut, and added styles still scale.
    expect(applyCookingStyle({ ...lowFat, fat: 12 }, 'less_oil').calories).toBe(155);
    expect(applyCookingStyle({ calories: 400, protein: 20, carbs: 60, fat: 12 }, 'ghee_topped', 2).calories).toBe(580);
    // Switching back to normal restores the untouched base.
    expect(applyCookingStyle(lowFat, 'normal')).toEqual(lowFat);
  });

  it('saturated fat becomes unknown when a cooking style changes fat', () => {
    expect(saturatedFatForCookingStyle(2, 'normal')).toBe(2);
    expect(saturatedFatForCookingStyle(2, 'less_oil')).toBeUndefined();
    expect(saturatedFatForCookingStyle(2, 'ghee_topped')).toBeUndefined();
    expect(saturatedFatForCookingStyle(undefined, 'rich_tadka')).toBeUndefined();
    const log = read('client/screens/LogScreen.tsx');
    expect(log.match(/saturatedFatForCookingStyle\(/g)).toHaveLength(3);
  });

  it('cooking grams display and saved grams include the capped oil change', () => {
    expect(cookingStyleServingGrams(200, 'ghee_topped', 1, 12)).toBe(210);
    expect(cookingStyleServingGrams(200, 'less_oil', 1, 3)).toBe(197);
    expect(cookingStyleServingGrams(400, 'less_oil', 2, 6)).toBe(394);
    const log = read('client/screens/LogScreen.tsx');
    expect(log).toContain('cookingStyleServingGrams(approxBaseGrams, effectiveCookingStyle, multiplier');
    expect(log).toContain('g with cooking style');
    expect(log.match(/baseMacros\.fat \* Math\.max\(0\.000001, multiplier\)/g)?.length).toBeGreaterThanOrEqual(4);
  });

  it('store physical check drops impossible optional nutrients to unknown', () => {
    const checked = checkedFoodNutrition({
      ...baseFood,
      fiber: 12,
      sugar: 12,
      saturatedFat: 9,
      sodiumMg: 40000,
      micronutrients: { fiber_g: 12, sugar_g: 12, saturated_fat_g: 9, sodium_mg: 40000 },
      nutritionPer100g: {
        calories: 500, protein: 6.7, carbs: 66.7, fat: 20,
        fiber: 40, sugar: 40, saturatedFat: 30, sodiumMg: 133333,
      },
      ingredients: [{
        name: 'Sweet', quantity: '1 piece', source: 'estimate',
        estimated_calories: 150, protein_g: 2, carbs_g: 20, fat_g: 6, fiber_g: 12, sugar_g: 12,
      }],
    });
    expect(checked.fiber).toBeUndefined();
    expect(checked.sugar).toBeUndefined();
    expect(checked.saturatedFat).toBeUndefined();
    expect(checked.sodiumMg).toBeUndefined();
    expect(checked.micronutrients).toBeUndefined();
    expect(checked.nutritionPer100g?.fiber).toBeUndefined();
    expect(checked.missingNutrients).toEqual(
      expect.arrayContaining(['fiber', 'sugar', 'saturated fat', 'sodium']),
    );
    expect(checked.ingredients?.[0]?.fiber_g).toBeUndefined();
    expect(checked.ingredients?.[0]?.sugar_g).toBeUndefined();
    // Core macros are untouched, never invented.
    expect(checked.macros).toEqual(baseFood.macros);
  });

  it('store physical check blocks impossible core and keeps blank unknown', () => {
    expect(() => checkedFoodNutrition({
      ...baseFood,
      macros: { calories: 300, protein: 20, carbs: 20, fat: 20 },
    })).toThrow('Protein plus carbs plus fat');
    expect(() => checkedFoodNutrition({
      ...baseFood,
      macros: { calories: 500, protein: 2, carbs: 5, fat: 20 },
    })).toThrow('9 kcal per gram');
    // Voice and direct adds with blank optional nutrients stay unknown.
    const blank = checkedFoodNutrition({ ...baseFood, transcript: 'one bowl' });
    expect(blank).toBeDefined();
    expect(blank.fiber).toBeUndefined();
    expect(blank.missingNutrients).toBeUndefined();
    // Sound optional values pass through unchanged.
    const sound = { ...baseFood, fiber: 3, sugar: 8, saturatedFat: 2, sodiumMg: 300 };
    expect(checkedFoodNutrition(sound)).toBe(sound);

    const store = read('src/store.tsx');
    expect(store).toContain('const food = checkedFoodNutrition(rawFood);');
    expect(store).toContain('const foods = rawFoods.map(food => checkedFoodNutrition(food));');
    expect(store).toContain('routine.foods.map(food => checkedFoodNutrition(food))');
    expect(store).toContain('updated = nutritionChanged ? checkedFoodNutrition(merged) : merged;');
  });

  it('Open Food Facts optional nutrients become unknown with a warning', () => {
    const food = normalizeProduct({
      product_name: 'Biscuit',
      code: '12345678',
      serving_size: '30 g',
      nutriments: {
        'energy-kcal_100g': 450, proteins_100g: 5, carbohydrates_100g: 60, fat_100g: 18,
        fiber_100g: 35, sugars_100g: 35, 'saturated-fat_100g': 25, sodium_100g: 0.4,
        'energy-kcal_serving': 135, proteins_serving: 1.5, carbohydrates_serving: 18, fat_serving: 5.4,
        fiber_serving: 10.5, sugars_serving: 10.5, 'saturated-fat_serving': 7.5, sodium_serving: 0.12,
      },
    });
    expect(food).not.toBeNull();
    expect(food?.fiber).toBeUndefined();
    expect(food?.sugar).toBeUndefined();
    expect(food?.saturatedFat).toBeUndefined();
    expect(food?.sodiumMg).toBe(120);
    expect(food?.nutritionPer100g?.fiber).toBeUndefined();
    expect(food?.missingNutrients).toEqual(expect.arrayContaining(['fiber', 'sugar', 'saturated fat']));
    expect(food?.nutritionWarnings?.join(' ')).toContain('did not fit the label totals');
    expect(food?.nutritionWarnings?.join(' ')).toContain('unknown');
  });

  it('Open Food Facts core that cannot fit its weight is rejected', () => {
    const impossible = {
      product_name: 'Impossible',
      nutriments: {
        'energy-kcal_100g': 500, proteins_100g: 60, carbohydrates_100g: 60, fat_100g: 60,
      },
    };
    expect(normalizeProduct(impossible)).toBeNull();
    // A sound serving basis still saves the product when per 100 g core
    // is impossible, and the impossible per 100 g block is dropped.
    const rescued = normalizeProduct({
      product_name: 'Rescued',
      serving_size: '30 g',
      nutriments: {
        'energy-kcal_100g': 500, proteins_100g: 60, carbohydrates_100g: 60, fat_100g: 60,
        'energy-kcal_serving': 135, proteins_serving: 1.5, carbohydrates_serving: 18, fat_serving: 5.4,
      },
    });
    expect(rescued?.macros).toEqual({ calories: 135, protein: 1.5, carbs: 18, fat: 5.4 });
    expect(rescued?.nutritionPer100g).toBeUndefined();
  });

  it('packet per pack caps are separate and per 100 g values validate', () => {
    const big = cleanPacketSearchCandidate({
      exact_match: true,
      brand: 'Test',
      product_name: 'Family Pack',
      pack_weight_g: 1000,
      serving_size_g: 1000,
      nutrition_per_100g: {
        calories_kcal: 450, protein_g: 15, carbs_g: 60, fat_g: 18,
        fiber_g: 5, sugar_g: 10, sodium_mg: 5000, saturated_fat_g: 6,
      },
      nutrition_per_pack: {
        calories_kcal: 4500, protein_g: 150, carbs_g: 600, fat_g: 180,
        fiber_g: 50, sugar_g: 100, sodium_mg: 50000, saturated_fat_g: 60,
      },
      source_name: 'Example',
      source_url: 'https://blinkit.com/family-pack',
      confidence: 'high',
    }, [{ title: 'blinkit.com' }]);
    expect(big?.nutrition_per_pack).toMatchObject({
      calories_kcal: 4500, protein_g: 150, carbs_g: 600, fat_g: 180, sodium_mg: 50000,
    });
    expect(big?.nutrition_per_100g).toMatchObject({ calories_kcal: 450, protein_g: 15, sodium_mg: 5000 });

    // Per pack protein past the pack weight cannot become a per 100 g
    // value past one hundred grams.
    const impossible = cleanPacketSearchCandidate({
      exact_match: true,
      brand: 'Test',
      product_name: 'Impossible Pack',
      pack_weight_g: 100,
      serving_size_g: 100,
      nutrition_per_100g: { calories_kcal: 450, protein_g: 15, carbs_g: 60, fat_g: 18 },
      nutrition_per_pack: { calories_kcal: 450, protein_g: 150, carbs_g: 60, fat_g: 18 },
      source_name: 'Example',
      source_url: 'https://blinkit.com/impossible-pack',
      confidence: 'high',
    }, [{ title: 'blinkit.com' }]);
    expect(impossible?.nutrition_per_pack).toBeUndefined();
    expect(impossible?.nutrition_per_100g.protein_g).toBe(15);
  });

  it('weekly completed message is honest about confirmed days', () => {
    const formatWeight = (kg: number) => kg.toFixed(2) + ' kg';
    const base = { completedDays: 4, completedAverageCalories: 2400, maintenanceCalories: 2200, formatWeight };
    expect(weeklyCompletedMessage({ ...base, goal: 'lose', estimatedKg: 0 }))
      .toContain('No estimated fat loss yet from 4 confirmed complete days');
    expect(weeklyCompletedMessage({ ...base, goal: 'lose', estimatedKg: 0 }))
      .not.toContain('Confirm complete days');
    expect(weeklyCompletedMessage({
      ...base, goal: 'gain', estimatedKg: 0, completedAverageCalories: 2000,
    })).toContain('No estimated weight gain yet');
    expect(weeklyCompletedMessage({ ...base, goal: 'lose', estimatedKg: 0.4, completedAverageCalories: 1800 }))
      .toContain('Estimated fat loss this week about 0.40 kg from 4 confirmed complete days');
    expect(weeklyCompletedMessage({ ...base, goal: 'maintain', estimatedKg: null, completedAverageCalories: 2250 }))
      .toContain('average close to maintenance');
    expect(weeklyCompletedMessage({ ...base, goal: 'maintain', estimatedKg: null }))
      .toContain('above maintenance by 200 kcal');
    expect(weeklyCompletedMessage({
      ...base, goal: 'lose', estimatedKg: null, completedDays: 0, completedAverageCalories: null,
    })).toContain('Confirm complete days to estimate fat loss');
    const weekly = read('client/screens/WeeklyReportScreen.tsx');
    expect(weekly).toContain('weeklyCompletedMessage({');
  });

  it('profile summary shows saved steps and water, not typed text', () => {
    const profile = read('client/screens/ProfileScreen.tsx');
    expect(profile).toContain('steps ${journeySource.stepsGoal}');
    expect(profile).toContain('water ${journeySource.waterGoal}');
    expect(profile).not.toContain('steps ${stepsGoal} · water ${waterGoal}');
  });
});
