import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cleanPacketSearchCandidate,
  mergePacketSearchEstimate,
  openFoodFactsCandidate,
  packetCandidateWithSourceEvidence,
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

test('retailer exact per pack nutrition wins over rounded per 100g values', () => {
  const candidate = cleanPacketSearchCandidate({
    exact_match: true,
    brand: 'SuperYou',
    product_name: 'Multigrain Protein Chips',
    variant: 'Noodle Masala',
    price_inr: 40,
    claims: ['10g Protein', 'Baked Not Fried', '3g Fiber'],
    pack_weight_g: 40,
    serving_size_g: 40,
    candidate_weights_g: [40],
    nutrition_per_100g: {
      calories_kcal: 422, protein_g: 25, carbs_g: 62.5, fat_g: 7.275,
      fiber_g: 7.5, sugar_g: 0.1, sodium_mg: 700, saturated_fat_g: 0.45,
    },
    nutrition_per_pack: {
      calories_kcal: 167, protein_g: 10, carbs_g: 25.8, fat_g: 2.61,
      fiber_g: 3, sugar_g: 0.04, sodium_mg: 280, saturated_fat_g: 0.18,
    },
    source_name: 'Zepto',
    source_url: 'https://www.zepto.com/pn/superyou-multigrain-masala-chips/pvid/example',
    confidence: 'high',
  });
  const merged = mergePacketSearchEstimate({
    food_name: 'SuperYou Multigrain Protein Chips Noodle Masala',
    brand: 'SuperYou',
    product_variant: 'Noodle Masala',
    price_inr: 40,
    serving_description: '1 pack',
    needs_pack_weight: true,
    estimated_calories: 170,
    protein_g: 10,
    carbs_g: 25,
    fat_g: 3,
    confidence: 'medium',
    source_badges: ['front', 'unknown'],
  }, candidate, 'photo');
  assert.equal(merged.estimated_calories, 167);
  assert.equal(merged.protein_g, 10);
  assert.equal(merged.carbs_g, 25.8);
  assert.equal(merged.fat_g, 2.61);
  assert.equal(merged.fiber_g, 3);
  assert.equal(merged.sugar_g, 0.04);
  assert.equal(merged.sodium_mg, 280);
  assert.equal(merged.source_name, 'Zepto');
});


test('impossible and inconsistent packet nutrition never cleans', () => {
  assert.equal(cleanPacketSearchCandidate({
    ...kurkure,
    nutrition_per_100g: { calories_kcal: 767, protein_g: 17.1, carbs_g: 133.8, fat_g: 18.1 },
  }), null);
  assert.equal(cleanPacketSearchCandidate({
    ...kurkure,
    nutrition_per_100g: { calories_kcal: 431.1, protein_g: 9.6, carbs_g: 75.2, fat_g: 10.2 },
    nutrition_per_pack: { calories_kcal: 431.1, protein_g: 9.6, carbs_g: 75.2, fat_g: 10.2 },
  }), null);
});

test('search extraction needs core nutrition evidence in one source result', () => {
  const invented = {
    ...kurkure,
    nutrition_per_100g: { calories_kcal: 431.1, protein_g: 9.6, carbs_g: 75.2, fat_g: 10.2, sodium_mg: 1152.6 },
    source_name: 'BigBasket',
    source_url: 'https://www.bigbasket.com/pd/example',
  };
  assert.equal(packetCandidateWithSourceEvidence(invented, [{
    title: 'Kurkure Chatpata Masala Jowar Puffs 56.2 g',
    link: invented.source_url,
    snippet: 'Price Rs 20. Baked. No palm oil.',
  }]), null);
  const evidenced = packetCandidateWithSourceEvidence(kurkure, [{
    title: 'Kurkure Chatpata Masala Jowar Puffs 56.2 g',
    link: kurkure.source_url,
    snippet: 'Rs 20. Per 100 g: 519 kcal, protein 6.7 g, carbs 59.2 g, fat 28.4 g, sugar 3.4 g.',
  }]);
  assert.equal(evidenced.nutrition_per_100g.calories_kcal, 519);
  assert.equal(evidenced.nutrition_per_100g.sodium_mg, undefined);
  assert.equal(evidenced.nutrition_per_100g.saturated_fat_g, undefined);
});


