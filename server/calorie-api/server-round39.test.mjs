import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  canonicalPacketClaim, cleanPacketSearchCandidate, mergeMixedPacketComponentEstimate,
  mergePacketSearchEstimate, openFoodFactsCandidate, packetCandidateWithSourceEvidence,
  packetIdentityMatches, parsePacketNumericValue,
} from './packet-search.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');

const r39Candidate = (overrides = {}) => cleanPacketSearchCandidate({
  exact_match: true, brand: 'Kurkure', product_name: 'Masala Munch',
  variant: 'Masala Munch', price_inr: 20, claims: [],
  pack_weight_g: 56.2, serving_size_g: 28.1, candidate_weights_g: [56.2],
  nutrition_per_100g: { calories_kcal: 519, protein_g: 6.7, carbs_g: 59.3, fat_g: 28.5, fiber_g: 3.6, sugar_g: 3.4, sodium_mg: 800 },
  nutrition_per_pack: { calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16, fiber_g: 2, sugar_g: 1.9, sodium_mg: 450 },
  source_url: 'https://www.blinkit.com/prn/x/prid/1', confidence: 'high',
  ...overrides,
});
const r39Estimate = { brand: 'Kurkure', food_name: 'Kurkure Masala Munch', product_variant: 'Masala Munch', price_inr: 20, claims: [] };
const r39Item = (snippet, title = 'Kurkure Masala Munch MRP Rs 20') => ({
  title, snippet, link: 'https://www.blinkit.com/prn/x/prid/1',
});
const r39Per100 = 'energy 519 kcal protein 6.7 g carbohydrate 59.3 g fat 28.5 g';
const r39PerPack = 'energy 292 kcal protein 3.8 g carbohydrate 33.3 g fat 16 g';
const r39PerServe = 'energy 146 kcal protein 1.9 g carbohydrate 16.7 g fat 8 g';
const r39Proves = snippet => Boolean(
  packetCandidateWithSourceEvidence(r39Candidate(), [r39Item(snippet)], r39Estimate),
);
const r39Mixed = quantity => ({
  food_type: 'mixed', brand: 'Kurkure', food_name: 'Kurkure Masala Munch with dal',
  product_variant: 'Masala Munch', price_inr: 20, claims: [],
  estimated_calories: 442, protein_g: 8.8, carbs_g: 53.3, fat_g: 16.5,
  confidence: 'medium',
  ingredients: [
    { name: 'Kurkure Masala Munch', quantity, source: 'AI estimate', estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16 },
    { name: 'Dal', quantity: '1 bowl', source: 'AI estimate', estimated_calories: 150, protein_g: 5, carbs_g: 20, fat_g: 0.5 },
  ],
});
const r39Off = (overrides = {}) => openFoodFactsCandidate({
  code: '12345678', product_name: 'Masala Munch', brands: 'Kurkure', quantity: '56.2 g',
  nutriments: { 'energy-kcal_100g': 519, proteins_100g: 6.7, carbohydrates_100g: 59.3, fat_100g: 28.5 },
  ...overrides,
});

test('round39 packet range bound amount mixed voice typed ambiguous unknown', () => {
  for (const quantity of [
    '50-60 g', '50 to 60 g', 'between 30 and 40 g', 'at least 30 g', 'up to 30 g',
    'more than 30 g', '30 g or more', '1-2 packs', 'at least 1 pack', 'lagbhag 30 gram',
    '30 gram tak', 'kam se kam 30 gram', 'zyada se zyada 30 gram', '30 se 40 gram',
    '30 gram se zyada', 'ek se do pack', '1 pack se zyada', '30 gram ke aas paas',
    'not 30 g', '30 gram nahi',
  ]) {
    assert.equal(mergeMixedPacketComponentEstimate(r39Mixed(quantity), r39Candidate(), 'voice'), null, quantity);
    assert.equal(mergeMixedPacketComponentEstimate(r39Mixed(quantity), r39Candidate(), 'photo'), null, quantity);
  }
  assert.equal(
    mergeMixedPacketComponentEstimate(r39Mixed('30 g'), r39Candidate(), 'voice')
      .ingredients[0].estimated_calories,
    156,
  );
  assert.equal(
    mergeMixedPacketComponentEstimate(r39Mixed('aadha pack'), r39Candidate(), 'voice')
      .ingredients[0].estimated_calories,
    146,
  );
});

test('round39 packet extra candidate flavour blocks generic can complete', () => {
  assert.equal(packetIdentityMatches(
    { brand: 'Kurkure', food_name: 'Kurkure Masala', claims: [] },
    r39Candidate({ product_name: 'Masala Tomato', variant: 'Masala Tomato' }),
  ), false);
  assert.equal(packetIdentityMatches(
    { brand: 'Kurkure', food_name: 'Kurkure Masala Munch', claims: [] },
    r39Candidate({ product_name: 'Masala Munch Tomato', variant: undefined }),
  ), false);
  assert.equal(packetIdentityMatches(
    { brand: 'Kurkure', food_name: 'Kurkure Masala', claims: [] },
    r39Candidate({ product_name: 'Masala', variant: 'Tomato' }),
  ), false);
  assert.equal(packetIdentityMatches(
    { brand: 'Kurkure', food_name: 'Kurkure', claims: [] },
    r39Candidate(),
  ), true);
  assert.equal(packetIdentityMatches(r39Estimate, r39Candidate()), true);
});

