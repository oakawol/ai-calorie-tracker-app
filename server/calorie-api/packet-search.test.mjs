import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cleanPacketSearchCandidate,
  mergeMixedPacketComponentEstimate,
  mergePacketSearchEstimate,
  openFoodFactsCandidate,
  packetCandidateWithSourceEvidence,
  preserveHomeMealEstimate,
  preserveMixedPacketEstimate,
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
  const candidate = cleanPacketSearchCandidate(kurkure, [{ title: 'blinkit.com', uri: kurkure.source_url }]);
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
  assert.deepEqual(merged.source_badges, ['front', 'back_label', 'google_search', 'unknown']);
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


const mixedKurkureMeal = () => ({
  food_type: 'mixed',
  food_name: 'Dal rice and Kurkure Jowar Puffs Chatpata Masala',
  brand: 'Kurkure',
  product_variant: 'Chatpata Masala',
  price_inr: 20,
  claims: kurkure.claims,
  serving_description: '1 plate dal rice and 1 pack Kurkure',
  serving_grams: 406.2,
  quantity: '1 plate and 1 pack',
  needs_pack_weight: true,
  estimated_calories: 554,
  protein_g: 17,
  carbs_g: 84,
  fat_g: 17,
  unknown_nutrients: ['fiber', 'sugar'],
  ingredients: [
    { name: 'Dal', quantity: '1 katori', source: 'typical recipe estimate', estimated_calories: 180, protein_g: 10, carbs_g: 24, fat_g: 5, fiber_g: 6, sugar_g: 2 },
    { name: 'Rice', quantity: '1 plate', source: 'typical recipe estimate', estimated_calories: 270, protein_g: 6, carbs_g: 48, fat_g: 6, fiber_g: 2, sugar_g: 1 },
    { name: 'Kurkure Jowar Puffs Chatpata Masala', quantity: '1 pack', source: 'label unknown', estimated_calories: 104, protein_g: 1, carbs_g: 12, fat_g: 6 },
  ],
  confidence: 'medium',
  source_badges: ['front', 'unknown'],
});

test('mixed search merges only the packet component and preserves the meal', () => {
  const estimate = mixedKurkureMeal();
  const merged = mergePacketSearchEstimate(estimate, cleanPacketSearchCandidate(kurkure), 'photo');
  assert.equal(merged.food_type, 'mixed');
  assert.equal(merged.serving_description, '1 plate dal rice and 1 pack Kurkure');
  assert.equal(merged.serving_grams, 406.2);
  assert.equal(merged.quantity, '1 plate and 1 pack');
  assert.equal(merged.pack_weight_grams, 56.2);
  assert.equal(merged.needs_pack_weight, undefined);
  assert.equal(merged.estimated_calories, 742);
  assert.equal(merged.protein_g, 19.8);
  assert.equal(merged.carbs_g, 105.3);
  assert.equal(merged.fat_g, 27);
  assert.equal(merged.fiber_g, undefined);
  assert.equal(merged.sugar_g, 4.9);
  assert.equal(merged.sodium_mg, undefined);
  assert.deepEqual(merged.unknown_nutrients, ['fiber']);
  assert.deepEqual(merged.source_badges, ['front', 'google_search', 'unknown']);
  assert.deepEqual(merged.ingredients[0], estimate.ingredients[0]);
  assert.deepEqual(merged.ingredients[1], estimate.ingredients[1]);
  assert.equal(merged.ingredients[2].quantity, '1 pack (56.2 g)');
  assert.equal(merged.ingredients[2].estimated_calories, 292);
  assert.equal(merged.ingredients[2].protein_g, 3.77);
  assert.equal(merged.ingredients[2].fiber_g, undefined);
});

