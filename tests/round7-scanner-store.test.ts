import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { combineFoods, recordFoodHistory } from '../shared/foodHistory';
import { microSummary } from '../shared/microSummary';
import { foodFromScannerEstimate } from '../shared/scannerFood';
import type { Food, FoodLog, IndianFood } from '../shared/types';

const read = (path: string) => readFileSync(path, 'utf8');

const catalogueFood: IndianFood = {
  id: 'test-pack',
  name: 'Test Pack',
  local_names: [],
  category: 'Snacks',
  serving_label: '100 g',
  serving_grams: 100,
  calories: 400,
  protein_g: 10,
  carbs_g: 50,
  fat_g: 15,
  fiber_g: 8,
  micronutrients: {
    fiber_g: 8,
    sugar_g: 20,
    sodium_mg: 900,
    saturated_fat_g: 6,
  },
};

const log = (patch: Partial<FoodLog>): FoodLog => ({
  id: 'log',
  name: 'Test Pack',
  serving: '100 g',
  servingGrams: 100,
  source: 'barcode',
  macros: { calories: 400, protein: 10, carbs: 50, fat: 15 },
  date: '2026-12-21',
  meal: 'snack',
  createdAt: '2026-12-21T10:00:00.000Z',
  ...patch,
});

describe('round seven missing nutrients', () => {
  it('maps sodium and saturated fat missing keys and blocks stale values', () => {
    const summary = microSummary([log({
      missingNutrients: ['sodium', 'saturated fat'],
      nutritionPer100g: { calories: 400, protein: 10, carbs: 50, fat: 15, sodiumMg: 900, saturatedFat: 6 },
    })], [catalogueFood]);
    expect(summary.rows.find(row => row.key === 'sodium_mg')?.known).toBe(false);
    expect(summary.rows.find(row => row.key === 'saturated_fat_g')?.known).toBe(false);
  });

  it('maps legacy camel missing keys to the same unknown values', () => {
    const summary = microSummary([log({ missingNutrients: ['sodiumMg', 'saturatedFat'] })], [catalogueFood]);
    expect(summary.rows.find(row => row.key === 'sodium_mg')?.known).toBe(false);
    expect(summary.rows.find(row => row.key === 'saturated_fat_g')?.known).toBe(false);
  });

  it('cleared fiber and sugar stay unknown instead of catalogue filled', () => {
    const summary = microSummary([log({
      missingNutrients: ['fiber', 'sugar'],
      nutritionPer100g: { calories: 400, protein: 10, carbs: 50, fat: 15, fiber: 8, sugar: 20 },
    })], [catalogueFood]);
    expect(summary.rows.find(row => row.key === 'fiber_g')?.known).toBe(false);
    expect(summary.rows.find(row => row.key === 'sugar_g')?.known).toBe(false);
    expect(summary.fiberG).toBe(0);
    expect(summary.sugarG).toBe(0);
  });

  it('combined foods use one missing key set and keep scan type', () => {
    const food: Food = {
      id: 'pack',
      name: 'Test Pack',
      serving: '100 g',
      servingGrams: 100,
      source: 'ai_scan',
      scanFoodType: 'packet',
      macros: { calories: 400, protein: 10, carbs: 50, fat: 15 },
    };
    const combined = combineFoods('Test Pack', [food]);
    expect(combined.missingNutrients).toEqual(['fiber', 'sugar', 'sodium', 'saturated fat', 'trans fat', 'added sugar']);
    expect(combined.scanFoodType).toBe('packet');
    const history = recordFoodHistory([], food, '2026-12-21T10:00:00.000Z');
    expect(history[0]?.scanFoodType).toBe('packet');
  });

  it('scanner dropped optional values are missing and known values are not missing', () => {
    const dropped = foodFromScannerEstimate({
      food_type: 'packet',
      food_name: 'Test Pack',
      serving_description: '1 pack',
      estimated_calories: 400,
      protein_g: 10,
      carbs_g: 50,
      fat_g: 15,
      fiber_g: 8,
      sugar_g: 20,
      sodium_mg: 900,
      saturated_fat_g: 6,
      confidence: 'low',
      needs_pack_weight: true,
      unknown_nutrients: ['fiber'],
    });
    expect(dropped.fiber).toBeUndefined();
    expect(dropped.missingNutrients).toEqual(['fiber', 'sugar', 'sodium', 'saturated fat', 'trans fat', 'added sugar']);

    const known = foodFromScannerEstimate({
      food_type: 'home_meal',
      food_name: 'Dal',
      serving_description: '1 katori',
      estimated_calories: 180,
      protein_g: 9,
      carbs_g: 24,
      fat_g: 5,
      fiber_g: 6,
      confidence: 'high',
      unknown_nutrients: ['fiber', 'sugar'],
    });
    expect(known.missingNutrients).toEqual(['sugar']);
  });
});

