import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('../src/lib/scannerSettings', () => ({
  getScannerCredentials: vi.fn(),
  validOpenAiBaseUrl: (value: string) => value,
}));
vi.mock('../src/lib/oracleAuth', () => ({ oracleScannerRequest: vi.fn() }));

import {
  cleanPacketSearchCandidate,
  mergeMixedPacketComponentEstimate,
  mergePacketSearchEstimate,
  packetIdentityMatches,
  type PacketSearchCandidate,
} from '../shared/packetSearch';
import { foodFromScannerEstimate } from '../shared/scannerFood';
import type { ScannerEstimate } from '../shared/types';
import { statedPacketCount } from '../src/services/voiceMealLogger';

const candidateInput = {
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
    saturated_fat_g: 6.2, trans_fat_g: 0.4, added_sugar_g: 1.8,
  },
  nutrition_per_pack: {
    calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
    fiber_g: 2, sugar_g: 1.9, sodium_mg: 450,
    saturated_fat_g: 3.5, trans_fat_g: 0.2, added_sugar_g: 1,
  },
  source_name: 'Blinkit',
  source_url: 'https://www.blinkit.com/prn/x/prid/1',
  confidence: 'high',
};
const candidate = (patch: Record<string, unknown> = {}): PacketSearchCandidate =>
  cleanPacketSearchCandidate({ ...candidateInput, ...patch }, [{ title: 'blinkit.com' }])!;
const offCandidate = (patch: Record<string, unknown> = {}): PacketSearchCandidate =>
  cleanPacketSearchCandidate({
    ...candidateInput,
    price_inr: undefined,
    source_name: 'Open Food Facts',
    source_url: 'https://world.openfoodfacts.org/product/1',
    ...patch,
  }, [{ title: 'world.openfoodfacts.org' }])!;
const estimate = (patch: Partial<ScannerEstimate> = {}): ScannerEstimate => ({
  food_type: 'packet',
  food_name: 'Kurkure Masala Munch',
  brand: 'Kurkure',
  product_variant: 'Masala Munch',
  price_inr: 20,
  claims: [],
  serving_description: '1 pack',
  estimated_calories: 292,
  protein_g: 3.8,
  carbs_g: 33.3,
  fat_g: 16,
  confidence: 'high',
  ...patch,
});
const mixed = (quantity: string): ScannerEstimate => ({
  food_type: 'mixed',
  food_name: 'Kurkure Masala Munch and dal',
  brand: 'Kurkure',
  product_variant: 'Masala Munch',
  price_inr: 20,
  claims: [],
  serving_description: 'Kurkure and dal',
  estimated_calories: 400,
  protein_g: 10,
  carbs_g: 50,
  fat_g: 20,
  ingredients: [
    {
      name: 'Kurkure Masala Munch', quantity, source: 'label unknown',
      estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
    },
    {
      name: 'Dal', quantity: '1 bowl', source: 'typical recipe estimate',
      estimated_calories: 108, protein_g: 6.2, carbs_g: 16.7, fat_g: 4,
      fiber_g: 3, sugar_g: 1.1,
    },
  ],
  confidence: 'medium',
});

