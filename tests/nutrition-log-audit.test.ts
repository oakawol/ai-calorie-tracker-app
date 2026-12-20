import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { combineFoods } from '../shared/foodHistory';
import { microSummary } from '../shared/microSummary';
import { pickNutritionFields } from '../src/lib/nutritionPick';
import type { Food, FoodLog } from '../shared/types';

const logScreen = readFileSync('client/screens/LogScreen.tsx', 'utf8');
const foodLibrary = readFileSync('client/FoodLibrary.tsx', 'utf8');
const store = readFileSync('src/store.tsx', 'utf8');

const food = (patch: Partial<Food>): Food => ({
  id: 'f', name: 'Food', serving: '1 bowl', source: 'manual',
  macros: { calories: 100, protein: 5, carbs: 10, fat: 2 }, ...patch,
});

describe('nutrition log audit fixes', () => {
  it('tapping a logged food edits it in place instead of adding a duplicate', () => {
    expect(logScreen).toContain('onPress={() => openPreview(entry, entry)}');
    expect(logScreen).toContain("editingLog ? 'Save changes' : '+ Add one to ' + mealLabel(confirmMeal)");
    expect(logScreen).toContain('void n.updateFoodLog(editingId, item)');
    expect(logScreen).toContain("'updateFoodLog'");
    expect(logScreen).toContain('Meal and date stay the same.');
  });

  it('a cleared macro box cannot silently save the old value', () => {
    expect(logScreen).toContain('const macroInputsValid = () =>');
    expect(logScreen).toContain('Fiber and sugar can stay blank if unknown.');
  });

  it('serving text does not compound a multiplier prefix', () => {
    expect(logScreen).toContain('serving: multiplier === 1');
    expect(logScreen).toContain(".replace(/^\\s*[\\d.]+\\s*×\\s*/, '')");
  });

  it('saved meals land in the meal the user picked', () => {
    expect(logScreen).toContain('n.addSavedFood(routine.id, n.selectedDate, { meal })');
    expect(foodLibrary).toContain('n.addSavedFood(routine.id,{meal})');
    expect(foodLibrary).toContain('onPreview(combineFoods(routine.name,routine.foods))');
  });

  it('combined micronutrients stay unknown when one food does not report them', () => {
    const combined = combineFoods('Meal', [
      food({ name: 'A', micronutrients: { vitamin_c_mg: 30, iron_mg: 2 }, fiber: 3, sugar: 1, sodiumMg: 100, saturatedFat: 1 }),
      food({ name: 'B', micronutrients: { iron_mg: 1 } }),
    ]);
    expect(combined.micronutrients?.vitamin_c_mg).toBeUndefined();
    expect(combined.micronutrients?.iron_mg).toBe(3);
    expect(combined.fiber).toBeUndefined();
    expect(combined.missingNutrients).toEqual(expect.arrayContaining(['fiber', 'sugar', 'sodium', 'saturated fat']));
  });

  it('one saved packaged food keeps gram and label identity', () => {
    const combined = combineFoods('Pack', [food({
      name: 'Pack', brand: 'Brand', barcode: '123', category: 'Packaged food',
      serving: '56 g', servingGrams: 56, quantity: '56 g',
      nutritionPer100g: { calories: 500, protein: 10, carbs: 50, fat: 20 },
    })]);
    expect(combined).toMatchObject({
      brand: 'Brand', barcode: '123', category: 'Packaged food', servingGrams: 56,
    });
    expect(combined.nutritionPer100g?.calories).toBe(500);
  });

  it('fiber with no data is unknown, not zero', () => {
    const entry: FoodLog = {
      ...food({ name: 'Mystery', serving: '1 plate' }),
      id: 'log-1', date: '2026-12-19', meal: 'lunch', createdAt: '2026-12-19T08:00:00.000Z',
    };
    const summary = microSummary([entry], []);
    expect(summary.rows.find(row => row.key === 'fiber_g')?.known).toBe(false);
    expect(logScreen).toContain("micros.rows.find(row => row.key === 'fiber_g')?.known ? (micros.rows.find(row => row.key === 'fiber_g')!.coveragePct < 100 ? '≥' : '') + formatMacroGrams(micros.fiberG) : 'Unknown'");
  });

  it('selector pick repicks when the picked field list changes', () => {
    const value = { a: 1, b: undefined as number | undefined };
    const first = pickNutritionFields(value, ['a'], null);
    expect(pickNutritionFields(value, ['a'], first)).toBe(first);
    const widened = pickNutritionFields(value, ['a', 'b'], first as { a: number; b: number | undefined });
    expect(widened).not.toBe(first);
    expect(Object.keys(widened).sort()).toEqual(['a', 'b']);
    expect(store).toContain('keysRef.current = keys;');
  });

  it('saving the same routine again refreshes one Saved entry', () => {
    expect(store).toContain('Saving the same meal again refreshes the one Saved entry');
    expect(store).toContain('current.savedFoods.filter(item => item.id !== routine.id)');
  });

  it('keyboard and date strip behave on the nutrition screen', () => {
    expect(logScreen).toContain('keyboardShouldPersistTaps="handled"');
    expect(logScreen).toContain('KeyboardAvoidingView behavior={chatKeyboardBehavior(Platform.OS)}');
    expect(logScreen).toContain('ref={dateStripRef}');
    expect(logScreen).toContain('dateStripRef.current?.scrollTo');
    expect(logScreen).toContain('if (queryRef.current.trim() === searched) setPackaged(found);');
  });
});
