import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  cleanPacketSearchCandidate, mergeMixedPacketComponentEstimate,
  mergePacketSearchEstimate, openFoodFactsCandidate, packetCacheIdentityText,
  packetCandidateWithSourceEvidence, packetIdentityMatches, packetSearchSnippet,
  parsePacketNumericValue,
} from './packet-search.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');

const rawCandidate = (overrides = {}) => ({
  exact_match: true, brand: 'Kurkure', product_name: 'Masala Munch',
  variant: 'Masala Munch', price_inr: 20, claims: [],
  pack_weight_g: 56.2, serving_size_g: 28.1, candidate_weights_g: [56.2],
  nutrition_per_100g: {
    calories_kcal: 519, protein_g: 6.7, carbs_g: 59.3, fat_g: 28.5,
    fiber_g: 3.6, sugar_g: 3.4, sodium_mg: 800,
  },
  nutrition_per_pack: {
    calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
    fiber_g: 2, sugar_g: 1.9, sodium_mg: 450,
  },
  source_url: 'https://www.blinkit.com/prn/x/prid/1', confidence: 'high',
  ...overrides,
});
const candidate = (overrides = {}) => cleanPacketSearchCandidate(rawCandidate(overrides));
const estimate = {
  brand: 'Kurkure', food_name: 'Kurkure Masala Munch',
  product_variant: 'Masala Munch', price_inr: 20, claims: [],
};
const per100 = 'energy 519 kcal protein 6.7 g carbohydrate 59.3 g fat 28.5 g fiber 3.6 g';
const item = (snippet, link = 'https://www.blinkit.com/prn/x/prid/1') => ({
  title: 'Kurkure Masala Munch', snippet, link,
});

test('round43 descriptor flavour sentence and nutrition heading reset', () => {
  const descriptor = `Tangy tomato flavour in every bite. Net weight 56.2 g MRP Rs 20. Nutrition per 100 g: ${per100}`;
  assert.ok(packetCandidateWithSourceEvidence(rawCandidate(), [item(descriptor)], estimate));
  const heading = `Vanilla flavour: Net weight 56.2 g MRP Rs 20. Nutrition per 100 g: ${per100}`;
  assert.equal(packetCandidateWithSourceEvidence(rawCandidate(), [item(heading)], estimate), null);
  const otherSection = `Vanilla nutrition per 100 g: ${per100}. Net weight 56.2 g MRP Rs 20`;
  assert.equal(packetCandidateWithSourceEvidence(rawCandidate(), [item(otherSection)], estimate), null);
});

test('round43 ambiguous rejected extraction writes no negative cache', () => {
  assert.match(serverSource, /ambiguous_extraction/);
  assert.match(serverSource, /candidate_weights_g\.length > 1/);
  assert.match(serverSource, /providerError: failed \|\| ambiguous/);
  assert.match(serverSource, /else if \(!providerError\) cachePacketCandidate\(searchEstimate, null, 'none'\)/);
});

test('round43 snippet reserves identity opening', () => {
  const filler = ' plain filler sentence about sharing snacks at home with family and friends today'.repeat(25);
  const table = ' Nutrition per 100 g energy 519 kcal protein 6.7 g carbohydrate 59.3 g fat 28.5 g fiber 3.6 g sugar 3.4 g sodium 800 mg saturated fat 6.2 g trans fat 0.4 g added sugar 1.8 g serving size 28.1 g net weight 56.2 g MRP price Rs 20.';
  const snippet = packetSearchSnippet(
    `Kurkure Masala Munch exact identity opening${filler}${table}${filler}${table}${filler}${table}${filler}${table}`,
  );
  assert.ok(snippet.includes('Kurkure Masala Munch exact identity opening'));
  assert.ok(snippet.includes('Nutrition per 100 g'));
  assert.ok(snippet.length <= 2500);
});

