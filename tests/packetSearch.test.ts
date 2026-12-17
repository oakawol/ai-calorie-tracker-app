import { describe, expect, it } from 'vitest';
import { cleanPacketSearchCandidate, mergePacketSearchEstimate } from '../shared/packetSearch';

const candidate = {
  exact_match: true,
  brand: 'Kurkure',
  product_name: 'Jowar Puffs',
  variant: 'Chatpata Masala',
  price_inr: 20,
  claims: ['Power of Millet', 'Baked Not Fried', 'Made with No Palm Oil'],
  pack_weight_g: 56.2,
  serving_size_g: 20,
  candidate_weights_g: [56.2],
  nutrition_per_100g: {
    calories_kcal: 519, protein_g: 6.7, carbs_g: 59.2, fat_g: 28.4,
    sugar_g: 3.4, sodium_mg: 645, saturated_fat_g: 6.3,
  },
  source_name: 'Blinkit',
  source_url: 'https://blinkit.com/prn/kurkure-chatpata-masala-jowar-puffs/prid/751634',
  confidence: 'high',
};

describe('front packet exact search', () => {
  it('fills Kurkure weight and sodium and keeps fiber unknown', () => {
    const clean = cleanPacketSearchCandidate(candidate, [{ title: 'blinkit.com' }]);
    expect(clean).not.toBeNull();
    const merged = mergePacketSearchEstimate({
      food_name: 'Kurkure Jowar Puffs Chatpata Masala', brand: 'Kurkure',
      product_variant: 'Chatpata Masala', price_inr: 20,
      serving_description: '1 pack', needs_pack_weight: true,
      estimated_calories: 104, protein_g: 1, carbs_g: 12, fat_g: 6,
      confidence: 'medium', source_badges: ['front', 'unknown'],
    }, clean!, 'photo');
    expect(merged).toMatchObject({
      pack_weight_grams: 56.2, label_serving_grams: 20,
      estimated_calories: 292, sodium_mg: 362, source_name: 'Blinkit',
      source_confidence: 'high',
    });
    expect(merged?.fiber_g).toBeUndefined();
    expect(merged?.source_badges).toEqual(['front', 'google_search', 'unknown']);
  });

  it('rejects ambiguous candidate weights', () => {
    expect(cleanPacketSearchCandidate({ ...candidate, candidate_weights_g: [50, 56.2] })).toBeNull();
  });
});
