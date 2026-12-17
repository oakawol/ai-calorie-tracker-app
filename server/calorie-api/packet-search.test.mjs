import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cleanPacketSearchCandidate,
  mergePacketSearchEstimate,
  openFoodFactsCandidate,
} from './packet-search.mjs';

const kurkure = {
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
    calories_kcal: 519,
    protein_g: 6.7,
    carbs_g: 59.2,
    fat_g: 28.4,
    sugar_g: 3.4,
    sodium_mg: 645,
    saturated_fat_g: 6.3,
  },
  source_name: 'Blinkit',
  source_url: 'https://blinkit.com/prn/kurkure-chatpata-masala-jowar-puffs/prid/751634',
  confidence: 'high',
};

test('front only Kurkure exact SKU fills weight and sodium without inventing fiber', () => {
  const candidate = cleanPacketSearchCandidate(kurkure, [{ title: 'blinkit.com', uri: 'https://blinkit.com/prn/example' }]);
  const merged = mergePacketSearchEstimate({
    food_name: 'Kurkure Jowar Puffs Chatpata Masala',
    brand: 'Kurkure',
    product_variant: 'Chatpata Masala',
    price_inr: 20,
    claims: kurkure.claims,
    serving_description: '1 pack',
    needs_pack_weight: true,
    estimated_calories: 104,
    protein_g: 1,
    carbs_g: 12,
    fat_g: 6,
    confidence: 'medium',
    source_badges: ['front', 'unknown'],
  }, candidate, 'photo');
  assert.equal(merged.pack_weight_grams, 56.2);
  assert.equal(merged.label_serving_grams, 20);
  assert.equal(merged.estimated_calories, 292);
  assert.equal(merged.protein_g, 3.8);
  assert.equal(merged.carbs_g, 33.3);
  assert.equal(merged.fat_g, 16);
  assert.equal(merged.sugar_g, 1.9);
  assert.equal(merged.sodium_mg, 362);
  assert.equal(merged.saturated_fat_g, 3.5);
  assert.equal(merged.fiber_g, undefined);
  assert.equal(merged.needs_pack_weight, undefined);
  assert.deepEqual(merged.source_badges, ['front', 'google_search', 'unknown']);
});

test('ambiguous weights and price mismatch never merge', () => {
  assert.equal(cleanPacketSearchCandidate({ ...kurkure, candidate_weights_g: [50, 56.2] }), null);
  const candidate = cleanPacketSearchCandidate(kurkure);
  assert.equal(mergePacketSearchEstimate({
    food_name: 'Kurkure Jowar Puffs Chatpata Masala',
    brand: 'Kurkure',
    product_variant: 'Chatpata Masala',
    price_inr: 10,
    serving_description: '1 pack',
    needs_pack_weight: true,
    estimated_calories: 100,
    protein_g: 1,
    carbs_g: 10,
    fat_g: 5,
    confidence: 'medium',
  }, candidate, 'photo'), null);
});

test('printed back label values win and search fills missing sodium only', () => {
  const candidate = cleanPacketSearchCandidate(kurkure);
  const merged = mergePacketSearchEstimate({
    food_name: 'Kurkure Jowar Puffs Chatpata Masala',
    brand: 'Kurkure',
    product_variant: 'Chatpata Masala',
    price_inr: 20,
    serving_description: '1 pack (56.2 g)',
    serving_grams: 56.2,
    pack_weight_grams: 56.2,
    estimated_calories: 290,
    protein_g: 3.7,
    carbs_g: 33,
    fat_g: 15.9,
    fiber_g: 1.2,
    sugar_g: 1.9,
    saturated_fat_g: 3.5,
    confidence: 'high',
    source_badges: ['front', 'back_label', 'unknown'],
  }, candidate, 'packet');
  assert.equal(merged.estimated_calories, 290);
  assert.equal(merged.fiber_g, 1.2);
  assert.equal(merged.sodium_mg, 362);
  assert.deepEqual(merged.source_badges, ['front', 'back_label', 'google_search']);
});

test('Noice Open Food Facts candidate keeps exact nutrition and salt conversion', () => {
  const candidate = openFoodFactsCandidate({
    code: '00938669',
    brands: 'Noice',
    product_name: 'Salted Tapioca Chips',
    quantity: '50 g',
    serving_size: '20 g',
    url: 'https://world.openfoodfacts.org/product/00938669/salted-tapioca-chips',
    nutriments: {
      'energy-kcal_100g': 465,
      proteins_100g: 4.4,
      carbohydrates_100g: 69.3,
      fat_100g: 19,
      fiber_100g: 0.6,
      sugars_100g: 2.5,
      salt_100g: 0.5,
      'saturated-fat_100g': 10.1,
    },
  });
  const merged = mergePacketSearchEstimate({
    food_name: 'NO!CE Salted Tapioca Chips No Palm Oil',
    brand: 'NO!CE',
    product_variant: 'Salted',
    serving_description: '1 pack',
    needs_pack_weight: true,
    estimated_calories: 140,
    protein_g: 1,
    carbs_g: 20,
    fat_g: 6.5,
    confidence: 'medium',
  }, candidate, 'photo');
  assert.equal(merged.pack_weight_grams, 50);
  assert.equal(merged.estimated_calories, 233);
  assert.equal(merged.sodium_mg, 100);
  assert.equal(merged.fiber_g, 0.3);
  assert.equal(merged.source_badges.includes('open_food_facts'), true);
});