test('round43 Hindi flavour synonyms hing jeera methi paan', () => {
  const pairs = [
    ['Hing', 'Asafoetida'], ['Jeera', 'Cumin'], ['Methi', 'Fenugreek'],
    ['Paan', 'Pan'], ['Paan', 'Betel'],
    ['हींग', 'Asafoetida'], ['जीरा', 'Cumin'],
    ['मेथी', 'Fenugreek'], ['पान', 'Pan'],
  ];
  for (const [hindi, english] of pairs) {
    const acme = cleanPacketSearchCandidate({
      exact_match: true, brand: 'Acme', product_name: `Chips ${english}`,
      variant: english, claims: [], pack_weight_g: 50, candidate_weights_g: [50],
      nutrition_per_100g: { calories_kcal: 500, protein_g: 5, carbs_g: 60, fat_g: 25 },
      source_url: 'https://www.blinkit.com/prn/x/prid/1', confidence: 'high',
    });
    assert.equal(packetIdentityMatches({
      brand: 'Acme', food_name: `Acme Chips ${hindi}`,
      product_variant: hindi, claims: [],
    }, acme), true, hindi);
    assert.equal(packetIdentityMatches({
      brand: 'Acme', food_name: 'Acme Chips', product_variant: 'Classic', claims: [],
    }, acme), false, english);
  }
});

test('round43 optional fill from second proven source', () => {
  const core = item(`Net weight 56.2 g MRP Rs 20. Nutrition per 100 g: ${per100}`);
  const second = item(
    'Net weight 56.2 g MRP Rs 20. Nutrition per 100 g: sodium 800 mg. Nutrition per pack: sodium 450 mg',
    'https://www.bigbasket.com/pd/1',
  );
  const filled = packetCandidateWithSourceEvidence(rawCandidate(), [core, second], estimate);
  assert.equal(filled.nutrition_per_100g.sodium_mg, 800);
  assert.equal(filled.nutrition_per_pack.sodium_mg, 450);
  const unproven = packetCandidateWithSourceEvidence(rawCandidate(), [core], estimate);
  assert.equal(unproven.nutrition_per_100g.sodium_mg, undefined);
  assert.equal(unproven.nutrition_per_pack.sodium_mg, undefined);
});

test('round43 mixed printed serving wins', () => {
  const mixed = {
    food_type: 'mixed', food_name: 'Kurkure Masala Munch and dal',
    brand: 'Kurkure', product_variant: 'Masala Munch', price_inr: 20, claims: [],
    needs_pack_weight: true, serving_description: 'mixed meal',
    label_serving_grams: 28, estimated_calories: 492, protein_g: 13.8,
    carbs_g: 63.3, fat_g: 21, confidence: 'medium',
    ingredients: [
      {
        name: 'Kurkure Masala Munch', quantity: '1 pack', source: 'printed label',
        estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
        fiber_g: 2, sugar_g: 1.9,
      },
      {
        name: 'Dal', quantity: '1 bowl', source: 'AI estimate',
        estimated_calories: 200, protein_g: 10, carbs_g: 30, fat_g: 5,
        fiber_g: 5, sugar_g: 2,
      },
    ],
  };
  const merged = mergeMixedPacketComponentEstimate(
    mixed, candidate({ serving_size_g: 30 }), 'photo',
  );
  assert.equal(merged.label_serving_grams, 28);
  const filled = mergeMixedPacketComponentEstimate(
    { ...mixed, label_serving_grams: undefined },
    candidate({ serving_size_g: 30 }), 'photo',
  );
  assert.equal(filled.label_serving_grams, 30);
});

test('round43 OFF serving nutriments scale only when proven', () => {
  const off = (overrides = {}) => openFoodFactsCandidate({
    code: '12345678', product_name: 'Masala Munch', brands: 'Kurkure',
    quantity: '56.2 g', serving_size: '28.1 g',
    nutriments: {
      'energy-kcal_serving': 146, proteins_serving: 1.9,
      carbohydrates_serving: 16.7, fat_serving: 8,
      fiber_serving: 1, sodium_serving: 0.225,
    },
    ...overrides,
  });
  const scaled = off();
  assert.ok(Math.abs(scaled.nutrition_per_100g.calories_kcal - 519.6) < 0.2);
  assert.ok(Math.abs(scaled.nutrition_per_100g.protein_g - 6.76) < 0.02);
  assert.ok(Math.abs(scaled.nutrition_per_100g.sodium_mg - 800.7) < 1);
  assert.equal(off({ serving_size: undefined }), null);
  assert.equal(off({ serving_size: '80 g' }), null);
  const direct = off({
    nutriments: {
      'energy-kcal_100g': 519, proteins_100g: 6.7,
      carbohydrates_100g: 59.3, fat_100g: 28.5,
      proteins_serving: 9,
    },
  });
  assert.equal(direct.nutrition_per_100g.protein_g, 6.7);
});

