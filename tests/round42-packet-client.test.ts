import { describe, expect, it } from 'vitest';
import { parseScannerNumber } from '../shared/ingredientEstimate';
import {
  cleanPacketSearchCandidate,
  mergeMixedPacketComponentEstimate,
  mergePacketSearchEstimate,
  normalizePacketText,
  openFoodFactsCandidate,
  packetIdentityMatches,
  preserveMixedPacketEstimate,
  type PacketSearchCandidate,
} from '../shared/packetSearch';
import type { ScannerEstimate } from '../shared/types';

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
const mixed = (quantity: string, patch: Partial<ScannerEstimate> = {}): ScannerEstimate => ({
  food_type: 'mixed',
  food_name: 'Kurkure Masala Munch and dal',
  brand: 'Kurkure',
  product_variant: 'Masala Munch',
  price_inr: 20,
  claims: [],
  needs_pack_weight: true,
  serving_description: 'mixed meal',
  estimated_calories: 492,
  protein_g: 13.8,
  carbs_g: 63.3,
  fat_g: 21,
  confidence: 'medium',
  ingredients: [
    {
      name: 'Kurkure Masala Munch', quantity, source: 'AI estimate',
      estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
    },
    {
      name: 'Dal', quantity: '1 bowl', source: 'AI estimate',
      estimated_calories: 200, protein_g: 10, carbs_g: 30, fat_g: 5,
      fiber_g: 5, sugar_g: 2,
    },
  ],
  ...patch,
});

