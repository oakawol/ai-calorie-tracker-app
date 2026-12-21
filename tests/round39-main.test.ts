import { describe, expect, it } from 'vitest';
import { parseScannerNumber } from '../shared/ingredientEstimate';
import {
  canonicalPacketClaim, cleanPacketSearchCandidate, mergeMixedPacketComponentEstimate,
  openFoodFactsCandidate, packetIdentityMatches,
} from '../shared/packetSearch';
import { servingTextGrams } from '../shared/quantityUnits';
import { quantitiesForFood, referenceVoiceMeal } from '../shared/voiceMeal';
import type { ScannerEstimate } from '../shared/types';

const candidate = (overrides: Record<string, unknown> = {}) => cleanPacketSearchCandidate({
  exact_match: true, brand: 'Kurkure', product_name: 'Masala Munch',
  variant: 'Masala Munch', price_inr: 20, claims: [],
  pack_weight_g: 56.2, serving_size_g: 28.1, candidate_weights_g: [56.2],
  nutrition_per_100g: { calories_kcal: 519, protein_g: 6.7, carbs_g: 59.3, fat_g: 28.5 },
  source_name: 'Blinkit', source_url: 'https://www.blinkit.com/prn/x/prid/1',
  confidence: 'high', ...overrides,
})!;
const mixed = (quantity: string): ScannerEstimate => ({
  food_type: 'mixed', brand: 'Kurkure', food_name: 'Kurkure Masala Munch with dal',
  product_variant: 'Masala Munch', price_inr: 20, claims: [],
  serving_description: 'mixed meal', estimated_calories: 442,
  protein_g: 8.8, carbs_g: 53.3, fat_g: 16.5, confidence: 'medium',
  ingredients: [
    { name: 'Kurkure Masala Munch', quantity, source: 'AI estimate', estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16 },
    { name: 'Dal', quantity: '1 bowl', source: 'AI estimate', estimated_calories: 150, protein_g: 5, carbs_g: 20, fat_g: 0.5 },
  ],
});

describe('round39 packet client', () => {
  it('range bound amount mixed voice typed ambiguous unknown', () => {
    for (const quantity of [
      '50-60 g', 'at least 30 g', 'kam se kam 30 gram', '30 se 40 gram',
      'zyada se zyada 30 gram', 'ek se do pack', 'lagbhag 30 gram',
    ]) expect(mergeMixedPacketComponentEstimate(mixed(quantity), candidate(), 'voice')).toBeNull();
    expect(mergeMixedPacketComponentEstimate(mixed('30 g'), candidate(), 'voice')
      ?.ingredients?.[0]?.estimated_calories).toBe(156);
    expect(referenceVoiceMeal('50-60 gram paneer')).toBeNull();
    expect(referenceVoiceMeal('kam se kam 100 gram paneer')).toBeNull();
    expect(quantitiesForFood('50-60 gram paneer', 'paneer')).toEqual([]);
    expect(servingTextGrams('at least 30 g')).toBeNull();
    expect(servingTextGrams('kam se kam 30 gram')).toBeNull();
  });

  it('extra candidate flavour blocks generic can complete', () => {
    const base = {
      serving_description: '1 pack', estimated_calories: 292,
      protein_g: 3.8, carbs_g: 33.3, fat_g: 16, confidence: 'medium' as const,
    };
    expect(packetIdentityMatches(
      { ...base, brand: 'Kurkure', food_name: 'Kurkure Masala', claims: [] },
      candidate({ product_name: 'Masala Tomato', variant: 'Masala Tomato' }),
    )).toBe(false);
    expect(packetIdentityMatches(
      { ...base, brand: 'Kurkure', food_name: 'Kurkure', claims: [] },
      candidate(),
    )).toBe(true);
  });

  it('numeric string range approx negated unknown plain unit accepted', () => {
    expect(parseScannerNumber('56.2 g')).toBe(56.2);
    expect(parseScannerNumber('Rs 20')).toBe(20);
    expect(parseScannerNumber('50-60 g')).toBeNaN();
    expect(parseScannerNumber('approx 56.2 g')).toBeNaN();
    expect(parseScannerNumber('56.2 g approx')).toBeNaN();
    expect(parseScannerNumber('not 56.2')).toBeNaN();
    expect(parseScannerNumber('-56.2')).toBe(-56.2);
    const plain = candidate({
      pack_weight_g: '56.2 g', candidate_weights_g: ['56.2 g'], price_inr: 'Rs 20',
      nutrition_per_100g: {
        calories_kcal: '519 kcal', protein_g: '6.7 g',
        carbs_g: '59.3 g', fat_g: '28.5 g',
      },
    });
    expect(plain.pack_weight_g).toBe(56.2);
    expect(plain.price_inr).toBe(20);
  });

  it('shared unit conversion kilograms fluid ounces centilitres OFF serving', () => {
    expect(servingTextGrams('0.0562 kilograms')).toBeCloseTo(56.2);
    expect(servingTextGrams('1.9 fluid ounces')).toBeCloseTo(56.2, 0);
    expect(servingTextGrams('5.62 centilitres')).toBeCloseTo(56.2);
    expect(quantitiesForFood('2 fluid ounces milk', 'milk')[0]?.value).toBeCloseTo(59.1, 0);
    expect(quantitiesForFood('10 centilitres milk', 'milk')).toEqual([{ value: 100, unit: 'ml' }]);
    const off = openFoodFactsCandidate({
      code: '12345678', product_name: 'Masala Munch', brands: 'Kurkure',
      quantity: '0.0562 kilograms', serving_size: '2.81 centilitres',
      nutriments: {
        'energy-kcal_100g': 519, proteins_100g: 6.7,
        carbohydrates_100g: 59.3, fat_100g: 28.5,
      },
    });
    expect(off?.pack_weight_g).toBeCloseTo(56.2);
    expect(off?.serving_size_g).toBeCloseTo(28.1);
  });

  it('claim equivalents distinct no added sugar', () => {
    const pairs: [string, string][] = [
      ['Sugarfree', 'No sugar'], ['Glutenfree', 'No gluten'],
      ['Preservativefree', 'Without preservatives'], ['Eggless', 'No egg'],
      ['No refined oil', 'Refined oil free'], ['Low carb', 'Low carbohydrate'],
      ['Multigrain', 'Multi grain'], ['Stoneground', 'Stone ground'],
    ];
    for (const [left, right] of pairs) {
      expect(canonicalPacketClaim(left)).toBe(canonicalPacketClaim(right));
    }
    expect(canonicalPacketClaim('No added sugar')).not.toBe(canonicalPacketClaim('Sugarfree'));
  });
});
