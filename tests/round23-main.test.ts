import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { diaryDateFor } from '../shared/appSettingsLogic';
import { mergeFoodLogUpdate } from '../shared/chatActions';
import { FASTING_MAX_HOURS, fastingGapForDate, fastingHoursToday } from '../shared/fasting';
import { combineFoods, foodHistoryKey } from '../shared/foodHistory';
import { cleanIngredientEstimates } from '../shared/ingredientEstimate';
import { microRowTone, microSummary } from '../shared/microSummary';
import { checkedFoodNutrition, estimateCapsForGrams, targetDirectionError } from '../shared/nutrition';
import { routineWeekScore } from '../shared/routines';
import { foodFromScannerEstimate } from '../shared/scannerFood';
import { DEFAULT_GOALS, DEFAULT_PROFILE } from '../shared/seed';
import type { Food, FoodLog, IndianFood } from '../shared/types';
import { buildWidgetSnapshot } from '../shared/widgetData';
import { validateEstimate } from '../src/services/aiMealScanner';

const read = (path: string) => readFileSync(path, 'utf8');

const log = (patch: Partial<FoodLog> = {}): FoodLog => ({
  id: 'log',
  name: 'Meal',
  serving: '1 serving',
  source: 'manual',
  macros: { calories: 400, protein: 20, carbs: 40, fat: 15 },
  date: '2026-12-20',
  meal: 'lunch',
  createdAt: '2026-12-20T07:30:00',
  ...patch,
});

const catalogueFood = (patch: Partial<IndianFood> = {}): IndianFood => ({
  id: 'catalogue-food',
  name: 'Catalogue Food',
  local_names: [],
  category: 'Test',
  serving_label: '1 serving',
  serving_grams: 100,
  calories: 200,
  protein_g: 10,
  carbs_g: 20,
  fat_g: 8,
  fiber_g: 4,
  micronutrients: { calcium_mg: 500, vitamin_d_mcg: 10 },
  ...patch,
});

