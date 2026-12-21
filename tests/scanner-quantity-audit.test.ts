import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: vi.fn(), setItemAsync: vi.fn(), deleteItemAsync: vi.fn(),
}));
vi.mock('../src/lib/oracleAuth', () => ({ oracleScannerRequest: vi.fn() }));

import { cleanPacketSearchCandidate, mergePacketSearchEstimate } from '../shared/packetSearch';
import { quantityBase, quantityForMultiplier, quantityMultiplier } from '../shared/quantityUnits';
import { normalizeProduct } from '../shared/normalizeFood';
import { waterTotalMlForDay } from '../shared/chatActions';
import { combineFoods } from '../shared/foodHistory';
import type { Food } from '../shared/types';

const candidate = {
  exact_match: true,
  brand: 'Kurkure',
  product_name: 'Jowar Puffs',
  variant: 'Chatpata Masala',
  price_inr: 20,
  claims: [],
  pack_weight_g: 56.2,
  serving_size_g: 20,
  candidate_weights_g: [56.2],
  nutrition_per_100g: {
    calories_kcal: 519, protein_g: 6.7, carbs_g: 59.2, fat_g: 28.4,
    sugar_g: 3.4, sodium_mg: 645, saturated_fat_g: 6.3,
  },
  source_name: 'Blinkit',
  source_url: 'https://blinkit.com/prn/example',
  confidence: 'high',
};
const clean = () => cleanPacketSearchCandidate(candidate)!;
const front = {
  food_name: 'Kurkure Jowar Puffs Chatpata Masala', brand: 'Kurkure',
  product_variant: 'Chatpata Masala', price_inr: 20,
  serving_description: '1 pack', needs_pack_weight: true,
  estimated_calories: 104, protein_g: 1.3, carbs_g: 11.8, fat_g: 5.7,
  confidence: 'medium' as const,
};

describe('packet merge basis and identity', () => {
  it('never merges a subset or superset variant', () => {
    expect(mergePacketSearchEstimate(front, cleanPacketSearchCandidate({ ...candidate, variant: 'Masala' })!, 'photo')).toBeNull();
    expect(mergePacketSearchEstimate({ ...front, product_variant: 'Masala' },
      cleanPacketSearchCandidate({ ...candidate, variant: 'Cheese Masala' })!, 'photo')).toBeNull();
  });

  it('never merges a known different price, even from Open Food Facts', () => {
    const off = cleanPacketSearchCandidate({
      ...candidate, price_inr: 10, source_name: 'Open Food Facts',
      source_url: 'https://world.openfoodfacts.org/product/123',
    })!;
    expect(mergePacketSearchEstimate(front, off, 'photo')).toBeNull();
  });

  it('scales proven per-serve printed macros to the whole pack in packet flow', () => {
    const merged = mergePacketSearchEstimate({
      ...front, needs_pack_weight: undefined, serving_description: '1 pack (56.2 g)',
      serving_grams: 20, pack_weight_grams: 56.2,
    }, clean(), 'packet');
    expect(merged?.serving_grams).toBe(56.2);
    expect(merged?.estimated_calories).toBe(292);
    expect(merged?.protein_g).toBeCloseTo(3.7, 1);
  });

  it('keeps a proven per-serve basis in label flow', () => {
    const merged = mergePacketSearchEstimate({
      ...front, needs_pack_weight: undefined, serving_description: '20 g',
      serving_grams: 20, pack_weight_grams: 56.2,
    }, clean(), 'label');
    expect(merged?.serving_grams).toBe(20);
    expect(merged?.pack_weight_grams).toBe(56.2);
    expect(merged?.estimated_calories).toBe(104);
    expect(merged?.sodium_mg).toBe(129);
  });

  it('fixes serving grams when printed macros are already whole pack', () => {
    const merged = mergePacketSearchEstimate({
      ...front, needs_pack_weight: undefined, serving_description: '1 pack (56.2 g)',
      serving_grams: 20, pack_weight_grams: 56.2,
      estimated_calories: 290, protein_g: 3.7, carbs_g: 33, fat_g: 15.9,
    }, clean(), 'packet');
    expect(merged?.serving_grams).toBe(56.2);
    expect(merged?.estimated_calories).toBe(290);
  });

  it('derived grams prove the printed basis like the server', () => {
    // Core ratios name the printed basis grams. Printed
    // values scale to the whole pack in packet flow and
    // printed fiber stands on that same proven basis.
    const merged = mergePacketSearchEstimate({
      ...front, needs_pack_weight: undefined, serving_description: '1 serving',
      estimated_calories: 180, protein_g: 2, carbs_g: 20, fat_g: 9, fiber_g: 5,
    }, clean(), 'packet');
    expect(merged?.estimated_calories).toBe(292);
    expect(merged?.fiber_g).toBe(8.1);
    expect(merged?.serving_grams).toBe(56.2);
  });
});

