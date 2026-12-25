import { describe, expect, it } from 'vitest';
import { isDuplicateMealAdd, mealAddFingerprint } from '../shared/instantMealAdd';
import type { Food } from '../shared/types';

const food: Food = {
  id: 'drink', name: 'Drink', serving: '200 ml', source: 'manual', macros: { calories: 100, protein: 1, carbs: 22, fat: 0 },
};
const fingerprint = (value: Food) => mealAddFingerprint(value, 'breakfast', '2026-12-21');
describe('optimistic meal add duplicate window', () => {
  it.each<Partial<Food>>([
    { waterMl: 200 }, { transFat: 0 }, { addedSugar: 5 }, { micronutrients: { vitamin_c_mg: 25 } },
  ])('never drops an add with different nutrition %o', patch => {
    const first = fingerprint(food);
    const recent = { fingerprint: first, logId: 'previous', at: 1000 };
    expect(isDuplicateMealAdd(recent, fingerprint({ ...food, ...patch }), 1200)).toBe(false);
  });
  it('still blocks a repeated identical tap even with micronutrient key order changed', () => {
    const original = { ...food, micronutrients: { vitamin_c_mg: 25, iron_mg: 2 } };
    const recent = { fingerprint: fingerprint(original), logId: 'previous', at: 1000 };
    expect(isDuplicateMealAdd(recent, fingerprint({ ...food, micronutrients: { iron_mg: 2, vitamin_c_mg: 25 } }), 1200)).toBe(true);
  });
});