test('mixed unsafe amount never whole merges and preserve keeps the meal', () => {
  const estimate = mixedKurkureMeal();
  estimate.ingredients[2].quantity = '1 bowl chips';
  estimate.ingredients[2].fiber_g = 2;
  estimate.ingredients[2].sugar_g = 1;
  estimate.fiber_g = 10;
  estimate.sugar_g = 4;
  estimate.sodium_mg = 900;
  assert.equal(mergeMixedPacketComponentEstimate(estimate, cleanPacketSearchCandidate(kurkure), 'photo'), null);
  const preserved = preserveMixedPacketEstimate(estimate, 'photo');
  assert.equal(preserved.serving_description, estimate.serving_description);
  assert.equal(preserved.estimated_calories, 554);
  assert.equal(preserved.needs_pack_weight, true);
  assert.deepEqual(preserved.unknown_nutrients, ['fiber', 'sugar']);
  assert.deepEqual(preserved.source_badges, ['front', 'unknown']);
  assert.equal(preserved.ingredients.length, 3);
  assert.equal(preserved.ingredients[0].fiber_g, 6);
  assert.equal(preserved.ingredients[2].fiber_g, undefined);
  assert.equal(preserved.fiber_g, undefined);
  assert.equal(preserved.sodium_mg, undefined);
});

test('home meal never whole merges and printed mixed label wins', () => {
  const home = {
    food_type: 'home_meal',
    food_name: 'Paneer and roti',
    brand: 'Amul',
    serving_description: '100 g paneer and 2 roti',
    needs_pack_weight: true,
    pack_weight_grams: 500,
    estimated_calories: 505,
    protein_g: 24.3,
    carbs_g: 45.2,
    fat_g: 24.8,
    ingredients: [
      { name: 'Paneer', quantity: '100 g', source: 'typical recipe estimate', estimated_calories: 265, protein_g: 18.3, carbs_g: 1.2, fat_g: 20.8, fiber_g: 0, sugar_g: 1 },
      { name: 'Roti', quantity: '2 roti', source: 'typical recipe estimate', estimated_calories: 240, protein_g: 6, carbs_g: 44, fat_g: 4, fiber_g: 4, sugar_g: 1 },
    ],
    confidence: 'medium',
    source_badges: ['front', 'unknown'],
  };
  assert.equal(mergePacketSearchEstimate(home, cleanPacketSearchCandidate(kurkure), 'photo'), null);
  const preservedHome = preserveHomeMealEstimate(home);
  assert.equal(preservedHome.needs_pack_weight, undefined);
  assert.equal(preservedHome.pack_weight_grams, undefined);
  assert.equal(preservedHome.ingredients.length, 2);

  const printed = {
    food_type: 'mixed',
    food_name: 'Dal and Kurkure Jowar Puffs Chatpata Masala',
    brand: 'Kurkure',
    product_variant: 'Chatpata Masala',
    price_inr: 20,
    serving_description: '1 katori dal and 1 pack Kurkure',
    pack_weight_grams: 56.2,
    estimated_calories: 470,
    protein_g: 13.7,
    carbs_g: 57,
    fat_g: 20.9,
    ingredients: [
      { name: 'Dal', quantity: '1 katori', source: 'typical recipe estimate', estimated_calories: 180, protein_g: 10, carbs_g: 24, fat_g: 5, fiber_g: 6, sugar_g: 2 },
      { name: 'Kurkure Jowar Puffs Chatpata Masala', quantity: '1 pack', source: 'printed label', estimated_calories: 290, protein_g: 3.7, carbs_g: 33, fat_g: 15.9, fiber_g: 1.2 },
    ],
    confidence: 'high',
    source_badges: ['front', 'back_label', 'unknown'],
  };
  const merged = mergeMixedPacketComponentEstimate(printed, cleanPacketSearchCandidate(kurkure), 'photo');
  assert.equal(merged.ingredients[1].estimated_calories, 290);
  assert.equal(merged.ingredients[1].fiber_g, 1.2);
  assert.equal(merged.ingredients[1].sugar_g, 1.91);
  assert.equal(merged.estimated_calories, 470);
  assert.equal(merged.fiber_g, 7.2);
});

test('manufacturer source needs the exact brand domain', () => {
  const base = { ...kurkure, brand: 'Amul', product_name: 'Taaza Toned Milk' };
  const withUrl = source_url => cleanPacketSearchCandidate({ ...base, source_url });
  assert.ok(withUrl('https://amul.com/products/milk'));
  assert.ok(withUrl('https://shop.amul.com/products/milk'));
  // Round32: a guessed TLD variant of a known brand domain is not trusted.
  assert.equal(withUrl('https://amul.co.in/products/milk'), null);
  assert.equal(withUrl('https://fakeamul.com/products/milk'), null);
  assert.equal(withUrl('https://amul.example.com/products/milk'), null);
  assert.equal(withUrl('https://amul-milk.com/products/milk'), null);
  // Retail sources still pass for any brand.
  assert.ok(withUrl('https://blinkit.com/prn/amul-taaza/prid/1'));
  // A brand token under 3 characters cannot claim a manufacturer domain.
  const shortBrand = { ...kurkure, brand: 'Mi', product_name: 'Mi Snack' };
  assert.equal(cleanPacketSearchCandidate({ ...shortBrand, source_url: 'https://mi.com/snack' }), null);
  assert.ok(cleanPacketSearchCandidate({ ...shortBrand, source_url: 'https://blinkit.com/prn/mi-snack/prid/1' }));
});