describe('round 23 main fixes', () => {
  it('a no change edit leaves a completed day completed', () => {
    const store = read('src/store.tsx');
    expect(store).toContain('if (diaryValuesEqual(updated, existing)) return current;');
    expect(store).not.toContain(
      'diaryValuesEqual(updated, existing) && !current.completedDays.includes(existing.date)',
    );
    // A real edit still reopens the day exactly once in this path,
    // with a versioned tombstone so a stale copy cannot union it back.
    expect(store.match(/withCompletedDayState\(current, existing\.date, false\)/g)).toHaveLength(1);
  });

  it('widget fiber goal uses the shared resolver and fiberKnown needs every entry', () => {
    const date = '2026-12-20';
    const custom = buildWidgetSnapshot({
      logs: [log({ fiber: 10 })],
      goals: { ...DEFAULT_GOALS, fiber: 30 },
      profile: { ...DEFAULT_PROFILE, fiberGoalG: 42 },
      date,
    });
    expect(custom.fiberGoal).toBe(42);
    expect(custom.fiberKnown).toBe(true);

    const formula = buildWidgetSnapshot({
      logs: [],
      goals: DEFAULT_GOALS,
      profile: { ...DEFAULT_PROFILE, sex: 'female' },
      date,
    });
    expect(formula.fiberGoal).toBe(25);
    expect(formula.fiberKnown).toBe(true);

    const partial = buildWidgetSnapshot({
      logs: [log({ id: 'known', fiber: 10 }), log({ id: 'unknown' })],
      goals: { ...DEFAULT_GOALS, fiber: 30 },
      profile: DEFAULT_PROFILE,
      date,
    });
    expect(partial.fiberKnown).toBe(false);
    expect(partial.fiberOver).toBe(false);

    const widgetData = read('shared/widgetData.ts');
    expect(widgetData).toContain('resolveFiberGoalG(input.profile, input.goals)');
    expect(widgetData).toContain('entries.every(entry =>');
    const widgetSync = read('client/WidgetSync.tsx');
    expect(widgetSync).toContain("coveragePct ?? 0) >= 100");
    // Android ditto: unknown stays unknown on the native widget too.
    const android = read('plugins/widget/android/OakawolWidgetProvider.kt');
    expect(android).toContain('!fiberKnown -> "UNKNOWN"');
    expect(android).toContain('if (hasSnapshot && fiberKnown) trim(value("fiberValue", fiberGoal)) + "g" else "?"');
  });

  it('limit nutrients are yellow under the limit and coral at or over it, never green', () => {
    for (const key of ['sugar_g', 'sodium_mg', 'saturated_fat_g'] as const) {
      expect(microRowTone(key, 0)).toBe('yellow');
      expect(microRowTone(key, 70)).toBe('yellow');
      expect(microRowTone(key, 99)).toBe('yellow');
      expect(microRowTone(key, 100)).toBe('coral');
      expect(microRowTone(key, 150)).toBe('coral');
    }
    expect(microRowTone('fiber_g', 80)).toBe('green');
    expect(microRowTone('fiber_g', 50)).toBe('yellow');
    expect(microRowTone('fiber_g', 10)).toBe('coral');
    const card = read('client/MicronutrientsCard.tsx');
    expect(card).toContain('color={C[microRowTone(row.key, row.exactPct)]}');
  });

  it('fasting finds the latest meal beyond yesterday inside a sane cap', () => {
    const twoDaysAgo = log({
      id: 'old-dinner',
      name: 'Old dinner',
      date: '2026-12-18',
      createdAt: '2026-12-18T20:00:00',
    });
    const result = fastingHoursToday(
      [twoDaysAgo],
      '2026-12-20',
      Date.parse('2026-12-20T08:00:00'),
    );
    expect(result.hours).toBeCloseTo(36);
    expect(result.lastMealName).toBe('Old dinner');

    const exactlyCap = fastingHoursToday(
      [log({ date: '2026-12-18', createdAt: '2026-12-18T08:00:00' })],
      '2026-12-20',
      Date.parse('2026-12-20T08:00:00'),
    );
    expect(exactlyCap.hours).toBe(FASTING_MAX_HOURS);

    const stale = fastingHoursToday(
      [log({ date: '2026-12-17', createdAt: '2026-12-17T20:00:00' })],
      '2026-12-20',
      Date.parse('2026-12-20T10:00:00'),
    );
    expect(stale).toEqual({ hours: null, lastMealName: null });

    const futureIgnored = fastingHoursToday(
      [
        log({ id: 'future', name: 'Future', createdAt: '2026-12-20T20:00:00' }),
        log({ id: 'dinner', name: 'Dinner', date: '2026-12-19', createdAt: '2026-12-19T20:00:00' }),
      ],
      '2026-12-20',
      Date.parse('2026-12-20T08:00:00'),
    );
    expect(futureIgnored.hours).toBeCloseTo(12);
    expect(futureIgnored.lastMealName).toBe('Dinner');

    const breakfast = log({ id: 'bf', createdAt: '2026-12-20T08:00:00' });
    expect(fastingGapForDate([twoDaysAgo, breakfast], '2026-12-20')).toBeCloseTo(36);
    expect(fastingGapForDate([
      log({ date: '2026-12-17', createdAt: '2026-12-17T20:00:00' }),
      breakfast,
    ], '2026-12-20')).toBeNull();
  });

  it('a routine created before the day cutoff belongs to that diary day', () => {
    const createdDate = diaryDateFor(new Date(2026, 11, 20, 2, 0), 4);
    expect(createdDate).toBe('2026-12-19');
    const score = routineWeekScore(
      [{ id: 'r1', name: 'Walk', doneDates: [], createdDate }],
      ['2026-12-19', '2026-12-20'],
    );
    expect(score.perRoutine[0]).toEqual({ id: 'r1', done: 0, possible: 2 });

    const store = read('src/store.tsx');
    expect(store).toContain(
      'createdDate: diaryDateFor(new Date(), current.appSettings.dayCutoffHour)',
    );
    expect(store).not.toContain('createdDate: localDate()');
  });

  it('catalogue micros scale by the exact logged portion, even a tiny one', () => {
    const catalogue = [catalogueFood()];
    const row = (entry: FoodLog, key: string) =>
      microSummary([entry], catalogue).rows.find(item => item.key === key)!;

    const oneGram = log({ name: 'Catalogue Food', servingGrams: 1 });
    expect(row(oneGram, 'calcium_mg').value).toBe(5);
    expect(row(oneGram, 'vitamin_d_mcg').value).toBe(0.1);
    expect(row(oneGram, 'fiber_g').value).toBe(0.04);

    const tiny = log({ name: 'Catalogue Food', servingGrams: 0.1 });
    expect(row(tiny, 'calcium_mg').value).toBe(0.5);
    expect(row(tiny, 'fiber_g').value).toBe(0.004);
    expect(row(tiny, 'fiber_g').valueLabel).toBe('0.004');
    expect(row(tiny, 'fiber_g').known).toBe(true);

    // Serving grams already include the quantity, so no double count.
    const doubled = log({
      name: 'Catalogue Food',
      serving: '2 × 1 serving',
      servingGrams: 20,
    });
    expect(row(doubled, 'calcium_mg').value).toBe(100);

    const fullServing = log({ name: 'Catalogue Food' });
    expect(row(fullServing, 'calcium_mg').value).toBe(500);
  });

  it('profile target direction is checked for lose and gain in both saves', () => {
    expect(targetDirectionError('lose', 80, 75)).toBeNull();
    expect(targetDirectionError('lose', 80, 80)).toContain('below your current weight');
    expect(targetDirectionError('lose', 80, 85)).toContain('below your current weight');
    expect(targetDirectionError('gain', 60, 65)).toBeNull();
    expect(targetDirectionError('gain', 60, 60)).toContain('above your current weight');
    expect(targetDirectionError('gain', 60, 55)).toContain('above your current weight');
    expect(targetDirectionError('maintain', 70, 70)).toBeNull();
    for (const message of [
      targetDirectionError('lose', 80, 85),
      targetDirectionError('gain', 60, 55),
    ]) {
      expect(message).not.toMatch(/[-–—]/);
    }

    const profile = read('client/screens/ProfileScreen.tsx');
    expect(profile).toContain(
      'targetDirectionError(n.profile.goal, latestWeight, targetKg)',
    );
    expect(profile).toContain(
      'targetDirectionError(merged.goal, merged.weight, merged.targetWeight)',
    );
  });

  it('client caps scale with known grams and unknown weight keeps the old caps', () => {
    // Same formula as the server estimateCapsForGrams.
    expect(estimateCapsForGrams()).toEqual({
      calories: 20000, macro: 3000, optional: 1000, sodiumMg: 100000,
    });
    expect(estimateCapsForGrams(0)).toEqual(estimateCapsForGrams());
    expect(estimateCapsForGrams(Number.NaN)).toEqual(estimateCapsForGrams());
    expect(estimateCapsForGrams(5000)).toEqual({
      calories: 47510, macro: 5100, optional: 5100, sodiumMg: 2000000,
    });
    // Clamped at the largest pack weight, exactly like the server.
    expect(estimateCapsForGrams(99999)).toEqual(estimateCapsForGrams(5000));

    // Honest 5 kg pack: calories past the old flat cap, carbs past
    // the old macro cap, sugar and sodium past the old optional caps.
    const bigEstimate = {
      food_type: 'packet',
      food_name: 'Big Rice Bag',
      brand: 'Big',
      serving_description: '1 pack (5000 g)',
      serving_grams: 5000,
      pack_weight_grams: 5000,
      estimated_calories: 22400,
      protein_g: 500,
      carbs_g: 3500,
      fat_g: 800,
      fiber_g: 400,
      sugar_g: 1200,
      sodium_mg: 1500000,
      saturated_fat_g: 400,
      confidence: 'high',
    };
    const estimate = validateEstimate(bigEstimate);
    expect(estimate.estimated_calories).toBe(22400);
    expect(estimate.carbs_g).toBe(3500);
    expect(estimate.sugar_g).toBe(1200);
    expect(estimate.sodium_mg).toBe(1500000);

    // The same numbers with no known weight stay blocked, never
    // guessed into a large pack.
    const { serving_grams: _serving, pack_weight_grams: _pack, ...unknownWeight } = bigEstimate;
    expect(() => validateEstimate(unknownWeight)).toThrow(/incomplete/);
    // Impossible calories for a known 5 kg pack are not kept either:
    // they fall back to the macro total instead of the false claim.
    expect(validateEstimate({ ...bigEstimate, estimated_calories: 99999 })
      .estimated_calories).toBe(22400);
    expect(() => validateEstimate({ ...bigEstimate, carbs_g: 6000 })).toThrow(/incomplete/);
    // Impossible optional values stay unknown, never zero.
    const dropped = validateEstimate({
      food_name: 'Small Meal', serving_description: '1 serving',
      estimated_calories: 165, protein_g: 10, carbs_g: 20, fat_g: 5,
      sugar_g: 5000, sodium_mg: 500000, confidence: 'high',
    });
    expect(dropped.sugar_g).toBeUndefined();
    expect(dropped.sodium_mg).toBeUndefined();

    // Ingredient caps scale with one stated ingredient weight only.
    const ingredient = {
      name: 'Big Rice Bag', source: 'label',
      estimated_calories: 22400, protein_g: 500, carbs_g: 3500,
      fat_g: 800, fiber_g: 400, sugar_g: 1200,
    };
    expect(cleanIngredientEstimates([{ ...ingredient, quantity: '5 kg' }])?.[0])
      .toMatchObject({ estimated_calories: 22400, carbs_g: 3500, sugar_g: 1200 });
    expect(() => cleanIngredientEstimates([{ ...ingredient, quantity: '1 pack' }])).toThrow();
    expect(() => cleanIngredientEstimates([{ ...ingredient, quantity: '5000 g + 5000 g' }])).toThrow();
    expect(() => cleanIngredientEstimates([{ ...ingredient, quantity: '100 g' }])).toThrow();

    // Scanner food, physical check, history, routine and log edit
    // all accept the honest pack through its known serving grams.
    const food = foodFromScannerEstimate(estimate, { packet: true });
    expect(food.servingGrams).toBe(5000);
    expect(checkedFoodNutrition(food).macros.calories).toBe(22400);
    expect(foodHistoryKey(food)).toMatch(/^history:/);
    expect(combineFoods('Big Rice Bag', [food]).macros.carbs).toBe(3500);
    expect(mergeFoodLogUpdate(log(), food).macros.calories).toBe(22400);

    // Unknown serving weight keeps the old caps in every log path.
    const unknownFood: Food = { ...food, servingGrams: undefined };
    expect(() => foodHistoryKey(unknownFood)).toThrow();
    expect(() => combineFoods('Big Rice Bag', [unknownFood])).toThrow();
    expect(() => mergeFoodLogUpdate(log(), unknownFood)).toThrow();
    // A known small serving cannot carry large pack numbers.
    const smallFood: Food = { ...food, servingGrams: 100 };
    expect(() => checkedFoodNutrition(smallFood)).toThrow();
    expect(() => combineFoods('Big Rice Bag', [smallFood])).toThrow();
    // A routine with any unknown weight keeps the old caps: the
    // partial known sum must not raise them.
    const banana: Food = {
      id: 'banana', name: 'Banana', serving: '1 banana', source: 'manual',
      macros: { calories: 100, protein: 1, carbs: 25, fat: 0 },
    };
    expect(() => combineFoods('Bag and banana', [food, banana])).toThrow(/routine/);

    // Store and log screen use the scaled caps, not the flat ones.
    const store = read('src/store.tsx');
    expect(store).toContain('estimateCapsForGrams(food.servingGrams)');
    expect(store).not.toContain('food.macros.calories > 20000');
    const logScreen = read('client/screens/LogScreen.tsx');
    expect(logScreen).toContain('estimateCapsForGrams(item.servingGrams)');
    expect(logScreen).toContain('estimateCapsForGrams(finalGrams)');
    expect(logScreen).toContain('quickCaps.calories');
    expect(logScreen).not.toContain('Number(quick.calories) > 20000');
    expect(logScreen).not.toContain('item.macros.calories > 20000');
    expect(logScreen).not.toContain('value > 3000');
  });
});
