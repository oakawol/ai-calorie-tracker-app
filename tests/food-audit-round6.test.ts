import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Food, SavedFood } from '../shared/types';
import { getBundledIndianFoods } from '../src/services/indianFoods';
import {
  cacheBarcodeFood,
  expandUpcE,
  getCachedBarcodeFoods,
  getFoodByBarcode,
  normalizeBarcodeForLookup,
} from '../src/services/openFoodFacts';
import { quantityBase, quantityForMultiplier, quantityMultiplier } from '../shared/quantityUnits';
import { effectivePacePlan } from '../shared/pace';
import { calculateDailyTargets } from '../shared/nutrition';
import { findSavedFoodRoutine, sameSavedFood } from '../shared/foodHistory';
import { routineWeekScore } from '../shared/routines';

const storage = vi.hoisted(() => new Map<string, string>());

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => storage.get(key) ?? null,
    setItem: async (key: string, value: string) => { storage.set(key, value); },
    removeItem: async (key: string) => { storage.delete(key); },
  },
}));


const read = (path: string) => readFileSync(path, 'utf8');

function food(overrides: Partial<Food> = {}): Food {
  return {
    id: 'food',
    name: 'Paneer momos',
    serving: '1 plate (8 pieces)',
    servingGrams: 240,
    source: 'search',
    macros: { calories: 420, protein: 16, carbs: 48, fat: 18 },
    ...overrides,
  };
}