test('numeric strings and impossible optional nutrients in candidates', () => {
  const candidate = cleanPacketSearchCandidate({
    ...kurkure,
    pack_weight_g: '56.2',
    nutrition_per_100g: {
      calories_kcal: '519', protein_g: '6.7', carbs_g: '59.2', fat_g: '28.4',
      sugar_g: '80', saturated_fat_g: '40', fiber_g: '3,5', sodium_mg: '645',
    },
  });
  assert.ok(candidate);
  assert.equal(candidate.pack_weight_g, 56.2);
  assert.equal(candidate.nutrition_per_100g.calories_kcal, 519);
  assert.equal(candidate.nutrition_per_100g.fiber_g, 3.5);
  // Sugar over carbs and saturated over fat are dropped, not kept.
  assert.equal(candidate.nutrition_per_100g.sugar_g, undefined);
  assert.equal(candidate.nutrition_per_100g.saturated_fat_g, undefined);
  assert.equal(cleanPacketSearchCandidate({
    ...kurkure,
    nutrition_per_100g: { ...kurkure.nutrition_per_100g, protein_g: '6.7 g' },
  }).nutrition_per_100g.protein_g, 6.7);
});

test('per pack caps scale with pack weight', () => {
  const bigPack = {
    ...kurkure,
    pack_weight_g: 500,
    serving_size_g: 500,
    candidate_weights_g: [500],
    nutrition_per_100g: {},
    nutrition_per_pack: { calories_kcal: 2500, protein_g: 150, carbs_g: 250, fat_g: 100, sugar_g: 900 },
  };
  const candidate = cleanPacketSearchCandidate(bigPack);
  assert.ok(candidate);
  assert.equal(candidate.nutrition_per_pack.protein_g, 150);
  // Optional sugar over its scaled cap is dropped as unknown.
  assert.equal(candidate.nutrition_per_pack.sugar_g, undefined);
  // A core value that cannot fit the pack rejects the candidate.
  assert.equal(cleanPacketSearchCandidate({
    ...bigPack,
    pack_weight_g: 40,
    serving_size_g: 40,
    candidate_weights_g: [40],
    nutrition_per_pack: { calories_kcal: 200, protein_g: 90, carbs_g: 20, fat_g: 5 },
  }), null);
});

