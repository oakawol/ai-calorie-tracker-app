import { describe, expect, it } from 'vitest';
import { cleanPacketSearchCandidate, mergePacketSearchEstimate } from '../shared/packetSearch';
import { foodFromScannerEstimate } from '../shared/scannerFood';

describe('multi size packet', () => {
  it('Alpino oats serving nutrition and ingredients, no guessed pack weight', () => {
    const candidate = cleanPacketSearchCandidate({
      exact_match: true, brand: 'Alpino', product_name: 'High Protein Super Oats',
      variant: 'Chocolate', claims: ['Zero Added Sugar', 'High Protein'],
      multi_size: true, candidate_weights_g: [400, 1000, 2500], serving_size_g: 40,
      ingredients: 'Rolled Jumbo Oats (51.6%), Natural Peanut Butter (22%), Cocoa Powder (5.0%)',
      nutrition_per_100g: { calories_kcal: 451, protein_g: 25, carbs_g: 56, fat_g: 16.5, fiber_g: 11, sugar_g: 6.3, sodium_mg: 42.5, saturated_fat_g: 3.8, trans_fat_g: 0, added_sugar_g: 0 },
      source_name: 'Zepto', source_url: 'https://www.zeptonow.com/pn/alpino', confidence: 'medium',
    }, [{ title: 'zeptonow.com', uri: 'https://www.zeptonow.com/pn/alpino' }], 'web_search');
    expect(candidate?.pack_weight_g).toBeUndefined();
    const merged = mergePacketSearchEstimate({
      food_type: 'packet', food_name: 'Alpino High Protein Super Oats Chocolate',
      brand: 'Alpino', product_variant: 'Chocolate',
      claims: ['Zero Added Sugar', 'High Protein'], needs_pack_weight: true,
      serving_description: '1 pack', estimated_calories: 200, protein_g: 25,
      carbs_g: 20, fat_g: 3, confidence: 'medium',
      source_badges: ['front', 'web_search'],
    }, candidate!);
    expect(merged?.needs_pack_weight).toBeUndefined();
    expect(merged?.serving_grams).toBe(40);
    expect(merged?.estimated_calories).toBe(180);
    expect(merged?.fiber_g).toBe(4.4);
    expect(merged?.pack_sizes_g).toEqual([400, 1000, 2500]);
    const food = foodFromScannerEstimate(merged!);
    expect(food.needsPackWeight).toBeUndefined();
    expect(food.ingredientsText).toMatch(/Rolled Jumbo Oats/);
    expect(food.packSizesG).toEqual([400, 1000, 2500]);
    expect(food.fiber).toBe(4.4);
  });
});