describe('food audit round 6', () => {
  beforeEach(() => {
    storage.clear();
    vi.restoreAllMocks();
  });

  it('keeps missing micronutrients unknown for the 18 foods old enrichment changed', () => {
    const foods = getBundledIndianFoods();
    const butter = foods.find(item => item.id === 'extra-butter');
    expect(butter?.micronutrients?.sugar_g).toBeUndefined();
    expect(read('src/services/indianFoods.ts')).not.toContain('enrichMissingMicronutrients');
  });

  it('roundtrips piece and plate quantity through the final parenthetical', () => {
    const half = quantityBase(food({ serving: '0.5 × 1 plate (4 pieces)', servingGrams: 120 }));
    expect(half).toMatchObject({ grams: 120, pieces: 4, plates: 0.5 });
    expect(quantityMultiplier('piece', 4, half)).toBe(1);
    expect(quantityMultiplier('plate', 0.5, half)).toBe(1);
    expect(quantityForMultiplier('plate', 1, half)).toBe(0.5);

    const doubleKatori = quantityBase(food({ serving: '2 × 1 katori (2 katoris)', servingGrams: undefined }));
    expect(doubleKatori.plates).toBe(2);
    expect(doubleKatori.plateLabel).toBe('Katori');

    const scaledGrams = quantityBase(food({ serving: '0.5 × 240 g (120 gram)', servingGrams: undefined }));
    expect(scaledGrams.grams).toBe(120);
  });

  it('sums ingredient grams only when every ingredient has grams', () => {
    const complete = food({
      serving: '1 plate',
      servingGrams: undefined,
      ingredients: [
        { name: 'Dough', quantity: '120 g', source: 'test', estimated_calories: 210, protein_g: 5, carbs_g: 42, fat_g: 2 },
        { name: 'Filling', quantity: '120 g', source: 'test', estimated_calories: 210, protein_g: 11, carbs_g: 6, fat_g: 16 },
      ],
    });
    expect(quantityBase(complete).grams).toBe(240);
    const partial = food({
      ...complete,
      ingredients: [
        complete.ingredients![0]!,
        { name: 'Sauce', quantity: '1 spoon', source: 'test', estimated_calories: 20, protein_g: 0, carbs_g: 2, fat_g: 1 },
      ],
    });
    expect(quantityBase(partial).grams).toBeNull();
  });

  it('uses one effective pace for surplus deficit caps and goal rate', () => {
    const gain = effectivePacePlan({ goal: 'gain', selectedRateKg: 0.65, weightKg: 80, experience: 'advanced' });
    expect(gain).toMatchObject({ effectiveRateKg: 0.2, surplusKcal: 200, capped: true, bulkTier: 'Fast Bulk' });

    const lose = effectivePacePlan({
      goal: 'lose',
      selectedRateKg: 1,
      maintenanceKcal: 2000,
      calorieFloorKcal: 1500,
    });
    expect(lose.deficitKcal).toBe(500);
    expect(lose.effectiveRateKg).toBeCloseTo(0.455, 3);
    expect(lose.capped).toBe(true);

    const profile = {
      displayName: 'QA', age: 30, height: 180, weight: 80, targetWeight: 85,
      sex: 'male' as const, activity: 1.45 as const, goal: 'gain' as const,
      weeklyRateKg: 0.65, trainingExperience: 'advanced' as const,
    };
    const maintain = calculateDailyTargets({ ...profile, goal: 'maintain', weeklyRateKg: 0 });
    expect(calculateDailyTargets(profile).calories - maintain.calories).toBe(gain.surplusKcal);
    expect(read('client/screens/ProfileScreen.tsx')).toContain('remainingKg / weeklyRate');
    expect(read('client/screens/ProfileScreen.tsx')).toContain('journeyPace.effectiveRateKg');
  });

  it('scopes corrected barcode cache by account and expires it normally', async () => {
    const normal = food({ barcode: '8901234567890', serving: '30 g', servingGrams: 30 });
    await cacheBarcodeFood(normal);
    await cacheBarcodeFood({ ...normal }, true, 'account-a');
    let raw: Record<string, { savedAt: number }> = JSON.parse(storage.get('oakawol.barcodeFoods.v1') ?? '{}');
    expect(Object.keys(raw).some(key => key.startsWith('corrected:'))).toBe(false);

    const corrected = { ...normal, macros: { ...normal.macros, calories: 111 } };
    await cacheBarcodeFood(corrected, true, 'account-a');
    expect((await getCachedBarcodeFoods('account-a'))[0]?.macros.calories).toBe(111);
    expect((await getCachedBarcodeFoods('account-b'))[0]?.macros.calories).toBe(420);
    expect((await getCachedBarcodeFoods())[0]?.macros.calories).toBe(420);

    raw = JSON.parse(storage.get('oakawol.barcodeFoods.v1') ?? '{}');
    for (const entry of Object.values(raw)) entry.savedAt = Date.now() - 31 * 24 * 60 * 60 * 1000;
    storage.set('oakawol.barcodeFoods.v1', JSON.stringify(raw));
    expect(await getCachedBarcodeFoods('account-a')).toEqual([]);

    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        status: 1,
        product: {
          code: '8901234567890',
          product_name: 'Fresh product',
          serving_size: '30 g',
          serving_quantity: 30,
          serving_quantity_unit: 'g',
          nutriments: {
            'energy-kcal_serving': 100,
            proteins_serving: 2,
            carbohydrates_serving: 10,
            fat_serving: 5,
          },
        },
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    const fresh = await getFoodByBarcode('8901234567890', undefined, { accountId: 'account-a' });
    expect(fetchMock).toHaveBeenCalled();
    expect(fresh.macros.calories).toBe(100);
  });

  it('expands UPC E before lookup and rejects Code 128 clearly', () => {
    expect(expandUpcE('04252614')).toBe('042100005264');
    expect(normalizeBarcodeForLookup('04252614', 'upc_e')).toBe('042100005264');
    expect(() => normalizeBarcodeForLookup('ABC123', 'code128')).toThrow('Code 128 barcodes are not supported');
    const log = read('client/screens/LogScreen.tsx');
    expect(log).toContain('lookup(e.data, e.type)');
    expect(log).toContain('normalizeBarcodeForLookup(code, barcodeType)');
  });

  it('matches saved heart by barcode food id serving and history identity', () => {
    const saved: SavedFood[] = [{
      id: 'saved-1',
      name: 'Old name',
      meal: 'snack',
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
      foods: [food({ name: 'Old name', barcode: '8901234567890', serving: '30 g', servingGrams: 30 })],
    }];
    expect(findSavedFoodRoutine(saved, food({
      name: 'New name',
      barcode: '8901234567890',
      serving: '30g',
      servingGrams: 30,
      macros: { calories: 999, protein: 1, carbs: 1, fat: 1 },
    }))?.id).toBe('saved-1');
    expect(findSavedFoodRoutine(saved, food({
      barcode: '8901234567890',
      serving: '60 g',
      servingGrams: 60,
    }))).toBeUndefined();
    expect(sameSavedFood(
      food({ foodId: 'catalogue-1', serving: '1 plate' }),
      food({ foodId: 'catalogue-1', name: 'Renamed', serving: '1plate' }),
    )).toBe(true);
    expect(sameSavedFood(food(), food({ serving: '2 plates (16 pieces)' }))).toBe(false);
  });

  it('scores routines on unique eligible dates from creation', () => {
    const days = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'];
    const score = routineWeekScore([
      {
        id: 'new',
        name: 'Walk',
        createdDate: '2026-12-18',
        doneDates: ['2026-12-17', '2026-12-18', '2026-12-18', '2026-12-20', '2026-12-21'],
      },
      { id: 'old', name: 'Vitamins', doneDates: ['2026-12-14', '2026-12-14', '2026-12-20'] },
    ], days);
    expect(score).toEqual({
      done: 4,
      possible: 10,
      perRoutine: [
        { id: 'new', done: 2, possible: 3 },
        { id: 'old', done: 2, possible: 7 },
      ],
    });
    expect(read('shared/types.ts')).toContain('createdDate?: string');
  });

  it('keeps weekly wrapped unknown as null with a partial label', () => {
    const modal = read('client/WeeklyWrappedModal.tsx');
    const progress = read('client/screens/ProgressScreen.tsx');
    expect(modal).toContain('avgProteinG: number | null');
    expect(modal).toContain('Partial week');
    expect(modal).toContain("big: avgProteinG === null ? 'Unknown'");
    expect(progress).toContain('week.loggedDays ? week.average.calories : null');
    expect(progress).toContain('weekWeights.length > 1');
    expect(progress).toContain('weekWaterLogs.length');
  });

  it('saves every progress layout photo with asset creation date when present', () => {
    const progress = read('client/screens/ProgressScreen.tsx');
    const camera = read('client/ChatCamera.tsx');
    expect(progress).toContain('onPhotos={(results) => void saveProgressPhotos(results)}');
    expect(progress).toContain('for (const result of results)');
    expect(progress).toContain('progressPhotoDate(result.createdAt)');
    expect(camera).toContain('getAssetInfoAsync');
    expect(camera).toContain('photoDateFromExif');
    expect(camera).toContain('createdAt');
  });

  it('preserves valid onboarding values beyond picker ranges', () => {
    const onboarding = read('app/onboarding.tsx');
    expect(onboarding).toContain('preserveNumber(p.weight, 30, 400, 70)');
    expect(onboarding).toContain('preserveNumber(p.targetWeight, 30, 400, 64)');
    expect(onboarding).toContain('preserveNumber(p.dailyStepsGoal ?? 8000, 0, 30000, 8000)');
    expect(onboarding).toContain('preserveRate(savedGoal, p.weeklyRateKg)');
    expect(onboarding).toContain('[1.2, 1.375, 1.45, 1.625, 1.8].includes(savedActivity)');
    expect(onboarding).toContain('Saved step goal');
    expect(onboarding).toContain('Saved pace');
  });

  it('bounds manual serving grams and optional nutrients with clear errors', () => {
    const log = read('client/screens/LogScreen.tsx');
    expect(log).toContain('Serving grams must be between 1 and 5000');
    expect(log).toContain('Fiber and sugar and saturated fat cannot be more than the serving grams');
    expect(log).toContain('Saturated fat cannot be more than total fat');
    expect(log).toContain('Sugar cannot be more than total carbs');
    expect(log).toContain('Sodium cannot be more than the serving weight');
  });
});