test('round39 packet numeric string range approx negated unknown plain unit accepted', () => {
  assert.equal(parsePacketNumericValue('56.2 g', 5000, 'gram'), 56.2);
  assert.equal(parsePacketNumericValue('0.0562 kilograms', 5000, 'gram'), 56.2);
  assert.equal(parsePacketNumericValue('Rs 20', 100000, 'rupee'), 20);
  assert.equal(parsePacketNumericValue('519 kcal', 2000, 'kcal'), 519);
  assert.equal(parsePacketNumericValue('800 mg', 40000, 'mg'), 800);
  for (const value of [
    '50-60 g', 'approx 56.2 g', '56.2 g approx', '~56.2', '-56.2', 'not 56.2 g',
    'at least 56.2 g', '56.2 g or more', '<56.2', '56.2 g protein',
  ]) assert.ok(Number.isNaN(parsePacketNumericValue(value, 5000, 'gram')), value);
  const plain = r39Candidate({
    pack_weight_g: '56.2 g', candidate_weights_g: ['56.2 g'], price_inr: 'Rs 20',
    serving_size_g: '28.1 grams', nutrition_per_pack: undefined,
    nutrition_per_100g: {
      calories_kcal: '519 kcal', protein_g: '6.7 g', carbs_g: '59.3 g',
      fat_g: '28.5 g', sodium_mg: '800 mg',
    },
  });
  assert.equal(plain.pack_weight_g, 56.2);
  assert.equal(plain.price_inr, 20);
  assert.equal(plain.nutrition_per_100g.sodium_mg, 800);
  assert.equal(r39Candidate({ pack_weight_g: '50-60 g', candidate_weights_g: ['50-60 g'] }), null);
  assert.equal(r39Candidate({ price_inr: 'approx Rs 20' }).price_inr, undefined);
  assert.match(serverSource, /parsePacketNumericValue\(raw, max, unitForField\(field\)\)/);
  assert.match(serverSource, /parsePacketNumericValue\(value, max, 'gram'\)/);
  assert.match(serverSource, /parsePacketNumericValue\(raw, max, unitForIdentityField\(field\)\)/);
});

test('round39 packet compound basis heading one basis real two column two values', () => {
  assert.equal(r39Proves(`Net weight 56.2 g. Nutrition per 100 g per pack: ${r39Per100}`), true);
  assert.equal(r39Proves(`Net weight 56.2 g. Nutrition per pack per 100 g: ${r39PerPack}`), true);
  assert.equal(r39Proves(`Net weight 56.2 g. Nutrition per serving per pack: ${r39PerPack}`), true);
  assert.equal(r39Proves(`Net weight 56.2 g. Nutrition per 100 g serving: ${r39Per100}`), true);
  assert.equal(r39Proves(
    'Net weight 56.2 g. Nutrient Per 100 g Per pack Energy 519 292 Protein 6.7 3.8 '
    + 'Carbohydrate 59.3 33.3 Fat 28.5 16',
  ), true);
  assert.equal(r39Proves(
    'Net weight 56.2 g. Nutrient Per 100 g Per pack Energy 292 519 Protein 3.8 6.7 '
    + 'Carbohydrate 33.3 59.3 Fat 16 28.5',
  ), false);
  assert.equal(r39Proves(`Net weight 56.2 g. Approx nutrition per 100 g per pack: ${r39Per100}`), false);
  assert.equal(r39Proves(`Net weight 56.2 g. Nutrition per 200 g pack per 100 g: ${r39Per100}`), false);
});