describe('quantity exactness', () => {
  const pack: Food = {
    id: 'x', name: 'Pack of 12 biscuits', serving: '1 serving', quantity: '56.2 g',
    source: 'barcode', macros: { calories: 104, protein: 1, carbs: 12, fat: 6 },
  };

  it('does not use pack quantity or product name as the serving base', () => {
    const base = quantityBase(pack);
    expect(base.grams).toBeNull();
    expect(base.pieces).toBeNull();
  });

  it('preserves the multiplier across gram piece and plate switches', () => {
    const base = quantityBase({
      ...pack, serving: '1 plate (8 pieces)', servingGrams: 56.2,
    });
    const halfGrams = quantityForMultiplier('gram', 0.5, base);
    expect(halfGrams).toBe(28.1);
    const pieces = quantityForMultiplier('piece', quantityMultiplier('gram', 100, { ...base, grams: 240 }), { ...base, grams: 240 });
    expect(pieces).toBeCloseTo(10 / 3, 9);
    expect(quantityMultiplier('piece', pieces, base)).toBeCloseTo(100 / 240, 3);
    expect(quantityForMultiplier('plate', 1 / 3, base)).toBeCloseTo(1 / 3, 9);
  });
});

describe('barcode basis and water honesty', () => {
  it('uses per-100g when per-serve grams are unknown', () => {
    const food = normalizeProduct({
      product_name: 'Chips', quantity: '56.2 g', serving_size: '1 serving',
      nutriments: {
        'energy-kcal_100g': 519, proteins_100g: 6.7, carbohydrates_100g: 59.2, fat_100g: 28.4,
        'energy-kcal_serving': 104, proteins_serving: 1.3, carbohydrates_serving: 11.8, fat_serving: 5.7,
      },
    });
    expect(food?.serving).toBe('100 g');
    expect(food?.servingGrams).toBe(100);
    expect(food?.macros.calories).toBe(519);
  });

  it('does not invent food water from name and calories', () => {
    const total = waterTotalMlForDay([], [{
      id: '1', date: '2026-12-19', meal: 'lunch', name: 'Dal soup', serving: '1 bowl',
      source: 'manual', createdAt: '2026-12-19T08:00:00.000Z',
      macros: { calories: 300, protein: 10, carbs: 40, fat: 8 },
    }], '2026-12-19');
    expect(total).toBe(0);
  });

  it('keeps the pack gate on a saved routine', () => {
    const combined = combineFoods('Chips', [{
      id: '1', name: 'Chips', serving: '1 pack', source: 'ai_scan', needsPackWeight: true,
      macros: { calories: 104, protein: 1, carbs: 12, fat: 6 },
    }]);
    expect(combined.needsPackWeight).toBe(true);
  });
});

describe('scanner validation and gate', () => {
  it('rejects a missing core macro instead of saving zero', async () => {
    const { validateEstimate } = await import('../src/services/aiMealScanner');
    expect(() => validateEstimate({
      food_name: 'Meal', serving_description: '1 plate', estimated_calories: 400,
      carbs_g: 50, fat_g: 10, confidence: 'medium',
    })).toThrow('incomplete');
  });

  it('gates an unsearched branded packet and strips invented optional values', async () => {
    const { gateUnsearchedPacket } = await import('../src/services/aiMealScanner');
    const gated = gateUnsearchedPacket({
      food_name: 'Kurkure Jowar Puffs', brand: 'Kurkure', serving_description: '1 pack (56.2 g)',
      serving_grams: 56.2, pack_weight_grams: 56.2, estimated_calories: 292,
      protein_g: 3.8, carbs_g: 33.3, fat_g: 16, fiber_g: 2, sodium_mg: 362, confidence: 'high',
    }, 'photo');
    expect(gated.needs_pack_weight).toBe(true);
    expect(gated.pack_weight_grams).toBeUndefined();
    expect(gated.fiber_g).toBeUndefined();
    expect(gated.sodium_mg).toBeUndefined();
  });
});
