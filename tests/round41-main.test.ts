import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { sameSavedFood, savedFoodNeedsUpdate } from '../shared/foodHistory';
import {
  cleanPacketSearchCandidate,
  mergeMixedPacketComponentEstimate,
  type PacketSearchCandidate,
} from '../shared/packetSearch';
import { multipackGrams, quantityBase, servingTextGrams } from '../shared/quantityUnits';
import {
  boundedStepMilestoneSeen,
  crossedStepMilestoneSeenKeys,
  highestFreshStepMilestone,
} from '../shared/stepMilestones';
import type { Food, ScannerEstimate } from '../shared/types';

const read = (path: string) => readFileSync(path, 'utf8');

const candidate = (): PacketSearchCandidate => cleanPacketSearchCandidate({
  exact_match: true,
  brand: 'Kurkure',
  product_name: 'Masala Munch',
  variant: 'Masala Munch',
  price_inr: 20,
  claims: [],
  pack_weight_g: 56.2,
  serving_size_g: 28.1,
  candidate_weights_g: [56.2],
  nutrition_per_100g: {
    calories_kcal: 519, protein_g: 6.7, carbs_g: 59.3, fat_g: 28.5,
    fiber_g: 3.6, sugar_g: 3.4, sodium_mg: 800,
  },
  nutrition_per_pack: {
    calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
    fiber_g: 2, sugar_g: 1.9, sodium_mg: 450,
  },
  source_name: 'Blinkit',
  source_url: 'https://www.blinkit.com/prn/x/prid/1',
  confidence: 'high',
}, [{ title: 'blinkit.com' }])!;

const mixed = (quantity: string): ScannerEstimate => ({
  food_type: 'mixed',
  food_name: 'Kurkure Masala Munch with dal',
  brand: 'Kurkure',
  product_variant: 'Masala Munch',
  price_inr: 20,
  claims: [],
  serving_description: '1 pack with dal',
  needs_pack_weight: true,
  estimated_calories: 442,
  protein_g: 8.8,
  carbs_g: 53.3,
  fat_g: 16.5,
  confidence: 'medium',
  ingredients: [
    { name: 'Kurkure Masala Munch', quantity, source: 'AI estimate', estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16 },
    { name: 'Dal', quantity: '1 bowl', source: 'AI estimate', estimated_calories: 150, protein_g: 5, carbs_g: 20, fat_g: 0.5 },
  ],
});

const food = (overrides: Partial<Food> = {}): Food => ({
  id: 'food one',
  name: 'Masala Munch',
  brand: 'Kurkure',
  serving: '1 pack',
  source: 'barcode',
  barcode: '89012345678',
  quantity: '56.2 g',
  servingGrams: 56.2,
  macros: { calories: 292, protein: 3.8, carbs: 33.3, fat: 16 },
  fiber: 2,
  ...overrides,
});

