import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('../src/lib/scannerSettings', () => ({
  getScannerCredentials: vi.fn(),
  validOpenAiBaseUrl: (value: string) => value,
}));
vi.mock('../src/lib/oracleAuth', () => ({ oracleScannerRequest: vi.fn() }));

import {
  canonicalPacketClaim,
  cleanPacketSearchCandidate,
  mergePacketSearchEstimate,
  openFoodFactsCandidate,
  packetIdentityMatches,
  type PacketSearchCandidate,
} from '../shared/packetSearch';
import { foodFromScannerEstimate } from '../shared/scannerFood';
import type { ScannerEstimate } from '../shared/types';
import { gateUnsearchedPacket, validateEstimate } from '../src/services/aiMealScanner';

const candidateInput = {
  exact_match: true,
  brand: 'Kurkure',
  product_name: 'Jowar Puffs',
  variant: 'Chatpata Masala',
  price_inr: 20,
  claims: ['Made with No Palm Oil'],
  pack_weight_g: 56.2,
  serving_size_g: 20,
  candidate_weights_g: [56.2],
  nutrition_per_100g: {
    calories_kcal: 519, protein_g: 6.7, carbs_g: 59.2, fat_g: 28.4,
    fiber_g: 3.6, sugar_g: 3.4, sodium_mg: 645, saturated_fat_g: 6.3,
    trans_fat_g: 0.4, added_sugar_g: 2,
  },
  source_name: 'Blinkit',
  source_url: 'https://blinkit.com/prn/kurkure-chatpata-masala-jowar-puffs/prid/751634',
  confidence: 'high',
};
const candidate = (patch: Record<string, unknown> = {}): PacketSearchCandidate =>
  cleanPacketSearchCandidate({ ...candidateInput, ...patch }, [{ title: 'blinkit.com' }])!;
const estimate = (patch: Partial<ScannerEstimate> = {}): ScannerEstimate => ({
  food_type: 'packet',
  food_name: 'Kurkure Jowar Puffs Chatpata Masala',
  brand: 'Kurkure',
  product_variant: 'Chatpata Masala',
  price_inr: 20,
  claims: ['No palm oil'],
  serving_description: '1 pack',
  needs_pack_weight: true,
  estimated_calories: 104,
  protein_g: 1,
  carbs_g: 12,
  fat_g: 6,
  confidence: 'medium',
  ...patch,
});