test('round43 cache joined logo canonical', () => {
  for (const [joined, spaced] of [
    ['CocaCola', 'Coca Cola'], ['ThumsUp', 'Thums Up'],
    ['TooYumm', 'Too Yumm'], ['MasalaMunch', 'Masala Munch'],
    ['7Up', '7 Up'], ['BenJerry', 'Ben and Jerry'],
  ]) {
    assert.equal(packetCacheIdentityText(joined), packetCacheIdentityText(spaced), joined);
  }
  assert.match(serverSource, /packetCacheIdentityText\(estimate\.brand\)/);
  assert.match(serverSource, /exact-pack-v7/);
});

test('round43 paise price keeps two decimals', () => {
  assert.equal(parsePacketNumericValue('2050 paise', 100000, 'rupee'), 20.5);
  assert.equal(parsePacketNumericValue('1999 paise', 100000, 'rupee'), 19.99);
  assert.equal(candidate({ price_inr: '1999 paise' }).price_inr, 19.99);
  assert.equal(candidate({ price_inr: 19.999 }).price_inr, 20);
  assert.match(serverSource, /optionalNumber\('price_inr', 100000, round2\)/);
  const paiseItem = item(`Net weight 56.2 g MRP 2050 paise. Nutrition per 100 g: ${per100}`);
  assert.ok(packetCandidateWithSourceEvidence(
    rawCandidate({ price_inr: 20.5 }), [paiseItem], { ...estimate, price_inr: 20.5 },
  ));
});

test('round43 long name truncation flavour rejects', () => {
  const longFlavour = `Masala Munch ${'Extra Long Product Name '.repeat(10)}Tomato`;
  assert.equal(candidate({ product_name: longFlavour }), null);
  const longPlain = `Masala Munch ${'Extra Long Product Name '.repeat(10)}`;
  const cleaned = candidate({ product_name: longPlain });
  assert.ok(cleaned.product_name.length <= 200);
  assert.ok(longPlain.startsWith(cleaned.product_name));
});

test('round43 Luna Exa OFF once printed wins unknown stays', () => {
  assert.equal((serverSource.match(/await exaPacketSearch\(/g) || []).length, 1);
  assert.ok(serverSource.indexOf('await exaPacketSearch(searchEstimate, kind)')
    < serverSource.indexOf('await openFoodFactsPacketSearch(searchEstimate)'));
  const printed = {
    food_type: 'back_label', brand: 'Kurkure', food_name: 'Kurkure Masala Munch',
    product_variant: 'Masala Munch', price_inr: 20, claims: [],
    needs_pack_weight: true, pack_weight_grams: 56.2, label_serving_grams: 28.1,
    serving_grams: 56.2, serving_description: '1 pack',
    estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
    fiber_g: 2.4, sodium_mg: 450, confidence: 'high',
    source_badges: ['back_label'],
  };
  const merged = mergePacketSearchEstimate(printed, candidate(), 'packet');
  assert.equal(merged.fiber_g, 2.4);
  assert.equal(merged.sugar_g, 1.9);
  const unknown = mergePacketSearchEstimate(
    printed,
    candidate({
      nutrition_per_100g: {
        calories_kcal: 519, protein_g: 6.7, carbs_g: 59.3, fat_g: 28.5, fiber_g: 3.6,
      },
      nutrition_per_pack: {
        calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16, fiber_g: 2,
      },
    }),
    'packet',
  );
  assert.equal(unknown.sugar_g, undefined);
  assert.ok(unknown.source_badges.includes('unknown'));
});