describe('round45 bare amount forms', () => {
  it('transcript bare fractions and percents scale the pack', () => {
    const cases: Array<[string, number]> = [
      ['Kurkure aadha khaya', 0.5],
      ['Kurkure half khaya', 0.5],
      ['Kurkure 50% khaya', 0.5],
      ['Kurkure pachas percent khaya', 0.5],
      ['Kurkure 1/2 khaya', 0.5],
      ['Kurkure ⅔ khaya', 2 / 3],
      ['Kurkure two thirds khaya', 2 / 3],
      ['Kurkure dedh khaya', 1.5],
      ['Kurkure khaya aadha', 0.5],
      ['ate half Kurkure', 0.5],
      ['mera hissa aadha tha khaya Kurkure', 0.5],
      ['Kurkure a serving khaya', 0.5],
      ['Kurkure serving ka aadha khaya', 0.25],
      ['Kurkure ½ serving khaya', 0.25],
      ['Kurkure 50% serving khaya', 0.25],
      ['Kurkure 2 1/2 servings khaye', 1.25],
      ['Kurkure a pack khaya', 1],
    ];
    for (const [text, scale] of cases) {
      expect(statedPacketCount(text, 56.2, 28.1), text).toMatchObject({ scale });
    }
    expect(statedPacketCount('Kurkure 50% less fat khaya', 56.2, 28.1)).toBeNull();
    expect(statedPacketCount('Kurkure khaya', 56.2, 28.1)).toBeNull();
  });

  it('mixed ingredient bare quantities scale the exact pack once', () => {
    const cases: Array<[string, number]> = [
      ['aadha', 146],
      ['half', 146],
      ['50%', 146],
      ['pachas percent', 146],
      ['1/2', 146],
      ['⅔', 195],
      ['two thirds', 195],
      ['dedh', 438],
      ['chauthai', 73],
      ['aadha khaya', 146],
      ['half eaten', 146],
      ['a serving', 146],
      ['a pack', 292],
      ['serving ka aadha', 73],
      ['⅔ pack', 195],
      ['2⅔ packs', 779],
    ];
    for (const [quantity, calories] of cases) {
      const merged = mergeMixedPacketComponentEstimate(mixed(quantity), candidate(), 'voice');
      expect(merged?.ingredients?.[0]?.estimated_calories, quantity).toBe(calories);
    }
  });
});

describe('round45 preview serving basis', () => {
  it('half pack preview keeps half serving grams and full per hundred values', () => {
    const food = foodFromScannerEstimate(estimate({
      estimated_calories: 146,
      protein_g: 1.9,
      carbs_g: 16.7,
      fat_g: 8,
      fiber_g: 1,
      sugar_g: 1,
      serving_grams: 28.1,
      pack_weight_grams: 56.2,
      quantity: 'half pack (28.1 g)',
      serving_description: 'half pack (28.1 g)',
      source_badges: ['google_search'],
    }), { kind: 'voice' });
    expect(food.servingGrams).toBe(28.1);
    expect(food.nutritionPer100g?.calories).toBe(520);
    expect(food.quantity).toBe('half pack (28.1 g)');
  });

  it('half serving per serve label preview keeps its own basis', () => {
    const food = foodFromScannerEstimate(estimate({
      food_type: 'back_label',
      estimated_calories: 73,
      protein_g: 1,
      carbs_g: 8.3,
      fat_g: 4,
      fiber_g: 0.5,
      sugar_g: 0.5,
      serving_grams: 14.05,
      label_serving_grams: 28.1,
      pack_weight_grams: 56.2,
      serving_description: 'half serving',
    }), { readingLabel: true });
    expect(food.servingGrams).toBe(14.05);
    expect(food.nutritionPer100g?.calories).toBe(520);
  });

  it('pack weight fills the preview basis only when serving grams are missing', () => {
    const food = foodFromScannerEstimate(estimate({
      pack_weight_grams: 56.2,
      source_badges: ['google_search'],
    }));
    expect(food.servingGrams).toBe(56.2);
    expect(food.nutritionPer100g?.calories).toBe(520);
  });
});

describe('round45 open food facts price waiver size proof', () => {
  it('known price beside unknown candidate price needs size proof', () => {
    const off = offCandidate();
    expect(off.source_kind).toBe('open_food_facts');
    expect(off.price_inr).toBeUndefined();
    expect(packetIdentityMatches(estimate(), off)).toBe(false);
    expect(mergePacketSearchEstimate(estimate(), off, 'photo')).toBeNull();
    expect(packetIdentityMatches(
      estimate({ pack_weight_grams: 56.2 }), off,
    )).toBe(true);
    expect(packetIdentityMatches(
      estimate({ printed_per_serve_calories: 146, label_serving_grams: 28.1 }), off,
    )).toBe(true);
  });

  it('per serve calories without matching serving grams prove no size', () => {
    const off = offCandidate();
    expect(packetIdentityMatches(
      estimate({ printed_per_serve_calories: 104, label_serving_grams: 20 }), off,
    )).toBe(false);
    expect(packetIdentityMatches(
      estimate({ printed_per_serve_calories: 146 }), off,
    )).toBe(false);
    expect(packetIdentityMatches(
      estimate({ pack_weight_grams: 100 }), off,
    )).toBe(false);
  });

  it('matching candidate price still pins the size without extra proof', () => {
    expect(packetIdentityMatches(estimate(), candidate())).toBe(true);
  });
});