describe('round27 client packet parity with server', () => {
  it('front merge known pack weight mismatch never merges', () => {
    for (const kind of ['photo', 'voice', 'packet', 'label']) {
      expect(mergePacketSearchEstimate(
        estimate({ pack_weight_grams: 50, needs_pack_weight: false }),
        candidate(), kind,
      )).toBeNull();
    }
    expect(mergePacketSearchEstimate(
      estimate({ pack_weight_grams: 56, needs_pack_weight: false }),
      candidate(), 'photo',
    )).not.toBeNull();
    expect(mergePacketSearchEstimate(estimate(), candidate(), 'photo')).not.toBeNull();
  });

  it('equivalent claims land on one canonical claim', () => {
    const same: [string, string][] = [
      ['No palm oil', 'Palm oil free'],
      ['No palm oil', 'Without palm oil'],
      ['No added sugar', 'No sugar added'],
      ['No added sugar', 'Zero added sugar'],
      ['Sugar free', 'No sugar'],
      ['No trans fat', 'Trans fat free'],
      ['Whole grain', 'Wholegrain'],
      ['High protein', 'High in protein'],
    ];
    for (const [left, right] of same) {
      expect(canonicalPacketClaim(left)).toBe(canonicalPacketClaim(right));
      expect(packetIdentityMatches(
        estimate({ claims: [left] }), candidate({ claims: [right] }),
      )).toBe(true);
    }
    expect(packetIdentityMatches(
      estimate({ claims: ['No sugar'] }), candidate({ claims: ['No added sugar'] }),
    )).toBe(false);
    expect(packetIdentityMatches(
      estimate({ claims: ['Sugar free'] }), candidate({ claims: ['Not sugar free'] }),
    )).toBe(false);
  });

  it('trans fat and added sugar fill and carry into the food', () => {
    const merged = mergePacketSearchEstimate(estimate(), candidate(), 'photo')!;
    expect(merged.trans_fat_g).toBe(0.2);
    expect(merged.added_sugar_g).toBe(1.1);
    const food = foodFromScannerEstimate(merged);
    expect(food.transFat).toBe(0.2);
    expect(food.addedSugar).toBe(1.1);
    expect(food.micronutrients).toEqual({ trans_fat_g: 0.2, added_sugar_g: 1.1 });
    expect(food.nutritionPer100g?.transFat).toBe(0.4);
    expect(food.nutritionPer100g?.addedSugar).toBe(2);
    // Impossible values stay unknown, core candidate stands.
    const impossible = candidate({
      nutrition_per_100g: {
        ...candidateInput.nutrition_per_100g, trans_fat_g: 40, added_sugar_g: 20,
      },
    });
    expect(impossible.nutrition_per_100g.trans_fat_g).toBeUndefined();
    expect(impossible.nutrition_per_100g.added_sugar_g).toBeUndefined();
    // Unknown stays unknown, never a fake zero.
    const unknown = mergePacketSearchEstimate(estimate(), candidate({
      nutrition_per_100g: {
        calories_kcal: 519, protein_g: 6.7, carbs_g: 59.2, fat_g: 28.4, sugar_g: 3.4,
      },
    }), 'photo')!;
    expect(unknown.trans_fat_g).toBeUndefined();
    expect(unknown.added_sugar_g).toBeUndefined();
  });

  it('ambiguous candidate weights need exactly one', () => {
    for (const weights of [[50, 56.2], [56, 56.2], [56.2, 56.2], [], [56]]) {
      expect(cleanPacketSearchCandidate({
        ...candidateInput, candidate_weights_g: weights,
      }, [{ title: 'blinkit.com' }])).toBeNull();
    }
    expect(candidate({ candidate_weights_g: [56.2] })).toBeTruthy();
  });

  it('open food facts trans added and claim dedupe', () => {
    const off = openFoodFactsCandidate({
      brands: 'Kurkure',
      product_name: 'Jowar Puffs Chatpata Masala',
      quantity: '56.2 g',
      labels_tags: ['en:no-palm-oil', 'en:palm-oil-free'],
      nutriments: {
        'energy-kcal_100g': 519, proteins_100g: 6.7, carbohydrates_100g: 59.2,
        fat_100g: 28.4, sugars_100g: 3.4, sodium_100g: 0.645,
        'saturated-fat_100g': 6.3, 'trans-fat_100g': 0.4, 'added-sugars_100g': 2,
      },
      url: 'https://world.openfoodfacts.org/product/123',
      code: '123',
    });
    expect(off?.claims).toEqual(['No palm oil']);
    expect(off?.nutrition_per_100g.trans_fat_g).toBe(0.4);
    expect(off?.nutrition_per_100g.added_sugar_g).toBe(2);
  });

  it('server origin keeps trans and added, unknown gate drops them', () => {
    const serverEstimate = {
      ...estimate({ needs_pack_weight: undefined }),
      pack_weight_grams: 56.2,
      serving_grams: 56.2,
      fiber_g: 2, sugar_g: 1.9, sodium_mg: 362, saturated_fat_g: 3.5,
      trans_fat_g: 0.2, added_sugar_g: 1.1,
      source_badges: ['front', 'google_search'],
      ingredients: [{
        name: 'Kurkure Jowar Puffs Chatpata Masala', quantity: '1 pack',
        source: 'label unknown', estimated_calories: 292, protein_g: 3.8,
        carbs_g: 33.3, fat_g: 16, fiber_g: 2, sugar_g: 1.9,
      }],
    };
    const validated = validateEstimate(serverEstimate, {
      requireIngredients: true, origin: 'server', kind: 'photo',
    });
    expect(validated.trans_fat_g).toBe(0.2);
    expect(validated.added_sugar_g).toBe(1.1);
    const gated = gateUnsearchedPacket({
      ...estimate(), trans_fat_g: 0.2, added_sugar_g: 1.1,
    }, 'photo');
    expect(gated.needs_pack_weight).toBe(true);
    expect(gated.trans_fat_g).toBeUndefined();
    expect(gated.added_sugar_g).toBeUndefined();
  });
});
