import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { buildAiCoachDaySummary } from '../shared/aiCoach';
import { buildChatContext } from '../shared/chatContext';
import { normalizeProduct } from '../shared/normalizeFood';
import { resolveFiberGoalG } from '../shared/nutrition';
import { latestBodyPerField, newestProgressPhotos } from '../shared/progressLatest';
import { DEFAULT_GOALS, DEFAULT_PROFILE } from '../shared/seed';
import type { Food, FoodLog } from '../shared/types';
import {
  ambiguousQuantityFoods,
  buildVoiceParsePrompt,
  quantitiesForFood,
  referenceVoiceMeal,
  voiceEstimateMismatch,
} from '../shared/voiceMeal';
import { cacheBarcodeFood, getCachedBarcodeFoods } from '../src/services/openFoodFacts';

const storage = vi.hoisted(() => new Map<string, string>());
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => storage.get(key) ?? null,
    setItem: async (key: string, value: string) => { storage.set(key, value); },
    removeItem: async (key: string) => { storage.delete(key); },
  },
}));

const source = (path: string) => readFileSync(`${process.cwd()}/${path}`, 'utf8');

const log = (patch: Partial<FoodLog>): FoodLog => ({
  id: 'log',
  name: 'Custom food',
  serving: '1 serving',
  source: 'manual',
  macros: { calories: 100, protein: 5, carbs: 10, fat: 3 },
  date: '2026-12-21',
  meal: 'lunch',
  createdAt: '2026-12-21T06:00:00.000Z',
  ...patch,
});

const coachInput = {
  calories: 1200,
  calorieGoal: 2000,
  protein: 110,
  proteinGoal: 120,
  fiber: 10,
  fiberGoal: 30,
  fiberCoveragePct: 50,
  waterMl: 1000,
  waterGoalMl: 3000,
  steps: 8000,
  stepsGoal: 8000,
  weightKg: 68,
  goalWeightKg: 62,
  streakDays: 3,
};

function context(patch: Partial<Parameters<typeof buildChatContext>[0]> = {}) {
  return buildChatContext({
    today: '2026-12-21',
    now: new Date(2026, 11, 21, 12, 0).getTime(),
    profile: { ...DEFAULT_PROFILE, fiberGoalG: 42 },
    goals: { ...DEFAULT_GOALS, calories: 2000, protein: 120, fiber: 30, waterMl: 3000 },
    logs: [],
    waterLogs: [],
    weights: [],
    sleepLogs: [],
    streak: { current: 0, longest: 0, freezes: 0, freezesUsed: 0, nextFreezeIn: 7, protectedDates: [] },
    steps: null,
    sleepHours: null,
    fiberG: 0,
    ...patch,
  });
}

