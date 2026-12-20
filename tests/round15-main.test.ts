import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { evaluateWeeklyCoach } from '../shared/adaptiveCoach';
import { rebalanceRemainingMacros } from '../shared/algorithms';
import { frequentFoods } from '../shared/foodHistory';
import { scaleIngredientEstimates } from '../shared/ingredientEstimate';
import { microSummary } from '../shared/microSummary';
import { quantityBase } from '../shared/quantityUnits';
import type { Food, FoodHistoryEntry, FoodLog, IndianFood, Profile } from '../shared/types';
import { foodSnapshot } from '../src/lib/accountData';
import { indianFoodToFood } from '../src/utils/foodSearch';

const read = (path: string) => readFileSync(path, 'utf8');

const profile: Profile = {
  displayName: 'QA', age: 30, height: 180, weight: 80, targetWeight: 75,
  sex: 'male', activity: 1.45, goal: 'lose', weeklyRateKg: 0.5,
};

const food = (patch: Partial<Food> = {}): Food => ({
  id: 'food', name: 'Meal', serving: '1 plate', source: 'manual',
  macros: { calories: 400, protein: 20, carbs: 40, fat: 15 },
  ...patch,
});

const log = (patch: Partial<FoodLog> = {}): FoodLog => ({
  ...food(), date: '2026-12-20', meal: 'lunch', createdAt: '2026-12-20T07:30:00',
  ...patch,
});

const catalogueFood = (patch: Partial<IndianFood> = {}): IndianFood => ({
  id: 'catalogue-food', name: 'Catalogue Food', local_names: [], category: 'Test',
  serving_label: '1 serving', serving_grams: 50,
  calories: 200, protein_g: 10, carbs_g: 20, fat_g: 8, fiber_g: 3,
  ...patch,
});