describe('round45 own key printed basis parity', () => {
  it('printed energy per serve is identity in shared matching', () => {
    expect(packetIdentityMatches(
      estimate({ printed_per_serve_calories: 146, label_serving_grams: 28.1 }),
      candidate(),
    )).toBe(true);
    expect(packetIdentityMatches(
      estimate({ printed_per_serve_calories: 300, label_serving_grams: 28.1 }),
      candidate(),
    )).toBe(false);
    expect(packetIdentityMatches(
      estimate({ printed_per_serve_calories: 300 }),
      candidate(),
    )).toBe(false);
    expect(packetIdentityMatches(
      estimate({ printed_per_serve_calories: 400 }),
      candidate({ serving_size_g: undefined }),
    )).toBe(false);
  });

  it('per hundred gram printed basis fills missing values at that scale', () => {
    const merged = mergePacketSearchEstimate(estimate({
      food_type: 'back_label',
      estimated_calories: 519,
      protein_g: 6.7,
      carbs_g: 59.3,
      fat_g: 28.5,
      serving_grams: 100,
      label_serving_grams: 20,
      serving_description: '100 g',
      source_badges: ['back_label'],
    }), candidate(), 'label')!;
    expect(merged.estimated_calories).toBe(519);
    expect(merged.protein_g).toBe(6.7);
    expect(merged.fiber_g).toBe(3.6);
    expect(merged.sugar_g).toBe(3.4);
    expect(merged.serving_grams).toBe(100);
    expect(merged.serving_description).toBe('100 g');
    expect(merged.pack_weight_grams).toBe(56.2);
  });

  it('derived serving grams prove the printed basis from core ratios', () => {
    const printed = estimate({
      food_type: 'back_label',
      estimated_calories: 146,
      protein_g: 1.9,
      carbs_g: 16.7,
      fat_g: 8,
      serving_description: '1 pack',
      source_badges: ['back_label'],
    });
    const merged = mergePacketSearchEstimate(
      printed, candidate({ serving_size_g: undefined }), 'photo',
    )!;
    expect(merged.estimated_calories).toBe(146);
    expect(merged.fiber_g).toBe(1);
    expect(merged.serving_grams).toBe(28.1);
    expect(merged.serving_description).toBe('1 serving (28.1 g)');
    const packet = mergePacketSearchEstimate(
      printed, candidate({ serving_size_g: undefined }), 'packet',
    )!;
    expect(packet.estimated_calories).toBe(292);
    expect(packet.protein_g).toBe(3.8);
    expect(packet.fiber_g).toBe(2);
    expect(packet.serving_grams).toBe(56.2);
  });

  it('disagreeing derived macros keep missing values unknown and printed core stands', () => {
    const merged = mergePacketSearchEstimate(estimate({
      food_type: 'back_label',
      estimated_calories: 146,
      protein_g: 3.8,
      carbs_g: 33.3,
      fat_g: 16,
      serving_description: '1 serving',
      source_badges: ['back_label'],
    }), candidate({ serving_size_g: undefined }), 'photo')!;
    expect(merged.estimated_calories).toBe(146);
    expect(merged.fiber_g).toBeUndefined();
    expect(merged.sugar_g).toBeUndefined();
    expect(merged.serving_description).toBe('1 serving');
  });
});
