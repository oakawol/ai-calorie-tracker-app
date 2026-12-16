import { describe, expect, it } from 'vitest';
import { microSummary } from '../shared/microSummary';
import { combineFoods } from '../shared/foodHistory';
import { sumMacros } from '../shared/nutrition';
import type { Food, FoodLog, IndianFood } from '../shared/types';

const catalogue: IndianFood[] = [{
  id: 'generic-shake', name: 'Shake', local_names: [], category: 'Drinks', serving_label: '1 glass',
  serving_grams: 250, calories: 200, protein_g: 10, carbs_g: 30, fat_g: 5, fiber_g: 2,
  micronutrients: { fiber_g: 2, sugar_g: 20, sodium_mg: 100, saturated_fat_g: 3, calcium_mg: 200 } as IndianFood['micronutrients'],
}];

const log = (patch: Partial<FoodLog>): FoodLog => ({
  id: 'log', name: 'Shake', serving: '1 × 1 glass (1 serving)', source: 'manual',
  macros: { calories: 447, protein: 30, carbs: 60, fat: 10 },
  date: '2026-12-16', meal: 'dinner', createdAt: '2026-12-16T15:00:00.000Z', ...patch,
});

describe('fiber totals', () => {
  it('uses the entered dinner shake fiber instead of a catalogue match', () => {
    const entries = [
      log({ id: 'lunch', name: 'Lunch', meal: 'lunch', fiber: 4, macros: { calories: 1116, protein: 35, carbs: 127, fat: 51 } }),
      log({ id: 'shake', fiber: 30, sugar: 5, sodiumMg: 250, saturatedFat: 1 }),
    ];
    const summary = microSummary(entries, catalogue);
    expect(sumMacros(entries)).toEqual({ calories: 1563, protein: 65, carbs: 187, fat: 61 });
    expect(summary.fiberG).toBe(34);
    expect(summary.sugarG).toBe(5);
    expect(summary.rows.find(row => row.key === 'sodium_mg')?.value).toBe(250);
    expect(summary.rows.find(row => row.key === 'calcium_mg')?.value).toBe(200);
  });

  it('does not scale already scaled diary nutrients again', () => {
    const summary = microSummary([log({ serving: '2 × 1 glass (2 serving)', fiber: 60 })], catalogue);
    expect(summary.fiberG).toBe(60);
    expect(summary.rows.find(row => row.key === 'calcium_mg')?.value).toBe(400);
  });

  it('recovers legacy fiber from per 100 g nutrition and logged grams', () => {
    const summary = microSummary([log({
      fiber: undefined, servingGrams: 50,
      nutritionPer100g: { calories: 894, protein: 60, carbs: 120, fat: 20, fiber: 60 },
    })], catalogue);
    expect(summary.fiberG).toBe(30);
  });

  it('updates exactly when quantity changes or the shake is deleted', () => {
    const lunch = log({ id: 'lunch', name: 'Lunch', meal: 'lunch', fiber: 4 });
    const one = log({ id: 'shake', fiber: 30 });
    const half = { ...one, serving: '0.5 × 1 glass (0.5 serving)', fiber: 15 };
    expect(microSummary([lunch, one], catalogue).fiberG).toBe(34);
    expect(microSummary([lunch, half], catalogue).fiberG).toBe(19);
    expect(microSummary([lunch], catalogue).fiberG).toBe(4);
  });

  it('keeps optional nutrients when foods are combined', () => {
    const foods: Food[] = [
      { id: 'a', name: 'Shake', serving: '1 glass', source: 'manual', fiber: 30, sugar: 5, waterMl: 300, macros: { calories: 447, protein: 30, carbs: 60, fat: 10 } },
      { id: 'b', name: 'Fruit', serving: '1 piece', source: 'search', fiber: 4, sugar: 10, waterMl: 80, macros: { calories: 100, protein: 1, carbs: 25, fat: 0 } },
    ];
    expect(combineFoods('Dinner', foods)).toMatchObject({ fiber: 34, sugar: 15, waterMl: 380 });
  });
});

import { getBundledIndianFoods } from '../src/services/indianFoods';

describe('ingredient micronutrient totals', () => {
  it('recalculates the existing Jhatva shake from ingredient quantities', () => {
    const jhatva = log({
      id: 'jhatva', name: 'JHATVA SHAKE',
      serving: '1 × 2 banana, 60 gm oats, 300 ml full cream amul milk, 4 kaju, 4 badam, 2 tablespoon chia seeds (1 serving)',
      macros: { calories: 640, protein: 22, carbs: 80, fat: 26 },
    });
    const summary = microSummary([jhatva], getBundledIndianFoods());
    const row = (key: string) => summary.rows.find(item => item.key === key)!;
    expect(summary.matched).toBe(1);
    expect(summary.fiberG).toBe(20.3);
    expect(row('calcium_mg').value).toBe(576.8);
    expect(row('potassium_mg').value).toBe(1555.7);
    expect(row('magnesium_mg').value).toBe(283.7);
    expect(row('vitamin_c_mg').value).toBe(17.8);
    expect(row('vitamin_b12_mcg').value).toBe(1.6);
    expect(row('vitamin_d_mcg').value).toBe(3.3);
    expect(row('iron_mg').value).toBe(5.5);
    expect(summary.vitaminsPct).toBeGreaterThan(0);
    expect(summary.mineralsPct).toBeGreaterThan(0);
    expect(row('sugar_g').coveragePct).toBeLessThan(100);
    expect(row('vitamin_a_mcg').coveragePct).toBeLessThan(100);
  });

  it('keeps unknown custom food nutrients unknown instead of fake zero', () => {
    const summary = microSummary([log({ name: 'Mystery custom food', serving: '1 × 1 serving (1 serving)' })], getBundledIndianFoods());
    expect(summary.matched).toBe(0);
    expect(summary.vitaminsPct).toBeNull();
    expect(summary.mineralsPct).toBeNull();
    expect(summary.rows.every(row => !row.known && row.coveragePct === 0)).toBe(true);
  });

  it('uses stored custom micronutrients exactly', () => {
    const summary = microSummary([log({ name: 'Custom shake', micronutrients: { calcium_mg: 500, vitamin_d_mcg: 10 } })], []);
    expect(summary.rows.find(row => row.key === 'calcium_mg')).toMatchObject({ value: 500, known: true, coveragePct: 100 });
    expect(summary.rows.find(row => row.key === 'vitamin_d_mcg')).toMatchObject({ value: 10, known: true, coveragePct: 100 });
  });
});