test('retailer identity and nutrition database evidence can prove one exact packet', () => {
  const candidate = {
    ...kurkure,
    source_name: 'BigBasket',
    source_url: 'https://www.bigbasket.com/pd/example',
  };
  const evidenced = packetCandidateWithSourceEvidence(candidate, [
    {
      title: 'Kurkure Chatpata Masala Jowar Puffs 56.2 g',
      link: candidate.source_url,
      snippet: 'Price Rs 20. Baked. No palm oil.',
    },
    {
      title: 'Kurkure Jowar Puffs Chatpata Masala nutrition facts',
      link: 'https://goodbite.ai/product/kurkure-jowar-puffs-chatpata-masala',
      snippet: 'Per 100g Calories 519 Total Fat 28.4g Saturated Fat 6.3g Sodium 645mg Carbohydrates 59.2g Total Sugar 3.4g Protein 6.7g',
    },
  ], {
    brand: 'Kurkure',
    food_name: 'Jowar Puffs',
    product_variant: 'Chatpata Masala',
    price_inr: 20,
  });
  assert.equal(evidenced.source_url, 'https://goodbite.ai/product/kurkure-jowar-puffs-chatpata-masala');
  assert.equal(evidenced.nutrition_per_100g.sodium_mg, 645);
  assert.equal(cleanPacketSearchCandidate(evidenced).nutrition_per_100g.calories_kcal, 519);
});

test('nutrition evidence for another variant never proves packet', () => {
  const candidate = {
    ...kurkure,
    source_name: 'BigBasket',
    source_url: 'https://www.bigbasket.com/pd/example',
  };
  assert.equal(packetCandidateWithSourceEvidence(candidate, [
    {
      title: 'Kurkure Chatpata Masala Jowar Puffs 56.2 g',
      link: candidate.source_url,
      snippet: 'Price Rs 20.',
    },
    {
      title: 'Kurkure Jowar Puffs Cheese Masala nutrition facts',
      link: 'https://goodbite.ai/product/kurkure-jowar-puffs-cheese-masala',
      snippet: 'Per 100g Calories 519 Total Fat 28.4g Carbohydrates 59.2g Protein 6.7g',
    },
  ], {
    brand: 'Kurkure',
    food_name: 'Jowar Puffs',
    product_variant: 'Chatpata Masala',
    price_inr: 20,
  }), null);
});

test('per-serve values in nutrition_per_pack never become a whole pack', () => {
  const perServeAsPack = {
    ...kurkure,
    nutrition_per_100g: {},
    nutrition_per_pack: { calories_kcal: 104, protein_g: 1.3, carbs_g: 11.8, fat_g: 5.7 },
  };
  assert.equal(cleanPacketSearchCandidate(perServeAsPack), null);
});

test('evidence must prove core nutrition on one basis in one source', () => {
  const mixed = {
    ...kurkure,
    nutrition_per_pack: { calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16 },
    source_name: 'BigBasket',
    source_url: 'https://www.bigbasket.com/pd/example',
  };
  assert.equal(packetCandidateWithSourceEvidence(mixed, [{
    title: 'Kurkure Chatpata Masala Jowar Puffs 56.2 g',
    link: mixed.source_url,
    snippet: 'Rs 20. 292 kcal. Per 100 g protein 6.7 g carbs 59.2 g fat 28.4 g.',
  }]), null);
});

test('wrong subset variant and known different price never merge', () => {
  const estimate = {
    food_name: 'Kurkure Jowar Puffs Chatpata Masala', brand: 'Kurkure',
    product_variant: 'Chatpata Masala', price_inr: 20,
    serving_description: '1 pack', needs_pack_weight: true,
    estimated_calories: 104, protein_g: 1, carbs_g: 12, fat_g: 6, confidence: 'medium',
  };
  assert.equal(mergePacketSearchEstimate(estimate, cleanPacketSearchCandidate({ ...kurkure, variant: 'Masala' }), 'photo'), null);
  const off = cleanPacketSearchCandidate({
    ...kurkure, price_inr: 10, source_name: 'Open Food Facts',
    source_url: 'https://world.openfoodfacts.org/product/123',
  });
  assert.equal(mergePacketSearchEstimate(estimate, off, 'photo'), null);
});

test('printed per-serve macros scale to the pack in packet flow', () => {
  const merged = mergePacketSearchEstimate({
    food_name: 'Kurkure Jowar Puffs Chatpata Masala', brand: 'Kurkure',
    product_variant: 'Chatpata Masala', price_inr: 20,
    serving_description: '1 pack (56.2 g)', serving_grams: 20, pack_weight_grams: 56.2,
    estimated_calories: 104, protein_g: 1.3, carbs_g: 11.8, fat_g: 5.7, confidence: 'high',
  }, cleanPacketSearchCandidate(kurkure), 'packet');
  assert.equal(merged.serving_grams, 56.2);
  assert.equal(merged.estimated_calories, 292);
});