describe('round seven scanner owner and confirm wiring', () => {
  it('jobs carry owner and drop on account switch', () => {
    const processing = read('client/AiProcessing.tsx');
    const logScreen = read('client/screens/LogScreen.tsx');
    expect(processing).toContain('dropAiJobsExceptOwner');
    expect(processing).toContain('job.ownerKey === ownerKey) return;');
    expect(logScreen).toContain('aiProcessing.dropAiJobsExceptOwner(accountOwnerKey)');
    expect(logScreen.match(/ownerKey: jobOwner/g)).toHaveLength(7);
    expect(logScreen).toContain('setPendingPhoto(null)');
    expect(logScreen).toContain('setPacketPhotos({})');
    expect(logScreen).toContain("setAiHint('')");
    expect(logScreen).toContain("setMissingBarcode('')");
  });

  it('scan date and meal lock at capture and show at confirm', () => {
    const logScreen = read('client/screens/LogScreen.tsx');
    expect(logScreen).toContain('const target = captureScanTarget()');
    expect(logScreen).toContain('Meal and date are locked from the scan.');
    expect(logScreen).toContain('const mealAtTap = confirmMeal');
    expect(logScreen).toContain('const dateAtTap = confirmDate');
  });

  it('hint clears after analyze and add and mode switch', () => {
    const logScreen = read('client/screens/LogScreen.tsx');
    expect(logScreen).toContain("if (nextMode !== mode) setAiHint('')");
    expect(logScreen.match(/const hint = aiHint;\n    setAiHint\(''\);/g)).toHaveLength(2);
    expect(logScreen).toContain("setScanTarget(null); setAiHint('')");
  });

  it('edited macros recalc per100 and caps name the field and limit', () => {
    const logScreen = read('client/screens/LogScreen.tsx');
    expect(logScreen).toContain('recalculatedPer100g(exactMacros, { fiber, sugar, sodiumMg, saturatedFat, transFat, addedSugar }, finalGrams)');
    expect(logScreen).toContain('nutritionChanged ? undefined : food.nutritionPer100g');
    expect(logScreen).toContain('missingNutrientsAfterEdit(food, fiber, sugar, saturatedFat, sodiumMg, transFat, addedSugar)');
    expect(logScreen).toContain('cannot be more than the food weight');
    expect(logScreen).toContain('must be up to 3000 g');
    expect(logScreen).toContain('Sugar cannot be more than total carbs');
  });

  it('minus quantity never increases quantity', () => {
    const logScreen = read('client/screens/LogScreen.tsx');
    expect(logScreen).toContain('changeQty(Math.min(qty, Math.max(Math.min(sliderRange.min, qty)');
  });
});

describe('round seven store and auth wiring', () => {
  it('guest claim persists account cache before guest key removal', () => {
    const store = read('src/store.tsx');
    const start = store.indexOf('const source = localBaseline ? dataRef.current : guest;');
    const slice = store.slice(start, start + 1800);
    expect(slice.indexOf('await persist(local, accountKey(oracleUser.id))'))
      .toBeLessThan(slice.indexOf('await AsyncStorage.removeItem(GUEST_KEY)'));
    expect(slice.indexOf('await AsyncStorage.setItem(GUEST_CLAIMED_KEY, oracleUser.id)'))
      .toBeLessThan(slice.indexOf('await AsyncStorage.removeItem(GUEST_KEY)'));
  });

  it('corrupt raw diary is backed up untouched and never empty overwritten', () => {
    const store = read('src/store.tsx');
    expect(store).toContain('corruptBackupKey');
    expect(store).toContain('preserveCorruptRaw');
    expect(store).toContain('if (!existing) await AsyncStorage.setItem(backupKey, raw)');
    expect(store).toContain('diaryBlockedRef.current = CORRUPT_DIARY_MESSAGE');
    expect(store).toContain('It was not overwritten. The original copy was left untouched.');
  });

  it('failed meal rollback runs inside the mutation queue', () => {
    const store = read('src/store.tsx');
    expect(store).toContain('const dataToPersist = withoutFailedMeals(next, owner, turn)');
    expect(store).toContain('failedMealRollbacksRef.current.set(log.id');
    expect(store).toContain('const rollback = mutationQueue.current.catch(() => undefined).then(async () => {');
    expect(store).toContain('mutationQueue.current = rollback');
    expect(store).toContain('const rolledBack = withoutFailedMeals(dataRef.current, owner, turn)');
  });

  it('old 401 clears only the same stored token', () => {
    const auth = read('src/lib/oracleAuth.ts');
    expect(auth).toContain('tokenWriteQueue');
    expect(auth).toContain('await readToken() === usedToken');
    expect(auth).toContain('if (auth && response.status === 401) {');
    expect(auth).not.toContain('await setToken(null)');
  });
});