describe('round41 main', () => {
  it('BYOK voice packet count reads six ten and panch words', () => {
    const calories = (quantity: string) =>
      mergeMixedPacketComponentEstimate(mixed(quantity), candidate(), 'voice')
        ?.ingredients?.[0]?.estimated_calories ?? null;
    expect(calories('six packs')).toBe(1752);
    expect(calories('ten packets')).toBe(2920);
    expect(calories('panch pack')).toBe(1460);
    expect(calories('chhe pack')).toBe(1752);
    expect(calories('das pack')).toBe(2920);

    const voice = read('src/services/voiceMealLogger.ts');
    expect(voice).toContain('paanch|panch|five|chhe|six|saat|seven|aath|eight|nau|nine|das|ten');
    expect(voice).toContain('panch: 5, five: 5, chhe: 6, six: 6');
    expect(voice).toContain('das: 10, ten: 10');
    const packet = read('shared/packetSearch.ts');
    expect(packet).toContain('paanch|panch|five|chhe|six|saat|seven|aath|eight|nau|nine|das|ten');
  });

  it('piece quantity packs and boxes of pieces multiply', () => {
    expect(quantityBase(food({ servingGrams: undefined, serving: '2 packs of 6 pieces (15 g each)' })))
      .toMatchObject({ grams: 180, pieces: 12 });
    expect(quantityBase(food({ servingGrams: undefined, serving: '3 boxes of 4 cookies (15 g each)' })))
      .toMatchObject({ grams: 180, pieces: 12 });
    expect(quantityBase(food({ servingGrams: undefined, serving: '2 boxes of 6 pieces' })).pieces).toBe(12);
    expect(quantityBase(food({ servingGrams: undefined, serving: '2 boxes of 6' })).pieces).toBe(12);
    expect(quantityBase(food({ servingGrams: undefined, serving: '6 pieces per pack, 2 packs (15 g each)' })))
      .toMatchObject({ grams: 180, pieces: 12 });
    expect(servingTextGrams('2 packs (6 pieces each), 15 g each')).toBe(180);
    expect(multipackGrams('2 boxes of 6 x 15 g'))
      .toEqual({ count: 12, perGrams: 15, totalGrams: 180 });
    expect(servingTextGrams('2 packs of 6 pieces of 15 g')).toBe(180);
    expect(quantityBase(food({ servingGrams: undefined, serving: '2 packs of 50 g' })))
      .toMatchObject({ grams: 100, pieces: 2 });
    expect(quantityBase(food({ servingGrams: undefined, serving: 'pack of 6 (50 g each)' })))
      .toMatchObject({ grams: 300, pieces: 6 });
  });

  it('bookmark edited barcode and catalogue saved copy updates replace heart', () => {
    const savedBarcode = food();
    const editedBarcode = food({
      name: 'Masala Munch Edited',
      macros: { calories: 300, protein: 4, carbs: 34, fat: 16.5 },
    });
    expect(sameSavedFood(savedBarcode, editedBarcode)).toBe(true);
    expect(savedFoodNeedsUpdate(savedBarcode, editedBarcode)).toBe(true);
    expect(savedFoodNeedsUpdate(savedBarcode, food({ fiber: 3 }))).toBe(true);
    expect(savedFoodNeedsUpdate(savedBarcode, food())).toBe(false);

    const savedCatalogue = food({ barcode: undefined, foodId: 'catalogue one', source: 'manual' });
    const editedCatalogue = food({
      barcode: undefined,
      foodId: 'catalogue one',
      source: 'manual',
      name: 'Catalogue Edited',
    });
    expect(sameSavedFood(savedCatalogue, editedCatalogue)).toBe(true);
    expect(savedFoodNeedsUpdate(savedCatalogue, editedCatalogue)).toBe(true);

    const screen = read('client/screens/LogScreen.tsx');
    expect(screen).toContain('savedFoodNeedsUpdate(savedItem, item)');
    expect(screen).toContain('await n.saveRoutine(item.name, [item], exact.meal);');
    expect(screen).toContain('id !== reusedRoutine?.id');
    expect(screen).toContain('await syncFavoriteRoutine(resolved, mealAtTap, true, originalRoutine, true);');
    expect(screen).toContain('void syncFavoriteRoutine(foodToAdd, mealAtTap, favoriteAtTap, originalRoutine)');
  });

  it('steps goal raise goal complete refires with goal scoped seen', () => {
    const seenAtOldGoal = crossedStepMilestoneSeenKeys(8000, 8000);
    expect(seenAtOldGoal).toContain('pct-75');
    expect(seenAtOldGoal).toContain('pct-100@8000');
    expect(highestFreshStepMilestone(8000, 8000, seenAtOldGoal)).toBeNull();
    expect(highestFreshStepMilestone(8000, 8100, seenAtOldGoal)).toBeNull();
    expect(highestFreshStepMilestone(10000, 10000, seenAtOldGoal)).toBe('pct-100');

    const seenAtNewGoal = [...seenAtOldGoal, ...crossedStepMilestoneSeenKeys(10000, 10000)];
    expect(highestFreshStepMilestone(10000, 10000, seenAtNewGoal)).toBeNull();
    expect(boundedStepMilestoneSeen([
      'pct-100@8000', 'pct-100@0', 'pct-75@8000', 'pct-100', 'steps-2000', 'junk',
    ])).toEqual(['pct-100@8000', 'pct-100', 'steps-2000']);

    const notifications = read('src/services/chatNotifications.ts');
    expect(notifications).toContain('crossedStepMilestoneSeenKeys(steps, goal)');
    expect(notifications).toContain('stepMilestoneSeenKey(highest, goal)');
  });
});
