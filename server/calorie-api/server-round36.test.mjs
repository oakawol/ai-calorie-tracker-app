import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  cleanPacketSearchCandidate,
  hasPrintedLabelSource,
  hasPrintedPacketComponent,
  ingredientSourceForFlow,
  mergeMixedPacketComponentEstimate,
  mergePacketSearchEstimate,
  normalizePacketText,
  openFoodFactsCandidate,
  packetCandidateWithSourceEvidence,
  packetIdentityMatches,
  packetSearchQuery,
} from './packet-search.mjs';
import { scannerEstimateOutcome } from './server-round21.mjs';
import { voicePackAmountFromTranscript } from './server-round24.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(path.join(here, 'server.mjs'), 'utf8');

const candidate = (overrides = {}) => cleanPacketSearchCandidate({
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
  },
  nutrition_per_pack: {
    calories_kcal: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
  },
  source_url: 'https://www.blinkit.com/prn/x/prid/1',
  confidence: 'high',
  ...overrides,
});
const estimate = {
  brand: 'Kurkure', food_name: 'Kurkure Masala Munch',
  product_variant: 'Masala Munch', price_inr: 20, claims: [],
};
const item = (snippet, title = 'Kurkure Masala Munch 56.2 g MRP Rs 20') => ({
  title, snippet, link: 'https://www.blinkit.com/prn/x/prid/1',
});
const per100 = 'energy 519 kcal protein 6.7 g carbohydrate 59.3 g fat 28.5 g';
const perPack = 'energy 292 kcal protein 3.8 g carbohydrate 33.3 g fat 16 g';
const perServe = 'energy 146 kcal protein 1.9 g carbohydrate 16.7 g fat 8 g';
const proves = (snippet, title) =>
  Boolean(packetCandidateWithSourceEvidence(candidate(), [item(snippet, title)], estimate));