describe('round42 client packet fixes', () => {
  it('plural and flavour identity stay exact', () => {
    for (const [plural, singular] of [
      ['Sandwiches', 'Sandwich'], ['Dishes', 'Dish'], ['Boxes', 'Box'],
      ['Chillies', 'Chilli'], ['Fries', 'Fry'],
    ] as const) {
      expect(normalizePacketText(plural)).toBe(normalizePacketText(singular));
    }
    for (const flavour of [
      'Sriracha', 'Teriyaki', 'Chipotle', 'Pesto', 'Alfredo',
      'Makhani', 'Korma', 'Vindaloo',
    ]) {
      expect(packetIdentityMatches(
        estimate({ brand: 'Acme', food_name: 'Acme Chips', product_variant: 'Classic', price_inr: undefined }),
        candidate({ brand: 'Acme', product_name: `Chips ${flavour}`, variant: 'Classic', price_inr: undefined }),
      )).toBe(false);
      expect(packetIdentityMatches(
        estimate({
          brand: 'Acme', food_name: `Acme Chips ${flavour}`,
          product_variant: flavour, price_inr: undefined,
        }),
        candidate({ brand: 'Acme', product_name: `Chips ${flavour}`, variant: flavour, price_inr: undefined }),
      )).toBe(true);
    }
  });

  it('Hindi MRP rupees label price parses exact', () => {
    expect(parseScannerNumber('एमआरपी 20 रुपये', 'rupee')).toBe(20);
    expect(parseScannerNumber('कीमत रुपये 20', 'rupee')).toBe(20);
    expect(parseScannerNumber('MRP Rs 20', 'rupee')).toBe(20);
    expect(parseScannerNumber('एमआरपी 20 रुपये', 'gram')).toBeNaN();
  });

  it('Rs20 price and container amounts work in mixed meals', () => {
    expect(mergeMixedPacketComponentEstimate(mixed('Rs 20 pack'), candidate(), 'voice')
      ?.ingredients?.[0]?.estimated_calories).toBe(292);
    expect(mergeMixedPacketComponentEstimate(mixed('2 Rs 20 packs'), candidate(), 'voice')
      ?.ingredients?.[0]?.estimated_calories).toBe(584);
    expect(mergeMixedPacketComponentEstimate(mixed('20 rupees wala pack'), candidate(), 'voice')
      ?.ingredients?.[0]?.estimated_calories).toBe(292);
    for (const quantity of ['2 sachets', 'half box', '1 tub', '2 jars', '1 carton']) {
      expect(mergeMixedPacketComponentEstimate(mixed(quantity), candidate(), 'voice'), quantity)
        .not.toBeNull();
    }
    expect(mergeMixedPacketComponentEstimate(mixed('2 sachets'), candidate(), 'voice')
      ?.ingredients?.[0]?.estimated_calories).toBe(584);
    expect(mergeMixedPacketComponentEstimate(mixed('half box'), candidate(), 'voice')
      ?.ingredients?.[0]?.estimated_calories).toBe(146);
  });

  it('printed optional wins once with printed badge and weight', () => {
    const printed = estimate({
      food_type: 'back_label',
      needs_pack_weight: true,
      pack_weight_grams: 56,
      label_serving_grams: 28.1,
      serving_grams: 56,
      fiber_g: 2.4,
      sugar_g: 1.9,
      sodium_mg: 450,
      saturated_fat_g: 3.5,
      trans_fat_g: 0.2,
      added_sugar_g: 1,
      source_badges: ['back_label'],
    });
    const merged = mergePacketSearchEstimate(printed, candidate(), 'packet')!;
    expect(merged.fiber_g).toBe(2.4);
    expect(merged.pack_weight_grams).toBe(56);
    expect(merged.needs_pack_weight).toBeUndefined();
    expect(merged.source_badges).toEqual(['front', 'back_label']);
    expect(merged.source_url).toBeUndefined();
    const unknown = mergePacketSearchEstimate(
      { ...printed, sugar_g: undefined },
      candidate({
        nutrition_per_100g: {
          calories_kcal: 519, protein_g: 6.7, carbs_g: 59.3, fat_g: 28.5, fiber_g: 3.6,
        },
        nutrition_per_pack: {
          calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16, fiber_g: 2,
        },
      }),
      'packet',
    )!;
    expect(unknown.sugar_g).toBeUndefined();
    expect(unknown.source_badges).toContain('unknown');
  });

  it('printed mixed weight stays beside needs flag', () => {
    const printedMixed = mixed('1 pack', {
      pack_weight_grams: 56.2,
      fiber_g: 7.4,
      sugar_g: 3.9,
    });
    printedMixed.ingredients![0] = {
      ...printedMixed.ingredients![0]!,
      source: 'printed label',
      fiber_g: 2.4,
      sugar_g: 1.9,
    };
    const preserved = preserveMixedPacketEstimate(printedMixed, 'photo');
    expect(preserved.pack_weight_grams).toBe(56.2);
    expect(preserved.needs_pack_weight).toBeUndefined();
    expect(preserved.source_badges).toContain('back_label');
    expect(preserved.source_url).toBeUndefined();
    const merged = mergeMixedPacketComponentEstimate(printedMixed, candidate(), 'photo')!;
    expect(merged.ingredients?.[0]?.fiber_g).toBe(2.4);
    expect(merged.pack_weight_grams).toBe(56.2);
    expect(merged.source_badges).not.toContain('web_search');
  });

  it('OFF quantity sugar free whole wheat is not promo', () => {
    const off = (quantity: string) => openFoodFactsCandidate({
      code: '12345678',
      product_name: 'Masala Munch',
      brands: 'Kurkure',
      quantity,
      labels_tags: ['en:sugar-free', 'en:whole-wheat'],
      url: 'https://world.openfoodfacts.org/product/12345678',
      nutriments: {
        'energy-kcal_100g': 519, proteins_100g: 6.7,
        carbohydrates_100g: 59.3, fat_100g: 28.5,
      },
    });
    for (const quantity of [
      '56.2 g Sugar Free', 'Sugar Free 56.2 g', '100% Whole Wheat 400 g',
      '400 g 100% Whole Wheat', '400 g Whole Wheat Sugar Free',
    ]) {
      expect(off(quantity)?.pack_weight_g, quantity).toBeGreaterThan(0);
    }
    expect(off('400 g Whole Wheat Sugar Free')?.claims).toEqual(['Sugar free', 'Whole wheat']);
    expect(off('50 g + 10 g free')).toBeNull();
    expect(off('20% extra 56.2 g')).toBeNull();
  });

  it('long candidate name truncates safely', () => {
    const longName = `Masala Munch ${'Extra Long Product Name '.repeat(16)}`;
    const cleaned = candidate({ product_name: longName });
    expect(cleaned.product_name.length).toBeLessThanOrEqual(200);
    expect(longName.startsWith(cleaned.product_name)).toBe(true);
    expect(cleaned.product_name.endsWith(' ')).toBe(false);
    const emojiCleaned = candidate({ product_name: `${'Word '.repeat(39)}😀😀😀 Tail` });
    expect(emojiCleaned.product_name.length).toBeLessThanOrEqual(200);
    expect(/[\ud800-\udbff]$/.test(emojiCleaned.product_name)).toBe(false);
  });
});
