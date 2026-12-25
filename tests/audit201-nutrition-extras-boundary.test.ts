import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { checkedFoodNutrition } from '../shared/nutrition';
import { mergeFoodLogUpdate } from '../shared/chatActions';
import type { FoodLog } from '../shared/types';
const food: FoodLog = {
  id: 'food', date: '2026-12-25', meal: 'lunch', createdAt: '2026-12-25T10:00:00Z',
  name: 'Snack', source: 'manual', serving: '100 g', servingGrams: 100,
  macros: { calories: 180, protein: 5, carbs: 30, fat: 5 }, sugar: 10,
};
describe('last dairy nutrition check for trans fat and added sugar', () => {
  it('removes impossible label values in all copies without inventing zero', () => {
    const result = checkedFoodNutrition({
      ...food, transFat: 20, addedSugar: 15,
      micronutrients: { trans_fat_g: 20, added_sugar_g: 15, iron_mg: 2 },
      nutritionPer100g: { ...food.macros, transFat: 20, addedSugar: 15 },
    });
    expect(result.transFat).toBeUndefined();
    expect(result.addedSugar).toBeUndefined();
    expect(result.micronutrients).toEqual({ iron_mg: 2 });
    expect(result.nutritionPer100g).toEqual(food.macros);
    expect(result.missingNutrients).toEqual(expect.arrayContaining(['trans fat', 'added sugar']));
    expect(result.sugar).toBe(10);
  });
  it('rejects impossible micronutrient-only values and preserves legitimate zero', () => {
    const invalid = checkedFoodNutrition({ ...food, micronutrients: { trans_fat_g: -1, added_sugar_g: Number.NaN } });
    expect(invalid.micronutrients).toBeUndefined();
    const unchanged = { ...food, transFat: 0, addedSugar: 0 };
    expect(checkedFoodNutrition(unchanged)).toBe(unchanged);
  });
  it('an optional-only edit triggers the store physical check', () => {
    const source = readFileSync('src/store.tsx', 'utf8');
    const begin = source.indexOf('const nutritionChanged =', source.indexOf('async updateFoodLog(logId, patch)'));
    const end = source.indexOf('updated = nutritionChanged', begin);
    const check = new Function('merged', 'existing', source.slice(begin, end) + ';return nutritionChanged;');
    for (const edit of [{ transFat: 7 }, { addedSugar: 12 }, { micronutrients: { trans_fat_g: 7 } }, { micronutrients: { added_sugar_g: 12 } }]) {
      const merged = mergeFoodLogUpdate(food, edit);
      expect(check(merged, food)).toBe(true);
      expect(checkedFoodNutrition(merged).missingNutrients?.length).toBe(1);
    }
  });
});