describe('round34 main', () => {
  beforeEach(() => {
    storage.clear();
  });

  it('voice paneer and banana quantity keeps units, sizes and total grams', () => {
    const meal = referenceVoiceMeal('100gm paneer and 3 banana')!;
    expect(meal.food_type).toBe('home_meal');
    expect(meal.serving_description).toBe('100 g paneer and 3 medium banana');
    // 100 g paneer plus 3 medium bananas at 118 g each.
    expect(meal.serving_grams).toBe(454);
    expect(meal.ingredients?.map(item => item.quantity)).toEqual(['100 g', '3 medium']);
    // Paneer sugar is unknown, so the total sugar stays unknown.
    expect(meal.sugar_g).toBeUndefined();
    expect(meal.unknown_nutrients).toContain('sugar');

    // A size word never turns grams into a count.
    expect(quantitiesForFood('100 gram small paneer', 'paneer')).toEqual([{ value: 100, unit: 'g' }]);
    expect(referenceVoiceMeal('100 gram small paneer and 2 small banana')?.serving_grams)
      .toBe(100 + 2 * 101);
    // The paneer size must not leak onto a plain banana.
    const plain = referenceVoiceMeal('100 gram small paneer and 2 banana')!;
    expect(plain.serving_description).toBe('100 g paneer and 2 medium banana');
    expect(plain.serving_grams).toBe(336);
    expect(referenceVoiceMeal('3 large banana')?.serving_grams).toBe(3 * 136);
    // A paneer size with no grams is not proof of 100 g.
    expect(referenceVoiceMeal('small paneer and 3 banana')).toBeNull();

    // No connector is fine when the first food already has its
    // own quantity. The next quantity belongs to the next food.
    expect(referenceVoiceMeal('100g paneer 3 banana')?.serving_grams).toBe(454);
    expect(referenceVoiceMeal('3 banana 100g paneer')?.serving_grams).toBe(454);

    // Banana has its own 2, so the 100 gram before it belongs
    // to the paneer. This matches the server exact path.
    expect(quantitiesForFood('paneer 100 gram banana 2', 'paneer'))
      .toEqual([{ value: 100, unit: 'g' }]);
    expect(quantitiesForFood('paneer 100 gram banana 2', 'banana'))
      .toEqual([{ value: 2, unit: 'count' }]);
    const afterFood = referenceVoiceMeal('paneer 100 gram banana 2')!;
    expect(afterFood.food_type).toBe('home_meal');
    expect(afterFood.serving_description).toBe('100 g paneer and 2 medium banana');
    // 100 g paneer plus 2 medium bananas at 118 g each.
    expect(afterFood.serving_grams).toBe(336);
    expect(afterFood.ingredients?.map(item => item.quantity)).toEqual(['100 g', '2 medium']);

    // A comma separates the two foods, so each quantity is clear.
    const comma = referenceVoiceMeal('paneer 100g, banana 3')!;
    expect(comma.food_type).toBe('home_meal');
    expect(comma.serving_description).toBe('100 g paneer and 3 medium banana');
    expect(comma.serving_grams).toBe(454);
    expect(comma.ingredients?.map(item => item.quantity)).toEqual(['100 g', '3 medium']);
  });

  it('voice quantity between two foods with no connector stays ambiguous', () => {
    expect([...ambiguousQuantityFoods('paneer 100g banana')].sort()).toEqual(['banana', 'paneer']);
    expect(ambiguousQuantityFoods('paneer 100g and 3 banana').size).toBe(0);
    expect(ambiguousQuantityFoods('100g paneer 3 banana').size).toBe(0);
    // The second food having its own quantity, or a comma
    // between the foods, makes the middle quantity clear.
    expect(ambiguousQuantityFoods('paneer 100 gram banana 2').size).toBe(0);
    expect(ambiguousQuantityFoods('paneer 100g, banana 3').size).toBe(0);
    expect(ambiguousQuantityFoods('paneer 100g, banana').size).toBe(0);
    // The exact path must not guess which food the grams belong to.
    expect(referenceVoiceMeal('paneer 100g banana')).toBeNull();
    expect(referenceVoiceMeal('banana 3 paneer')).toBeNull();

    // The model may read it either way. A correct reading of
    // 100 g paneer and one banana must not be rejected for
    // forcing the grams onto the banana.
    const estimate = {
      food_name: 'Paneer and Banana',
      serving_description: '100 g paneer and 1 medium banana',
      estimated_calories: 370,
      protein_g: 19.6,
      carbs_g: 28.1,
      fat_g: 21.2,
      confidence: 'medium' as const,
      ingredients: [
        { name: 'Paneer', quantity: '100 g', source: 'estimate', estimated_calories: 265, protein_g: 18.3, carbs_g: 1.2, fat_g: 20.8 },
        { name: 'Banana', quantity: '1 medium', source: 'USDA', estimated_calories: 105, protein_g: 1.3, carbs_g: 26.9, fat_g: 0.4 },
      ],
    };
    expect(voiceEstimateMismatch('paneer 100g banana', estimate)).toBeNull();
    // A clear quantity is still enforced exactly.
    expect(voiceEstimateMismatch('100g paneer and 3 banana', estimate)).toBe('quantity banana');

    // A paneer size never forces the banana to that size, and
    // a stated banana size is still kept.
    const mediumBanana = {
      ...estimate,
      serving_description: '100 g paneer and 2 medium banana',
      estimated_calories: 475,
      protein_g: 20.9,
      carbs_g: 55,
      fat_g: 21.6,
      ingredients: [
        estimate.ingredients[0]!,
        { name: 'Banana', quantity: '2 medium', source: 'USDA', estimated_calories: 210, protein_g: 2.6, carbs_g: 53.8, fat_g: 0.8 },
      ],
    };
    expect(voiceEstimateMismatch('100 gram small paneer and 2 banana', mediumBanana)).toBeNull();
    expect(voiceEstimateMismatch('100 gram paneer and 2 small banana', mediumBanana))
      .toBe('size banana');
  });

  it('server voice prompt matches main banana size, paneer size and serving grams', () => {
    const server = source('server/calorie-api/server.mjs');
    const start = server.indexOf('function voiceParsePrompt');
    const serverPrompt = server.slice(start, server.indexOf('const BAD_VOICE_WORDS', start));
    const mainPrompt = buildVoiceParsePrompt('paneer 100 gram banana 2');
    for (const line of [
      'Keep stated size words such as small, medium and large.',
      'A small banana is about 101 g peeled, a medium banana is 118 g and a large banana is about 136 g.',
      'Never turn a stated size into medium.',
      'For paneer, a size word without grams does not prove 100 g, so keep the size wording and estimate the piece honestly.',
      'Also return serving_grams as the approximate total edible gram weight for the exact stated quantity.',
      '"serving_grams":0',
    ]) {
      expect(mainPrompt, line).toContain(line);
      expect(serverPrompt, line).toContain(line);
    }
  });

  it('social coach fiber coverage, catalogue and goals match Home and Coach', () => {
    const room = source('client/screens/RoomChatScreen.tsx');
    expect(room).toContain('useFoodCatalogueReady');
    expect(room).toContain('catalogueReady');
    expect(room).toContain("micros.rows.find(item => item.key === 'fiber_g')?.coveragePct ?? 0");
    expect(room).toContain('resolveFiberGoalG(n.profile, n.goals)');
    expect(room).toContain('resolveWaterGoalMl(n.profile, n.goals)');
    expect(room).toContain('waterIsFloor: waterIsFloor(todayLogs)');
    expect(room).not.toContain('n.goals.fiber ?? n.profile.fiberGoalG');

    const coach = source('client/screens/AiChatScreen.tsx');
    expect(coach).toContain('resolveFiberGoalG(n.profile, n.goals)');
    expect(coach).toContain('waterIsFloor: waterIsFloor(todayLogs)');

    // A custom profile goal wins over a stale saved goal.
    expect(resolveFiberGoalG({ ...DEFAULT_PROFILE, fiberGoalG: 42 }, { ...DEFAULT_GOALS, fiber: 30 })).toBe(42);
    expect(context()).toContain('fiber 42 g');

    // Partial coverage reads as a floor and no coverage as Unknown.
    const partial = buildAiCoachDaySummary(coachInput);
    expect(partial.fiberLabel).toBe('at least 10 / 30 g');
    const unknown = buildAiCoachDaySummary({ ...coachInput, fiber: 0, fiberCoveragePct: 0 });
    expect(unknown.fiberLabel).toBe('Unknown / 30 g');
  });

  it('barcode trans fat and added sugar parse, stay unknown when absent, and correction saves', async () => {
    const product = normalizeProduct({
      code: '8901234567890',
      product_name: 'Test biscuit',
      brands: 'Test',
      serving_quantity: 50,
      serving_quantity_unit: 'g',
      serving_size: '50 g',
      nutriments: {
        'energy-kcal_100g': 450,
        proteins_100g: 6,
        carbohydrates_100g: 60,
        fat_100g: 20,
        fiber_100g: 3,
        sugars_100g: 25,
        'saturated-fat_100g': 8,
        'trans-fat_100g': 0.4,
        'added-sugars_100g': 20,
        sodium_100g: 0.3,
        'energy-kcal_serving': 225,
        proteins_serving: 3,
        carbohydrates_serving: 30,
        fat_serving: 10,
      },
    })!;
    expect(product.transFat).toBe(0.2);
    expect(product.addedSugar).toBe(10);
    expect(product.nutritionPer100g?.transFat).toBe(0.4);
    expect(product.nutritionPer100g?.addedSugar).toBe(20);
    expect(product.missingNutrients).toBeUndefined();

    // Absent on the label data means unknown, never zero.
    const missing = normalizeProduct({
      code: '8901234567891',
      product_name: 'Plain biscuit',
      nutriments: {
        'energy-kcal_100g': 450,
        proteins_100g: 6,
        carbohydrates_100g: 60,
        fat_100g: 20,
      },
    })!;
    expect(missing.transFat).toBeUndefined();
    expect(missing.addedSugar).toBeUndefined();
    expect(missing.missingNutrients).toContain('trans fat');
    expect(missing.missingNutrients).toContain('added sugar');

    // Impossible values become unknown, not a clamped guess.
    const impossible = normalizeProduct({
      code: '8901234567892',
      product_name: 'Wrong biscuit',
      nutriments: {
        'energy-kcal_100g': 450,
        proteins_100g: 6,
        carbohydrates_100g: 60,
        fat_100g: 20,
        sugars_100g: 25,
        'trans-fat_100g': 30,
        'added-sugars_100g': 40,
      },
    })!;
    expect(impossible.transFat).toBeUndefined();
    expect(impossible.addedSugar).toBeUndefined();
    expect(impossible.missingNutrients).toContain('trans fat');
    expect(impossible.missingNutrients).toContain('added sugar');

    // A correction that changes only trans fat and added sugar
    // must save and win on the next scan for that account.
    const normal: Food = { ...product, source: 'barcode' };
    await cacheBarcodeFood(normal);
    await cacheBarcodeFood(
      { ...normal, transFat: 0, addedSugar: 5, missingNutrients: undefined },
      true,
      'account-a',
    );
    let cached = await getCachedBarcodeFoods('account-a');
    expect(cached).toHaveLength(1);
    expect(cached[0]?.transFat).toBe(0);
    expect(cached[0]?.addedSugar).toBe(5);

    // A second correction that changes only added sugar again
    // must replace the first correction.
    await cacheBarcodeFood(
      { ...normal, transFat: 0, addedSugar: 2, missingNutrients: undefined },
      true,
      'account-a',
    );
    cached = await getCachedBarcodeFoods('account-a');
    expect(cached[0]?.addedSugar).toBe(2);

    // Clearing both back to unknown is a real correction too.
    await cacheBarcodeFood(
      { ...normal, transFat: undefined, addedSugar: undefined, missingNutrients: ['trans fat', 'added sugar'] },
      true,
      'account-a',
    );
    cached = await getCachedBarcodeFoods('account-a');
    expect(cached[0]?.transFat).toBeUndefined();
    expect(cached[0]?.missingNutrients).toContain('trans fat');
  });

  it('coach unknown food water is a floor in today summary and recent days', () => {
    const summary = buildAiCoachDaySummary({ ...coachInput, waterIsFloor: true });
    expect(summary.waterIsFloor).toBe(true);
    expect(summary.focusLabel).toBe('Known water is low today');
    expect(summary.insight).toContain('at least 1.0 L');
    expect(summary.insight).toContain('at most 2.0 L more');
    expect(summary.insight).toContain('some food water is unknown');
    const exact = buildAiCoachDaySummary(coachInput);
    expect(exact.focusLabel).toBe('Water is low today');
    expect(exact.insight).toContain('You still need 2.0 L');

    const text = context({
      logs: [
        log({ id: 'today', date: '2026-12-21', name: 'Mystery meal' }),
        log({ id: 'recent', date: '2026-12-20', name: 'Known meal', waterMl: 200 }),
        log({ id: 'recent2', date: '2026-12-20', name: 'Mystery snack' }),
      ],
      waterLogs: [{ id: 'w1', date: '2026-12-21', amountMl: 1000, createdAt: '2026-12-21T06:00:00Z' }],
    });
    expect(text).toContain('Today water: at least 1000 ml of 3000 ml including known food water.');
    expect(text).toContain('Some food water is unknown');
    expect(text).toContain('2026-12-20:');
    expect(text).toContain('water at least 200 ml, some food water unknown');
    // A day with nothing logged is unknown water, never zero.
    expect(text).toContain('water unknown');
    expect(text).not.toContain('water 0 ml');
    expect(text).toContain('Recovery score at least');

    const empty = context();
    expect(empty).toContain('Today water: unknown of 3000 ml. No water is logged yet.');

    const known = context({
      logs: [log({ waterMl: 300 })],
      waterLogs: [{ id: 'w1', date: '2026-12-21', amountMl: 1000, createdAt: '2026-12-21T06:00:00Z' }],
    });
    expect(known).toContain('Today water: 1300 ml of 3000 ml including food water.');
  });

  it('progress photos show the newest same day photo first', () => {
    const photos = [
      { id: 'old', date: '2026-12-01' },
      { id: 'morning', date: '2026-12-21' },
      { id: 'evening', date: '2026-12-21' },
      { id: 'mid', date: '2026-12-10' },
    ];
    expect(newestProgressPhotos(photos).map(photo => photo.id))
      .toEqual(['evening', 'morning', 'mid', 'old']);
    expect(newestProgressPhotos(photos, 2).map(photo => photo.id)).toEqual(['evening', 'morning']);
    // The stored order is not changed.
    expect(photos.map(photo => photo.id)).toEqual(['old', 'morning', 'evening', 'mid']);

    const progress = source('client/screens/ProgressScreen.tsx');
    expect(progress).toContain('newestProgressPhotos(d.progressPhotos, 6)');
  });

  it('body latest value is kept for each field on its own date', () => {
    const latest = latestBodyPerField([
      { id: '1', date: '2026-12-01', bodyFatPct: 18, waistCm: 84, chestCm: 96 },
      { id: '2', date: '2026-12-20', waistCm: 80 },
      // An older log later in the list must not replace newer fields.
      { id: '3', date: '2026-12-10', bodyFatPct: 17, waistCm: 82, armCm: 32 },
      // Same date, later entry wins for that field only.
      { id: '4', date: '2026-12-20', waistCm: 79, thighCm: 55 },
      // Future and invalid values never count.
      { id: '5', date: '2026-12-25', bodyFatPct: 10, waistCm: 70 },
      { id: '6', date: '2026-12-21', chestCm: 0 },
    ], '2026-12-21')!;
    expect(latest.bodyFatPct).toBe(17);
    expect(latest.dates.bodyFatPct).toBe('2026-12-10');
    expect(latest.waistCm).toBe(79);
    expect(latest.dates.waistCm).toBe('2026-12-20');
    expect(latest.chestCm).toBe(96);
    expect(latest.armCm).toBe(32);
    expect(latest.thighCm).toBe(55);
    expect(latest.date).toBe('2026-12-20');
    expect(latestBodyPerField([], '2026-12-21')).toBeUndefined();

    const text = context({
      bodyLogs: [
        { id: '1', date: '2026-12-01', bodyFatPct: 18, chestCm: 96 },
        { id: '2', date: '2026-12-20', waistCm: 80, armCm: 32, thighCm: 55 },
      ],
    });
    expect(text).toContain('Latest body values: body fat 18 percent on 2026-12-01');
    expect(text).toContain('waist 80 cm on 2026-12-20');
    expect(text).toContain('chest 96 cm on 2026-12-01');
    expect(text).toContain('arm 32 cm on 2026-12-20');
    expect(text).toContain('thigh 55 cm on 2026-12-20');

    const progress = source('client/screens/ProgressScreen.tsx');
    expect(progress).toContain('latestBodyPerField(d.bodyLogs, today)');
    expect(progress).toContain('latestBody.dates.bodyFatPct');
  });

  it('new words are plain English with no long dashes and shared code serves Android and iOS', () => {
    for (const path of [
      'shared/progressLatest.ts',
      'shared/aiCoach.ts',
      'shared/chatContext.ts',
      'shared/voiceMeal.ts',
      'shared/normalizeFood.ts',
    ]) {
      expect(source(path), path).not.toContain('—');
      expect(source(path), path).not.toContain('–');
    }
    // One shared implementation for both platforms. No platform
    // branch in the new logic, so Android and iOS stay the same.
    expect(source('shared/progressLatest.ts')).not.toContain('Platform');
    expect(source('shared/aiCoach.ts')).not.toContain('Platform');
  });
});