test('round39 packet unit conversion kilograms fluid ounces centilitres OFF serving Exa evidence', () => {
  for (const quantity of ['0.0562 kilograms', '0.0562 kilogram', '1.9 fluid ounces', '5.62 centilitres', '5.62 centiliters']) {
    assert.ok(Math.abs(r39Off({ quantity }).pack_weight_g - 56.2) < 0.6, quantity);
  }
  for (const servingSize of ['0.95 fluid ounces', '2.81 centilitres', '0.0281 kilograms']) {
    assert.ok(Math.abs(r39Off({ serving_size: servingSize }).serving_size_g - 28.1) < 0.6, servingSize);
  }
  assert.ok(Math.abs(r39Off({ serving_quantity: 0.95, serving_quantity_unit: 'fluid ounces' }).serving_size_g - 28.1) < 0.6);
  assert.ok(Math.abs(r39Off({ serving_quantity: 2.81, serving_quantity_unit: 'centilitres' }).serving_size_g - 28.1) < 0.6);
  assert.equal(r39Proves(`Net weight 1.9 fluid ounces. Nutrition per 100 g: ${r39Per100}`), true);
  assert.equal(r39Proves(`Net weight 5.62 centilitres. Nutrition per 100 g: ${r39Per100}`), true);
  assert.equal(r39Proves(`Net weight 56.2 g. Serving size 0.95 fluid ounces. Nutrition per serving: ${r39PerServe}`), true);
  assert.equal(r39Proves(`Net weight 56.2 g. Serving size 2.81 centilitres. Nutrition per serving: ${r39PerServe}`), true);
  assert.equal(r39Proves(`Net weight 56.2 g. Nutrition per 10 centilitres: ${r39Per100}`), true);
  assert.equal(r39Proves(`Net weight 56.2 g. Nutrition per 5 centilitres: ${r39Per100}`), false);
  assert.equal(r39Proves(`Net weight 56.2 g. Nutrition per 1 fluid ounce: ${r39Per100}`), false);
});

test('round39 packet transposed nutrition table basis rows nutrient columns guards', () => {
  assert.equal(r39Proves(
    'Net weight 56.2 g. Nutrient Energy Protein Carbohydrate Fat '
    + 'Per 100 g 519 6.7 59.3 28.5 Per pack 292 3.8 33.3 16',
  ), true);
  assert.equal(r39Proves(
    'Net weight 56.2 g. Basis Energy (kcal) Protein (g) Carbohydrate (g) Fat (g) '
    + 'Per pack 292 3.8 33.3 16',
  ), true);
  assert.equal(r39Proves(
    'Net weight 56.2 g. Energy Fat Protein Carbohydrate Per 100 g 519 28.5 6.7 59.3',
  ), true);
  assert.equal(r39Proves(
    'Net weight 56.2 g. Energy Protein Carbohydrate Fat Approx per 100 g 519 6.7 59.3 28.5',
  ), false);
  assert.equal(r39Proves(
    'Net weight 56.2 g. Energy Protein Carbohydrate Fat 200 g pack 519 6.7 59.3 28.5',
  ), false);
  assert.equal(r39Proves(
    'Net weight 56.2 g. Vanilla Energy Protein Carbohydrate Fat Per 100 g 519 6.7 59.3 28.5',
  ), false);
  assert.equal(r39Proves(
    'Net weight 56.2 g. Energy Protein Carbohydrate Fat Per 100 g 292 3.8 33.3 16',
  ), false);
});

test('round39 packet claim equivalents distinct no added sugar', () => {
  const pairs = [
    ['Sugarfree', 'No sugar'], ['Glutenfree', 'No gluten'],
    ['Preservativefree', 'Without preservatives'], ['Eggless', 'No egg'],
    ['Egg free', 'Eggless'], ['No refined oil', 'Refined oil free'],
    ['Without refined oil', 'No refined oil'], ['Low carb', 'Low carbohydrate'],
    ['Multigrain', 'Multi grain'], ['Stone ground', 'Stoneground'],
    ['Stone-ground', 'Stoneground'],
  ];
  for (const [left, right] of pairs) {
    assert.equal(canonicalPacketClaim(left), canonicalPacketClaim(right), `${left} / ${right}`);
  }
  assert.notEqual(canonicalPacketClaim('No added sugar'), canonicalPacketClaim('Sugarfree'));
  assert.notEqual(canonicalPacketClaim('No added sugar'), canonicalPacketClaim('No sugar'));
  assert.notEqual(canonicalPacketClaim('Multigrain'), canonicalPacketClaim('Whole grain'));
  const off = r39Off({
    labels_tags: ['en:eggless', 'en:no-refined-oil', 'en:low-carb', 'en:multigrain', 'en:stone-ground'],
  });
  assert.equal(off.claims.length, 5);
});

test('round39 packet printed wins unknown standing rules', () => {
  const printed = {
    food_type: 'back_label', brand: 'Kurkure', food_name: 'Kurkure Masala Munch',
    product_variant: 'Masala Munch', price_inr: 20, claims: [],
    pack_weight_grams: 56.2, label_serving_grams: 28.1, serving_grams: 56.2,
    estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
    confidence: 'high', source_badges: ['back_label'],
  };
  const merged = mergePacketSearchEstimate(printed, r39Candidate(), 'photo');
  assert.equal(merged.estimated_calories, 292);
  assert.equal(merged.fiber_g, 2);
  assert.match(serverSource, /ambiguousAmountFoods\(text\)\.has\(food\)/);
  assert.equal((serverSource.match(/await exaPacketSearch\(/g) || []).length, 1);
  const exaAt = serverSource.indexOf('await exaPacketSearch(searchEstimate, kind)');
  const offAt = serverSource.indexOf('await openFoodFactsPacketSearch(searchEstimate)');
  assert.ok(exaAt > 0 && offAt > exaAt);
});