test('packet per pack caps are separate and per 100 g values validate', () => {
  const big = cleanPacketSearchCandidate({
    exact_match: true,
    brand: 'Test',
    product_name: 'Family Pack',
    pack_weight_g: 1000,
    serving_size_g: 1000,
    nutrition_per_100g: {
      calories_kcal: 450, protein_g: 15, carbs_g: 60, fat_g: 18,
      fiber_g: 5, sugar_g: 10, sodium_mg: 5000, saturated_fat_g: 6,
    },
    nutrition_per_pack: {
      calories_kcal: 4500, protein_g: 150, carbs_g: 600, fat_g: 180,
      fiber_g: 50, sugar_g: 100, sodium_mg: 50000, saturated_fat_g: 60,
    },
    source_name: 'Example',
    source_url: 'https://blinkit.com/family-pack',
    confidence: 'high',
  }, [{ title: 'blinkit.com' }]);
  assert.ok(big);
  assert.equal(big.nutrition_per_pack.calories_kcal, 4500);
  assert.equal(big.nutrition_per_pack.protein_g, 150);
  assert.equal(big.nutrition_per_pack.carbs_g, 600);
  assert.equal(big.nutrition_per_pack.fat_g, 180);
  assert.equal(big.nutrition_per_pack.sodium_mg, 50000);
  assert.equal(big.nutrition_per_100g.calories_kcal, 450);
  assert.equal(big.nutrition_per_100g.protein_g, 15);
  assert.equal(big.nutrition_per_100g.sodium_mg, 5000);

  // Per pack protein past the pack weight cannot become a per 100 g
  // value past one hundred grams. The exact per pack block is
  // rejected and the sound printed per 100 g values are used.
  const impossible = cleanPacketSearchCandidate({
    exact_match: true,
    brand: 'Test',
    product_name: 'Impossible Pack',
    pack_weight_g: 100,
    serving_size_g: 100,
    nutrition_per_100g: { calories_kcal: 450, protein_g: 15, carbs_g: 60, fat_g: 18 },
    nutrition_per_pack: { calories_kcal: 450, protein_g: 150, carbs_g: 60, fat_g: 18 },
    source_name: 'Example',
    source_url: 'https://blinkit.com/impossible-pack',
    confidence: 'high',
  }, [{ title: 'blinkit.com' }]);
  assert.ok(impossible);
  assert.equal(impossible.nutrition_per_pack, undefined);
  assert.equal(impossible.nutrition_per_100g.protein_g, 15);

  // Per pack calories are capped by pack weight too, not by the
  // per 100 g table cap scaled up.
  const impossibleCalories = cleanPacketSearchCandidate({
    exact_match: true,
    brand: 'Test',
    product_name: 'Impossible Calories Pack',
    pack_weight_g: 100,
    serving_size_g: 100,
    nutrition_per_100g: { calories_kcal: 450, protein_g: 15, carbs_g: 60, fat_g: 18 },
    nutrition_per_pack: { calories_kcal: 1500, protein_g: 15, carbs_g: 60, fat_g: 18 },
    source_name: 'Example',
    source_url: 'https://blinkit.com/impossible-calories-pack',
    confidence: 'high',
  }, [{ title: 'blinkit.com' }]);
  assert.ok(impossibleCalories);
  assert.equal(impossibleCalories.nutrition_per_pack, undefined);
  assert.equal(impossibleCalories.nutrition_per_100g.calories_kcal, 450);

  // An optional nutrient whose converted per 100 g value cannot fit
  // one hundred grams stays unknown. The exact core is retained.
  const optionalImpossible = cleanPacketSearchCandidate({
    exact_match: true,
    brand: 'Test',
    product_name: 'Small Pack',
    pack_weight_g: 10,
    serving_size_g: 10,
    nutrition_per_100g: {},
    nutrition_per_pack: {
      calories_kcal: 45, protein_g: 1.5, carbs_g: 6, fat_g: 1.8, fiber_g: 10.4,
    },
    source_name: 'Example',
    source_url: 'https://blinkit.com/small-pack',
    confidence: 'high',
  }, [{ title: 'blinkit.com' }]);
  assert.ok(optionalImpossible);
  assert.equal(optionalImpossible.nutrition_per_pack.protein_g, 1.5);
  assert.equal(optionalImpossible.nutrition_per_pack.fiber_g, undefined);
  assert.equal(optionalImpossible.nutrition_per_100g.fiber_g, undefined);
});

test('printed back label wins over search and search only fills', () => {
  const candidate = cleanPacketSearchCandidate(kurkure);
  const printed = {
    food_name: 'Kurkure Jowar Puffs Chatpata Masala',
    brand: 'Kurkure',
    product_variant: 'Chatpata Masala',
    serving_description: '1 pack',
    food_type: 'back_label',
    source_badges: ['front', 'back_label'],
    pack_weight_grams: 56.2,
    estimated_calories: 310,
    protein_g: 4,
    carbs_g: 30,
    fat_g: 18,
    confidence: 'high',
  };
  const merged = mergePacketSearchEstimate(printed, candidate, 'photo');
  // Printed core values stay even though search disagrees.
  assert.equal(merged.estimated_calories, 310);
  assert.equal(merged.protein_g, 4);
  assert.equal(merged.carbs_g, 30);
  assert.equal(merged.fat_g, 18);
  assert.equal(merged.pack_weight_grams, 56.2);
  // Missing optional values are filled from search.
  assert.equal(merged.sodium_mg, 362);
  assert.equal(merged.sugar_g, 1.9);
});