describe('round fifteen main fixes', () => {
  it('goal validation ignores the manualGoals flag and checks numeric fields only', () => {
    const goals = {
      calories: 2000, protein: 150, carbs: 200, fat: 60,
      fiber: 30, waterMl: 2500, manualGoals: true,
    };
    const coach = evaluateWeeklyCoach({
      profile, goals, weights: [], logs: [], completedDays: [], asOfDate: '2026-12-13',
    });
    expect(coach.status).toBe('insufficient_data');
    expect(coach.previousGoals.manualGoals).toBe(true);

    const remaining = rebalanceRemainingMacros(goals, {
      calories: 1000, protein: 100, carbs: 100, fat: 30,
    });
    expect(remaining).toMatchObject({ calories: 1000, protein: 50 });
    expect(remaining.carbs).toBeGreaterThan(0);
    expect(remaining.fat).toBeGreaterThan(0);

    // The flag is ignored, real numeric damage is still rejected.
    expect(() => rebalanceRemainingMacros({ ...goals, fiber: -1 }, {
      calories: 0, protein: 0, carbs: 0, fat: 0,
    })).toThrow(RangeError);
    expect(() => evaluateWeeklyCoach({
      profile, goals: { ...goals, protein: Number.NaN },
      weights: [], logs: [], completedDays: [], asOfDate: '2026-12-13',
    })).toThrow(RangeError);
  });

  it('quantity parser reads decimal, fraction, mixed, and vulgar quantities', () => {
    expect(quantityBase(food({ serving: '1/2 plate' })).plates).toBe(0.5);
    expect(quantityBase(food({ serving: '1 1/2 plates' })).plates).toBe(1.5);
    expect(quantityBase(food({ serving: '1.5 plates' })).plates).toBe(1.5);
    expect(quantityBase(food({ serving: '½ katori' }))).toMatchObject({ plates: 0.5, plateLabel: 'Katori' });
    expect(quantityBase(food({ serving: '1½ plates' })).plates).toBe(1.5);
    expect(quantityBase(food({ serving: '1/2 × 1 plate (4 pieces)' })))
      .toMatchObject({ plates: 0.5, pieces: 4 });
    expect(quantityBase(food({ serving: '1 1/2 × 2 pieces' })).pieces).toBe(3);
    expect(quantityBase(food({ serving: '1/2 kg' })).grams).toBe(500);
    expect(quantityBase(food({ serving: '1 1/2 litre' })).grams).toBe(1500);
    expect(quantityBase(food({ serving: '1/2 banana' })).pieces).toBe(0.5);
    expect(quantityBase(food({ serving: '2 1/2 rotis' })).pieces).toBe(2.5);

    const fromIngredients = quantityBase(food({
      ingredients: [
        { name: 'Flour', quantity: '1/4 kg', source: 'test', estimated_calories: 900, protein_g: 25, carbs_g: 190, fat_g: 3 },
        { name: 'Water', quantity: '100 g', source: 'test', estimated_calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
      ],
    }));
    expect(fromIngredients.grams).toBe(350);
  });

  it('ingredient quantity scaling handles fractions and scales both range ends', () => {
    const scaled = (quantity: string, multiplier: number) => scaleIngredientEstimates([{
      name: 'Item', quantity, source: 'test',
      estimated_calories: 100, protein_g: 5, carbs_g: 10, fat_g: 4,
    }], multiplier)![0]!.quantity;

    expect(scaled('1/2 cup', 2)).toBe('1 cup');
    expect(scaled('1 1/2 cup', 2)).toBe('3 cup');
    expect(scaled('1.5 cup', 2)).toBe('3 cup');
    expect(scaled('½ cup', 2)).toBe('1 cup');
    expect(scaled('1/2 cup', 0.5)).toBe('0.25 cup');
    expect(scaled('100-150 g', 2)).toBe('200-300 g');
    expect(scaled('100–150 g', 2)).toBe('200–300 g');
    expect(scaled('1/2-1 cup', 2)).toBe('1-2 cup');
    expect(scaled('1 to 2 pieces', 2)).toBe('2 to 4 pieces');
    expect(scaled('100-150 g', 0.5)).toBe('50-75 g');
    expect(scaled('3 medium', 2)).toBe('6 medium');
  });

  it('food snapshot keeps the scan food type', () => {
    expect(foodSnapshot(food({ scanFoodType: 'packet' })).scanFoodType).toBe('packet');
    expect(foodSnapshot(food({ scanFoodType: 'home_meal' })).scanFoodType).toBe('home_meal');
    expect(foodSnapshot(food()).scanFoodType).toBeUndefined();
  });

  it('catalogue conversion scales sodium and saturated fat per 100 g', () => {
    const converted = indianFoodToFood(catalogueFood({
      micronutrients: { sugar_g: 5, sodium_mg: 200, saturated_fat_g: 2 },
    }));
    expect(converted).toMatchObject({ sugar: 5, sodiumMg: 200, saturatedFat: 2 });
    expect(converted.nutritionPer100g).toMatchObject({ sugar: 10, sodiumMg: 400, saturatedFat: 4 });
    expect(converted.missingNutrients).toBeUndefined();
  });

  it('catalogue nutrients the source does not report stay unknown', () => {
    const unknown = indianFoodToFood(catalogueFood({ micronutrients: { iron_mg: 1 } }));
    expect(unknown.sugar).toBeUndefined();
    expect(unknown.sodiumMg).toBeUndefined();
    expect(unknown.saturatedFat).toBeUndefined();
    expect(unknown.nutritionPer100g?.sugar).toBeUndefined();
    expect(unknown.nutritionPer100g?.sodiumMg).toBeUndefined();
    expect(unknown.nutritionPer100g?.saturatedFat).toBeUndefined();
    expect(unknown.missingNutrients).toEqual(['sugar', 'sodium', 'saturated fat']);

    const partial = indianFoodToFood(catalogueFood({ micronutrients: { sugar_g: 5 } }));
    expect(partial.missingNutrients).toEqual(['sodium', 'saturated fat']);

    const summary = microSummary([log({ ...unknown })], [catalogueFood({ micronutrients: { iron_mg: 1 } })]);
    for (const key of ['sugar_g', 'sodium_mg', 'saturated_fat_g'] as const) {
      const row = summary.rows.find(item => item.key === key)!;
      expect(row.known).toBe(false);
      expect(row.coveragePct).toBe(0);
    }
  });

  it('weekly report calls a nutrient low only at full coverage', () => {
    const weekly = read('client/screens/WeeklyReportScreen.tsx');
    expect(weekly).toContain('(microTotals.coverage[item.key] ?? 0) >= 100');
    expect(weekly).toContain('Partial coverage is only a floor');
  });

  it('micro summary caches per entry and the alias index keeps the earliest tie winner', () => {
    const source = read('shared/microSummary.ts');
    expect(source).toContain('ENTRY_ESTIMATE_CACHE = new WeakMap<FoodLog, WeakMap<CatalogueIndex, EntryEstimate>>()');
    expect(source).toContain('aliasesByFirstWord');

    const entry = log({
      name: 'Sweet bowl',
      serving: '1 serving',
      ingredients: [{
        name: 'sweet fruit bowl', quantity: '100 g', source: 'test',
        estimated_calories: 100, protein_g: 2, carbs_g: 20, fat_g: 1,
      }],
    });
    const reversedAlias = catalogueFood({
      id: 'reversed', name: 'Reversed', local_names: ['fruit sweet'],
      serving_grams: 100, micronutrients: { calcium_mg: 333 },
    });
    const first = catalogueFood({
      id: 'first', name: 'First', local_names: ['sweet fruit'],
      serving_grams: 100, micronutrients: { calcium_mg: 111 },
    });
    const second = catalogueFood({
      id: 'second', name: 'Second', local_names: ['sweet fruit'],
      serving_grams: 100, micronutrients: { calcium_mg: 222 },
    });
    const calcium = (catalogue: IndianFood[]) =>
      microSummary([entry], catalogue).rows.find(row => row.key === 'calcium_mg')!.value;

    // Same alias, same score: the earliest catalogue entry wins, and the
    // reversed alias never matches the phrase word order.
    const catalogue = [reversedAlias, first, second];
    expect(calcium(catalogue)).toBe(111);
    // Repeat over the same entry and catalogue is the cached estimate.
    expect(calcium(catalogue)).toBe(111);
    // A different catalogue is a different cache slot for the same entry.
    expect(calcium([second, first])).toBe(222);
  });

  it('frequent foods keeps the bounded top limit with the same tie order', () => {
    let seed = 42;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const history: FoodHistoryEntry[] = Array.from({ length: 300 }, (_, index) => ({
      ...food({ id: `food-${Math.floor(random() * 12)}`, name: `Food ${index}` }),
      lastLoggedAt: new Date(Date.UTC(2026, 11, 1 + Math.floor(random() * 5))).toISOString(),
      logCount: 1 + Math.floor(random() * 4),
    }));
    const reference = (limit: number) => history
      .map(entry => ({ entry, time: Date.parse(entry.lastLoggedAt) }))
      .sort((a, b) => b.entry.logCount - a.entry.logCount || b.time - a.time
        || a.entry.id.localeCompare(b.entry.id))
      .slice(0, Math.max(0, limit))
      .map(item => item.entry);

    for (const limit of [0, 1, 5, 20, 300, 1000]) {
      expect(frequentFoods(history, limit)).toEqual(reference(limit));
    }
    expect(frequentFoods(history, 2.5)).toEqual(reference(2));
    expect(frequentFoods(history, Number.NaN)).toEqual([]);
    expect(frequentFoods([], 20)).toEqual([]);
    expect(read('shared/foodHistory.ts')).toContain('Bounded selection');
  });
});