test('round36 packet no pack weight gates unknown', () => {
  // A packet or back label with no pack weight is unknown
  // even when the model forgot the needs flag.
  assert.equal(scannerEstimateOutcome({
    food_type: 'packet', food_name: 'Kurkure Masala Munch',
    estimated_calories: 292, confidence: 'high',
  }), 'unknown_pack');
  assert.equal(scannerEstimateOutcome({
    food_type: 'back_label', food_name: 'Kurkure Masala Munch',
    estimated_calories: 292, confidence: 'high',
  }), 'unknown_pack');
  assert.equal(scannerEstimateOutcome({
    food_type: 'packet', pack_weight_grams: 56.2,
    estimated_calories: 292, confidence: 'high',
  }), 'exact');
  // The gate and the photo clean both set the flag, strip a
  // searched origin and keep a printed serving only.
  assert.match(serverSource, /function gateUnsearchedPacket\(estimate, kind\) \{\n  \/\/ A packet or label estimate with no pack weight gates to/);
  assert.match(serverSource, /No pack weight, no exact packet/);
  assert.match(serverSource, /estimate = \{ \.\.\.estimate, needs_pack_weight: true \};/);
});

test('round36 negated printed source never proves printed', () => {
  for (const source of [
    'not printed label', 'no printed label', 'not a printed label',
    'printed label not visible', 'without a back label',
    'AI estimate, not back label', 'label not printed',
    'never printed label', 'no label visible',
  ]) {
    assert.equal(hasPrintedLabelSource(source), false, source);
    assert.equal(ingredientSourceForFlow(source, 'photo'), 'AI estimate', source);
  }
  assert.equal(hasPrintedLabelSource('printed label'), true);
  assert.equal(ingredientSourceForFlow('printed label', 'photo'), 'printed label');
  assert.equal(ingredientSourceForFlow('printed label', 'voice'), 'AI estimate');
  const mixed = {
    food_type: 'mixed', brand: 'Kurkure', product_variant: 'Masala Munch',
    food_name: 'Kurkure Masala Munch with dal',
    ingredients: [
      { name: 'Kurkure Masala Munch', source: 'not printed label', quantity: '1 pack', estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16 },
      { name: 'Dal', source: 'AI estimate', quantity: '1 bowl', estimated_calories: 150, protein_g: 5, carbs_g: 20, fat_g: 1 },
    ],
  };
  assert.equal(hasPrintedPacketComponent(mixed, 'photo'), false);
  mixed.ingredients[0].source = 'printed label';
  assert.equal(hasPrintedPacketComponent(mixed, 'photo'), true);
});

const mixedWith = quantity => ({
  food_type: 'mixed', brand: 'Kurkure',
  food_name: 'Kurkure Masala Munch with dal',
  product_variant: 'Masala Munch', price_inr: 20, claims: [],
  needs_pack_weight: true, estimated_calories: 442,
  protein_g: 8.8, carbs_g: 53.3, fat_g: 16.5, confidence: 'medium',
  ingredients: [
    { name: 'Kurkure Masala Munch', quantity, source: 'AI estimate', estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16 },
    { name: 'Dal', quantity: '1 bowl', source: 'AI estimate', estimated_calories: 150, protein_g: 5, carbs_g: 20, fat_g: 0.5, fiber_g: 3, sugar_g: 1 },
  ],
});

test('round36 serving amount typed voice mixed', () => {
  for (const [quantity, calories] of [
    ['1 serving', 146], ['2 servings', 292], ['one serving', 146],
    ['half serving', 73], ['1 serve', 146], ['2 portions', 292],
    ['2 servings of 28.1 g', 292], ['2 servings (56.2 g)', 292],
  ]) {
    const merged = mergeMixedPacketComponentEstimate(mixedWith(quantity), candidate(), 'voice');
    assert.ok(merged, quantity);
    assert.equal(merged.ingredients[0].estimated_calories, calories, quantity);
  }
  // No known serving grams and no stated total stays unknown.
  assert.equal(
    mergeMixedPacketComponentEstimate(mixedWith('2 servings'), candidate({ serving_size_g: undefined }), 'voice'),
    null,
  );
  // Typed and voice words scale by the label serving grams.
  assert.equal(voicePackAmountFromTranscript('ate 2 servings Kurkure', 56.2, 28.1).scale, 1);
  assert.equal(voicePackAmountFromTranscript('ek serving khaya', 56.2, 28.1).grams, 28.1);
  assert.equal(voicePackAmountFromTranscript('half serving khaya', 56.2, 28.1).grams, 14.1);
  assert.equal(voicePackAmountFromTranscript('serving size 28 gram, 2 servings khaye', 56.2, null).grams, 56);
  // No serving grams anywhere is ambiguous, never one pack.
  assert.equal(voicePackAmountFromTranscript('2 servings khaye', 56.2, null).ambiguous, true);
  assert.equal(voicePackAmountFromTranscript('approx 2 servings khaye', 56.2, 28.1).ambiguous, true);
  assert.match(serverSource, /voicePackAmountFromTranscript\(transcript, enriched\.pack_weight_grams, enriched\.label_serving_grams\)/);
});

test('round36 specific token substring boundary', () => {
  // Dal inside Dalia and Sev inside Seven are other products.
  assert.equal(packetIdentityMatches(
    { brand: 'Tata Sampann', food_name: 'Tata Sampann Dal', claims: [] },
    candidate({ brand: 'Tata Sampann', product_name: 'Dalia', variant: undefined, price_inr: undefined }),
  ), false);
  assert.equal(packetIdentityMatches(
    { brand: 'Haldiram', food_name: 'Haldiram Aloo Bhujia Sev', claims: [] },
    candidate({ brand: 'Haldiram', product_name: 'Aloo Bhujia Seven', variant: undefined, price_inr: undefined }),
  ), false);
  // A joined spelling on a whole word boundary still matches.
  assert.equal(packetIdentityMatches(
    { brand: 'Tata Sampann', food_name: 'Tata Sampann Moong Dal', claims: [] },
    candidate({ brand: 'Tata Sampann', product_name: 'MoongDal', variant: undefined, price_inr: undefined }),
  ), true);
  const dalCandidate = candidate({
    brand: 'Tata Sampann', product_name: 'Moong Dal',
    variant: undefined, price_inr: undefined,
  });
  const dalEstimate = { brand: 'Tata Sampann', food_name: 'Tata Sampann Moong Dal', claims: [] };
  assert.equal(Boolean(packetCandidateWithSourceEvidence(dalCandidate, [{
    title: 'Tata Sampann MoongDal 56.2 g',
    snippet: `Nutrition per 100 g: ${per100}`,
    link: 'https://www.blinkit.com/prn/x/prid/1',
  }], dalEstimate)), true);
  assert.equal(Boolean(packetCandidateWithSourceEvidence(dalCandidate, [{
    title: 'Tata Sampann MoongDalia 56.2 g',
    snippet: `Nutrition per 100 g: ${per100}`,
    link: 'https://www.blinkit.com/prn/x/prid/1',
  }], dalEstimate)), false);
});

test('round36 printed per serve core optional basis', () => {
  const printedServe = {
    food_type: 'back_label', brand: 'Kurkure',
    food_name: 'Kurkure Masala Munch', product_variant: 'Masala Munch',
    price_inr: 20, claims: [], pack_weight_grams: 56.2,
    serving_description: '1 serving', estimated_calories: 146,
    protein_g: 1.9, carbs_g: 16.7, fat_g: 8,
    confidence: 'high', source_badges: ['back_label'],
  };
  // No serving grams anywhere: core ratios name the basis,
  // missing optional fills per serve, printed core wins.
  const merged = mergePacketSearchEstimate(
    printedServe, candidate({ serving_size_g: undefined }), 'photo',
  );
  assert.equal(merged.estimated_calories, 146);
  assert.equal(merged.serving_grams, 28.1);
  assert.equal(merged.fiber_g, 1);
  assert.equal(merged.sodium_mg, 225);
  assert.match(merged.serving_description, /1 serving/);
  // Packet flow scales the printed per serve core to the
  // whole pack and fills optional on that same basis.
  const packet = mergePacketSearchEstimate(
    printedServe, candidate({ serving_size_g: undefined }), 'packet',
  );
  assert.equal(packet.estimated_calories, 292);
  assert.equal(packet.fiber_g, 2);
  assert.equal(packet.serving_grams, 56.2);
  // Optional copied from the per 100 g column converts to
  // the per serve core basis, never stands unconverted.
  const mixedBasis = mergePacketSearchEstimate({
    ...printedServe, serving_grams: 28.1, label_serving_grams: 28.1,
    fiber_g: 3.6, sugar_g: 3.4, sodium_mg: 800,
  }, candidate(), 'photo');
  assert.equal(mixedBasis.fiber_g, 1);
  assert.equal(mixedBasis.sugar_g, 1);
  assert.equal(mixedBasis.sodium_mg, 225);
  // A true zero drink fills missing optional at its basis.
  const zero = mergePacketSearchEstimate({
    food_type: 'back_label', brand: 'Coke', food_name: 'Coke Zero',
    claims: [], pack_weight_grams: 330, serving_grams: 330,
    estimated_calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0,
    confidence: 'high', source_badges: ['back_label'],
  }, cleanPacketSearchCandidate({
    exact_match: true, brand: 'Coke', product_name: 'Zero', claims: [],
    pack_weight_g: 330, serving_size_g: 330, candidate_weights_g: [330],
    nutrition_per_100g: { calories_kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, sugar_g: 0, sodium_mg: 10 },
    nutrition_per_pack: { calories_kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, sugar_g: 0, sodium_mg: 33 },
    source_url: 'https://www.blinkit.com/prn/x/prid/1', confidence: 'high',
  }), 'photo');
  assert.equal(zero.sodium_mg, 33);
  assert.equal(zero.sugar_g, 0);
});

test('round36 serving size forms evidence', () => {
  for (const snippet of [
    `Serving size: 1 pack (56.2 g). Per serving: ${perPack}`,
    `Serving size: 2 pieces (56.2 g). Per serving: ${perPack}`,
    `Each serving is 56.2 g. Per serving: ${perPack}`,
    `A serving is 56.2 g. Per serving: ${perPack}`,
    `Serving weight: 56.2 g. Per serving: ${perPack}`,
    // Per serve values with printed serving grams prove the
    // per 100 g and per pack values by exact scaling.
    `Serving size: 28.1 g. Per serving: ${perServe}`,
    `Servings per container: 2. Serving size: 28.1 g. Per serving: ${perServe}`,
    `Serving size: 1 oz. Per serving: energy 147 kcal protein 1.9 g carbohydrate 16.8 g fat 8.1 g`,
  ]) {
    assert.equal(proves(snippet), true, snippet);
  }
  // Approx and negated serving sizes prove nothing, and per
  // serve values with no printed serving grams stay unproven.
  assert.equal(proves(`Serving size: about 56.2 g. Per serving: ${perPack}`), false);
  assert.equal(proves(`Per serving: ${perServe}`), false);
  // The printed serving size fills a missing serving field.
  const supported = packetCandidateWithSourceEvidence(
    candidate({ serving_size_g: undefined }),
    [item(`Serving size: 28.1 g. Per serving: ${perServe}`)],
    estimate,
  );
  assert.equal(supported.serving_size_g, 28.1);
});

const offProduct = (overrides = {}) => ({
  code: '12345678', product_name: 'Masala Munch', brands: 'Kurkure',
  quantity: '56.2 g',
  nutriments: {
    'energy-kcal_100g': 519, proteins_100g: 6.7,
    carbohydrates_100g: 59.3, fat_100g: 28.5,
  },
  ...overrides,
});

test('round36 kJ kcal OFF energy', () => {
  const kjOnly = openFoodFactsCandidate(offProduct({
    nutriments: {
      'energy-kj_100g': 2172, proteins_100g: 6.7,
      carbohydrates_100g: 59.3, fat_100g: 28.5,
    },
  }));
  assert.ok(Math.abs(kjOnly.nutrition_per_100g.calories_kcal - 519) < 1);
  const energyKj = openFoodFactsCandidate(offProduct({
    nutriments: {
      energy_100g: '2172', proteins_100g: 6.7,
      carbohydrates_100g: 59.3, fat_100g: 28.5,
    },
  }));
  assert.ok(Math.abs(energyKj.nutrition_per_100g.calories_kcal - 519) < 1);
  const energyKcal = openFoodFactsCandidate(offProduct({
    nutriments: {
      energy_100g: 519, energy_unit: 'kcal', proteins_100g: 6.7,
      carbohydrates_100g: 59.3, fat_100g: 28.5,
    },
  }));
  assert.equal(energyKcal.nutrition_per_100g.calories_kcal, 519);
  // A kcal and kJ value that disagree stay unknown, so the
  // row cannot stand as an exact candidate.
  assert.equal(openFoodFactsCandidate(offProduct({
    nutriments: {
      'energy-kcal_100g': 519, 'energy-kj_100g': 1000,
      proteins_100g: 6.7, carbohydrates_100g: 59.3, fat_100g: 28.5,
    },
  })), null);
  // Printed kJ in a source proves the kcal value.
  assert.equal(proves(
    'Nutrition per 100 g: energy 2172 kJ protein 6.7 g carbohydrate 59.3 g fat 28.5 g',
  ), true);
  assert.equal(proves(
    'Nutrition per 100 g: energy about 2172 kJ protein 6.7 g carbohydrate 59.3 g fat 28.5 g',
  ), false);
});

test('round36 basis after values', () => {
  for (const snippet of [
    `${per100} per 100 g`,
    `${per100} (per 100 g)`,
    `${per100}. Values per 100 g.`,
    `${per100}. All values are per 100 g.`,
    `${per100}. Per 100 g basis.`,
    `${perPack} per pack`,
    `${perPack} for the whole pack`,
    `${perServe} per serving. Serving size 28.1 g.`,
    `${perServe} in each serving. Serving size 28.1 g.`,
  ]) {
    assert.equal(proves(snippet), true, snippet);
  }
  // A serving basis after per 100 g values never proves them,
  // and a negated basis names no basis at all.
  assert.equal(proves(`${per100} per serving`), false);
  assert.equal(proves(`Nutrition not per 100 g: ${per100}`), false);
  assert.equal(proves(`${perPack} for the whole pack. Per serving: ${perServe}. Serving size 28.1 g.`), true);
});

test('round36 short logo s collision', () => {
  assert.equal(normalizePacketText('MMS Peanut'), 'mm peanut');
  assert.equal(normalizePacketText("M&M's Peanut"), 'mm peanut');
  assert.equal(normalizePacketText('7ups'), '7 up');
  assert.equal(normalizePacketText('Lays'), normalizePacketText("Lay's"));
  assert.equal(packetIdentityMatches(
    { brand: 'MMS', food_name: 'MMS Peanut', claims: [] },
    candidate({ brand: 'MM', product_name: 'Peanut', variant: undefined, price_inr: undefined }),
  ), true);
  assert.equal(packetIdentityMatches(
    { brand: '7ups', food_name: '7ups Lemon', claims: [] },
    candidate({ brand: '7 Up', product_name: 'Lemon', variant: undefined, price_inr: undefined }),
  ), true);
  // A general three letter s fold collides ABS with AB.
  // Only the known short logo forms fold, so ABS stays ABS
  // in both directions while M&M and Lays forms still match.
  assert.equal(normalizePacketText('ABS'), 'abs');
  assert.equal(normalizePacketText('AB'), 'ab');
  for (const [left, right] of [['ABS', 'AB'], ['AB', 'ABS']]) {
    assert.equal(packetIdentityMatches(
      { brand: left, food_name: `${left} Chips`, claims: [] },
      candidate({ brand: right, product_name: 'Chips', variant: undefined, price_inr: undefined }),
    ), false, `${left} vs ${right}`);
  }
  assert.equal(packetIdentityMatches(
    { brand: 'ABS', food_name: 'ABS Chips', claims: [] },
    candidate({ brand: 'ABS', product_name: 'Chips', variant: undefined, price_inr: undefined }),
  ), true);
  for (const form of ['MMS', "M&M's", 'M&Ms', 'M & M', 'MMs']) {
    assert.equal(normalizePacketText(`${form} Peanut`), 'mm peanut', form);
    assert.equal(packetIdentityMatches(
      { brand: form, food_name: `${form} Peanut`, claims: [] },
      candidate({ brand: 'MM', product_name: 'Peanut', variant: undefined, price_inr: undefined }),
    ), true, form);
  }
  assert.equal(packetIdentityMatches(
    { brand: 'Lays', food_name: 'Lays Chips', claims: [] },
    candidate({ brand: 'Lay', product_name: 'Chips', variant: undefined, price_inr: undefined }),
  ), true);
  // Source evidence keeps the same boundary: an ABS listing
  // never proves an AB candidate, an MMS or Lays listing
  // proves its own logo.
  const evidenceFor = (brand, product, title) => Boolean(packetCandidateWithSourceEvidence(
    candidate({ brand, product_name: product, variant: product }),
    [item(`Nutrition per 100 g: ${per100}`, title)],
    { brand, food_name: `${brand} ${product}`, product_variant: product, price_inr: 20, claims: [] },
  ));
  assert.equal(evidenceFor('AB', 'Chips', 'ABS Chips 56.2 g Rs 20'), false);
  assert.equal(evidenceFor('ABS', 'Chips', 'AB Chips 56.2 g Rs 20'), false);
  assert.equal(evidenceFor('MM', 'Peanut', 'MMS Peanut 56.2 g Rs 20'), true);
  assert.equal(evidenceFor('Lay', 'Chips', 'Lays Chips 56.2 g Rs 20'), true);
});

test('round36 also available multipack single pack statement', () => {
  // Also available in a pack of 6 is another SKU option, not
  // a per pack nutrition basis. The single pack stated
  // beside it proves itself on its weight, price and values.
  for (const mention of [
    'Also available in a pack of 6.',
    'Also available as a combo pack.',
    'Also available in a promo pack.',
    'Also available in a bottle.',
  ]) {
    assert.equal(proves(
      `${mention} Single pack 56.2 g, Rs 20. ${per100}`,
      'Kurkure Masala Munch',
    ), true, mention);
  }
  // A multipack, combo or promo listing itself still
  // rejects, in the title or in the weight and price clause.
  for (const [snippet, title] of [
    [`56.2 g each. Rs 20 each. ${per100}`, 'Kurkure Masala Munch Pack of 6'],
    [`Rs 20. ${per100}`, 'Kurkure Masala Munch 6 packs of 56.2 g'],
    [`Single pack 56.2 g, Rs 20. ${per100}`, 'Kurkure Masala Munch Combo Pack'],
    [`Single pack 56.2 g, Rs 20. ${per100}`, 'Kurkure Masala Munch Promo Pack'],
    [`Combo pack. Rs 20 per piece. ${per100}`, 'Kurkure Masala Munch 56.2 g'],
    [`Promo pack 56.2 g Rs 20. ${per100}`, 'Kurkure Masala Munch'],
    [`Pack of 6. 56.2 g each. Rs 20 each. ${per100}`, 'Kurkure Masala Munch'],
  ]) {
    assert.equal(proves(snippet, title), false, title);
  }
  // In a pack heading values is still a pack basis, so per
  // 100 g values under it prove no per 100 g candidate.
  assert.equal(proves(`In a pack: ${per100}`), false);
  assert.equal(proves(`In a pack: ${perPack}`), true);
});

test('round36 OFF brand list ounce pound', () => {
  assert.equal(openFoodFactsCandidate(offProduct({ brands: 'Kurkure; PepsiCo' })).brand, 'Kurkure');
  assert.equal(openFoodFactsCandidate(offProduct({ brands: ['Kurkure, PepsiCo'] })).brand, 'Kurkure');
  assert.equal(openFoodFactsCandidate(offProduct({ brands: '', brands_tags: ['en:kurkure', 'en:pepsico'] })).brand, 'kurkure');
  assert.equal(openFoodFactsCandidate(offProduct({ quantity: '2 oz' })).pack_weight_g, 56.7);
  assert.equal(openFoodFactsCandidate(offProduct({ quantity: '2 ounces' })).pack_weight_g, 56.7);
  assert.equal(openFoodFactsCandidate(offProduct({ quantity: '1 lb' })).pack_weight_g, 453.6);
  assert.equal(openFoodFactsCandidate(offProduct({ quantity: '1 pound' })).pack_weight_g, 453.6);
  assert.equal(openFoodFactsCandidate(offProduct({ quantity: '1 lb 2 oz' })).pack_weight_g, 510.3);
  assert.equal(openFoodFactsCandidate(offProduct({ quantity: '12 fl oz' })).pack_weight_g, 354.9);
  assert.equal(openFoodFactsCandidate(offProduct({
    quantity: '', product_quantity: 2, product_quantity_unit: 'oz',
  })).pack_weight_g, 56.7);
  assert.equal(openFoodFactsCandidate(offProduct({ serving_size: '1 oz' })).serving_size_g, 28.3);
  // Ounce weight in a source proves the pack weight too.
  assert.equal(proves(
    `Nutrition per 100 g: ${per100}`,
    'Kurkure Masala Munch 2 oz MRP Rs 20',
  ), false);
  const ozCandidate = candidate({ pack_weight_g: 56.7, candidate_weights_g: [56.7] });
  assert.equal(Boolean(packetCandidateWithSourceEvidence(ozCandidate, [
    item(`Nutrition per 100 g: ${per100}`, 'Kurkure Masala Munch 2 oz MRP Rs 20'),
  ], estimate)), true);
});

test('round36 fake OFF host', () => {
  for (const url of [
    'https://openfoodfacts.org.evil.com/product/12345678',
    'https://evilopenfoodfacts.org/product/12345678',
    'https://openfoodfacts.org@evil.com/product/12345678',
    'https://sub.openfoodfacts.org.evil.com/product/12345678',
  ]) {
    assert.equal(openFoodFactsCandidate(offProduct({ url })), null, url);
  }
  assert.equal(
    openFoodFactsCandidate(offProduct({ url: 'https://in.openfoodfacts.org/product/12345678' })).source_url,
    'https://in.openfoodfacts.org/product/12345678',
  );
  // A fake host never earns the Open Food Facts badge.
  assert.equal(candidate({ source_url: 'https://openfoodfacts.org.evil.com/product/1' }), null);
  assert.equal(candidate({ source_url: 'https://blinkit.com@evil.com/prn/x' }), null);
});

test('round36 long quantity claims cap', () => {
  const manyClaims = candidate({
    claims: Array.from({ length: 100 }, (_, index) => `claim ${index}`),
  });
  assert.equal(manyClaims.claims.length, 8);
  const query = packetSearchQuery({
    brand: 'Kurkure', food_name: 'Kurkure Masala Munch',
    product_variant: 'Masala Munch', price_inr: 20,
    pack_weight_grams: 56.2,
    claims: Array.from({ length: 20 }, (_, index) => `very long claim number ${index} ${'word '.repeat(20)}`),
  });
  assert.ok(query.length <= 500, query);
  assert.match(query, /56\.2 g/);
  assert.match(query, /Rs 20/);
  // Long Open Food Facts fields are capped before reading.
  const longOff = openFoodFactsCandidate(offProduct({
    quantity: `56.2 g ${'x'.repeat(5000)}`,
    labels_tags: Array.from({ length: 5000 }, () => 'en:no-palm-oil'),
    brands: Array.from({ length: 500 }, () => 'Kurkure'),
  }));
  assert.equal(longOff.pack_weight_g, 56.2);
  assert.deepEqual(longOff.claims, ['No palm oil']);
  assert.equal(longOff.brand, 'Kurkure');
});

test('round36 Luna Exa OFF once unknown printed wins logo', () => {
  // Luna extraction first, one Exa search, then Open Food
  // Facts only, once per scan. Unknown stays unknown and
  // printed label values win over search.
  const extraction = serverSource.slice(serverSource.indexOf('const extractionAttempts'));
  assert.ok(extraction.indexOf('pollinationsTextJson') < extraction.indexOf('vercelTextJson'));
  const exaAt = serverSource.indexOf('await exaPacketSearch(searchEstimate, kind)');
  const offAt = serverSource.indexOf('await openFoodFactsPacketSearch(searchEstimate)');
  assert.ok(exaAt > 0 && offAt > exaAt);
  assert.match(serverSource, /packetSearchOnce: null/);
  assert.match(serverSource, /context\.packetSearchOnce = \{ promise \}/);
  assert.doesNotMatch(serverSource, /googleapis\.com\/customsearch/);
  const printed = {
    food_type: 'back_label', brand: 'Kurkure',
    food_name: 'Kurkure Masala Munch', product_variant: 'Masala Munch',
    price_inr: 20, claims: [], pack_weight_grams: 56.2,
    serving_grams: 56.2, serving_description: '1 pack (56.2 g)',
    estimated_calories: 292, protein_g: 3.8, carbs_g: 33.3, fat_g: 16,
    fiber_g: 2, confidence: 'high', source_badges: ['back_label'],
  };
  const merged = mergePacketSearchEstimate(printed, candidate(), 'photo');
  assert.equal(merged.estimated_calories, 292);
  assert.equal(merged.fiber_g, 2);
  assert.equal(merged.sugar_g, 1.9);
  // Printed logo identity is exact, possessive or not.
  assert.equal(normalizePacketText("Haldiram's"), normalizePacketText('Haldirams'));
  assert.equal(packetSearchQuery({ brand: 'Haldiram', food_name: "Haldiram's Aloo Bhujia" }), "Haldiram's Aloo Bhujia");
});