function portionCandidate(serving_size, fields = {}) {
  return openFoodFactsCandidate({
    code: '00938669',
    brands: 'Example',
    product_name: 'Oat Cookies',
    quantity: '200 g',
    serving_size,
    nutriments: {
      'energy-kcal_100g': 400, proteins_100g: 10, carbohydrates_100g: 45, fat_100g: 20,
    },
    ...fields,
  });
}

test('Open Food Facts distinguishes piece weights from serving weights', () => {
  for (const [label, grams] of [
    ['2 eggs, 50 g each', 100],
    ['1/2 egg, 50 g each', 25],
    ['1 1/2 eggs, 50 g each', 75],
    ['1½ eggs, 50 g each', 75],
    ['½ egg, 50 g each', 25],
    ['.5 egg, 50 g each', 25],
    ['1/0 egg, 50 g each', undefined],
    ['2 slices, 25 g per slice', 50],
    ['2 slices, per slice 25 g', 50],
    ['2 eggs, 50 g/egg', 100],
    ['2 cookies, each serving 30 g', 30],
    ['2 cookies, 30 g each serving', 30],
    ['2 cookies, 30 g per serving', 30],
    ['25 g/slice', undefined],
  ]) assert.equal(portionCandidate(label).serving_size_g, grams, label);
  assert.equal(portionCandidate('50 g/egg', {
    serving_quantity: 2, serving_quantity_unit: 'eggs',
  }).serving_size_g, 100);
  assert.equal(portionCandidate('30 g per serving', {
    serving_quantity: 2, serving_quantity_unit: 'cookies',
  }).serving_size_g, 30);
  assert.equal(portionCandidate('2 eggs, 100 g per serving', {
    serving_quantity: 2,
  }).serving_size_g, 100);
});

test('Open Food Facts never uses a range endpoint as the serving weight', () => {
  for (const label of [
    '2 cookies, 15 g to 20 g each', '2 slices to 3 slices, 20 g each',
    '15 g – 20 g', '2 eggs, 45–50 g each', '15 g se 20 g',
  ]) assert.equal(portionCandidate(label).serving_size_g, undefined, label);
});

test('Open Food Facts scales per-serving nutrition using the full portion', () => {
  const candidate = portionCandidate('2 slices, 25 g per slice', {
    nutriments: {
      'energy-kcal_serving': 200, proteins_serving: 5, carbohydrates_serving: 22.5, fat_serving: 10,
    },
  });
  assert.equal(candidate.nutrition_per_100g.calories_kcal, 400);
});

test('multi size Alpino oats exact per 100g nutrition without guessed pack weight', () => {
  const raw = {
    exact_match: true,
    brand: 'Alpino',
    product_name: 'High Protein Super Oats',
    variant: 'Chocolate',
    claims: ['Zero Added Sugar', 'High Protein'],
    multi_size: true,
    candidate_weights_g: [400, 1000, 2500],
    serving_size_g: 40,
    ingredients: 'Rolled Jumbo Oats (51.6%), Natural Peanut Butter (22%), Protein Blend (15.2%), Dry Fruits and Nuts (6.0%), Cocoa Powder (5.0%), Monk Fruit Powder, Stevia Powder, Rosemary Extract',
    nutrition_per_100g: {
      calories_kcal: 451, protein_g: 25, carbs_g: 56, fat_g: 16.5,
      fiber_g: 11, sugar_g: 6.3, sodium_mg: 42.5,
      saturated_fat_g: 3.8, trans_fat_g: 0, added_sugar_g: 0,
    },
    source_name: 'Zepto',
    source_url: 'https://www.zeptonow.com/pn/alpino-peanut-butter-super-oats-chocolate/pvid/88abedbe-afb1-46cb-91cf-603816f2f4aa',
    confidence: 'medium',
  };
  const items = [{
    title: 'Alpino 25g High Protein Super Oats Chocolate Zero Added Sugar 400 g',
    link: raw.source_url,
    snippet: 'Net Qty 1 pack (400 g). Ingredients Rolled Jumbo Oats (51.6%), Natural Peanut Butter (22%), Protein Blend (15.2%), Dry Fruits and Nuts (6.0%), Cocoa Powder (5.0%), Monk Fruit Powder, Stevia Powder, Rosemary Extract. Nutrition per 100g Energy 451 kcal, Protein 25 g, Carbohydrates 56 g, Total Sugar 6.3 g, Added Sugar 0 g, Dietary Fibre 11 g, Total Fat 16.5 g, Saturated Fat 3.8 g, Trans Fat 0 g, Sodium 42.5 mg. Serving size 40 g.',
  }];
  const estimate = {
    food_type: 'packet',
    food_name: 'Alpino High Protein Super Oats Chocolate',
    brand: 'Alpino',
    product_variant: 'Chocolate',
    claims: ['Zero Added Sugar', 'High Protein'],
    needs_pack_weight: true,
    serving_description: '1 pack',
    estimated_calories: 200, protein_g: 25, carbs_g: 20, fat_g: 3,
    confidence: 'medium',
  };
  const evidenced = packetCandidateWithSourceEvidence(raw, items, estimate);
  assert.ok(evidenced);
  const candidate = cleanPacketSearchCandidate(evidenced, [{ title: 'zeptonow.com', uri: raw.source_url }], 'web_search');
  assert.ok(candidate);
  assert.equal(candidate.pack_weight_g, undefined);
  const merged = mergePacketSearchEstimate(estimate, candidate);
  assert.ok(merged);
  assert.equal(merged.needs_pack_weight, undefined);
  assert.equal(merged.pack_weight_grams, undefined);
  assert.deepEqual(merged.pack_sizes_g, [400, 1000, 2500]);
  assert.equal(merged.serving_grams, 40);
  assert.equal(merged.estimated_calories, 180);
  assert.equal(merged.protein_g, 10);
  assert.equal(merged.fiber_g, 4.4);
  assert.equal(merged.sugar_g, 2.5);
  assert.equal(merged.sodium_mg, 17);
  assert.equal(merged.saturated_fat_g, 1.5);
  assert.equal(merged.trans_fat_g, 0);
  assert.equal(merged.added_sugar_g, 0);
  assert.match(merged.ingredients_text, /Rolled Jumbo Oats/);
});

test('zero sugar cola variant keeps exact zero and printed zero rejects sugary cola', async () => {
  const { isZeroSugarDrinkIdentity, packetIdentityMatches, packetSearchQuery } = await import('./packet-search.mjs');
  assert.equal(isZeroSugarDrinkIdentity('Pepsi Black Extra Fizz'), true);
  assert.equal(isZeroSugarDrinkIdentity('Pepsi Extra Fizz Zero Sugar'), true);
  assert.equal(isZeroSugarDrinkIdentity('Pepsi Extra Fizz'), false);
  const zero = cleanPacketSearchCandidate({
    exact_match: true, brand: 'Pepsi', product_name: 'Pepsi Extra Fizz',
    variant: 'Zero Sugar', price_inr: 20, claims: ['Zero Sugar'],
    pack_weight_g: 400, serving_size_g: 200, candidate_weights_g: [400],
    nutrition_per_100g: { calories_kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, sugar_g: 0, added_sugar_g: 0 },
    nutrition_per_pack: { calories_kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, sugar_g: 0, sodium_mg: 6 },
    source_name: 'Zepto', source_url: 'https://www.zeptonow.com/pn/pepsi-extra-fizz',
    confidence: 'high',
  });
  assert.ok(zero);
  assert.equal(zero.nutrition_per_pack.calories_kcal, 0);
  const sugary = cleanPacketSearchCandidate({
    exact_match: true, brand: 'Pepsi', product_name: 'Pepsi Extra Fizz',
    variant: 'Extra Fizz', price_inr: 20, claims: [],
    pack_weight_g: 400, serving_size_g: 200, candidate_weights_g: [400],
    nutrition_per_100g: { calories_kcal: 44, protein_g: 0, carbs_g: 11, fat_g: 0 },
    nutrition_per_pack: { calories_kcal: 176, protein_g: 0, carbs_g: 44, fat_g: 0 },
    source_name: 'Zepto', source_url: 'https://www.zeptonow.com/pn/pepsi-extra-fizz',
    confidence: 'high',
  });
  const estimate = {
    brand: 'Pepsi', food_name: 'Pepsi Extra Fizz', product_variant: 'Extra Fizz',
    price_inr: 20, printed_per_serve_calories: 0, label_serving_grams: 200,
  };
  assert.equal(packetIdentityMatches(estimate, sugary), false);
  assert.match(packetSearchQuery(estimate), /0 kcal per 200 g serve/);
});
